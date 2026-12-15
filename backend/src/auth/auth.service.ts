import { ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { assertCafeActive } from '../platform/cafe-status';
import { resolveUserPermissions } from '../common/permissions';
import { workspaceAccess } from '../common/workspace-access';
import { accountPhoneAliases, normalizeAccountPhone } from '../common/account-phone';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { LoginDto } from './dto/login.dto';
import { TerminalPinDto, TerminalRegisterLoginDto } from './dto/terminal.dto';
import { JwtPayload } from './strategies/jwt.strategy';
import { getJwtAccessSecret, getJwtRefreshSecret } from './jwt.config';

/** Marks the token of a locked register: it opens nothing but the PIN screen of its cafe. */
const TERMINAL_DEVICE = 'terminal-device';
/** Wrong PINs in a row before the employee has to wait, and for how long. */
const PIN_ATTEMPTS = 5;
const PIN_PAUSE_MS = 60_000;

type SessionUser = Prisma.UserGetPayload<{ include: { position: true } }>;

/** Compares a till's password without telling by the time how much of it matched. */
function samePassword(stored: string, given: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(stored), digest(given));
}

@Injectable()
export class AuthService {
  /** Wrong PINs by employee. Kept in memory: a restart only forgives the count. */
  private readonly pinFailures = new Map<string, { count: number; until: number }>();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  private async findUserByPhone(input: string) {
    const phone = input.trim().replace(/[^\d+]/g, '');
    const include = { position: true } as const;
    const exact = await this.prisma.user.findUnique({ where: { phone }, include });
    if (exact) return exact;
    const normalized = normalizeAccountPhone(input);
    if (!normalized) return null;
    // Older accounts may have saved the same number without an international prefix.
    const matches = await this.prisma.user.findMany({
      where: { phone: { in: accountPhoneAliases(normalized) } },
      include,
      take: 2,
    });
    return matches.length === 1 ? matches[0] : null;
  }

  async login(dto: LoginDto) {
    const user = await this.findUserByPhone(dto.phone);

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Неверный телефон или пароль');
    }

    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Неверный телефон или пароль');
    }

    return this.session(user);
  }

  private async session(user: SessionUser) {
    // Кафе приостановлено — не пускаем персонал (сообщение видит пользователь на входе).
    await assertCafeActive(this.prisma, user.cafeId);

    const tokens = await this.issueTokens(user.id, user.role);
    const now = new Date();
    await this.prisma.user.updateMany({
      where: { id: user.id, OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: now } }] },
      data: { lastLoginAt: now },
    });
    return {
      ...tokens,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        role: user.role,
        cafeId: user.cafeId,
        prepStation: user.prepStation,
        positionId: user.position?.role === user.role ? user.positionId : null,
        positionName: user.position?.role === user.role ? user.position.name : null,
        permissions: resolveUserPermissions(user),
        access: workspaceAccess(user.role, resolveUserPermissions(user)),
      },
    };
  }

  async refresh(refreshToken: string) {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret: getJwtRefreshSecret(),
      });
    } catch {
      throw new UnauthorizedException('Сессия истекла, войдите заново');
    }

    // A register's device token is signed with the same secret but is nobody's session.
    if (typeof payload.sub !== 'string') throw new UnauthorizedException('Сессия истекла, войдите заново');
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Пользователь не найден или отключён');
    }

    return this.issueTokens(user.id, user.role);
  }

  /** The register is being locked: from now on it shows the employees who may open it with a PIN. */
  async lockTerminal(actor: AuthUser) {
    if (!actor.cafeId) throw new ForbiddenException('Блокировка кассы доступна только сотрудникам кафе');
    return { deviceToken: await this.issueDeviceToken(actor.cafeId), staff: await this.pinStaff(actor.cafeId) };
  }

  async terminalStaff(deviceToken: string) {
    const cafeId = await this.deviceCafe(deviceToken);
    await assertCafeActive(this.prisma, cafeId);
    return this.pinStaff(cafeId);
  }

  /** A device signs in as a till: it gets the PIN screen of the till's cafe and remembers the till for its payments. */
  async registerLogin(dto: TerminalRegisterLoginDto) {
    const login = dto.login.trim().toLowerCase();
    const key = 'register:' + login;
    const failure = this.pinFailures.get(key);
    if (failure && failure.until > Date.now()) {
      throw new HttpException('Слишком много попыток. Подождите минуту', HttpStatus.TOO_MANY_REQUESTS);
    }
    const register = await this.prisma.cashRegister.findUnique({ where: { login } });
    if (!register || register.archivedAt || !register.password || !samePassword(register.password, dto.password)) {
      const count = (failure?.count ?? 0) + 1;
      this.pinFailures.set(key, count >= PIN_ATTEMPTS ? { count: 0, until: Date.now() + PIN_PAUSE_MS } : { count, until: 0 });
      throw new UnauthorizedException('Неверный логин или пароль кассы');
    }
    this.pinFailures.delete(key);
    await assertCafeActive(this.prisma, register.cafeId);
    return {
      deviceToken: await this.issueDeviceToken(register.cafeId),
      register: { id: register.id, number: register.number, name: register.name },
    };
  }

  async pinLogin(dto: TerminalPinDto) {
    const cafeId = await this.deviceCafe(dto.deviceToken);
    const failure = this.pinFailures.get(dto.userId);
    if (failure && failure.until > Date.now()) {
      throw new HttpException('Слишком много попыток. Подождите минуту', HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findFirst({
      where: { id: dto.userId, cafeId, isActive: true, deletedAt: null }, include: { position: true },
    });
    const allowed = !!user?.pinHash && this.isCashier(user);
    if (!user || !allowed || !await bcrypt.compare(dto.pin, user.pinHash!)) {
      const count = (failure?.count ?? 0) + 1;
      this.pinFailures.set(dto.userId, count >= PIN_ATTEMPTS ? { count: 0, until: Date.now() + PIN_PAUSE_MS } : { count, until: 0 });
      throw new UnauthorizedException('Неверный ПИН-код');
    }
    this.pinFailures.delete(dto.userId);
    return { ...await this.session(user), deviceToken: await this.issueDeviceToken(cafeId) };
  }

  /** Employees of the cafe who have a PIN and may work at the register. */
  private async pinStaff(cafeId: string) {
    const users = await this.prisma.user.findMany({
      where: { cafeId, isActive: true, deletedAt: null, pinHash: { not: null } },
      include: { position: true },
      orderBy: { name: 'asc' },
    });
    return users.filter((user) => this.isCashier(user)).map((user) => ({
      id: user.id, name: user.name, positionName: user.position?.role === user.role ? user.position.name : null,
    }));
  }

  /** The lock screen is the cashiers' alone: the owner, administrators and waiters enter with their phone and password. */
  private isCashier(user: SessionUser) {
    const permissions = resolveUserPermissions(user);
    return user.role !== Role.OWNER && workspaceAccess(user.role, permissions).terminal && permissions.cashier === true;
  }

  private issueDeviceToken(cafeId: string) {
    return this.jwt.signAsync({ kind: TERMINAL_DEVICE, cafeId }, { secret: getJwtRefreshSecret(), expiresIn: '30d' });
  }

  private async deviceCafe(deviceToken: string) {
    try {
      const payload = await this.jwt.verifyAsync<{ kind?: string; cafeId?: string }>(deviceToken, { secret: getJwtRefreshSecret() });
      if (payload.kind === TERMINAL_DEVICE && typeof payload.cafeId === 'string') return payload.cafeId;
    } catch {
      // Falls through to the same answer as a token of another kind.
    }
    throw new UnauthorizedException('Касса не привязана к заведению. Войдите по телефону и паролю');
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true, role: true, cafeId: true, prepStation: true, permissions: true,
        positionId: true, position: { select: { name: true, role: true, permissions: true, isStarter: true } } },
    });
    if (!user) {
      throw new UnauthorizedException();
    }
    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      cafeId: user.cafeId,
      prepStation: user.prepStation,
      positionId: user.position?.role === user.role ? user.positionId : null,
      positionName: user.position?.role === user.role ? user.position.name : null,
      permissions: resolveUserPermissions(user),
      access: workspaceAccess(user.role, resolveUserPermissions(user)),
    };
  }

  private async issueTokens(userId: string, role: string) {
    const payload: JwtPayload = { sub: userId, role };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload, {
        secret: getJwtAccessSecret(),
        expiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
      }),
      this.jwt.signAsync(payload, {
        secret: getJwtRefreshSecret(),
        expiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
      }),
    ]);
    return { accessToken, refreshToken };
  }
}
