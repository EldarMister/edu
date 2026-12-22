import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { OrderBadge } from '@/components/StatusBadge';
import { cardShadow, colors, fontSize, radius, spacing, useThemeColor } from '@/theme';
import { useT } from '@/lib/i18n';
import { dateDM, displayOrderNumber, elapsed, hallSuffix, orderItemDisplayName, timeHM } from '@/utils/format';
import { tableLabel } from '@/utils/floorPlan';
import type { KitchenTab } from '@/services/api/kitchen';
import type { Order, OrderItemStatus, OrderSetComponent, OrderStatus } from '@/types';
import { HandTargetClip, HandTargetIdentity } from '@/features/hand-control/targets';
import { useReadyLock } from './readyLock';

/** Порог «долгого» ожидания, после которого таймер краснеет (сек). */
const SLOW_AFTER = 20 * 60;

const FINAL_ITEM_STATUSES: OrderItemStatus[] = ['rejected', 'cancelled', 'ready', 'served'];
const QR_ORDER_COMMENT = 'Заказ из QR-меню';

// The three button colours of the product: blue starts, green finishes, red refuses.
// The green is fixed: the theme's success colour is too light under white text in the dark theme.
const DONE_GREEN = '#15803d';
const DONE_GREEN_PRESSED = '#166534';

export type KitchenBatchIds = {
  itemIds: string[];
  setComponentIds: string[];
  partial?: { itemId: string; quantity: number }[];
};

/** A cancellable action of this order that has not gone to the waiter yet. */
export type KitchenPendingAction = { id: number; type: 'reject' | 'ready'; count: number; secondsLeft: number };

function kitchenCardBadgeStatus(order: Order, tab: KitchenTab): OrderStatus {
  if (tab === 'cancelled' || tab === 'rejected') return tab;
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

/** Accepted by the station, but nobody cooks it yet: the dish waits for «Начать». */
function waiting(status: OrderItemStatus | undefined) {
  return status === 'new' || status === 'accepted';
}

/** How long the dish has been cooking; empty when the start was not recorded (an order accepted before this screen). */
function cookingTime(startedAt: string | null | undefined, now: number) {
  return startedAt ? elapsed(startedAt, now) : '';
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

/**
 * One order of the station — порт PWA features/kitchen/KitchenOrderCard: a column of the board on a tablet,
 * a card of the feed on a phone. Every dish has its own large button («Начать», then «Готово»); the buttons
 * under the list act on the whole order. A touch on a dish picks it instead: several dishes, a part of the
 * quantity, or a refusal.
 */
export function KitchenOrderCard({
  order,
  tab,
  now,
  submitting,
  readOnly = false,
  board = false,
  maxHeight,
  pendingTypes,
  pendingPartial,
  pendingActions,
  onUndo,
  onAccept,
  onBatch,
}: {
  order: Order;
  tab: KitchenTab;
  now: number;
  submitting: boolean;
  readOnly?: boolean;
  /** A column of the board: it is as tall as the screen at most and its dishes scroll inside it. */
  board?: boolean;
  /** The height a board column may take. */
  maxHeight?: number;
  /** Блюда заказа с отложенным (ещё не подтверждённым) действием. */
  pendingTypes: ReadonlyMap<string, 'reject' | 'ready'>;
  /** Количество в частичных действиях, ещё находящихся в окне отмены. */
  pendingPartial: { itemId: string; quantity: number }[];
  pendingActions: KitchenPendingAction[];
  onUndo: (id: number) => void;
  /** Takes the named dishes into work; without ids, the whole order. */
  onAccept: (itemIds?: string[]) => void;
  onBatch: (type: 'reject' | 'ready', ids: KitchenBatchIds) => void;
}) {
  const t = useT();
  // Icons are drawn by SVG, which the theme does not recolour on its own.
  const tone = useThemeColor();
  const listRef = useRef<ScrollView>(null);
  const active = tab === 'new' || tab === 'in_work';
  const waitSec = Math.floor((now - new Date(order.createdAt).getTime()) / 1000);
  const slow = waitSec > SLOW_AFTER && active;
  const badgeStatus = kitchenCardBadgeStatus(order, tab);
  const historyAt = order.stationHistoryAt ?? order.createdAt;
  const qrOrder = isQrOrder(order);
  const deliveryOrder = order.source === 'delivery' || order.source === 'pickup';
  const visibleOrderComment = kitchenOrderComment(order.comment, qrOrder);
  // Частичный отказ/ожидание решения — только если отказ есть среди позиций ЭТОЙ станции.
  // Станции независимы: отказ на баре не блокирует кухню и наоборот.
  const stationRejected = order.items.some((it) => it.status === 'rejected');
  const waitingDecision = !!order.requiresWaiterDecision && stationRejected;
  const canSelect = !readOnly && active && !waitingDecision;

  // «С собой»: если все живые позиции навынос — бейдж на весь заказ, иначе помечаем точечно.
  const liveItems = order.items.filter((it) => it.status !== 'rejected' && it.status !== 'cancelled');
  const allTakeaway = liveItems.length > 0 && liveItems.every((it) => it.takeaway);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Сколько штук обработать у выбранной позиции (по умолчанию — всё количество).
  const [actionQtys, setActionQtys] = useState<Record<string, number>>({});
  // Свёрнутые сеты (по id позиции-сета): по умолчанию состав раскрыт.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // После «Начать» / «Готовить все» / «Принять» «Готово» 5 секунд заблокировано и показывает обратный отсчёт. Блокировка
  // живёт по заказу, а не в карточке: принятый заказ переезжает на вкладку «В работе», в другую карточку.
  const [readyCooldown, lockReady] = useReadyLock(order.id);
  const startCooking = (itemIds?: string[]) => {
    lockReady();
    onAccept(itemIds);
  };
  const pendingQuantityById = new Map(pendingPartial.map((item) => [item.itemId, item.quantity]));
  const pendingSignature = [...pendingTypes].map(([id, type]) => `${id}:${type}`).sort().join(',');
  const selectionMode = selected.size > 0;

  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  // Карта статусов по id — и обычные позиции, и блюда внутри сетов.
  // id блюд состава нужны, чтобы при отправке разделить их от обычных позиций.
  const { statusById, componentIds, setOfComponent } = useMemo(() => {
    const statusById = new Map<string, OrderItemStatus>();
    const componentIds = new Set<string>();
    const setOfComponent = new Map<string, string>();
    for (const it of order.items) {
      statusById.set(it.id, it.status);
      for (const sc of it.setComponents ?? []) {
        statusById.set(sc.id, sc.status);
        componentIds.add(sc.id);
        setOfComponent.set(sc.id, it.id);
      }
    }
    return { statusById, componentIds, setOfComponent };
  }, [order.items]);

  // Nothing of the picked dishes is being cooked yet: the green button would skip the cooking, so the blue one starts it.
  const selectedAllNew = tab === 'in_work' && selectionMode && [...selected].every((id) => waiting(statusById.get(id)));

  // Позицию можно выбрать, если она ещё «живая» и по ней нет отложенного действия.
  const isSelectable = (status: OrderItemStatus, id: string) =>
    canSelect && !FINAL_ITEM_STATUSES.includes(status) && !pendingTypes.has(id);

  // Чистим выбор от позиций, которые стали невыбираемыми (обновление по сокету / отложенное действие).
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => {
        const status = statusById.get(id);
        return status !== undefined && isSelectable(status, id);
      }));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusById, pendingSignature, canSelect]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  // Выбор/снятие всего сета сразу: добавляем или убираем все его выбираемые блюда.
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
    // Частичное действие по количеству — только для обычных позиций.
    const partial: { itemId: string; quantity: number }[] = [];
    for (const id of itemIds) {
      const it = order.items.find((i) => i.id === id);
      if (!it) continue;
      const qty = actionQtys[id] ?? it.quantity;
      if (qty > 0 && qty < it.quantity) partial.push({ itemId: id, quantity: qty });
    }
    onBatch(type, { itemIds, setComponentIds, partial: partial.length > 0 ? partial : undefined });
    clearSelection();
  };

  /** «Начать» по выбранным: блюдо сета уводит в работу весь сет, начать часть количества нельзя. */
  const startSelected = () => {
    const ids = new Set<string>();
    for (const id of selected) ids.add(setOfComponent.get(id) ?? id);
    if (ids.size === 0) return;
    startCooking([...ids]);
    clearSelection();
  };

  // Все ещё «живые» позиции станции (для действий по всему заказу).
  // У сета берём его блюда состава, у обычного блюда — саму позицию.
  const collectAllActive = (): KitchenBatchIds => {
    const itemIds: string[] = [];
    const setComponentIds: string[] = [];
    for (const it of order.items) {
      const setParts = it.setComponents ?? [];
      if (setParts.length > 0) {
        for (const sc of setParts) if (isSelectable(sc.status, sc.id)) setComponentIds.push(sc.id);
      } else if (isSelectable(it.status, it.id)) {
        itemIds.push(it.id);
      }
    }
    return { itemIds, setComponentIds };
  };

  /** Действие по всему заказу (отмена/готово целиком) — та же логика onBatch с окном отмены. */
  const runWhole = (type: 'reject' | 'ready') => {
    const ids = collectAllActive();
    if (ids.itemIds.length === 0 && ids.setComponentIds.length === 0) return;
    onBatch(type, ids);
    clearSelection();
  };

  // A new order is only accepted, as a whole. Once it is in work every dish has its own button: start, then ready.
  const quickActions = canSelect && !selectionMode && tab === 'in_work';
  // Dishes of the order that are accepted but not being cooked yet («Готовить все» starts them).
  const waitingIds = order.items.filter((it) => waiting(it.status) && isSelectable(it.status, it.id)).map((it) => it.id);

  // Clock ticks do not change an action; order, selection, quantity and pending updates do.
  const handIdentity = JSON.stringify([order, tab, submitting, readOnly, [...selected].sort(), actionQtys,
    [...collapsed].sort(), pendingSignature, pendingPartial, pendingActions.map((action) => action.id)]);

  /** Подпись блюда состава сета: замена — старое зачёркнуто → новое выделено. */
  const componentLabel = (sc: OrderSetComponent, lineStyle: StyleProp<TextStyle>) => {
    const orig = sc.originalVariantNameSnapshot ? `${sc.originalNameSnapshot} ${sc.originalVariantNameSnapshot}` : sc.originalNameSnapshot;
    if (sc.action !== 'replaced') return <Text style={[styles.componentText, lineStyle]}>{orig}</Text>;
    const final = sc.finalVariantNameSnapshot ? `${sc.finalNameSnapshot} ${sc.finalVariantNameSnapshot}` : sc.finalNameSnapshot;
    return (
      <View style={styles.replacedRow}>
        <Text style={[styles.componentText, styles.replacedOld]}>{orig}</Text>
        <Text style={[styles.componentText, styles.replacedArrow]}>{'>'}</Text>
        <Text style={[styles.componentText, styles.replacedNew]}>{final}</Text>
      </View>
    );
  };

  /** Название блюда, «с собой», модификаторы, исключения и комментарий. */
  const details = (it: Order['items'][number], lineStyle: StyleProp<TextStyle>) => {
    const itemComment = kitchenItemComment(it.comment, qrOrder);
    return (
      <>
        <View style={styles.nameRow}>
          <Text style={[styles.itemName, lineStyle]}>{orderItemDisplayName(it)}</Text>
          {/* Точечная метка «с собой» — только если весь заказ не навынос. */}
          {it.takeaway && !allTakeaway ? (
            <View style={styles.takeawayPill}>
              <TakeawayIcon color={colors.primary} />
              <Text style={styles.pillText} translate>с собой</Text>
            </View>
          ) : null}
        </View>
        {it.modifierSelections?.map((option) => {
          const replaces = (option as { replacesIngredientName?: string | null }).replacesIngredientName;
          return (
            <Text key={option.optionId} style={[styles.extraLine, lineStyle, styles.modifierTone]}>
              {replaces ? `${replaces} → ${option.name}` : `+ ${option.name} ×${option.quantity}`}
            </Text>
          );
        })}
        {it.excludedIngredientNames?.map((name) => (
          <Text key={name} style={[styles.extraLine, lineStyle, styles.exclusionTone]}>{t('Без')} {name}</Text>
        ))}
        {itemComment ? <Text style={styles.itemComment}>{itemComment}</Text> : null}
      </>
    );
  };

  // Единая строка позиции — и для обычных блюд, и для блюд внутри сета.
  // Нажатие на строку выбирает блюдо: так отказывают, берут несколько блюд или часть количества.
  const renderLine = (id: string, status: OrderItemStatus, content: (lineStyle: StyleProp<TextStyle>) => React.ReactNode, quantity?: number) => {
    const selectable = isSelectable(status, id);
    const pendingType = pendingTypes.get(id);
    const pending = pendingType !== undefined;
    const pendingQuantity = pendingQuantityById.get(id);
    const pendingPartially = pending && pendingQuantity !== undefined;
    const cancelled = status === 'cancelled';
    const rejected = status === 'rejected' || cancelled || (pending && !pendingPartially && pendingType === 'reject');
    const isReady = status === 'ready' || status === 'served' || (pending && !pendingPartially && pendingType === 'ready');
    // Заказ уже в работе, а позиция всё ещё «new» — значит её добавили/заменили при
    // редактировании. Подсвечиваем, чтобы повар видел, какое блюдо изменилось.
    const isFresh = tab === 'in_work' && status === 'new' && !pending;
    const checked = selected.has(id);
    const lineStyle = rejected ? styles.lineRejected : isReady ? styles.lineDone : isFresh ? styles.lineFresh : null;
    const body = (
      <>
        {selectable && selectionMode ? <CheckMark state={checked ? 'on' : 'off'} /> : null}
        {quantity !== undefined ? <Text style={[styles.qty, (rejected || isReady) && styles.qtyMuted]}>{quantity}</Text> : null}
        <View style={styles.lineContent}>{content(lineStyle)}</View>
        {isFresh ? <View style={styles.freshBadge}><Text style={styles.freshBadgeText} translate>Новое</Text></View> : null}
        {isReady ? <Text style={styles.flagDone}>✓ {t(status === 'served' ? 'Подано гостям' : 'Готово')}</Text> : null}
        {rejected ? <Text style={styles.flagRejected} translate>{cancelled ? 'Отменено' : 'Отказ'}</Text> : null}
        {pendingPartially ? (
          <Text style={[styles.flagPartial, { color: pendingType === 'ready' ? colors.green600 : colors.danger }]}>
            {t(pendingType === 'ready' ? 'Готово' : 'Отказать')}: {pendingQuantity} {t('из')} {order.items.find((it) => it.id === id)?.quantity ?? ''}
          </Text>
        ) : null}
      </>
    );
    return selectable ? (
      <FastPressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        onPress={() => toggle(id)}
        handTargetKey={`pick:${id}`}
        style={({ pressed }) => [styles.line, pressed && styles.linePressed]}
      >
        {body}
      </FastPressable>
    ) : (
      <View style={styles.line}>{body}</View>
    );
  };

  const place = deliveryOrder
    ? order.externalOrderId ? `${t('Внешний заказ')} ${order.externalOrderId}` : order.pickupTime ? `${t('К')} ${order.pickupTime}` : null
    : `${tableLabel(order.table, t('Стол'))}${hallSuffix(order.table)}`;
  const facts = [place, order.waiter?.name].filter(Boolean).join(' · ');
  const hasFooter = pendingActions.length > 0 || canSelect || waitingDecision;
  const historyTab = tab === 'cancelled' || tab === 'rejected';
  const orderNumber = displayOrderNumber(order.orderNumber);

  const dishes = order.items.map((it) => {
    const itemName = orderItemDisplayName(it);
    const historyReason = historyTab && it.rejectReason;
    const setParts = it.setComponents ?? [];

    if (setParts.length === 0) {
      const selectable = isSelectable(it.status, it.id);
      // Степпер количества применяется и к «Отказать», и к «Готово».
      const showStepper = tab !== 'ready' && selected.has(it.id) && it.quantity > 1 && selectable;
      const actionQty = actionQtys[it.id] ?? it.quantity;
      return (
        <View key={it.id} style={[styles.item, selected.has(it.id) && styles.itemSelected]}>
          <View style={styles.itemRow}>
            {renderLine(it.id, it.status, (lineStyle) => details(it, lineStyle), it.quantity)}
            {active && it.createdAt ? <Text style={styles.itemTime}>{timeHM(it.createdAt)}</Text> : null}
          </View>
          {historyReason ? <Text style={styles.reason}>{t('Причина')}: {historyReason}</Text> : null}
          {showStepper ? (
            <View style={styles.stepperRow}>
              <Text style={styles.stepperLabel} translate>Количество:</Text>
              <QtyStepper value={actionQty} min={1} max={it.quantity}
                onChange={(v) => setActionQtys((prev) => ({ ...prev, [it.id]: v }))} />
              <Text style={styles.stepperMuted}>{t('из')} {it.quantity}</Text>
            </View>
          ) : null}
          {quickActions && selectable ? (waiting(it.status) ? (
            <ActionButton tone="start" label="Начать" accessibilityLabel={`${t('Начать')}: ${itemName}`} handTargetKey={`start:${it.id}`}
              disabled={submitting} style={styles.dishButton} textStyle={styles.dishButtonText} onPress={() => startCooking([it.id])} />
          ) : (
            // The running time is not part of the button's name: gesture control must not take every second for a new button.
            <ActionButton tone="done" cooldown={readyCooldown} label="Готово" accessibilityLabel={`${t('Готово')}: ${itemName}`} handTargetKey={`ready:${it.id}`}
              timer={cookingTime(it.cookingStartedAt, now)} style={styles.dishButton} textStyle={styles.dishButtonText}
              onPress={() => onBatch('ready', { itemIds: [it.id], setComponentIds: [] })} />
          )) : null}
        </View>
      );
    }

    // Сет: заголовок выбирается целиком (вся начинка), рядом — стрелка
    // раскрытия/сворачивания состава. В работу сет уходит целиком, готовность — по блюдам.
    const setSelectableIds = setParts
      .filter((sc) => sc.action !== 'removed' && isSelectable(sc.status, sc.id))
      .map((sc) => sc.id);
    const setSelectable = canSelect && setSelectableIds.length > 0;
    const setAllSelected = setSelectableIds.length > 0 && setSelectableIds.every((id) => selected.has(id));
    const setSomeSelected = setSelectableIds.some((id) => selected.has(id));
    const isCollapsed = collapsed.has(it.id);
    const setStartable = quickActions && waiting(it.status) && !pendingTypes.has(it.id) && setSelectableIds.length > 0;
    const setHeader = (
      <>
        <Text style={styles.qty}>{it.quantity}</Text>
        <View style={styles.lineContent}>{details(it, null)}</View>
      </>
    );
    return (
      <View key={it.id} style={[styles.item, setSomeSelected && styles.itemSelected]}>
        <View style={styles.itemRow}>
          {setSelectable ? (
            <FastPressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: setAllSelected ? true : setSomeSelected ? 'mixed' : false }}
              onPress={() => toggleSet(setSelectableIds, setAllSelected)}
              handTargetKey={`pick-set:${it.id}`}
              style={({ pressed }) => [styles.line, pressed && styles.linePressed]}
            >
              {selectionMode ? <CheckMark state={setAllSelected ? 'on' : setSomeSelected ? 'part' : 'off'} /> : null}
              {setHeader}
            </FastPressable>
          ) : (
            <View style={styles.line}>{setHeader}</View>
          )}
          <FastPressable
            onPress={() => toggleCollapsed(it.id)}
            accessibilityRole="button"
            accessibilityLabel={isCollapsed ? 'Раскрыть состав' : 'Свернуть состав'}
            accessibilityState={{ expanded: !isCollapsed }}
            handTargetKey={`collapse:${it.id}`}
            style={({ pressed }) => [styles.collapseBtn, pressed && styles.collapseBtnPressed]}
          >
            <View style={isCollapsed ? undefined : styles.rotated}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                <Path d="m6 15 6-6 6 6" stroke={tone(colors.textMuted)} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </View>
          </FastPressable>
        </View>
        {!isCollapsed ? (
          <View style={styles.setParts}>
            {setParts.map((sc) => sc.action === 'removed' ? (
              <View key={sc.id} style={[styles.setPart, styles.removedRow]}>
                <Text style={styles.removedName}>{sc.originalNameSnapshot}</Text>
                <Text style={styles.removedNote} translate>— убрали</Text>
              </View>
            ) : (
              // Каждое блюдо внутри сета — отдельная выбираемая позиция.
              <View key={sc.id} style={styles.setPart}>
                <View style={styles.setPartRow}>
                  {renderLine(sc.id, sc.status, (lineStyle) => componentLabel(sc, lineStyle))}
                  {quickActions && !waiting(sc.status) && isSelectable(sc.status, sc.id) ? (
                    <ActionButton tone="done" cooldown={readyCooldown} label="Готово" handTargetKey={`ready:${sc.id}`}
                      accessibilityLabel={`${t('Готово')}: ${sc.finalNameSnapshot ?? sc.originalNameSnapshot}`}
                      style={styles.partButton} textStyle={styles.partButtonText}
                      onPress={() => onBatch('ready', { itemIds: [], setComponentIds: [sc.id] })} />
                  ) : null}
                </View>
                {historyTab && sc.rejectReason ? <Text style={styles.partReason}>{t('Причина')}: {sc.rejectReason}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}
        {historyReason ? <Text style={styles.reason}>{t('Причина')}: {historyReason}</Text> : null}
        {setStartable ? (
          <ActionButton tone="start" label="Начать" accessibilityLabel={`${t('Начать')}: ${itemName}`} handTargetKey={`start:${it.id}`}
            disabled={submitting} style={styles.dishButton} textStyle={styles.dishButtonText} onPress={() => startCooking([it.id])} />
        ) : null}
      </View>
    );
  });

  const limit = board && maxHeight ? { maxHeight } : null;

  return (
    <HandTargetIdentity value={handIdentity}>
      <View style={[styles.shadow, limit]}>
        <View style={[styles.card, limit]}>
          {/* Шапка: номер и время ожидания видны издалека */}
          <View style={styles.head}>
            <View style={styles.headRow}>
              <View style={styles.headLeft}>
                <Text style={styles.orderNumber}>{orderNumber}</Text>
                {facts ? <Text style={styles.facts} numberOfLines={1}>{facts}</Text> : null}
              </View>
              {active ? (
                <View style={styles.headRight}>
                  <View style={[styles.timerChip, slow && styles.timerChipSlow]}>
                    <Text style={[styles.timerText, slow && styles.timerTextSlow]}>{elapsed(order.createdAt, now)}</Text>
                  </View>
                  <Text style={styles.createdAt}>{timeHM(order.createdAt)}</Text>
                </View>
              ) : (
                <View style={styles.headRight}>
                  {/* Завершённые/отказанные показываем с датой — их смотрят позже. */}
                  <Text style={styles.historyAt}>{dateDM(historyAt)} {timeHM(historyAt)}</Text>
                  <View style={styles.historyBadge}><OrderBadge status={badgeStatus} source={order.source} /></View>
                </View>
              )}
            </View>

            {qrOrder || allTakeaway || deliveryOrder || (stationRejected && active) ? (
              <View style={styles.badgeRow}>
                {qrOrder ? (
                  <View style={[styles.badge, styles.badgeWarning]}>
                    <Text style={[styles.badgeText, { color: colors.warning }]} translate>{QR_ORDER_COMMENT}</Text>
                  </View>
                ) : null}
                {allTakeaway ? (
                  <View style={[styles.badge, { backgroundColor: colors.primarySoft }]}>
                    <TakeawayIcon color={colors.primary} />
                    <Text style={[styles.badgeText, { color: colors.primary }]} translate>Весь заказ с собой</Text>
                  </View>
                ) : null}
                {deliveryOrder ? (
                  <View style={[styles.badge, styles.badgeWarning]}>
                    <DeliveryIcon color={colors.warning} />
                    <Text style={[styles.badgeText, { color: colors.warning }]} translate>{order.source === 'pickup' ? 'Самовывоз' : 'Доставка'}</Text>
                  </View>
                ) : null}
                {stationRejected && active ? (
                  <View style={[styles.badge, { backgroundColor: colors.dangerSoft }]}>
                    <Text style={[styles.badgeText, styles.badgeMedium, { color: colors.danger }]} translate>Частичный отказ</Text>
                  </View>
                ) : null}
                {stationRejected && active && waitingDecision ? (
                  <View style={[styles.badge, styles.badgeWarning]}>
                    <Text style={[styles.badgeText, styles.badgeMedium, { color: colors.warning }]} translate>Ожидает решения официанта</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Комментарий к заказу — над блюдами: его читают до начала готовки. */}
            {visibleOrderComment ? <Text style={styles.orderComment}>{visibleOrderComment}</Text> : null}
          </View>

          {/* Позиции */}
          {board ? (
            <ScrollView ref={listRef} style={styles.listScroll} contentContainerStyle={styles.list} nestedScrollEnabled
              showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <HandTargetClip viewRef={listRef}>{dishes}</HandTargetClip>
            </ScrollView>
          ) : (
            <View style={styles.list}>{dishes}</View>
          )}

          {hasFooter ? (
            <View style={styles.footer}>
              {/* Отложенные действия: пока идёт отсчёт, их можно вернуть прямо в карточке заказа. */}
              {pendingActions.map((action) => (
                <View key={action.id} style={styles.pendingRow}>
                  <View style={styles.pendingBody}>
                    <Text style={styles.pendingTitle}>
                      {action.count} {t(pluralPositions(action.count))} — {t(action.type === 'reject' ? 'отказ' : 'готово')}
                    </Text>
                    <Text style={styles.pendingSub}>
                      {t('Отправим через')}{' '}
                      <Text style={styles.pendingSeconds}>{String(action.secondsLeft).padStart(2, '0')} {t('сек')}</Text>
                    </Text>
                  </View>
                  <FastPressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t('Отменить действие по заказу')} ${orderNumber}`}
                    onPress={() => onUndo(action.id)}
                    handTargetKey={`undo:${action.id}`}
                    style={({ pressed }) => [styles.undoBtn, pressed && styles.secondaryPressed]}
                  >
                    <Text style={styles.undoBtnText} translate>Отменить</Text>
                  </FastPressable>
                </View>
              ))}

              {waitingDecision ? (
                <View style={styles.waitBox}>
                  <Text style={styles.waitBoxText} translate>Ожидаем решение официанта по частичному отказу</Text>
                </View>
              ) : null}

              {/* Выбраны блюда → действия по выбранным. Ничего не выбрано → действия по всему заказу. */}
              {canSelect && selectionMode ? (
                <>
                  <Text style={styles.selectedText}>{t('Выбрано')}: {selected.size}</Text>
                  <View style={styles.footerRow}>
                    <FastPressable accessibilityRole="button" accessibilityLabel="Снять выбор" onPress={clearSelection}
                      handTargetKey="clear-selection" style={({ pressed }) => [styles.clearBtn, pressed && styles.secondaryPressed]}>
                      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                        <Path d="m6 6 12 12M18 6 6 18" stroke={tone(colors.textPrimary)} strokeWidth={2.2} strokeLinecap="round" />
                      </Svg>
                    </FastPressable>
                    <ActionButton tone="refuse" label="Отказать" handTargetKey="reject-selected" style={styles.footerWide}
                      textStyle={styles.footerSelectionText} onPress={() => runBatch('reject')} />
                    {tab === 'new' ? null : selectedAllNew ? (
                      <ActionButton tone="start" label="Начать" handTargetKey="start-selected" disabled={submitting} style={styles.footerWide}
                        textStyle={styles.footerSelectionText} onPress={startSelected} />
                    ) : (
                      <ActionButton tone="done" cooldown={readyCooldown} label="Готово" handTargetKey="ready-selected" style={styles.footerWide}
                        textStyle={styles.footerSelectionText} onPress={() => runBatch('ready')} />
                    )}
                  </View>
                </>
              ) : canSelect ? (
                <View style={styles.footerRow}>
                  <ActionButton tone="refuse" label="Отказ" accessibilityLabel="Отменить заказ" handTargetKey="reject-order"
                    disabled={submitting} style={styles.footerRefuse} textStyle={styles.footerSelectionText} onPress={() => runWhole('reject')} />
                  {tab === 'new' ? (
                    <ActionButton tone="start" label="Принять" handTargetKey="accept-order" loading={submitting} disabled={submitting}
                      style={styles.footerWide} onPress={() => startCooking()} />
                  ) : waitingIds.length > 0 ? (
                    <ActionButton tone="start" label="Готовить все" handTargetKey="start-order" loading={submitting} disabled={submitting}
                      style={styles.footerWide} onPress={() => startCooking(waitingIds)} />
                  ) : (
                    <ActionButton tone="done" cooldown={readyCooldown} label="Всё готово" handTargetKey="ready-order" disabled={submitting}
                      style={styles.footerWide} onPress={() => runWhole('ready')} />
                  )}
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </HandTargetIdentity>
  );
}

type ActionTone = 'start' | 'done' | 'refuse';

/** A filled action of the card: blue starts, green finishes, red refuses. */
function ActionButton({ tone, label, accessibilityLabel = label, handTargetKey, timer, cooldown = 0, loading, disabled: disabledProp, style, textStyle, onPress }: {
  tone: ActionTone;
  /** Seconds left before the button may be pressed, drawn over the hidden label: the button keeps its width. */
  cooldown?: number;
  label: string;
  accessibilityLabel?: string;
  handTargetKey?: string;
  /** Time the dish has been cooking, drawn after the label. */
  timer?: string;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  onPress: () => void;
}) {
  const disabled = disabledProp || cooldown > 0;
  return (
    <FastPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      handTargetKey={handTargetKey}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, TONE[tone], pressed && TONE_PRESSED[tone], disabled && styles.disabled, style]}
    >
      {loading ? <ActivityIndicator color={colors.white} /> : (
        <>
          <Text style={[styles.actionText, textStyle, cooldown > 0 && styles.actionHidden]} translate>{label}</Text>
          {cooldown > 0 ? <View style={styles.actionLock} pointerEvents="none">
            <Text style={[styles.actionText, textStyle, styles.actionLockText]}>{cooldown}</Text>
          </View> : timer ? <Text style={[styles.actionText, styles.actionTimer, textStyle]}>{timer}</Text> : null}
        </>
      )}
    </FastPressable>
  );
}

/** The check box of a dish, drawn once some dish of the order is picked. */
function CheckMark({ state }: { state: 'on' | 'part' | 'off' }) {
  return (
    <View style={[styles.checkbox, state !== 'off' && styles.checkboxOn]}>
      {state === 'on' ? (
        <Svg width={13} height={10} viewBox="0 0 13 10" fill="none">
          <Path d="M1.5 5.1 4.8 8.2 11.5 1.5" stroke={colors.white} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : state === 'part' ? (
        <Svg width={12} height={3} viewBox="0 0 12 3" fill="none">
          <Path d="M1.5 1.5h9" stroke={colors.white} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      ) : null}
    </View>
  );
}

/** Степпер выбора количества для действия над позицией. */
function QtyStepper({ value, min, max, onChange }: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const stroke = useThemeColor()(colors.textSecondary);
  return (
    <View style={styles.stepper}>
      <FastPressable accessibilityLabel="Меньше" disabled={value <= min} onPress={() => onChange(clamp(value - 1))}
        style={[styles.stepperBtn, value <= min && styles.stepperDisabled]}>
        <Svg width={15} height={15} viewBox="0 0 14 14" fill="none"><Path d="M3 7h8" stroke={stroke} strokeWidth={2} strokeLinecap="round" /></Svg>
      </FastPressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <FastPressable accessibilityLabel="Больше" disabled={value >= max} onPress={() => onChange(clamp(value + 1))}
        style={[styles.stepperBtn, value >= max && styles.stepperDisabled]}>
        <Svg width={15} height={15} viewBox="0 0 14 14" fill="none"><Path d="M7 3v8M3 7h8" stroke={stroke} strokeWidth={2} strokeLinecap="round" /></Svg>
      </FastPressable>
    </View>
  );
}

/** Иконка пакета — метка «с собой» (навынос). */
function TakeawayIcon({ color: raw }: { color: string }) {
  const color = useThemeColor()(raw);
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
      <Path d="M6 2 4 6v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6l-2-4Z" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M4 6h16M16 10a4 4 0 0 1-8 0" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Иконка доставки для бейджа внешнего онлайн-заказа. */
function DeliveryIcon({ color: raw }: { color: string }) {
  const color = useThemeColor()(raw);
  const stroke = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
      <Path d="M10 17h4V5H2v12h3" {...stroke} />
      <Path d="M14 9h4l4 4v4h-3" {...stroke} />
      <Circle cx={7.5} cy={17.5} r={2.5} {...stroke} />
      <Circle cx={16.5} cy={17.5} r={2.5} {...stroke} />
    </Svg>
  );
}

const WARNING_BLOCK = 'rgba(245, 158, 11, 0.15)';

const TONE = StyleSheet.create({
  start: { backgroundColor: colors.primary },
  done: { backgroundColor: DONE_GREEN },
  refuse: { backgroundColor: colors.danger },
});
const TONE_PRESSED = StyleSheet.create({
  start: { backgroundColor: colors.primaryHover },
  done: { backgroundColor: DONE_GREEN_PRESSED },
  refuse: { opacity: 0.9 },
});

const styles = StyleSheet.create({
  // .card: the shadow sits on the outer box, the inner one clips the dish buttons to the rounded corners.
  shadow: { borderRadius: radius.lg, backgroundColor: colors.card, ...cardShadow },
  card: { flexShrink: 1, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' },

  head: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: 10 },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  headLeft: { flex: 1, minWidth: 0 },
  headRight: { flexShrink: 0, alignItems: 'flex-end' },
  orderNumber: { fontSize: 22, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
  facts: { marginTop: 6, fontSize: 13, color: colors.textMuted },
  timerChip: { borderRadius: radius.sm, backgroundColor: colors.background, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  timerChipSlow: { backgroundColor: colors.danger },
  timerText: { fontSize: 17, lineHeight: 17, fontWeight: '700', fontVariant: ['tabular-nums'], color: colors.textPrimary },
  timerTextSlow: { color: colors.white },
  createdAt: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  historyAt: { fontSize: 13, color: colors.textMuted },
  historyBadge: { marginTop: 4 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  badgeWarning: { backgroundColor: colors.warningSoft },
  badgeText: { fontSize: 11, fontWeight: '600' },
  badgeMedium: { fontWeight: '500' },
  orderComment: {
    marginTop: spacing.sm, overflow: 'hidden', borderRadius: radius.sm, backgroundColor: WARNING_BLOCK,
    paddingHorizontal: 10, paddingVertical: 6, fontSize: 14, fontWeight: '500', color: colors.warning,
  },

  listScroll: { flexGrow: 0, flexShrink: 1 },
  list: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  item: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  itemSelected: { borderColor: colors.primary },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 10 },
  itemTime: { flexShrink: 0, paddingTop: 2, fontSize: 12, fontVariant: ['tabular-nums'], color: colors.textMuted },
  line: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  linePressed: { backgroundColor: colors.primaryFaint },
  lineContent: { flex: 1, minWidth: 0 },
  qty: { width: 28, flexShrink: 0, fontSize: 19, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'], color: colors.textPrimary },
  qtyMuted: { color: colors.textMuted },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  itemName: { flexShrink: 1, fontSize: fontSize.md, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  extraLine: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  modifierTone: { color: colors.primary },
  exclusionTone: { color: colors.warning },
  itemComment: {
    marginTop: 4, overflow: 'hidden', borderRadius: 6, backgroundColor: WARNING_BLOCK,
    paddingHorizontal: spacing.sm, paddingVertical: 4, fontSize: 14, fontWeight: '500', color: colors.warning,
  },
  takeawayPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, backgroundColor: colors.primarySoft, paddingHorizontal: 6, paddingVertical: 2 },
  pillText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  lineRejected: { color: colors.danger, textDecorationLine: 'line-through' },
  lineDone: { color: colors.textMuted },
  lineFresh: { color: colors.primary },
  freshBadge: { flexShrink: 0, borderRadius: radius.pill, backgroundColor: colors.primarySoft, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  freshBadgeText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  flagDone: { flexShrink: 0, fontSize: 13, fontWeight: '700', color: colors.green600 },
  flagRejected: { flexShrink: 0, fontSize: 13, fontWeight: '700', color: colors.danger },
  flagPartial: { flexShrink: 0, fontSize: 12, fontWeight: '600' },
  reason: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm, fontSize: fontSize.sm, color: colors.textMuted },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: spacing.md, paddingBottom: 10 },
  stepperLabel: { fontSize: 14, color: colors.textSecondary },
  stepperMuted: { fontSize: 14, color: colors.textMuted },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepperBtn: { width: 40, height: 40, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  stepperDisabled: { opacity: 0.4 },
  stepperValue: { minWidth: 24, textAlign: 'center', fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },

  collapseBtn: { width: 36, height: 36, marginRight: -4, marginTop: -4, flexShrink: 0, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  collapseBtnPressed: { backgroundColor: colors.background },
  rotated: { transform: [{ rotate: '180deg' }] },
  setParts: { borderTopWidth: 1, borderTopColor: colors.border },
  setPart: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  setPartRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  partReason: { marginTop: 4, fontSize: fontSize.sm, color: colors.textMuted },
  componentText: { fontSize: 15, lineHeight: 21, color: colors.textPrimary },
  removedRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  removedName: { fontSize: 15, fontWeight: '500', color: colors.danger, textDecorationLine: 'line-through' },
  removedNote: { fontSize: 12, fontWeight: '500', color: colors.danger },
  replacedRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  replacedOld: { color: colors.textMuted, textDecorationLine: 'line-through' },
  replacedArrow: { fontWeight: '600', color: colors.textMuted },
  replacedNew: { fontWeight: '600', color: colors.primary },
  checkbox: { width: 24, height: 24, flexShrink: 0, borderRadius: 7, borderWidth: 1, borderColor: colors.slate300, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { borderColor: colors.primary, backgroundColor: colors.primary },

  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  actionText: { fontSize: fontSize.md, fontWeight: '600', color: colors.white },
  actionTimer: { fontVariant: ['tabular-nums'] },
  actionHidden: { color: 'transparent' },
  actionLock: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  actionLockText: { fontVariant: ['tabular-nums'] },
  disabled: { opacity: 0.5 },
  // The dish box clips the button, so its lower corners follow the box (PWA rounded-b-[11px]).
  dishButton: { height: 48, width: '100%' },
  dishButtonText: { fontSize: fontSize.md },
  partButton: { height: 40, flexShrink: 0, borderRadius: radius.sm, paddingHorizontal: 14 },
  partButtonText: { fontSize: 14 },

  footer: { flexShrink: 0, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, padding: spacing.md },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, backgroundColor: colors.background, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  pendingBody: { flex: 1, minWidth: 0 },
  pendingTitle: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.textPrimary },
  pendingSub: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  pendingSeconds: { fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.danger },
  undoBtn: {
    height: 44, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: 14,
  },
  undoBtnText: { fontSize: 14, fontWeight: '600', color: colors.primary },
  secondaryPressed: { backgroundColor: colors.background },
  waitBox: { borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.2)', backgroundColor: colors.warningSoft, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: spacing.sm },
  waitBoxText: { fontSize: 13, color: colors.warning },
  selectedText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  footerRow: { flexDirection: 'row', gap: spacing.sm },
  clearBtn: {
    width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white,
  },
  footerWide: { height: 48, flex: 1, minWidth: 0, borderRadius: radius.md, paddingHorizontal: spacing.sm },
  footerRefuse: { height: 48, flexShrink: 0, borderRadius: radius.md, paddingHorizontal: 14 },
  footerSelectionText: { fontSize: 15 },
});
