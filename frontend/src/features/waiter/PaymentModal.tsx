import { IconPrinter } from '@/features/admin/components/icons';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Order, PaymentMethod, Receipt } from '@/types';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { discountLines, displayOrderNumber, isSplitPayment, money, orderItemDisplayName, orderPlaceLabel, paymentMethodLabel, receiptModifierLines, taxRateLabel } from '@/lib/format';
import { receiptFooterText, receiptHeader, receiptPaymentParts, receiptPrintSettings } from '@/lib/receipt';
import { apiError } from '@/lib/api';
import { translate, useT } from '@/lib/i18n';
import { useTouchPhone } from '@/lib/terminal-layout';
import { useNotifications } from '@/store/notifications';
import { usePublicSettings, resolveQrSrc } from '@/features/settings/api';
import { CashShiftForm, useCashShiftState } from '@/features/settings/CashShiftControls';
import { usePermissions } from '@/hooks/usePermissions';
import { beep } from '@/lib/sound';
import { usePay, fetchReceipt, useCreateReceiptPrintRequest } from './api';
import { useReceiptPrint } from './receiptPrint';
import { SplitBillSheet } from './SplitBillSheet';
import { splitPaymentMethod, type AmountSplitMode } from './splitBillModel';
import { useOrderReceiptPrinter } from './useOrderReceiptPrinter';
import { FullScreenPayment } from './FullScreenPayment';
import { CheckoutDiscount, useCheckoutDiscount } from './CheckoutDiscount';
import { CheckoutClient, useCheckoutClient } from './CheckoutClient';
import { normalizeAmount, quickCashAmounts, tenderTotals, type TenderAmounts, type TenderMethod } from './paymentAmounts';
import { PaymentQrPreview } from './PaymentQrPreview';
import { mobilePaymentMethods } from './mobilePaymentMethods';
import './mobile-payment.css';

const ALL_METHODS: { value: TenderMethod; label: string }[] = [
  { value: 'qr', label: 'QR-код' },
  { value: 'cash', label: 'Наличные' },
  { value: 'card', label: 'Карта' },
];
const EMPTY_AMOUNTS = { cash: '', card: '', qr: '' };

export function PaymentModal({
  order,
  wideLayout,
  open,
  onClose,
  onPaid,
  onSplitItems,
  initialSplitMode,
}: {
  order: Order;
  wideLayout: boolean;
  open: boolean;
  onClose: () => void;
  onPaid: () => void;
  onSplitItems?: () => void;
  initialSplitMode?: AmountSplitMode;
}) {
  const t = useT();
  const touchPhone = useTouchPhone();
  const useDesktopPayment = wideLayout && !touchPhone;
  const pay = usePay();
  const createPrintRequest = useCreateReceiptPrintRequest();
  const beginPrint = useReceiptPrint((s) => s.begin);
  const push = useNotifications((s) => s.push);
  const settings = usePublicSettings();
  const { canAction } = usePermissions();
  const canPrint = canAction('printReceipts');
  const canRequestPrint = canAction('requestReceiptPrints');
  const printOrderReceipt = useOrderReceiptPrinter();
  const mayOpenCashShift = canAction('financeCashShifts');
  const discount = useCheckoutDiscount(order, open);
  const client = useCheckoutClient(order, open, discount);
  // The check with the chosen promotion and guest: what the guest pays and what the server is asked to confirm.
  const total = client.total ?? discount.selected?.finalAmount ?? Number(order.finalAmount);
  const priceReady = discount.ready && client.ready;
  /** Changes with the price: the amounts already typed in were for another one. */
  const priceKey = `${discount.selected?.id ?? 'base'}:${client.client?.id ?? ''}:${total}`;
  const cashShift = useCashShiftState(open && total > 0 && mayOpenCashShift);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [nonCash, setNonCash] = useState<'card' | 'qr'>('card');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [paymentAccepted, setPaymentAccepted] = useState(false);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const paying = useRef(false);
  const [printing, setPrinting] = useState(false);
  const [printChoice, setPrintChoice] = useState<boolean>();
  const [retryNonFiscalPrint, setRetryNonFiscalPrint] = useState(false);
  // «Напечатать товарный чек» is ticked unless the owner switched it off in the receipt settings.
  const printOnClose = canPrint && (printChoice ?? settings.data?.receiptAutoPrint ?? true);
  // Промежуточное окно успешной оплаты: показывается ~1.3с, затем открывается чек.
  const [showSuccess, setShowSuccess] = useState(false);
  // Анимация успеха отыграла минимальную длительность (чек уже мог не догрузиться).
  const [successDone, setSuccessDone] = useState(false);
  // Суммы для смешанной оплаты (как строки из инпутов).
  const [draft, setDraft] = useState(EMPTY_AMOUNTS);
  /** What the guest gave in cash: only to count the change, the payment is always for the whole check. */
  const [received, setReceived] = useState('');
  /** The method «Back» returns to from the QR or mixed payment screen. */
  const [sheetMethod, setSheetMethod] = useState<PaymentMethod | null>(null);
  // Окно «Разделение счёта».
  const [splitOpen, setSplitOpen] = useState(!!initialSplitMode);
  const [splitMode, setSplitMode] = useState<AmountSplitMode>(initialSplitMode ?? 'amount');

  const qrImageUrl = resolveQrSrc(settings.data?.qrImageUrl);
  const enabled = settings.data?.paymentMethods ?? (['qr', 'cash'] as PaymentMethod[]);
  const available = ALL_METHODS.filter(({ value }) => enabled.includes(value) && (value !== 'qr' || !!qrImageUrl));
  const mixedAvailable = available.length >= 2 && total > 0;
  const methods = mobilePaymentMethods(enabled, !!qrImageUrl, mixedAvailable);
  const selected = method && methods.some((option) => option.value === method)
    ? method : methods.find(({ value }) => value !== 'qr' || qrImageUrl)?.value ?? methods[0]?.value;

  const qrSelected = selected === 'qr';
  const qrMissing = qrSelected && !qrImageUrl;

  // Расчёты для смешанной оплаты.
  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  const allActiveItemsServed = activeItems.length > 0 && activeItems.every((item) => item.status === 'served');
  const mixedSelected = selected === 'mixed';
  // With cash, card and QR all on, mixed payment is cash plus one non-cash part: card or QR, switched on its row.
  const nonCashSwitch = (['cash', 'card', 'qr'] as const).every((value) => available.some((option) => option.value === value));
  const mixedRows = nonCashSwitch
    ? (['cash', nonCash] as const).map((value) => available.find((option) => option.value === value)!)
    : available;
  const entered: TenderAmounts = { cash: 0, card: 0, qr: 0 };
  for (const { value } of mixedRows) entered[value] = Number(draft[value]) || 0;
  const { amounts, remaining, change, over } = tenderTotals(total, entered);
  const mixedValid = mixedSelected && remaining === 0 && !over && Object.values(amounts).filter((amount) => amount > 0).length >= 2;

  function changeAmount(field: TenderMethod, value: string) {
    const next = normalizeAmount(value);
    if (next === null) return;
    const other = mixedRows.length === 2 ? mixedRows.find(({ value }) => value !== field)?.value : undefined;
    setDraft((current) => ({
      ...current,
      [field]: next,
      ...(other && { [other]: next === '' ? '' : String(Math.max(0, Math.round(total * 100) - Math.round(Number(next) * 100)) / 100) }),
    }));
  }

  function switchNonCash(next: 'card' | 'qr') {
    if (next === nonCash) return;
    setDraft((current) => ({ ...current, [next]: current[nonCash], [nonCash]: '' }));
    setNonCash(next);
  }

  async function loadReceipt() {
    setReceiptLoading(true);
    setError('');
    try {
      setReceipt(await fetchReceipt(order.id));
    } catch (err) {
      setShowSuccess(false);
      setError(apiError(err));
    } finally {
      setReceiptLoading(false);
    }
  }

  async function completePayment(
    payload:
      | { orderId: string; method: PaymentMethod }
      | { orderId: string; method: 'mixed'; cashAmount: number; qrAmount: number; cardAmount?: number }
      | { orderId: string; method: PaymentMethod; splitPayments: { method: Exclude<PaymentMethod, 'mixed'>; amount: number }[] },
  ) {
    if (paying.current || paymentAccepted || !priceReady) return;
    paying.current = true;
    // Open while the confirmation click is still a trusted browser gesture.
    let printWindow: Window | null = null;
    if (printOnClose) {
      try { printWindow = window.open('', '_blank', 'width=380,height=640'); }
      catch { /* Browser policy may block printing while payment is still available. */ }
    }
    try {
      await pay.mutateAsync({ ...payload, ...discount.payload, ...client.payload, expectedAmount: total });
      setPaymentAccepted(true);
      beep('payment');
      push({ message: t('Оплата принята'), type: 'success', at: new Date().toISOString() });
      setSplitOpen(false);
      setSuccessDone(false);
      setShowSuccess(true);
      await loadReceipt();
      if (printOnClose && !printWindow) {
        setRetryNonFiscalPrint(true);
        setError(t('Разрешите всплывающие окна и повторите печать.'));
      }
      if (printWindow) {
        setPrinting(true);
        try {
          await printOrderReceipt(order.id, printWindow, { nonFiscal: true });
        } catch (failure) {
          printWindow.close();
          setRetryNonFiscalPrint(true);
          setError(apiError(failure));
        } finally {
          setPrinting(false);
        }
      }
    } catch (failure) {
      printWindow?.close();
      // The balance may have changed at another till: the conditions are worked out again.
      if (client.client) void client.query.refetch();
      throw failure;
    } finally {
      paying.current = false;
    }
  }

  // Минимальная длительность анимации успеха (~1.3с).
  useEffect(() => {
    if (!showSuccess) return;
    const id = setTimeout(() => setSuccessDone(true), 1300);
    return () => clearTimeout(id);
  }, [showSuccess]);

  // Переходим к чеку, когда и анимация отыграла, и чек загружен.
  useEffect(() => {
    if (showSuccess && successDone && receipt) setShowSuccess(false);
  }, [showSuccess, successDone, receipt]);

  async function onConfirm() {
    setError('');
    if (pay.isPending || splitOpen || !allActiveItemsServed || !selected || qrMissing || (mixedSelected && !mixedValid)) return;
    try {
      await completePayment(
        mixedSelected
          ? { orderId: order.id, method: 'mixed', cashAmount: amounts.cash, qrAmount: amounts.qr, cardAmount: amounts.card }
          : { orderId: order.id, method: selected },
      );
    } catch (err) {
      setError(apiError(err));
    }
  }

  async function confirmTender(amounts: TenderAmounts, active: TenderMethod) {
    const used = (Object.keys(amounts) as TenderMethod[]).filter((method) => amounts[method] > 0);
    setError('');
    try {
      await completePayment(used.length > 1
        ? { orderId: order.id, method: 'mixed', cashAmount: amounts.cash, qrAmount: amounts.qr, cardAmount: amounts.card }
        : { orderId: order.id, method: used[0] ?? active });
    } catch (err) {
      setError(apiError(err));
    }
  }

  // Завершение разделения счёта: все платежи оплачены → проводим оплату заказа
  // суммарными наличными/QR (как обычная/смешанная оплата) и идём к чеку.
  async function handleSplitComplete({
    payments,
  }: {
    payments: { method: Exclude<PaymentMethod, 'mixed'>; amount: number }[];
  }) {
    setError('');
    const method = splitPaymentMethod(payments);
    if (!method) return;
    await completePayment({ orderId: order.id, method, splitPayments: payments });
  }

  function close() {
    setReceipt(null);
    setPaymentAccepted(false);
    setPrintChoice(undefined);
    setRetryNonFiscalPrint(false);
    setShowSuccess(false);
    setSuccessDone(false);
    setError('');
    setMethod(null);
    setSheetMethod(null);
    setDraft(EMPTY_AMOUNTS);
    setReceived('');
    setSplitOpen(false);
    if (paymentAccepted) onPaid();
    else onClose();
  }

  // «Печать чека»: кто не печатает сам, отправляет заявку на кассу и видит её
  // состояние в нижнем листе. Касса печатает сразу или когда нажмёт кассир.
  async function requestPrint() {
    if (!receipt) return;
    if (canPrint) {
      const printWindow = window.open('', '_blank', 'width=380,height=640');
      if (!printWindow) {
        setError(t('Разрешите всплывающие окна и повторите печать.'));
        return;
      }
      setPrinting(true);
      setError('');
      try {
        await printOrderReceipt(order.id, printWindow, { nonFiscal: retryNonFiscalPrint });
        close();
      } catch (err) {
        printWindow.close();
        setError(apiError(err));
      } finally {
        setPrinting(false);
      }
      return;
    }
    if (!canRequestPrint) return;
    try {
      const request = await createPrintRequest.mutateAsync(order.id);
      beginPrint(request, receipt);
      close();
    } catch (err) {
      setError(apiError(err));
    }
  }

  // Промежуточный шаг — анимированное подтверждение оплаты
  if (showSuccess) {
    return (
      <div className="modal-backdrop z-50 flex items-center justify-center p-4">
        <div className="receipt-modal animate-card-pop relative z-10 flex w-full max-w-[300px] flex-col items-center rounded-2xl bg-white px-6 py-8 text-center shadow-soft">
          <div className="animate-check-pop flex h-16 w-16 items-center justify-center rounded-full bg-success/10">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </div>
          <h3 className="mt-4 text-lg font-semibold text-text-primary">{t('Оплата принята')}</h3>
          <p className="mt-1 text-sm text-text-muted">{t('Платёж успешно подтверждён')}</p>
          <p className="mt-3 text-2xl font-semibold text-text-primary">{money(total)}</p>
          <div className="mt-5 flex items-center gap-2 text-xs text-text-light">
            <Spinner className="h-3.5 w-3.5" />
            <span>{t('Переходим к чеку…')}</span>
          </div>
        </div>
      </div>
    );
  }

  // Шаг 2 — чек после успешной оплаты
  if (receipt) {
    const { receiptLanguage } = receiptPrintSettings(receipt);
    const receiptLabel = (label: string) => translate(receiptLanguage, label);
    const header = receiptHeader(receipt);
    const footerText = receiptFooterText(receipt.thanks, receiptLanguage);
    const paymentParts = receiptPaymentParts(receipt);
    return (
      <Modal
        kind="screen"
        open={open}
        onClose={close}
        title={t('Оплата принята')}
        panelClassName="receipt-modal max-w-md"
        footer={
          <div className="flex gap-2">
            <button className="btn-secondary btn-lg flex-1" onClick={close}>
              {t('Готово')}
            </button>
            {(canPrint || canRequestPrint) && <button
              className="btn-primary btn-lg flex-1 font-semibold"
              disabled={createPrintRequest.isPending || printing}
              onClick={requestPrint}
            >
              {createPrintRequest.isPending || printing ? <Spinner /> : <><IconPrinter />{t(retryNonFiscalPrint ? 'Напечатать товарный чек' : 'Печать чека')}</>}
            </button>}
          </div>
        }
      >
        <div lang={receiptLanguage} className="rounded-xl border border-border p-4 text-sm">
          {header.cafeName && <p className="text-center text-base font-semibold">{header.cafeName}</p>}
          {header.address && <p className="text-center text-xs text-text-muted">{header.address}</p>}
          {header.phones && <p className="text-center text-xs text-text-muted">{header.phones}</p>}
          <p className="mb-3 text-center text-xs text-text-muted">
            {displayOrderNumber(receipt.orderNumber)} · {receipt.source === 'delivery' || receipt.source === 'pickup' ? receiptLabel(receipt.source === 'pickup' ? 'Самовывоз' : 'Доставка') : `${receiptLabel('Стол')} ${receipt.tableNumber}`}
          </p>
          <div className="space-y-1">
            {receipt.items.map((it, i) => (
              <div key={i} className="flex justify-between">
                <span className="text-text-secondary">
                  {orderItemDisplayName(it)} <span className="text-text-light">×{it.quantity}</span>
                  {receiptModifierLines(it).map((line) => <span key={line} className="block text-xs text-text-light">{line}</span>)}
                </span>
                <span className="shrink-0">{money(it.finalPrice)}</span>
              </div>
            ))}
          </div>
          {Number(receipt.discountAmount) > 0 && <div className="mt-2 space-y-1 border-t border-border pt-2 text-text-secondary">
            <div className="flex justify-between"><span>{receiptLabel('Сумма')}</span><span>{money(receipt.totalAmount)}</span></div>
            {discountLines(receipt).map(({ name, label, amount }, i) => <div key={i} className="flex justify-between gap-2">
              <span className="break-words">{name ?? receiptLabel(label)}</span><span>−{money(amount)}</span>
            </div>)}
          </div>}
          {Number(receipt.serviceChargeAmount) > 0 && (
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm text-text-secondary">
              <span>{receiptLabel('Обслуживание')}</span>
              <span>{money(receipt.serviceChargeAmount)}</span>
            </div>
          )}
          {Number(receipt.deliveryFee) > 0 && <div className="flex justify-between"><span>{receiptLabel('Доставка')}</span><span>{money(receipt.deliveryFee ?? 0)}</span></div>}
          {receipt.packagingCharges?.map((line) => <div key={line.name} className="flex justify-between"><span>{receiptLabel('Упаковка')}: {line.name} × {Number(line.quantity)}</span><span>{money(line.amount)}</span></div>)}
          {Number(receipt.roundingAmount) > 0 && (
            <div className="mt-2 flex justify-between text-sm text-text-secondary">
              <span>{receiptLabel('Округление')}</span>
              <span>−{money(receipt.roundingAmount ?? 0)}</span>
            </div>
          )}
          <div className="mt-3 flex justify-between border-t border-border pt-2 text-base font-semibold">
            <span>{receiptLabel('Итого')}</span>
            <span>{money(receipt.finalAmount)}</span>
          </div>
          {receipt.taxes?.map((tax) => <div key={tax.id} className="mt-1.5 flex justify-between gap-2 text-xs text-text-muted">
            <span>{receiptLabel('В т. ч.')} {tax.name} ({taxRateLabel(tax.rate)})</span><span>{money(tax.amount)}</span>
          </div>)}
          {receipt.receiptPrintTaxTotals && receipt.taxes?.map((tax) => <div key={tax.id} className="mt-1.5 flex justify-between gap-2 text-sm">
            <span>{receiptLabel('Продажи по налогу')} · {tax.name} ({taxRateLabel(tax.rate)})</span><span>{money(tax.salesAmount)}</span>
          </div>)}
          {receipt.receiptPrintComment && receipt.comment && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{receiptLabel('Комментарий')}: {receipt.comment}</p>}
          {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          {isSplitPayment(receipt) && receipt.payments?.length ? (
            <div className="mt-2 space-y-1 border-t border-border pt-2 text-sm">
              <div className="flex justify-between font-medium text-text-primary">
                <span>{receiptLabel('Раздельная оплата')}</span>
                <span>{money(receipt.finalAmount)}</span>
              </div>
              {receipt.payments.map((p, i) => (
                <div key={i} className="flex justify-between text-text-secondary">
                  <span>
                    {receiptLabel('Платёж')} {i + 1} — {receiptLabel(paymentMethodLabel(p.method))}
                  </span>
                  <span>{money(p.amount)}</span>
                </div>
              ))}
            </div>
          ) : paymentParts.length > 0 ? (
            <div className="mt-2 space-y-1 border-t border-border pt-2 text-sm">
              <div className="font-medium">{receiptLabel('Оплата')}</div>
              {paymentParts.map((p, i) => (
                <div key={i} className="flex justify-between text-text-secondary">
                  <span>{receiptLabel(paymentMethodLabel(p.method))}</span>
                  <span>{money(p.amount)}</span>
                </div>
              ))}
            </div>
          ) : null}
          {receipt.loyalty && <div className="mt-2 space-y-1 border-t border-border pt-2 text-text-secondary">
            <div className="flex justify-between gap-2"><span>{receiptLabel('Клиент')}</span><span className="break-words text-right">{receipt.loyalty.client}</span></div>
            {Number(receipt.loyalty.earned) > 0 && <div className="flex justify-between gap-2"><span>{receiptLabel('Начислено бонусов')}</span><span>+{money(receipt.loyalty.earned)}</span></div>}
          </div>}
          {footerText && <p className="mt-3 whitespace-pre-wrap break-words border-t border-border pt-2 text-center">{footerText}</p>}
        </div>
      </Modal>
    );
  }

  if (paymentAccepted) return <Modal open={open} kind="dialog" title={t('Оплата принята')} onClose={close} panelClassName="receipt-modal max-w-md"
    footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" onClick={close}>{t('Готово')}</button>
      <button type="button" className="btn-primary btn-md" disabled={receiptLoading} onClick={() => void loadReceipt()}>
        {receiptLoading ? <Spinner /> : t('Загрузить чек повторно')}
      </button>
    </div>}>
    <p className="text-sm text-text-secondary">{t('Не удалось загрузить чек. Оплата уже сохранена.')}</p>
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
  </Modal>;

  if (open && total > 0 && mayOpenCashShift && cashShift.data?.enabled && !cashShift.data.current && !pay.isPending) {
    return <CashShiftForm till={wideLayout} current={null} onClose={onClose} onComplete={() => setError('')} />;
  }

  const printOption = canPrint && <label className="flex items-center gap-2 py-2 text-sm">
    <input type="checkbox" className="split-check accent-primary" checked={printOnClose} disabled={pay.isPending} onChange={event => setPrintChoice(event.target.checked)} />
    {t('Напечатать товарный чек')}
  </label>;
  const repriced = () => { setError(''); setDraft(EMPTY_AMOUNTS); setReceived(''); };
  const discountControl = () => <>
    <CheckoutDiscount discount={discount} busy={pay.isPending} onChange={repriced} />
    {!discount.blocked && <CheckoutClient state={client} busy={pay.isPending} onChange={repriced} />}
  </>;
  // A changed discount changes every share, so the split starts again (nothing is paid until all shares are).
  const splitBill = <SplitBillSheet
    key={order.id + ':' + splitMode + ':' + priceKey}
    open={splitOpen}
    mode={splitMode}
    total={total}
    wideLayout={useDesktopPayment}
    paymentMethods={available.map(({ value }) => value)}
    qrImageUrl={qrImageUrl}
    submitting={pay.isPending || !priceReady}
    discount={discountControl()}
    printOption={printOption}
    onClose={initialSplitMode && !paymentAccepted ? close : () => setSplitOpen(false)}
    onComplete={handleSplitComplete}
  />;

  if (initialSplitMode && !paymentAccepted) return createPortal(splitBill, document.body);

  if (useDesktopPayment) return createPortal(
    <>
      <FullScreenPayment key={priceKey} order={order} total={total} ready={priceReady} discount={discountControl()}
        enabled={enabled} qrImageUrl={qrImageUrl} allItemsServed={allActiveItemsServed} printOption={printOption}
        open={open} busy={pay.isPending} error={error} splitOpen={splitOpen} onClose={close}
        onSplitAmount={(mode) => { setSplitMode(mode); setSplitOpen(true); }}
        onSplitItems={onSplitItems} onConfirm={confirmTender} />
      {splitBill}
    </>,
    document.body,
  );

  const blocked = pay.isPending || splitOpen;
  // A QR code to show and two sums to type need the whole screen; one tap on «Наличные» or «Карта» needs a sheet.
  const wholeScreen = (qrSelected && !qrMissing) || mixedSelected;
  const closeMobilePayment = () => {
    if (blocked) return;
    if (!wholeScreen || !sheetMethod) return close();
    setMethod(sheetMethod);
    setSheetMethod(null);
  };
  const chooseMethod = (value: PaymentMethod) => {
    setSheetMethod(value !== 'qr' && value !== 'mixed' ? null : wholeScreen ? sheetMethod : selected ?? null);
    setMethod(value);
  };
  const cash = tenderTotals(total, { cash: Number(received) || 0, card: 0, qr: 0 });
  const cashShort = selected === 'cash' && Number(received) > 0 && cash.remaining > 0;
  const readyToConfirm = !blocked && priceReady && !!selected && !qrMissing && allActiveItemsServed
    && (!mixedSelected || mixedValid) && !cashShort;

  return createPortal(
    <>
      <Modal open={open} kind={wholeScreen ? 'screen' : 'sheet'} everywhere manageFocus dismissible={!blocked} title={t('Оплата заказа')}
        panelClassName="mobile-payment-panel max-w-md" contentClassName="mobile-payment"
        onClose={closeMobilePayment}>
        <div className="mobile-payment-body">
          <div className="mobile-payment-controls">
            <p className="text-[13px] text-text-muted">
              {orderPlaceLabel(order, t)} · {displayOrderNumber(order.orderNumber)}
            </p>
            <div className="mobile-payment-total">
              <span className="text-[13px] text-text-secondary">{t('К оплате')}</span>
              <strong className="text-[28px] leading-tight text-text-primary">{money(total)}</strong>
            </div>
            {discountControl()}

            {!allActiveItemsServed && <p role="alert" className="text-sm text-warning">
              {t('Нельзя принять оплату: есть неподанные блюда.')}
            </p>}

            {methods.length ? <div className="mobile-payment-methods" role="group" aria-label={t('Способ оплаты')}>
              <p className="mb-2 text-[13px] font-semibold text-text-secondary">{t('Способ оплаты')}</p>
              <div className="flex gap-2">
                {methods.map(({ value, label }) => <button type="button" key={value} aria-pressed={selected === value}
                  className="mobile-payment-method" disabled={blocked} onClick={() => chooseMethod(value)}>
                  {t(label)}
                </button>)}
              </div>
            </div> : <p role="status" className="text-sm text-text-muted">{t('Нет доступных способов оплаты')}</p>}
          </div>

          <div className="mobile-payment-details">
            {selected === 'cash' && total > 0 && <div>
              <label className="flex items-center justify-between gap-3">
                <span className="text-[13px] font-semibold text-text-secondary">{t('Получено от гостя')}</span>
                <input inputMode="decimal" className="input w-36 text-right text-[17px] font-semibold tabular-nums" value={received}
                  placeholder={String(total)} disabled={blocked} onChange={(event) => {
                    const next = normalizeAmount(event.target.value);
                    if (next !== null) setReceived(next);
                  }} />
              </label>
              <div className="mt-2 flex gap-2">
                {[total, ...quickCashAmounts(total).filter((amount) => amount !== total)].map((amount) => <button key={amount} type="button"
                  aria-pressed={Number(received) === amount} className="mobile-payment-method tabular-nums" disabled={blocked}
                  onClick={() => setReceived(String(amount))}>{money(amount)}</button>)}
              </div>
              {Number(received) > 0 && <p role="status" className="mt-3 flex items-baseline justify-between gap-3 text-[15px] text-text-secondary">
                <span>{t(cashShort ? 'Не хватает' : 'Сдача')}</span>
                <strong className={`text-xl tabular-nums ${cashShort ? 'text-danger' : 'text-text-primary'}`}>{money(cashShort ? cash.remaining : cash.change)}</strong>
              </p>}
            </div>}
            {qrSelected && (qrImageUrl ? (
              <figure className="mobile-payment-qr">
                <figcaption className="text-[13px] text-text-secondary">{t('Покажите QR-код клиенту для оплаты')}</figcaption>
                <div className="mobile-payment-qr-space">
                  <img src={qrImageUrl} alt={t('QR-код для оплаты')} />
                </div>
                <p className="text-[13px] text-text-muted">{t('Ожидание оплаты')}</p>
              </figure>
            ) : <p role="alert" className="text-sm text-warning">
              {t('QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты.')}
            </p>)}

            {mixedSelected && (
              <div>
                <div className="space-y-2 rounded-xl border border-border bg-background p-3">
                  {mixedRows.map(({ value, label }) => <label key={value} className="flex items-center justify-between gap-3">
                    {nonCashSwitch && value !== 'cash'
                      ? <span role="radiogroup" aria-label={t('Безналичная часть')} className="inline-flex rounded-lg bg-card p-0.5 ring-1 ring-border">
                        {(['qr', 'card'] as const).map((option) => <button key={option} type="button" role="radio"
                          aria-checked={nonCash === option} onClick={(event) => { event.preventDefault(); switchNonCash(option); }}
                          className={'h-8 rounded-md px-3 text-sm font-medium transition-colors ' + (nonCash === option
                            ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary')}>
                          {t(option === 'card' ? 'Карта' : 'QR')}
                        </button>)}
                      </span>
                      : <span className="text-[15px] text-text-secondary">{t(label)}</span>}
                    <input
                      inputMode="decimal"
                      aria-label={t(label)} className="input h-10 w-32 text-right"
                      value={draft[value]}
                      onChange={(event) => changeAmount(value, event.target.value)}
                      placeholder="0"
                    />
                  </label>)}
                </div>
                <div className="mt-3 space-y-1.5 border-t border-border pt-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-text-muted">{t('Осталось')}</span>
                    <span
                      className={`font-medium ${
                        remaining === 0 ? 'text-success' : over ? 'text-danger' : 'text-text-primary'
                      }`}
                    >
                      {money(Math.max(0, remaining))}
                    </span>
                  </div>
                  {!over && change > 0 && <div className="flex justify-between">
                    <span className="text-text-muted">{t('Сдача')}</span><span>{money(change)}</span>
                  </div>}
                </div>
                {entered.qr > 0 && qrImageUrl && <PaymentQrPreview url={qrImageUrl} />}

                {over ? (
                  <p className="mt-2 text-sm text-danger">{t('Сумма превышает итог заказа')}</p>
                ) : (
                  <p className="mt-2 text-xs text-text-light">{t('Сумма должна совпадать с итогом заказа')}</p>
                )}
              </div>
            )}

            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </div>
        </div>

        <footer className="mobile-payment-footer">
          {printOption}
          <button type="button" className="payment-accept btn-primary btn-lg w-full font-semibold"
            disabled={!readyToConfirm} onClick={onConfirm}>
            {pay.isPending ? <Spinner /> : (qrSelected || mixedSelected ? t('Оплачено') : t('Принять оплату')) + ' · ' + money(total)}
          </button>
        </footer>
      </Modal>
      {splitBill}
    </>,
    document.body,
  );
}
