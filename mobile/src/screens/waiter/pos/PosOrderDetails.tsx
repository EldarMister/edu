import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { posLayout, usePos } from '@/theme/pos';
import type { OrderItem } from '@/types';
import { money, orderItemDisplayName } from '@/utils/format';
import { SplitBillMenu } from '../SplitBillMenu';
import { itemStatusText, safeComment, setComponentLabel, type DetailApi } from '../OrderDetailScreen';
import { detailTiles, paddedCells, type DetailTile, type PosAction } from './posModel';
import { PosHead, PosPanel, PosRow, Tile, TileBlock } from './PosParts';

/**
 * Everything that can be done with a sent order, as tiles (PWA OrderPanel `pos`). Dishes are picked in the list on the
 * left; with none picked the tiles act on the whole order.
 */
export function PosOrderDetails({ detail, itemIds, onSelectItems, actions }: {
  detail: DetailApi;
  itemIds: string[];
  onSelectItems: (ids: string[]) => void;
  actions: PosAction[];
}) {
  const t = useT();
  const c = usePos();
  const { order, busy, closed, actionable, fixedComposition, splitModes } = detail;
  if (detail.decision) return <PosPanel style={styles.decision}>{detail.decision}</PosPanel>;

  const picked = order.items.filter((item) => itemIds.includes(item.id));
  const chosen = actionable.filter((item) => itemIds.includes(item.id));
  const bill = actions.find(({ key }) => key === 'precheck');
  const run: Record<DetailTile['key'], () => void> = {
    takeaway: () => {
      if (closed) { detail.runItems('status', chosen); return; }
      const all = chosen.every((item) => item.takeaway);
      detail.setTakeaway(chosen.filter((item) => !!item.takeaway === all), !all);
    },
    pack: () => detail.runItems('pack', chosen),
    refund: () => detail.runItems('refund', chosen),
    cancel: () => detail.runItems('cancel', chosen),
    move: () => detail.runItems('move', chosen),
    all: () => onSelectItems(actionable.map((item) => item.id)),
    none: () => onSelectItems([]),
  };
  const tile = (key: string, label: string, onPress: () => void, { disabled, kind }: { disabled?: boolean; kind?: 'accent' | 'red' } = {}) =>
    <Tile key={key} grow square kind={kind} minHeight={0} lines={3} disabled={disabled || busy} onPress={onPress} style={styles.act} textStyle={styles.actText}>{label}</Tile>;
  const tiles = picked.length
    ? detailTiles({ chosen, actionable: actionable.length, closed, offsite: detail.offsite, canPack: detail.canPack, canMove: detail.canMove,
      fixedComposition, cancelPending: chosen.some((item) => detail.pending(item.id) === 'cancel') })
      .map(({ key, label, disabled, kind }) => tile(key, label, run[key], { disabled, kind }))
    : [
      ...actions.filter(({ key }) => key !== 'precheck').map((action) => tile(action.key, action.label, action.onPress,
        { disabled: action.disabled, kind: action.key === 'cancel' ? 'red' : action.active ? 'accent' : undefined })),
      ...(splitModes.length ? [<View key="split" style={styles.split}>
        <SplitBillMenu availableModes={splitModes} disabled={busy} onSelect={detail.split}
          buttonStyle={[styles.splitButton, { backgroundColor: c.tile }]}
          trigger={() => <Text translate style={[styles.actText, styles.splitText, { color: c.ink }]}>Разделить счёт</Text>} />
      </View>] : []),
    ];
  const empty = paddedCells(tiles.length, 6, 3);
  const facts = picked.length ? picked.length === 1 ? itemFacts(picked[0], detail, t) : [] : orderFacts(detail, t);
  const head = picked.length === 1 ? `${orderItemDisplayName(picked[0])} ×${picked[0].quantity} · ${money(picked[0].finalPrice)}`
    : picked.length ? `${t('Выбрано блюд')}: ${picked.length} · ${money(picked.reduce((sum, item) => sum + Number(item.finalPrice), 0))}`
      : t('Действия с заказом');

  return <>
    <View style={styles.side}>
      <PosHead>{head}</PosHead>
      {facts.length ? <ScrollView style={[styles.facts, { backgroundColor: c.dark }]} contentContainerStyle={styles.factsBody}>
        {facts.map((fact) => <Text key={fact} selectable style={[styles.fact, { color: c.soft }]}>{fact}</Text>)}
      </ScrollView> : null}
      <TileBlock columns={3}>
        {tiles}
        {Array.from({ length: empty }, (_, index) => <Tile key={`empty-${index}`} grow square minHeight={0} />)}
      </TileBlock>
    </View>
    <PosRow>
      {bill ? <Tile action disabled={bill.disabled} onPress={bill.onPress}>{bill.label}</Tile> : null}
      {detail.step}
    </PosRow>
  </>;
}

/** What is known about one picked dish. */
function itemFacts(item: OrderItem, detail: DetailApi, t: (text: string) => string) {
  const requested = detail.pending(item.id);
  const comment = safeComment(item.comment);
  return [
    t(itemStatusText(item.status)),
    requested ? t(requested === 'status' ? 'Смена статуса запрошена' : 'Отмена запрошена') : '',
    item.packed ? t('Упаковано') : '',
    ...(item.setComponents ?? []).map((part) => {
      const { original, final } = setComponentLabel(part);
      return `${final ? `${original} → ${final}` : original}${part.quantity > 1 ? ` ×${part.quantity}` : ''} · ${t(itemStatusText(part.status))}`;
    }),
    comment ?? '',
    item.rejectReason && (item.status === 'rejected' || item.status === 'cancelled')
      ? `${t(item.status === 'rejected' ? 'Отказ' : 'Причина')}: ${item.rejectReason}` : '',
  ].filter(Boolean);
}

function orderFacts({ order, unclaimedQr, offsite, closed, actionable, fixedComposition }: DetailApi, t: (text: string) => string) {
  return [
    unclaimedQr ? t('Этот QR-заказ видят все официанты. Нажмите «Взять заказ», чтобы закрепить его за собой.') : '',
    offsite ? [order.deliveryAddress || order.pickupTime, order.deliveryCustomerName, order.deliveryCustomerPhone].filter(Boolean).join(' · ') : '',
    Number(order.deliveryFee) > 0 ? `${t('Доставка')}: ${money(order.deliveryFee ?? 0)}` : '',
    ...(order.packagingCharges ?? []).map((line) => `${t('Упаковка')}: ${line.name} × ${Number(line.quantity)} · ${money(line.amount)}`),
    closed && !unclaimedQr ? t('Заказ оплачен. Выберите блюда слева, чтобы упаковать их, отправить заявку на смену статуса или возврат.')
      : actionable.length ? t(fixedComposition
        ? 'Выберите блюда слева, чтобы упаковать их. Состав заказа Atlas меняют в Atlas, отменить можно весь заказ.'
        : offsite ? 'Выберите блюда слева, чтобы упаковать или отменить их.'
        : 'Выберите блюда слева, чтобы упаковать их, отменить или отметить «С собой».') : '',
  ].filter(Boolean);
}

const styles = StyleSheet.create({
  decision: { paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  side: { flex: 1, minHeight: 0, gap: posLayout.joined },
  facts: { flexGrow: 0, flexShrink: 1, maxHeight: '30%' },
  factsBody: { gap: 2, paddingVertical: 8, paddingHorizontal: 14 },
  fact: { fontSize: 14, lineHeight: 20 },
  act: { paddingHorizontal: 16 },
  actText: { fontSize: 18, lineHeight: 22 },
  split: { flex: 1, minWidth: 0 },
  splitButton: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  splitText: { fontWeight: '500', textAlign: 'center' },
});
