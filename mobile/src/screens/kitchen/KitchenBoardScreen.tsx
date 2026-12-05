import { ActivityIndicator, RefreshControl, ScrollView, View, SafeAreaView } from '@/components/themed';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Platform, StyleSheet, useWindowDimensions, Vibration } from 'react-native';
import { Text } from '@/components/typography';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';

import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { ConnectionStatus, OfflineBanner } from '@/components/ConnectionStatus';
import { Select } from '@/components/Select';
import { SlidingTabs } from '@/components/SlidingTabs';
import { SwipeSwitch } from '@/components/SwipeSwitch';
import { swipeTarget } from '@/lib/swipe';
import { colors, fontSize, spacing } from '@/theme';

/** Кастомная PNG-иконка отмены действия (красный круг) — как на PWA. */
const UNDO_ACTION_ICON = require('../../../assets/undo-action-icon.png');
import {
  useKitchenOrders,
  useAccept,
  useReadyItems,
  useRejectItems,
  type KitchenTab,
} from '@/services/api/kitchen';
import { usePrepStations } from '@/services/api/prepStations';
import { useSocketEvent } from '@/services/socket';
import { SERVER_EVENTS } from '@/services/socket/events';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { disconnectSocket } from '@/services/socket';
import { notificationDeduper, unregisterPushDevice, usePushNotifications } from '@/services/push';
import { kitchenVoice } from '@/services/kitchenVoice';
import { getKitchenVoiceSettings } from '@/services/kitchenVoiceSettings';
import { stationVoice, type StationVoicedOrder } from '@/services/realtimeVoice';
import { isPttBackgroundRuntimeActive } from '@/features/ptt/backgroundFlag';
import { beep } from '@/lib/sound';
import { displayOrderNumber } from '@/utils/format';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import { accessForUser } from '@/lib/workspaces';
import { StopListSheet } from './StopListSheet';
import { KitchenSettingsPanel } from './KitchenVoiceSettingsSheet';
import { KitchenStatsSheet } from './KitchenStatsSheet';
import { KitchenOrderCard, type KitchenBatchIds } from './KitchenOrderCard';
import { KitchenTapFeedbackScope } from './KitchenTapFeedback';
import { useKitchenHistoryPeriod } from './KitchenHistoryPeriod';
import type { PrepStation } from '@/types';
import { KitchenHandControlProvider } from '@/features/hand-control/KitchenHandControl';
import { HandTargetClip, HandTargetEnabled, HandTargetLayer } from '@/features/hand-control/targets';

const TABS: { key: KitchenTab; label: string }[] = [
  { key: 'new', label: 'Новые' },
  { key: 'in_work', label: 'В работе' },
  { key: 'ready', label: 'Завершенные' },
  { key: 'rejected', label: 'Отказанные' },
];

/** Сколько секунд показывается блок отмены, прежде чем действие уйдёт официанту. */
const UNDO_SECONDS = 10;

/** Каждое действие держит свой таймер отмены (PWA bf102fd). */
type PendingAction = KitchenBatchIds & {
  id: number;
  orderId: string;
  orderNumber: string;
  station: PrepStation;
  type: 'reject' | 'ready';
  deadline: number;
};

type SideTab = 'stats' | 'settings' | 'stopList';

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

/** Экран кухни/бара — порт PWA features/kitchen/KitchenApp (бар — та же логика со station='bar'). */
export function KitchenBoardScreen({ defaultStation, onOpenWarehouse }: {
  defaultStation: 'kitchen' | 'bar';
  /** PWA «Склад и техкарты»: opens the stock-keeper workplace. */
  onOpenWarehouse?: () => void;
}) {
  const t = useT();
  const user = useAuth((state) => state.user);
  const logout = useAuth((s) => s.logout);
  const setWorkspace = useAuth((s) => s.setWorkspace);
  const workspace = useAuth((s) => s.workspace);
  const navigation = useNavigation();
  const { canEditSection, canAction, canSection, effectiveRole } = usePermissions();
  const canChangeOrders = canEditSection('orders');
  const canChangeStopList = !!user && (effectiveRole !== 'ADMIN' || (canEditSection('menu') && canAction('editMenu')));
  const [selectedStation, setSelectedStation] = useState<string>(defaultStation);
  const { stations } = usePrepStations(!!user);
  const canAccessBoth = effectiveRole === 'OWNER' || effectiveRole === 'ADMIN';
  const assignedStation = user?.prepStation ?? defaultStation;
  const availableStations = stations.filter((item) => canAccessBoth || item.id === assignedStation);
  const fallbackStation = canAccessBoth && !availableStations.some((item) => item.id === assignedStation && item.isActive)
    ? availableStations.find((item) => item.isActive)?.id ?? assignedStation
    : assignedStation;
  const station = (availableStations.some((item) => item.id === selectedStation) ? selectedStation : fallbackStation) as PrepStation;
  const push = useNotifications((s) => s.push);
  const pushNotifications = usePushNotifications(user?.role === 'KITCHEN' || user?.role === 'BAR');

  const [tab, setTab] = useState<KitchenTab>('new');
  const swipeTab = (direction: 1 | -1) => {
    const next = swipeTarget(TABS.map((item) => item.key), tab, direction);
    if (next) setTab(next);
  };
  const [showStats, setShowStats] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const tracksShift = !!user && user.role !== 'OWNER' && user.permissions?.workShiftRequired !== false;
  const canOpenSettings = canChangeOrders || user?.role === 'BAR' || tracksShift;
  const showSettings = settingsOpen && canOpenSettings;
  const [now, setNow] = useState(() => Date.now());
  const [actingId, setActingId] = useState<string | null>(null);
  const [stopListOpen, setStopListOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction[]>([]);
  const nextPendingId = useRef(0);
  const historyPeriod = useKitchenHistoryPeriod();
  const historyTab = tab === 'ready' || tab === 'rejected';

  // Станция владельца/админа переживает перезапуск, как PWA localStorage.
  const stationKey = `edu-pos-prep-station:${user?.id ?? ''}:${defaultStation}`;
  useEffect(() => {
    let cancelled = false;
    setSelectedStation(defaultStation);
    void AsyncStorage.getItem(stationKey)
      .then((stored) => { if (!cancelled && stored) setSelectedStation(stored); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [defaultStation, stationKey]);

  const newOrdersQ = useKitchenOrders('new', station);
  const inWorkOrdersQ = useKitchenOrders('in_work', station);
  const historyOrdersQ = useKitchenOrders(historyTab ? tab : 'ready', station, historyTab ? historyPeriod.range : undefined, historyTab);
  const ordersQ = tab === 'new' ? newOrdersQ : tab === 'in_work' ? inWorkOrdersQ : historyOrdersQ;
  const accept = useAccept(station);
  const readyItems = useReadyItems(station);
  const rejectItems = useRejectItems(station);
  const scrollRef = useRef<ScrollView>(null);

  // PWA закрывает настройки по Escape; на Android то же делает системная «Назад».
  useEffect(() => {
    if (!showSettings && !showStats) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSettingsOpen(false);
      setShowStats(false);
      return true;
    });
    return () => subscription.remove();
  }, [showSettings, showStats]);

  // Тикающий таймер (ожидание заказов + обратный отсчёт блока отмены).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const orders = ordersQ.data ?? [];
  const activeOrderCounts = { new: newOrdersQ.data?.length ?? 0, in_work: inWorkOrdersQ.data?.length ?? 0 };

  useEffect(() => {
    if (orders.length > 0) setNow(Date.now());
  }, [orders]);

  // Новый заказ: звук + вибрация + тост (по настройкам) + озвучка станции.
  useSocketEvent<StationVoicedOrder>(
    SERVER_EVENTS.KITCHEN_NEW_ORDER,
    (order) => {
      const text = stationVoice(order, station, useAuth.getState().user?.cafeId);
      if (!text) return;
      if (backgroundRuntimeHandlesAudio()) return;
      const settings = getKitchenVoiceSettings();
      const orderNumber = displayOrderNumber(order.orderNumber);
      const message = order.source === 'pickup' ? 'Новый заказ на самовывоз' : order.source === 'delivery'
        ? `Новый заказ доставки ${orderNumber}`
        : `Новый заказ ${orderNumber} · Стол ${order.table?.number}`;
      const notification = {
        notificationId: order.updatedAt ? `kitchen:${order.id}:${order.updatedAt}` : undefined,
        type: 'info',
        orderId: order.id,
      };
      if (settings.notificationsEnabled && notificationDeduper.claim(notification, message)) {
        void beep('newOrder');
        Vibration.vibrate(400);
        push({ message, orderId: order.id, orderNumber, at: new Date().toISOString() });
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

  // Отправляет отложенное действие на сервер (= «уходит официанту»).
  const commit = useCallback((p: PendingAction) => {
    if (!canChangeOrders) return;
    const body = { orderId: p.orderId, station: p.station, itemIds: p.itemIds, setComponentIds: p.setComponentIds, partial: p.partial };
    const run = p.type === 'reject' ? rejectItems.mutateAsync(body) : readyItems.mutateAsync(body);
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
  }, [canChangeOrders, push, readyItems, rejectItems]);

  const commitRef = useRef(commit);
  commitRef.current = commit;

  const removePending = useCallback((id: number) => {
    setPending((current) => current.filter((action) => action.id !== id));
  }, []);

  // Независимые таймеры: каждое действие уходит официанту по своему дедлайну.
  useEffect(() => {
    if (!pending.length) return undefined;
    if (!canChangeOrders) { setPending([]); return undefined; }
    const timers = pending.map((action) => setTimeout(() => {
      commitRef.current(action);
      removePending(action.id);
    }, Math.max(0, action.deadline - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [pending, canChangeOrders, removePending]);

  const onBatch = (order: { id: string; orderNumber: string }, type: 'reject' | 'ready', ids: KitchenBatchIds) => {
    if (!canChangeOrders) return;
    const startedAt = Date.now();
    setNow(startedAt);
    const action: PendingAction = {
      id: ++nextPendingId.current, orderId: order.id, orderNumber: order.orderNumber, station,
      type, ...ids, deadline: startedAt + UNDO_SECONDS * 1000,
    };
    setPending((current) => [...current, action]);
  };

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setActingId(id);
    try {
      await fn();
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    } finally {
      setActingId(null);
    }
  };

  const acceptOrder = (id: string) => {
    if (!canChangeOrders) return;
    const isOnlyNewOrder = tab === 'new' && orders.length === 1;
    void act(id, async () => {
      await accept.mutateAsync(id);
      if (isOnlyNewOrder) setTab('in_work');
    });
  };

  const onLogout = () => {
    void unregisterPushDevice();
    disconnectSocket();
    logout();
  };

  const changeStation = (value: string) => {
    setSelectedStation(value);
    void AsyncStorage.setItem(stationKey, value).catch(() => undefined);
  };

  // PWA column-fill: balance keeps consecutive orders together in each column.
  const { width: winWidth } = useWindowDimensions();
  const sm = winWidth >= 640;
  const colGap = spacing.lg;
  // PWA KitchenApp: main p-4 sm:p-5, columns-1 sm:columns-2 lg:columns-3 xl:columns-4.
  const contentPadding = sm ? 20 : 16;
  const columns = winWidth >= 1280 ? 4 : winWidth >= 1024 ? 3 : sm ? 2 : 1;
  const access = user ? accessForUser(user) : null;
  // PWA WorkspaceLinks current=production: «Админ-панель ↗». Opened from the admin workspace it leads back there.
  const showAdminLink = workspace === 'admin' || (workspace === 'production' && !!access?.admin);
  const stationLabel = availableStations[0]?.name ?? (assignedStation === 'bar' ? 'Бар' : assignedStation === 'kitchen' ? 'Кухня' : 'Станция приготовления');
  const sideItems: { key: SideTab; label: string }[] = [
    { key: 'stats', label: 'Статистика' },
    ...(canOpenSettings ? [{ key: 'settings' as const, label: 'Настройки' }] : []),
    ...(canChangeStopList ? [{ key: 'stopList' as const, label: 'Стоп-лист' }] : []),
  ];

  const orderTabs = (
    <SlidingTabs
      label="Статусы заказов"
      scroll={{ style: sm ? styles.tabsScroll : styles.tabsScrollFull, contentContainerStyle: styles.tabsContent, keyboardShouldPersistTaps: 'handled' }}
      items={TABS.map((item) => {
        const selected = !showSettings && !showStats && tab === item.key;
        const count = item.key === 'new' || item.key === 'in_work' ? activeOrderCounts[item.key] : selected ? orders.length : 0;
        return {
          ...item,
          accessory: count > 0 ? (
            <View style={[styles.count, selected ? styles.countActive : styles.countIdle]}>
              <Text style={[styles.countText, { color: selected ? colors.white : colors.primary }]}>{count}</Text>
            </View>
          ) : null,
        };
      })}
      value={showSettings || showStats ? null : tab}
      onChange={(key) => {
        setTab(key);
        setShowStats(false);
        setSettingsOpen(false);
      }}
      pressed
      draggable
      pillStyle={styles.tabPill}
      itemStyle={() => styles.orderTab}
      textStyle={(active) => [styles.orderTabText, { color: active ? colors.white : colors.textSecondary }]}
    />
  );

  const sideTabs = (
    <SlidingTabs
      label="Разделы кухни"
      scroll={{ style: styles.sideScroll, contentContainerStyle: styles.tabsContent }}
      items={sideItems}
      value={showStats ? 'stats' : showSettings ? 'settings' : stopListOpen ? 'stopList' : null}
      onChange={(key) => {
        if (key === 'stopList') {
          setStopListOpen(true);
          return;
        }
        const opening = key === 'stats' ? !showStats : !showSettings;
        setShowStats(key === 'stats' && opening);
        setSettingsOpen(key === 'settings' && opening);
      }}
      pressed
      draggable
      pillStyle={styles.tabPill}
      itemStyle={() => styles.sideTab}
      textStyle={(active) => [styles.sideTabText, { color: active ? colors.white : colors.primary }]}
    />
  );

  return (
    <KitchenHandControlProvider activeLayer={stopListOpen ? 'stop-list' : 'board'}>
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
    <KitchenTapFeedbackScope>
      <OfflineBanner />

      {/* Шапка */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.clock}>
            {new Date(now).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
          </Text>
          <Text style={styles.separator}>|</Text>
          {canAccessBoth ? (
            <Select
              title="Станция приготовления"
              value={station}
              options={availableStations.map((item) => ({
                value: item.id,
                label: item.isActive ? item.name : `${item.name} (архив)`,
                translate: item.isBuiltIn,
              }))}
              onChange={changeStation}
              disabled={pending.length > 0 || actingId !== null || stopListOpen}
              style={{ height: 40, maxWidth: winWidth * 0.45, minWidth: 120 }}
            />
          ) : (
            <Text style={styles.stationName} translate>{stationLabel}</Text>
          )}
        </View>
        <View style={styles.headerRight}>
          {onOpenWarehouse && canSection('warehouse') ? <FastPressable onPress={onOpenWarehouse} hitSlop={8} accessibilityRole="link">
            <Text style={[styles.headerLink, { color: colors.primary }]} translate>Склад и техкарты</Text>
          </FastPressable> : null}
          <ConnectionStatus />
          {pushNotifications.status !== 'subscribed' && pushNotifications.status !== 'unsupported' && pushNotifications.status !== 'checking' ? (
            <FastPressable onPress={() => void pushNotifications.enable()} hitSlop={8}>
              <Text style={styles.headerLink} translate>Уведомления</Text>
            </FastPressable>
          ) : null}
          <FastPressable onPress={onLogout} hitSlop={8}>
            <Text style={styles.headerLink} translate>Выйти</Text>
          </FastPressable>
        </View>
      </View>
      {showAdminLink ? (
        <View style={styles.workspaceLinks}>
          <Button title="Админ-панель ↗" variant="secondary" size="md" onPress={() => {
            if (workspace === 'admin') navigation.navigate('Admin' as never);
            else setWorkspace('admin');
          }} />
        </View>
      ) : null}

      {/* Вкладки + разделы кухни */}
      <View style={[styles.tabsBar, !sm && styles.tabsBarStacked, { paddingHorizontal: sm ? 20 : 12 }]}>
        {orderTabs}
        <View style={styles.sideGroup}>
          {!showSettings && !showStats && historyTab ? historyPeriod.filter : null}
          {sideTabs}
        </View>
      </View>

      {!canChangeOrders ? <Text style={styles.readOnly} translate>Заказы доступны только для просмотра.</Text> : null}

      {showSettings ? (
        <KitchenSettingsPanel voice={canChangeOrders} />
      ) : showStats ? (
        <KitchenStatsSheet inline visible station={station} onClose={() => setShowStats(false)} />
      ) : (
        // A long swipe across the board: left to right is the next section, right to left the previous one.
        <SwipeSwitch onSwipe={swipeTab}>
        {ordersQ.isLoading ? (
        <View style={styles.boardLoading}><ActivityIndicator color={colors.primary} style={styles.boardSpinner} /></View>
      ) : ordersQ.isError && !ordersQ.data ? (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>{apiError(ordersQ.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void ordersQ.refetch()} />
        </View>
      ) : orders.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText} translate>
            {tab === 'new'
              ? 'Новых заказов нет'
              : tab === 'in_work'
                ? 'Нет заказов в работе'
                : tab === 'ready'
                  ? 'Завершённых заказов нет'
                  : 'Отказанных заказов нет'}
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={{ padding: contentPadding }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={ordersQ.isRefetching} onRefresh={() => void ordersQ.refetch()} />}
        >
          <HandTargetClip viewRef={scrollRef}><BalancedKitchenOrders columns={columns} gap={colGap} initialWidth={winWidth - contentPadding * 2}>
            {orders.map((o) => {
              const actions = pending.filter((action) => action.orderId === o.id && action.station === station);
              const pendingTypes = new Map<string, PendingAction['type']>();
              for (const action of actions) {
                for (const id of [...action.itemIds, ...action.setComponentIds]) pendingTypes.set(id, action.type);
              }
              return (
                <KitchenOrderCard
                  key={`${station}:${tab}:${o.id}`}
                  order={o}
                  tab={tab}
                  now={now}
                  submitting={actingId === o.id}
                  readOnly={!canChangeOrders}
                  pendingTypes={pendingTypes}
                  pendingPartial={actions.flatMap((action) => action.partial ?? [])}
                  onAccept={() => acceptOrder(o.id)}
                  onBatch={(type, ids) => onBatch(o, type, ids)}
                />
              );
            })}
          </BalancedKitchenOrders></HandTargetClip>
        </ScrollView>
      )}
        </SwipeSwitch>
      )}

      {/* Действия с возможностью отмены — у каждого свой обратный отсчёт. */}
      {pending.length > 0 ? (
        <ScrollView accessibilityLabel={t('Действия с возможностью отмены')} style={styles.undoList}
          contentContainerStyle={[styles.undoContent, { paddingHorizontal: sm ? 20 : 16, paddingBottom: sm ? 20 : 16 }]}>
          {pending.map((action) => {
            const count = action.itemIds.length + action.setComponentIds.length;
            const secondsLeft = Math.max(0, Math.ceil((action.deadline - now) / 1000));
            const orderNumber = displayOrderNumber(action.orderNumber);
            return (
              <View key={action.id} style={[styles.undoCard, { paddingHorizontal: sm ? 20 : 12 }]}>
                <Image source={UNDO_ACTION_ICON} style={styles.undoIcon} resizeMode="contain" />
                <View style={styles.undoBody}>
                  <Text style={styles.undoTitle}>
                    {orderNumber} · {count} {t(pluralPositions(count))}{' '}
                    {t(action.type === 'reject' ? 'помечены как отказ' : 'помечены как готовые')}
                  </Text>
                  <Text style={styles.undoSub}>
                    {t('Отправка официанту через')}{' '}
                    <Text style={styles.undoSeconds}>{String(secondsLeft).padStart(2, '0')} {t('сек')}</Text>
                  </Text>
                </View>
                <FastPressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t('Отменить действие по заказу')} ${orderNumber}`}
                  onPress={() => removePending(action.id)}
                  style={({ pressed }) => [styles.undoBtn, pressed && { backgroundColor: colors.primaryFaint }]}
                  handTargetKey={`undo:${action.id}`}
                >
                  <Text style={styles.undoBtnText} translate>Отменить</Text>
                </FastPressable>
              </View>
            );
          })}
        </ScrollView>
      ) : null}

      {canChangeStopList ? (
        <HandTargetLayer name="stop-list"><StopListSheet visible={stopListOpen} station={station} onClose={() => setStopListOpen(false)} /></HandTargetLayer>
      ) : null}
    </KitchenTapFeedbackScope>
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0, flexShrink: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  clock: { fontSize: 26, fontWeight: '500', letterSpacing: -0.65, color: colors.textPrimary },
  boardLoading: { alignItems: 'center', paddingVertical: 64 },
  boardSpinner: { transform: [{ scale: 1.4 }] },
  separator: { color: colors.textMuted },
  stationName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  headerLink: { fontSize: fontSize.sm, color: colors.textMuted },
  workspaceLinks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  tabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 10,
  },
  tabsBarStacked: { flexDirection: 'column', alignItems: 'stretch' },
  tabsScroll: { flex: 1, minWidth: 0, flexGrow: 1 },
  tabsScrollFull: { width: '100%', flexGrow: 0 },
  tabsContent: { flexGrow: 0 },
  sideGroup: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, flexShrink: 0, maxWidth: '100%' },
  sideScroll: { flexGrow: 0, maxWidth: '100%' },
  tabPill: { borderRadius: 8, backgroundColor: colors.primary },
  orderTab: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 8, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  orderTabText: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  sideTab: { borderRadius: 8, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: 14, paddingVertical: spacing.sm },
  sideTabText: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500' },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  countActive: { backgroundColor: 'rgba(255,255,255,0.25)' },
  countIdle: { backgroundColor: colors.primarySoft },
  countText: { fontSize: fontSize.xs, fontWeight: '600', fontVariant: ['tabular-nums'] },
  readOnly: { borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 20, paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.textMuted },
  errorBox: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: spacing.lg, gap: spacing.md },
  errorText: { color: colors.danger, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', paddingVertical: 64 },
  emptyText: { color: colors.textMuted, textAlign: 'center' },
  undoList: { flexGrow: 0, flexShrink: 0, maxHeight: '38%' },
  undoContent: { paddingTop: 4, gap: spacing.sm },
  undoCard: {
    width: '100%',
    maxWidth: 1024,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingVertical: spacing.sm,
    shadowColor: '#0f172a',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  undoIcon: { width: 48, height: 48 },
  undoBody: { flex: 1, minWidth: 0 },
  undoTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  undoSub: { fontSize: 13, color: colors.textMuted },
  undoSeconds: { fontWeight: '600', color: colors.danger },
  undoBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  undoBtnText: { color: colors.primary, fontSize: fontSize.sm, fontWeight: '600' },
});
