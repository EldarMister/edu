// Port of PWA features/admin/pages/apps/AtlasOrders.tsx (+ atlas.css): delivery orders of the «Atlas» cabinet.
import React, { useEffect, useState, type ReactNode } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button, Toggle } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { displayOrderNumber, money } from '@/utils/format';
import {
  atlasAgo, atlasOpensLabel, atlasPaymentText, useAtlasMutations, useAtlasOrderAction, useAtlasOrders, useAtlasRestaurant,
  type AtlasOrder, type AtlasOrderAction, type AtlasOrderStatus, type AtlasPeriod, type AtlasStatus,
} from '@/services/api/atlas';
import { AdminLoadingSkeleton } from '../AdminLoadingSkeleton';
import { RecordCard, RecordMetric, useRecordCards } from '../RecordCards';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { AtlasChip, AtlasLoadError, AtlasNote, AtlasPeriods, AtlasStatusChip, AutoGrid, atlasText } from './atlasUi';

/** Статус заказа EDU POS на кухне — словами для менеджера. */
const KITCHEN_LABEL: Record<string, string> = {
  sent_to_kitchen: 'отправлен на кухню',
  accepted_by_kitchen: 'принят кухней',
  cooking: 'готовится',
  ready: 'готов',
  picked_up: 'забран с кухни',
  served: 'выдан',
  waiting_payment: 'ждёт оплаты',
  paid: 'оплачен',
  rejected: 'кухня отказала',
  partially_rejected: 'кухня отказала частично',
  cancelled: 'отменён',
};

const COURIER_LABEL: Record<string, string> = {
  SEARCHING: 'ищем курьера',
  ASSIGNED: 'курьер едет в кафе',
  ARRIVED: 'курьер в кафе',
  IN_PROGRESS: 'курьер везёт заказ',
  COMPLETED: 'заказ доставлен',
  CANCELLED: 'доставка отменена',
  NO_DRIVER: 'курьер не найден',
};

const CANCEL_REASONS = ['Нет ингредиентов', 'Кухня перегружена', 'Кафе закрывается'];
/** Причина только для доставки: у самовывоза адреса нет. */
const DELIVERY_CANCEL_REASON = 'Не доставляем по этому адресу';
const COOKING: AtlasOrderStatus[] = ['CONFIRMED', 'PREPARING'];
const IN_WORK: AtlasOrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY', 'DELIVERING'];

/** Текущее время, обновляется раз в полминуты: по нему считается «5 мин назад». */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayClock = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const call = (phone: string) => { void Linking.openURL(`tel:${phone}`).catch(() => undefined); };

/**
 * «Заказы»: заказы доставки Atlas. Менеджер принимает новый заказ и задаёт время приготовления
 * или отказывает; принятый заказ уходит на кухню EDU POS, готовность возвращается в Atlas сама.
 */
export function AtlasOrders({ status }: { status: AtlasStatus }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('orders');
  const notify = useQrNotify();
  const [period, setPeriod] = useState<AtlasPeriod>('day');
  const orders = useAtlasOrders(period);
  const restaurant = useAtlasRestaurant();
  const { setOpen } = useAtlasMutations();
  const now = useNow();
  const [cancelling, setCancelling] = useState<AtlasOrder | null>(null);
  const cards = useRecordCards();

  const list = orders.data ?? [];
  const fresh = list.filter((order) => order.status === 'PLACED').reverse();
  const working = list.filter((order) => IN_WORK.includes(order.status)).reverse();
  const finished = list.filter((order) => order.status === 'COMPLETED' || order.status === 'CANCELLED');
  const defaultPrep = status.defaultPrepMinutes ?? 20;
  const card = (order: AtlasOrder) => (
    <OrderCard key={order.id} order={order} now={now} editable={editable} defaultPrep={defaultPrep} onCancel={setCancelling} />
  );
  const open = restaurant.data?.isOpen;
  function toggleOpen(isOpen: boolean) {
    setOpen.mutate(isOpen, {
      onSuccess: () => notify.success(t(isOpen ? 'Кафе принимает заказы в Atlas' : 'Приём заказов в Atlas остановлен')),
      onError: notify.error,
    });
  }
  const hours = restaurant.data?.hours;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.bar}>
        <AtlasPeriods value={period} onChange={setPeriod} />
        {restaurant.data ? (
          <View style={styles.open}>
            <Toggle checked={!!open} disabled={!editable || setOpen.isPending} accessibilityLabel={t('Принимаем заказы в Atlas')}
              onChange={toggleOpen} />
            <Text style={atlasText.body} onPress={!editable || setOpen.isPending ? undefined : () => toggleOpen(!open)} translate>
              {open ? 'Принимаем заказы в Atlas' : 'Приём заказов в Atlas остановлен'}
            </Text>
          </View>
        ) : null}
      </View>

      {restaurant.data && !restaurant.data.published ? (
        <AtlasNote tone="warning">{t('Кафе пока не показано клиентам в приложении Atlas. Публикацию включает оператор Atlas.')}</AtlasNote>
      ) : null}
      {open && hours && !hours.openNow ? (
        <AtlasNote tone="warning">
          {t('Сейчас кафе закрыто по времени работы — заказы из Atlas не приходят.')}
          {hours.opensAt ? ` ${t('Откроется')} ${atlasOpensLabel(hours.opensAt, t)}.` : ''}
          {` ${t('Время работы меняется в кабинете кафе Atlas: «Настройки» → «Время работы».')}`}
        </AtlasNote>
      ) : null}
      {status.orders?.error ? <AtlasNote tone="danger" alert>{`${t('Заказы не обновляются')}: ${status.orders.error}`}</AtlasNote> : null}
      {status.autoAccept ? (
        <AtlasNote>{t('Автоприём включён: новые заказы сразу уходят на кухню. Заказы с переводом по QR ждут, пока вы подтвердите оплату.')}</AtlasNote>
      ) : null}

      {orders.isError ? (
        <AtlasLoadError error={orders.error} onRetry={() => void orders.refetch()} />
      ) : !orders.data ? (
        <AdminLoadingSkeleton />
      ) : (
        <>
          <Group title={t('Новые')} count={fresh.length} empty={t('Новых заказов нет. Заказ появится здесь, как только клиент оформит его в Atlas.')}>
            {fresh.map(card)}
          </Group>
          <Group title={t('В работе')} count={working.length} empty={t('Сейчас нет заказов в работе.')}>
            {working.map(card)}
          </Group>
          <View>
            <GroupTitle title={t('Завершённые')} count={finished.length} />
            {finished.length === 0 ? <View style={styles.empty}><Text style={styles.emptyText} translate>За этот период завершённых заказов нет.</Text></View>
              : cards ? <FinishedCards orders={finished} /> : <FinishedTable orders={finished} />}
          </View>
        </>
      )}

      {cancelling ? <CancelDialog order={cancelling} onClose={() => setCancelling(null)} /> : null}
    </ScrollView>
  );
}

function GroupTitle({ title, count }: { title: string; count: number }) {
  return (
    <View style={styles.groupTitle}>
      <Text accessibilityRole="header" style={styles.groupTitleText}>{title}</Text>
      <Text style={styles.groupCount}>{count}</Text>
    </View>
  );
}

function Group({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <View>
      <GroupTitle title={title} count={count} />
      {count === 0 ? <View style={styles.empty}><Text style={styles.emptyText}>{empty}</Text></View> : <AutoGrid min={340} gap={12}>{children}</AutoGrid>}
    </View>
  );
}

const itemsText = (order: AtlasOrder) => order.items.map((item) => `${item.name} ×${item.quantity}`).join(', ');

/** On a phone the finished orders are blocks, as the RN admin shows wide tables (RecordCards). */
function FinishedCards({ orders }: { orders: AtlasOrder[] }) {
  const t = useT();
  return (
    <View style={styles.tableWrap}>
      {orders.map((order, index) => (
        <RecordCard key={order.id} first={index === 0} title={order.number} trailing={<AtlasStatusChip status={order.status} />}>
          <RecordMetric label="Оформлен" value={dayClock(order.placedAt)} />
          <RecordMetric label="Тип" value={t(order.fulfillment === 'DELIVERY' ? 'Доставка' : 'Самовывоз')} />
          <RecordMetric label="Клиент" value={order.customerName || order.customerPhone || '—'} />
          <RecordMetric label="Блюда" value={money(order.subtotal)} />
          <RecordMetric label="Состав" value={itemsText(order)} wide />
          {order.status === 'CANCELLED' && order.cancelReason ? <RecordMetric label="Причина" value={order.cancelReason} wide /> : null}
        </RecordCard>
      ))}
    </View>
  );
}

/** PWA .atlas-table: at least 760 px wide, scrolled sideways when the screen is narrower. */
const COLUMNS: { label: string; width?: number; flex?: number; numeric?: boolean }[] = [
  { label: 'Заказ', width: 96 },
  { label: 'Оформлен', width: 132 },
  { label: 'Тип', width: 104 },
  { label: 'Клиент', width: 150 },
  { label: 'Состав', flex: 1 },
  { label: 'Блюда', width: 104, numeric: true },
  { label: 'Итог', width: 150 },
];

function FinishedTable({ orders }: { orders: AtlasOrder[] }) {
  const t = useT();
  const [width, setWidth] = useState(0);
  const cell = (index: number) => [styles.td, COLUMNS[index].width ? { width: COLUMNS[index].width } : { flex: COLUMNS[index].flex, maxWidth: 320 + 24 }];
  return (
    <View style={styles.tableWrap} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ width: Math.max(760, width - 2) }}>
          <View style={styles.tr}>
            {COLUMNS.map((column, index) => (
              <View key={column.label} style={cell(index)}>
                <Text style={[styles.th, column.numeric && styles.numeric]} numberOfLines={1} translate>{column.label}</Text>
              </View>
            ))}
          </View>
          {orders.map((order, row) => (
            <View key={order.id} style={[styles.tr, row === orders.length - 1 && styles.trLast]}>
              <View style={cell(0)}><Text style={atlasText.body}>{order.number}</Text></View>
              <View style={cell(1)}><Text style={atlasText.body}>{dayClock(order.placedAt)}</Text></View>
              <View style={cell(2)}><Text style={atlasText.body}>{t(order.fulfillment === 'DELIVERY' ? 'Доставка' : 'Самовывоз')}</Text></View>
              <View style={cell(3)}><Text style={atlasText.body}>{order.customerName || order.customerPhone || '—'}</Text></View>
              <View style={cell(4)}><Text style={styles.items}>{itemsText(order)}</Text></View>
              <View style={cell(5)}><Text style={[atlasText.body, styles.numeric]}>{money(order.subtotal)}</Text></View>
              <View style={cell(6)}>
                <AtlasStatusChip status={order.status} />
                {order.status === 'CANCELLED' && order.cancelReason ? <Text style={styles.reason}>{order.cancelReason}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function OrderCard({ order, now, editable, defaultPrep, onCancel }: {
  order: AtlasOrder;
  now: number;
  editable: boolean;
  defaultPrep: number;
  onCancel: (order: AtlasOrder) => void;
}) {
  const t = useT();
  const notify = useQrNotify();
  const action = useAtlasOrderAction();
  const [prep, setPrep] = useState(defaultPrep);
  const [paid, setPaid] = useState(false);
  const busy = action.isPending;
  const delivery = order.fulfillment === 'DELIVERY';
  const needsPayment = order.status === 'PLACED' && order.paymentMethod === 'ONLINE' && !order.paymentConfirmed;
  const cooking = COOKING.includes(order.status);
  const courierLost = !!order.courier?.status && ['NO_DRIVER', 'CANCELLED'].includes(order.courier.status);
  const ownCourier = order.deliveryMethod === 'OWN';
  const unknown = order.items.filter((item) => !item.mapped);

  function run(body: AtlasOrderAction & { id: string }, done: string) {
    action.mutate(body, { onSuccess: () => notify.success(t(done)), onError: notify.error });
  }

  const readyActions = editable && order.status === 'READY' ? [
    !delivery ? <Button key="complete" title="Выдан клиенту" size="md" disabled={busy} style={styles.primary}
      onPress={() => run({ id: order.id, action: 'complete' }, 'Заказ выдан клиенту')} /> : null,
    delivery && !ownCourier && (!order.courier || courierLost) ? (
      <Button key="courier" title={courierLost ? 'Вызвать курьера ещё раз' : 'Вызвать курьера Atlas'} size="md" disabled={busy} style={styles.primary}
        onPress={() => run({ id: order.id, action: 'courier' }, 'Курьер Atlas вызван')} />
    ) : null,
  ].filter(Boolean) : [];
  const readyNote = editable && order.status === 'READY' && delivery && !order.courier;

  return (
    <View style={[styles.card, order.status === 'PLACED' && styles.cardFresh]}>
      <View style={styles.cardHead}>
        <Text style={styles.number}>{order.number}</Text>
        <AtlasChip>{delivery ? 'Доставка' : 'Самовывоз'}</AtlasChip>
        <AtlasStatusChip status={order.status} />
        <Text style={styles.time} accessibilityHint={dayClock(order.placedAt)}>{clock(order.placedAt)} · {atlasAgo(order.placedAt, now, t)}</Text>
      </View>

      <View style={styles.who}>
        <Text style={atlasText.body}>
          {order.customerName || t('Клиент')}
          {order.customerPhone ? <> · <Text accessibilityRole="link" style={atlasText.link} onPress={() => call(order.customerPhone!)}>{order.customerPhone}</Text></> : null}
        </Text>
        {delivery && order.address ? <Text style={atlasText.muted}>{order.address}</Text> : null}
        {order.comment ? <View style={styles.comment}><Text style={atlasText.body}>{order.comment}</Text></View> : null}
      </View>

      <View style={styles.lines}>
        {order.items.map((item, index) => (
          <View key={index} style={styles.line}>
            <View style={styles.lineName}>
              <Text style={atlasText.body}>{item.name}</Text>
              {item.portion || item.options.length > 0 ? (
                <Text style={styles.lineSmall}>{[item.portion, ...item.options].filter(Boolean).join(', ')}</Text>
              ) : null}
            </View>
            <Text style={styles.lineQty}>×{item.quantity}</Text>
            <Text style={styles.lineSum}>{money(item.lineTotal)}</Text>
          </View>
        ))}
      </View>
      <View style={styles.total}>
        <Text style={styles.totalHint}>
          {t('Блюда')} {money(order.subtotal)}{delivery ? ` · ${t('Доставка')} ${money(order.deliveryFee)}` : ''}
        </Text>
        <Text style={styles.totalSum}>{money(order.total)}</Text>
      </View>
      <Text style={atlasText.muted} translate>{atlasPaymentText(order)}</Text>

      {unknown.length > 0 && order.status === 'PLACED' ? (
        <AtlasNote tone="warning">{`${t('Этих блюд нет в меню EDU POS, заказ на кухню не уйдёт')}: ${unknown.map((item) => item.name).join(', ')}`}</AtlasNote>
      ) : null}
      {order.kitchen ? (
        <Text style={atlasText.muted}>
          {t('Кухня')}: {t('заказ')} {displayOrderNumber(order.kitchen.orderNumber)} — {t(KITCHEN_LABEL[order.kitchen.status] ?? order.kitchen.status)}
          {order.acceptedByName ? ` · ${t('принял')} ${order.acceptedByName}` : ''}
        </Text>
      ) : null}
      {order.kitchenError ? <AtlasNote tone="danger" alert>{`${t('Заказ не ушёл на кухню')}: ${order.kitchenError}`}</AtlasNote> : null}
      {cooking && order.estimatedReadyAt ? <Text style={atlasText.muted}>{t('Обещали приготовить к')} {clock(order.estimatedReadyAt)}</Text> : null}
      {delivery && order.courier ? (
        <Text style={atlasText.muted}>
          {t(ownCourier ? 'Свой курьер' : 'Курьер Atlas')}: {[order.courier.name, order.courier.status
            ? t(COURIER_LABEL[order.courier.status] ?? order.courier.status) : null].filter(Boolean).join(' — ') || t('назначен')}
          {order.courier.phone ? <> · <Text accessibilityRole="link" style={atlasText.link} onPress={() => call(order.courier!.phone!)}>{order.courier.phone}</Text></> : null}
        </Text>
      ) : null}

      {editable && order.status === 'PLACED' ? (
        <View style={styles.footer}>
          {needsPayment ? (
            <FormCheckbox checked={paid} onChange={setPaid} accessibilityLabel={t('Оплата поступила — перевод проверен')}>
              <Text style={atlasText.body} translate>Оплата поступила — перевод проверен</Text>
            </FormCheckbox>
          ) : null}
          <View style={styles.prep} accessibilityLabel={t('Время приготовления')}>
            <Text style={styles.prepLabel} translate>Приготовим за</Text>
            <StepButton label="Меньше" sign="−" disabled={prep <= 5} onPress={() => setPrep((value) => Math.max(5, value - 5))} />
            <Text style={styles.prepValue}>{prep} {t('мин')}</Text>
            <StepButton label="Больше" sign="+" disabled={prep >= 240} onPress={() => setPrep((value) => Math.min(240, value + 5))} />
          </View>
          <View style={styles.actions}>
            <Button title="Отказать" variant="secondary" size="md" disabled={busy} style={styles.button} onPress={() => onCancel(order)} />
            <Button title={busy ? 'Принимаем…' : 'Принять'} size="md" disabled={busy || (needsPayment && !paid)} style={styles.primary}
              onPress={() => run({ id: order.id, action: 'accept', prepMinutes: prep, ...(needsPayment ? { paymentReceived: true } : {}) },
                'Заказ принят и отправлен на кухню')} />
          </View>
        </View>
      ) : null}

      {editable && cooking ? (
        <View style={styles.footer}>
          <View style={styles.actions}>
            <Button title="Отменить" variant="secondary" size="md" disabled={busy} style={styles.button} onPress={() => onCancel(order)} />
            {!order.kitchen ? (
              <>
                <Button title="Готов" variant="secondary" size="md" disabled={busy} style={styles.button}
                  onPress={() => run({ id: order.id, action: 'ready' }, 'Заказ отмечен готовым')} />
                <Button title="Отправить на кухню" size="md" disabled={busy} style={styles.primary}
                  onPress={() => run({ id: order.id, action: 'accept' }, 'Заказ отправлен на кухню')} />
              </>
            ) : null}
          </View>
          {order.kitchen ? (
            <Text style={atlasText.muted} translate>Готовность придёт с кухни: когда повар отметит заказ готовым, Atlas узнает об этом сам.</Text>
          ) : null}
        </View>
      ) : null}

      {readyActions.length > 0 || readyNote ? (
        <View style={styles.footer}>
          {readyActions.length > 0 ? <View style={styles.actions}>{readyActions}</View> : null}
          {readyNote ? <Text style={atlasText.muted} translate>Своего курьера назначают в кабинете кафе Atlas.</Text> : null}
        </View>
      ) : null}

      {editable && order.status === 'DELIVERING' && ownCourier ? (
        <View style={styles.footer}>
          <View style={styles.actions}>
            <Button title="Доставлен" size="md" disabled={busy} style={styles.primary}
              onPress={() => run({ id: order.id, action: 'complete' }, 'Заказ доставлен')} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function StepButton({ label, sign, disabled, onPress }: { label: string; sign: string; disabled: boolean; onPress: () => void }) {
  const t = useT();
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={t(label)} accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={[styles.step, disabled && styles.stepDisabled]}>
      <Text style={styles.stepText}>{sign}</Text>
    </FastPressable>
  );
}

/** Отказ от нового заказа или отмена принятого — с причиной: её увидит клиент. */
function CancelDialog({ order, onClose }: { order: AtlasOrder; onClose: () => void }) {
  const t = useT();
  const notify = useQrNotify();
  const action = useAtlasOrderAction();
  const [reason, setReason] = useState('');
  const fresh = order.status === 'PLACED';
  const text = reason.trim();
  const reasons = order.fulfillment === 'DELIVERY' ? [...CANCEL_REASONS, DELIVERY_CANCEL_REASON] : CANCEL_REASONS;

  function submit() {
    if (text.length < 2 || action.isPending) return;
    action.mutate({ id: order.id, action: 'cancel', reason: text }, {
      onSuccess: () => {
        notify.success(t(fresh ? 'Заказ отклонён' : 'Заказ отменён'));
        onClose();
      },
      onError: notify.error,
    });
  }

  return (
    <BottomSheet modal={448} visible onClose={onClose} title={`${t(fresh ? 'Отказать в заказе' : 'Отменить заказ')} ${order.number}?`}
      footer={
        <View style={styles.dialogFooter}>
          <Button title="Назад" variant="secondary" size="md" style={styles.button} onPress={onClose} />
          <Button title={action.isPending ? 'Отменяем…' : fresh ? 'Отказать' : 'Отменить заказ'} variant="danger" size="md" style={styles.button}
            disabled={text.length < 2 || action.isPending} onPress={submit} />
        </View>
      }>
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialog}>
        <Text style={styles.dialogText} translate>
          {fresh ? 'Клиент получит уведомление об отказе с причиной.' : 'Клиент получит уведомление об отмене с причиной, а заказ снимется с кухни.'}
        </Text>
        <View style={styles.reasons} accessibilityLabel={t('Частые причины')}>
          {reasons.map((item) => {
            const selected = reason === t(item);
            return (
              <FastPressable key={item} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setReason(t(item))}
                style={[styles.reasonChip, selected && styles.reasonChipActive]}>
                <Text style={[styles.reasonText, selected && styles.reasonTextActive]} translate>{item}</Text>
              </FastPressable>
            );
          })}
        </View>
        <Text style={styles.fieldLabel} translate>Причина</Text>
        <TextInput accessibilityLabel="Причина" style={styles.input} maxLength={200} value={reason} onChangeText={setReason}
          placeholder="Напишите причину" returnKeyType="done" onSubmitEditing={submit} />
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 24, gap: 16 },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: 12, columnGap: 20 },
  open: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },

  groupTitle: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 10 },
  groupTitleText: { color: colors.textPrimary, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  groupCount: { color: colors.textMuted, fontSize: 14, fontWeight: '500', fontVariant: ['tabular-nums'] },
  empty: { paddingVertical: 18, paddingHorizontal: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12 },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },

  card: { gap: 10, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  cardFresh: { borderColor: 'rgba(0, 91, 255, 0.55)', shadowColor: '#005BFF', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 0 } },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 6, columnGap: 8 },
  number: { color: colors.textPrimary, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  time: { marginLeft: 'auto', color: colors.textMuted, fontSize: 13, lineHeight: 20, fontVariant: ['tabular-nums'] },
  who: { gap: 2 },
  comment: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: 'rgba(245, 158, 11, 0.14)' },
  lines: { gap: 6, paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  lineName: { flex: 1, minWidth: 0 },
  lineSmall: { color: colors.textMuted, fontSize: 12.5, lineHeight: 17 },
  lineQty: { color: colors.textMuted, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  lineSum: { minWidth: 64, color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500', textAlign: 'right', fontVariant: ['tabular-nums'] },
  total: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  totalHint: { flexShrink: 1, color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  totalSum: { color: colors.textPrimary, fontSize: 17, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },

  footer: { gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  prep: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  prepLabel: { marginRight: 'auto', flexShrink: 1, color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  prepValue: { minWidth: 64, color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center', fontVariant: ['tabular-nums'] },
  step: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.card },
  stepDisabled: { opacity: 0.45 },
  stepText: { color: colors.textPrimary, fontSize: 20, lineHeight: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  button: { height: 36, borderRadius: 8 },
  primary: { height: 36, borderRadius: 8, flexGrow: 1, flexBasis: 140 },

  tableWrap: { overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  trLast: { borderBottomWidth: 0 },
  td: { paddingVertical: 9, paddingHorizontal: 12 },
  th: { color: colors.textMuted, fontSize: 13, lineHeight: 20, fontWeight: '500' },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  items: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  reason: { marginTop: 3, color: colors.textMuted, fontSize: 12.5, lineHeight: 17 },

  dialog: { gap: 12, paddingBottom: 8 },
  dialogText: { color: colors.textSecondary, fontSize: 14, lineHeight: 24 },
  dialogFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reasonChip: { paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 999 },
  reasonChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  reasonText: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  reasonTextActive: { color: colors.primary },
  fieldLabel: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  input: {
    height: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white,
    paddingHorizontal: 12, paddingVertical: 0, fontSize: 14, color: colors.textPrimary,
  },
});
