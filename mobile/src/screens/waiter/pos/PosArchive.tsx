import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { ScrollView } from '@/components/themed';
import { Text } from '@/components/typography';
import { useTillRefundRequests } from '@/features/refunds/api';
import { ARCHIVE_FILTERS, ArchiveListEnd, ArchiveReceipt, useArchiveRow, useArchiveState } from '@/features/refunds/OrderArchiveParts';
import { TillRefundQueue } from '@/features/refunds/TillRefundQueue';
import { useT } from '@/lib/i18n';
import { REPORT_PERIODS, ReportPeriodFilter } from '@/screens/admin/ReportPeriodFilter';
import { useArchiveEmployees, type ArchivePerson } from '@/services/api/waiter';
import { posLayout, usePos } from '@/theme/pos';
import type { ReceiptPrintType } from '@/types';
import { PosBar } from './PosBar';
import { IconPlus } from './PosIcons';
import { Joined, PosBadge, PosEmpty, PosPanel, PosRow, PosScreen, Tile, tileText } from './PosParts';
import { PosPeople } from './PosPeople';
import type { BoardView } from './posModel';

/** «Архив чеков» of the till: the closed checks of the venue on the left, the open one on the right (PWA pos/PosArchive). */
export function PosArchive({ person, onPerson, everyone, canWork, onView, onPrint, printing, functionsOpen, onFunctions, onLock }: {
  person: ArchivePerson | null;
  onPerson: (person: ArchivePerson | null) => void;
  /** Whoever sees every order picks an employee; anyone else has only their own checks. */
  everyone: boolean;
  canWork: boolean;
  onView: (view: BoardView) => void;
  onPrint?: (order: { id: string }, type: ReceiptPrintType) => void;
  printing: boolean;
  functionsOpen: boolean;
  onFunctions?: () => void;
  onLock?: () => void;
}) {
  const t = useT();
  const width = useWindowDimensions().width;
  const archive = useArchiveState(person, onPerson);
  const row = useArchiveRow(archive);
  const refundRequests = useTillRefundRequests();
  const [queueOpen, setQueueOpen] = React.useState(false);
  const employees = useArchiveEmployees(archive.range, everyone);

  return <PosScreen>
    <PosRow>
      <Tile kind="green" disabled={!canWork} onPress={() => onView('tables')}>
        {(ink) => <><IconPlus size={20} color={ink} /><Text translate style={tileText(ink)}>Новый заказ</Text></>}
      </Tile>
      {everyone ? <PosPeople person={person} employees={employees} onPick={archive.setPerson} /> : <Tile grow>Мои чеки</Tile>}
      <ReportPeriodFilter tile preset={archive.period} today={archive.today} range={archive.range} label="Период" allCaption="За всё время" todayCaption="Сегодня"
        presets={REPORT_PERIODS} onPreset={archive.setPeriod} onRange={archive.setRange} />
    </PosRow>

    <PosRow style={styles.sections}>
      <Joined style={styles.fill} label={t('Способ оплаты')}>
        {ARCHIVE_FILTERS.map(({ value, label }) => <Tile key={value} grow square minHeight={posLayout.sections} kind={archive.filter === value ? 'accent' : 'plain'}
          pressed={archive.filter === value} onPress={() => archive.setFilter(value)}>{label}</Tile>)}
      </Joined>
      {refundRequests !== undefined ? <Tile minHeight={posLayout.sections} onPress={() => setQueueOpen(true)}>
        {(ink) => <><Text translate style={tileText(ink)}>Заявки на возврат</Text><PosBadge count={refundRequests} /></>}
      </Tile> : null}
    </PosRow>

    <View style={styles.body}>
      <ScrollView key={archive.listKey} style={[styles.list, { width: Math.max(270, Math.min(width * 0.3, 420)) }]} contentContainerStyle={styles.lines}
        showsVerticalScrollIndicator={false}>
        {archive.orders.map((order) => {
          const { title, amount, dishes, at, who, state } = row(order);
          return <PosCheck key={order.id} title={title} sum={amount} notes={[dishes, [at, who, state].filter(Boolean).join(' · ')]}
            chosen={order.id === archive.selectedId} onPress={() => archive.open(order.id)} />;
        })}
        <ArchiveListEnd archive={archive} />
      </ScrollView>
      <PosPanel style={styles.paper}>
        {archive.selectedId ? <ArchiveReceipt key={archive.selectedId} id={archive.selectedId} onPrint={onPrint} printing={printing} />
          : <PosEmpty>Здесь откроется выбранный чек</PosEmpty>}
      </PosPanel>
    </View>

    <PosBar view="archive" onView={onView} functionsOpen={functionsOpen} onFunctions={onFunctions} onLock={onLock} />
    {queueOpen ? <TillRefundQueue onClose={() => setQueueOpen(false)} /> : null}
  </PosScreen>;
}

/** A line of a list on the till: what it is and the sum, quiet notes under it (PWA .pos-check). */
export function PosCheck({ title, sum, notes, chosen = false, onPress }: {
  title: string; sum?: string; notes: (string | null | undefined)[]; chosen?: boolean; onPress?: () => void;
}) {
  const c = usePos();
  const ink = { color: chosen ? c.inkOn : c.ink };
  const fill = { backgroundColor: chosen ? c.inkFill : c.dark };
  const content = <>
    <View style={styles.checkTop}>
      <Text numberOfLines={1} style={[styles.checkTitle, ink]}>{title}</Text>
      {sum ? <Text numberOfLines={1} style={[styles.checkSum, ink]}>{sum}</Text> : null}
    </View>
    {notes.map((note, index) => note ? <Text key={index} numberOfLines={1} style={[styles.checkNote, { color: chosen ? c.selectedNote : c.muted }]}>{note}</Text> : null)}
  </>;
  return onPress
    ? <FastPressable accessibilityRole="button" accessibilityState={{ selected: chosen }} onPress={onPress}
      style={({ pressed }) => [styles.check, fill, pressed && !chosen && { backgroundColor: c.press }]}>{content}</FastPressable>
    : <View style={[styles.check, fill]}>{content}</View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sections: { minHeight: posLayout.sections },
  body: { flex: 1, minHeight: 0, flexDirection: 'row', gap: posLayout.gap },
  list: { flexGrow: 0, flexShrink: 0, borderRadius: posLayout.radius },
  lines: { gap: posLayout.joined },
  paper: { padding: 0, paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  check: { minHeight: 64, justifyContent: 'center', gap: 3, paddingVertical: 9, paddingHorizontal: 12 },
  checkTop: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  checkTitle: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  checkSum: { flexShrink: 0, fontSize: 15, lineHeight: 20, fontWeight: '500', fontVariant: ['tabular-nums'] },
  checkNote: { fontSize: 13, lineHeight: 17 },
});
