import { View } from '@/components/themed';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Button, Card } from '@/components/ui';
import { OrderBadge } from '@/components/StatusBadge';
import { colors, fontSize, radius, spacing } from '@/theme';
import { useT } from '@/lib/i18n';
import { dateDM, displayOrderNumber, elapsed, hallSuffix, orderItemDisplayName, timeHM } from '@/utils/format';
import type { KitchenTab } from '@/services/api/kitchen';
import type { Order, OrderItemStatus, OrderSetComponent, OrderStatus } from '@/types';
import { HandTargetIdentity } from '@/features/hand-control/targets';

/** Порог «долгого» ожидания, после которого таймер краснеет (сек). */
const SLOW_AFTER = 20 * 60;

const FINAL_ITEM_STATUSES: OrderItemStatus[] = ['rejected', 'cancelled', 'ready', 'served'];
const QR_ORDER_COMMENT = 'Заказ из QR-меню';

export type KitchenBatchIds = {
  itemIds: string[];
  setComponentIds: string[];
  partial?: { itemId: string; quantity: number }[];
};

function kitchenCardBadgeStatus(order: Order, tab: KitchenTab): OrderStatus {
  if (tab === 'cancelled' || tab === 'rejected') return tab;
  if (tab !== 'ready' || order.status === 'paid') return order.status;
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  if (activeItems.length === 0) return order.status;
  if (activeItems.every((item) => item.status === 'served')) return 'served';
  if (activeItems.every((item) => item.status === 'ready' || item.status === 'served')) return 'ready';
  return order.status;
}

/** PWA lib/format tableLabel: своё имя стола или «Стол N». */
function tableLabel(table: { name?: string | null; number: number }) {
  return table.name || `Стол ${table.number}`;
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

/** Карточка заказа кухни/бара — порт PWA features/kitchen/KitchenOrderCard. */
export function KitchenOrderCard({
  order,
  tab,
  now,
  submitting,
  readOnly = false,
  pendingTypes,
  pendingPartial,
  onAccept,
  onBatch,
}: {
  order: Order;
  tab: KitchenTab;
  now: number;
  submitting: boolean;
  readOnly?: boolean;
  /** Блюда заказа с отложенным (ещё не подтверждённым) действием. */
  pendingTypes: ReadonlyMap<string, 'reject' | 'ready'>;
  /** Количество в частичных действиях, ещё находящихся в окне отмены. */
  pendingPartial: { itemId: string; quantity: number }[];
  onAccept: () => void;
  onBatch: (type: 'reject' | 'ready', ids: KitchenBatchIds) => void;
}) {
  const t = useT();
  const waitSec = Math.floor((now - new Date(order.createdAt).getTime()) / 1000);
  const slow = waitSec > SLOW_AFTER && (tab === 'new' || tab === 'in_work');
  const badgeStatus = kitchenCardBadgeStatus(order, tab);
  const historyAt = order.stationHistoryAt ?? order.createdAt;
  const qrOrder = isQrOrder(order);
  const deliveryOrder = order.source === 'delivery' || order.source === 'pickup';
  const visibleOrderComment = kitchenOrderComment(order.comment, qrOrder);
  // Частичный отказ/ожидание решения — только если отказ есть среди позиций ЭТОЙ станции.
  const stationRejected = order.items.some((it) => it.status === 'rejected');
  const waitingDecision = order.requiresWaiterDecision && stationRejected;
  const canSelect = !readOnly && (tab === 'new' || tab === 'in_work') && !waitingDecision;

  // «С собой»: если все живые позиции навынос — бейдж на весь заказ, иначе помечаем точечно.
  const liveItems = order.items.filter((it) => it.status !== 'rejected' && it.status !== 'cancelled');
  const allTakeaway = liveItems.length > 0 && liveItems.every((it) => it.takeaway);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Сколько штук обработать у выбранной позиции (по умолчанию — всё количество).
  const [actionQtys, setActionQtys] = useState<Record<string, number>>({});
  // Свёрнутые сеты (по id позиции-сета): по умолчанию состав раскрыт.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const pendingQuantityById = new Map(pendingPartial.map((item) => [item.itemId, item.quantity]));
  const pendingSignature = [...pendingTypes].map(([id, type]) => `${id}:${type}`).sort().join(',');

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

  // Все ещё «живые» позиции станции (для действий по всему заказу).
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

  const selectionMode = selected.size > 0;
  // Clock ticks do not change the action; order/selection/quantity updates do.
  const handIdentity = JSON.stringify([order, tab, submitting, readOnly, [...selected].sort(), actionQtys,
    [...collapsed].sort(), pendingSignature, pendingPartial]);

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

  /** Заголовок позиции: количество, название, модификаторы, исключения, комментарий, «с собой». */
  const itemHeader = (it: Order['items'][number], lineStyle: StyleProp<TextStyle>) => {
    const itemComment = kitchenItemComment(it.comment, qrOrder);
    // PWA KitchenOrderCard: block lines for modifiers and exclusions sit right under the name; the inline
    // « · comment» and the «с собой» pill follow them, so with extras they move below the last extra line.
    const hasExtras = !!it.modifierSelections?.length || !!it.excludedIngredientNames?.length;
    const commentText = itemComment ? <Text style={styles.itemCommentInline}>{hasExtras ? '· ' : ' · '}{itemComment}</Text> : null;
    const takeaway = it.takeaway && !allTakeaway ? (
      <View style={styles.takeawayPill}>
        <TakeawayIcon color={colors.primary} />
        <Text style={styles.pillText} translate>с собой</Text>
      </View>
    ) : null;
    return (
      <View style={styles.headerBlock}>
        <View style={styles.headerLine}>
          <Text style={[styles.itemText, lineStyle]}>
            <Text style={styles.itemQty}>{it.quantity}×</Text> {orderItemDisplayName(it)}
            {hasExtras ? null : commentText}
          </Text>
          {hasExtras ? null : takeaway}
        </View>
        {it.modifierSelections?.map((option) => {
          const replaces = (option as { replacesIngredientName?: string | null }).replacesIngredientName;
          return (
            <Text key={option.optionId} style={[styles.modifierLine, lineStyle, styles.modifierTone]}>
              {replaces ? `${replaces} → ${option.name}` : `+ ${option.name} ×${option.quantity}`}
            </Text>
          );
        })}
        {it.excludedIngredientNames?.map((name) => (
          <Text key={name} style={[styles.modifierLine, lineStyle, styles.exclusionTone]}>{t('Без')} {name}</Text>
        ))}
        {hasExtras && (commentText || takeaway) ? <View style={styles.headerLine}>
          {commentText ? <Text style={[styles.itemText, lineStyle]}>{commentText}</Text> : null}
          {takeaway}
        </View> : null}
      </View>
    );
  };

  // Единая строка позиции — и для обычных блюд, и для блюд внутри сета.
  const renderLine = (id: string, status: OrderItemStatus, content: (lineStyle: StyleProp<TextStyle>) => React.ReactNode) => {
    const selectable = isSelectable(status, id);
    const pendingType = pendingTypes.get(id);
    const pending = pendingType !== undefined;
    const pendingQuantity = pendingQuantityById.get(id);
    const pendingPartially = pending && pendingQuantity !== undefined;
    const cancelled = status === 'cancelled';
    const rejected = status === 'rejected' || cancelled || (pending && !pendingPartially && pendingType === 'reject');
    const isReady = status === 'ready' || status === 'served' || (pending && !pendingPartially && pendingType === 'ready');
    // Заказ уже в работе, а позиция всё ещё «new» — её добавили/заменили при редактировании.
    const isFresh = tab === 'in_work' && status === 'new' && !pending;
    const checked = selected.has(id);
    const lineStyle = rejected ? styles.itemRejected : isReady ? styles.itemDone : isFresh ? styles.itemFresh : null;
    const body = (
      <>
        {selectable && selectionMode ? <Checkbox checked={checked} /> : null}
        <View style={styles.lineContent}>{content(lineStyle)}</View>
        {isFresh ? <View style={styles.freshBadge}><Text style={styles.freshBadgeText} translate>Новое</Text></View> : null}
        {isReady ? <Text style={styles.itemFlagDone} translate>✓ {status === 'served' ? 'Подано гостям' : 'Готово'}</Text> : null}
        {rejected ? <Text style={styles.itemFlagRej} translate>{cancelled ? 'Отменено' : 'Отказ'}</Text> : null}
        {pendingPartially ? (
          <Text style={[styles.itemFlagPartial, { color: pendingType === 'ready' ? colors.green600 : colors.danger }]}>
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
        style={({ pressed }) => [styles.itemRow, pressed && styles.itemRowPressed]}
      >
        {body}
      </FastPressable>
    ) : (
      <View style={styles.itemRow}>{body}</View>
    );
  };

  const historyTab = tab === 'cancelled' || tab === 'rejected';

  return (
    <HandTargetIdentity value={handIdentity}>
      <Card style={styles.card}>
        {/* Шапка карточки */}
        <View style={styles.cardHead}>
          <View style={styles.headLeft}>
            <Text style={styles.orderNumber}>{displayOrderNumber(order.orderNumber)}</Text>
            {deliveryOrder ? (
              <Text style={styles.tableText}>
                {order.externalOrderId ? `${t('Внешний заказ')} ${order.externalOrderId}` : order.pickupTime ? `${t('К')} ${order.pickupTime}` : null}
              </Text>
            ) : (
              <Text style={styles.tableText} translate>{tableLabel(order.table)}{hallSuffix(order.table)}</Text>
            )}
            {qrOrder ? (
              <View style={styles.qrBadge}><Text style={styles.qrBadgeText} translate>{QR_ORDER_COMMENT}</Text></View>
            ) : null}
          </View>
          <View style={styles.headRight}>
            <Text style={styles.time}>
              {tab === 'new' || tab === 'in_work' ? timeHM(order.createdAt) : `${dateDM(historyAt)} ${timeHM(historyAt)}`}
            </Text>
            {tab === 'new' || tab === 'in_work' ? (
              <Text style={[styles.elapsed, slow && { color: colors.danger }]}>{elapsed(order.createdAt, now)}</Text>
            ) : (
              <View style={{ marginTop: 2 }}><OrderBadge status={badgeStatus} source={order.source} /></View>
            )}
          </View>
        </View>

        {order.waiter ? <Text style={styles.waiter} translate>Официант: {order.waiter.name}</Text> : null}

        {allTakeaway || deliveryOrder ? (
          <View style={styles.badgeRow}>
            {allTakeaway ? (
              <View style={[styles.badge, { backgroundColor: colors.primarySoft }]}>
                <TakeawayIcon color={colors.primary} />
                <Text style={[styles.badgeText, { color: colors.primary }]} translate>Весь заказ с собой</Text>
              </View>
            ) : null}
            {deliveryOrder ? (
              <View style={[styles.badge, { backgroundColor: colors.warningSoft }]}>
                <DeliveryIcon color={colors.warning} />
                <Text style={[styles.badgeText, { color: colors.warning }]} translate>{order.source === 'pickup' ? 'Самовывоз' : 'Доставка'}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {stationRejected && (tab === 'new' || tab === 'in_work') ? (
          <View style={styles.badgeRow}>
            <View style={[styles.badge, { backgroundColor: colors.dangerSoft }]}>
              <Text style={[styles.badgeText, styles.badgeMedium, { color: colors.danger }]} translate>Частичный отказ</Text>
            </View>
            {waitingDecision ? (
              <View style={[styles.badge, { backgroundColor: colors.warningSoft }]}>
                <Text style={[styles.badgeText, styles.badgeMedium, { color: colors.warning }]} translate>Ожидает решения официанта</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Позиции */}
        <View style={styles.items}>
          {order.items.map((it) => {
            const historyReason = historyTab && it.rejectReason;
            const setParts = it.setComponents ?? [];
            if (setParts.length === 0) {
              // Степпер количества применяется и к «Отказать», и к «Готово».
              const showStepper = tab !== 'ready' && selected.has(it.id) && it.quantity > 1 && isSelectable(it.status, it.id);
              const actionQty = actionQtys[it.id] ?? it.quantity;
              return (
                <View key={it.id}>
                  {renderLine(it.id, it.status, (lineStyle) => itemHeader(it, lineStyle))}
                  {historyReason ? <Text style={styles.itemReason}>{t('Причина')}: {historyReason}</Text> : null}
                  {showStepper ? (
                    <View style={styles.stepperRow}>
                      <Text style={styles.stepperLabel} translate>Количество:</Text>
                      <QtyStepper value={actionQty} min={1} max={it.quantity}
                        onChange={(v) => setActionQtys((prev) => ({ ...prev, [it.id]: v }))} />
                      <Text style={styles.stepperMuted}>{t('из')} {it.quantity}</Text>
                    </View>
                  ) : null}
                </View>
              );
            }

            // Сет: заголовок выбирается целиком (вся начинка), рядом — стрелка раскрытия/сворачивания.
            const setSelectableIds = setParts
              .filter((sc) => sc.action !== 'removed' && isSelectable(sc.status, sc.id))
              .map((sc) => sc.id);
            const setSelectable = canSelect && setSelectableIds.length > 0;
            const setAllSelected = setSelectableIds.length > 0 && setSelectableIds.every((id) => selected.has(id));
            const setSomeSelected = setSelectableIds.some((id) => selected.has(id));
            const isCollapsed = collapsed.has(it.id);
            const header = <View style={styles.lineContent}>{itemHeader(it, null)}</View>;
            return (
              <View key={it.id}>
                <View style={styles.setHeadRow}>
                  {setSelectable ? (
                    <FastPressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: setAllSelected ? true : setSomeSelected ? 'mixed' : false }}
                      onPress={() => toggleSet(setSelectableIds, setAllSelected)}
                      style={({ pressed }) => [styles.setHeadPress, pressed && styles.itemRowPressed]}
                    >
                      {selectionMode ? <Checkbox checked={setAllSelected} mixed={!setAllSelected && setSomeSelected} /> : null}
                      {header}
                    </FastPressable>
                  ) : (
                    <View style={styles.setHeadPress}>{header}</View>
                  )}
                  <FastPressable
                    onPress={() => toggleCollapsed(it.id)}
                    accessibilityRole="button"
                    accessibilityLabel={isCollapsed ? 'Раскрыть состав' : 'Свернуть состав'}
                    accessibilityState={{ expanded: !isCollapsed }}
                    hitSlop={8}
                    style={styles.collapseBtn}
                  >
                    <View style={isCollapsed ? undefined : styles.rotated}>
                      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                        <Path d="m6 15 6-6 6 6" stroke={colors.textMuted} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                      </Svg>
                    </View>
                  </FastPressable>
                </View>
                {!isCollapsed ? (
                  <View style={styles.setComponents}>
                    {setParts.map((sc) => sc.action === 'removed' ? (
                      <View key={sc.id} style={styles.removedRow}>
                        <Text style={styles.removedName}>{sc.originalNameSnapshot}</Text>
                        <Text style={styles.removedNote} translate>— убрали</Text>
                      </View>
                    ) : (
                      <View key={sc.id}>
                        {renderLine(sc.id, sc.status, (lineStyle) => componentLabel(sc, lineStyle))}
                        {historyTab && sc.rejectReason ? <Text style={styles.itemReason}>{t('Причина')}: {sc.rejectReason}</Text> : null}
                      </View>
                    ))}
                  </View>
                ) : null}
                {historyReason ? <Text style={styles.itemReason}>{t('Причина')}: {historyReason}</Text> : null}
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

        {/* Выбраны блюда → действия по выбранным; ничего не выбрано → по всему заказу. */}
        {canSelect && selectionMode ? (
          <>
            <View style={styles.actionsTop}>
              <Text style={styles.selectedText} translate>Выбрано: {selected.size}</Text>
              <View style={styles.actionsBtns}>
                <FastPressable style={[styles.selectionButton, { backgroundColor: colors.danger }]} onPress={() => runBatch('reject')}>
                  <Text style={styles.selectionButtonText} translate>Отказать выбранные</Text>
                </FastPressable>
                {tab === 'in_work' ? (
                  <FastPressable style={[styles.selectionButton, { backgroundColor: colors.primary }]} onPress={() => runBatch('ready')}>
                    <Text style={styles.selectionButtonText} translate>Готово выбранные</Text>
                  </FastPressable>
                ) : null}
              </View>
            </View>
            <FastPressable onPress={clearSelection} style={styles.clearSelection} hitSlop={6}>
              <Text style={styles.clearSelectionText} translate>Снять выбор</Text>
            </FastPressable>
          </>
        ) : canSelect ? (
          <View style={styles.actions}>
            <Button title="Отменить заказ" variant="danger" size="md" fontWeight="600" style={styles.flex}
              disabled={submitting} onPress={() => runWhole('reject')} />
            {tab === 'new' ? (
              <Button title="Принять в работу" size="md" fontWeight="600" style={styles.flex} loading={submitting} onPress={onAccept} />
            ) : (
              <Button title="Готово" size="md" fontWeight="600" style={styles.flex} disabled={submitting} onPress={() => runWhole('ready')} />
            )}
          </View>
        ) : null}
      </Card>
    </HandTargetIdentity>
  );
}

function Checkbox({ checked, mixed = false }: { checked: boolean; mixed?: boolean }) {
  const on = checked || mixed;
  return (
    <View style={[styles.checkbox, on && styles.checkboxOn]}>
      {checked ? (
        <Svg width={13} height={10} viewBox="0 0 13 10" fill="none">
          <Path d="M1.5 5.1 4.8 8.2 11.5 1.5" stroke={colors.white} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : mixed ? (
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
  return (
    <View style={styles.stepper}>
      <FastPressable accessibilityLabel="Меньше" disabled={value <= min} onPress={() => onChange(clamp(value - 1))}
        style={[styles.stepperBtn, value <= min && styles.disabled]}>
        <Svg width={13} height={13} viewBox="0 0 14 14" fill="none"><Path d="M3 7h8" stroke={colors.textSecondary} strokeWidth={2} strokeLinecap="round" /></Svg>
      </FastPressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <FastPressable accessibilityLabel="Больше" disabled={value >= max} onPress={() => onChange(clamp(value + 1))}
        style={[styles.stepperBtn, value >= max && styles.disabled]}>
        <Svg width={13} height={13} viewBox="0 0 14 14" fill="none"><Path d="M7 3v8M3 7h8" stroke={colors.textSecondary} strokeWidth={2} strokeLinecap="round" /></Svg>
      </FastPressable>
    </View>
  );
}

/** Иконка пакета — метка «с собой» (навынос). */
function TakeawayIcon({ color }: { color: string }) {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
      <Path d="M6 2 4 6v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6l-2-4Z" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M4 6h16M16 10a4 4 0 0 1-8 0" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Иконка доставки для бейджа внешнего онлайн-заказа. */
function DeliveryIcon({ color }: { color: string }) {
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

const styles = StyleSheet.create({
  card: { gap: 0 },
  flex: { flex: 1 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  headLeft: { minWidth: 0, flexShrink: 1 },
  headRight: { alignItems: 'flex-end' },
  // Keep PWA line boxes when Android measures a single line without font padding.
  orderNumber: { fontSize: fontSize.lg, lineHeight: 22.5, minHeight: 22.5, fontWeight: '700', color: colors.textPrimary },
  tableText: { marginTop: 4, fontSize: 13, minHeight: 18.2, color: colors.textMuted },
  waiter: { marginTop: 2, fontSize: 13, minHeight: 18.2, color: colors.textMuted },
  time: { fontSize: 13, minHeight: 18.2, color: colors.textMuted },
  elapsed: { fontSize: 15, minHeight: 21, fontWeight: '600', color: colors.textSecondary },
  qrBadge: { alignSelf: 'flex-start', marginTop: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.warningSoft, paddingHorizontal: 10, paddingVertical: 4 },
  qrBadgeText: { fontSize: 12, fontWeight: '500', color: colors.warning },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  badgeMedium: { fontWeight: '500' },

  items: { gap: spacing.md, marginTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm },
  itemRowPressed: { backgroundColor: colors.primaryFaint },
  lineContent: { flex: 1, minWidth: 0 },
  headerBlock: { minWidth: 0 },
  headerLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  itemText: { flexShrink: 1, fontSize: 15, lineHeight: 21, minHeight: 21, color: colors.textPrimary },
  itemQty: { fontWeight: '600' },
  itemCommentInline: { color: colors.warning, fontWeight: '500' },
  modifierLine: { fontSize: fontSize.sm, lineHeight: 20 },
  modifierTone: { color: colors.primary },
  exclusionTone: { color: colors.warning },
  takeawayPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, backgroundColor: colors.primarySoft, paddingHorizontal: 6, paddingVertical: 2 },
  pillText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  componentText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  itemRejected: { color: colors.danger, textDecorationLine: 'line-through' },
  itemDone: { color: colors.textMuted },
  itemFresh: { color: colors.primary, fontWeight: '600' },
  freshBadge: { borderRadius: 999, backgroundColor: colors.primarySoft, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  freshBadgeText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  itemFlagDone: { fontSize: 13, fontWeight: '700', color: colors.green600 },
  itemFlagRej: { fontSize: 13, fontWeight: '700', color: colors.danger },
  itemFlagPartial: { fontSize: 12, fontWeight: '600' },
  itemReason: { marginTop: 4, fontSize: fontSize.sm, color: colors.textMuted },
  setHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  setHeadPress: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm },
  collapseBtn: { width: 28, height: 28, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  rotated: { transform: [{ rotate: '180deg' }] },
  setComponents: { marginTop: 6, paddingLeft: spacing.md, gap: 6 },
  removedRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  removedName: { fontSize: 14, fontWeight: '500', color: colors.danger, textDecorationLine: 'line-through' },
  removedNote: { fontSize: 12, fontWeight: '500', color: colors.danger },
  replacedRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  replacedOld: { color: colors.textMuted, textDecorationLine: 'line-through' },
  replacedArrow: { fontWeight: '600', color: colors.textMuted },
  replacedNew: { fontWeight: '600', color: colors.primary },
  checkbox: { width: 24, height: 24, borderRadius: 7, borderWidth: 1, borderColor: colors.slate300, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 6, paddingLeft: 36 },
  stepperLabel: { fontSize: 13, color: colors.textSecondary },
  stepperMuted: { fontSize: 13, color: colors.textMuted },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepperBtn: { width: 28, height: 28, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  stepperValue: { minWidth: 24, textAlign: 'center', fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  comment: { marginTop: 10, overflow: 'hidden', borderRadius: radius.sm, backgroundColor: colors.warningSoft, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13, minHeight: 30.2, color: colors.warning },
  waitBox: { marginTop: spacing.md, borderWidth: 1, borderColor: 'rgba(245,158,11,0.2)', backgroundColor: colors.warningSoft, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 6 },
  waitBoxText: { fontSize: 13, color: colors.warning },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  actionsTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, gap: spacing.sm },
  selectedText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  actionsBtns: { flexDirection: 'row', gap: 6, marginLeft: 'auto' },
  selectionButton: { height: 32, paddingHorizontal: 10, borderRadius: radius.sm, justifyContent: 'center', alignItems: 'center' },
  selectionButtonText: { fontSize: 13, fontWeight: '600', color: colors.white },
  clearSelection: { alignSelf: 'flex-start', marginTop: spacing.sm },
  clearSelectionText: { fontSize: 12, fontWeight: '500', color: colors.primary },
});
