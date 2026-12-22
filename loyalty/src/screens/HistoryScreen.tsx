import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withDelay, withTiming } from 'react-native-reanimated';
import { useHistory, usePlace, type Purchase } from '@/api';
import { LiquidBar } from '@/components/LiquidBar';
import { Amount, Words } from '@/components/Moving';
import { CashbackRow, LoadState, PurchaseRow, Section } from '@/components/parts';
import { PeriodBar } from '@/components/PeriodBar';
import { ScrollScreen } from '@/components/Screen';
import { RowBones, SumBones } from '@/components/Skeleton';
import { Switcher } from '@/components/Switcher';
import { T } from '@/components/Text';
import { day, signed, som } from '@/lib/format';
import { at, cashbackLines, group, totals } from '@/lib/history';
import { periodOf, type Period } from '@/lib/period';
import type { TabScreenProps } from '@/navigation/types';
import { useStrings } from '@/settings';
import { layout } from '@/theme';

const VIEWS = ['purchases', 'cashback'] as const;
type Kind = (typeof VIEWS)[number];

/** Rows drawn at first and added each time the end of the page comes near: a whole year can be long. */
const PAGE = 40;

export function HistoryScreen({ navigation }: TabScreenProps<'History'>) {
  const t = useStrings();
  const [view, setView] = useState<Kind>('purchases');
  const [period, setPeriod] = useState<Period>(() => periodOf('month'));
  const history = useHistory(period);
  const { data, isPlaceholderData: old } = history;
  const placeId = usePlace().place?.id;
  const items = useMemo(() => at(data?.items ?? [], placeId), [data, placeId]);
  const sums = totals(items);
  const [limit, setLimit] = useState(PAGE);

  // The last period stays while the next one loads; if that takes long, it steps back.
  const waiting = useAnimatedStyle(() => ({ opacity: withDelay(old ? 250 : 0, withTiming(old ? 0.35 : 1, { duration: 150 })) }), [old]);

  const buying = view === 'purchases';
  const under = !data ? '' : buying
    ? (sums.earned ? t.withCashback(signed(sums.earned)) : '')
    : (sums.spent ? t.spent(som(sums.spent)) : '');

  return (
    <ScrollScreen
      onEndNear={() => setLimit((n) => (n < items.length ? n + PAGE : n))}
      header={
        <LiquidBar
          role="radio"
          index={VIEWS.indexOf(view)}
          onChange={(i) => setView(VIEWS[i]!)}
          items={VIEWS.map((key) => ({ key, label: t[key], render: () => <T variant="smallStrong">{t[key]}</T> }))}
          width={248}
          height={layout.headerHeight}
        />
      }
    >
      <Switcher />
      <PeriodBar
        caption={buying ? t.purchasesFor : t.cashbackFor}
        period={period}
        hasEarlier={data?.hasEarlier ?? false}
        onChange={(next) => { setPeriod(next); setLimit(PAGE); }}
      />
      {data ? (
        <Animated.View style={waiting}>
          <View style={styles.hero}>
            <Amount text={buying ? som(sums.total) : signed(sums.earned)} />
            <Words variant="small" soft height={18}>{under}</Words>
          </View>
          <Animated.View key={`${view} ${data.key} ${placeId}`} entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)}>
            <Lines items={items} view={view} limit={limit} onOpen={(purchase) => navigation.navigate('Purchase', { purchase })} />
          </Animated.View>
        </Animated.View>
      ) : (
        <>
          {history.isError ? null : <SumBones under />}
          <Section><LoadState failed={history.isError} onRetry={() => void history.refetch()}><RowBones count={6} /></LoadState></Section>
        </>
      )}
    </ScrollScreen>
  );
}

/** Purchases or movements of cashback, day by day. */
function Lines({ items, view, limit, onOpen }: { items: Purchase[]; view: Kind; limit: number; onOpen: (purchase: Purchase) => void }) {
  const t = useStrings();
  const shown = useMemo(() => items.slice(0, limit), [items, limit]);
  if (view === 'purchases') {
    if (!items.length) return <T variant="small" soft style={styles.empty}>{t.noPurchases}</T>;
    return group(shown, (p) => day(p.createdAt, t)).map(({ title, items: rows }) => (
      <Section key={title} title={title}>
        {rows.map((p, i) => <PurchaseRow key={p.id} purchase={p} first={i === 0} onOpen={onOpen} />)}
      </Section>
    ));
  }
  const lines = cashbackLines(shown);
  if (!lines.length) return <T variant="small" soft style={styles.empty}>{t.noCashback}</T>;
  return group(lines, (line) => day(line.purchase.createdAt, t)).map(({ title, items: rows }) => (
    <Section key={title} title={title}>
      {rows.map((line, i) => <CashbackRow key={line.id} line={line} first={i === 0} onOpen={onOpen} />)}
    </Section>
  ));
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center' },
  empty: { textAlign: 'center', marginTop: 120 },
});
