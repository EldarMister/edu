import { Prisma } from '@prisma/client';
import { guestCafes } from '../loyalty-cafe';
import { guestMenu, guestMenuPage, guestPromotions } from './guest-menu';
import { purchaseSelect } from './guest-purchases';

/** A table or a column is not there. */
const BEHIND = new Set(['P2021', 'P2022']);

/**
 * The server of ordo + does not migrate the database, the server of EDU POS does, and the two are deployed apart. Reads for
 * a cafe that does not exist everything the guests ask for: while the database is behind the code, the server must not
 * start — then Railway keeps the previous version instead of one whose pages fail.
 */
export async function assertDatabaseReady(db: Prisma.TransactionClient) {
  const cafeId = '', where = { cafeId };
  const reads = [
    () => guestCafes(db, where), () => guestMenuPage(db, cafeId), () => guestMenu(db, cafeId, String), () => guestPromotions(db, cafeId),
    () => db.loyaltySettings.findFirst({ where }), () => db.loyaltyGuest.findFirst({ where: { id: '' } }), () => db.loyaltyDevice.findFirst({ where: { guestId: '' } }),
    () => db.loyaltyClient.findFirst({ where, include: { group: true } }), () => db.order.findFirst({ where, select: purchaseSelect }),
  ];
  try {
    for (const read of reads) await read();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !BEHIND.has(error.code)) throw error;
    throw new Error(`База отстаёт от кода: нет ${error.meta?.column ?? error.meta?.table}. Сначала выпустите сервер EDU POS с миграцией, потом этот.`);
  }
}
