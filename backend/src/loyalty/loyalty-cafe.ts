import { Prisma } from '@prisma/client';
import { cafeProfile, cafeProfileSelect } from '../settings/cafe-profile';

type Db = Prisma.TransactionClient;

/** The cafes a guest can choose. Purchases of the others stay in the history. */
export const openCafes = { connected: true, cafe: { isActive: true, status: 'active' } } satisfies Prisma.LoyaltySettingsWhereInput;

/**
 * The cafe as the guest sees it in ordo +: what is filled in for the app, otherwise what the cafe has said about itself in the
 * general settings; without a logo there either, the one of the menu for guests.
 */
export async function guestCafes(db: Db, where: Prisma.LoyaltySettingsWhereInput) {
  const rows = await db.loyaltySettings.findMany({
    where, select: { cafeId: true, displayName: true, address: true, lat: true, lng: true, updatedAt: true },
  });
  const cafeId = { in: rows.map((row) => row.cafeId) }, logoData = { not: null }, version = { cafeId: true, updatedAt: true } as const;
  const [general, menuLogos, generalLogos, ownLogos, covers] = await Promise.all([
    db.settings.findMany({ where: { cafeId }, select: { ...cafeProfileSelect, qrGeoLat: true, qrGeoLng: true, fiscalEkassaInn: true } }),
    db.qrMenuSettings.findMany({ where: { cafeId, logoData }, orderBy: { channel: 'asc' }, select: version }),
    db.settings.findMany({ where: { cafeId, logoData }, select: version }),
    db.loyaltySettings.findMany({ where: { cafeId, logoData }, select: version }),
    db.loyaltySettings.findMany({ where: { cafeId, coverData: { not: null } }, select: { cafeId: true } }),
  ]);
  const settings = new Map(general.map((row) => [row.cafeId, row]));
  // The later ones win: the app's own logo, then the general one, then that of the menu.
  const logos = new Map([...menuLogos, ...generalLogos, ...ownLogos].map((row) => [row.cafeId, row.updatedAt]));
  const covered = new Set(covers.map((row) => row.cafeId));
  return rows.map((row) => {
    const common = settings.get(row.cafeId), profile = cafeProfile(common);
    const placed = row.lat != null && row.lng != null;
    const logoAt = logos.get(row.cafeId);
    return {
      id: row.cafeId, name: row.displayName || common?.cafeName || 'Кафе', address: row.address || profile.address || '',
      lat: (placed ? row.lat : common?.qrGeoLat) ?? null, lng: (placed ? row.lng : common?.qrGeoLng) ?? null,
      /** Changes with the picture, so the phone may keep it. Null — there is no logo. */
      logoVersion: logoAt ? String(logoAt.getTime()) : null,
      coverVersion: covered.has(row.cafeId) ? String(row.updatedAt.getTime()) : null,
      inn: common?.fiscalEkassaInn || null,
    };
  });
}

/** The same choice as in `guestCafes`. */
export async function cafeLogo(db: Db, cafeId: string) {
  const own = await db.loyaltySettings.findUnique({ where: { cafeId }, select: { logoData: true } });
  return own && (own.logoData ?? commonLogo(db, cafeId));
}

/** The logo of a cafe that has not given the app one of its own. */
export async function commonLogo(db: Db, cafeId: string) {
  const general = await db.settings.findUnique({ where: { cafeId }, select: { logoData: true } });
  if (general?.logoData) return general.logoData;
  const menu = await db.qrMenuSettings.findFirst({ where: { cafeId, logoData: { not: null } }, orderBy: { channel: 'desc' }, select: { logoData: true } });
  return menu?.logoData ?? null;
}

/** «data:image/png;base64,…» → the picture itself. */
export function decodePicture(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/);
  return match ? { type: match[1], body: Buffer.from(match[2], 'base64') } : null;
}
