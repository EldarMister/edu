import type { Prisma, Settings } from '@prisma/client';

/** What the general settings of a new cafe say until it fills them in (see schema.prisma): nothing to tell a guest. */
const SAMPLES = {
  cafeName: 'EDU CAFE', address: 'г. Бишкек, ул. Киевская 120', phone: '+996 500 123 456', phone2: '+996 700 123 456',
};

const given = (value: string | null | undefined, sample?: string) => {
  const text = value?.trim();
  return text && text !== sample ? text : null;
};

/** The settings without the logo itself: it is large and is asked for only when it is shown. */
export const cafeProfileSelect = {
  cafeId: true, cafeName: true, address: true, phone: true, phone2: true, instagram: true,
} as const;

/**
 * What the cafe has said about itself in the general settings. The apps (QR menu, online menu, ordo +, Atlas) take it for
 * whatever they have not been told themselves.
 */
export function cafeProfile(row: Partial<Pick<Settings, 'cafeName' | 'address' | 'phone' | 'phone2' | 'instagram'>> | null | undefined) {
  return {
    name: given(row?.cafeName, SAMPLES.cafeName), address: given(row?.address, SAMPLES.address),
    phone: given(row?.phone, SAMPLES.phone) ?? given(row?.phone2, SAMPLES.phone2), instagram: given(row?.instagram),
  };
}

/** The same with the address of the general logo under /api. It changes only with the picture, so a browser may keep it. */
export async function loadCafeProfile(db: Prisma.TransactionClient, cafeId: string) {
  const [row, [logo]] = await Promise.all([
    db.settings.findUnique({ where: { cafeId }, select: { id: true, ...cafeProfileSelect } }),
    db.$queryRaw<{ version: string }[]>`SELECT left(md5(logo_data), 12) AS version FROM settings WHERE cafe_id = ${cafeId} AND logo_data IS NOT NULL`,
  ]);
  return { ...cafeProfile(row), logoUrl: row && logo ? `/settings/logo?ref=${row.id}&v=${logo.version}` : null };
}
