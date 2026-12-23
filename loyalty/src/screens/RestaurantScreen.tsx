import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { FlatList, Pressable, ScrollView, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StackScreenProps } from '@react-navigation/stack';
import { useMenu, useRestaurants, useSetJoined, type Dish, type Promotion, type Restaurant } from '@/api';
import { AboutSheet, callTo } from '@/components/AboutSheet';
import { Cover } from '@/components/Cover';
import { CARD, DishCard, DishSheet } from '@/components/Dish';
import { Icon } from '@/components/icons';
import { Field } from '@/components/NameForm';
import { LoadState, Note, Pill, Section, Tile } from '@/components/parts';
import { GlassButton } from '@/components/Press';
import { Header, useBars } from '@/components/Screen';
import { DishBones, PlaceBones } from '@/components/Skeleton';
import { T } from '@/components/Text';
import { number, som } from '@/lib/format';
import { menuRows, menuSections, type MenuRow } from '@/lib/menu';
import { promotionSize, promotionTerms } from '@/lib/promotion';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useStrings } from '@/settings';
import { fonts, layout } from '@/theme';

const BETWEEN = 12;
const TITLE = { top: 24, line: 28, bottom: 10 };
/** The tabs with the room under them, and between them and the floating controls once they are pinned. */
const TABS = 50;
const PINNED_GAP = 6;
/** While the page runs to a tapped section, the tabs do not name the ones on the way. */
const RUN = 700;

/**
 * What a restaurant has to offer. It is laid out as the QR menu and the online menu of EDU POS
 * (`frontend/src/features/qr/MenuScreen.tsx`): the head, the promotions, the sections as tabs that follow the page, dishes in two columns.
 */
export function RestaurantScreen({ navigation, route }: StackScreenProps<StackParams, 'Restaurant'>) {
  const styles = useStyles();
  const t = useStrings();
  const { id } = route.params;
  const restaurants = useRestaurants();
  const restaurant = restaurants.data?.find((r) => r.id === id);
  const query = useMenu(id);
  const menu = query.data;
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { top } = useBars();
  const page = Math.min(width, layout.maxWidth);
  const column = page - layout.margin * 2;
  const [searching, setSearching] = useState(false);
  const [coverless, setCoverless] = useState(false);
  const cover = coverless || searching ? null : restaurant?.cover;
  const coverHeight = cover ? Math.round((page * 9) / 16) + insets.top : 0;

  const [words, setWords] = useState('');
  const [dish, setDish] = useState<Dish | null>(null);
  const [about, setAbout] = useState(false);
  const closeDish = useCallback(() => setDish(null), []);
  const closeAbout = useCallback(() => setAbout(false), []);

  const sections = useMemo(() => menuSections(menu?.categories ?? [], words, t.discounted), [menu, words, t]);
  // The letters grow with the phone's setting as far as `T` lets them.
  const scale = Math.min(fontScale, 1.3);
  const { rows, places, ends } = useMemo(() => {
    const list = menuRows(sections, {
      title: TITLE.top + TITLE.bottom + TITLE.line * scale, photo: (column - BETWEEN) / 2, gap: 18,
      words: CARD.top + (CARD.price + CARD.name * 2) * scale, description: CARD.description * scale,
    });
    let y = 0;
    const tops = list.map((row) => { y += row.height; return y - row.height; });
    return { rows: list, places: tops, ends: sections.map((_, i) => tops[list.findIndex(({ section }) => section === i)]!) };
  }, [sections, column, scale]);

  const list = useRef<ComponentRef<typeof FlatList<MenuRow>>>(null);
  const [head, setHead] = useState(0);
  const [nameEnd, setNameEnd] = useState(150);
  const start = top + 20 + head;
  // Where the page stands when the tabs come to their place under the controls.
  const pin = start - TABS - top - PINNED_GAP;
  const runTill = useRef(0);
  const y = useRef(0);
  const [at, setAt] = useState({ section: 0, pinned: false, named: false, below: false });
  const follow = useCallback((end = false) => {
    const now = y.current;
    setAt((was) => {
      const passed = ends.findLastIndex((place) => pin + place <= now + 24);
      const next = {
        section: Date.now() < runTill.current ? was.section : end && now > 0 ? ends.length - 1 : Math.max(passed, 0),
        pinned: ends.length > 1 && head > 0 && now >= pin - 0.5, named: now > nameEnd,
        // The photo has gone from under the floating controls.
        below: now > coverHeight - top,
      };
      return next.section === was.section && next.pinned === was.pinned && next.named === was.named && next.below === was.below ? was : next;
    });
  }, [coverHeight, ends, head, nameEnd, pin, top]);
  useEffect(() => follow(), [follow]);
  const jump = useCallback((section: number) => {
    runTill.current = Date.now() + RUN;
    setAt((was) => ({ ...was, section }));
    list.current?.scrollToOffset({ offset: Math.max(pin + ends[section]!, 0) });
  }, [ends, pin]);

  const search = () => {
    setSearching(!searching);
    setWords('');
    list.current?.scrollToOffset({ offset: 0 });
  };
  const looking = words.trim() !== '';
  const phone = menu?.phone;
  const onMap = restaurant && restaurant.lat !== null ? () => navigation.popTo('Tabs', { screen: 'Restaurants', params: { view: 'map', id } }) : undefined;
  const onCover = !!cover && !at.below;
  const tabs = sections.length > 1 ? <Tabs names={sections.map(({ name }) => name)} chosen={at.section} onChoose={jump} /> : null;

  return (
    <View style={styles.screen}>
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={({ key }) => key}
        getItemLayout={(_, index) => ({ index, length: rows[index]!.height, offset: start + places[index]! })}
        initialNumToRender={6}
        windowSize={7}
        renderItem={({ item }) => (
          <View style={[styles.column, { height: item.height }]}>
            {'title' in item ? <T accessibilityRole="header" numberOfLines={1} style={styles.title}>{item.title}</T> : (
              <View style={styles.pair}>
                {item.dishes.map((one) => <DishCard key={one.id} dish={one} onOpen={setDish} />)}
                {item.dishes.length < 2 ? <View style={styles.empty} /> : null}
              </View>
            )}
          </View>
        )}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={16}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          y.current = contentOffset.y;
          follow(contentOffset.y + layoutMeasurement.height >= contentSize.height - 4);
        }}
        contentContainerStyle={{ paddingTop: top + 20, paddingBottom: insets.bottom + (phone ? 92 : 28) }}
        ListHeaderComponent={
          <View style={styles.column} onLayout={({ nativeEvent }) => setHead(nativeEvent.layout.height)}>
            {cover ? (
              <View style={[styles.wide, { marginTop: -top - 20 }]}>
                <Cover uri={cover} height={coverHeight} shade={insets.top + 40} onFail={() => setCoverless(true)} />
              </View>
            ) : null}
            {restaurant ? <Head restaurant={restaurant} covered={!!cover} onAbout={() => setAbout(true)} onNamed={setNameEnd} /> : (
              <LoadState failed={restaurants.isError} onRetry={() => void restaurants.refetch()}><PlaceBones /></LoadState>
            )}
            {searching ? (
              <View style={styles.search}>
                <Field label={t.searchMenu} value={words} onChangeText={setWords} autoFocus autoCapitalize="none" returnKeyType="search" maxLength={60} />
              </View>
            ) : null}
            {menu?.promotions.length && !looking ? <Promotions list={menu.promotions} width={column} /> : null}
            {tabs ? <View style={[styles.tabs, at.pinned ? styles.unseen : null]} aria-hidden={at.pinned}>{tabs}</View> : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.column}>
            {menu ? <Section><Note text={looking ? t.nothingFound : t.noMenu} /></Section> : (
              <LoadState failed={query.isError} onRetry={() => void query.refetch()}><DishBones side={(column - BETWEEN) / 2} /></LoadState>
            )}
          </View>
        }
        ListFooterComponent={menu?.categories.some(({ dishes }) => dishes.some(({ photo }) => photo)) && rows.length
          ? <T variant="small" soft style={styles.foot}>{t.photosDiffer}</T> : undefined}
      />
      {at.pinned ? (
        <View style={[styles.pinned, { paddingTop: top + PINNED_GAP }]}><View style={styles.column}>{tabs}</View></View>
      ) : null}
      {onCover ? <StatusBar style="light" /> : null}
      <Header titled bare={onCover}>
        <GlassButton radius={layout.headerHeight / 2} label={t.back} calm={onCover} onPress={() => navigation.goBack()} style={styles.round}>
          <Icon name="back" size={22} weight={2} />
        </GlassButton>
        <View style={styles.named}>
          {at.named && restaurant ? (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}><T variant="title" numberOfLines={1}>{restaurant.name}</T></Animated.View>
          ) : null}
        </View>
        {sections.length || looking ? (
          <GlassButton radius={layout.headerHeight / 2} label={searching ? t.close : t.searchMenu} calm={onCover} onPress={search} style={styles.round}>
            <Icon name={searching ? 'close' : 'search'} size={22} weight={searching ? 2 : 1.8} />
          </GlassButton>
        ) : <View style={styles.round} />}
      </Header>
      {phone && !searching ? (
        <GlassButton radius={27} label={t.call} onPress={() => callTo(phone)} style={[styles.call, { bottom: insets.bottom + 16 }]} contentStyle={styles.callRow}>
          <Icon name="phone" size={21} />
          <T variant="strong">{t.call}</T>
        </GlassButton>
      ) : null}
      {dish && menu ? <DishSheet dish={dish} menu={menu} onOpen={setDish} onClose={closeDish} /> : null}
      {about && restaurant ? <AboutSheet restaurant={restaurant} menu={menu} onMap={onMap} onClose={closeAbout} /> : null}
    </View>
  );
}

function Head({ restaurant: r, covered, onAbout, onNamed }: { restaurant: Restaurant; covered: boolean; onAbout: () => void; onNamed: (y: number) => void }) {
  const styles = useStyles();
  const t = useStrings();
  const setJoined = useSetJoined();
  const reward = r.discountPercent ? t.discount(number(r.discountPercent)) : t.percent(number(r.cashbackPercent));
  return (
    <>
      <View style={[styles.who, covered ? styles.over : null]}>
        <View style={covered ? styles.ring : null}><Tile name={r.name} logo={r.logo} round={covered ? 72 : 64} /></View>
        <Pill
          label={r.joined ? t.chosen : t.choose}
          on={r.joined}
          accessibilityLabel={t.earnIn(r.name)}
          onPress={() => setJoined.mutate({ id: r.id, joined: !r.joined })}
        />
      </View>
      <View onLayout={({ nativeEvent: { layout: place } }) => onNamed(place.y + place.height)}>
        <T accessibilityRole="header" style={styles.name}>{r.name}</T>
      </View>
      <View style={styles.facts}>
        <Fact text={reward} under={r.discountPercent || !r.joined ? undefined : t.yours(som(r.balance))} />
        <View style={styles.between} />
        <Pressable accessibilityRole="button" accessibilityLabel={t.aboutPlace} onPress={onAbout} style={({ pressed }) => [styles.place, pressed ? styles.pressed : null]}>
          <Icon name="map" size={25} />
          <Fact text={r.address || t.aboutPlace} under={r.address ? t.aboutPlace : undefined} more />
        </Pressable>
      </View>
    </>
  );
}

/** A line, and a quiet one under it. */
function Fact({ text, under, more }: { text: string; under?: string; more?: boolean }) {
  const styles = useStyles();
  const arrow: ReactNode = more ? <Icon name="next" size={13} /> : null;
  return (
    <View style={styles.fact}>
      <View style={styles.factLine}>
        <T variant="smallStrong" numberOfLines={1} style={styles.shrink}>{text}</T>
        {under ? null : arrow}
      </View>
      {under ? <View style={styles.factLine}><T variant="small" soft numberOfLines={1} style={styles.shrink}>{under}</T>{arrow}</View> : null}
    </View>
  );
}

/** One fills the row; of several the next one is seen from behind it. */
function Promotions({ list, width }: { list: Promotion[]; width: number }) {
  const styles = useStyles();
  const t = useStrings();
  return (
    <>
      <T accessibilityRole="header" style={styles.heading}>{t.promotions}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.wide} contentContainerStyle={styles.promotions}>
        {list.map((p) => (
          <View key={p.id} style={[styles.promotion, { width: list.length > 1 ? width * 0.8 : width }]}>
            <T style={styles.size}>{promotionSize(p)}</T>
            <T variant="strong">{p.name}</T>
            {promotionTerms(p, t).map((line) => <T key={line} variant="small" soft>{line}</T>)}
          </View>
        ))}
      </ScrollView>
    </>
  );
}

/** The sections of the menu: the one on the screen is marked, a tap brings the page to another. */
function Tabs({ names, chosen, onChoose }: { names: string[]; chosen: number; onChoose: (section: number) => void }) {
  const styles = useStyles();
  const t = useStrings();
  const scroll = useRef<ScrollViewInstance>(null);
  const spots = useRef(new Map<number, { x: number; width: number }>());
  const seen = Math.min(useWindowDimensions().width, layout.maxWidth);
  const show = useCallback((animated: boolean) => {
    const spot = spots.current.get(chosen);
    // The neighbours stay in sight, so it is clear that there is more.
    if (spot) scroll.current?.scrollTo({ x: Math.max(spot.x + spot.width / 2 - seen / 2, 0), animated });
  }, [chosen, seen]);
  useEffect(() => show(true), [show]);
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      role="tablist"
      aria-label={t.menuParts}
      style={styles.wide}
      contentContainerStyle={styles.tabRow}
    >
      {names.map((name, i) => (
        <Pressable
          key={name + i}
          role="tab"
          aria-selected={i === chosen}
          onPress={() => onChoose(i)}
          onLayout={({ nativeEvent: { layout: { x, width } } }) => {
            spots.current.set(i, { x, width });
            // The row has just appeared under the controls: it opens where the other one stood.
            if (i === chosen) show(false);
          }}
          style={({ pressed }) => [styles.tab, i === chosen ? styles.on : null, pressed ? styles.pressed : null]}
        >
          <T variant="smallStrong" maxFontSizeMultiplier={1.15} style={i === chosen ? styles.onText : null}>{name}</T>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  column: { width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.margin },
  round: { width: layout.headerHeight, height: layout.headerHeight },
  named: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 12 },
  who: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  /** The logo stands on the edge of the photo. */
  over: { alignItems: 'flex-end', marginTop: -40 },
  ring: { margin: -4, marginBottom: 0, padding: 4, borderRadius: 40, backgroundColor: colors.page },
  name: { ...fonts.bold, fontSize: 32, lineHeight: 38, letterSpacing: -0.8, marginTop: 12 },
  facts: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  fact: { flexShrink: 1, minWidth: 0 },
  factLine: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  shrink: { flexShrink: 1 },
  between: { width: 1, height: 26, backgroundColor: colors.line },
  place: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  search: { marginTop: 18 },
  heading: { ...fonts.bold, fontSize: 22, lineHeight: 28, letterSpacing: -0.4, marginTop: 24, marginBottom: 10 },
  /** To both edges of the screen: the page around it has margins. */
  wide: { marginHorizontal: -layout.margin, flexGrow: 0 },
  promotions: { paddingHorizontal: layout.margin, gap: 10 },
  promotion: { backgroundColor: colors.card, borderRadius: layout.radius, paddingHorizontal: 16, paddingVertical: 14, gap: 1 },
  size: { ...fonts.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, marginBottom: 2, fontVariant: ['tabular-nums'] },
  tabs: { marginTop: 24 },
  unseen: { opacity: 0 },
  tabRow: { paddingHorizontal: layout.margin, gap: 8, height: TABS },
  tab: { height: 36, paddingHorizontal: 15, borderRadius: 18, justifyContent: 'center', backgroundColor: colors.card },
  on: { backgroundColor: colors.text },
  onText: { color: colors.page },
  pinned: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.page },
  title: { ...fonts.bold, fontSize: 22, lineHeight: TITLE.line, letterSpacing: -0.4, marginTop: TITLE.top, marginBottom: TITLE.bottom },
  pair: { flexDirection: 'row', gap: BETWEEN },
  empty: { flex: 1 },
  foot: { textAlign: 'center', paddingHorizontal: 40, paddingTop: 14 },
  call: { position: 'absolute', right: 16, height: 54 },
  callRow: { flexDirection: 'row', gap: 9, paddingHorizontal: 22 },
  pressed: { opacity: 0.55 },
}));
