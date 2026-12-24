import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DiscountType, Prisma, Promotion } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { warehouseDay } from '../../warehouse/report-range';
import { som, tellGuest } from '../guest-push';
import { openCafes } from '../loyalty-cafe';

const EVERY_MS = 15 * 60_000;
/** Bishkek hours: nobody is woken by a greeting. */
const FROM_HOUR = 10, TO_HOUR = 20;

/** The generous percent first, otherwise the largest sum. */
function best(rules: Promotion[]) {
  const worth = (rule: Promotion) => (rule.type === DiscountType.percent ? 1e9 : 0) + Number(rule.value);
  return [...rules].sort((a, b) => worth(b) - worth(a))[0];
}

function offerOf(rule: Promotion) {
  return { percent: rule.type === DiscountType.percent, value: rule.value,
    from: rule.minAmount.gt(0) ? som(rule.minAmount) : null };
}

/**
 * «Mood поздравляет вас с днём рождения»: once a year to a guest who has chosen a cafe that gives a discount on a birthday
 * today. A guest without a phone for notifications is left for the next round.
 */
export async function greetBirthdays(db: Prisma.TransactionClient, now = new Date()) {
  const local = new Date(now.getTime() + 6 * 60 * 60 * 1000);
  if (local.getUTCHours() < FROM_HOUR || local.getUTCHours() >= TO_HOUR) return 0;
  const day = warehouseDay(now), year = Number(day.slice(0, 4)), weekday = local.getUTCDay() || 7;
  const rules = (await db.promotion.findMany({ where: { enabled: true, birthday: true, type: { not: DiscountType.none } } }))
    .filter((rule) => day >= rule.startDate && (!rule.endDate || day <= rule.endDate) && rule.weekdays.includes(weekday));
  if (!rules.length) return 0;
  const open = await db.loyaltySettings.findMany({ where: { ...openCafes, cafeId: { in: rules.map((rule) => rule.cafeId) } }, select: { cafeId: true } });
  // Born on the 29th of February: greeted on the 28th when there is no 29th.
  const born = [day.slice(4)];
  if (day.endsWith('-02-28') && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1) born.push('-02-29');
  const notGreeted = { OR: [{ greetedYear: null }, { greetedYear: { not: year } }] };
  let sent = 0;
  for (const { cafeId } of open) {
    const clients = await db.loyaltyClient.findMany({ where: { cafeId, joined: true, archivedAt: null, ...notGreeted,
      AND: { OR: born.map((end) => ({ birthday: { endsWith: end } })) }, guest: { devices: { some: {} } } }, select: { id: true } });
    const offer = offerOf(best(rules.filter((rule) => rule.cafeId === cafeId)));
    for (const { id } of clients) {
      // Marked before it is sent: two servers at once, or a restart, never greet twice.
      const { count } = await db.loyaltyClient.updateMany({ where: { id, ...notGreeted }, data: { greetedYear: year } });
      if (!count) continue;
      await tellGuest(db, { kind: 'birthday', clientId: id, offer });
      sent += 1;
    }
  }
  return sent;
}

/** Looks through the birthdays by itself; runs where the guest's side of ordo + runs. */
@Injectable()
export class BirthdayGreetings implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(private readonly db: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => void greetBirthdays(this.db).catch((error: Error) =>
      new Logger('OrdoBirthday').warn(error.message)), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
