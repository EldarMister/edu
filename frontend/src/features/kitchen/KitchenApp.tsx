import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/store/auth';
import { apiError } from '@/lib/api';
import { orderItemDisplayName } from '@/lib/format';
import { useNotifications } from '@/store/notifications';
import { ConnectionStatus, OfflineBanner } from '@/components/ConnectionStatus';
import { Spinner } from '@/components/Spinner';
import { SlidingTabs } from '@/components/SlidingTabs';
import { Select } from '@/components/Select';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { WorkShiftSettingsCard } from '@/features/settings/WorkShiftBanner';
import { WorkspaceLinks } from '@/components/WorkspaceLinks';
import { disconnectSocket } from '@/lib/socket';
import { usePushNotifications } from '@/lib/push';
import { useKitchenRealtime } from './useKitchenRealtime';
import type { Order, PrepStation } from '@/types';
import { useKitchenOrders, useAccept, useReadyItems, useRejectItems, type KitchenTab } from './api';
import { KitchenOrderCard } from './KitchenOrderCard';
import { StopListDrawer } from './StopListDrawer';
import { KitchenHandControl } from './hand-control/KitchenHandControl';
import { KitchenStats } from './KitchenStats';
import { KitchenTapFeedback, KitchenTapFeedbackSetting } from './KitchenTapFeedback';
import { KitchenLogoutButton } from './KitchenVoiceSettings';
import { useListPeriod } from '@/features/admin/pages/warehouse/ListPeriodFilter';
import { calendarDate, warehouseDay } from '@/features/admin/pages/warehouse/warehouse-period';
import { usePreparationStations, usePreparationStationUpdates } from './stations';
import { SwipeSwitch } from '@/components/SwipeSwitch';
import { swipeTarget } from '@/lib/swipe';

const TABS: { key: KitchenTab; label: string }[] = [
  { key: 'new', label: 'Новые' },
  { key: 'in_work', label: 'В работе' },
  { key: 'ready', label: 'Завершенные' },
  { key: 'rejected', label: 'Отказанные' },
];

/** Сколько секунд показывается блок отмены, прежде чем действие уйдёт официанту. */
// The time to take an action back before the waiter hears of it: a refusal is costlier to send by mistake.
const UNDO_SECONDS = { ready: 5, reject: 8 };

/** What the cook has just marked ready, for the confirmation: «Плов ×2, Лагман». */
function readyDishNames(order: Order, action: { itemIds: string[]; setComponentIds: string[]; partial?: { itemId: string; quantity: number }[] }) {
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

const BOARD = '(min-width: 640px)';

function subscribeBoard(onChange: () => void) {
  const media = window.matchMedia(BOARD);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/** A tablet or wider: the orders stand side by side and the feed scrolls sideways. A phone keeps the vertical feed. */
function useBoardLayout() {
  return useSyncExternalStore(subscribeBoard, () => window.matchMedia(BOARD).matches);
}

type PendingAction = {
  id: number;
  orderId: string;
  orderNumber: string;
  type: 'reject' | 'ready';
  itemIds: string[];
  setComponentIds: string[];
  /** Частичное действие по количеству для обычных позиций. */
  partial?: { itemId: string; quantity: number }[];
  deadline: number;
};

export function KitchenApp({
  station: defaultStation = 'kitchen',
}: {
  station?: PrepStation;
} = {}) {
  const { user, logout } = useAuth();
  const { canSection, canEditSection, canAction, effectiveRole } = usePermissions();
  const canChangeOrders = canEditSection('orders');
  const canChangeStopList = !!user && (effectiveRole !== 'ADMIN' || (canEditSection('menu') && canAction('editMenu')));
  const [searchParams, setSearchParams] = useSearchParams();
  const stationKey = `edu-pos-prep-station:${user?.id ?? ''}:${defaultStation}`;
  const [selectedStation, setSelectedStation] = useState(() => {
    try { return localStorage.getItem(stationKey) ?? defaultStation; }
    catch { return defaultStation; }
  });
  const stations = usePreparationStations();
  usePreparationStationUpdates();
  const canAccessBoth = effectiveRole === 'OWNER' || effectiveRole === 'ADMIN';
  const assignedStation = user?.prepStation ?? defaultStation;
  const availableStations = (stations.data ?? []).filter((item) => canAccessBoth || item.id === assignedStation);
  const requestedStation = searchParams.get('station') ?? selectedStation;
  const fallbackStation = canAccessBoth && !availableStations.some((item) => item.id === assignedStation && item.isActive)
    ? availableStations.find((item) => item.isActive)?.id ?? assignedStation
    : assignedStation;
  const station = availableStations.some((item) => item.id === requestedStation) ? requestedStation : fallbackStation;
  useKitchenRealtime(station);
  const push = useNotifications((s) => s.push);
  const pushNotifications = usePushNotifications(user?.role === 'KITCHEN' || user?.role === 'BAR');

  const [tab, setTab] = useState<KitchenTab>('new');
  const wide = useBoardLayout();
  const [showStats, setShowStats] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const sideTabs = useRef<HTMLDivElement>(null);
  const tracksShift = !!user && user.role !== 'OWNER' && user.permissions?.workShiftRequired !== false;
  const canOpenSettings = canChangeOrders || user?.role === 'BAR' || tracksShift;
  const showSettings = settingsOpen && canOpenSettings;
  const [now, setNow] = useState(() => Date.now());
  const [actingId, setActingId] = useState<string | null>(null);
  const [stopListOpen, setStopListOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction[]>([]);
  const nextPendingId = useRef(0);
  const historyPeriod = useListPeriod('kitchenHistory', 'today');
  const historyTab = tab === 'ready' || tab === 'rejected';
  // Колонками стоят только текущие заказы; завершённые и отказанные — списком сверху вниз, как раньше.
  const board = wide && !historyTab;

  const newOrdersQ = useKitchenOrders('new', station);
  const inWorkOrdersQ = useKitchenOrders('in_work', station);
  const historyOrdersQ = useKitchenOrders(historyTab ? tab : null, station, historyTab
    ? { from: historyPeriod.range.dateFrom ?? '2000-01-01', to: historyPeriod.range.dateTo ?? calendarDate(warehouseDay()) }
    : undefined);
  const ordersQ = tab === 'new' ? newOrdersQ : tab === 'in_work' ? inWorkOrdersQ : historyOrdersQ;
  const accept = useAccept(station);
  const readyItems = useReadyItems(station);
  const rejectItems = useRejectItems(station);

  // Тикающий таймер (ожидание заказов + обратный отсчёт блока отмены).
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const orders = ordersQ.data ?? [];
  const activeOrderCounts = { new: newOrdersQ.data?.length ?? 0, in_work: inWorkOrdersQ.data?.length ?? 0 };

  useEffect(() => {
    if (orders.length > 0) setNow(Date.now());
  }, [orders]);

  // Отправляет отложенное действие на сервер (= «уходит официанту»).
  function commit(p: PendingAction) {
    if (!canChangeOrders) return;
    const run =
      p.type === 'reject'
        ? rejectItems.mutateAsync({
            orderId: p.orderId,
            itemIds: p.itemIds,
            setComponentIds: p.setComponentIds,
            partial: p.partial,
          })
        : readyItems.mutateAsync({
            orderId: p.orderId,
            itemIds: p.itemIds,
            setComponentIds: p.setComponentIds,
            partial: p.partial,
          });
    void run.then((order) => {
      const message = p.type === 'reject'
        ? 'Отказ по блюдам сохранён'
        : `${readyDishNames(order, p) || 'Блюдо'} — готово`;
      push({ message, type: p.type === 'reject' ? 'danger' : 'success', at: new Date().toISOString() });
    }).catch((err) => push({ message: apiError(err), type: 'error', at: new Date().toISOString() }));
  }

  useEffect(() => {
    if (!pending.length) return;
    if (!canChangeOrders) { setPending([]); return; }
    const timers = pending.map((action) => setTimeout(() => {
      commit(action);
      removePending(action.id);
    }, Math.max(0, action.deadline - Date.now())));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, canChangeOrders]);

  function onBatch(
    order: { id: string; orderNumber: string },
    type: 'reject' | 'ready',
    ids: { itemIds: string[]; setComponentIds: string[]; partial?: { itemId: string; quantity: number }[] },
  ) {
    if (!canChangeOrders) return;
    const startedAt = Date.now();
    setNow(startedAt);
    const action = { id: ++nextPendingId.current, orderId: order.id, orderNumber: order.orderNumber,
      type, ...ids, deadline: startedAt + UNDO_SECONDS[type] * 1000 };
    setPending((current) => [...current, action]);
  }

  function removePending(id: number) {
    setPending((current) => current.filter((action) => action.id !== id));
  }

  async function act(id: string, fn: () => Promise<unknown>) {
    setActingId(id);
    try {
      await fn();
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    } finally {
      setActingId(null);
    }
  }

  /** Without dishes: accepts the whole order. With dishes: starts cooking them, the rest keep waiting. */
  function acceptOrder(id: string, itemIds?: string[]) {
    if (!canChangeOrders) return;
    const isOnlyNewOrder = tab === 'new' && orders.length === 1;
    return act(id, async () => {
      await accept.mutateAsync({ orderId: id, itemIds });
      if (isOnlyNewOrder) setTab('in_work');
    });
  }

  function onLogout() {
    disconnectSocket();
    logout();
  }

  function closeSettings() {
    setSettingsOpen(false);
    requestAnimationFrame(() => sideTabs.current?.querySelector<HTMLElement>('[data-side="settings"]')?.focus());
  }

  return (
    <div data-hand-scope className="flex h-full flex-col bg-background" onKeyDown={(event) => {
      if (showSettings && event.key === 'Escape') closeSettings();
    }}>
      <OfflineBanner />
      <KitchenTapFeedback />

      {/* One compact bar: on a small tablet every row above the orders costs a dish on the screen. */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-white px-3 py-2">
        <span className="shrink-0 text-xl font-semibold tabular-nums tracking-tight text-text-primary">
          {new Date(now).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
        </span>
        {canAccessBoth ? <Select
          ariaLabel="Станция приготовления"
          className="h-10 max-w-[11rem]"
          value={station}
          options={availableStations.map((item) => ({ value: item.id, label: item.isActive ? item.name : `${item.name} (архив)` }))}
          onChange={(value) => {
            setSelectedStation(value);
            if (searchParams.has('station')) {
              const next = new URLSearchParams(searchParams);
              next.delete('station');
              setSearchParams(next, { replace: true });
            }
            try { localStorage.setItem(stationKey, value); } catch { /* Storage can be disabled. */ }
          }}
          disabled={pending.length > 0 || actingId !== null || stopListOpen}
        /> : <span className="shrink-0 text-sm font-medium text-text-primary">
          {availableStations[0]?.name ?? (assignedStation === 'bar' ? 'Бар' : assignedStation === 'kitchen' ? 'Кухня' : 'Станция приготовления')}
        </span>}

        {/* On a phone the statuses take their own row under the bar; wider screens keep them apart from the clock and station. */}
        <div className="no-scrollbar order-last w-full min-w-0 overflow-x-auto sm:order-none sm:ml-8 sm:w-auto sm:max-w-full">
          <SlidingTabs
            label="Статусы заказов"
            items={TABS.map((item) => {
              const selected = !showSettings && !showStats && tab === item.key;
              const count = item.key === 'new' || item.key === 'in_work' ? activeOrderCounts[item.key] : selected ? orders.length : 0;
              return {
                ...item,
                accessory: count > 0 && <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums ${selected ? 'bg-paper/25 text-white' : 'bg-primary/10 text-primary'}`}>
                  {count}
                </span>,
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
            className="flex w-max gap-1.5"
            pillClassName="rounded-lg bg-primary"
            itemClassName={(active) => `inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-[15px] font-medium motion-safe:transition-colors ${active ? 'text-white' : 'text-text-secondary'}`}
          />
        </div>

        <div ref={sideTabs} className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2 text-sm">
          {/* Statistics and settings toggle; the stop list opens its drawer. Below 1100 px only the icons are left. */}
          <SideButton side="stats" label="Статистика" active={showStats} onClick={() => { setShowStats(!showStats); setSettingsOpen(false); }}>
            <path d="M5 20V10M12 20V4M19 20v-7" />
          </SideButton>
          {canOpenSettings && <SideButton side="settings" label="Настройки" active={showSettings}
            onClick={() => { setSettingsOpen(!showSettings); setShowStats(false); }}>
            <path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" />
          </SideButton>}
          {canChangeStopList && <SideButton side="stopList" label="Стоп-лист" active={stopListOpen} onClick={() => setStopListOpen(true)}>
            <circle cx="12" cy="12" r="8.5" /><path d="m6 6 12 12" />
          </SideButton>}
          {canSection('warehouse') && <Link to="/warehouse" className="text-primary">Склад и техкарты</Link>}
          <WorkspaceLinks current="production" />
          <ConnectionStatus />
          {pushNotifications.status !== 'subscribed' &&
            pushNotifications.status !== 'unsupported' &&
            pushNotifications.status !== 'checking' && (
            <button onClick={pushNotifications.enable} className="text-text-muted hover:text-primary">
              Уведомления
            </button>
            )}
          {/* Without access to the settings there is nowhere else to leave from. */}
          {!canOpenSettings && <button onClick={onLogout} className="text-text-muted hover:text-text-primary">
            Выйти
          </button>}
        </div>
      </header>

      {!showSettings && !showStats && historyTab && (
        <div className="flex shrink-0 justify-end border-b border-border bg-white px-3 py-1.5">{historyPeriod.filter}</div>
      )}

      {!canChangeOrders && <p className="border-b border-border bg-card px-5 py-2 text-sm text-text-muted">Заказы доступны только для просмотра.</p>}

      {canChangeOrders && <KitchenHandControl showSettings={showSettings} />}
      {showSettings && !canChangeOrders && <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto w-full max-w-2xl space-y-4">
          <WorkShiftSettingsCard />
          <section aria-label="Внешний вид" className="card p-4"><ThemeSwitch /></section>
          <KitchenTapFeedbackSetting />
          <KitchenLogoutButton />
        </div>
      </main>}

      {!showSettings && (showStats ? (
        <main className="flex-1 overflow-y-auto">
          <KitchenStats station={station} />
        </main>
      ) : (
      /* Лента заказов. On a tablet the orders stand side by side, the oldest on the left, and the feed scrolls
         sideways; a long order scrolls inside its own column. On a phone the feed stays vertical, and a long swipe
         across it switches the tab, as in the app: left to right goes to the next one. */
      <SwipeSwitch className="flex min-h-0 flex-1 flex-col" enabled={!wide} onSwipe={(direction) => {
        const next = swipeTarget(TABS.map((item) => item.key), tab, direction);
        if (next) setTab(next);
      }}>
      <main
        className={board
          ? 'flex min-h-0 flex-1 snap-x scroll-px-3 gap-3 overflow-x-auto overflow-y-hidden overscroll-x-contain p-3'
          : 'min-h-0 flex-1 space-y-3 overflow-y-auto p-3'}
        onWheel={board ? (event) => {
          // A mouse wheel moves the board sideways, unless the pointer is over a column that still has dishes to scroll.
          if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
          const list = (event.target as Element).closest('ul');
          if (list && list.scrollHeight > list.clientHeight) return;
          event.currentTarget.scrollLeft += event.deltaY;
        } : undefined}
      >
        {ordersQ.isLoading ? (
          <div className="m-auto flex justify-center py-16 text-primary">
            <Spinner className="h-7 w-7" />
          </div>
        ) : ordersQ.isError ? (
          <div role="alert" className="m-auto py-12 text-center text-danger">
            <p>{apiError(ordersQ.error)}</p>
            <button className="btn-secondary btn-md mt-3" onClick={() => void ordersQ.refetch()}>Повторить</button>
          </div>
        ) : orders.length === 0 ? (
          <p className="m-auto py-16 text-center text-text-muted">
            {tab === 'new'
              ? 'Новых заказов нет'
              : tab === 'in_work'
                ? 'Нет заказов в работе'
                : tab === 'ready'
                  ? 'Завершённых заказов нет'
                  : 'Отказанных заказов нет'}
          </p>
        ) : (
          <>
            {orders.map((o) => {
              const actions = pending.filter((action) => action.orderId === o.id);
              const pendingTypes = new Map<string, PendingAction['type']>();
              for (const action of actions) {
                for (const id of [...action.itemIds, ...action.setComponentIds]) pendingTypes.set(id, action.type);
              }
              return (
                // Three columns fit a small tablet; a wider screen shows the edge of the next one, so the row reads as scrollable.
                <div key={o.id} className={board ? 'flex h-full w-[clamp(17rem,31vw,21.5rem)] shrink-0 snap-start flex-col' : undefined}>
                  <KitchenOrderCard
                    order={o}
                    tab={tab}
                    now={now}
                    board={board}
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
                </div>
              );
            })}
            {/* The right padding of a sideways scroller is dropped by browsers: this keeps the gap after the last order. */}
            {board && <div aria-hidden="true" className="w-px shrink-0" />}
          </>
        )}
      </main>
      </SwipeSwitch>
      ))}

      {canChangeStopList && <StopListDrawer open={stopListOpen} station={station} onClose={() => setStopListOpen(false)} />}
    </div>
  );
}

/** A section button of the bar: an icon, with its name beside it once the screen is wide enough. */
function SideButton({ side, label, active, onClick, children }: {
  side: string;
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" data-side={side} aria-label={label} aria-pressed={active} title={label} onClick={onClick}
      className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-primary px-2.5 text-sm font-medium transition-colors ${
        active ? 'bg-primary text-white' : 'text-primary hover:bg-primary/5'}`}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
      <span className="hidden min-[1100px]:inline">{label}</span>
    </button>
  );
}
