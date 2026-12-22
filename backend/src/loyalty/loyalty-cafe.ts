import { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

/** What the general settings of a new cafe say until it fills them in: not an address to send a guest to. */
const SAMPLE_ADDRESS = 'г. Бишкек, ул. Киевская 120';

/** The cafes a guest can choose. Purchases of the others stay in the history. */
export const openCafes = { connected: true, cafe: { isActive: true, status: 'active' } } satisfies Prisma.LoyaltySettingsWhereInput;

/**
 * The cafe as the guest sees it in ordo +: what is filled in for the app, otherwise what the cafe has already given in the
 * general settings and in the menu for guests.
 */
export async function guestCafes(db: Db, where: Prisma.LoyaltySettingsWhereInput) {
  const rows = await db.loyaltySettings.findMany({
    where, select: { cafeId: true, displayName: true, address: true, lat: true, lng: true, updatedAt: true },
  });
  const ids = rows.map(({ cafeId }) => cafeId);
  const [general, menus, own] = await Promise.all([
    db.settings.findMany({ where: { cafeId: { in: ids } },
      select: { cafeId: true, cafeName: true, address: true, qrGeoLat: true, qrGeoLng: true, fiscalEkassaInn: true } }),
    db.qrMenuSettings.findMany({ where: { cafeId: { in: ids }, logoData: { not: null } }, orderBy: { channel: 'asc' },
      select: { cafeId: true, updatedAt: true } }),
    db.loyaltySettings.findMany({ where: { cafeId: { in: ids }, logoData: { not: null } }, select: { cafeId: true } }),
  ]);
  const settings = new Map(general.map((row) => [row.cafeId, row]));
  const ownLogos = new Set(own.map(({ cafeId }) => cafeId));
  const menuLogos = new Map(menus.map(({ cafeId, updatedAt }) => [cafeId, updatedAt]));
  return rows.map((row) => {
    const common = settings.get(row.cafeId);
    const placed = row.lat != null && row.lng != null;
    const logoAt = ownLogos.has(row.cafeId) ? row.updatedAt : menuLogos.get(row.cafeId);
    return {
      id: row.cafeId, name: row.displayName || common?.cafeName || 'Кафе', address: row.address || (common?.address === SAMPLE_ADDRESS ? '' : common?.address) || '',
      lat: (placed ? row.lat : common?.qrGeoLat) ?? null, lng: (placed ? row.lng : common?.qrGeoLng) ?? null,
      /** Changes with the picture, so the phone may keep it. Null — there is no logo. */
      logoVersion: logoAt ? String(logoAt.getTime()) : null,
      inn: common?.fiscalEkassaInn || null,
    };
  });
}

export async function cafeLogo(db: Db, cafeId: string) {
  const own = await db.loyaltySettings.findUnique({ where: { cafeId }, select: { logoData: true } });
  if (!own) return null;
  if (own.logoData) return own.logoData;
  const menu = await db.qrMenuSettings.findFirst({ where: { cafeId, logoData: { not: null } }, orderBy: { channel: 'desc' }, select: { logoData: true } });
  return menu?.logoData ?? null;
}

/** «data:image/png;base64,…» → the picture itself. */
export function decodePicture(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/);
  return match ? { type: match[1], body: Buffer.from(match[2], 'base64') } : null;
}
