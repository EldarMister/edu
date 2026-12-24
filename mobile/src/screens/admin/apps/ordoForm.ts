// The «ordo +» cabinet's forms (PWA OrdoDesignPage designForm/designInput, OrdoSettingsPage settingsForm/settingsInput) and
// the page the preview shows, apart from the screens: what is read from the cabinet and what is sent back.
import { QR_SOCIALS, type QrMenuContent } from '@/services/api/qrMenu';
import { ORDO_CONTACTS, type OrdoCabinet, type OrdoCafeInput, type OrdoContact, type OrdoPromotion } from '@/services/api/ordo';
import { parsePoint } from './ordoPoint';

export interface OrdoDesignForm {
  displayName: string;
  /** Свои картинки (data URL) или null. */
  logo: string | null;
  cover: string | null;
}

export const designForm = ({ cafe }: OrdoCabinet): OrdoDesignForm => ({ displayName: cafe.displayName ?? '', logo: cafe.logo, cover: cafe.cover });

/** Only the changed fields leave the phone; JSON drops the undefined ones, as in the PWA. */
export const designInput = ({ displayName, logo, cover }: Partial<OrdoDesignForm>): OrdoCafeInput => ({ displayName, logoData: logo, coverData: cover });

export type OrdoSettingsForm = Record<OrdoContact | 'address' | 'point', string>;

export function settingsForm({ cafe }: OrdoCabinet): OrdoSettingsForm {
  const form = { address: cafe.address ?? '', point: cafe.lat !== null && cafe.lng !== null ? `${cafe.lat}, ${cafe.lng}` : '' } as OrdoSettingsForm;
  for (const field of ORDO_CONTACTS) form[field] = cafe[field] ?? '';
  return form;
}

/** Точку, которую не удалось прочитать, сохранить нельзя. */
export function settingsInput({ point, ...rest }: Partial<OrdoSettingsForm>): OrdoCafeInput | null {
  if (point === undefined) return rest;
  if (!point.trim()) return { ...rest, lat: null, lng: null };
  const place = parsePoint(point);
  return place && { ...rest, ...place };
}

export interface OrdoGuestPage {
  name: string;
  logo: string | null;
  cover: string | null;
  address: string;
  phone: string;
  /** «Кешбэк 5%». */
  reward: string;
  /** Строки окна «О заведении». */
  contacts: { label: string; value: string }[];
  promotions: OrdoPromotion[];
  menu: QrMenuContent | undefined;
}

/** Страница заведения глазами гостя по несохранённому черновику; пустое берётся из общих настроек. */
export function ordoGuestPage(data: OrdoCabinet, form: OrdoDesignForm, menu: QrMenuContent | undefined): OrdoGuestPage {
  const { cafe, defaults, group } = data;
  const address = cafe.address || defaults.address || '';
  const phone = cafe.phone || defaults.phone || '';
  const contacts = [
    { label: 'Адрес', value: address }, { label: 'Телефон', value: phone }, { label: 'Эл. почта', value: cafe.email },
    ...QR_SOCIALS.map(({ key, label }) => ({ label, value: cafe[key] || (key === 'instagram' ? defaults.instagram : null) })),
  ];
  return {
    name: form.displayName.trim() || defaults.name, logo: form.logo ?? defaults.logo, cover: form.cover, address, phone,
    reward: `${group.program === 'bonus' ? 'Кешбэк' : 'Скидка'} ${group.percent.toLocaleString('ru-RU')}%`,
    contacts: contacts.flatMap(({ label, value }) => (value ? [{ label, value }] : [])),
    promotions: data.promotions, menu,
  };
}
