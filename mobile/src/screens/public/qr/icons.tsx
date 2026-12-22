// PWA features/qr/icons.tsx: 24×24 line icons of the guest menu.
import React from 'react';
import { Animated, Easing } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';

export interface IconProps { color: string; size?: number; strokeWidth?: number }

const line = (children: React.ReactNode) => function LineIcon({ color, size = 24, strokeWidth = 2 }: IconProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>;
};
const solid = (children: React.ReactNode) => function SolidIcon({ color, size = 24 }: IconProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>{children}</Svg>;
};

export const IconSearch = line(<><Circle cx={11} cy={11} r={7} /><Path d="m20.5 20.5-4.4-4.4" /></>);
export const IconClose = line(<Path d="M6 6l12 12M18 6 6 18" />);
export const IconPlus = line(<Path d="M12 5v14M5 12h14" />);
export const IconMinus = line(<Path d="M5 12h14" />);
export const IconBack = line(<Path d="M19 12H5M11 6l-6 6 6 6" />);
export const IconChevron = line(<Path d="m9 6 6 6-6 6" />);
export const IconCheck = line(<Path d="M20 6 9 17l-5-5" />);
export const IconDots = solid(<><Circle cx={12} cy={5} r={1.8} /><Circle cx={12} cy={12} r={1.8} /><Circle cx={12} cy={19} r={1.8} /></>);
export const IconBasket = line(<><Path d="M3.5 9.5h17l-1.6 9a2 2 0 0 1-2 1.6H7.1a2 2 0 0 1-2-1.6l-1.6-9Z" /><Path d="m8 9.5 3-6M16 9.5l-3-6" /></>);
export const IconReceipt = line(<><Path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><Path d="M9 8h6M9 12h6" /></>);
export const IconTrash = line(<Path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />);
export const IconPin = line(<><Path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21Z" /><Circle cx={12} cy={9.5} r={2.5} /></>);
export const IconPhone = line(<Path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />);
export const IconMail = line(<><Rect x={3} y={5} width={18} height={14} rx={2.5} /><Path d="m4 7 8 6 8-6" /></>);
export const IconLock = line(<><Rect x={5} y={10.5} width={14} height={10} rx={2.5} /><Path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>);
export const IconCopy = line(<><Rect x={9} y={9} width={11} height={11} rx={2.5} /><Path d="M5 15V6a2 2 0 0 1 2-2h9" /></>);
/** Строки комментария. */
export const IconComment = line(<Path d="M4 7h7M14 7h6M4 12h4M11 12h9M4 17h9M16 17h4" />);

export function IconWifi({ color, size = 24 }: IconProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0" /><Circle cx={12} cy={19.5} r={1} fill={color} />
  </Svg>;
}

/** Корзина в плавающей кнопке — залитая, как в каталоге еды. */
export const IconBasketFilled = solid(<Path fillRule="evenodd" d="M9.63 3.1a1 1 0 0 1 .47 1.33L8.38 8h7.24L13.9 4.43a1 1 0 1 1 1.8-.86L17.84 8H20.5a1 1 0 0 1 .98 1.18l-1.56 8.74A2.5 2.5 0 0 1 17.46 20H6.54a2.5 2.5 0 0 1-2.46-2.08L2.52 9.18A1 1 0 0 1 3.5 8h2.66L8.3 3.57a1 1 0 0 1 1.33-.47ZM9 12a.9.9 0 0 0-.9.9v3.2a.9.9 0 1 0 1.8 0v-3.2A.9.9 0 0 0 9 12Zm6 0a.9.9 0 0 0-.9.9v3.2a.9.9 0 1 0 1.8 0v-3.2a.9.9 0 0 0-.9-.9Zm-3 0a.9.9 0 0 0-.9.9v3.2a.9.9 0 1 0 1.8 0v-3.2a.9.9 0 0 0-.9-.9Z" />);
/** Миска с палочками — значок акций. */
export const IconBowl = solid(<Path d="M9.2 3a.8.8 0 0 1 .8.8V10h1.4V3.8a.8.8 0 1 1 1.6 0V10h7.2a.8.8 0 0 1 .8.86A9 9 0 0 1 15 18.5V20a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-1.5a9 9 0 0 1-6-7.64A.8.8 0 0 1 3.8 10h4.6V3.8a.8.8 0 0 1 .8-.8Z" />);
/** Столик: столешница и ножка. */
export const IconDining = solid(<Path d="M5.4 5h13.2a1 1 0 0 1 .93.63l1.4 3.5A1 1 0 0 1 20 10.5h-6.9V18H16a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h2.9v-7.5H4a1 1 0 0 1-.93-1.37l1.4-3.5A1 1 0 0 1 5.4 5Z" />);

/** Круг со стрелкой на акцентной кнопке «Отправить». */
export function IconChevronCircle({ color, arrow, size = 24 }: IconProps & { arrow: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Circle cx={12} cy={12} r={10} fill={color} />
    <Path d="m10.3 7.8 4.2 4.2-4.2 4.2" fill="none" stroke={arrow} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}

/** Звезда оценки: закрашенная или контурная. */
export function IconStar({ color, filled = true, size = 24 }: IconProps & { filled?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8Z" fill={filled ? color : 'none'} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
  </Svg>;
}

/** Приборы — заглушка вместо фото блюда. */
export const IconCutlery = line(<Path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-1.7 1.2-2.5 3.2-2.5 6v4H17m0-10v18" />);

/** Значки соцсетей — простые монохромные, под цвет текста. */
const SOCIAL_SHAPES: Record<string, (color: string) => React.ReactNode> = {
  instagram: (color) => <><Rect x={3.5} y={3.5} width={17} height={17} rx={5} /><Circle cx={12} cy={12} r={4} /><Circle cx={17.2} cy={6.8} r={0.9} fill={color} /></>,
  facebook: () => <Path d="M14 8.5V7a1.5 1.5 0 0 1 1.5-1.5H17V2.5h-2.5A4.5 4.5 0 0 0 10 7v1.5H7.5v3.5H10v9.5h4V12h2.6l.4-3.5H14Z" />,
  tiktok: () => <Path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.3 2.6 2 4.5 4.5 4.8" />,
  telegram: () => <Path d="m3 11.5 17.5-7-3 15.5-5.5-4-3 3v-5l8-7-10 6-4-1.5Z" />,
  twitter: () => <Path d="M4 4l16 16M20 4 4 20" />,
  youtube: (color) => <><Rect x={2.5} y={5.5} width={19} height={13} rx={4} /><Path d="m10 9 5 3-5 3V9Z" fill={color} /></>,
};
export function SocialIcon({ name, color, size = 22 }: IconProps & { name: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{SOCIAL_SHAPES[name]?.(color)}</Svg>;
}

const SUN_RAYS = ['M12 1.4v2.4', 'm20.3 3.7-2.5 2.5', 'M22.6 12h-2.4', 'M12 22.6v-2.4', 'M1.4 12h2.4', 'm20.3 20.3-2.5-2.5', 'm3.7 20.3 2.5-2.5', 'm3.7 3.7 2.5 2.5'];
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);

/**
 * PWA ThemeToggleIcon («Classic», toggles.dev): the rays shrink, the disc grows to 1.7 and the clip shifted by
 * (−13, 2) cuts it into a moon.
 */
export function ThemeToggleIcon({ dark, color, size = 26 }: { dark: boolean; color: string; size?: number }) {
  const clip = `qr-theme-${React.useId().replace(/[^\w-]/g, '')}`;
  const reduceMotion = useReducedMotion();
  const [moon] = React.useState(() => new Animated.Value(dark ? 1 : 0));
  React.useEffect(() => {
    const animation = Animated.timing(moon, { toValue: dark ? 1 : 0, duration: reduceMotion ? 0 : 400, easing: Easing.ease, useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [dark, moon, reduceMotion]);
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Defs><ClipPath id={clip}>
      <AnimatedPath d="M0 0h25a1 1 0 0010 10v14H0Z"
        x={moon.interpolate({ inputRange: [0, 1], outputRange: [0, -13] })} y={moon.interpolate({ inputRange: [0, 1], outputRange: [0, 2] })} />
    </ClipPath></Defs>
    <AnimatedCircle cx={12} cy={12} r={moon.interpolate({ inputRange: [0, 1], outputRange: [5, 8.5] })} fill={color} clipPath={`url(#${clip})`} />
    <AnimatedG stroke={color} strokeWidth={2} strokeLinecap="round" opacity={moon.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0, 0] })}>
      {SUN_RAYS.map((d) => <Path key={d} d={d} fill="none" />)}
    </AnimatedG>
  </Svg>;
}
