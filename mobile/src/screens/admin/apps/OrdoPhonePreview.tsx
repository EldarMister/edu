// Port of PWA features/admin/pages/apps/OrdoPhonePreview.tsx (+ the page rules of ordo.css).
import React, { createContext, useContext, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { ThemeScope } from '@/theme';
import { PhoneStage, SCREEN_H, SCREEN_W } from '../qr/PhoneStage';
import type { OrdoGuestPage } from './ordoForm';
import {
  guestSections, pagePosition, percentOff, PINNED, promotionSize, promotionTerms, som, TABS, tileOf, type GuestDish, type GuestSection,
} from './ordoGuest';

type Theme = 'light' | 'dark';

/** Colours of the guests' app (ordo.css `.ordo-app`); `glass` is denser than the PWA's: nothing blurs the page behind it here. */
const PALETTE = {
  light: { page: '#ffffff', card: '#f5f5f5', line: '#e8e8e8', text: '#181818', soft: '#6b6b6b', drop: 'rgba(0, 0, 0, 0.075)',
    glass: 'rgba(252, 252, 252, 0.86)', shadow: '0 8px 22px rgba(0, 0, 0, 0.1), 0 1px 4px rgba(0, 0, 0, 0.06)' },
  dark: { page: '#0e0e0f', card: '#1b1b1d', line: '#2c2c2f', text: '#f4f4f5', soft: '#a0a0a6', drop: 'rgba(255, 255, 255, 0.14)',
    glass: 'rgba(56, 56, 60, 0.86)', shadow: '0 4px 14px rgba(0, 0, 0, 0.26)' },
} as const;
const Palette = createContext<(typeof PALETTE)[Theme]>(PALETTE.light);

const PAGE_PADDING = 14;
const COLUMN = (SCREEN_W - PAGE_PADDING * 2 - 12) / 2;

const ICONS = {
  back: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  search: 'M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6zM15.8 15.8l4.4 4.4',
  map: 'M12 21s6.8-6.2 6.8-11.2A6.8 6.8 0 0 0 5.2 9.8C5.2 14.8 12 21 12 21zM12 12.4a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  phone: 'M8.6 4.2H6A1.8 1.8 0 0 0 4.2 6c0 7.6 6.2 13.8 13.8 13.8a1.8 1.8 0 0 0 1.8-1.8v-2.6l-4-1.7-1.8 1.9a12 12 0 0 1-5.6-5.6l1.9-1.8z',
  bowl: 'M3.8 11.5h16.4a8.2 8.2 0 0 1-5 7.5v1.2H8.8V19a8.2 8.2 0 0 1-5-7.5zM9 8.2c0-1.4 1.4-1.6 1.4-3M13.4 8.2c0-1.4 1.4-1.6 1.4-3',
};
function Icon({ name, size = 22, weight = 1.8, color }: { name: keyof typeof ICONS; size?: number; weight?: number; color?: string }) {
  const palette = useContext(Palette);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? palette.text} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round">
      <Path d={ICONS[name]} />
    </Svg>
  );
}

/** Text of the guest's screen: a picture of the phone, so it keeps its pixel size and is not translated. */
function T({ tone = 'text', style, children, numberOfLines }: {
  tone?: 'text' | 'soft' | 'page'; style?: StyleProp<TextStyle>; children: React.ReactNode; numberOfLines?: number;
}) {
  const color = useContext(Palette)[tone];
  return <Text allowFontScaling={false} numberOfLines={numberOfLines} style={[styles.text, tone === 'soft' && styles.small, { color }, style]}>{children}</Text>;
}

/** Логотип заведения, а без него — буква на цветной плитке, как в приложении. */
export function OrdoLogo({ src, name, size, theme = 'light', style }: {
  src: string | null; name: string; size: number; theme?: Theme; style?: StyleProp<ViewStyle>;
}) {
  const { letter, background, color } = tileOf(name, theme);
  return (
    <ThemeScope mode="light">
      <View style={[styles.logo, { width: size, height: size, borderRadius: size / 2 }, src ? null : { backgroundColor: background }, style]}>
        {src ? <Image source={{ uri: src }} style={styles.fill} resizeMode="cover" />
          : <Text allowFontScaling={false} style={{ color, fontSize: size * 0.36, lineHeight: size * 0.44, fontWeight: '600' }}>{letter}</Text>}
      </View>
    </ThemeScope>
  );
}

/** CSS `linear-gradient(color solid%, transparent)` over the width of the phone. */
function Fade({ id, color, solid, opacity = 1, height }: { id: string; color: string; solid: number; opacity?: number; height: number }) {
  return (
    <Svg width={SCREEN_W} height={height} style={styles.fade} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={solid} stopColor={color} stopOpacity={opacity} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width={SCREEN_W} height={height} fill={`url(#${id})`} />
    </Svg>
  );
}

/**
 * Предпросмотр страницы заведения в ordo +: тот же экран, что в приложении (`loyalty/src/screens/RestaurantScreen.tsx` в ветке
 * ordo), свёрстанный для кабинета. Листается, ищет, открывает блюда и «О заведении».
 */
export function OrdoPhonePreview({ page, theme }: { page: OrdoGuestPage; theme: Theme }) {
  return (
    <PhoneStage>
      <ThemeScope mode="light">
        <Palette.Provider value={PALETTE[theme]}><OrdoPage page={page} theme={theme} /></Palette.Provider>
      </ThemeScope>
    </PhoneStage>
  );
}

const START = { section: 0, pinned: false, named: false, below: false };

function OrdoPage({ page, theme }: { page: OrdoGuestPage; theme: Theme }) {
  const palette = useContext(Palette);
  const scroller = useRef<ScrollViewInstance>(null);
  const marks = useRef({ tabs: Infinity, name: Infinity, who: Infinity, sections: new Map<string, number>() });
  const [search, setSearch] = useState<string | null>(null);
  const [at, setAt] = useState(START);
  const [dish, setDish] = useState<GuestDish | null>(null);
  const [about, setAbout] = useState(false);
  const sections = useMemo(() => guestSections(page.menu, search ?? ''), [page.menu, search]);
  const cover = search === null ? page.cover : null;
  const query = search?.trim();

  const headings = () => sections.map(({ id }) => marks.current.sections.get(id) ?? Infinity);
  function follow(top: number, height: number, content: number) {
    const { tabs, name, who } = marks.current;
    const next = pagePosition({ tabs: sections.length > 1 ? tabs : Infinity, name, who, headings: headings() }, { top, height, content });
    setAt((current) => (current.section === next.section && current.pinned === next.pinned && current.named === next.named && current.below === next.below
      ? current : next));
  }
  function jump(section: number) {
    const heading = headings()[section];
    if (Number.isFinite(heading)) scroller.current?.scrollTo({ y: Math.max(0, heading - PINNED - TABS), animated: true });
  }
  function toggleSearch() {
    setSearch(search === null ? '' : null);
    scroller.current?.scrollTo({ y: 0, animated: false });
    setAt(START);
  }

  const promotions = page.promotions.length > 0 && !query;
  return (
    <View style={[styles.app, { backgroundColor: palette.page }]}>
      <ScrollView ref={scroller} nestedScrollEnabled showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
        contentContainerStyle={styles.page}
        onScroll={({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => follow(contentOffset.y, layoutMeasurement.height, contentSize.height)}>
        {cover ? (
          <View style={[styles.cover, { backgroundColor: palette.card }]}>
            <Image source={{ uri: cover }} style={styles.fill} resizeMode="cover" />
            <Fade id="ordo-cover" color="#000000" solid={0} opacity={0.5} height={80} />
          </View>
        ) : null}
        <View style={[styles.who, cover ? styles.whoCovered : null]} onLayout={(event) => { marks.current.who = event.nativeEvent.layout.y; }}>
          {/* Логотип стоит на краю фотографии. */}
          <View style={cover ? [styles.ring, { backgroundColor: palette.page }] : undefined}>
            <OrdoLogo src={page.logo} name={page.name} size={cover ? 72 : 64} theme={theme} />
          </View>
          <View style={[styles.pill, { backgroundColor: palette.text }]}><T tone="page" style={styles.pillText}>Выбрать</T></View>
        </View>
        <View onLayout={(event) => { marks.current.name = event.nativeEvent.layout.y; }} style={styles.nameBox}>
          <T style={styles.name}>{page.name}</T>
        </View>
        <View style={styles.facts}>
          <T style={styles.reward}>{page.reward}</T>
          <View style={[styles.factsRule, { backgroundColor: palette.line }]} />
          <FastPressable accessibilityRole="button" style={styles.factsAbout} onPress={() => setAbout(true)}>
            <Icon name="map" size={25} />
            <View style={styles.factsText}>
              <T numberOfLines={1} style={styles.reward}>{page.address || 'О заведении'}</T>
              {page.address ? <T tone="soft" numberOfLines={1}>О заведении</T> : null}
            </View>
            <Icon name="next" size={13} />
          </FastPressable>
        </View>
        {search !== null ? (
          <TextInput autoFocus accessibilityLabel="Поиск по меню" placeholder="Поиск по меню" placeholderTextColor={palette.soft} maxLength={60}
            allowFontScaling={false} value={search} onChangeText={setSearch} style={[styles.search, { backgroundColor: palette.card, color: palette.text }]} />
        ) : null}
        {promotions ? (
          <>
            <T style={styles.heading}>Акции</T>
            <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.promotions}>
              {page.promotions.map((promotion) => (
                <View key={promotion.id} style={[styles.promotion, page.promotions.length === 1 && styles.promotionOnly, { backgroundColor: palette.card }]}>
                  <T style={styles.promotionSize}>{promotionSize(promotion)}</T>
                  <T style={styles.bold}>{promotion.name}</T>
                  {promotionTerms(promotion).map((line) => <T key={line} tone="soft">{line}</T>)}
                </View>
              ))}
            </ScrollView>
          </>
        ) : null}
        {sections.length > 1 ? (
          <View style={styles.tabsBox} onLayout={(event) => { marks.current.tabs = event.nativeEvent.layout.y; }}>
            {at.pinned ? null : <SectionTabs sections={sections} current={at.section} onPick={jump} />}
          </View>
        ) : null}
        {sections.map(({ id, name, dishes }) => (
          <View key={id} onLayout={(event) => { marks.current.sections.set(id, event.nativeEvent.layout.y + HEADING_TOP); }}>
            <T numberOfLines={1} style={styles.heading}>{name}</T>
            <View style={styles.dishes}>{dishes.map((one) => <DishCard key={one.id} dish={one} onOpen={setDish} />)}</View>
          </View>
        ))}
        {sections.some(({ dishes }) => dishes.some(({ photo }) => photo)) ? (
          <T tone="soft" style={styles.foot}>Фото блюд могут немного отличаться от того, что подадут.</T>
        ) : null}
        {page.menu && sections.length === 0 ? (
          <View style={[styles.none, { backgroundColor: palette.card }]}>
            <T tone="soft" style={styles.noneText}>{query ? 'Ничего не нашлось. Измените запрос.' : 'Ресторан ещё не показал своё меню.'}</T>
          </View>
        ) : null}
      </ScrollView>

      {/* PWA `position: sticky; top: 100px`: past the buttons the tabs are drawn over the page. */}
      {at.pinned && sections.length > 1 ? (
        <View style={styles.tabsPinned}><SectionTabs sections={sections} current={at.section} onPick={jump} /></View>
      ) : null}

      {/* Парящие кнопки: под закреплёнными вкладками страница не просвечивает. */}
      <View style={[styles.bar, at.pinned && { backgroundColor: palette.page }]} pointerEvents="box-none">
        {at.pinned || (cover && !at.below) ? null : <Fade id="ordo-bar" color={palette.page} solid={0.6} height={PINNED} />}
        <Glass><Icon name="back" weight={2} /></Glass>
        <T numberOfLines={1} style={styles.barName}>{at.named ? page.name : ''}</T>
        <FastPressable accessibilityRole="button" accessibilityLabel={search === null ? 'Поиск по меню' : 'Закрыть поиск'} onPress={toggleSearch}>
          <Glass><Icon name={search === null ? 'search' : 'close'} /></Glass>
        </FastPressable>
      </View>
      {page.phone && search === null ? (
        <Glass style={styles.call}><Icon name="phone" size={21} /><T style={styles.bold}>Позвонить</T></Glass>
      ) : null}

      {dish ? (
        <Sheet label={dish.name} onClose={() => setDish(null)}>
          {dish.photo ? <Image source={{ uri: dish.photo }} style={styles.sheetPhoto} resizeMode="cover" /> : null}
          <T style={styles.sheetTitle}>{dish.name}</T>
          <Price dish={dish} />
          {dish.description ? <T style={styles.sheetText}>{dish.description}</T> : null}
          {dish.variants.length > 0 ? (
            <Group rows={dish.variants.map((one) => ({
              key: one.name,
              node: <>
                <T style={styles.groupName}>{one.name}</T>
                <View style={styles.groupValue}>
                  {one.oldPrice !== null ? <T tone="soft" style={[styles.old, styles.numbers]}>{som(one.oldPrice)}</T> : null}
                  <T style={[styles.bold, styles.numbers]}>{som(one.price)}</T>
                </View>
              </>,
            }))} />
          ) : null}
        </Sheet>
      ) : null}
      {about ? (
        <Sheet label="О заведении" onClose={() => setAbout(false)}>
          <OrdoLogo src={page.logo} name={page.name} size={64} theme={theme} />
          <T style={[styles.sheetTitle, styles.sheetTitleLogo]}>{page.name}</T>
          {page.contacts.length > 0 ? (
            <Group stacked rows={page.contacts.map(({ label, value }) => ({ key: label, node: <><T tone="soft">{label}</T><T>{value}</T></> }))} />
          ) : null}
        </Sheet>
      ) : null}
    </View>
  );
}

/** Выбранная вкладка остаётся на виду, соседние видны с обеих сторон. */
function SectionTabs({ sections, current, onPick }: { sections: GuestSection[]; current: number; onPick: (index: number) => void }) {
  const palette = useContext(Palette);
  const row = useRef<ScrollViewInstance>(null);
  const places = useRef<Array<{ x: number; width: number } | undefined>>([]);
  const reveal = (index: number) => {
    const place = places.current[index];
    if (place) row.current?.scrollTo({ x: Math.max(0, place.x - (SCREEN_W - place.width) / 2), animated: false });
  };
  React.useEffect(() => reveal(current), [current]);
  return (
    <ScrollView ref={row} horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      style={[styles.tabs, { backgroundColor: palette.page }]} contentContainerStyle={styles.tabsRow}>
      {sections.map(({ id, name }, index) => {
        const selected = index === current;
        return (
          <FastPressable key={id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onPick(index)}
            onLayout={(event) => {
              places.current[index] = event.nativeEvent.layout;
              if (selected) reveal(index);
            }}
            style={[styles.tab, { backgroundColor: selected ? palette.text : palette.card }]}>
            <T tone={selected ? 'page' : 'text'} style={styles.pillText}>{name}</T>
          </FastPressable>
        );
      })}
    </ScrollView>
  );
}

function DishCard({ dish, onOpen }: { dish: GuestDish; onOpen: (dish: GuestDish) => void }) {
  const palette = useContext(Palette);
  const off = percentOff(dish);
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={dish.name} style={styles.dish} onPress={() => onOpen(dish)}>
      <View style={[styles.dishPhoto, { backgroundColor: palette.card }]}>
        {dish.photo ? <Image source={{ uri: dish.photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          : <Icon name="bowl" size={38} weight={1.5} color={palette.drop} />}
        {off > 0 ? <View style={[styles.off, { backgroundColor: palette.text }]}><T tone="page" style={styles.pillText}>{`−${off}%`}</T></View> : null}
      </View>
      <View style={styles.dishText}>
        <Price dish={dish} />
        <T numberOfLines={2} style={styles.dishName}>{dish.name}</T>
        {dish.description ? <T tone="soft" numberOfLines={1} style={styles.dishDescription}>{dish.description}</T> : null}
      </View>
    </FastPressable>
  );
}

function Price({ dish: { price, oldPrice, per, variants } }: { dish: GuestDish }) {
  return (
    <View style={styles.price}>
      <T numberOfLines={1} style={[styles.bold, styles.numbers]}>{variants.some((one) => one.price !== price) ? `от ${som(price)}` : som(price)}</T>
      {oldPrice !== null ? <T tone="soft" numberOfLines={1} style={[styles.old, styles.numbers]}>{som(oldPrice)}</T> : null}
      {per ? <T tone="soft" numberOfLines={1}>{per}</T> : null}
    </View>
  );
}

/** PWA `.ordo-group`: rows of a card with lines between them. */
function Group({ rows, stacked = false }: { rows: { key: string; node: React.ReactNode }[]; stacked?: boolean }) {
  const palette = useContext(Palette);
  return (
    <View style={[styles.group, { backgroundColor: palette.card }]}>
      {rows.map(({ key, node }, index) => (
        <View key={key} style={[styles.groupRow, stacked && styles.groupRowStacked, index > 0 && { borderTopWidth: 1, borderTopColor: palette.line }]}>{node}</View>
      ))}
    </View>
  );
}

function Glass({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const palette = useContext(Palette);
  return <View style={[styles.glass, { backgroundColor: palette.glass, boxShadow: palette.shadow }, style]}>{children}</View>;
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const palette = useContext(Palette);
  return (
    <View style={styles.scrim}>
      <Pressable accessibilityRole="button" accessibilityLabel="Закрыть" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View accessibilityViewIsModal accessibilityLabel={label} style={[styles.sheet, { backgroundColor: palette.page }]}>
        <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>{children}</ScrollView>
        <FastPressable accessibilityRole="button" accessibilityLabel="Закрыть" style={styles.sheetClose} onPress={onClose}>
          <Glass><Icon name="close" weight={2} /></Glass>
        </FastPressable>
      </View>
    </View>
  );
}

const HEADING_TOP = 24;

const styles = StyleSheet.create({
  app: { flex: 1, width: SCREEN_W, overflow: 'hidden', borderRadius: 43 },
  fill: { width: '100%', height: '100%' },
  fade: { position: 'absolute', left: 0, top: 0 },
  text: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  bold: { fontWeight: '600' },
  numbers: { fontVariant: ['tabular-nums'] },
  old: { textDecorationLine: 'line-through' },
  logo: { flexShrink: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },

  page: { paddingHorizontal: PAGE_PADDING, paddingBottom: 92 },
  bleed: { marginHorizontal: -PAGE_PADDING, flexGrow: 0 },
  cover: { height: 261, marginHorizontal: -PAGE_PADDING },
  // The room for the buttons is here, not on the page: on the page it would move the pinned tabs.
  who: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 114 },
  whoCovered: { alignItems: 'flex-end', marginTop: -40, paddingTop: 0 },
  ring: { margin: -4, padding: 4, borderRadius: 40 },
  pill: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 18 },
  pillText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  nameBox: { marginTop: 12 },
  name: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8 },
  facts: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  reward: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  factsRule: { width: 1, height: 26 },
  factsAbout: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  factsText: { flexShrink: 1, minWidth: 0 },
  search: { height: 50, marginTop: 18, paddingHorizontal: 16, paddingVertical: 0, borderRadius: 16, fontFamily: 'Inter', fontSize: 16 },
  heading: { marginTop: HEADING_TOP, marginBottom: 10, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  promotions: { gap: 10, paddingHorizontal: PAGE_PADDING },
  promotion: { width: (SCREEN_W - PAGE_PADDING * 2) * 0.8, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 22 },
  promotionOnly: { width: SCREEN_W - PAGE_PADDING * 2 },
  promotionSize: { marginBottom: 2, fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.5 },
  tabsBox: { height: TABS, marginTop: 24, marginHorizontal: -PAGE_PADDING },
  tabsPinned: { position: 'absolute', left: 0, right: 0, top: PINNED, height: TABS },
  tabs: { height: TABS, flexGrow: 0 },
  tabsRow: { alignItems: 'flex-start', gap: 8, paddingHorizontal: PAGE_PADDING },
  tab: { height: 36, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 18 },
  dishes: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 18 },
  dish: { width: COLUMN },
  dishPhoto: { width: COLUMN, height: COLUMN, marginBottom: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 22 },
  off: { position: 'absolute', top: 10, left: 10, paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10 },
  dishText: { paddingHorizontal: 4 },
  dishName: { fontSize: 14, lineHeight: 18 },
  dishDescription: { lineHeight: 17 },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  foot: { paddingTop: 14, paddingHorizontal: 40, textAlign: 'center' },
  none: { marginTop: 22, paddingVertical: 18, paddingHorizontal: 16, borderRadius: 22 },
  noneText: { fontSize: 16, lineHeight: 22 },

  bar: { position: 'absolute', left: 0, right: 0, top: 0, height: PINNED, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: 12, paddingTop: 48, paddingHorizontal: PAGE_PADDING },
  barName: { flex: 1, minWidth: 0, fontSize: 17, lineHeight: 46, fontWeight: '600', textAlign: 'center' },
  glass: { width: 46, height: 46, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 27 },
  call: { position: 'absolute', right: 16, bottom: 20, width: 'auto', height: 54, flexDirection: 'row', gap: 9, paddingHorizontal: 22 },
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.32)' },
  sheet: { maxHeight: SCREEN_H * 0.88, overflow: 'hidden', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  sheetContent: { paddingTop: 22, paddingHorizontal: 18, paddingBottom: 34 },
  sheetClose: { position: 'absolute', top: 14, right: 14 },
  sheetPhoto: { width: SCREEN_W, aspectRatio: 1.25, marginTop: -22, marginHorizontal: -18, marginBottom: 18 },
  sheetTitle: { marginRight: 48, marginBottom: 4, fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.4 },
  sheetTitleLogo: { marginTop: 12 },
  sheetText: { marginTop: 12 },
  group: { marginTop: 22, paddingHorizontal: 16, borderRadius: 22 },
  groupRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 10 },
  groupRowStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 0 },
  groupName: { flexShrink: 1 },
  groupValue: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
});
