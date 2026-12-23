import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useIsFocused } from '@react-navigation/native';
import { useRestaurants, useSetJoined, type Restaurant } from '@/api';
import { Glass } from '@/components/Glass';
import { OverMap } from '@/components/Glass.types';
import { LiquidBar } from '@/components/LiquidBar';
import { LoadState, Note, Pill, Row } from '@/components/parts';
import { RestaurantMap } from '@/components/RestaurantMap';
import { MapBones, RowBones } from '@/components/Skeleton';
import { Header, ScrollScreen, useBars } from '@/components/Screen';
import { T } from '@/components/Text';
import { number, som } from '@/lib/format';
import { tileOf } from '@/lib/tile';
import type { TabScreenProps } from '@/navigation/types';
import { makeStyles, useSettings, useStrings } from '@/settings';
import { layout } from '@/theme';

export function RestaurantsScreen({ navigation, route }: TabScreenProps<'Restaurants'>) {
  const styles = useStyles();
  const t = useStrings();
  const query = useRestaurants();
  const onMap = route.params?.view === 'map';
  const focused = useIsFocused();
  const { setOverMap } = useContext(OverMap);
  useEffect(() => setOverMap(onMap && focused), [onMap, focused, setOverMap]);

  const list = query.data ?? [];
  const select = useCallback((id: string) => navigation.setParams({ view: 'map', id }), [navigation]);
  const open = useCallback((id: string) => navigation.navigate('Restaurant', { id }), [navigation]);
  const header = (
    <LiquidBar
      role="radio"
      index={onMap ? 1 : 0}
      onChange={(i) => navigation.setParams({ view: i === 1 ? 'map' : 'list' })}
      items={[t.list, t.onMap].map((label) => ({ key: label, label, render: () => <T variant="smallStrong">{label}</T> }))}
      width={236}
      height={layout.headerHeight}
    />
  );

  const listed = (
    <ScrollScreen header={header}>
      <View style={styles.group}>
        {!query.data ? <LoadState failed={query.isError} onRetry={() => void query.refetch()}><RowBones count={6} lines={2} right="pill" /></LoadState> : null}
        {query.data && list.length === 0 ? <Note text={t.noRestaurants} /> : null}
        {list.map((r, i) => <RestaurantRow key={r.id} restaurant={r} first={i === 0} onOpen={open} />)}
      </View>
    </ScrollScreen>
  );

  // Once opened, the map stays under the list: it does not start anew each time.
  const [opened, setOpened] = useState(onMap);
  if (onMap && !opened) setOpened(true);
  return (
    <View style={styles.fill}>
      {opened ? (
        <View style={StyleSheet.absoluteFill} aria-hidden={!onMap} accessibilityElementsHidden={!onMap} importantForAccessibility={onMap ? 'auto' : 'no-hide-descendants'}>
          {query.data ? <OnMap list={list} current={list.find((r) => r.id === route.params?.id) ?? list.find((r) => r.lat !== null)} onSelect={select} onOpen={open} /> : <MapBones />}
        </View>
      ) : null}
      {onMap ? (
        <>
          {query.isError && !query.data ? (
            <View style={styles.middle}><View style={[styles.group, styles.page]}><LoadState failed onRetry={() => void query.refetch()} /></View></View>
          ) : null}
          <Header>{header}</Header>
        </>
      ) : <View style={[StyleSheet.absoluteFill, styles.page]}>{listed}</View>}
    </View>
  );
}

const CARD_ROOM = 104;

/** The map may be slow, but not for ever: after this the guest is told so. */
const TOO_LONG = 10_000;

/** The map's licence asks for these two links. */
const CREDITS = [['© OpenMapTiles', 'https://openmaptiles.org/'], ['© OpenStreetMap', 'https://www.openstreetmap.org/copyright']] as const;

function OnMap({ list, current, onSelect, onOpen }: {
  list: Restaurant[];
  current?: Restaurant;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  const { colors, lang, t } = useSettings();
  const { top, bottom } = useBars();
  const places = useMemo(
    () => list.flatMap(({ id, name, logo, lat, lng }) => (lat === null || lng === null ? [] : { id, name, logo, lat, lng, tile: tileOf(name, colors.dark) })),
    [list, colors.dark],
  );
  const [state, setState] = useState<'waiting' | 'late' | 'drawn'>('waiting');
  const drawn = useCallback(() => setState('drawn'), []);
  useEffect(() => {
    const timer = setTimeout(() => setState((now) => (now === 'waiting' ? 'late' : now)), TOO_LONG);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.town}>
      {/* The map fills the screen: its pins keep clear of what floats over it. */}
      <RestaurantMap
        places={places}
        selectedId={current?.id ?? null}
        dark={colors.dark}
        lang={lang}
        top={top}
        bottom={bottom + CARD_ROOM}
        onSelect={onSelect}
        onDrawn={drawn}
      />
      {state === 'waiting' ? <Animated.View exiting={FadeOut.duration(320)} style={[StyleSheet.absoluteFill, styles.cover]}><MapBones /></Animated.View> : null}
      {state === 'late' || !places.length ? (
        <Animated.View entering={FadeIn} exiting={FadeOut} style={[styles.late, { top: top + 12 }]}>
          <T variant="small" style={styles.lateText}>{state === 'late' ? t.mapFailed : t.mapEmpty}</T>
        </Animated.View>
      ) : null}
      <View style={[styles.credits, { bottom: bottom + CARD_ROOM }]}>
        {CREDITS.map(([label, url]) => (
          <Pressable key={url} accessibilityRole="link" onPress={() => void Linking.openURL(url)} hitSlop={6}>
            <T maxFontSizeMultiplier={1} soft style={styles.credit}>{label}</T>
          </Pressable>
        ))}
      </View>
      {current ? (
        <View style={[styles.place, { bottom: bottom + 12 }]}>
          <Glass radius={layout.radius} style={styles.placeCard} contentStyle={styles.placeRow}>
            <RestaurantRow restaurant={current} first onOpen={onOpen} />
          </Glass>
        </View>
      ) : null}
    </View>
  );
}

function RestaurantRow({ restaurant: r, first, onOpen }: { restaurant: Restaurant; first: boolean; onOpen: (id: string) => void }) {
  const t = useStrings();
  const setJoined = useSetJoined();
  return (
    <Row
      name={r.name}
      logo={r.logo}
      first={first}
      onPress={() => onOpen(r.id)}
      hint={t.openMenu}
      right={
        <Pill
          label={r.joined ? t.chosen : t.choose}
          on={r.joined}
          accessibilityLabel={t.earnIn(r.name)}
          onPress={() => setJoined.mutate({ id: r.id, joined: !r.joined })}
        />
      }
    >
      {r.address ? <T variant="small" soft numberOfLines={1}>{r.address}</T> : null}
      <T variant="small" soft numberOfLines={1}>
        {r.discountPercent ? t.discount(number(r.discountPercent)) : r.balance > 0 ? t.balanceHere(number(r.cashbackPercent), som(r.balance)) : t.percentHere(number(r.cashbackPercent))}
      </T>
    </Row>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1 },
  page: { backgroundColor: colors.page },
  town: { flex: 1, backgroundColor: colors.card },
  cover: { pointerEvents: 'none' },
  middle: { ...StyleSheet.absoluteFill, justifyContent: 'center', paddingHorizontal: layout.margin },
  late: { position: 'absolute', alignSelf: 'center', maxWidth: '86%', borderRadius: 18, paddingVertical: 9, paddingHorizontal: 16, backgroundColor: colors.page },
  lateText: { textAlign: 'center' },
  credits: { position: 'absolute', right: 18, flexDirection: 'row', gap: 6 },
  credit: { fontSize: 8.5, lineHeight: 14 },
  group: { backgroundColor: colors.card, borderRadius: layout.radius, paddingHorizontal: 12 },
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: layout.margin, pointerEvents: 'box-none' },
  placeCard: { width: '100%', maxWidth: layout.maxWidth - layout.margin * 2 },
  placeRow: { paddingHorizontal: 12 },
}));
