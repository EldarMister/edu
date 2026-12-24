import type { Prisma } from '@prisma/client';
import type { MenuChannel } from './qr-menu.service';

/** Повторное открытие тем же гостем в эти секунды — не новый просмотр. */
const VISIT_DEDUPE_MS = 30 * 1000;

/** Строка статистики «Гости / Просмотры» кабинета. Отдельно от QrMenuService: её пишет и сервер ordo +. */
export async function recordMenuVisit(
  db: Prisma.TransactionClient,
  visit: { cafeId: string; channel: MenuChannel; tableId: string | null; visitorKey: string },
) {
  const recent = await db.qrMenuVisit.findFirst({
    where: { ...visit, createdAt: { gte: new Date(Date.now() - VISIT_DEDUPE_MS) } },
    select: { id: true },
  });
  if (!recent) await db.qrMenuVisit.create({ data: visit });
}
