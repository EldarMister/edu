import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 24, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconSearch = (p: IconProps) => <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.4-4.4" /></Icon>;
export const IconClose = (p: IconProps) => <Icon {...p}><path d="M6 6l12 12M18 6 6 18" /></Icon>;
export const IconPlus = (p: IconProps) => <Icon {...p}><path d="M12 5v14M5 12h14" /></Icon>;
export const IconMinus = (p: IconProps) => <Icon {...p}><path d="M5 12h14" /></Icon>;
export const IconBack = (p: IconProps) => <Icon {...p}><path d="M19 12H5M11 6l-6 6 6 6" /></Icon>;
export const IconChevron = (p: IconProps) => <Icon {...p}><path d="m9 6 6 6-6 6" /></Icon>;
export const IconCheck = (p: IconProps) => <Icon {...p}><path d="M20 6 9 17l-5-5" /></Icon>;
export const IconDots = (p: IconProps) => (
  <Icon {...p} fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></Icon>
);
export const IconMoon = (p: IconProps) => <Icon {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></Icon>;
export const IconSun = (p: IconProps) => (
  <Icon {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></Icon>
);
export const IconBasket = (p: IconProps) => (
  <Icon {...p}><path d="M3.5 9.5h17l-1.6 9a2 2 0 0 1-2 1.6H7.1a2 2 0 0 1-2-1.6l-1.6-9Z" /><path d="m8 9.5 3-6M16 9.5l-3-6" /></Icon>
);
export const IconReceipt = (p: IconProps) => (
  <Icon {...p}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6" /></Icon>
);
export const IconTrash = (p: IconProps) => (
  <Icon {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></Icon>
);
export const IconTable = (p: IconProps) => <Icon {...p}><path d="M3 8h18M5 8v11M19 8v11M3 8l2-3h14l2 3" /></Icon>;
export const IconPeople = (p: IconProps) => (
  <Icon {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5a6.4 6.4 0 0 1 3.5 5.5" /></Icon>
);
export const IconNote = (p: IconProps) => <Icon {...p}><path d="M4 7h16M4 12h10M4 17h13" /></Icon>;
export const IconPin = (p: IconProps) => (
  <Icon {...p}><path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></Icon>
);
export const IconPhone = (p: IconProps) => (
  <Icon {...p}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" /></Icon>
);
export const IconMail = (p: IconProps) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></Icon>;
export const IconWifi = (p: IconProps) => (
  <Icon {...p}><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0" /><circle cx="12" cy="19.5" r="1" fill="currentColor" /></Icon>
);
export const IconLock = (p: IconProps) => (
  <Icon {...p}><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></Icon>
);
export const IconCopy = (p: IconProps) => (
  <Icon {...p}><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></Icon>
);

/** Корзина в плавающей кнопке — залитая, как в каталоге еды. */
export const IconBasketFilled = (p: IconProps) => (
  <Icon {...p} fill="currentColor" stroke="none">
    <path d="M9.63 3.1a1 1 0 0 1 .47 1.33L8.38 8h7.24L13.9 4.43a1 1 0 1 1 1.8-.86L17.84 8H20.5a1 1 0 0 1 .98 1.18l-1.56 8.74A2.5 2.5 0 0 1 17.46 20H6.54a2.5 2.5 0 0 1-2.46-2.08L2.52 9.18A1 1 0 0 1 3.5 8h2.66L8.3 3.57a1 1 0 0 1 1.33-.47ZM9 12a.9.9 0 0 0-.9.9v3.2a.9.9 0 1 0 1.8 0v-3.2A.9.9 0 0 0 9 12Zm6 0a.9.9 0 0 0-.9.9v3.2a.9.9 0 1 0 1.8 0v-3.2a.9.9 0 0 0-.9-.9Zm-3 0a.9.9 0 0 0-.9.9v3.2a.9.9 0 1 0 1.8 0v-3.2a.9.9 0 0 0-.9-.9Z" fillRule="evenodd" />
  </Icon>
);
/** Тёмный круг со стрелкой на акцентной кнопке «Отправить». */
export const IconChevronCircle = (p: IconProps) => (
  <Icon {...p} stroke="none">
    <circle cx="12" cy="12" r="10" fill="currentColor" />
    <path d="m10.3 7.8 4.2 4.2-4.2 4.2" fill="none" stroke="var(--qr-accent)" strokeWidth="2.2" />
  </Icon>
);
/** Миска с палочками — значок акций. */
export const IconBowl = (p: IconProps) => (
  <Icon {...p} fill="currentColor" stroke="none">
    <path d="M9.2 3a.8.8 0 0 1 .8.8V10h1.4V3.8a.8.8 0 1 1 1.6 0V10h7.2a.8.8 0 0 1 .8.86A9 9 0 0 1 15 18.5V20a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-1.5a9 9 0 0 1-6-7.64A.8.8 0 0 1 3.8 10h4.6V3.8a.8.8 0 0 1 .8-.8Z" />
  </Icon>
);
/** Строки комментария. */
export const IconComment = (p: IconProps) => <Icon {...p}><path d="M4 7h7M14 7h6M4 12h4M11 12h9M4 17h9M16 17h4" /></Icon>;
/** Столик: столешница и ножка. */
export const IconDining = (p: IconProps) => (
  <Icon {...p} fill="currentColor" stroke="none">
    <path d="M5.4 5h13.2a1 1 0 0 1 .93.63l1.4 3.5A1 1 0 0 1 20 10.5h-6.9V18H16a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h2.9v-7.5H4a1 1 0 0 1-.93-1.37l1.4-3.5A1 1 0 0 1 5.4 5Z" />
  </Icon>
);

/** Звезда оценки: закрашенная или контурная. */
export function IconStar({ filled = true, size = 24, ...rest }: IconProps & { filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden {...rest}>
      <path
        d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Значки соцсетей — простые монохромные, под цвет текста. */
export const SOCIAL_ICONS: Record<string, (p: IconProps) => JSX.Element> = {
  instagram: (p) => <Icon {...p}><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="0.9" fill="currentColor" /></Icon>,
  facebook: (p) => <Icon {...p}><path d="M14 8.5V7a1.5 1.5 0 0 1 1.5-1.5H17V2.5h-2.5A4.5 4.5 0 0 0 10 7v1.5H7.5v3.5H10v9.5h4V12h2.6l.4-3.5H14Z" /></Icon>,
  tiktok: (p) => <Icon {...p}><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.3 2.6 2 4.5 4.5 4.8" /></Icon>,
  telegram: (p) => <Icon {...p}><path d="m3 11.5 17.5-7-3 15.5-5.5-4-3 3v-5l8-7-10 6-4-1.5Z" /></Icon>,
  twitter: (p) => <Icon {...p}><path d="M4 4l16 16M20 4 4 20" /></Icon>,
  youtube: (p) => <Icon {...p}><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="m10 9 5 3-5 3V9Z" fill="currentColor" /></Icon>,
};
