import { useEffect, useState, type ReactNode } from 'react';
import { menuDesign, menuInfo, type QrMenu, type QrSocialKey } from './api';
import { useQrT } from './i18n';
import { IconCheck, IconCopy, IconLock, IconMail, IconPhone, IconPin, IconWifi, SOCIAL_ICONS } from './icons';
import { BottomSheet, CafeLogo } from './ui';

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

/** Шторка «О заведении»: адрес, телефон, почта, Wi-Fi и соцсети из настроек QR-меню. */
export function InfoSheet({ open, menu, onClose }: { open: boolean; menu: QrMenu; onClose: () => void }) {
  const { t } = useQrT();
  const design = menuDesign(menu);
  const info = menuInfo(menu);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyPassword = async () => {
    if (!info.wifiPassword) return;
    try {
      await navigator.clipboard.writeText(info.wifiPassword);
      setCopied(true);
    } catch {
      // Буфер обмена недоступен — пароль всё равно виден на экране.
    }
  };

  // Индекс и страну гостю не показываем: заведения работают в Кыргызстане.
  const address = [info.address, info.city].filter(Boolean).join(', ');
  const socials = QR_SOCIALS.filter(({ key }) => info.socials?.[key]?.trim());

  return (
    <BottomSheet open={open} onClose={onClose}>
      <div className="qr-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex items-center gap-3 rounded-b-[24px] bg-qr-surface px-4 pb-5 pt-[31px]">
          <CafeLogo src={design.logoUrl} size={52} />
          <div className="min-w-0">
            <h2 className="qr-display break-words text-[24px] leading-[30px] tracking-[-0.4px]">{design.name}</h2>
            {menu.table && (
              <p className="text-[13px] leading-5 text-qr-muted">
                {`${t('Стол')} ${menu.table.number}`}
                {menu.table.hall ? ` · ${menu.table.hall}` : ''}
              </p>
            )}
          </div>
        </div>

        {(address || info.phone || info.email) && (
          <div className="mt-1 rounded-[24px] bg-qr-surface px-4 py-2">
            {address && <InfoRow icon={<IconPin size={20} />} label={t('Адрес')} value={address} />}
            {info.phone && <InfoRow icon={<IconPhone size={20} />} label={t('Телефон')} value={info.phone} href={`tel:${info.phone.replace(/[^\d+]/g, '')}`} />}
            {info.email && <InfoRow icon={<IconMail size={20} />} label={t('Эл. почта')} value={info.email} href={`mailto:${info.email}`} />}
          </div>
        )}

        {info.wifiName && (
          <div className="mt-1 rounded-[24px] bg-qr-surface px-4 py-2">
            <InfoRow icon={<IconWifi size={20} />} label={`Wi-Fi · ${t('Сеть')}`} value={info.wifiName} />
            {info.wifiPassword && (
              <div className="flex items-center gap-3 border-t border-qr-line py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-qr-soft">
                  <IconLock size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] leading-4 text-qr-muted">{t('Пароль')}</p>
                  <p className="break-all text-[15px] leading-5">{info.wifiPassword}</p>
                </div>
                <button
                  type="button"
                  onClick={copyPassword}
                  className="qr-press flex h-10 shrink-0 items-center gap-1.5 rounded-[14px] bg-qr-pill px-3 text-[13px] font-medium"
                >
                  {copied ? <IconCheck size={17} /> : <IconCopy size={17} />}
                  {t(copied ? 'Скопировано' : 'Скопировать')}
                </button>
              </div>
            )}
          </div>
        )}

        {socials.length > 0 && (
          <div className="mt-1 rounded-t-[24px] bg-qr-surface px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-3">
            <h3 className="qr-display text-[25px] leading-[31px] tracking-[-0.5px]">{t('Мы в соцсетях')}</h3>
            <div className="mt-3 flex flex-wrap gap-2.5">
              {socials.map(({ key, label, base }) => {
                const Icon = SOCIAL_ICONS[key];
                return (
                  <a
                    key={key}
                    href={socialUrl(base, info.socials?.[key] ?? '')}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    title={label}
                    className="qr-press flex h-12 w-12 items-center justify-center rounded-full bg-qr-soft"
                  >
                    <Icon size={22} />
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

function InfoRow({ icon, label, value, href }: { icon: ReactNode; label: string; value: string; href?: string }) {
  const body = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-qr-soft">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] leading-4 text-qr-muted">{label}</span>
        <span className="block break-words text-[15px] leading-5">{value}</span>
      </span>
    </>
  );
  return href ? (
    <a href={href} className="qr-press flex items-center gap-3 py-3">
      {body}
    </a>
  ) : (
    <div className="flex items-center gap-3 py-3">{body}</div>
  );
}
