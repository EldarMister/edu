import { normalizeAccountPhone } from '../common/account-phone';

/** What Atlas shows of a cafe and EDU POS knows from its general settings. */
export interface AtlasProfile {
  name: string | null;
  address: string | null;
  phone: string | null;
  logoUrl: string | null;
}

export const PROFILE_FIELDS = ['name', 'address', 'phone', 'logoUrl'] as const;

/** The general settings in the form Atlas takes: a phone with the country code, the logo by a public HTTPS link. */
export function atlasProfile(general: AtlasProfile, publicApi: string | null): AtlasProfile {
  return {
    name: general.name?.slice(0, 150) ?? null, address: general.address?.slice(0, 500) ?? null,
    phone: general.phone ? normalizeAccountPhone(general.phone) : null,
    logoUrl: general.logoUrl && publicApi?.startsWith('https://') ? publicApi + general.logoUrl : null,
  };
}

const same = (field: keyof AtlasProfile, a: string | null | undefined, b: string | null | undefined) =>
  a === b || (field === 'phone' && !!a && !!b && normalizeAccountPhone(a) === normalizeAccountPhone(b));

/**
 * What to send to Atlas. A field follows the general settings while it is empty there or still holds what they said last
 * time; anything else the cafe has filled in at Atlas itself, and only `all` replaces it. Nothing is ever emptied.
 */
export function profileChanges(general: AtlasProfile, atlas: Partial<AtlasProfile>, last: Partial<AtlasProfile> | null, all = false) {
  return Object.fromEntries(PROFILE_FIELDS.flatMap((field) => {
    const value = general[field], now = atlas[field];
    if (!value || same(field, value, now)) return [];
    return all || !now || same(field, now, last?.[field] ?? null) ? [[field, value]] : [];
  })) as Partial<Record<keyof AtlasProfile, string>>;
}
