import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useHistory, type CashbackEntry } from '@/api';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/icons';
import { EntryRow, LoadState, Note, Section } from '@/components/parts';
import { Press } from '@/components/Press';
import { ScrollScreen } from '@/components/Screen';
import { T } from '@/components/Text';
import { day, monthKey, monthName, shiftMonth, signed, som } from '@/lib/format';
import type { Strings } from '@/lib/strings';
import { useStrings } from '@/settings';
import { layout } from '@/theme';

function byDay(entries: CashbackEntry[], t: Strings) {
  const days: { title: string; items: CashbackEntry[] }[] = [];
  for (const entry of entries) {
    const title = day(entry.createdAt, t);
    const last = days[days.length - 1];
    if (last?.title === title) last.items.push(entry);
    else days.push({ title, items: [entry] });
  }
  return days;
}

export function HistoryScreen() {
  const t = useStrings();
  const current = monthKey(new Date());
  const [month, setMonth] = useState(current);
  const history = useHistory(month);
  const days = useMemo(() => byDay(history.data?.items ?? [], t), [history.data, t]);

  return (
    <ScrollScreen
      header={
        <Glass radius={layout.headerHeight / 2} style={styles.months} contentStyle={styles.monthsRow}>
          <Step label={t.previousMonth} icon="back" disabled={!history.data?.hasEarlier} onPress={() => setMonth(shiftMonth(month, -1))} />
          <T variant="strong" accessibilityLiveRegion="polite">{monthName(month, t)}</T>
          <Step label={t.nextMonth} icon="next" disabled={month >= current} onPress={() => setMonth(shiftMonth(month, 1))} />
        </Glass>
      }
    >
      <View style={styles.hero}>
        <T variant="small" soft>{t.earnedInMonth}</T>
        <T variant="amount" adjustsFontSizeToFit numberOfLines={1}>{history.data ? signed(history.data.earned) : ' '}</T>
        {history.data?.spent ? <T variant="small" soft>{t.spent(som(history.data.spent))}</T> : null}
      </View>
      {!history.data ? <LoadState failed={history.isError} onRetry={() => void history.refetch()} /> : null}
      {history.data && days.length === 0 ? <Note text={t.emptyMonth} /> : null}
      {days.map(({ title, items }) => (
        <Section key={title} title={title}>
          {items.map((entry, i) => <EntryRow key={entry.id} entry={entry} first={i === 0} />)}
        </Section>
      ))}
    </ScrollScreen>
  );
}

function Step({ label, icon, disabled, onPress }: { label: string; icon: 'back' | 'next'; disabled: boolean; onPress: () => void }) {
  return (
    <Press by={0.3} accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[styles.step, disabled ? styles.off : null]}>
      <Icon name={icon} size={20} weight={2} />
    </Press>
  );
}

const styles = StyleSheet.create({
  months: { width: 236, height: layout.headerHeight },
  monthsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 52, height: layout.headerHeight, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.22 },
  hero: { alignItems: 'center' },
});
