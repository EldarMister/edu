import { ActivityIndicator, View } from '@/components/themed';
import React, { useRef, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Alert, Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { usePublicSettings } from '@/services/api/settings';
import { useReceiptPrintActions, useReceiptPrintRequests } from '@/services/api/waiter';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { posLayout, usePosPalette } from '@/theme/pos';
import type { ReceiptPrintRequest } from '@/types';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { Tile } from './pos/PosParts';
import { isPrintRequest, requestSubject } from './receiptRequests';
import { useReceiptPrinter } from './useReceiptPrinter';

/** The strip above the till while waiters wait for paper (PWA PrintRequestsStrip): it opens the list. */
export function PrintRequestsStrip({ requests, onOpen }: { requests: ReceiptPrintRequest[]; onOpen: () => void }) {
  const t = useT();
  if (!requests.length) return null;
  const [first] = requests;
  const text = requests.length === 1
    ? `${t('Заявка на печать')}: ${[requestSubject(first, t), displayOrderNumber(first.orderNumber), first.waiterName].filter(Boolean).join(' · ')}`
    : `${t('Заявки на печать')}: ${requests.length}`;
  return (
    <FastPressable accessibilityRole="button" onPress={onOpen} style={styles.strip}>
      <Text numberOfLines={1} style={styles.stripText}>{`${text} · ${t('Нажмите, чтобы напечатать')}`}</Text>
    </FastPressable>
  );
}

/** «Печать чека» of the till (PWA PrintRequestsWindow): the waiters' requests, and under them the other bills and receipts it may print. */
export function PrintRequestsWindow({ onClose }: { onClose: () => void }) {
  const t = useT();
  const pos = usePosPalette();
  const list = useReceiptPrintRequests();
  const { approve, reject, printed } = useReceiptPrintActions();
  const printReceipt = useReceiptPrinter();
  const { canAction } = usePermissions();
  const editable = canAction('printReceipts');
  const settings = usePublicSettings();
  const automatic = settings.data?.receiptPrintRegister;
  const push = useNotifications((s) => s.push);
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const printAbort = useRef<AbortController | null>(null);
  React.useEffect(() => () => printAbort.current?.abort(), []);
  const notify = (message: string, type: 'success' | 'error') => push({ message, type, at: new Date().toISOString() });

  async function print(row: ReceiptPrintRequest) {
    if (!editable || running.current) return;
    running.current = true;
    setBusy(row.id);
    const controller = new AbortController();
    printAbort.current = controller;
    try {
      const request = isPrintRequest(row);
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
      notify(`${t(row.type === 'preliminary' ? 'Счёт' : 'Чек')} ${displayOrderNumber(row.orderNumber)} ${t('распечатан')}`, 'success');
    } catch (error) { if (!controller.signal.aborted) notify(apiError(error), 'error'); }
    finally { printAbort.current = null; running.current = false; setBusy(null); }
  }

  async function refuse(row: ReceiptPrintRequest) {
    if (!editable || running.current) return;
    running.current = true;
    setBusy(row.id);
    try { await reject.mutateAsync(row.id); notify('Заявка отклонена', 'success'); }
    catch (error) { notify(apiError(error), 'error'); }
    finally { running.current = false; setBusy(null); }
  }

  /** The till has its own tiles, a phone the buttons of the app. */
  const action = (row: ReceiptPrintRequest, title: string, main: boolean, onPress: () => void) => {
    const disabled = !editable || !!busy;
    const label = `${t(title)}: ${requestSubject(row, t)}`;
    return pos
      ? <Tile kind={main ? 'accent' : 'dark'} minHeight={48} label={label} disabled={disabled} onPress={onPress} style={styles.tillAction}
        textStyle={styles.tillActionText}>{title}</Tile>
      : <Button title={title} size="md" variant={main ? 'primary' : 'secondary'} accessibilityLabel={label} disabled={disabled}
        onPress={onPress} style={styles.action} />;
  };

  const section = (title: string, rows: ReceiptPrintRequest[], empty: string) => <View style={styles.section}>
    <Text style={[styles.title, pos && { color: pos.muted, fontWeight: '500' }]} translate>{title}</Text>
    {!rows.length ? <Text style={styles.empty} translate>{empty}</Text> : <View style={pos ? styles.tillRows : styles.rows}>
      {rows.map((row) => <View key={row.id} style={pos ? [styles.tillRow, { backgroundColor: pos.tile }] : styles.row}>
        <View style={[styles.head, pos && styles.tillHead]}>
          <View style={styles.about}>
            <Text style={[styles.subject, pos && [styles.tillSubject, { color: pos.ink }]]}>{requestSubject(row, t)}</Text>
            <Text style={[styles.detail, pos && [styles.tillDetail, { color: pos.muted }]]}>
              {[displayOrderNumber(row.orderNumber), row.waiterName, timeHM(row.createdAt)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Text numberOfLines={1} style={[styles.sum, pos && [styles.tillSubject, { color: pos.ink }]]}>{money(row.amount)}</Text>
        </View>
        <View style={[styles.actions, pos && styles.tillActions]}>
          {busy === row.id ? <ActivityIndicator color={pos?.ink ?? colors.primary} size="small" /> : null}
          {isPrintRequest(row) && row.status !== 'approved' ? action(row, 'Отклонить', false, () => void refuse(row)) : null}
          {action(row, 'Напечатать', isPrintRequest(row), () => void print(row))}
        </View>
      </View>)}
    </View>}
  </View>;

  const rows = list.data ?? [];
  return <BottomSheet visible modal={768} dialogFrom={768} title="Печать чека" onClose={onClose}>
    <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {automatic ? <Text style={styles.automatic}>
        {`${t('Заявки официантов сразу печатает')} «${automatic.name}». ${t('Здесь остаётся то, что не напечаталось.')}`}
      </Text> : null}
      {list.isPending ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : list.isError ? <View style={styles.section}>
        <Text accessibilityRole="alert" style={styles.error}>{apiError(list.error)}</Text>
        <Button title="Повторить" size="md" variant="secondary" onPress={() => void list.refetch()} />
      </View> : <>
        {section('Заявки официантов', rows.filter(isPrintRequest), 'Заявок на печать нет')}
        {settings.isSuccess && !settings.data.receiptPrintRequestsOnly
          ? section('Доступные к печати', rows.filter((row) => !isPrintRequest(row)), 'Доступных заказов к печати нет') : null}
      </>}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  strip: { flexShrink: 0, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.primary },
  stripText: { color: colors.white, fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', textAlign: 'center' },
  content: { gap: 20, paddingVertical: 4 },
  automatic: { color: colors.textMuted, fontSize: fontSize.sm, lineHeight: 20 },
  loading: { marginVertical: 24 },
  error: { color: colors.danger, fontSize: fontSize.sm, lineHeight: 20 },
  section: { gap: spacing.sm },
  title: { paddingHorizontal: 4, color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20, fontWeight: '600' },
  empty: { paddingVertical: 16, textAlign: 'center', color: colors.textMuted, fontSize: fontSize.sm, lineHeight: 20 },
  rows: { gap: 8 },
  row: { gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  about: { flex: 1, minWidth: 0, gap: 2 },
  subject: { color: colors.textPrimary, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  detail: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  sum: { color: colors.textPrimary, fontSize: 16, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  action: { flex: 1 },
  tillRows: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  tillRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, paddingRight: 8, paddingLeft: 14 },
  tillHead: { flex: 1, minWidth: 0 },
  tillSubject: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  tillDetail: { fontSize: 14, lineHeight: 19 },
  tillActions: { gap: posLayout.gap },
  tillAction: { width: 152 },
  tillActionText: { fontSize: 16 },
});
