import { ActivityIndicator, RefreshControl, ScrollView, View } from '@/components/themed';
import React, { useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { PwaIcon } from '@/components/PwaIcon';
import { Alert, Text } from '@/components/typography';
import { Button, Card } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { useAdminOrderDetails, useReceiptPrintActions, useReceiptPrintRequests } from '@/services/api/admin';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { usePublicSettings } from '@/services/api/settings';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { colors, spacing } from '@/theme';
import type { ReceiptPrintRequest } from '@/types';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { OrderDetailsModal } from './OrderDetailsModal';
import { useReceiptPrinter } from '@/screens/waiter/useReceiptPrinter';
import { usePermissions } from '@/hooks/usePermissions';
import { useQueryClient } from '@tanstack/react-query';
import { useSocketEvent } from '@/services/socket';

export function ReceiptPrintsScreen({ initialOrderId, terminal = false }: { initialOrderId?: string; terminal?: boolean } = {}) {
  const viewport = useWindowDimensions();
  const tableWidth = Math.max(860, viewport.width - 32 - (!terminal && viewport.width >= 1024 && viewport.width > viewport.height ? 208 : 0));
  const q = useReceiptPrintRequests();
  const { approve, reject, printed } = useReceiptPrintActions();
  const printReceipt = useReceiptPrinter();
  const { canAction, canEditSection, canSection } = usePermissions();
  const editable = terminal ? canAction('printReceipts') : canEditSection('checks');
  const canOpenOrder = !terminal && canSection('orders');
  const qc = useQueryClient();
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin', 'receipt-prints'] }); };
  useSocketEvent('receipt_print_request_created', refresh, [qc]);
  useSocketEvent('receipt_print_request_approved', refresh, [qc]);
  useSocketEvent('receipt_print_request_printed', refresh, [qc]);
  useSocketEvent('receipt_print_request_rejected', refresh, [qc]);
  const settings = usePublicSettings();
  const autoPrintRegister = settings.data?.receiptPrintRegister;
  const push = useNotifications((s) => s.push);
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const printAbort = useRef<AbortController | null>(null);
  React.useEffect(() => () => printAbort.current?.abort(), []);
  const [orderId, setOrderId] = useState<string | null>(initialOrderId ?? null);
  React.useEffect(() => { if (initialOrderId) setOrderId(initialOrderId); }, [initialOrderId]);
  const detail = useAdminOrderDetails(canOpenOrder ? orderId : null);
  const notify = (message: string, type: 'success' | 'error') => push({ message, type, at: new Date().toISOString() });

  async function print(row: ReceiptPrintRequest) {
    if (!editable || running.current) return;
    running.current = true;
    setBusy(row.id);
    const controller = new AbortController();
    printAbort.current = controller;
    try {
      const request = row.source !== 'order';
      if (request && row.status !== 'approved') await approve.mutateAsync(row.id);
      await printReceipt(row.orderId, {
        preliminary: row.type === 'preliminary', requestId: request ? row.id : undefined, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (request && Platform.OS === 'android') {
        const confirmed = await new Promise<boolean>((resolve) => Alert.alert('Чек распечатан?', 'Подтвердите печать после завершения системного окна. При отмене заявку можно распечатать снова.', [{ text: 'Пока нет', style: 'cancel', onPress: () => resolve(false) }, { text: 'Распечатан', onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) }));
        if (!confirmed || controller.signal.aborted) return;
      }
      if (request) await printed.mutateAsync(row.id);
      notify(`${row.type === 'preliminary' ? 'Счёт' : 'Чек'} ${displayOrderNumber(row.orderNumber)} распечатан`, 'success');
    } catch (error) { if (!controller.signal.aborted) notify(apiError(error), 'error'); }
    finally { printAbort.current = null; running.current = false; setBusy(null); }
  }

  async function rejectRequest(row: ReceiptPrintRequest) {
    if (!editable || running.current) return;
    running.current = true;
    setBusy(row.id);
    try { await reject.mutateAsync(row.id); notify('Заявка отклонена', 'success'); }
    catch (error) { notify(apiError(error), 'error'); }
    finally { running.current = false; setBusy(null); }
  }

  const columns = [
    { label: '№ заказа', fraction: 0.14 }, { label: 'Тип', fraction: 0.14 },
    { label: 'Стол', fraction: 0.10 }, { label: 'Официант', fraction: 0.18 },
    { label: 'Сумма', fraction: 0.14 }, { label: 'Время', fraction: 0.14 },
    { label: 'Действия', fraction: 0.16 },
  ];
  const cards = useRecordCards();
  const columnWidths = columns.map(({ fraction }) => tableWidth * fraction);
  const rowActions = (row: ReceiptPrintRequest) => {
    const pending = row.source !== 'order' && row.status !== 'approved';
    return <>
      <FastPressable accessibilityRole="button" accessibilityLabel={pending ? 'Принять' : 'Печать'} disabled={!editable || !!busy} onPress={() => void print(row)}
        style={[styles.action, styles.accept, (!editable || !!busy) && styles.disabled]}>
        {busy === row.id ? <ActivityIndicator color={colors.success} size="small" /> :
          <PwaIcon name={pending ? 'check' : 'adminPrinter'} size={18} color={colors.success} />}
      </FastPressable>
      {pending ? <FastPressable accessibilityRole="button" accessibilityLabel="Отклонить" disabled={!editable || !!busy}
        onPress={() => void rejectRequest(row)} style={[styles.action, styles.reject, (!editable || !!busy) && styles.disabled]}>
        <PwaIcon name="close" size={18} color={colors.danger} />
      </FastPressable> : null}
    </>;
  };
  const section = (title: string, rows: ReceiptPrintRequest[], empty: string) => <View style={styles.section}>
    <Text style={styles.title} translate>{title}</Text>
    {rows.length === 0 ? <Text style={styles.empty} translate>{empty}</Text>
      // Phones: blocks instead of the table scrolled sideways.
      : cards ? <View>
        {rows.map((row, index) => <RecordCard key={row.id} first={index === 0}
          title={`${displayOrderNumber(row.orderNumber)} · ${money(row.amount)}`} trailing={rowActions(row)}
          onPress={canOpenOrder ? () => setOrderId(row.orderId) : undefined}>
          <RecordMetric label="Тип"><Text style={[styles.badge, row.type === 'preliminary' ? styles.invoice : styles.receipt]} translate>
            {row.type === 'preliminary' ? 'Счёт' : 'Чек'}</Text></RecordMetric>
          <RecordMetric label="Стол" value={row.orderSource === 'delivery' ? 'Доставка' : row.tableNumber} translateValue />
          <RecordMetric label="Официант" value={row.waiterName} />
          <RecordMetric label="Время" value={timeHM(row.createdAt)} />
        </RecordCard>)}
      </View> : <ScrollView horizontal>
      <View style={{ width: tableWidth }}>
        <View style={[styles.row, styles.head]}>
          {columns.map(({ label }, index) => <Text key={label}
            style={[styles.heading, { width: columnWidths[index] }, index === 6 && styles.right]} translate>{label}</Text>)}
        </View>
        {rows.map((row) => {
          const preliminary = row.type === 'preliminary';
          const pending = row.source !== 'order' && row.status !== 'approved';
          const primary = pending ? 'Принять' : 'Печать';
          return <View key={row.id} style={styles.row}>
            <FastPressable disabled={!canOpenOrder} onPress={() => setOrderId(row.orderId)} style={styles.cells}
              accessibilityRole={canOpenOrder ? 'button' : undefined}>
              <Text style={[styles.cell, styles.strong, { width: columnWidths[0] }]}>{displayOrderNumber(row.orderNumber)}</Text>
              <View style={[styles.cell, { width: columnWidths[1] }]}><Text
                style={[styles.badge, preliminary ? styles.invoice : styles.receipt]} translate>{preliminary ? 'Счёт' : 'Чек'}</Text></View>
              <Text style={[styles.cell, { width: columnWidths[2] }]} translate>{row.orderSource === 'delivery' ? 'Доставка' : row.tableNumber}</Text>
              <Text style={[styles.cell, { width: columnWidths[3] }]} numberOfLines={1}>{row.waiterName}</Text>
              <Text style={[styles.cell, styles.strong, { width: columnWidths[4] }]}>{money(row.amount)}</Text>
              <Text style={[styles.cell, { width: columnWidths[5], color: colors.textMuted }]}>{timeHM(row.createdAt)}</Text>
            </FastPressable>
            <View style={[styles.actions, { width: columnWidths[6] }]}>
              <FastPressable accessibilityRole="button" accessibilityLabel={primary} disabled={!editable || !!busy} onPress={() => void print(row)}
                style={[styles.action, styles.accept, (!editable || !!busy) && styles.disabled]}>
                {busy === row.id ? <ActivityIndicator color={colors.success} size="small" /> :
                  <PwaIcon name={pending ? 'check' : 'adminPrinter'} size={18} color={colors.success} />}
              </FastPressable>
              {pending ? <FastPressable accessibilityRole="button" accessibilityLabel="Отклонить" disabled={!editable || !!busy}
                onPress={() => void rejectRequest(row)} style={[styles.action, styles.reject, (!editable || !!busy) && styles.disabled]}>
                <PwaIcon name="close" size={18} color={colors.danger} />
              </FastPressable> : null}
            </View>
          </View>;
        })}
      </View>
    </ScrollView>}
  </View>;

  return <>
    <ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}>
      {autoPrintRegister ? <Text accessibilityLiveRegion="polite" style={styles.autoPrint} translate>
        {'Автопечать включена: заявки официантов сами печатает станция печати кассы'}{` «${autoPrintRegister.name}». `}
        {'Здесь заявка остаётся, только если станция не запущена или не смогла её напечатать.'}
      </Text> : null}
      {q.isLoading ? <AdminLoadingSkeleton /> : q.isError ? <Card>
        <Text style={{ color: colors.danger }}>{apiError(q.error)}</Text>
        <Button title="Повторить" onPress={() => void q.refetch()} />
      </Card> : <>
        {section('Запрошенные на печать', (q.data ?? []).filter((row) => row.source !== 'order'), 'Запросов на печать нет')}
        {settings.isSuccess && !settings.data.receiptPrintRequestsOnly
          ? section('Доступные к печати', (q.data ?? []).filter((row) => row.source === 'order'), 'Доступных заказов к печати нет') : null}
      </>}
    </ScrollView>
    {canOpenOrder ? <OrderDetailsModal order={detail.data ?? null} onClose={() => setOrderId(null)} /> : null}
  </>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.lg },
  autoPrint: {
    paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
    color: colors.textSecondary, fontSize: 14, lineHeight: 20, overflow: 'hidden',
  },
  section: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  title: { paddingHorizontal: 16, paddingVertical: 12, color: colors.textPrimary, fontWeight: '600', fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cells: { flexDirection: 'row', alignItems: 'center' },
  head: { backgroundColor: colors.background },
  heading: { color: colors.textMuted, fontSize: 12, fontWeight: '500', textTransform: 'uppercase', paddingHorizontal: 16, paddingVertical: 12 },
  right: { textAlign: 'right' },
  cell: { color: colors.textSecondary, fontSize: 14, paddingHorizontal: 16, paddingVertical: 12 },
  strong: { color: colors.textPrimary, fontWeight: '500' },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2, fontSize: 12, fontWeight: '500' },
  invoice: { backgroundColor: '#FEF3C7', color: '#B45309' },
  receipt: { backgroundColor: colors.primarySoft, color: colors.primary },
  empty: { paddingHorizontal: 16, paddingVertical: 40, textAlign: 'center', color: colors.textMuted, borderTopWidth: 1, borderColor: colors.border },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  action: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1 },
  accept: { borderColor: 'rgba(22, 163, 74, 0.4)' },
  reject: { borderColor: 'rgba(220, 38, 38, 0.4)' },
  disabled: { opacity: 0.5 },
});
