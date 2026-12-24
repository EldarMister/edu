import { CanActivate, createParamDecorator, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { LoyaltyGuest } from '@prisma/client';
import { createHmac } from 'node:crypto';
import { sign, verify } from 'jsonwebtoken';
import { getJwtAccessSecret } from '../../auth/jwt.config';
import { PrismaService } from '../../prisma/prisma.service';

const AUDIENCE = 'ordo-guest';

/** Its own key: a guest's token opens nothing of the staff, and a staff token opens no guest's card. */
function secret() {
  return process.env.ORDO_JWT_SECRET?.trim() || createHmac('sha256', getJwtAccessSecret()).update(AUDIENCE).digest('hex');
}

export const guestToken = (guestId: string) =>
  sign({}, secret(), { subject: guestId, audience: AUDIENCE, expiresIn: '365d', algorithm: 'HS256' });

/** Who the phone belongs to. A deleted guest's token stops working at once: the guest is looked up every time. */
@Injectable()
export class GuestGuard implements CanActivate {
  constructor(private readonly db: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const [kind, token] = String(request.headers.authorization ?? '').split(' ');
    let id: string | undefined;
    try {
      const claims = kind === 'Bearer' && token ? verify(token, secret(), { audience: AUDIENCE, algorithms: ['HS256'] }) : null;
      id = typeof claims === 'object' ? claims?.sub : undefined;
    } catch { /* Просрочен или подделан. */ }
    const guest = id ? await this.db.loyaltyGuest.findUnique({ where: { id } }) : null;
    if (!guest) throw new UnauthorizedException('Войдите в ordo + ещё раз');
    request.guest = guest;
    return true;
  }
}

export const CurrentGuest = createParamDecorator((_: unknown, context: ExecutionContext): LoyaltyGuest =>
  context.switchToHttp().getRequest().guest);
