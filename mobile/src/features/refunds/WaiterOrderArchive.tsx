import React, { type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useArchiveEmployees, type ArchivePerson, type CabinetRecentOrder } from '@/services/api/waiter';
import { colors, fontSize, radius, spacing } from '@/theme';
import { ORDER_STATUS } from '@/theme/status';
import type { OrderStatus, ReceiptPrintType } from '@/types';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { REPORT_PERIODS, ReportPeriodFilter } from '@/screens/admin/ReportPeriodFilter';
import { ARCHIVE_FILTERS, ArchiveListEnd, ArchiveReceipt, useArchiveRow, useArchiveState } from './OrderArchiveParts';
import { refundStatusLabel } from './refundRules';

type ArchiveProps = {
  /** Whoever sees every order picks an employee; anyone else has only their own checks. */
  everyone: boolean;
  onNewOrder: () => void;
  canStartOrder: boolean;
  onPrint?: (order: { id: string }, type: ReceiptPrintType) => void;
  printing: boolean;
};

/** «Архив чеков» on a phone (PWA WaiterOrderArchive); the till has its own screen (waiter/pos/PosArchive.tsx). */
export function WaiterOrderArchive({ visible, onClose, titleActions, ...archive }: ArchiveProps & {
  visible: boolean;
  onClose: () => void;
  titleActions?: ReactNode;
}) {
  const header = (
    <View style={styles.header}>
      <Text style={styles.title} numberOfLines={1} translate>Архив чеков</Text>
      {titleActions}
      <FastPressable onPress={onClose} accessibilityLabel="Закрыть" hitSlop={12} style={styles.close}>
        <PwaIcon name="close" size={20} color={colors.textLight} />
      </FastPressable>
    </View>
  );
  return (
    <BottomSheet visible={visible} onClose={onClose} fullScreen headerContent={header} bodyStyle={styles.body} paddingBottomInset={0}>
      <Archive {...archive} />
    </BottomSheet>
  );
}

const personKey = ({ kind, id }: ArchivePerson) => `${kind}:${id}`;

function Archive({ everyone, onNewOrder, canStartOrder, onPrint, printing }: ArchiveProps) {
  const t = useT();
  const [person, setPerson] = React.useState<ArchivePerson | null>(null);
  const archive = useArchiveState(person, setPerson);
  const row = useArchiveRow(archive);
  const employees = useArchiveEmployees(archive.range, everyone);
  const [receiptOpen, setReceiptOpen] = React.useState(false);
  const toList = () => setReceiptOpen(false);

  const people: ArchivePerson[] = [
    ...(employees.data?.waiters ?? []).map((waiter) => ({ kind: 'waiter' as const, ...waiter })),
    ...(employees.data?.cashiers ?? []).map((cashier) => ({ kind: 'cashier' as const, ...cashier })),
  ];
  // The chosen employee may have no checks in the new period: the choice stays visible.
  if (person && !people.some((one) => personKey(one) === personKey(person))) people.unshift(person);

  return (
    <View style={styles.flex}>
      <View style={styles.toolbar}>
        {everyone ? <Select title="Чьи чеки показать" value={person ? personKey(person) : ''} style={styles.people}
          options={[{ value: '', label: 'Все сотрудники' }, ...people.map((one) => ({
            value: personKey(one), label: `${t(one.kind === 'waiter' ? 'Официант' : 'Кассир')}: ${one.name}`, translate: false,
          }))]}
          onChange={(value) => { archive.setPerson(people.find((one) => personKey(one) === value) ?? null); toList(); }} /> : null}
        <View style={styles.toolbarActions}>
          <ReportPeriodFilter preset={archive.period} today={archive.today} range={archive.range} label="Период" allCaption="За всё время" todayCaption="Сегодня"
            presets={REPORT_PERIODS} onPreset={(value) => { archive.setPeriod(value); toList(); }}
            onRange={(from, to) => { archive.setRange(from, to); toList(); }} />
          <Button title="Новый заказ" size="md" disabled={!canStartOrder} onPress={onNewOrder} />
        </View>
        <SheetScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersRow}
          contentContainerStyle={styles.filters} accessibilityLabel="Способ оплаты">
          {ARCHIVE_FILTERS.map(({ value, label }) => {
            const active = archive.filter === value;
            return (
              <FastPressable key={value} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => { archive.setFilter(value); toList(); }}
                style={[styles.filter, active && styles.filterActive]}>
                <Text style={[styles.filterText, active && styles.filterTextActive]} translate>{label}</Text>
              </FastPressable>
            );
          })}
        </SheetScrollView>
      </View>
      {receiptOpen && archive.selectedId ? (
        <ArchiveReceipt key={archive.selectedId} id={archive.selectedId} onShowList={toList} onPrint={onPrint} printing={printing} />
      ) : (
        <SheetScrollView key={archive.listKey} style={styles.flex} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {archive.orders.map((order) => {
            const { title, amount, dishes, at, who, state } = row(order);
            const active = order.id === archive.selectedId;
            return (
              <FastPressable key={order.id} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => { archive.open(order.id); setReceiptOpen(true); }} style={[styles.row, active && styles.rowActive]}>
                <View style={styles.rowTop}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
                  <Text style={styles.rowAmount}>{amount}</Text>
                </View>
                {dishes ? <Text style={styles.rowDishes} numberOfLines={1}>{dishes}</Text> : null}
                <Text style={styles.rowMeta} numberOfLines={1}>{[at, who, state].filter(Boolean).join(' · ')}</Text>
              </FastPressable>
            );
          })}
          <ArchiveListEnd archive={archive} />
        </SheetScrollView>
      )}
    </View>
  );
}

function placeLabel(order: { source?: string; tableNumber?: number }, t: (value: string) => string) {
  return order.source === 'pickup' ? t('Самовывоз') : order.source === 'delivery' ? t('Доставка') : `${t('Стол')} ${order.tableNumber}`;
}

/** Строка заказа в «Последних заказах» личного кабинета (PWA WaiterCabinet RecentOrderRow). */
export function CabinetOrderRow({ order, last = false, onPress }: { order: CabinetRecentOrder; last?: boolean; onPress: () => void }) {
  const t = useT();
  // w-11 sm:w-14.
  const wide = useWindowDimensions().width >= 640;
  return (
    <FastPressable accessibilityRole="button" onPress={onPress} style={[styles.cabinetOrderRow, last && { borderBottomWidth: 0 }]}>
      <Text style={[styles.cabinetOrderNo, wide && { width: 56 }]} numberOfLines={1}>
        {displayOrderNumber(order.orderNumber)}
      </Text>
      <Text style={styles.cabinetOrderTable} numberOfLines={1}>
        {placeLabel(order, t)}
      </Text>
      <Text style={styles.cabinetOrderTime}>{timeHM(order.createdAt)}</Text>
      <Text style={styles.cabinetOrderAmount} numberOfLines={1}>
        {money(order.finalAmount)}
      </Text>
      <CabinetStatusBadge status={order.status} refundLabel={refundStatusLabel(order)} />
      <PwaIcon name="chevronRight" size={14} color={colors.textLight} strokeWidth={2} />
    </FastPressable>
  );
}

function CabinetStatusBadge({ status, refundLabel }: { status: OrderStatus; refundLabel?: string }) {
  const meta = refundLabel ? { label: refundLabel, bg: colors.warningSoft, fg: colors.warning } : cabinetStatusMeta(status);
  return (
    <View style={[styles.cabinetStatusBadge, { backgroundColor: meta.bg }]}>
      <Text style={[styles.cabinetStatusText, { color: meta.fg }]} translate>{meta.label}</Text>
    </View>
  );
}

function cabinetStatusMeta(status: OrderStatus) {
  if (status === 'paid') return { label: 'Оплачен', bg: colors.successSoft, fg: colors.success };
  if (status === 'cancelled') return { label: 'Отменён', bg: colors.dangerSoft, fg: colors.danger };
  if (status === 'rejected') return { label: 'Отказан', bg: colors.dangerSoft, fg: colors.danger };
  return { label: ORDER_STATUS[status]?.label ?? status, bg: colors.slate100, fg: colors.textMuted };
}

const styles = StyleSheet.create({
  flex: { flex: 1, minHeight: 0 },
  body: { paddingHorizontal: 0, paddingVertical: 0, flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: 20, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  title: { flex: 1, fontSize: fontSize.md, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  close: { width: 20, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  toolbar: { gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.white, padding: spacing.md },
  people: { height: 40 },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  filtersRow: { flexGrow: 0 },
  filters: { gap: 4 },
  filter: { minHeight: 40, justifyContent: 'center', borderRadius: radius.sm, paddingHorizontal: spacing.md },
  filterActive: { backgroundColor: colors.primarySoft },
  filterText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  filterTextActive: { color: colors.textPrimary },
  listContent: { gap: 4, padding: spacing.sm, backgroundColor: colors.background, flexGrow: 1 },
  row: { borderWidth: 1, borderColor: 'transparent', borderRadius: 12, padding: spacing.md, gap: 4 },
  rowActive: { borderColor: 'rgba(0,91,255,0.3)', backgroundColor: colors.white },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  rowTitle: { flex: 1, minWidth: 0, fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  rowAmount: { flexShrink: 0, fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  rowDishes: { fontSize: fontSize.sm, color: colors.textSecondary },
  rowMeta: { fontSize: fontSize.xs, color: colors.textMuted },
  cabinetOrderRow: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 10,
  },
  cabinetOrderNo: { width: 44, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  cabinetOrderTable: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textMuted },
  cabinetOrderTime: { flexShrink: 0, fontSize: fontSize.sm, color: colors.textLight },
  cabinetOrderAmount: {
    flex: 1,
    minWidth: 58,
    textAlign: 'right',
    fontSize: fontSize.sm,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  cabinetStatusBadge: { flexShrink: 1, borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  cabinetStatusText: { fontSize: 11, lineHeight: 20, fontWeight: '500' },
});
