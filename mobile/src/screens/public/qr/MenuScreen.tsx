// Port of PWA features/qr/MenuScreen.tsx: the guest's main screen.
import React from 'react';
import { Linking, ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastPressable } from '@/components/FastPressable';
import { NumberTicker } from '@/components/NumberTicker';
import { Text } from '@/components/typography';
import { hasCafeInfo, menuDesign, menuInfo, orderableDishes, type QrMenu, type QrSession } from '@/services/api/qr';
import { BannerSlider } from './BannerSlider';
import { CartDishCard } from './DishCard';
import {
  IconBasketFilled, IconBowl, IconChevron, IconClose, IconDining, IconDots, IconPhone, IconPin, IconReceipt, IconSearch, IconStar, ThemeToggleIcon,
} from './icons';
import { OFFERS, menuSections, offerPercent, type MenuSection } from './sections';
import { phoneUrl } from './social';
import { DISPLAY, floatShadow, useQr } from './theme';
import { CafeLogo, Display, GuestInput, IconButton, press, useFrameWidth } from './ui';

/** Закреплённая шапка: строка с названием (52) + вкладки (45) + отступ (8). */
const STICKY_H = 105;
const NAV_H = 52;

/** Главный экран гостя: шапка заведения, акции, вкладки категорий и сетка блюд. */
export function MenuScreen({ menu, session, hasSubmittedOrder = false, onToggleTheme, onOpenOrder, onOpenSubmittedOrder, onOpenInfo, onOpenReviews }: {
  menu: QrMenu;
  session?: QrSession;
  hasSubmittedOrder?: boolean;
  onToggleTheme: () => void;
  onOpenOrder?: () => void;
  onOpenSubmittedOrder?: () => void;
  onOpenInfo: () => void;
  /** Открыть экран «Отзывы» — оценка в шапке меню. */
  onOpenReviews: () => void;
}) {
  const { t, guests, money, theme, c } = useQr();
  const insets = useSafeAreaInsets();
  const width = useFrameWidth();
  const design = menuDesign(menu);
  const [search, setSearch] = React.useState('');
  const [searching, setSearching] = React.useState(false);
  const [compact, setCompact] = React.useState(false);
  const [active, setActive] = React.useState<string | null>(null);

  const scroller = React.useRef<ScrollViewInstance>(null);
  const introHeight = React.useRef(0);
  const listTop = React.useRef(0);
  const sectionTops = React.useRef(new Map<string, number>());
  /** Пока идёт прокрутка по нажатию на вкладку, активную категорию не пересчитываем. */
  const lockUntil = React.useRef(0);

  const dishes = React.useMemo(() => orderableDishes(menu.dishes), [menu.dishes]);
  const offer = React.useMemo(() => offerPercent(dishes), [dishes]);
  const sections = React.useMemo(() => menuSections(menu.categories, dishes, search, t), [dishes, menu.categories, search, t]);
  const mounted = useGrowingCount(sections);
  const current = active && sections.some((section) => section.id === active) ? active : sections[0]?.id ?? null;

  const sync = React.useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const top = contentOffset.y;
    setCompact(top > 0 && top >= introHeight.current - NAV_H);
    if (Date.now() < lockUntil.current) return;
    const line = top + STICKY_H + 12;
    let next = sections[0]?.id ?? null;
    for (const section of sections) {
      const offset = sectionTops.current.get(section.id);
      if (offset !== undefined && listTop.current + offset <= line) next = section.id;
    }
    // В самом низу активна последняя категория, даже если она короткая.
    if (sections.length > 0 && top > 0 && top + layoutMeasurement.height >= contentSize.height - 4) next = sections[sections.length - 1].id;
    setActive(next);
  }, [sections]);

  const jump = React.useCallback((id: string) => {
    const offset = sectionTops.current.get(id);
    if (offset === undefined) return;
    lockUntil.current = Date.now() + 700;
    setActive(id);
    scroller.current?.scrollTo({ y: Math.max(0, listTop.current + offset - STICKY_H - 6), animated: true });
  }, []);
  const place = React.useCallback((id: string, y: number) => { sectionTops.current.set(id, y); }, []);

  const toggleSearch = () => {
    setSearching((value) => !value);
    setSearch('');
    scroller.current?.scrollTo({ y: 0, animated: true });
  };

  // Пока гость ищет, акция и слайдер убраны: найденное видно сразу под полем, над клавиатурой.
  const querying = search.trim().length > 0;
  const itemCount = session?.itemCount ?? 0;
  const guestCount = Math.max(1, session?.activeGuestCount ?? 1);
  const showInfo = hasCafeInfo(menu);
  const rating = menu.reviews ?? null;
  // Онлайн-меню: стола нет — под названием адрес заведения, внизу кнопка звонка.
  const table = menu.table;
  const info = menuInfo(menu);
  const address = [info.address, info.city].filter(Boolean).join(', ');
  const callHref = !table && info.phone ? phoneUrl(info.phone) : null;
  const floating = itemCount > 0 || hasSubmittedOrder;
  const bottom = Math.max(12, insets.bottom);
  const rule = <View style={[styles.rule, { backgroundColor: c.rule }]} />;

  const actions = <View style={styles.actions}>
    <IconButton label={t('Поиск по меню')} onPress={toggleSearch}><IconSearch size={26} color={c.ink} /></IconButton>
    <IconButton label={t(theme === 'dark' ? 'Светлая тема' : 'Тёмная тема')} onPress={onToggleTheme}><ThemeToggleIcon dark={theme === 'dark'} size={26} color={c.ink} /></IconButton>
  </View>;
  const logo = <View style={styles.logo}><CafeLogo src={design.logoUrl} size={36} /></View>;

  return <View style={[styles.screen, { backgroundColor: c.bg }]}>
    <ScrollView ref={scroller} style={styles.fill} contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      scrollEventThrottle={16} onScroll={sync}>
      <View onLayout={(event) => { introHeight.current = event.nativeEvent.layout.height; }} style={[styles.intro, { backgroundColor: c.surface }]}>
        <View style={styles.nav}>{logo}{actions}</View>
        <Display size={34} line={42} spacing={-0.6} style={styles.name}>{design.name}</Display>

        {table || showInfo || rating ? <View style={styles.meta}>
          {rating ? <MetaCell icon={<IconStar size={26} color={c.ink} />} text={rating.ratings > 0 ? `${rating.average.toFixed(1)} (${rating.ratings})` : t('Отзывы')}
            caption={t('Смотреть')} onPress={onOpenReviews} /> : null}
          {rating && (table || showInfo) ? rule : null}
          {table ? <MetaCell shrink icon={<IconDining size={28} color={c.ink} />} text={`${t('Стол')} ${table.number}${guestCount > 1 ? ` · ${guests(guestCount)}` : ''}`}
            caption={table.hall ?? t('Ваш стол')} />
            : showInfo ? <MetaCell shrink icon={<IconPin size={28} color={c.ink} />} text={address || info.phone || t('О заведении')} caption={t('О заведении')} onPress={onOpenInfo} /> : null}
          {table && showInfo ? <>
            {rule}
            <FastPressable accessibilityRole="button" accessibilityLabel={t('О заведении')} hitSlop={8} onPress={onOpenInfo} style={press(styles.dots)}><IconDots size={23} color={c.ink} /></FastPressable>
          </> : null}
        </View> : null}

        {searching ? <View style={[styles.search, { backgroundColor: c.soft }]}>
          <IconSearch size={22} color={c.muted} />
          <GuestInput autoFocus value={search} onChangeText={setSearch} returnKeyType="search" autoCorrect={false} placeholder={t('Поиск по меню')} accessibilityLabel={t('Поиск по меню')} style={styles.searchInput} />
          {search ? <FastPressable accessibilityRole="button" accessibilityLabel={t('Очистить поиск')} onPress={() => setSearch('')} style={press(styles.clear)}>
            <View style={[styles.clearDot, { backgroundColor: c.muted }]}><IconClose size={12} strokeWidth={3} color={c.soft} /></View>
          </FastPressable> : null}
        </View> : null}

        {offer > 0 && !querying ? <FastPressable accessibilityRole="button" onPress={() => jump(OFFERS)} style={press([styles.offer, { backgroundColor: c.offerSoft }])}>
          <IconBowl size={30} color={c.offer} />
          <Text numberOfLines={1} style={[DISPLAY, styles.offerText, { color: c.offer }]}>−{offer}% {t('ряд блюд')}</Text>
          <IconChevron size={20} strokeWidth={2.6} color={c.offer} />
        </FastPressable> : null}

        {design.slides.length > 0 && !querying ? <View style={styles.slides}><BannerSlider slides={design.slides} width={width - 32} /></View> : null}
      </View>

      <View onLayout={(event) => { listTop.current = event.nativeEvent.layout.y; }}
        style={[styles.list, { backgroundColor: c.surface, paddingBottom: (floating ? 168 : 100) + insets.bottom }]}>
        {sections.length > 1 ? <TabStrip sections={sections} active={current} onSelect={jump} /> : null}
        {sections.length === 0 ? <View style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: c.ink }]}>{t(querying ? 'Блюда не найдены' : 'Меню скоро появится.')}</Text>
          {querying ? <Text style={[styles.emptyText, { color: c.muted }]}>{t('Измените запрос.')}</Text> : null}
        </View> : <>
          {sections.slice(0, mounted).map((section) => <Section key={section.id} section={section} width={width} onPlace={place} />)}
          <Text style={[styles.photoNote, { color: c.muted }]}>{t('Фото блюд могут незначительно отличаться от реального вида.')}</Text>
        </>}
      </View>
    </ScrollView>

    {compact ? <Animated.View entering={FadeIn.duration(160)} style={[styles.sticky, { backgroundColor: c.surface }]}>
      <View style={styles.stickyRow}>
        {logo}
        <Text numberOfLines={1} style={[styles.stickyName, { color: c.ink }]}>{design.name}</Text>
        {actions}
      </View>
      {sections.length > 1 ? <TabStrip sections={sections} active={current} onSelect={jump} /> : null}
    </Animated.View> : null}

    {callHref ? <View pointerEvents="box-none" style={[styles.floating, styles.floatingEnd, { paddingBottom: bottom }]}>
      <FastPressable accessibilityRole="link" onPress={() => void Linking.openURL(callHref).catch(() => undefined)}
        style={press([styles.float, floatShadow(c), { backgroundColor: c.accent }])}>
        <IconPhone size={22} color={c.accentInk} />
        <Text style={[styles.callText, { color: c.accentInk }]}>{t('Позвонить')}</Text>
      </FastPressable>
    </View> : null}

    {floating ? <View pointerEvents="box-none" style={[styles.floating, { paddingBottom: bottom }]}>
      {hasSubmittedOrder ? <FastPressable accessibilityRole="button" onPress={onOpenSubmittedOrder}
        style={press([styles.float, styles.orders, floatShadow(c), { backgroundColor: c.surface }])}>
        <IconReceipt size={22} color={c.ink} />
        <Text style={[styles.ordersText, { color: c.ink }]}>{t('Мои заказы')}</Text>
      </FastPressable> : <View />}
      {itemCount > 0 ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Корзина')}: ${money(session?.totalAmount ?? 0)}`} onPress={onOpenOrder}
        style={press([styles.float, floatShadow(c), { backgroundColor: c.accent }])}>
        <NumberTicker value={Number(session?.totalAmount ?? 0)} format={money} style={{ fontSize: 17, fontWeight: '600', color: c.accentInk }} />
        <IconBasketFilled size={24} color={c.accentInk} />
      </FastPressable> : null}
    </View> : null}
  </View>;
}

/**
 * A menu of two hundred cards is mounted in steps: the first screens at once, the rest right after them, so the page opens
 * without a pause. Searching starts from what is already there.
 */
function useGrowingCount(sections: MenuSection[]) {
  const first = React.useMemo(() => {
    let cards = 0;
    const index = sections.findIndex((section) => (cards += section.dishes.length) >= 12);
    return index < 0 ? sections.length : index + 1;
  }, [sections]);
  const [count, setCount] = React.useState(first);
  React.useEffect(() => {
    if (count >= sections.length) return;
    const timer = setTimeout(() => setCount((value) => Math.max(value, first) + 1), 32);
    return () => clearTimeout(timer);
  }, [count, first, sections.length]);
  return Math.max(count, first);
}

const Section = React.memo(function Section({ section, width, onPlace }: { section: MenuSection; width: number; onPlace: (id: string, y: number) => void }) {
  const card = Math.floor((width - 32 - 12) / 2);
  return <View style={styles.section} onLayout={(event: LayoutChangeEvent) => onPlace(section.id, event.nativeEvent.layout.y)}>
    <Display size={25} line={32} style={styles.sectionTitle}>{section.name}</Display>
    <View style={styles.grid}>{section.dishes.map((dish) => <CartDishCard key={dish.id} dish={dish} width={card} />)}</View>
  </View>;
});

/** Полоса категорий; активная вкладка всегда видна. */
function TabStrip({ sections, active, onSelect }: { sections: MenuSection[]; active: string | null; onSelect: (id: string) => void }) {
  const { c } = useQr();
  const strip = React.useRef<ScrollViewInstance>(null);
  const lefts = React.useRef(new Map<string, number>());
  const reveal = React.useCallback((id: string | null, animated: boolean) => {
    const left = id ? lefts.current.get(id) : undefined;
    if (left !== undefined) strip.current?.scrollTo({ x: Math.max(0, left - 40), animated });
  }, []);
  React.useEffect(() => reveal(active, true), [active, reveal]);
  return <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="tablist"
    style={styles.tabStrip} contentContainerStyle={styles.tabs}>
    {sections.map((section) => {
      const selected = section.id === active;
      return <FastPressable key={section.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onSelect(section.id)}
        onLayout={(event) => {
          lefts.current.set(section.id, event.nativeEvent.layout.x);
          if (selected) reveal(section.id, false);
        }}
        style={[styles.tab, { borderBottomColor: selected ? c.ink : 'transparent' }]}>
        <Text style={[styles.tabText, { fontWeight: selected ? '500' : '400', color: selected ? c.ink : c.muted }]}>{section.name}</Text>
      </FastPressable>;
    })}
  </ScrollView>;
}

/** Ячейка под названием: крупный значок, строка и серая подпись (как «4.6 · Смотреть»). */
function MetaCell({ icon, text, caption, onPress, shrink = false }: { icon: React.ReactNode; text: string; caption: string; onPress?: () => void; shrink?: boolean }) {
  const { c } = useQr();
  const body = <>
    {icon}
    <View style={styles.metaText}>
      <Text numberOfLines={1} style={[styles.metaTitle, { color: c.ink }]}>{text}</Text>
      <View style={styles.metaCaption}>
        <Text numberOfLines={1} style={[styles.metaSmall, { color: c.muted }]}>{caption}</Text>
        {onPress ? <IconChevron size={14} color={c.muted} /> : null}
      </View>
    </View>
  </>;
  const frame = [styles.metaCell, { flexShrink: shrink ? 1 : 0 }];
  return onPress ? <FastPressable accessibilityRole="button" accessibilityLabel={`${text}. ${caption}`} onPress={onPress} style={press(frame)}>{body}</FastPressable>
    : <View style={frame}>{body}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  intro: { borderBottomLeftRadius: 26, borderBottomRightRadius: 26, paddingBottom: 22 },
  nav: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingTop: 5 },
  actions: { flexDirection: 'row', gap: 3 },
  logo: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  name: { marginHorizontal: 16, marginTop: 6, marginBottom: 14 },
  meta: { minHeight: 38, marginHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rule: { width: 1, height: 25 },
  dots: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  metaCell: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { flexShrink: 1, minWidth: 0 },
  metaTitle: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  metaCaption: { flexDirection: 'row', alignItems: 'center' },
  metaSmall: { flexShrink: 1, fontSize: 12, lineHeight: 17 },
  search: { minHeight: 48, marginHorizontal: 16, marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 16, paddingHorizontal: 12 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 11, paddingHorizontal: 0 },
  clear: { width: 36, height: 36, marginRight: -4, alignItems: 'center', justifyContent: 'center' },
  clearDot: { width: 19, height: 19, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  offer: { height: 58, marginHorizontal: 16, marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, paddingLeft: 14, paddingRight: 12 },
  offerText: { flex: 1, minWidth: 0, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  slides: { marginHorizontal: 16, marginTop: 14 },
  list: { flexGrow: 1, marginTop: 4, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 12 },
  section: { paddingTop: 12, paddingBottom: 4 },
  sectionTitle: { marginHorizontal: 16, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 18, paddingHorizontal: 16 },
  empty: { alignItems: 'center', gap: 12, paddingHorizontal: 28, paddingVertical: 64 },
  emptyTitle: { fontSize: 19, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  photoNote: { paddingHorizontal: 24, paddingTop: 32, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  tabStrip: { flexGrow: 0 },
  tabs: { gap: 22, paddingHorizontal: 16, paddingBottom: 7 },
  tab: { height: 38, borderBottomWidth: 2 },
  tabText: { fontSize: 16, lineHeight: 23 },
  sticky: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 20, paddingBottom: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 5 },
  stickyRow: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  stickyName: { flex: 1, minWidth: 0, paddingLeft: 47, fontSize: 17, lineHeight: 24, fontWeight: '700', textAlign: 'center' },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 30, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, paddingHorizontal: 8 },
  floatingEnd: { justifyContent: 'flex-end' },
  float: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 30, paddingHorizontal: 22 },
  orders: { gap: 8, paddingHorizontal: 18 },
  ordersText: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  callText: { fontSize: 16, lineHeight: 20, fontWeight: '600' },
});
