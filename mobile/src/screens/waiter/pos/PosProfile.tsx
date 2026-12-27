import React from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { useQuery } from '@tanstack/react-query';
import { ShiftElapsed } from '@/components/ShiftCard';
import { ShiftSummarySheet } from '@/components/ShiftSummarySheet';
import { WorkspaceSwitcher } from '@/components/WorkspaceSwitcher';
import { PrivacyPolicyLink } from '@/components/PrivacyPolicyLink';
import { ScrollView } from '@/components/themed';
import { Text } from '@/components/typography';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { beep } from '@/lib/sound';
import { reportPeriodRange } from '@/screens/admin/ReportPeriodFilter';
import { WaiterVoiceSettingsSheet } from '@/screens/kitchen/KitchenVoiceSettingsSheet';
import { pushStatusText, REQUEST_KIND, REQUEST_STATUS, WaiterOrderDetails } from '@/screens/profile/ProfileScreen';
import { useShiftStartRequest } from '@/services/api/shift-request';
import { useCurrentShift, useEndShift, useStartShift, useWaiterCabinet, useWaiterRequests } from '@/services/api/waiter';
import { playNotificationSoundTest, usePushNotifications } from '@/services/push';
import { useAuth } from '@/store/auth';
import { useLocale, type Locale } from '@/store/locale';
import { useNotifications } from '@/store/notifications';
import { useTerminalLock } from '@/store/terminalLock';
import { TillBlock } from '@/theme';
import { posLayout, usePos } from '@/theme/pos';
import type { WaiterShift } from '@/types';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { leaveTerminal } from '../lockTerminal';
import type { TerminalReportData } from '../terminalReportData';
import { PosCheck } from './PosArchive';
import { Choice, Joined, PosInfo, PosNotice, PosRow, PosScreen, Tile } from './PosParts';

const PERIODS = [
  { value: 'day', preset: 'today', label: 'Сегодня' },
  { value: 'week', preset: 'week', label: '7 дней' },
  { value: 'month', preset: 'month', label: '30 дней' },
] as const;
type Period = (typeof PERIODS)[number]['value'];

/**
 * The employee at the till: the shift, the settings of the register and the day in figures, all on one screen of tiles
 * (PWA pos/PosProfile). A plain waiter keeps the profile of the phone.
 */
export function PosProfile({ takesPayments, onBack, onChecks }: {
  /** A cashier's figures are the money taken; anyone else's are the orders served. */
  takesPayments: boolean;
  onBack: () => void;
  onChecks: () => void;
}) {
  const t = useT();
  const c = usePos();
  const user = useAuth((state) => state.user);
  const locale = useLocale((state) => state.locale);
  const setLocale = useLocale((state) => state.setLocale);
  const lightTheme = useTerminalLock((state) => state.lightTheme);
  const setLightTheme = useTerminalLock((state) => state.setLightTheme);
  const notifications = useNotifications((state) => state.history);
  const push = useNotifications((state) => state.push);
  const notify = usePushNotifications(!!user);
  const requests = useWaiterRequests();
  const [period, setPeriod] = React.useState<Period>('day');
  const [orderId, setOrderId] = React.useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = React.useState(false);
  const [summary, setSummary] = React.useState<WaiterShift | null>(null);
  const reprintable = useWaiterCabinet(period).data?.reprintableOrderIds;
  const trackShift = user?.permissions?.workShiftRequired !== false;
  const shiftQ = useCurrentShift(trackShift);
  const shiftRequest = useShiftStartRequest(trackShift && shiftQ.isSuccess && !shiftQ.data);
  const startShift = useStartShift();
  const endShift = useEndShift();
  if (!user) return null;

  const active = shiftQ.data?.status === 'active' ? shiftQ.data : null;
  const canEnablePush = !['subscribed', 'unsupported', 'unavailable', 'checking'].includes(notify.status);
  const say = (message: string, type: 'error' | 'success' | 'info') => push({ message, type, at: new Date().toISOString() });
  async function changeShift() {
    try {
      if (active) setSummary(await endShift.mutateAsync());
      else say(await startShift.mutateAsync() ? 'Смена начата' : 'Запрос на начало смены отправлен', 'success');
    } catch (error) {
      say(apiError(error), 'error');
    }
  }
  const enablePush = () => {
    if (notify.status !== 'denied') { void notify.enable(); return; }
    // The system asks once; after a refusal only its settings turn the notifications on.
    Linking.openSettings().catch(() => say('Откройте настройки уведомлений EDU POS на телефоне', 'info'));
  };

  return <PosScreen>
    <PosRow>
      <Tile fixed onPress={onBack}>Назад</Tile>
      <PosInfo title={user.name} facts={[`${t(user.positionName ?? (user.role === 'OWNER' ? 'Владелец' : 'Кассир'))} · ${user.phone}`]} />
      <Tile onPress={onChecks}>Мои чеки</Tile>
      <Tile fixed kind="red" onPress={leaveTerminal}>Выйти</Tile>
    </PosRow>

    <View style={styles.body}>
      <ScrollView style={styles.side} contentContainerStyle={styles.column} showsVerticalScrollIndicator={false}>
        {trackShift ? <Block title="Смена">
          {!active && shiftRequest.data?.status === 'pending' ? <PosNotice>Ожидается подтверждение начала смены</PosNotice> : <>
            {active ? <Joined>
              <Figure label="Начало" value={timeHM(active.startedAt)} />
              <Figure label="Время в смене"><ShiftElapsed startedAt={active.startedAt} style={[styles.figureValue, { color: c.ink }]} /></Figure>
            </Joined> : null}
            <Tile kind={active ? 'accent' : 'green'} busy={shiftQ.isLoading || startShift.isPending || endShift.isPending}
              onPress={() => void changeShift()}>{active ? 'Завершить смену' : 'Начать смену'}</Tile>
          </>}
        </Block> : null}
        <Block title="Язык">
          <Choice<Locale> label="Язык" value={locale} onChange={setLocale}
            options={[{ value: 'ky', label: 'Кыргызча' }, { value: 'ru', label: 'Русский' }]} />
        </Block>
        <Block title="Тема">
          <Choice label="Тема" value={lightTheme ? 'light' : 'dark'} onChange={(value) => setLightTheme(value === 'light')}
            options={[{ value: 'dark', label: 'Тёмная' }, { value: 'light', label: 'Светлая' }]} />
        </Block>
        <Block title="Звук и уведомления">
          <Text translate style={[styles.quiet, { color: c.muted }]}>
            {notify.status === 'subscribed' ? 'Уведомления включены: придут, даже если касса закрыта' : pushStatusText(notify.status, notify.failure)}</Text>
          {canEnablePush ? <Tile kind="accent" onPress={enablePush}>Включить уведомления</Tile> : null}
          <Joined>
            <Tile grow square onPress={() => setVoiceOpen(true)}>Настройки озвучки</Tile>
            <Tile grow square onPress={() => { void beep('notify'); void playNotificationSoundTest(); }}>Проверить звук</Tile>
          </Joined>
        </Block>
        <TillBlock><WorkspaceSwitcher /><PrivacyPolicyLink /></TillBlock>
        <Text style={[styles.version, { color: c.muted }]}>v{Constants.expoConfig?.version ?? ''}</Text>
      </ScrollView>

      <ScrollView style={styles.main} contentContainerStyle={styles.column} showsVerticalScrollIndicator={false}>
        <Block title={takesPayments ? 'Принято оплат' : 'Мои заказы'}>
          <Choice<Period> label="Период" value={period} onChange={setPeriod} options={PERIODS} />
          {takesPayments ? <TakenFigures period={period} cashierId={user.id} /> : <ServedFigures period={period} />}
        </Block>
        <View style={styles.lists}>
          <Block title="Заявки" list>
            {requests.isPending ? <ActivityIndicator color={c.accent} /> : requests.isError && !requests.data ? <Failure>Не удалось загрузить заявки</Failure>
              : !requests.data?.length ? <Text translate style={[styles.quiet, { color: c.muted }]}>Заявок пока нет</Text>
              : <View style={styles.lines}>{requests.data.map((request) => <PosCheck key={request.id} title={t(REQUEST_KIND[request.kind])}
                sum={request.amount ? money(request.amount) : undefined} onPress={() => setOrderId(request.orderId)}
                notes={[[
                  t((REQUEST_STATUS[request.status] ?? REQUEST_STATUS.pending).label), displayOrderNumber(request.orderNumber),
                  request.tableNumber != null && `${t('Стол')} ${request.tableNumber}`, timeHM(request.createdAt), request.itemName, request.reason,
                ].filter(Boolean).join(' · ')]} />)}</View>}
          </Block>
          <Block title="Уведомления" list>
            {notifications.length ? <View style={styles.lines}>{notifications.map(({ id, message, at }) => (
              <View key={id} style={[styles.notification, { backgroundColor: c.dark }]}>
                <Text style={[styles.message, { color: c.ink }]}>{message}</Text>
                <Text style={[styles.quiet, { color: c.muted }]}>{timeHM(at)}</Text>
              </View>
            ))}</View> : <Text translate style={[styles.quiet, { color: c.muted }]}>Уведомлений пока нет</Text>}
          </Block>
        </View>
      </ScrollView>
    </View>
    {orderId ? <WaiterOrderDetails id={orderId} onClose={() => setOrderId(null)} reprintable={reprintable?.includes(orderId) ?? false} /> : null}
    <WaiterVoiceSettingsSheet visible={voiceOpen} onClose={() => setVoiceOpen(false)} userId={user.id} />
    <ShiftSummarySheet shift={summary} visible={!!summary} onClose={() => setSummary(null)} />
  </PosScreen>;
}

function Block({ title, list = false, children }: { title: string; list?: boolean; children: React.ReactNode }) {
  const c = usePos();
  return <View style={[styles.block, list && styles.listBlock, { backgroundColor: c.panel }]}>
    <Text translate style={[styles.blockTitle, { color: c.muted }]}>{title}</Text>
    {children}
  </View>;
}

function Figure({ label, value, children }: { label: string; value?: React.ReactNode; children?: React.ReactNode }) {
  const c = usePos();
  return <View style={[styles.figure, { backgroundColor: c.dark }]}>
    <Text translate numberOfLines={1} style={[styles.figureLabel, { color: c.muted }]}>{label}</Text>
    {children ?? <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.figureValue, { color: c.ink }]}>{value}</Text>}
  </View>;
}

/** Three figures in a row. */
function Figures({ rows }: { rows: [string, React.ReactNode][][] }) {
  return <View style={styles.figures}>{rows.map((row, index) => <View key={index} style={styles.figureRow}>
    {row.map(([label, value]) => <Figure key={label} label={label} value={value} />)}
  </View>)}</View>;
}

function Failure({ children }: { children: string }) {
  const c = usePos();
  return <Text accessibilityRole="alert" translate style={[styles.quiet, { color: c.itemRejected }]}>{children}</Text>;
}

/** What the cashier took: the same figures as «Отчёт за период» with this cashier chosen. */
function TakenFigures({ period, cashierId }: { period: Period; cashierId: string }) {
  const { dateFrom, dateTo } = reportPeriodRange(PERIODS.find(({ value }) => value === period)!.preset, warehouseLocalTime().date);
  const report = useQuery({
    queryKey: ['orders', 'taken', cashierId, dateFrom, dateTo],
    queryFn: async ({ signal }) => (await api.get<TerminalReportData>('/terminal/report', { signal, params: {
      from: new Date(`${dateFrom}T00:00:00+06:00`).toISOString(),
      to: new Date(new Date(`${dateTo}T00:00:00+06:00`).getTime() + 86_400_000).toISOString(),
      cashierId,
    } })).data,
  });
  if (report.isError && !report.data) return <Failure>Не удалось загрузить статистику</Failure>;
  const totals = report.data?.totals;
  const sum = (value?: number) => value === undefined ? '…' : money(value);
  return <Figures rows={[
    [['Выручка', sum(totals?.revenue)], ['Чеков', totals?.checks ?? '…'], ['Наличные', sum(totals?.cash)]],
    [['Карта', sum(totals?.card)], ['QR-код', sum(totals?.qr)], ['Возвраты', sum(totals?.refunded)]],
  ]} />;
}

function ServedFigures({ period }: { period: Period }) {
  const cabinet = useWaiterCabinet(period);
  if (cabinet.isError && !cabinet.data) return <Failure>Не удалось загрузить статистику</Failure>;
  const stats = cabinet.data?.stats;
  return <Figures rows={[[['Выручка', stats ? money(stats.revenue) : '…'], ['Завершено', stats?.completed ?? '…'], ['Отменено', stats?.cancelled ?? '…']]]} />;
}

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0, flexDirection: 'row', gap: posLayout.gap },
  side: { flexGrow: 0, flexShrink: 0, width: '32%', minWidth: 290, maxWidth: 400 },
  main: { flex: 1, minWidth: 0 },
  // The foot is left free for the radio button, which floats over the corner.
  column: { gap: posLayout.gap, paddingBottom: 72 },
  block: { gap: 10, padding: 12, borderRadius: posLayout.radius },
  listBlock: { flexGrow: 1, flexBasis: 280, minWidth: 0 },
  blockTitle: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  lists: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: posLayout.gap },
  lines: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  quiet: { fontSize: 14, lineHeight: 19 },
  notification: { gap: 3, paddingVertical: 9, paddingHorizontal: 12 },
  message: { fontSize: 14, lineHeight: 19 },
  version: { fontSize: 12, textAlign: 'center' },
  figures: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  figureRow: { flexDirection: 'row', gap: posLayout.joined },
  figure: { flex: 1, minWidth: 0, gap: 4, paddingVertical: 10, paddingHorizontal: 12 },
  figureLabel: { fontSize: 13, lineHeight: 17 },
  figureValue: { fontSize: 21, lineHeight: 28, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
