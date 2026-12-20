// Native stand-in for PWA QrPhonePreview.tsx. The PWA mounts the real guest pages (web components) inside the phone
// frame; the app has no such pages, so the guest's main screen is redrawn here from the same data: header with the
// logo and the name, the slider, category tabs, the dish grid and the cart bar in the accent colour.
// The online menu has no table: the guest only looks (no «+», no cart), the cafe's address stands under the name.
import React, { useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { BrandMark } from '@/components/BrandLogo';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { ThemeScope } from '@/theme';
import { money } from '@/utils/format';
import { accentInk, normalizeAccent, type QrAdminDish, type QrPreviewMenu } from '@/services/api/qrMenu';
import { resolveApiImage } from '../menuImage';

export type QrTheme = 'light' | 'dark';

/** Экран среднего телефона и толщина рамки вокруг него (как в PWA). */
export const SCREEN_W = 393;
const SCREEN_H = 852;
const BEZEL = 9;
const PHONE_W = SCREEN_W + BEZEL * 2;
const PHONE_H = SCREEN_H + BEZEL * 2;
/** Сколько высоты окна занято шапкой кабинета, заголовком предпросмотра и подписью под телефоном. */
const RESERVED_H = 190;
const MIN_SCALE = 0.45;

/** PWA qr.css palette of the guest page. */
const PALETTE = {
  light: { bg: '#f5f4f2', surface: '#fffffe', soft: '#f1f1ef', ink: '#111318', muted: '#8a9099', dim: '#999999', rule: '#d4d6da', sale: '#258b5f', knob: '#fffffe' },
  dark: { bg: '#050505', surface: '#111111', soft: '#1d1d1d', ink: '#fffffe', muted: '#b0b0b0', dim: '#b0b0b0', rule: '#353535', sale: '#69c89b', knob: '#1d1d1d' },
} as const;

function unitPrice(dish: QrAdminDish) {
  const unit = dish.variants.length > 0 ? Math.min(...dish.variants.map((variant) => Number(variant.price))) : Number(dish.price);
  const value = Number(dish.discountValue ?? 0);
  const discount = dish.discountType === 'percent' ? (unit * value) / 100 : dish.discountType === 'fixed' ? value : 0;
  const final = Math.round(Math.max(0, unit - Math.max(0, Math.min(discount, unit))) * 100) / 100;
  return { unit, final, sale: final < unit };
}

/** A view drawn at its real size and shrunk as a whole, anchored to the top left corner. */
export function Scaled({ width, height, scale, children }: { width: number; height: number; scale: number; children: React.ReactNode }) {
  return <View style={{ width: width * scale, height: height * scale, overflow: 'hidden' }}>
    <View style={{ width, height, transform: [{ translateX: -(width * (1 - scale)) / 2 }, { translateY: -(height * (1 - scale)) / 2 }, { scale }] }}>
      {children}
    </View>
  </View>;
}

function Logo({ url, size }: { url: string | null; size: number }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveApiImage(url);
  if (resolved && !failed) {
    return <Image source={{ uri: resolved }} onError={() => setFailed(true)} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  }
  return <View style={[styles.logoFallback, { width: size, height: size, borderRadius: size / 2 }]}><BrandMark size={size * 0.5} /></View>;
}

/** PWA CafeLogo: the cafe's logo, or the EDU POS sign when there is none. */
export function QrCafeLogo({ url, size = 56 }: { url: string | null; size?: number }) {
  return <ThemeScope mode="light"><Logo key={url ?? ''} url={url} size={size} /></ThemeScope>;
}

const STAR = 'm12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8Z';

/** PWA MenuScreen MetaCell: an icon, a line of text and a muted caption (with a chevron when it opens something). */
function MetaCell({ icon, text, caption, opens, grow = false, palette }: {
  icon: React.ReactNode; text: string; caption: string; opens: boolean; grow?: boolean; palette: (typeof PALETTE)[QrTheme];
}) {
  return <View style={[styles.metaCell, grow ? styles.metaCellGrow : null]}>
    {icon}
    <View style={styles.metaCellText}>
      <Text numberOfLines={1} style={[styles.metaCellTitle, { color: palette.ink }]}>{text}</Text>
      <View style={styles.metaCaptionRow}>
        <Text numberOfLines={1} style={[styles.metaCellCaption, { color: palette.muted }]}>{caption}</Text>
        {opens ? <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={palette.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="m9 6 6 6-6 6" />
        </Svg> : null}
      </View>
    </View>
  </View>;
}

/** The meta row under the cafe's name: «Отзывы», the table or (online menu) the cafe's address, and «О заведении». */
function MetaRow({ menu, palette }: { menu: QrPreviewMenu; palette: (typeof PALETTE)[QrTheme] }) {
  const showInfo = !!(menu.info.address || menu.info.phone);
  const rating = menu.reviews;
  if (!menu.table && !showInfo && !rating) return null;
  const rule = <View style={[styles.metaRule, { backgroundColor: palette.rule }]} />;
  return <View style={styles.meta}>
    {rating ? <MetaCell palette={palette} opens text={rating.ratings > 0 ? `${rating.average.toFixed(1)} (${rating.ratings})` : 'Отзывы'} caption="Смотреть"
      icon={<Svg width={26} height={26} viewBox="0 0 24 24"><Path d={STAR} fill={palette.ink} stroke={palette.ink} strokeWidth={1.6} strokeLinejoin="round" /></Svg>} /> : null}
    {rating && (menu.table || showInfo) ? rule : null}
    {menu.table ? <MetaCell palette={palette} opens={false} text="Стол 1" caption="Ваш стол"
      icon={<Svg width={28} height={28} viewBox="0 0 24 24"><Path fill={palette.ink} d="M5.4 5h13.2a1 1 0 0 1 .93.63l1.4 3.5A1 1 0 0 1 20 10.5h-6.9V18H16a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h2.9v-7.5H4a1 1 0 0 1-.93-1.37l1.4-3.5A1 1 0 0 1 5.4 5Z" /></Svg>} />
      : showInfo ? <MetaCell palette={palette} opens grow text={menu.info.address || menu.info.phone || 'О заведении'} caption="О заведении"
        icon={<Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={palette.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21Z" /><Circle cx={12} cy={9.5} r={2.5} />
        </Svg>} /> : null}
    {menu.table && showInfo ? <>
      {rule}
      <View style={styles.metaDots}><Svg width={23} height={23} viewBox="0 0 24 24" fill={palette.ink}>
        <Circle cx={12} cy={5} r={1.8} /><Circle cx={12} cy={12} r={1.8} /><Circle cx={12} cy={19} r={1.8} />
      </Svg></View>
    </> : null}
  </View>;
}

function ThemeIcon({ dark, color }: { dark: boolean; color: string }) {
  return <Svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
    {dark ? <Path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" strokeLinejoin="round" />
      : <><Circle cx={12} cy={12} r={4.2} /><Path d="M12 1.8v2.4M20.3 3.7l-1.8 1.8M22.2 12h-2.4M12 22.2v-2.4M1.8 12h2.4M20.3 20.3l-1.8-1.8M3.7 20.3l1.8-1.8M3.7 3.7l1.8 1.8" /></>}
  </Svg>;
}

/**
 * The guest's menu screen at 393 dp. `still` draws it as a picture from the dishes down (the «Все приложения» card):
 * no header, no touches.
 */
export function QrGuestScreen({ menu, theme = 'light', still = false, onToggleTheme }: {
  menu: QrPreviewMenu; theme?: QrTheme; still?: boolean; onToggleTheme?: () => void;
}) {
  const palette = PALETTE[theme];
  const accent = normalizeAccent(menu.accentColor);
  const [active, setActive] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});

  const sections = useMemo(() => {
    const byCategory = new Map<string, QrAdminDish[]>();
    for (const dish of menu.dishes) {
      if (dish.isSet || !dish.isAvailable) continue;
      const list = byCategory.get(dish.categoryId);
      if (list) list.push(dish);
      else byCategory.set(dish.categoryId, [dish]);
    }
    return menu.categories.flatMap((category) => {
      const dishes = byCategory.get(category.id);
      return dishes ? [{ id: category.id, name: category.name, dishes }] : [];
    });
  }, [menu.categories, menu.dishes]);
  const current = sections.find((section) => section.id === active) ?? sections[0];
  const shown = still ? sections : current ? [current] : [];
  // PWA QrCart.viewOnly: the online menu has no table and no cart.
  const viewOnly = !menu.table;

  const count = Object.values(cart).reduce((sum, value) => sum + value, 0);
  const total = menu.dishes.reduce((sum, dish) => sum + (cart[dish.id] ?? 0) * unitPrice(dish).final, 0);

  const tabs = <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={!still} nestedScrollEnabled
    style={[styles.tabs, { backgroundColor: palette.surface }]} contentContainerStyle={styles.tabsContent}>
    {sections.map((section) => {
      const selected = section.id === current?.id;
      return <FastPressable key={section.id} accessibilityRole="tab" accessibilityState={{ selected }} disabled={still}
        style={[styles.tab, selected && { borderBottomColor: accent }]} onPress={() => setActive(section.id)}>
        <Text style={[styles.tabText, { color: selected ? palette.ink : palette.muted }, selected && styles.tabTextActive]}>{section.name}</Text>
      </FastPressable>;
    })}
  </ScrollView>;

  const grid = shown.map((section) => <View key={section.id} style={styles.section}>
    <Text style={[styles.sectionTitle, { color: palette.ink }]}>{section.name}</Text>
    <View style={styles.grid}>
      {section.dishes.map((dish) => {
        const image = resolveApiImage(dish.imageUrl);
        const price = unitPrice(dish);
        const label = money(price.final);
        const quantity = cart[dish.id] ?? 0;
        return <View key={dish.id} style={styles.card}>
          <View style={[styles.photo, { backgroundColor: palette.soft }]}>
            {image ? <Image source={{ uri: image }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
            {viewOnly ? null : <FastPressable accessibilityRole="button" accessibilityLabel={`Добавить: ${dish.name}`} disabled={still}
              style={[styles.knob, { backgroundColor: quantity > 0 ? accent : palette.knob }]}
              onPress={() => setCart((value) => ({ ...value, [dish.id]: (value[dish.id] ?? 0) + 1 }))}>
              {quantity > 0 ? <Text style={[styles.knobCount, { color: accentInk(accent) }]}>{quantity}</Text>
                : <Svg width={24} height={24} viewBox="0 0 24 24"><Path d="M12 5v14M5 12h14" stroke={palette.ink} strokeWidth={2} strokeLinecap="round" /></Svg>}
            </FastPressable>}
          </View>
          <View style={styles.cardText}>
            <View style={styles.priceRow}>
              <Text style={[styles.price, { color: price.sale ? palette.sale : palette.ink }]}>{dish.variants.length > 0 ? `от ${label}` : label}</Text>
              {price.sale ? <Text style={[styles.oldPrice, { color: palette.dim }]}>{money(price.unit)}</Text> : null}
            </View>
            <Text numberOfLines={2} style={[styles.dishName, { color: palette.ink }]}>{dish.name}</Text>
            {dish.description ? <Text numberOfLines={1} style={[styles.description, { color: palette.dim }]}>{dish.description}</Text> : null}
          </View>
        </View>;
      })}
    </View>
  </View>);

  if (still) {
    return <ThemeScope mode="light"><View pointerEvents="none" style={[styles.screen, { backgroundColor: palette.bg }]}>
      <View style={[styles.stillBar, { backgroundColor: palette.surface }]}>
        <Logo key={menu.logoUrl ?? ''} url={menu.logoUrl} size={36} />
        <Text numberOfLines={1} style={[styles.stillName, { color: palette.ink }]}>{menu.name}</Text>
      </View>
      {tabs}
      {grid}
    </View></ThemeScope>;
  }

  return <ThemeScope mode="light"><View style={[styles.screen, { backgroundColor: palette.bg }]}>
    <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} stickyHeaderIndices={[1]} contentContainerStyle={styles.scroll}>
      <View style={[styles.header, { backgroundColor: palette.surface }]}>
        <View style={styles.headerRow}>
          <View style={styles.logoBox}><Logo key={menu.logoUrl ?? ''} url={menu.logoUrl} size={36} /></View>
          {onToggleTheme ? <FastPressable accessibilityRole="button" accessibilityLabel={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            style={styles.logoBox} onPress={onToggleTheme}><ThemeIcon dark={theme === 'dark'} color={palette.ink} /></FastPressable> : null}
        </View>
        <Text style={[styles.name, { color: palette.ink }]}>{menu.name}</Text>
        <MetaRow menu={menu} palette={palette} />
        {menu.slides.length > 0 ? <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} style={styles.slides}
          contentContainerStyle={styles.slidesContent}>
          {menu.slides.map((slide) => <Image key={slide.id} source={{ uri: resolveApiImage(slide.imageUrl) ?? undefined }}
            style={[styles.slide, { backgroundColor: palette.soft }, menu.slides.length === 1 && styles.slideOnly]} resizeMode="cover" />)}
        </ScrollView> : null}
      </View>
      {tabs}
      {grid}
    </ScrollView>
    {count > 0 && !viewOnly ? <FastPressable accessibilityRole="button" style={[styles.cart, { backgroundColor: accent }]} onPress={() => setCart({})}>
      <Text style={[styles.cartText, { color: accentInk(accent) }]}>{`Корзина · ${count}`}</Text>
      <Text style={[styles.cartText, { color: accentInk(accent) }]}>{money(total)}</Text>
    </FastPressable> : null}
  </View></ThemeScope>;
}

/**
 * Предпросмотр меню гостя в рамке телефона 393×852, уменьшенный под место на экране.
 * Листается, переключает категории и тему; корзина живёт только здесь — заказ не отправляется.
 */
export function QrPhonePreview({ menu, theme, onToggleTheme }: { menu: QrPreviewMenu; theme: QrTheme; onToggleTheme: () => void }) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const scale = Math.max(MIN_SCALE, Math.min(1, (width || PHONE_W) / PHONE_W, (window.height - RESERVED_H) / PHONE_H));
  return <View style={styles.stage} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
    {width > 0 ? <Scaled width={PHONE_W} height={PHONE_H} scale={scale}>
      <View style={styles.phone}>
        <View style={styles.phoneScreen}><QrGuestScreen menu={menu} theme={theme} onToggleTheme={onToggleTheme} /></View>
      </View>
    </Scaled> : null}
  </View>;
}

const styles = StyleSheet.create({
  stage: { width: '100%', alignItems: 'center' },
  phone: { width: PHONE_W, height: PHONE_H, borderWidth: BEZEL, borderColor: '#17181c', borderRadius: 52, backgroundColor: '#17181c', overflow: 'hidden' },
  phoneScreen: { flex: 1, borderRadius: 43, overflow: 'hidden' },
  screen: { flex: 1, width: SCREEN_W },
  scroll: { paddingBottom: 96 },
  header: { borderBottomLeftRadius: 26, borderBottomRightRadius: 26, paddingBottom: 22 },
  headerRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingTop: 5 },
  logoBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  logoFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#090A0C' },
  name: { marginHorizontal: 16, marginTop: 6, marginBottom: 14, fontSize: 34, lineHeight: 42, fontWeight: '700', letterSpacing: -0.6 },
  meta: { marginHorizontal: 16, minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 10 },
  metaRule: { width: 1, height: 25 },
  metaCell: { flexShrink: 0, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaCellGrow: { flexShrink: 1 },
  metaCellText: { minWidth: 0, flexShrink: 1 },
  metaCellTitle: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  metaCaptionRow: { flexDirection: 'row', alignItems: 'center' },
  metaCellCaption: { flexShrink: 1, fontSize: 12, lineHeight: 17 },
  metaDots: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  slides: { marginTop: 16 },
  slidesContent: { paddingHorizontal: 16, gap: 10 },
  slide: { width: 300, aspectRatio: 16 / 9, borderRadius: 20 },
  slideOnly: { width: SCREEN_W - 32 },
  tabs: { flexGrow: 0 },
  tabsContent: { paddingHorizontal: 16, gap: 22, paddingTop: 8 },
  tab: { height: 38, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabText: { fontSize: 16, lineHeight: 23 },
  tabTextActive: { fontWeight: '500' },
  section: { paddingHorizontal: 16, paddingTop: 20 },
  sectionTitle: { marginBottom: 12, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 18 },
  card: { width: (SCREEN_W - 32 - 12) / 2 },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 24, overflow: 'hidden' },
  knob: { position: 'absolute', right: 8, bottom: 8, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000000', shadowOpacity: 0.14, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  knobCount: { fontSize: 15, fontWeight: '700' },
  cardText: { paddingHorizontal: 5, paddingTop: 8 },
  priceRow: { minHeight: 22, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
  price: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  oldPrice: { fontSize: 11, lineHeight: 17, textDecorationLine: 'line-through' },
  dishName: { marginTop: 1, fontSize: 13, lineHeight: 17 },
  description: { marginTop: 1, fontSize: 12, lineHeight: 16 },
  stillBar: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  stillName: { flex: 1, minWidth: 0, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  cart: { position: 'absolute', left: 16, right: 16, bottom: 20, height: 56, borderRadius: 28, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', paddingHorizontal: 22, shadowColor: '#000000', shadowOpacity: 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  cartText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
});
