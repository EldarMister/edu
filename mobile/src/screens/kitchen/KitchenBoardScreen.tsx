import { ActivityIndicator, RefreshControl, ScrollView, View, SafeAreaView } from '@/components/themed';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform, StyleSheet, useWindowDimensions, Vibration } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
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
import { colors, fontSize, spacing, useThemeColor } from '@/theme';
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
import { displayOrderNumber, orderItemDisplayName } from '@/utils/format';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { accessForUser } from '@/lib/workspaces';
import { StopListSheet } from './StopListSheet';
import { KitchenSettingsPanel } from './KitchenVoiceSettingsSheet';
import { KitchenStatsSheet } from './KitchenStatsSheet';
import { KitchenOrderCard, type KitchenBatchIds } from './KitchenOrderCard';
import { KitchenTapFeedbackScope } from './KitchenTapFeedback';
import { useKitchenHistoryPeriod } from './KitchenHistoryPeriod';
import type { Order, PrepStation } from '@/types';
import { KitchenHandControlProvider } from '@/features/hand-control/KitchenHandControl';
import { HandTargetClip, HandTargetLayer } from '@/features/hand-control/targets';

const TABS: { key: KitchenTab; label: string }[] = [
  { key: 'new', label: 'Новые' },
  { key: 'in_work', label: 'В работе' },
  { key: 'ready', label: 'Завершенные' },
  { key: 'rejected', label: 'Отказанные' },
];

/** Сколько секунд показывается блок отмены, прежде чем действие уйдёт официанту. */
// The time to take an action back before the waiter hears of it: a refusal is costlier to send by mistake.
const UNDO_SECONDS = { ready: 5, reject: 8 };

/** A tablet or wider: the orders stand side by side and the feed scrolls sideways. A phone keeps the vertical feed. */
const BOARD_WIDTH = 640;
const BOARD_GAP = 12;

/** Каждое действие держит свой таймер отмены (PWA bf102fd). */
type PendingAction = KitchenBatchIds & {
  id: number;
  orderId: string;
  orderNumber: string;
  station: PrepStation;
  type: 'reject' | 'ready';
  deadline: number;
};

function backgroundRuntimeHandlesAudio() {
  return Platform.OS === 'android' && AppState.currentState !== 'active' && isPttBackgroundRuntimeActive();
}

/** What the cook has just marked ready, for the confirmation: «Плов ×2, Лагман». */
export function readyDishNames(order: Pick<Order, 'items'>, action: KitchenBatchIds) {
  const partial = new Map((action.partial ?? []).map((entry) => [entry.itemId, entry.quantity]));
  const names: string[] = [];
  const add = (name: string, quantity: number) => names.push(quantity > 1 ? `${name} ×${quantity}` : name);
  for (const item of order.items) {
    if (action.itemIds.includes(item.id)) add(orderItemDisplayName(item), partial.get(item.id) ?? item.quantity);
    for (const part of item.setComponents ?? []) {
      if (action.setComponentIds.includes(part.id)) add(part.finalNameSnapshot || part.originalNameSnapshot, part.quantity);
    }
  }
  // The names of a long list would not fit the notification: the first three, then the count of the rest.
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} и ещё ${names.length - 3}` : names.join(', ');
}

/**
 * Width of a board column — PWA `w-[clamp(17rem,31vw,21.5rem)]`. Three columns fit a small tablet; a wider
 * screen shows the edge of the next one, so the row reads as scrollable.
 */
export function kitchenColumnWidth(screenWidth: number) {
  return Math.min(344, Math.max(272, screenWidth * 0.31));
}

/** Экран кухни/бара — порт PWA features/kitchen/KitchenApp (бар — та же логика со station='bar'). */
export function KitchenBoardScreen({ defaultStation, onOpenWarehouse }: {
  defaultStation: 'kitchen' | 'bar';
  /** PWA «Склад и техкарты»: opens the stock-keeper workplace. */
  onOpenWarehouse?: () => void;
}) {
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

  // Тикающий таймер (ожидание заказов, таймеры блюд и обратный отсчёт отмены).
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
        : `${readyDishNames(order, p) || 'Блюдо'} — готово`;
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
      type, ...ids, deadline: startedAt + UNDO_SECONDS[type] * 1000,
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

  /** Without dishes: accepts the whole order. With dishes: starts cooking them, the rest keep waiting. */
  const acceptOrder = (id: string, itemIds?: string[]) => {
    if (!canChangeOrders) return;
    const isOnlyNewOrder = tab === 'new' && orders.length === 1;
    void act(id, async () => {
      await accept.mutateAsync({ orderId: id, itemIds });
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

  const { width: winWidth } = useWindowDimensions();
  const wide = winWidth >= BOARD_WIDTH;
  // Колонками стоят только текущие заказы; завершённые и отказанные — списком сверху вниз, как раньше.
  const board = wide && !historyTab;
  const columnWidth = kitchenColumnWidth(winWidth);
  const [boardHeight, setBoardHeight] = useState(0);
  const columnHeight = boardHeight > BOARD_GAP * 2 ? boardHeight - BOARD_GAP * 2 : undefined;
  const access = user ? accessForUser(user) : null;
  // PWA WorkspaceLinks current=production: «Админ-панель ↗». Opened from the admin workspace it leads back there.
  const showAdminLink = workspace === 'admin' || (workspace === 'production' && !!access?.admin);
  const stationLabel = availableStations[0]?.name ?? (assignedStation === 'bar' ? 'Бар' : assignedStation === 'kitchen' ? 'Кухня' : 'Станция приготовления');
  // Below 1100 px only the icons of the section buttons are left.
  const sideLabels = winWidth >= 1100;

  const orderTabs = (
    <SlidingTabs
      label="Статусы заказов"
      gap={6}
      scroll={{ style: wide ? styles.tabsScroll : styles.tabsScrollFull, contentContainerStyle: styles.tabsContent, keyboardShouldPersistTaps: 'handled' }}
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

  const cards = orders.map((o) => {
    const actions = pending.filter((action) => action.orderId === o.id && action.station === station);
    const pendingTypes = new Map<string, PendingAction['type']>();
    for (const action of actions) {
      for (const id of [...action.itemIds, ...action.setComponentIds]) pendingTypes.set(id, action.type);
    }
    const card = (
      <KitchenOrderCard
        key={`${station}:${tab}:${o.id}`}
        order={o}
        tab={tab}
        now={now}
        board={board}
        maxHeight={columnHeight}
        submitting={actingId === o.id}
        readOnly={!canChangeOrders}
        pendingTypes={pendingTypes}
        pendingPartial={actions.flatMap((action) => action.partial ?? [])}
        pendingActions={actions.map((action) => ({
          id: action.id,
          type: action.type,
          count: action.itemIds.length + action.setComponentIds.length,
          secondsLeft: Math.max(0, Math.ceil((action.deadline - now) / 1000)),
        }))}
        onUndo={removePending}
        onAccept={(itemIds) => acceptOrder(o.id, itemIds)}
        onBatch={(type, ids) => onBatch(o, type, ids)}
      />
    );
    return board
      ? <View key={`${station}:${tab}:${o.id}`} style={{ width: columnWidth, height: columnHeight }}>{card}</View>
      : card;
  });

  return (
    <KitchenHandControlProvider activeLayer={stopListOpen ? 'stop-list' : 'board'}>
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
    <KitchenTapFeedbackScope>
      <OfflineBanner />

      {/* One compact bar: on a small tablet every row above the orders costs a dish on the screen. */}
      <View style={styles.header}>
        <Text style={styles.clock}>
          {new Date(now).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
        </Text>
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
            style={styles.stationSelect}
          />
        ) : (
          <Text style={styles.stationName} translate>{stationLabel}</Text>
        )}

        {/* On a phone the statuses take their own row under the bar; wider screens keep them apart from the clock and station. */}
        {wide ? <View style={styles.tabsInline}>{orderTabs}</View> : null}

        <View style={styles.side}>
          {/* Statistics and settings toggle; the stop list opens its sheet. */}
          <SideButton label="Статистика" active={showStats} showLabel={sideLabels}
            onPress={() => { setShowStats(!showStats); setSettingsOpen(false); }}>
            {(stroke) => <Path d="M5 20V10M12 20V4M19 20v-7" {...stroke} />}
          </SideButton>
          {canOpenSettings ? (
            <SideButton label="Настройки" active={showSettings} showLabel={sideLabels}
              onPress={() => { setSettingsOpen(!showSettings); setShowStats(false); }}>
              {(stroke) => <><Path d="M4 7h10M18 7h2M4 17h2M10 17h10" {...stroke} /><Circle cx={16} cy={7} r={2} {...stroke} /><Circle cx={8} cy={17} r={2} {...stroke} /></>}
            </SideButton>
          ) : null}
          {canChangeStopList ? (
            <SideButton label="Стоп-лист" active={stopListOpen} showLabel={sideLabels} onPress={() => setStopListOpen(true)}>
              {(stroke) => <><Circle cx={12} cy={12} r={8.5} {...stroke} /><Path d="m6 6 12 12" {...stroke} /></>}
            </SideButton>
          ) : null}
          {onOpenWarehouse && canSection('warehouse') ? <FastPressable onPress={onOpenWarehouse} hitSlop={8} accessibilityRole="link">
            <Text style={[styles.headerLink, { color: colors.primary }]} translate>Склад и техкарты</Text>
          </FastPressable> : null}
          {showAdminLink ? (
            <Button title="Админ-панель ↗" variant="secondary" size="md" onPress={() => {
              if (workspace === 'admin') navigation.navigate('Admin' as never);
              else setWorkspace('admin');
            }} />
          ) : null}
          <ConnectionStatus />
          {pushNotifications.status !== 'subscribed' && pushNotifications.status !== 'unsupported' && pushNotifications.status !== 'checking' ? (
            <FastPressable onPress={() => void pushNotifications.enable()} hitSlop={8}>
              <Text style={styles.headerLink} translate>Уведомления</Text>
            </FastPressable>
          ) : null}
          {/* Without access to the settings there is nowhere else to leave from. */}
          {!canOpenSettings ? (
            <FastPressable onPress={onLogout} hitSlop={8}>
              <Text style={styles.headerLink} translate>Выйти</Text>
            </FastPressable>
          ) : null}
        </View>

        {wide ? null : <View style={styles.tabsRow}>{orderTabs}</View>}
      </View>

      {!showSettings && !showStats && historyTab ? <View style={styles.historyBar}>{historyPeriod.filter}</View> : null}

      {!canChangeOrders ? <Text style={styles.readOnly} translate>Заказы доступны только для просмотра.</Text> : null}

      {showSettings ? (
        <KitchenSettingsPanel voice={canChangeOrders} onLogout={onLogout} />
      ) : showStats ? (
        <KitchenStatsSheet inline visible station={station} onClose={() => setShowStats(false)} />
      ) : (
        /* Лента заказов. On a tablet the orders stand side by side, the oldest on the left, and the feed scrolls
           sideways; a long order scrolls inside its own column. On a phone the feed stays vertical, and a long swipe
           across it switches the tab: left to right goes to the next one. */
        <SwipeSwitch enabled={!wide} onSwipe={swipeTab}>
        {ordersQ.isLoading ? (
        <View style={[styles.boardLoading, board && styles.boardCentre]}><ActivityIndicator color={colors.primary} style={styles.boardSpinner} /></View>
      ) : ordersQ.isError && !ordersQ.data ? (
        <View style={[styles.errorBox, board && styles.boardCentre]}>
          <Text accessibilityRole="alert" style={styles.errorText}>{apiError(ordersQ.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void ordersQ.refetch()} />
        </View>
      ) : orders.length === 0 ? (
        <View style={[styles.empty, board && styles.boardCentre]}>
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
      ) : board ? (
        <ScrollView
          key="board"
          ref={scrollRef}
          horizontal
          style={styles.flex}
          contentContainerStyle={styles.feedContent}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onLayout={(event) => setBoardHeight(event.nativeEvent.layout.height)}
        >
          <HandTargetClip viewRef={scrollRef}>{cards}</HandTargetClip>
        </ScrollView>
      ) : (
        <ScrollView
          key="feed"
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.feedContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={ordersQ.isRefetching} onRefresh={() => void ordersQ.refetch()} />}
        >
          <HandTargetClip viewRef={scrollRef}>{cards}</HandTargetClip>
        </ScrollView>
      )}
        </SwipeSwitch>
      )}

      {canChangeStopList ? (
        <HandTargetLayer name="stop-list"><StopListSheet visible={stopListOpen} station={station} onClose={() => setStopListOpen(false)} /></HandTargetLayer>
      ) : null}
    </KitchenTapFeedbackScope>
    </SafeAreaView>
    </KitchenHandControlProvider>
  );
}

type IconStroke = { stroke: string; strokeWidth: number; strokeLinecap: 'round'; strokeLinejoin: 'round' };

/** A section button of the bar: an icon, with its name beside it once the screen is wide enough. */
function SideButton({ label, active, showLabel, onPress, children }: {
  label: string;
  active: boolean;
  showLabel: boolean;
  onPress: () => void;
  children: (stroke: IconStroke) => React.ReactNode;
}) {
  const tone = useThemeColor();
  const color = active ? colors.white : tone(colors.primary);
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={onPress}
      style={({ pressed }) => [styles.sideButton, active ? styles.sideButtonActive : pressed && styles.sideButtonPressed]}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        {children({ stroke: color, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' })}
      </Svg>
      {showLabel ? <Text style={[styles.sideButtonText, { color: active ? colors.white : colors.primary }]} translate>{label}</Text> : null}
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  // PWA header: flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-white px-3 py-2.
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.md,
    rowGap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  clock: { flexShrink: 0, fontSize: fontSize.xl, lineHeight: 28, fontWeight: '600', letterSpacing: -0.5, fontVariant: ['tabular-nums'], color: colors.textPrimary },
  stationSelect: { height: 40, maxWidth: 176, minWidth: 120 },
  stationName: { flexShrink: 0, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  tabsInline: { marginLeft: 32, minWidth: 0, flexShrink: 1, maxWidth: '100%' },
  tabsRow: { width: '100%', minWidth: 0 },
  tabsScroll: { flexGrow: 0, flexShrink: 1 },
  tabsScrollFull: { width: '100%', flexGrow: 0 },
  tabsContent: { flexGrow: 0 },
  side: { marginLeft: 'auto', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm, flexShrink: 0, maxWidth: '100%' },
  sideButton: {
    height: 40, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 8,
    borderWidth: 1, borderColor: colors.primary, paddingHorizontal: 10,
  },
  sideButtonActive: { backgroundColor: colors.primary },
  sideButtonPressed: { backgroundColor: colors.primaryFaint },
  sideButtonText: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500' },
  headerLink: { fontSize: fontSize.sm, color: colors.textMuted },
  tabPill: { borderRadius: 8, backgroundColor: colors.primary },
  orderTab: { height: 40, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 8, paddingHorizontal: spacing.md },
  orderTabText: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  countActive: { backgroundColor: 'rgba(255,255,255,0.25)' },
  countIdle: { backgroundColor: colors.primarySoft },
  countText: { fontSize: fontSize.xs, fontWeight: '600', fontVariant: ['tabular-nums'] },
  historyBar: {
    flexDirection: 'row', justifyContent: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.border,
    backgroundColor: colors.white, paddingHorizontal: spacing.md, paddingVertical: 6,
  },
  readOnly: { borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 20, paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.textMuted },
  boardLoading: { alignItems: 'center', paddingVertical: 64 },
  boardSpinner: { transform: [{ scale: 1.4 }] },
  errorBox: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: spacing.lg, gap: spacing.md },
  errorText: { color: colors.danger, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', paddingVertical: 64 },
  // PWA m-auto: with the orders side by side the only message of the board stands in its middle.
  boardCentre: { flex: 1, justifyContent: 'center' },
  emptyText: { color: colors.textMuted, textAlign: 'center' },
  // PWA main: gap-3 p-3 as a board, space-y-3 p-3 as a feed.
  feedContent: { gap: BOARD_GAP, padding: BOARD_GAP },
});
