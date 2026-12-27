import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import type { PeriodPreset } from '@/features/admin/pages/warehouse/ReportPeriodFilter';
import { warehouseDay, warehousePeriodRange } from '@/features/admin/pages/warehouse/warehouse-period';
import { Spinner } from '@/components/Spinner';
import { usePermissions } from '@/hooks/usePermissions';
import { discountLines, displayOrderNumber, orderItemDisplayName, orderPlaceLabel, paymentMethodLabel, tableLabel, taxRateLabel } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { ORDER_STATUS } from '@/lib/status';
import { useLocale } from '@/store/locale';
import { useTillRefundMode } from '@/features/refunds/api';
import { OrderRefunds } from '@/features/refunds/OrderRefunds';
import { isWaiterRefundDay } from '@/features/refunds/refundDay';
import { TillRefunds } from '@/features/refunds/TillRefund';
import type { Order, ReceiptPrintType } from '@/types';
import { useOrderArchive, useOrderDetails, type ArchiveFilter, type ArchiveOrder, type ArchivePerson } from './api';

export const ARCHIVE_FILTERS: { value: ArchiveFilter; label: string }[] = [
  { value: 'all', label: 'Все чеки' },
  { value: 'cash', label: 'Наличные' },
  { value: 'card', label: 'Карта' },
  { value: 'qr', label: 'QR-код' },
  { value: 'refunds', label: 'Возвраты' },
];

const amounts = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formats = (locale: string) => ({
  full: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Bishkek' }),
  short: new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bishkek' }),
  time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bishkek' }),
});
const dates = { ru: formats('ru-RU'), ky: formats('ky-KG') };

export function archiveAmount(value: string | number, currency = true) {
  return amounts.format(Number(value)) + (currency ? ' с' : '');
}
const checkNumber = (value: string) => displayOrderNumber(value).replace(/^(?=\d)/, '№ ');

/** The state of the archive: the filters, the loaded checks and the open one. */
export function useArchiveState(person: ArchivePerson | null, onPerson: (person: ArchivePerson | null) => void) {
  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [period, setPeriod] = useState<PeriodPreset>('today');
  const [{ from, to }, setDates] = useState({ from: '', to: '' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const today = warehouseDay();
  const range = warehousePeriodRange(period, today, from, to);
  const list = useOrderArchive(filter, range, person);
  // A check closed between two pages moves the rest down by one, so the same check may come twice.
  const orders = useMemo(() => [...new Map(list.data?.pages.flatMap((page) => page.items).map((order) => [order.id, order])).values()], [list.data]);
  const firstId = orders[0]?.id;
  // The first check opens by itself and stays open: the next payment at the till must not replace it under the hand.
  useEffect(() => { if (!selectedId && firstId) setSelectedId(firstId); }, [selectedId, firstId]);

  return {
    filter, period, today, range, list, orders, selectedId, person,
    listKey: [filter, range.dateFrom, range.dateTo, person?.kind, person?.id].join(':'),
    open: setSelectedId,
    setFilter: (next: ArchiveFilter) => { setFilter(next); setSelectedId(null); },
    setPeriod: (next: PeriodPreset) => { setPeriod(next); setSelectedId(null); },
    setRange: (nextFrom: string, nextTo: string) => { setDates({ from: nextFrom, to: nextTo }); setPeriod('custom'); setSelectedId(null); },
    setPerson: (next: ArchivePerson | null) => { onPerson(next); setSelectedId(null); },
  };
}
export type ArchiveState = ReturnType<typeof useArchiveState>;

/** What a line of the list says about a check. */
export function useArchiveRow({ range }: ArchiveState) {
  const t = useT();
  const date = dates[useLocale((state) => state.locale)];
  const oneDay = !!range.dateFrom && range.dateFrom === range.dateTo;
  return (order: ArchiveOrder) => {
    const refunded = order.paymentStatus === 'refunded' ? 'Возвращён' : Number(order.refundedAmount) > 0 ? 'Частичный возврат' : null;
    const place = order.source === 'delivery' ? t('Доставка') : order.source === 'pickup' ? t('Самовывоз') : tableLabel(order.table, t('Стол'));
    return {
      title: `${checkNumber(order.orderNumber)}, ${place}`,
      amount: archiveAmount(order.finalAmount),
      dishes: order.items.map(orderItemDisplayName).join(', '),
      at: (oneDay ? date.time : date.short).format(new Date(order.closedAt ?? order.createdAt)),
      who: order.waiter?.name ?? order.orderSourceNameSnapshot ?? t(order.source === 'qr' ? 'QR-заказ' : 'Онлайн-заказ'),
      // A paid check needs no word: only what differs from it is named.
      state: refunded ? t(refunded) : order.status === 'paid' ? null : t(ORDER_STATUS[order.status].label),
    };
  };
}

/** The end of the list: loading, the next page, an empty period or an error. */
export function ArchiveListEnd({ archive: { list, orders }, buttonClass }: { archive: ArchiveState; buttonClass: string }) {
  const t = useT();
  return <>
    {list.isPending && <div className="flex justify-center p-5 text-primary"><Spinner className="h-5 w-5" /></div>}
    {!orders.length && list.isSuccess && <p className="px-4 py-8 text-center text-sm text-text-muted">{t('За выбранный период чеков нет')}</p>}
    {list.isError && <p role="alert" className="px-4 py-2 text-sm text-danger">{t('Не удалось загрузить чеки')}</p>}
    {(list.hasNextPage || list.isError) && <button type="button" className={buttonClass} disabled={list.isFetching}
      onClick={() => void (list.isFetchNextPageError || !list.isError ? list.fetchNextPage({ cancelRefetch: false }) : list.refetch())}>
      {t(list.isError ? 'Повторить' : 'Показать ещё')}
    </button>}
  </>;
}

/** One check in full. `pos` draws it in the tiles of the till. */
export function ArchiveReceipt({ id, onShowList, onPrint, printing, pos = false }: {
  id: string;
  onShowList?: () => void;
  onPrint?: (order: Order, type: ReceiptPrintType) => void;
  printing: boolean;
  pos?: boolean;
}) {
  const t = useT();
  const date = dates[useLocale((state) => state.locale)].full;
  const { canAction } = usePermissions();
  const refundMode = useTillRefundMode();
  const [showRefunds, setShowRefunds] = useState(false);
  const detail = useOrderDetails(id);
  const order = detail.data;
  const isReceipt = order?.status === 'paid';
  const refunded = Number(order?.refundedAmount ?? 0);
  // The bill of a paid order again: for whoever prints alone, or asks for the whole till. A waiter asks only for the check.
  const printsBill = canAction('printReceipts') || canAction('viewAllOrders');
  // A request is only for today's check, but a return already made there can still be looked at.
  const refundable = !!order && (refundMode === 'manage' || refunded > 0 || isWaiterRefundDay(order));
  const cashiers = Array.from(new Set(order?.payments?.flatMap((payment) => payment.cashier?.name ? [payment.cashier.name] : [])));
  const items = order?.items.filter((item) => !isReceipt || (item.status !== 'cancelled' && item.status !== 'rejected'));
  const payments = order?.payments?.length
    ? order.payments
    : order?.paymentMethod && isReceipt ? [{ method: order.paymentMethod, amount: order.finalAmount }] : [];

  return (
    <article className={`archive-receipt ${pos ? 'archive-receipt--pos' : 'px-4 py-4 md:px-6 md:py-6 lg:px-8'}`}>
      {onShowList && <button type="button" className="btn-secondary btn-md mb-3 md:hidden" onClick={onShowList}>{t('Список чеков')}</button>}
      {detail.isPending && <div className="flex justify-center p-6 text-primary"><Spinner className="h-5 w-5" /></div>}
      {detail.isError && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-danger">{t('Не удалось загрузить заказ')}</p>
          <button type="button" className={pos ? 'pos-tile' : 'btn-secondary btn-md'} onClick={() => void detail.refetch()}>{t('Повторить')}</button>
        </div>
      )}
      {order && <>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="archive-receipt-title text-2xl font-semibold">{t(isReceipt ? 'Чек' : 'Заказ')} {checkNumber(order.orderNumber)}</h2>
            {!isReceipt && <p className="mt-1 text-sm text-danger">{t(ORDER_STATUS[order.status].label)}</p>}
          </div>
          {isReceipt && (
            <div className="flex flex-wrap gap-2">
              {onPrint && (
                <button type="button" className={pos ? 'pos-tile pos-tile--green' : 'btn-primary btn-md'} onClick={() => onPrint(order, 'receipt')} disabled={printing}>
                  {t('Печать чека')}
                </button>
              )}
              {onPrint && printsBill && (
                <button type="button" className={pos ? 'pos-tile' : 'btn-secondary btn-md'} onClick={() => onPrint(order, 'preliminary')} disabled={printing}>
                  {t('Печать счёта')}
                </button>
              )}
              {refundMode && (
                <button type="button" className={pos ? 'pos-tile' : 'btn-secondary btn-md'} disabled={!refundable}
                  onClick={() => setShowRefunds(true)}>{t('Возврат')}</button>
              )}
            </div>
          )}
          {isReceipt && !refundable && refundMode && <p className="w-full text-sm text-text-muted">
            {t('Возврат можно запросить только по заказам за сегодня')}
          </p>}
        </header>
        <dl className="archive-receipt-facts my-5 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2 rounded-xl border border-border bg-background px-4 py-3 text-sm">
          {order.waiter && <Fact label={t('Официант')}>{order.waiter.name}</Fact>}
          {cashiers.length > 0 && <Fact label={t('Кассир')}>{cashiers.join(', ')}</Fact>}
          <Fact label={t('Открыт')}><time dateTime={order.createdAt}>{date.format(new Date(order.createdAt))}</time></Fact>
          {order.closedAt && <Fact label={t('Закрыт')}><time dateTime={order.closedAt}>{date.format(new Date(order.closedAt))}</time></Fact>}
          <Fact label={t(order.source === 'delivery' || order.source === 'pickup' ? 'Тип заказа' : 'Стол')}>{orderPlaceLabel(order, t)}</Fact>
          {order.orderSourceNameSnapshot && <Fact label={t('Источник заказа')}>{order.orderSourceNameSnapshot}</Fact>}
          {order.comment && <Fact label={t('Комментарий')}>{order.comment}</Fact>}
        </dl>
        <table className="archive-receipt-items w-full table-fixed border-collapse text-sm">
          <thead className="border-b border-border text-text-secondary">
            <tr>
              <th scope="col" className="w-[46%] pb-2 pr-2 text-left font-semibold">{t('Наименование')}</th>
              <th scope="col" className="pb-2 text-right font-semibold">{t('Кол-во')}</th>
              <th scope="col" className="pb-2 text-right font-semibold">{t('Цена')}</th>
              <th scope="col" className="pb-2 text-right font-semibold">{t('Итого')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {items?.map((item) => (
              <tr key={item.id}>
                <td className="break-words py-3 pr-2">
                  {orderItemDisplayName(item)}
                  {item.status === 'cancelled' || item.status === 'rejected'
                    ? <span className="block text-xs text-text-muted">{t(item.status === 'cancelled' ? 'Отменено' : 'Отказано')}</span> : null}
                  {item.comment && <span className="block text-xs text-text-muted">{item.comment}</span>}
                  {item.rejectReason && <span className="block text-xs text-danger">{item.rejectReason}</span>}
                  {!!item.refundedQuantity && <span className="block text-xs text-text-muted">{t('Возвращено')} · {item.refundedQuantity} / {item.quantity}</span>}
                </td>
                <td className="py-3 text-right">{item.quantity}</td>
                <td className="py-3 text-right">{archiveAmount(item.priceSnapshot, false)}</td>
                <td className="py-3 text-right">{archiveAmount(item.finalPrice, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="space-y-2 border-t border-border py-4">
          <ReceiptLine label={t('Итого')}>{archiveAmount(order.totalAmount)}</ReceiptLine>
          {discountLines(order).map((line, i) => <ReceiptLine key={i} label={line.name ?? t(line.label)}>{archiveAmount(-line.amount)}</ReceiptLine>)}
          {Number(order.serviceChargeAmount) > 0 && <ReceiptLine label={t('Обслуживание')}>{archiveAmount(order.serviceChargeAmount)}</ReceiptLine>}
          {Number(order.deliveryFee) > 0 && <ReceiptLine label={t('Доставка')}>{archiveAmount(order.deliveryFee ?? 0)}</ReceiptLine>}
          {order.packagingCharges?.map((line) => <ReceiptLine key={line.name} label={`${t('Упаковка')}: ${line.name} × ${Number(line.quantity)}`}>{archiveAmount(line.amount)}</ReceiptLine>)}
          {Number(order.roundingAmount ?? 0) !== 0 && <ReceiptLine label={t('Округление')}>{archiveAmount(-Number(order.roundingAmount))}</ReceiptLine>}
          {order.taxes?.map((tax) => <ReceiptLine key={tax.id} label={`${t('В т. ч.')} ${tax.name} (${taxRateLabel(tax.rate)})`}>{archiveAmount(tax.amount)}</ReceiptLine>)}
          <ReceiptLine label={t(isReceipt ? 'Оплачено' : 'К оплате')} strong>{archiveAmount(order.finalAmount)}</ReceiptLine>
          {refunded > 0 && <>
            <ReceiptLine label={t('Возвращено')}>{archiveAmount(refunded)}</ReceiptLine>
            <ReceiptLine label={t('Оплата после возврата')}>{archiveAmount(Number(order.finalAmount) - refunded)}</ReceiptLine>
          </>}
        </div>
        {payments.length > 0 && (
          <section className="space-y-2 border-t border-border py-4">
            <h3 className="mb-2 font-semibold">{t('Оплата')}</h3>
            {payments.map((payment, index) => (
              <ReceiptLine key={index} label={t(paymentMethodLabel(payment.method))}>{archiveAmount(payment.amount)}</ReceiptLine>
            ))}
          </section>
        )}
        {showRefunds && refundMode && (pos ? <TillRefunds order={order} onClose={() => setShowRefunds(false)} /> : (
          <Modal open kind="screen" title={t('Возврат')} onClose={() => setShowRefunds(false)}>
            <OrderRefunds order={order} mode={refundMode} />
          </Modal>
        ))}
      </>}
    </article>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <><dt className="text-text-muted">{label}</dt><dd className="min-w-0 break-words">{children}</dd></>;
}

function ReceiptLine({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline gap-2 ${strong ? 'archive-receipt-total text-lg font-semibold' : 'text-sm'}`}>
      <span>{label}</span>
      <span aria-hidden className="min-w-2 flex-1 border-b border-dotted border-border" />
      <span className="shrink-0 tabular-nums">{children}</span>
    </div>
  );
}
