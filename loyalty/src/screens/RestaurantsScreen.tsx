import { useCallback, useContext, useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useRestaurants, useSetJoined, type Restaurant } from '@/api';
import { Glass } from '@/components/Glass';
import { OverMap } from '@/components/Glass.types';
import { LiquidBar } from '@/components/LiquidBar';
import { LoadState, Note, Pill, Row } from '@/components/parts';
import { RestaurantMap } from '@/components/RestaurantMap';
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

  if (onMap) {
    return <OnMap list={list} current={list.find((r) => r.id === route.params?.id) ?? list[0]} onSelect={select} header={header} />;
  }
  return (
    <ScrollScreen header={header}>
      <View style={styles.group}>
        {!query.data ? <LoadState failed={query.isError} onRetry={() => void query.refetch()} /> : null}
        {query.data && list.length === 0 ? <Note text={t.noRestaurants} /> : null}
        {list.map((r, i) => <RestaurantRow key={r.id} restaurant={r} first={i === 0} onPress={() => select(r.id)} />)}
      </View>
    </ScrollScreen>
  );
}

const CARD_ROOM = 104;

function OnMap({ list, current, onSelect, header }: {
  list: Restaurant[];
  current?: Restaurant;
  onSelect: (id: string) => void;
  header: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors, lang, t } = useSettings();
  const { top, bottom } = useBars();
  const currentId = current?.id ?? null;
  const state = useMemo(() => ({
    selectedId: currentId,
    dark: colors.dark,
    lang,
    failText: t.mapFailed,
    // The map fills the screen: its pins and credits keep clear of what floats over it.
    top,
    bottom: bottom + CARD_ROOM,
    places: list.map((r) => ({ id: r.id, name: r.name, logo: r.logo, tile: tileOf(r.name, colors.dark), lat: r.lat, lng: r.lng })),
  }), [list, currentId, colors.dark, lang, t, top, bottom]);
  return (
    <View style={styles.fill}>
      <RestaurantMap state={state} onSelect={onSelect} />
      <Header>{header}</Header>
      {current ? (
        <View style={[styles.place, { bottom: bottom + 12 }]}>
          <Glass radius={layout.radius} style={styles.placeCard} contentStyle={styles.placeRow}>
            <RestaurantRow restaurant={current} first />
          </Glass>
        </View>
      ) : null}
    </View>
  );
}

function RestaurantRow({ restaurant: r, first, onPress }: { restaurant: Restaurant; first: boolean; onPress?: () => void }) {
  const t = useStrings();
  const setJoined = useSetJoined();
  return (
    <Row
      name={r.name}
      logo={r.logo}
      first={first}
      onPress={onPress}
      hint={onPress ? t.showOnMap : undefined}
      right={
        <Pill
          label={r.joined ? t.chosen : t.choose}
          on={r.joined}
          accessibilityLabel={t.earnIn(r.name)}
          onPress={() => setJoined.mutate({ id: r.id, joined: !r.joined })}
        />
      }
    >
      <T variant="small" soft numberOfLines={1}>{r.address}</T>
      <T variant="small" soft numberOfLines={1}>
        {r.balance > 0 ? t.balanceHere(number(r.cashbackPercent), som(r.balance)) : t.percentHere(number(r.cashbackPercent))}
      </T>
    </Row>
  );
}

const useStyles = makeStyles((colors) => ({
  fill: { flex: 1, backgroundColor: colors.card },
  group: { backgroundColor: colors.card, borderRadius: layout.radius, paddingHorizontal: 12 },
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: layout.margin, pointerEvents: 'box-none' },
  placeCard: { width: '100%', maxWidth: layout.maxWidth - layout.margin * 2 },
  placeRow: { paddingHorizontal: 12 },
}));
