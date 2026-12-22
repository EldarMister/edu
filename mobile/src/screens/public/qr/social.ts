// PWA features/qr/InfoSheet.tsx: links of the venue.
import type { QrSocialKey } from '@/services/api/qr';

export const QR_SOCIALS: { key: QrSocialKey; label: string; base: string }[] = [
  { key: 'instagram', label: 'Instagram', base: 'https://instagram.com/' },
  { key: 'facebook', label: 'Facebook', base: 'https://facebook.com/' },
  { key: 'tiktok', label: 'TikTok', base: 'https://www.tiktok.com/@' },
  { key: 'telegram', label: 'Telegram', base: 'https://t.me/' },
  { key: 'twitter', label: 'X (Twitter)', base: 'https://x.com/' },
  { key: 'youtube', label: 'YouTube', base: 'https://youtube.com/@' },
];

/** Ссылка на профиль: владелец может вписать и полный адрес, и просто имя. */
export function socialUrl(base: string, value: string): string {
  const text = value.trim();
  if (/^https?:\/\//i.test(text)) return text;
  if (/^[\w-]+(\.[\w-]+)+\//.test(text)) return `https://${text}`;
  return base + encodeURIComponent(text.replace(/^@/, ''));
}

/** «tel:» of a phone typed by the owner with spaces and brackets. */
export const phoneUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
