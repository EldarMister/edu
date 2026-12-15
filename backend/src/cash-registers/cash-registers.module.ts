import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module,
  NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditModule } from '../audit/audit.module';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { lockFinance } from '../finance/finance-ledger';
import { PrismaService } from '../prisma/prisma.service';
import { mainRegister, registerLabel } from './cash-registers';

export const REGISTER_LOGIN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const REGISTER_PASSWORD = /^\S{4,32}$/;

class CashRegisterDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  name?: string;

  /** Empty clears the login: the till then works only on devices signed in by an employee. */
  @IsOptional() @IsString() @MaxLength(32)
  login?: string;

  @IsOptional() @IsString() @Matches(REGISTER_PASSWORD, { message: 'Пароль — от 4 до 32 символов без пробелов' })
  password?: string;
}

type Db = Prisma.TransactionClient;

function cleanLogin(login: string | undefined) {
  if (login === undefined) return undefined;
  const value = login.trim().toLowerCase();
  if (!value) return null;
  if (!REGISTER_LOGIN.test(value)) {
    throw new BadRequestException('Логин — от 3 до 32 латинских букв, цифр, точек, дефисов или подчёркиваний');
  }
  return value;
}

async function uniqueAccountName(db: Db, cafeId: string, name: string, except?: string) {
  const taken = new Set((await db.financeAccount.findMany({
    where: { cafeId, ...(except ? { id: { not: except } } : {}) }, select: { name: true },
  })).map(({ name: value }) => value.toLocaleLowerCase('ru')));
  let candidate = name;
  for (let suffix = 2; taken.has(candidate.toLocaleLowerCase('ru')); suffix++) candidate = `${name} (${suffix})`;
  return candidate;
}

@Injectable()
export class CashRegistersService {
  constructor(private readonly db: PrismaService, private readonly audit: AuditService) {}

  async list(cafeId: string) {
    return this.db.$transaction(async (db) => {
      await mainRegister(db, cafeId);
      const [registers, open, accounts] = await Promise.all([
        db.cashRegister.findMany({ where: { cafeId, archivedAt: null }, orderBy: { number: 'asc' } }),
        db.cashShift.findMany({ where: { cafeId, closedAt: null }, select: { registerId: true } }),
        db.financeAccount.findMany({ where: { cafeId, OR: [{ isDefault: true, type: 'cash' }, { cashRegisters: { some: {} } }] },
          select: { id: true, name: true, isDefault: true } }),
      ]);
      const openIds = new Set(open.map(({ registerId }) => registerId));
      const defaultAccount = accounts.find(({ isDefault }) => isDefault)?.name ?? 'Касса';
      return registers.map(({ id, number, name, login, password, cashAccountId }) => ({
        id, number, name, login, password, shiftOpen: openIds.has(id),
        accountName: cashAccountId ? accounts.find((account) => account.id === cashAccountId)?.name ?? null : defaultAccount,
      }));
    });
  }

  async create(actor: AuthUser, cafeId: string, input: CashRegisterDto) {
    const login = cleanLogin(input.login);
    if (login && !input.password) throw new BadRequestException('Задайте пароль для входа кассы');
    const register = await this.db.$transaction(async (db) => {
      await lockFinance(db, cafeId);
      await mainRegister(db, cafeId);
      const last = await db.cashRegister.findFirst({ where: { cafeId }, orderBy: { number: 'desc' }, select: { number: true } });
      const number = (last?.number ?? 0) + 1;
      const name = input.name?.trim() || 'Касса ' + number;
      await this.assertLoginFree(db, login);
      // A new till keeps its own drawer: its cash never mixes with the other tills'.
      const account = await db.financeAccount.create({ data: { cafeId, type: 'cash', name: await uniqueAccountName(db, cafeId, name) } });
      return db.cashRegister.create({ data: {
        cafeId, number, name, login, password: login ? input.password : null, cashAccountId: account.id,
      } });
    });
    await this.log(actor, register.id, `Создана касса «${registerLabel(register)}»`);
    return { id: register.id };
  }

  async update(actor: AuthUser, cafeId: string, id: string, input: CashRegisterDto) {
    const login = cleanLogin(input.login);
    const register = await this.db.$transaction(async (db) => {
      await lockFinance(db, cafeId);
      const before = await db.cashRegister.findFirst({ where: { cafeId, id, archivedAt: null } });
      if (!before) throw new NotFoundException('Касса не найдена');
      const nextLogin = login === undefined ? before.login : login;
      const password = input.password ?? (nextLogin ? before.password : null);
      if (nextLogin && !password) throw new BadRequestException('Задайте пароль для входа кассы');
      if (login !== undefined && login !== before.login) await this.assertLoginFree(db, login);
      const name = input.name?.trim() || before.name;
      if (before.cashAccountId && name !== before.name) {
        // The drawer follows the till's name while that name is free among the accounts.
        const free = await uniqueAccountName(db, cafeId, name, before.cashAccountId);
        if (free === name) await db.financeAccount.update({ where: { id: before.cashAccountId }, data: { name } });
      }
      return db.cashRegister.update({ where: { id }, data: { name, login: nextLogin, password: nextLogin ? password : null } });
    });
    await this.log(actor, register.id, `Изменена касса «${registerLabel(register)}»`);
    return { id: register.id };
  }

  async remove(actor: AuthUser, cafeId: string, id: string) {
    const register = await this.db.$transaction(async (db) => {
      await lockFinance(db, cafeId);
      const register = await db.cashRegister.findFirst({ where: { cafeId, id, archivedAt: null } });
      if (!register) throw new NotFoundException('Касса не найдена');
      if (await db.cashShift.findFirst({ where: { cafeId, registerId: id, closedAt: null }, select: { id: true } })) {
        throw new ConflictException('Сначала закройте кассовую смену этой кассы');
      }
      if (await db.cashRegister.count({ where: { cafeId, archivedAt: null } }) <= 1) {
        throw new ConflictException('В заведении должна остаться хотя бы одна касса');
      }
      // Its shifts stay in the history; the login is freed for another till.
      return db.cashRegister.update({ where: { id }, data: { archivedAt: new Date(), login: null, password: null } });
    });
    await this.log(actor, register.id, `Удалена касса «${registerLabel(register)}»`);
    return { id };
  }

  private async assertLoginFree(db: Db, login: string | null | undefined) {
    if (login && await db.cashRegister.findUnique({ where: { login }, select: { id: true } })) {
      throw new ConflictException('Этот логин уже занят. Придумайте другой');
    }
  }

  private log(actor: AuthUser, id: string, description: string) {
    return this.audit.log({ actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS, entityId: id, description });
  }
}

@Controller('admin/cash-registers')
@Roles(Role.OWNER)
class CashRegistersController {
  constructor(private readonly registers: CashRegistersService) {}

  private cafe(user: AuthUser) {
    if (!user.cafeId) throw new ForbiddenException('Заведение не назначено');
    return user.cafeId;
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.registers.list(this.cafe(user));
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() input: CashRegisterDto) {
    return this.registers.create(user, this.cafe(user), input);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: CashRegisterDto) {
    return this.registers.update(user, this.cafe(user), id, input);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.registers.remove(user, this.cafe(user), id);
  }
}

@Module({ imports: [AuditModule], controllers: [CashRegistersController], providers: [CashRegistersService] })
export class CashRegistersModule {}
