import { RefreshControl, ScrollView, View, SafeAreaView } from '@/components/themed';
import { gridLayout } from '@/lib/layout';
import { StaffShiftCard } from '@/components/StaffShiftGate';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, Platform, StyleSheet, useWindowDimensions, Vibration } from 'react-native';
import { Text } from '@/components/typography';

import { FastPressable } from '@/components/FastPressable';
import { Button, Card, EmptyState, Loading, SegmentTabs } from '@/components/ui';
import { OrderBadge } from '@/components/StatusBadge';
import { AppHeader } from '@/components/AppHeader';
import { ConnectionStatus, OfflineBanner } from '@/components/ConnectionStatus';
import { PwaIcon } from '@/components/PwaIcon';
import { DateField } from '@/components/DateField';
import { colors, fontSize, radius, spacing } from '@/theme';

/** Кастомная PNG-иконка отмены действия (красный круг) — как на PWA. */
const UNDO_ACTION_ICON = require('../../../assets/undo-action-icon.png');
import {
  useKitchenOrders,
  useAccept,
  useReadyItems,
  useRejectItems,
  type KitchenTab,
  type KitchenHistoryRange,
} from '@/services/api/kitchen';
import { usePrepStations } from '@/services/api/prepStations';
import { dateToIso } from '@/utils/calendarDate';
import { useSocketEvent } from '@/services/socket';
import { SERVER_EVENTS } from '@/services/socket/events';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { disconnectSocket } from '@/services/socket';
import { notificationDeduper, unregisterPushDevice } from '@/services/push';
import { kitchenVoice } from '@/services/kitchenVoice';
import { getKitchenVoiceSettings } from '@/services/kitchenVoiceSettings';
import { stationVoice, type StationVoicedOrder } from '@/services/realtimeVoice';
import { isPttBackgroundRuntimeActive } from '@/features/ptt/backgroundFlag';
import { beep } from '@/lib/sound';
import {
  displayOrderNumber,
  timeHM,
  dateDM,
  elapsed,
  orderItemDisplayName,
} from '@/utils/format';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { ModifierSummary } from '@/components/ModifierSummary';
import { StopListSheet } from './StopListSheet';
import { KitchenVoiceSettingsSheet } from './KitchenVoiceSettingsSheet';
import { KitchenStatsSheet } from './KitchenStatsSheet';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { BottomSheet } from '@/components/BottomSheet';
import { deliveryDetails, orderLocation } from '@/screens/waiter/orderRules';
import type { Order, OrderItemStatus, OrderSetComponent, OrderStatus, PrepStation } from '@/types';
import { KitchenHandControlProvider } from '@/features/hand-control/KitchenHandControl';
import { HandTargetClip, HandTargetEnabled, HandTargetIdentity, HandTargetLayer } from '@/features/hand-control/targets';

const TABS: { key: KitchenTab; label: string }[] = [
  { key: 'new', label: 'Новые' },
  { key: 'in_work', label: 'В работе' },
  { key: 'ready', label: 'Завершенные' },
  { key: 'rejected', label: 'Отказанные' },
  { key: 'cancelled', label: 'Отменённые' },
];

/** Порог «долгого» ожидания, после которого таймер краснеет (сек). */
const SLOW_AFTER = 20 * 60;
/** Сколько секунд показывается блок отмены, прежде чем действие уйдёт официанту. */
const UNDO_SECONDS = 8;

const FINAL_ITEM_STATUSES: OrderItemStatus[] = ['rejected', 'cancelled', 'ready', 'served'];
const QR_ORDER_COMMENT = 'Заказ из QR-меню';

type PendingAction = {
  orderId: string;
  station: PrepStation;
  type: 'reject' | 'ready';
  itemIds: string[];
  setComponentIds: string[];
  /** Частичная готовность или отказ по количеству обычной позиции. */
  partial?: { itemId: string; quantity: number }[];
  deadline: number;
};

function backgroundRuntimeHandlesAudio() {
  return Platform.OS === 'android' && AppState.currentState !== 'active' && isPttBackgroundRuntimeActive();
}

/** Русское склонение: 1 позиция, 2 позиции, 5 позиций. */
function pluralPositions(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'позиций';
  if (b > 1 && b < 5) return 'позиции';
  if (b === 1) return 'позиция';
  return 'позиций';
}

function kitchenCardBadgeStatus(order: Order, tab: KitchenTab): OrderStatus {
  if (tab === 'cancelled') return 'cancelled';
  if (tab === 'rejected') return 'rejected';
  if (tab !== 'ready' || order.status === 'paid') return order.status;
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  if (activeItems.length === 0) return order.status;
  if (activeItems.every((item) => item.status === 'served')) return 'served';
  if (activeItems.every((item) => item.status === 'ready' || item.status === 'served')) return 'ready';
  return order.status;
}

function isQrOrder(order: Order) {
  return order.source === 'qr' || order.comment?.trim() === QR_ORDER_COMMENT;
}

function kitchenItemComment(comment: string | null, qrOrder: boolean) {
  if (!comment) return null;
  const value = comment.trim();
  if (!qrOrder) return value;
  const withoutGuestPrefix = value.replace(/^Гость\s+\d+\s*·\s*/, '').trim();
  if (/^Гость\s+\d+$/.test(withoutGuestPrefix)) return null;
  return withoutGuestPrefix || null;
}

function kitchenOrderComment(comment: string | null, qrOrder: boolean) {
  if (!comment) return null;
  const value = comment.trim();
  if (qrOrder && value === QR_ORDER_COMMENT) return null;
  return value;
}

export function KitchenBoardScreen({ defaultStation }: { defaultStation: 'kitchen' | 'bar' }) {
  const t = useT();
  const [tab, setTab] = useState<KitchenTab>('new');
  const { stations } = usePrepStations();
  const station = useAuth((state) => state.user?.prepStation) ?? defaultStation;
  const stationName = stations.find((entry) => entry.id === station)?.name ??
    (station === 'bar' ? 'Бар' : station === 'kitchen' ? 'Кухня' : 'Станция приготовления');
  const [history, setHistory] = useState<KitchenHistoryRange | undefined>();
  const historyTab = tab === 'ready' || tab === 'cancelled' || tab === 'rejected';
  const [now, setNow] = useState(() => Date.now());
  const [stopListOpen, setStopListOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const barThemeControl = useAuth((state) => state.user?.role === 'BAR');
  const [statsOpen, setStatsOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const orders = useKitchenOrders(tab, station, historyTab ? history : undefined);
  const newOrders = useKitchenOrders('new', station, undefined, tab !== 'new');
  const workingOrders = useKitchenOrders('in_work', station, undefined, tab !== 'in_work');
  const accept = useAccept(station);
  const readyItems = useReadyItems(station);
  const rejectItems = useRejectItems(station);
  const logout = useAuth((s) => s.logout);
  const push = useNotifications((s) => s.push);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Новый заказ: звук + вибрация + тост (по настройкам) + озвучка станции.
  useSocketEvent<StationVoicedOrder>(
    SERVER_EVENTS.KITCHEN_NEW_ORDER,
    (order) => {
      const text = stationVoice(order, station, useAuth.getState().user?.cafeId);
      if (!text) return;
      if (backgroundRuntimeHandlesAudio()) return;
      const settings = getKitchenVoiceSettings();
      const message = order.source === 'delivery' || order.source === 'pickup'
        ? `${orderLocation(order)} · ${order.orderNumber}`
        : `Новый заказ ${order.orderNumber} · Стол ${order.table?.number}`;
      const notification = {
        notificationId: order.updatedAt ? `kitchen:${order.id}:${order.updatedAt}` : undefined,
        type: 'info',
        orderId: order.id,
      };
      if (settings.notificationsEnabled && notificationDeduper.claim(notification, message)) {
        void beep('newOrder');
        Vibration.vibrate(400);
        const orderNumber = displayOrderNumber(order.orderNumber);
        push({
          message,
          orderId: order.id,
          orderNumber,
          at: new Date().toISOString(),
        });
      }
      kitchenVoice.enqueue(text);
    },
    [station, push],
  );

  // Backend добавляет voice.text только для полной отмены/отказа — озвучиваем.
  useSocketEvent<StationVoicedOrder>(
    SERVER_EVENTS.ORDER_STATUS_CHANGED,
    (order) => {
      const text = stationVoice(order, station, useAuth.getState().user?.cafeId);
      if (!text) return;
      if (backgroundRuntimeHandlesAudio()) return;
      if (getKitchenVoiceSettings().notificationsEnabled && notificationDeduper.claim({
        notificationId: order.updatedAt ? `kitchen-status:${order.id}:${order.updatedAt}:${station}` : undefined,
        type: 'info',
        orderId: order.id,
      }, text)) void beep('notify');
      kitchenVoice.enqueue(text);
    },
    [station],
  );

  const onLogout = () => {
    void unregisterPushDevice();
    disconnectSocket();
    logout();
  };

  // Отправляет отложенное действие на сервер (= «уходит официанту»).
  const commit = useCallback(
    (p: PendingAction) => {
      const run =
        p.type === 'reject'
          ? rejectItems.mutateAsync({
              orderId: p.orderId,
              station: p.station,
              itemIds: p.itemIds,
              setComponentIds: p.setComponentIds,
              partial: p.partial,
            })
          : readyItems.mutateAsync({
              orderId: p.orderId,
              station: p.station,
              itemIds: p.itemIds,
              setComponentIds: p.setComponentIds,
              partial: p.partial,
            });
      void run.then((order) => {
        const message = p.type === 'reject'
          ? 'Отказ по блюдам сохранён'
          : order.status === 'ready'
            ? `Заказ ${displayOrderNumber(order.orderNumber)} готов`
            : p.itemIds.length + p.setComponentIds.length + (p.partial?.length ?? 0) === 1
              ? 'Блюдо готово'
              : 'Блюда готовы';
        push({ message, type: p.type === 'reject' ? 'danger' : 'success', at: new Date().toISOString() });
      }).catch((err) => push({ message: apiError(err), type: 'error', at: new Date().toISOString() }));
    },
    [push, readyItems, rejectItems],
  );

  const commitRef = useRef(commit);
  commitRef.current = commit;

  // По истечении таймера действие фиксируется и уходит на сервер.
  useEffect(() => {
    if (!pending) return undefined;
    const id = setTimeout(() => {
      commitRef.current(pending);
      setPending(null);
    }, Math.max(0, pending.deadline - Date.now()));
    return () => clearTimeout(id);
  }, [pending]);

  const onBatch = useCallback(
    (
      orderId: string,
      type: 'reject' | 'ready',
      ids: { itemIds: string[]; setComponentIds: string[]; partial?: { itemId: string; quantity: number }[] },
    ) => {
      // Новое действие, пока предыдущее не подтверждено — фиксируем предыдущее сразу.
      setPending((current) => {
        if (current) commitRef.current(current);
        return { orderId, station, type, ...ids, deadline: Date.now() + UNDO_SECONDS * 1000 };
      });
    },
    [station],
  );

  const list = orders.data ?? [];
  const stationPending = pending?.station === station ? pending : null;
  const undoSecondsLeft = pending ? Math.max(0, Math.ceil((pending.deadline - now) / 1000)) : 0;
  const pendingCount = pending ? pending.itemIds.length + pending.setComponentIds.length : 0;

  // PWA column-fill: balance keeps consecutive orders together in each column.
  const { width: winWidth } = useWindowDimensions();
  const stackedToolbar = winWidth < 960;
  const colGap = spacing.lg;
  const contentPadding = winWidth >= 600 ? 20 : spacing.lg;
  const { columns } = gridLayout(winWidth, contentPadding, colGap, 264, 4);
  const today = dateToIso(new Date(now));

  return (
    <KitchenHandControlProvider activeLayer={voiceOpen || settingsOpen ? 'voice' : stopListOpen ? 'stop-list' : 'board'}>
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <OfflineBanner />
      <AppHeader
        left={
          <Text style={styles.clock}>
            {new Date(now).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        }
        right={
          <>
            <ConnectionStatus />
            {barThemeControl && <FastPressable onPress={() => setSettingsOpen(true)} hitSlop={8} accessibilityLabel="Настройки"><PwaIcon name="adminSettings" size={22} color={colors.textSecondary} /></FastPressable>}
            <FastPressable onPress={onLogout} hitSlop={8}>
              <Text style={styles.logout} translate>Выйти</Text>
            </FastPressable>
          </>
        }
      />

      <View style={{ paddingHorizontal: contentPadding, paddingTop: spacing.sm }}>
        <Text style={styles.toolbarBtnText} translate>{stationName}</Text>
      </View>

      <View style={[styles.tabsBar, stackedToolbar && styles.tabsBarStacked]}>
        <View style={stackedToolbar ? styles.tabsFullWidth : styles.tabsFlexible}>
          <SegmentTabs items={TABS} value={statsOpen ? '' : tab} onChange={(value) => { if (value) setTab(value); setStatsOpen(false); }} counts={{ new: (tab === 'new' ? list : newOrders.data)?.length ?? 0, in_work: (tab === 'in_work' ? list : workingOrders.data)?.length ?? 0 }} />
        </View>
        <ToolbarActions stacked={stackedToolbar}>
        <FastPressable
          onPress={() => setStatsOpen((value) => !value)}
          style={[styles.toolbarBtn, statsOpen && styles.toolbarBtnPrimary]}
          hitSlop={6}
        >
          <Text style={[styles.toolbarBtnText, statsOpen && styles.toolbarBtnTextPrimary]} translate>Статистика</Text>
        </FastPressable>
        <FastPressable
          onPress={() => setVoiceOpen(true)}
          style={[styles.toolbarBtn, voiceOpen && styles.toolbarBtnSoft]}
          hitSlop={6}
        >
          <PwaIcon name="speaker" size={18} color={colors.primary} />
          <Text style={styles.toolbarBtnText} translate>Озвучка</Text>
          <View style={voiceOpen ? styles.chevronUp : undefined}>
            <PwaIcon name="chevronDown" size={14} color={colors.primary} strokeWidth={2.2} />
          </View>
        </FastPressable>
        <FastPressable onPress={() => setStopListOpen(true)} style={styles.toolbarBtn} hitSlop={6}>
          <Text style={styles.toolbarBtnText} translate>Стоп-лист</Text>
        </FastPressable>
        </ToolbarActions>
      </View>

      {historyTab && !statsOpen ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, paddingHorizontal: contentPadding, paddingBottom: spacing.sm }}>
          <DateField label="Дата с" value={history?.from ?? today} maximumDate={new Date()}
            containerStyle={{ flex: 1 }} onChangeText={(from) => {
              const nextFrom = from || today;
              const currentTo = history?.to ?? today;
              setHistory({ from: nextFrom, to: nextFrom > currentTo ? nextFrom : currentTo });
            }} />
          <DateField label="Дата по" value={history?.to ?? today} maximumDate={new Date()}
            containerStyle={{ flex: 1 }} onChangeText={(to) => {
              const nextTo = to || today;
              const currentFrom = history?.from ?? today;
              setHistory({ from: nextTo < currentFrom ? nextTo : currentFrom, to: nextTo });
            }} />
        </View>
      ) : null}

      {statsOpen ? (
        <KitchenStatsSheet inline visible station={station} onClose={() => setStatsOpen(false)} />
      ) : orders.isLoading ? (
        <Loading />
      ) : orders.isError && !orders.data ? (
        <View style={{ paddingHorizontal: contentPadding, gap: spacing.sm }}>
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>{apiError(orders.error)}</Text>
          <Button title="Повторить" variant="secondary" onPress={() => void orders.refetch()} />
        </View>
      ) : list.length === 0 ? (
        <EmptyState
          text={
            tab === 'new'
              ? 'Новых заказов нет'
              : tab === 'in_work'
                ? 'Нет заказов в работе'
                : tab === 'ready'
                  ? 'Завершённых заказов нет'
                  : tab === 'cancelled'
                    ? 'Отменённых заказов нет'
                    : 'Отказанных заказов нет'
          }
        />
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.list, { paddingHorizontal: contentPadding, paddingTop: contentPadding }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={orders.isFetching} onRefresh={() => orders.refetch()} />
          }
        >
          <HandTargetClip viewRef={scrollRef}><BalancedKitchenOrders columns={columns} gap={colGap} initialWidth={winWidth - contentPadding * 2}>
            {list.map((o) => (
              <KitchenCard
                key={`${station}:${tab}:${o.id}`}
                order={o}
                tab={tab}
                now={now}
                submitting={accept.isPending}
                pendingItemIds={stationPending?.orderId === o.id ? [...stationPending.itemIds, ...stationPending.setComponentIds] : []}
                pendingType={stationPending?.orderId === o.id ? stationPending.type : null}
                pendingPartial={stationPending?.orderId === o.id ? stationPending.partial ?? [] : []}
                onAccept={() => accept.mutate(o.id, {
                  onSuccess: () => {
                    const activeStation = useAuth.getState().user?.prepStation ?? defaultStation;
                    if (activeStation === station && tab === 'new' && list.length === 1) setTab('in_work');
                  },
                  onError: (err: unknown) => push({ message: apiError(err), type: 'error', at: new Date().toISOString() }),
                })}
                onBatch={(type, ids) => onBatch(o.id, type, ids)}
              />
            ))}
          </BalancedKitchenOrders></HandTargetClip>
        </ScrollView>
      )}

      {/* Нижний блок отмены действия с таймером */}
      {pending ? (
        <View pointerEvents="box-none" style={styles.undoOuter}>
          <View style={styles.undoCard}>
            <Image source={UNDO_ACTION_ICON} style={styles.undoIcon} resizeMode="contain" />

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.undoTitle} numberOfLines={1} translate>
                {pendingCount} {pluralPositions(pendingCount)}{' '}
                {pending.type === 'reject' ? 'помечены как отказ' : 'помечены как готовые'}
              </Text>
              <Text style={styles.undoSub} translate>
                Отправка официанту через{' '}
                <Text style={styles.undoSeconds} translate>{String(undoSecondsLeft).padStart(2, '0')} сек</Text>
              </Text>
            </View>
            <FastPressable onPress={() => setPending(null)} style={styles.undoBtn} handTargetKey={JSON.stringify(pending)}>
              <Text style={styles.undoBtnText} translate>Отменить</Text>
            </FastPressable>
          </View>
        </View>
      ) : null}

      <HandTargetLayer name="stop-list"><StopListSheet visible={stopListOpen} station={station} onClose={() => setStopListOpen(false)} /></HandTargetLayer>
      <HandTargetLayer name="voice"><KitchenVoiceSettingsSheet visible={voiceOpen} onClose={() => setVoiceOpen(false)} /></HandTargetLayer>
      {barThemeControl && <HandTargetLayer name="voice"><BottomSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title="Настройки"><StaffShiftCard /><ThemeSwitch /></BottomSheet></HandTargetLayer>}
    </SafeAreaView>
    </KitchenHandControlProvider>
  );
}

/** Minimax partition of consecutive, indivisible cards, as CSS balanced columns. */
export function balanceKitchenColumns(heights: readonly number[], columnCount: number, gap: number): { placements: { column: number; top: number }[]; height: number } {
  const count = heights.length;
  if (!count) return { placements: [], height: 0 };
  const columns = Math.min(count, Math.max(1, Math.floor(columnCount) || 1));
  const spacing = Math.max(0, Number.isFinite(gap) ? gap : 0);
  const prefix = [0];
  for (const height of heights) prefix.push(prefix[prefix.length - 1] + Math.max(0, Number.isFinite(height) ? height : 0) + spacing);
  const groupHeight = (start: number, end: number) => prefix[end] - prefix[start] - spacing;
  const costs = Array.from({ length: columns + 1 }, () => Array<number>(count + 1).fill(Infinity));
  const cuts = Array.from({ length: columns + 1 }, () => Array<number>(count + 1).fill(0));
  costs[0][0] = 0;
  for (let column = 1; column <= columns; column++) {
    for (let end = column; end <= count; end++) {
      for (let start = column - 1; start < end; start++) {
        const cost = Math.max(costs[column - 1][start], groupHeight(start, end));
        // Fill the earlier column first when equally balanced partitions exist.
        if (cost <= costs[column][end]) {
          costs[column][end] = cost;
          cuts[column][end] = start;
        }
      }
    }
  }
  const placements = Array.from({ length: count }, () => ({ column: 0, top: 0 }));
  let end = count;
  for (let column = columns; column > 0; column--) {
    const start = cuts[column][end];
    for (let index = start; index < end; index++) placements[index] = { column: column - 1, top: prefix[index] - prefix[start] };
    end = start;
  }
  return { placements, height: costs[columns][count] };
}

function BalancedKitchenOrders({ columns, gap, initialWidth, children }: { columns: number; gap: number; initialWidth: number; children: React.ReactNode }) {
  const [width, setWidth] = useState(initialWidth);
  const [measurements, setMeasurements] = useState<Record<string, { width: number; height: number }>>({});
  const cards = React.Children.toArray(children);
  const keys = cards.map((card, index) => React.isValidElement(card) ? String(card.key ?? index) : String(index));
  const keySignature = keys.join('\u0000');
  const cardWidth = Math.max(1, (width - gap * (columns - 1)) / columns);
  const layout = useMemo(() => balanceKitchenColumns(keys.map(key => measurements[key]?.height ?? 240), columns, gap), [keySignature, measurements, columns, gap]);
  useEffect(() => {
    const live = new Set(keys);
    setMeasurements(current => {
      if (Object.keys(current).every(key => live.has(key))) return current;
      return Object.fromEntries(Object.entries(current).filter(([key]) => live.has(key)));
    });
  }, [keySignature]);
  const recordHeight = useCallback((key: string, measuredWidth: number, height: number) => {
    if (height <= 0 || measuredWidth <= 0) return;
    setMeasurements(current => {
      const previous = current[key];
      if (previous && Math.abs(previous.width - measuredWidth) < 0.1 && Math.abs(previous.height - height) < 0.1) return current;
      return { ...current, [key]: { width: measuredWidth, height } };
    });
  }, []);
  return <View onLayout={event => { const next = event.nativeEvent.layout.width; if (next > 0) setWidth(next); }} style={columns === 1 ? { gap, paddingBottom: cards.length ? gap : 0 } : { height: layout.height + (cards.length ? gap : 0) }}>
    {cards.map((card, index) => {
      const key = keys[index];
      const placement = layout.placements[index];
      const measured = measurements[key];
      const ready = columns === 1 || (measured && Math.abs(measured.width - cardWidth) < 0.5);
      return <View key={key} onLayout={event => recordHeight(key, event.nativeEvent.layout.width, event.nativeEvent.layout.height)} pointerEvents={ready ? 'auto' : 'none'} accessibilityElementsHidden={!ready} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'} style={columns === 1 ? { width: '100%' } : { position: 'absolute', left: placement.column * (cardWidth + gap), top: placement.top, width: cardWidth, opacity: ready ? 1 : 0 }}><HandTargetEnabled enabled={!!ready}>{card}</HandTargetEnabled></View>;
    })}
  </View>;
}

function KitchenCard({
  order,
  tab,
  now,
  submitting,
  pendingItemIds,
  pendingType,
  pendingPartial,
  onAccept,
  onBatch,
}: {
  order: Order;
  tab: KitchenTab;
  now: number;
  submitting: boolean;
  /** Блюда заказа с отложенным (ещё не подтверждённым) действием. */
  pendingItemIds: string[];
  pendingType: 'reject' | 'ready' | null;
  pendingPartial: { itemId: string; quantity: number }[];
  onAccept: () => void;
  onBatch: (
    type: 'reject' | 'ready',
    ids: { itemIds: string[]; setComponentIds: string[]; partial?: { itemId: string; quantity: number }[] },
  ) => void;
}) {
  const t = useT();
  const waitSec = Math.floor((now - new Date(order.createdAt).getTime()) / 1000);
  const slow = waitSec > SLOW_AFTER && (tab === 'new' || tab === 'in_work');
  const badgeStatus = kitchenCardBadgeStatus(order, tab);
  const historyAt = order.stationHistoryAt ?? order.createdAt;
  const qrOrder = isQrOrder(order);
  const visibleOrderComment = kitchenOrderComment(order.comment, qrOrder);
  // Частичный отказ/ожидание решения — только если отказ есть среди позиций ЭТОЙ станции.
  const stationRejected = order.items.some((it) => it.status === 'rejected');
  const waitingDecision = order.requiresWaiterDecision && stationRejected;
  const canSelect = (tab === 'new' || tab === 'in_work') && !waitingDecision;

  // «С собой»: если все живые позиции навынос — бейдж на весь заказ, иначе помечаем точечно.
  const liveItems = order.items.filter((it) => it.status !== 'rejected' && it.status !== 'cancelled');
  const allTakeaway = liveItems.length > 0 && liveItems.every((it) => it.takeaway);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Количество применяется одинаково к готовности и отказу, как в PWA.
  const [actionQtys, setActionQtys] = useState<Record<string, number>>({});
  const pendingQuantityById = new Map(pendingPartial.map((item) => [item.itemId, item.quantity]));
  // Свёрнутые сеты (по id позиции-сета): по умолчанию состав раскрыт.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  // Карта статусов по id — и обычные позиции, и блюда внутри сетов.
  const { statusById, componentIds } = useMemo(() => {
    const statusById = new Map<string, OrderItemStatus>();
    const componentIds = new Set<string>();
    for (const it of order.items) {
      statusById.set(it.id, it.status);
      for (const sc of it.setComponents ?? []) {
        statusById.set(sc.id, sc.status);
        componentIds.add(sc.id);
      }
    }
    return { statusById, componentIds };
  }, [order.items]);

  // Позицию можно выбрать, если она ещё «живая» и по ней нет отложенного действия.
  const isSelectable = (status: OrderItemStatus, id: string) =>
    canSelect && !FINAL_ITEM_STATUSES.includes(status) && !pendingItemIds.includes(id);

  // Чистим выбор от позиций, которые стали невыбираемыми (обновление по сокету / отложенное действие).
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set(
        [...prev].filter((id) => {
          const status = statusById.get(id);
          return status !== undefined && isSelectable(status, id);
        }),
      );
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusById, pendingItemIds.join(','), canSelect]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  // Выбор/снятие всего сета сразу.
  const toggleSet = (ids: string[], allSelected: boolean) => {
    if (ids.length === 0) return;
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) (allSelected ? next.delete(id) : next.add(id));
      return next;
    });
  };

  const clearSelection = () => {
    setSelected(new Set());
    setActionQtys({});
  };

  const runBatch = (type: 'reject' | 'ready') => {
    if (selected.size === 0) return;
    const itemIds: string[] = [];
    const setComponentIds: string[] = [];
    for (const id of selected) (componentIds.has(id) ? setComponentIds : itemIds).push(id);
    // Состав сета выбирается по компонентам; обычная позиция — по количеству.
    const partial: { itemId: string; quantity: number }[] = [];
    for (const id of itemIds) {
      const it = order.items.find((i) => i.id === id);
      if (!it) continue;
      const qty = Math.min(it.quantity, Math.max(1, actionQtys[id] ?? it.quantity));
      if (qty < it.quantity) partial.push({ itemId: id, quantity: qty });
    }
    onBatch(type, { itemIds, setComponentIds, partial: partial.length > 0 ? partial : undefined });
    clearSelection();
  };

  // Все ещё «живые» позиции станции (для действий по всему заказу).
  const collectAllActive = () => {
    const itemIds: string[] = [];
    const setComponentIds: string[] = [];
    for (const it of order.items) {
      const setParts = it.setComponents ?? [];
      if (setParts.length > 0) {
        for (const sc of setParts) {
          if (isSelectable(sc.status, sc.id)) setComponentIds.push(sc.id);
        }
      } else if (isSelectable(it.status, it.id)) {
        itemIds.push(it.id);
      }
    }
    return { itemIds, setComponentIds };
  };

  /** Действие по всему заказу (отмена/готово целиком) — та же логика onBatch с undo. */
  const runWhole = (type: 'reject' | 'ready') => {
    const ids = collectAllActive();
    if (ids.itemIds.length === 0 && ids.setComponentIds.length === 0) return;
    onBatch(type, ids);
    clearSelection();
  };

  const selectionMode = selected.size > 0;
  // Clock ticks do not change the action; order/selection/quantity updates do.
  const handIdentity = JSON.stringify([order, tab, submitting, [...selected].sort(), actionQtys,
    [...collapsed].sort(), pendingItemIds, pendingType, pendingPartial]);

  /** Подпись блюда состава сета (замена: старое зачёркнуто → новое выделено). */
  const componentLabel = (sc: OrderSetComponent) => {
    const orig = sc.originalVariantNameSnapshot
      ? `${sc.originalNameSnapshot} ${sc.originalVariantNameSnapshot}`
      : sc.originalNameSnapshot;
    if (sc.action !== 'replaced') return <Text>{orig}</Text>;
    const final = sc.finalVariantNameSnapshot
      ? `${sc.finalNameSnapshot} ${sc.finalVariantNameSnapshot}`
      : sc.finalNameSnapshot;
    return (
      <Text>
        <Text style={styles.replacedOld}>{orig}</Text>
        <Text style={styles.replacedArrow}> {'>'} </Text>
        <Text style={styles.replacedNew}>{final}</Text>
      </Text>
    );
  };

  // Единая строка позиции — и для обычных блюд, и для блюд внутри сета.
  const renderLine = (
    id: string,
    status: OrderItemStatus,
    content: React.ReactNode,
    isComponent = false,
    trailing: React.ReactNode = null,
  ) => {
    const selectable = isSelectable(status, id);
    const pendingItem = pendingItemIds.includes(id);
    const pendingQuantity = pendingQuantityById.get(id);
    const pendingPartially = pendingItem && pendingQuantity !== undefined;
    const cancelled = status === 'cancelled';
    const rejected = status === 'rejected' || cancelled || (pendingItem && !pendingPartially && pendingType === 'reject');
    const isReady = status === 'ready' || status === 'served' || (pendingItem && !pendingPartially && pendingType === 'ready');
    // Заказ уже в работе, а позиция всё ещё «new» — добавили/заменили при редактировании.
    const isFresh = tab === 'in_work' && status === 'new' && !pendingItem;
    const checked = selected.has(id);

    return (
      <FastPressable
        key={id}
        disabled={!selectable}
        onPress={() => toggle(id)}
        style={styles.itemRow}
      >
        {selectable && selectionMode ? (
          <View style={[styles.checkbox, checked && styles.checkboxOn]}>
            {checked ? <PwaIcon name="check" size={14} color={colors.white} /> : null}
          </View>
        ) : null}
        <View style={styles.itemContent}>
          <Text
            style={[
              styles.itemText,
              isComponent && styles.itemComponent,
              rejected && styles.itemRejected,
              isReady && styles.itemDone,
              isFresh && styles.itemFresh,
            ]}
          >
            {content}
          </Text>
          {trailing}
        </View>
        {isFresh ? (
          <View style={styles.freshBadge}>
            <Text style={styles.freshBadgeText} translate>Новое</Text>
          </View>
        ) : null}
        {isReady ? <Text style={styles.itemFlagDone} translate>✓ {status === 'served' ? 'Подано гостям' : 'Готово'}</Text> : null}
        {rejected ? <Text style={styles.itemFlagRej} translate>{cancelled ? 'Отменено' : 'Отказ'}</Text> : null}
        {pendingPartially ? <Text style={pendingType === 'ready' ? styles.itemFlagDone : styles.itemFlagRej} translate>
          {pendingType === 'ready' ? 'Готово' : 'Отказать'}: {pendingQuantity} из {order.items.find((item) => item.id === id)?.quantity}
        </Text> : null}
      </FastPressable>
    );
  };

  const itemHeader = (it: Order['items'][number]) => {
    const itemComment = kitchenItemComment(it.comment, qrOrder);
    return (
      <Text>
        <Text style={styles.itemQty}>{it.quantity}× </Text>
        {orderItemDisplayName(it)}
        {itemComment ? <Text style={styles.itemCommentInline}> · {itemComment}</Text> : null}
      </Text>
    );
  };

  const historyReason = (status: OrderItemStatus, reason?: string | null) =>
    reason && (status === 'cancelled' || status === 'rejected') ? (
      <Text style={styles.itemReason}>{t('Причина')}: {reason}</Text>
    ) : null;

  // Точечная метка «с собой» — пилюля с иконкой пакета (паритет с PWA), только если
  // весь заказ не навынос. Рисуется как View рядом с текстом, а не inline в Text.
  const takeawayPill = (it: Order['items'][number]) =>
    it.takeaway && !allTakeaway ? (
      <View style={styles.takeawayPill}>
        <PwaIcon name="bag" size={11} color={colors.primary} strokeWidth={2} />
        <Text style={styles.takeawayPillText} translate>с собой</Text>
      </View>
    ) : null;

  return (
    <HandTargetIdentity value={handIdentity}>
    <Card style={{ gap: 0 }}>
      {/* Шапка карточки */}
      <View style={styles.cardHead}>
        <View style={{ minWidth: 0, flex: 1 }}>
          <Text style={styles.orderNumber}>{displayOrderNumber(order.orderNumber)}</Text>
          <Text style={styles.tableText}>
            {orderLocation(order)}
          </Text>
          {qrOrder ? (
            <View style={styles.qrBadge}>
              <Text style={styles.qrBadgeText}>{QR_ORDER_COMMENT}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.time}>
            {tab === 'new' || tab === 'in_work'
              ? timeHM(order.createdAt)
              : `${dateDM(historyAt)} ${timeHM(historyAt)}`}
          </Text>
          {tab === 'new' || tab === 'in_work' ? (
            <Text style={[styles.elapsed, slow && { color: colors.danger }]}>{elapsed(order.createdAt, now)}</Text>
          ) : (
            <View style={{ marginTop: 4 }}>
              <OrderBadge status={badgeStatus} />
            </View>
          )}
        </View>
      </View>

      {order.waiter ? <Text style={styles.waiter} translate>Официант: {order.waiter.name}</Text> : null}
      {deliveryDetails(order) ? <Text style={styles.waiter}>{deliveryDetails(order)}</Text> : null}

      {allTakeaway ? (
        <View style={styles.badgeRow}>
          <View style={styles.takeawayBadge}>
            <PwaIcon name="bag" size={12} color={colors.primary} strokeWidth={2} />
            <Text style={styles.takeawayBadgeText} translate>Весь заказ с собой</Text>
          </View>
        </View>
      ) : null}

      {stationRejected ? (
        <View style={styles.badgeRow}>
          <View style={styles.partialBadge}>
            <Text style={styles.partialBadgeText} translate>Частичный отказ</Text>
          </View>
          {waitingDecision ? (
            <View style={styles.waitBadge}>
              <Text style={styles.waitBadgeText} translate>Ожидает решения официанта</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Позиции */}
      <View style={styles.items}>
        {order.items.map((it) => {
          const setParts = it.setComponents ?? [];
          const isSet = setParts.length > 0;

          if (!isSet) {
            // Одна настройка количества для обоих пакетных действий.
            const showStepper =
              tab !== 'ready' && selected.has(it.id) && it.quantity > 1 && isSelectable(it.status, it.id);
            const actionQty = Math.min(it.quantity, actionQtys[it.id] ?? it.quantity);
            return (
              <View key={it.id}>
                {renderLine(it.id, it.status, itemHeader(it), false, <>
                  <ModifierSummary details={it} />
                  {takeawayPill(it)}
                </>)}
                {historyReason(it.status, it.rejectReason)}
                {showStepper ? (
                  <View style={styles.stepperRow}>
                    <Text style={styles.stepperLabel} translate>Количество:</Text>
                    <QtyStepper
                      value={actionQty}
                      min={1}
                      max={it.quantity}
                      onChange={(v) => setActionQtys((prev) => ({ ...prev, [it.id]: v }))}
                    />
                    <Text style={styles.stepperMuted} translate>из {it.quantity}</Text>
                  </View>
                ) : null}
              </View>
            );
          }

          // Сет: заголовок выбирается целиком (вся начинка), рядом — стрелка сворачивания.
          const setSelectableIds = setParts
            .filter((sc) => sc.action !== 'removed' && isSelectable(sc.status, sc.id))
            .map((sc) => sc.id);
          const setSelectable = canSelect && setSelectableIds.length > 0;
          const setAllSelected = setSelectableIds.length > 0 && setSelectableIds.every((id) => selected.has(id));
          const setSomeSelected = setSelectableIds.some((id) => selected.has(id));
          const isCollapsed = collapsed.has(it.id);
          return (
            <View key={it.id}>
              <View style={styles.setHeadRow}>
                <FastPressable
                  disabled={!setSelectable}
                  onPress={() => toggleSet(setSelectableIds, setAllSelected)}
                  style={styles.setHeadPress}
                >
                  {setSelectable && selectionMode ? (
                    <View
                      style={[styles.checkbox, (setAllSelected || setSomeSelected) && styles.checkboxOn]}
                    >
                      {setAllSelected ? (
                        <PwaIcon name="check" size={14} color={colors.white} />
                      ) : setSomeSelected ? (
                        <PwaIcon name="minus" size={14} color={colors.white} strokeWidth={2.5} />
                      ) : null}
                    </View>
                  ) : null}
                  <View style={styles.itemContent}>
                    <Text style={styles.itemText}>{itemHeader(it)}</Text>
                    <ModifierSummary details={it} />
                    {takeawayPill(it)}
                  </View>
                </FastPressable>
                <FastPressable onPress={() => toggleCollapsed(it.id)} hitSlop={8} style={styles.collapseBtn}>
                  <View style={isCollapsed ? undefined : styles.chevronUp}>
                    <PwaIcon name="chevronDown" size={16} color={colors.textMuted} strokeWidth={2.5} />
                  </View>
                </FastPressable>
              </View>
              {historyReason(it.status, it.rejectReason)}
              {!isCollapsed ? (
                <View style={styles.setComponents}>
                  {setParts.map((sc) =>
                    sc.action === 'removed' ? (
                      <View key={sc.id} style={styles.removedRow}>
                        <Text style={styles.removedName}>{sc.originalNameSnapshot}</Text>
                        <Text style={styles.removedNote} translate>— убрали</Text>
                      </View>
                    ) : (
                      <View key={sc.id}>
                        {renderLine(sc.id, sc.status, componentLabel(sc), true)}
                        {historyReason(sc.status, sc.rejectReason)}
                      </View>
                    ),
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      {visibleOrderComment ? <Text style={styles.comment}>{visibleOrderComment}</Text> : null}

      {waitingDecision ? (
        <View style={styles.waitBox}>
          <Text style={styles.waitBoxText} translate>Ожидаем решение официанта по частичному отказу</Text>
        </View>
      ) : null}

      {/* Действия: выбраны блюда → по выбранным, иначе — по всему заказу. */}
      {canSelect && selectionMode ? (
        <>
          <View style={styles.actionsTop}>
            <Text style={styles.selectedText} translate>Выбрано: {selected.size}</Text>
            <View style={styles.actionsBtns}>
              <FastPressable style={[styles.selectionButton, { backgroundColor: colors.danger }]} onPress={() => runBatch('reject')}><Text style={styles.selectionButtonText} translate>Отказать выбранные</Text></FastPressable>
              {tab === 'in_work' ? (
                <FastPressable style={[styles.selectionButton, { backgroundColor: colors.primary }]} onPress={() => runBatch('ready')}><Text style={styles.selectionButtonText} translate>Готово выбранные</Text></FastPressable>
              ) : null}
            </View>
          </View>
          <FastPressable onPress={clearSelection} style={styles.clearSelection} hitSlop={6}>
            <Text style={styles.clearSelectionText} translate>Снять выбор</Text>
          </FastPressable>
        </>
      ) : canSelect ? (
        <View style={styles.actions}>
          <Button
            title="Отменить заказ"
            variant="danger"
            size="md"
            style={{ flex: 1 }}
            disabled={submitting}
            onPress={() => runWhole('reject')}
          />
          {tab === 'new' ? (
            <Button
              title="Принять в работу"
              size="md"
              style={{ flex: 1 }}
              loading={submitting}
              onPress={onAccept}
            />
          ) : (
            <Button
              title="Готово"
              size="md"
              style={{ flex: 1 }}
              disabled={submitting}
              onPress={() => runWhole('ready')}
            />
          )}
        </View>
      ) : null}
    </Card>
    </HandTargetIdentity>
  );
}

/** Степпер выбора количества (например, сколько штук отказать). */
function QtyStepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return (
    <View style={styles.stepper}>
      <FastPressable
        disabled={value <= min}
        onPress={() => onChange(clamp(value - 1))}
        style={[styles.stepperBtn, value <= min && { opacity: 0.4 }]}
      >
        <PwaIcon name="minus" size={13} color={colors.textSecondary} />
      </FastPressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <FastPressable
        disabled={value >= max}
        onPress={() => onChange(clamp(value + 1))}
        style={[styles.stepperBtn, value >= max && { opacity: 0.4 }]}
      >
        <PwaIcon name="plus" size={13} color={colors.textSecondary} />
      </FastPressable>
    </View>
  );
}

function ToolbarActions({ stacked, children }: { stacked: boolean; children: React.ReactNode }) {
  return stacked
    ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.actionsFullWidth}
        contentContainerStyle={styles.toolbarActions}>{children}</ScrollView>
    : <View style={styles.toolbarActions}>{children}</View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  clock: { fontSize: fontSize.xxl, fontWeight: '500', color: colors.textPrimary, letterSpacing: -0.5 },
  logout: { fontSize: fontSize.sm, color: colors.textMuted },
  tabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  tabsBarStacked: { flexDirection: 'column', alignItems: 'stretch' },
  tabsFullWidth: { width: '100%', minWidth: 0, minHeight: 44 },
  tabsFlexible: { flex: 1, minWidth: 0, minHeight: 44 },
  actionsFullWidth: { width: '100%', flexGrow: 0, flexShrink: 0, minHeight: 40 },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
  toolbarBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
  },
  toolbarBtnSoft: { backgroundColor: colors.primaryFaint },
  toolbarBtnPrimary: { backgroundColor: colors.primary },
  toolbarBtnText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  toolbarBtnTextPrimary: { color: colors.white },
  list: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 96 },

  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  orderNumber: { fontSize: fontSize.lg, fontWeight: '700', color: colors.textPrimary },
  tableText: { fontSize: fontSize.sm, color: colors.textMuted, marginTop: 4 },
  waiter: { fontSize: fontSize.sm, color: colors.textMuted, marginTop: 2 },
  time: { fontSize: fontSize.sm, color: colors.textMuted },
  elapsed: { fontSize: fontSize.base, fontWeight: '600', color: colors.textSecondary },
  qrBadge: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  qrBadgeText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.warning },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm },
  takeawayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  takeawayBadgeText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },
  partialBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  partialBadgeText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.danger },
  waitBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  waitBadgeText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.warning },

  items: {
    gap: spacing.md,
    marginTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.lg,
  },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemContent: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  itemText: { flexShrink: 1, fontSize: fontSize.base, color: colors.textPrimary },
  itemQty: { fontWeight: '600' },
  itemCommentInline: { color: colors.warning, fontWeight: '500' },
  takeawayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  takeawayPillText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },
  itemComponent: { fontSize: 14, color: colors.textSecondary },
  itemRejected: { color: colors.danger, textDecorationLine: 'line-through' },
  itemDone: { color: colors.textMuted },
  itemFresh: { color: colors.primary, fontWeight: '600' },
  freshBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  freshBadgeText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },
  itemFlagDone: { fontSize: fontSize.sm, fontWeight: '700', color: colors.green600 },
  itemFlagRej: { fontSize: fontSize.sm, fontWeight: '700', color: colors.danger },
  itemReason: { fontSize: fontSize.sm, color: colors.textSecondary, marginBottom: spacing.xs },
  setHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  setHeadPress: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  collapseBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  chevronUp: { transform: [{ rotate: '180deg' }] },
  setComponents: { paddingLeft: spacing.md, gap: 6, marginTop: 6 },
  removedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  removedName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.danger, textDecorationLine: 'line-through' },
  removedNote: { fontSize: fontSize.xs, fontWeight: '500', color: colors.danger },
  replacedOld: { color: colors.textMuted, textDecorationLine: 'line-through' },
  replacedArrow: { fontWeight: '700', color: colors.textMuted },
  replacedNew: { fontWeight: '700', color: colors.primary },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.slate300,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 6,
    paddingLeft: 36,
  },
  stepperLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  stepperMuted: { fontSize: fontSize.sm, color: colors.textMuted },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: { minWidth: 24, textAlign: 'center', fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },

  comment: {
    marginTop: 10,
    backgroundColor: colors.warningSoft,
    color: colors.warning,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: fontSize.sm,
  },
  waitBox: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)',
    backgroundColor: colors.warningSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  waitBoxText: { fontSize: fontSize.sm, color: colors.warning },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
  },
  actionsTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  selectedText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  actionsBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: 'auto', maxWidth: '100%' },
  selectionButton: { height: 32, paddingHorizontal: 10, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  selectionButtonText: { fontSize: 13, fontWeight: '600', color: colors.white },
  clearSelection: { alignSelf: 'flex-start', marginTop: spacing.sm },
  clearSelectionText: { fontSize: fontSize.xs, fontWeight: '600', color: colors.primary },

  undoOuter: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.lg,
    alignItems: 'center',
  },
  undoCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    shadowColor: '#0f172a',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  undoIcon: {
    width: 48,
    height: 48,
  },
  undoTitle: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
  undoSub: { marginTop: 2, fontSize: fontSize.sm, color: colors.textMuted },
  undoSeconds: { fontWeight: '600', color: colors.danger },
  undoBtn: {
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  undoBtnText: { color: colors.primary, fontSize: fontSize.sm, fontWeight: '700' },
});
