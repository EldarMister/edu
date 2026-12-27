import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScrollView } from '@/components/themed';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import type { ArchivePerson, useArchiveEmployees } from '@/services/api/waiter';
import { posLayout, usePos } from '@/theme/pos';
import { Chevron } from './PosIcons';

/** Whose checks the archive shows: a tile with a list under it — everyone, those who served, those who took the money. */
export function PosPeople({ person, employees, onPick }: {
  person: ArchivePerson | null;
  employees: Pick<ReturnType<typeof useArchiveEmployees>, 'data' | 'isPending' | 'isError' | 'isSuccess'>;
  onPick: (person: ArchivePerson | null) => void;
}) {
  const t = useT();
  const c = usePos();
  const { waiters = [], cashiers = [] } = employees.data ?? {};
  const caption = person ? `${t(person.kind === 'waiter' ? 'Официант' : 'Кассир')}: ${person.name}` : t('Все сотрудники');

  const row = (name: string, value: ArchivePerson | null, close: () => void) => {
    const chosen = value ? person?.kind === value.kind && person.id === value.id : !person;
    const ink = chosen ? c.onColor : c.ink;
    return <FastPressable key={value ? `${value.kind}:${value.id}` : 'all'} accessibilityRole="button" accessibilityState={{ selected: chosen }}
      onPress={() => { close(); onPick(value); }}
      style={({ pressed }) => [styles.row, chosen ? { backgroundColor: c.accent } : pressed && { backgroundColor: c.press }]}>
      <Text style={[styles.name, chosen && styles.chosen, { color: ink }]}>{name}</Text>
      {chosen ? <PwaIcon name="check" size={18} strokeWidth={2.2} color={ink} /> : null}
    </FastPressable>;
  };
  const note = (text: string, danger = false) => <Text key={text} translate style={[styles.label, { color: danger ? c.itemRejected : c.muted }]}>{text}</Text>;

  return <View style={styles.room}>
    <AnchoredDropdown label={`${t('Чьи чеки показать')}: ${caption}`} fit width={380} height={620}
      buttonStyle={[styles.tile, { backgroundColor: c.tile }]} openStyle={{ backgroundColor: c.press }} popupStyle={[styles.popup, { backgroundColor: c.panel }]}
      trigger={() => <>
        <Text numberOfLines={1} style={[styles.caption, { color: c.ink }]}>{caption}</Text>
        <Chevron direction="down" size={18} color={c.ink} />
      </>}>
      {(close) => <ScrollView showsVerticalScrollIndicator={false}>
        {row(t('Все сотрудники'), null, close)}
        {waiters.length ? note('Официанты: кто обслуживал') : null}
        {waiters.map(({ id, name }) => row(name, { kind: 'waiter', id, name }, close))}
        {cashiers.length ? note('Кассиры: кто принял оплату') : null}
        {cashiers.map(({ id, name }) => row(name, { kind: 'cashier', id, name }, close))}
        {employees.isPending ? <ActivityIndicator color={c.accent} style={styles.loading} /> : null}
        {employees.isError ? note('Не удалось загрузить сотрудников', true) : null}
        {employees.isSuccess && !waiters.length && !cashiers.length ? note('В чеках за этот период сотрудников нет') : null}
      </ScrollView>}
    </AnchoredDropdown>
  </View>;
}

const styles = StyleSheet.create({
  room: { flex: 1, minWidth: 0 },
  tile: { minHeight: posLayout.bar, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, borderRadius: posLayout.radius },
  caption: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  popup: { padding: 6, borderRadius: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 46, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6 },
  name: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  chosen: { fontWeight: '500' },
  label: { paddingTop: 12, paddingBottom: 6, paddingHorizontal: 12, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  loading: { padding: 12 },
});
