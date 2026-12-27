import { CashShiftForm } from '@/features/finance/CashShifts';
import { useCashShift } from '@/features/cash-shifts/CashShiftControls';
import { ActivityIndicator, PaperView, ScrollView, View } from '@/components/themed';
import React, { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  withSequence,
  useReducedMotion,
} from 'react-native-reanimated';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FormCheckbox } from '@/components/FormCheckbox';
import { cardPopTiming } from '@/components/motion';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, fontSize, radius, softShadow, spacing, useThemedStyle } from '@/theme';
import { fetchReceipt, useCreateReceiptPrintRequest, usePay } from '@/services/api/waiter';
import { usePublicSettings, resolveQrSrc } from '@/services/api/settings';
import { apiError } from '@/lib/api';
import { beep } from '@/lib/sound';
import { useNotifications } from '@/store/notifications';
import { useReceiptPrint } from '@/store/receiptPrint';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import { useCanTakePayment } from '@/hooks/useTerminalRoles';
import { useReceiptPrinter } from './useReceiptPrinter';
import { receiptFooterText, receiptHeader, receiptPaymentParts, receiptPrintSettings, receiptTaxTotals } from '@/lib/receipt';
import { translate, useT } from '@/lib/i18n';
import { WidePayment } from './WidePayment';
import { PaymentQrPreview } from './PaymentQrPreview';
import { usePosPalette } from '@/theme/pos';
import { PosCheckbox } from './pos/PosParts';
import { QrCodeImage, prefetchQrCode } from '@/components/QrCodeImage';
import { normalizeAmount, tenderTotals, type TenderAmounts, type TenderMethod } from './paymentAmounts';
import { mobilePaymentMethods } from './mobilePaymentMethods';
import {
  adjustSplitAmount, maxSplitShares, splitAmounts, splitCents, splitPaymentMethod, validSplitAmounts,
  type AmountSplitMode,
} from './splitBillModel';
import {
  discountLines,
  displayOrderNumber,
  isSplitPayment,
  money,
  orderItemDisplayName,
  paymentMethodLabel,
  receiptModifierLines,
  taxRateLabel,
} from '@/utils/format';
import type { Order, PaymentMethod, Receipt } from '@/types';
import { orderLocation } from './orderRules';
import { PaymentSuccessModal } from './PaymentSuccessModal';
import { CheckoutDiscount, useCheckoutDiscount } from './CheckoutDiscount';
import { CheckoutClient, useCheckoutClient } from './CheckoutClient';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';

type SplitMethod = PaymentMethod;
type SplitPart = { method: Exclude<PaymentMethod, 'mixed'>; amount: number };
type OperationOwner = { epoch: number; orderId: string; userId?: string };
type PaymentPayload =
  | { orderId: string; method: PaymentMethod }
  | { orderId: string; method: 'mixed'; cashAmount: number; qrAmount: number; cardAmount?: number }
  | { orderId: string; method: PaymentMethod; splitPayments: SplitPart[] };

const ALL_METHODS: { key: Exclude<PaymentMethod, 'mixed'>; label: string }[] = [
  { key: 'qr', label: 'QR-код' },
  { key: 'cash', label: 'Наличные' },
  { key: 'card', label: 'Карта' },
];
const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = ['qr', 'cash'];
const PAYMENT_SUCCESS_MS = 1_300;

const METHOD_LABELS: Record<PaymentMethod, string> = {
  qr: 'QR-код',
  cash: 'Наличные',
  card: 'Карта',
  mixed: 'Смешанная',
};

const SPLIT_METHOD_LABELS = METHOD_LABELS;
const EMPTY_TENDERS: Record<TenderMethod, string> = { cash: '', card: '', qr: '' };
// The split method list: «Смешанная» and its check mark fit; four fixed rows plus the popup frame.
const METHOD_MENU_WIDTH = 160;
const METHOD_OPTION_HEIGHT = 40;

/** Способы, которыми реально можно принять деньги: QR — только с загруженным QR-кодом. */
function tenderMethods(enabled: PaymentMethod[], qrAvailable: boolean) {
  return ALL_METHODS.filter(({ key }) => enabled.includes(key) && (key !== 'qr' || qrAvailable));
}

function paymentMethodReady(method: PaymentMethod, enabled: PaymentMethod[], qrAvailable: boolean) {
  return method === 'mixed'
    ? tenderMethods(enabled, qrAvailable).length >= 2
    : enabled.includes(method) && (qrAvailable || method !== 'qr');
}

function amountValue(value: string): number {
  return Number(value.replace(',', '.')) || 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function PaymentSheet({
  order,
  visible,
  onClose,
  onPaid,
  onSplitItems,
  initialSplitMode,
}: {
  order: Order | null;
  visible: boolean;
  onClose: () => void;
  onPaid: () => void;
  onSplitItems?: (order: Order) => void;
  /** Открыть сразу «Разделение счёта» (по сумме / поровну) из подробного заказа, как PWA. */
  initialSplitMode?: AmountSplitMode;
}) {
  const settings = usePublicSettings();
  const tr = useT();
  const { width, height } = useWindowDimensions();
  const { canAction } = usePermissions();
  // «Кто принимает оплату»: в режиме «Касса» простой официант оплату не принимает (сервер тоже ответит 403).
  const canAcceptPayment = useCanTakePayment();
  const canManageCashShift = canAction('financeCashShifts');
  const canPrint = canAction('printReceipts');
  const printReceipt = useReceiptPrinter();
  const [printingDirect, setPrintingDirect] = useState(false);
  const till = !!usePosPalette();
  const [printChoice, setPrintChoice] = useState<boolean>();
  // The goods receipt did not reach the printer after the payment: the receipt button prints it again, without the fiscal check.
  const [retryNonFiscalPrint, setRetryNonFiscalPrint] = useState(false);
  // «Напечатать товарный чек» is ticked unless the owner switched it off in the receipt settings.
  const printOnClose = canPrint && (printChoice ?? settings.data?.receiptAutoPrint ?? true);
  const pay = usePay();
  const print = useCreateReceiptPrintRequest();
  const push = useNotifications((s) => s.push);
  const beginPrint = useReceiptPrint((s) => s.begin);
  const [tab, setTab] = useState<PaymentMethod | null>(null);
  const [nonCash, setNonCash] = useState<'card' | 'qr'>('card');
  const [draft, setDraft] = useState(EMPTY_TENDERS);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitMode, setSplitMode] = useState<AmountSplitMode>(initialSplitMode ?? 'amount');
  const [error, setError] = useState('');
  const [successVisible, setSuccessVisible] = useState(false);
  const [paymentComplete, setPaymentComplete] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [renderOrder, setRenderOrder] = useState<Order | null>(order);
  const [stateOrderId, setStateOrderId] = useState<string | null>(order?.id ?? null);
  const operationEpoch = React.useRef(0);
  const mountedRef = React.useRef(true);
  const visibleRef = React.useRef(visible);
  const ownerOrderRef = React.useRef<string | null>(order?.id ?? null);
  const receiptOrderRef = React.useRef<string | null>(null);
  const paymentPendingRef = React.useRef<OperationOwner | null>(null);
  const printPendingRef = React.useRef<OperationOwner | null>(null);
  const activeOrder = order ?? renderOrder;
  const activeOrderId = activeOrder?.id ?? null;
  const discount = useCheckoutDiscount(activeOrder, visible);
  const client = useCheckoutClient(activeOrder, visible, discount);
  // The check with the chosen promotion and guest: what the guest pays and what the server is asked to confirm.
  const total = client.total ?? discount.selected?.finalAmount ?? Number(activeOrder?.finalAmount ?? 0);
  const priceReady = discount.ready && client.ready;
  /** Changes with the price: the amounts already typed in were for another one. */
  const priceKey = `${discount.selected?.id ?? 'base'}:${client.client?.id ?? ''}:${total}`;
  const cashShift = useCashShift(visible && canManageCashShift && total > 0);
  visibleRef.current = visible;
  if (ownerOrderRef.current !== activeOrderId) {
    ownerOrderRef.current = activeOrderId;
    operationEpoch.current += 1;
  }

  const resetPayment = () => {
    paymentPendingRef.current = null;
    printPendingRef.current = null;
    receiptOrderRef.current = null;
    setReceipt(null);
    setSplitOpen(false);
    setSuccessVisible(false);
    setPaymentComplete(false);
    setDraft(EMPTY_TENDERS);
    setError('');
    setTab(null);
    setNonCash('card');
    setPrintChoice(undefined);
    setRetryNonFiscalPrint(false);
  };
  const operationOwner = (orderId: string): OperationOwner => ({
    epoch: operationEpoch.current, orderId, userId: useAuth.getState().user?.id,
  });
  const ownsOperation = (owner: OperationOwner) => mountedRef.current
    && visibleRef.current && owner.epoch === operationEpoch.current
    && owner.orderId === ownerOrderRef.current && owner.userId === useAuth.getState().user?.id;

  const enabled = settings.data?.paymentMethods ?? DEFAULT_PAYMENT_METHODS;
  const qrSrc = resolveQrSrc(settings.data?.qrImageUrl);
  React.useEffect(() => prefetchQrCode(qrSrc), [qrSrc]);
  const available = useMemo(() => tenderMethods(enabled, !!qrSrc), [enabled, qrSrc]);
  const mixedAvailable = available.length >= 2 && total > 0;
  const tabs = useMemo(() => mobilePaymentMethods(enabled, !!qrSrc, mixedAvailable)
    .map(({ value, label }) => ({ key: value as PaymentMethod, label })), [enabled, mixedAvailable, qrSrc]);

  const close = () => {
    if (ownerOrderRef.current !== activeOrderId) return;
    const paid = paymentComplete && stateOrderId === activeOrderId;
    operationEpoch.current += 1;
    visibleRef.current = false;
    resetPayment();
    onClose();
    if (paid) onPaid();
  };

  React.useEffect(() => {
    if (order) setRenderOrder(order);
  }, [order]);

  React.useEffect(() => {
    resetPayment();
    setStateOrderId(activeOrderId);
  }, [activeOrderId]);

  React.useEffect(() => {
    if (!visible) {
      operationEpoch.current += 1;
      resetPayment();
    }
  }, [visible]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; operationEpoch.current += 1; };
  }, []);

  if (!activeOrder) return null;

  const currentState = stateOrderId === activeOrder.id;
  const isPaymentComplete = currentState && paymentComplete;
  const showSuccess = currentState && successVisible;
  const currentReceipt = currentState && receiptOrderRef.current === activeOrder.id ? receipt : null;

  const selected: PaymentMethod | undefined = tab && tabs.some((item) => item.key === tab)
    ? tab : tabs.find(({ key }) => key !== 'qr' || qrSrc)?.key ?? tabs[0]?.key;
  const qrSelected = selected === 'qr';
  const mixedSelected = selected === 'mixed';
  // With cash, card and QR all on, mixed payment is cash plus one non-cash part: card or QR, switched on its row.
  const nonCashSwitch = (['cash', 'card', 'qr'] as const).every((value) => available.some((option) => option.key === value));
  const mixedRows = nonCashSwitch
    ? (['cash', nonCash] as const).map((value) => available.find((option) => option.key === value)!)
    : available;
  const entered: TenderAmounts = { cash: 0, card: 0, qr: 0 };
  for (const { key } of mixedRows) entered[key] = amountValue(draft[key]);
  const { amounts: mixedAmounts, remaining, change, over } = tenderTotals(total, entered);
  const mixedValid = mixedSelected && remaining === 0 && !over
    && Object.values(mixedAmounts).filter((amount) => amount > 0).length >= 2;
  const qrMissing = qrSelected && !qrSrc;
  const activeItems = activeOrder.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  const allActiveItemsServed = activeItems.length > 0 && activeItems.every((item) => item.status === 'served');
  const confirmDisabled = !canAcceptPayment || pay.isPending || splitOpen || !priceReady || !selected || !paymentMethodReady(selected, enabled, !!qrSrc)
    || qrMissing || (mixedSelected && !mixedValid) || !allActiveItemsServed;

  // Две кассы → вторая сумма подставляется автоматически, как в PWA.
  const changeTender = (field: TenderMethod, value: string) => {
    const next = normalizeAmount(value);
    if (next === null) return;
    const other = mixedRows.length === 2 ? mixedRows.find(({ key }) => key !== field)?.key : undefined;
    setDraft((current) => ({
      ...current,
      [field]: next,
      ...(other && { [other]: next === '' ? '' : String(Math.max(0, splitCents(total) - splitCents(Number(next))) / 100) }),
    }));
  };

  const switchNonCash = (next: 'card' | 'qr') => {
    if (next === nonCash) return;
    setDraft((current) => ({ ...current, [next]: current[nonCash], [nonCash]: '' }));
    setNonCash(next);
  };

  const completePayment = async (payload: PaymentPayload) => {
    if (!canAcceptPayment || paymentPendingRef.current || !priceReady) return;
    const owner = operationOwner(payload.orderId);
    if (!ownsOperation(owner)) return;
    paymentPendingRef.current = owner;
    setError('');
    try {
      try {
        const methods = 'splitPayments' in payload ? payload.splitPayments.map((part) => part.method)
          : 'cashAmount' in payload ? [
            ...(payload.cashAmount > 0 ? ['cash' as const] : []),
            ...(payload.qrAmount > 0 ? ['qr' as const] : []),
            ...((payload.cardAmount ?? 0) > 0 ? ['card' as const] : []),
          ] : [payload.method];
        if (methods.some((method) => !paymentMethodReady(method, enabled, !!qrSrc))) {
          throw new Error('Выбранный способ оплаты недоступен. Проверьте настройки оплаты.');
        }
        await pay.mutateAsync({ ...payload, ...discount.payload, ...client.payload, expectedAmount: total });
      } catch (e) {
        // The balance may have changed at another till: the conditions are worked out again.
        if (client.client) void client.query.refetch();
        if (ownsOperation(owner)) {
          const message = apiError(e);
          setError(message);
          push({ message, type: 'error', at: new Date().toISOString() });
        }
        throw e;
      }
      if (!ownsOperation(owner)) return;
      void beep('payment');
      push({ message: 'Оплата принята', type: 'success', at: new Date().toISOString() });
      setSplitOpen(false);
      setReceipt(null);
      receiptOrderRef.current = null;
      setPaymentComplete(true);
      setSuccessVisible(true);
      // Attach rejection handling immediately, while preserving the full success animation.
      const [result] = await Promise.all([
        fetchReceipt(owner.orderId).then(value => ({ value }), failure => ({ failure })),
        new Promise<void>(resolve => setTimeout(resolve, PAYMENT_SUCCESS_MS)),
      ]);
      if (!ownsOperation(owner)) return;
      if ('value' in result) {
        receiptOrderRef.current = owner.orderId;
        setReceipt(result.value);
      } else {
        const message = apiError(result.failure);
        setError(message);
        push({ message, type: 'error', at: new Date().toISOString() });
      }
      setSuccessVisible(false);
      if (printOnClose) await printGoodsReceipt(owner);
    } finally {
      if (paymentPendingRef.current === owner) paymentPendingRef.current = null;
    }
  };

  // The system print window opens over the receipt, once the success card has closed.
  const printGoodsReceipt = async (owner: OperationOwner) => {
    if (printPendingRef.current) return;
    printPendingRef.current = owner;
    setPrintingDirect(true);
    try {
      await printReceipt(owner.orderId, { nonFiscal: true });
    } catch (failure) {
      if (ownsOperation(owner)) {
        setRetryNonFiscalPrint(true);
        setError(apiError(failure));
      }
    } finally {
      if (mountedRef.current) setPrintingDirect(false);
      if (printPendingRef.current === owner) printPendingRef.current = null;
    }
  };

  // PWA PaymentModal.loadReceipt: after a saved payment the receipt can be requested again.
  const reloadReceipt = async () => {
    if (receiptLoading) return;
    const owner = operationOwner(activeOrder.id);
    setReceiptLoading(true);
    setError('');
    try {
      const value = await fetchReceipt(owner.orderId);
      if (!ownsOperation(owner)) return;
      receiptOrderRef.current = owner.orderId;
      setReceipt(value);
    } catch (failure) {
      if (ownsOperation(owner)) setError(apiError(failure));
    } finally {
      if (mountedRef.current) setReceiptLoading(false);
    }
  };

  const requestPrint = async () => {
    if (!currentReceipt || printPendingRef.current || (!canPrint && (!activeOrder.waiter || !canAction('requestReceiptPrints')))) return;
    const owner = operationOwner(activeOrder.id);
    if (!ownsOperation(owner)) return;
    printPendingRef.current = owner;
    setError('');
    try {
      if (canPrint) {
        setPrintingDirect(true);
        await printReceipt(owner.orderId, { nonFiscal: retryNonFiscalPrint });
        if (ownsOperation(owner)) close();
        return;
      }
      const request = await print.mutateAsync({ orderId: owner.orderId, type: 'receipt' });
      if (!ownsOperation(owner)) return;
      beginPrint(request, currentReceipt);
      push({ message: 'Заявка на печать отправлена на кассу', type: 'success', at: new Date().toISOString() });
      close();
    } catch (e) {
      if (ownsOperation(owner)) {
        const message = apiError(e);
        setError(message);
        push({ message, type: 'error', at: new Date().toISOString() });
      }
    } finally {
      setPrintingDirect(false);
      if (printPendingRef.current === owner) printPendingRef.current = null;
    }
  };

  const submit = () => {
    if (confirmDisabled || !selected) return;
    setError('');
    const payload: PaymentPayload = mixedSelected
      ? { orderId: activeOrder.id, method: 'mixed', cashAmount: mixedAmounts.cash, qrAmount: mixedAmounts.qr, cardAmount: mixedAmounts.card }
      : { orderId: activeOrder.id, method: selected };
    void completePayment(payload).catch(() => undefined);
  };

  const confirmTender = (amounts: TenderAmounts, active: TenderMethod) => {
    const used = (Object.keys(amounts) as TenderMethod[]).filter((method) => amounts[method] > 0);
    const payload: PaymentPayload = used.length > 1
      ? { orderId: activeOrder.id, method: 'mixed', cashAmount: amounts.cash, qrAmount: amounts.qr, cardAmount: amounts.card }
      : { orderId: activeOrder.id, method: used[0] ?? active };
    void completePayment(payload).catch(() => undefined);
  };

  const handleSplitComplete = ({ payments }: { payments: SplitPart[] }) => {
    setError('');
    const splitMethod = splitPaymentMethod(payments);
    if (!splitMethod) return Promise.resolve();
    const payload: PaymentPayload = payments.length > 1
      ? { orderId: activeOrder.id, method: splitMethod, splitPayments: payments }
      : { orderId: activeOrder.id, method: splitMethod };
    return completePayment(payload);
  };

  // Один BottomSheet остаётся смонтированным на всём пути оплаты. Раньше лист
  // оплаты закрывался на показе успеха, а лист чека создавался заново — из-за
  // этого пользователь видел второй «въезд» снизу после оплаты.
  const splitItems = onSplitItems && canAcceptPayment && !isPaymentComplete && !splitOpen && !pay.isPending
    ? () => {
      if (!paymentPendingRef.current && !printPendingRef.current) onSplitItems(activeOrder);
    } : undefined;
  const showReceipt = !!currentReceipt && !showSuccess;
  const showReceiptError = isPaymentComplete && !showSuccess && !currentReceipt;
  const wide = width >= 768 && !isPaymentComplete;
  // PWA .mobile-payment: 14 at the sides, the body and its footer pad 10 / 9 vertically inside the sheet.
  const mobilePayment = !wide && !showSuccess && !isPaymentComplete;
  // PWA .mobile-payment-qr-space img: min(100%, free height, 440px) in a 90dvh sheet no wider than 448.
  const qrSize = Math.max(160, Math.min(Math.min(width, 448) - 28, 440, height * 0.9 - 380));
  // «По сумме» / «Поровну» из подробного заказа: до оплаты виден только лист разделения.
  const splitOnly = !!initialSplitMode && !isPaymentComplete;
  const requiresCashShift = visible && total > 0 && canManageCashShift && cashShift.data?.enabled && !cashShift.data.current && !pay.isPending;
  if (requiresCashShift) {
    return <CashShiftForm till={wide} current={null} endpoint="/cash-shifts" onClose={close} onComplete={() => setError('')} />;
  }

  const repriced = () => { setError(''); setDraft(EMPTY_TENDERS); };
  const discountControl = () => <>
    <CheckoutDiscount discount={discount} busy={pay.isPending} onChange={repriced} />
    {!discount.blocked ? <CheckoutClient state={client} busy={pay.isPending} onChange={repriced} style={styles.client} /> : null}
  </>;
  const printLabel = <Text style={styles.printOptionText} translate>Напечатать товарный чек</Text>;
  const printOption = !canPrint ? null : till
    ? <PosCheckbox checked={printOnClose} onChange={setPrintChoice} disabled={pay.isPending} style={styles.tillPrintOption}>{printLabel}</PosCheckbox>
    : <FormCheckbox checked={printOnClose} onChange={setPrintChoice} disabled={pay.isPending}
      accessibilityLabel={tr('Напечатать товарный чек')} style={styles.printOption}>{printLabel}</FormCheckbox>;
  // A changed discount changes every share, so the split starts again (nothing is paid until all shares are).
  const splitSheet = (open: boolean) => (
    <SplitBillSheet
      key={`${activeOrder.id}:${splitOnly ? initialSplitMode : splitMode}:${priceKey}`}
      visible={open}
      mode={splitOnly ? initialSplitMode : splitMode}
      instantDismiss={showSuccess || isPaymentComplete}
      orderId={activeOrder.id}
      total={total}
      paymentMethods={enabled}
      qrAvailable={!!qrSrc}
      tablet={width >= 768}
      submitting={pay.isPending || !priceReady}
      discount={discountControl()}
      printOption={printOption}
      onClose={splitOnly ? close : () => setSplitOpen(false)}
      onComplete={handleSplitComplete}
    />
  );

  return (
    <PaymentSuccessShown.Provider value={showSuccess}>
      <PaymentSuccessModal visible={visible && showSuccess}>{showSuccess ? <PaymentSuccessContent total={total} /> : null}</PaymentSuccessModal>
      {splitOnly ? splitSheet(visible) : null}
      <BottomSheet
        // The success card sits in the middle of the screen; the sheet returns with the receipt.
        visible={visible && !splitOnly && !showSuccess}
        ownerKey={activeOrder.id}
        onClose={close}
        fullScreen={wide}
        dismissible={!pay.isPending && !splitOpen && !printingDirect}
        hideHandle={wide}
        draggable={!wide}
        panelStyle={wide ? { width: '100%', maxWidth: undefined } : { maxWidth: 448 }}
        paddingBottomInset={wide ? 0 : undefined}
        onDismiss={() => { if (mountedRef.current && !visibleRef.current) setRenderOrder(null); }}
        presentation={showSuccess ? 'center' : 'bottom'}
        contentKey={showSuccess ? 'success' : showReceipt ? 'receipt' : 'payment'}
        hideHeader={showSuccess}
        bodyStyle={showSuccess || wide ? { paddingHorizontal: 0, paddingVertical: 0 } : mobilePayment ? styles.mobilePaymentBody : undefined}
        footerStyle={mobilePayment ? styles.mobilePaymentFooter : undefined}
        title={isPaymentComplete ? 'Оплата принята' : wide ? `${tr('Оплата заказа')} · ${displayOrderNumber(activeOrder.orderNumber)}` : 'Оплата заказа'}
        footer={
          showSuccess || wide ? undefined : showReceipt ? (
            <View style={styles.receiptActions}>
              <Button title="Готово" variant="secondary" onPress={close} style={{ flex: 1 }} />
              {canPrint || activeOrder.waiter && canAction('requestReceiptPrints') ? <Button icon="adminPrinter" title={retryNonFiscalPrint ? 'Напечатать товарный чек' : 'Печать чека'} fontWeight="600" loading={printingDirect || print.isPending} onPress={() => void requestPrint()} style={{ flex: 1 }} /> : null}
            </View>
          ) : isPaymentComplete ? (
            <View style={styles.retryActions}>
              <Button title="Готово" variant="secondary" size="md" onPress={close} />
              <Button title="Загрузить чек повторно" size="md" loading={receiptLoading} disabled={receiptLoading}
                onPress={() => void reloadReceipt()} />
            </View>
          ) : (
            // PWA mobile-payment-footer: одна кнопка на всю ширину; разделение счёта — из подробного заказа.
            <View style={styles.payActions}>
              {printOption}
              <Button
                title={`${tr(qrSelected || mixedSelected ? 'Оплачено' : 'Принять оплату')} · ${money(total)}`}
                onPress={submit}
                fontWeight="600"
                loading={pay.isPending}
                disabled={confirmDisabled}
                style={{ paddingHorizontal: 4 }}
              />
            </View>
          )
        }
      >
        {showSuccess ? <PaymentSuccessContent total={total} /> : wide ? (
          <SheetScrollView keyboardShouldPersistTaps="always" contentContainerStyle={{ flexGrow: 1 }}>
            <WidePayment key={`${activeOrder.id}:${operationEpoch.current}:${priceKey}`} order={activeOrder}
              total={total} ready={priceReady} discount={discountControl()} enabled={enabled} qrConfigured={!!qrSrc} qrUrl={qrSrc}
              served={allActiveItemsServed} busy={pay.isPending || !canAcceptPayment} error={error} splitOpen={splitOpen} printOption={printOption}
              onSplitAmount={(mode) => { setSplitMode(mode); setSplitOpen(true); }} onSplitItems={splitItems} onConfirm={confirmTender} />
          </SheetScrollView>
        ) : <SheetScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{showReceipt && currentReceipt ? <ReceiptContent receipt={currentReceipt} error={error} location={orderLocation(activeOrder)} directPrint={!activeOrder.waiter && !canPrint} /> : showReceiptError ? <PaymentReceiptErrorContent error={error} /> : <>
        <View style={styles.controls}>
          <Text style={styles.subtitle}>
            {orderLocation(activeOrder)} · {displayOrderNumber(activeOrder.orderNumber)}
          </Text>

          <View style={styles.totalBlock}>
            <Text style={styles.totalLabel} translate>К оплате</Text>
            <Text style={styles.totalValue}>{money(total)}</Text>
          </View>
          {discountControl()}

          {!allActiveItemsServed ? (
            <Text accessibilityRole="alert" style={styles.warningText} translate>Нельзя принять оплату: есть неподанные блюда.</Text>
          ) : null}

          {tabs.length ? <View accessibilityLabel="Способ оплаты">
            <Text style={styles.sectionLabel} translate>Способ оплаты</Text>
            <View style={styles.tabs}>
              {tabs.map((item) => {
                const active = selected === item.key;
                return (
                  <FastPressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled: pay.isPending }}
                    disabled={pay.isPending}
                    onPress={() => setTab(item.key)}
                    style={[styles.tab, active && styles.tabActive]}
                  >
                    <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={2} translate>
                      {item.label}
                    </Text>
                  </FastPressable>
                );
              })}
            </View>
          </View> : <Text style={styles.noMethods} translate>Нет доступных способов оплаты</Text>}
        </View>

        <View style={styles.content}>
          {qrSelected ? (
            qrSrc ? (
              <View style={styles.qrBox}>
                <Text style={styles.qrHint} translate>Покажите QR-код клиенту для оплаты</Text>
                {/* PWA bg-paper: a transparent PNG code stays on white in the dark theme too. */}
                <PaperView style={[styles.qrTile, { width: qrSize, height: qrSize }]}>
                  <QrCodeImage uri={qrSrc} />
                </PaperView>
                <Text style={styles.qrWaiting} translate>Ожидание оплаты</Text>
              </View>
            ) : (
              <Text accessibilityRole="alert" style={styles.warningText} translate>QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты.</Text>
            )
          ) : mixedSelected ? (
            <View>
              <View style={styles.mixedFields}>
                {mixedRows.map(({ key, label }) => (
                  <View key={key} style={styles.mixedRow}>
                    {nonCashSwitch && key !== 'cash' ? <View accessibilityRole="radiogroup" accessibilityLabel={tr('Безналичная часть')} style={styles.nonCashSwitch}>
                      {(['qr', 'card'] as const).map((option) => <FastPressable key={option} accessibilityRole="radio"
                        accessibilityState={{ checked: nonCash === option }} onPress={() => switchNonCash(option)}
                        style={[styles.nonCashOption, nonCash === option && styles.nonCashOptionActive]}>
                        <Text style={[styles.nonCashText, nonCash === option && styles.nonCashTextActive]} translate>{option === 'card' ? 'Карта' : 'QR'}</Text>
                      </FastPressable>)}
                    </View> : <Text style={styles.mixedLabel} translate>{label}</Text>}
                    <TextInput
                      accessibilityLabel={label}
                      value={draft[key]}
                      onChangeText={(value) => changeTender(key, value)}
                      keyboardType="decimal-pad"
                      placeholder="0"
                      placeholderTextColor={colors.textLight}
                      style={styles.mixedInput}
                    />
                  </View>
                ))}
              </View>
              <View style={styles.mixedSummary}>
                <View style={styles.mixedSummaryRow}>
                  <Text style={styles.mixedSummaryLabel} translate>Осталось</Text>
                  <Text style={[styles.mixedSummaryValue, remaining === 0 && styles.mixedSuccess, over && styles.mixedDanger]}>
                    {money(Math.max(0, remaining))}
                  </Text>
                </View>
                {!over && change > 0 ? (
                  <View style={styles.mixedSummaryRow}>
                    <Text style={styles.mixedSummaryLabel} translate>Сдача</Text>
                    <Text style={styles.mixedChange}>{money(change)}</Text>
                  </View>
                ) : null}
              </View>
              {entered.qr > 0 && qrSrc ? <PaymentQrPreview url={qrSrc} /> : null}
              {over ? (
                <Text style={styles.mixedError} translate>Сумма превышает итог заказа</Text>
              ) : (
                <Text style={styles.mixedHint} translate>Сумма должна совпадать с итогом заказа</Text>
              )}
            </View>
          ) : null}
          {error ? <Text style={styles.paymentError} accessibilityRole="alert">{error}</Text> : null}
        </View>
        </>}</SheetScrollView>}
      {splitOnly ? null : splitSheet(splitOpen)}
      </BottomSheet>


    </PaymentSuccessShown.Provider>
  );
}

function ReceiptContent({
  receipt,
  error,
  location,
  directPrint,
}: {
  receipt: Receipt;
  error?: string;
  location: string;
  directPrint: boolean;
}) {
  const header = receiptHeader(receipt);
  const language = receiptPrintSettings(receipt).receiptLanguage;
  const label = (text: string) => translate(text, language);
  const footerText = receiptFooterText(receipt.thanks, language);
  const paymentParts = receiptPaymentParts(receipt);
  // PWA PaymentModal receipt: rounded-xl border p-4 text-sm, labels in the receipt language, no logo.
  return (
    <>
      <View style={styles.receiptBox}>
        {header.cafeName ? <Text style={styles.receiptCafe} numberOfLines={2}>{header.cafeName}</Text> : null}
        {header.address ? <Text style={styles.receiptMeta}>{header.address}</Text> : null}
        {header.phones ? <Text style={styles.receiptMeta}>{header.phones}</Text> : null}
        <Text style={[styles.receiptMeta, styles.receiptOrderLine]}>
          {displayOrderNumber(receipt.orderNumber)} · {location}
        </Text>
        {directPrint ? <Text style={[styles.receiptMeta, styles.receiptOrderLine]} translate>Чек можно напечатать на кассе.</Text> : null}
        <View style={styles.receiptItems}>
          {receipt.items.map((item, index) => (
            <View key={`${item.dishNameSnapshot}-${index}`} style={styles.receiptItemRow}>
              <Text style={styles.receiptItemName} numberOfLines={item.modifiers?.length ? undefined : 2}>
                {orderItemDisplayName(item)} <Text style={styles.receiptQty}>×{item.quantity}</Text>
                {receiptModifierLines(item).map((line) => <Text key={line} style={styles.receiptModifier}>{`\n${line}`}</Text>)}
              </Text>
              <Text style={styles.receiptItemPrice}>{money(item.finalPrice)}</Text>
            </View>
          ))}
        </View>
        {/* PWA PaymentModal: при скидке — сумма до скидки и сама скидка над обслуживанием. */}
        {Number(receipt.discountAmount) > 0 ? <View style={styles.receiptDiscount}>
          <View style={styles.receiptPlainRow}>
            <Text style={styles.receiptLineText}>{label('Сумма')}</Text><Text style={styles.receiptLineText}>{money(receipt.totalAmount)}</Text>
          </View>
          {discountLines(receipt).map(({ name, label: kind, amount }, index) => <View key={index} style={styles.receiptPlainRow}>
            <Text style={[styles.receiptLineText, styles.receiptDiscountName]}>{name ?? label(kind)}</Text><Text style={styles.receiptLineText}>−{money(amount)}</Text>
          </View>)}
        </View> : null}
        {Number(receipt.serviceChargeAmount) > 0 ? (
          <View style={styles.receiptLine}>
            <Text style={styles.receiptLineText}>{label('Обслуживание')}</Text>
            <Text style={styles.receiptLineText}>{money(receipt.serviceChargeAmount)}</Text>
          </View>
        ) : null}
        {Number(receipt.deliveryFee) > 0 && <View style={styles.receiptPlainRow}>
          <Text style={styles.receiptPlainText}>{label('Доставка')}</Text><Text style={styles.receiptPlainText}>{money(receipt.deliveryFee ?? 0)}</Text>
        </View>}
        {receipt.packagingCharges?.map((line, index) => <View key={`${line.ingredientId ?? line.name}-${index}`} style={styles.receiptPlainRow}>
          <Text style={styles.receiptPlainText}>{label('Упаковка')}: {line.name} × {Number(line.quantity)}</Text><Text style={styles.receiptPlainText}>{money(line.amount)}</Text>
        </View>)}
        {Number(receipt.roundingAmount) > 0 ? (
          <View style={[styles.receiptPlainRow, styles.receiptRounding]}>
            <Text style={styles.receiptLineText}>{label('Округление')}</Text>
            <Text style={styles.receiptLineText}>−{money(receipt.roundingAmount ?? 0)}</Text>
          </View>
        ) : null}
        <View style={styles.receiptTotal}>
          <Text style={styles.receiptTotalLabel}>{label('Итого')}</Text>
          <Text style={styles.receiptTotalValue}>{money(receipt.finalAmount)}</Text>
        </View>
        {receipt.taxes?.map((tax) => <View key={tax.id} style={styles.receiptTax}>
          <Text style={styles.receiptTaxText}>{label('В т. ч.')} {tax.name} ({taxRateLabel(tax.rate)})</Text>
          <Text style={styles.receiptTaxText}>{money(tax.amount)}</Text>
        </View>)}
        {receiptTaxTotals(receipt).map((tax) => <View key={tax.id} style={styles.receiptTax}>
          <Text style={[styles.receiptPlainText, styles.receiptDiscountName]}>{label('Продажи по налогу')} · {tax.name} ({taxRateLabel(tax.rate)})</Text>
          <Text style={styles.receiptPlainText}>{money(tax.salesAmount ?? 0)}</Text>
        </View>)}
        {receipt.receiptPrintComment && receipt.comment
          ? <Text style={[styles.receiptPlainText, styles.receiptComment]}>{label('Комментарий')}: {receipt.comment}</Text> : null}
        {isSplitPayment(receipt) && receipt.payments?.length ? (
          <View style={styles.receiptPayments}>
            <View style={styles.receiptPaymentRow}>
              <Text style={styles.receiptPaymentTitle}>{label('Раздельная оплата')}</Text>
              <Text style={styles.receiptPaymentTitle}>{money(receipt.finalAmount)}</Text>
            </View>
            {receipt.payments.map((payment, index) => (
              <View key={`${payment.method}-${index}`} style={styles.receiptPaymentRow}>
                <Text style={styles.receiptPaymentLabel}>
                  {label('Платёж')} {index + 1} — {label(paymentMethodLabel(payment.method))}
                </Text>
                <Text style={styles.receiptPaymentAmount}>{money(payment.amount)}</Text>
              </View>
            ))}
          </View>
        ) : paymentParts.length ? (
          <View style={styles.receiptPayments}>
            <Text style={styles.receiptPaymentTitle}>{label('Оплата')}</Text>
            {paymentParts.map((payment, index) => (
              <View key={`${payment.method}-${index}`} style={styles.receiptPaymentRow}>
                <Text style={styles.receiptPaymentLabel}>{label(paymentMethodLabel(payment.method))}</Text>
                <Text style={styles.receiptPaymentAmount}>{money(payment.amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {receipt.loyalty ? <View style={styles.receiptDiscount}>
          <View style={styles.receiptPlainRow}>
            <Text style={styles.receiptLineText}>{label('Клиент')}</Text><Text style={[styles.receiptLineText, styles.receiptDiscountName]}>{receipt.loyalty.client}</Text>
          </View>
          {Number(receipt.loyalty.earned) > 0 ? <View style={styles.receiptPlainRow}>
            <Text style={styles.receiptLineText}>{label('Начислено бонусов')}</Text><Text style={styles.receiptLineText}>+{money(receipt.loyalty.earned)}</Text>
          </View> : null}
        </View> : null}
        {footerText ? <Text style={styles.receiptFooter}>{footerText}</Text> : null}
      </View>
      {error ? <Text style={styles.inlineError}>{error}</Text> : null}
    </>
  );
}

/**
 * True while the success card is up. The payment sheet slides away with its last content frozen,
 * so a split sheet nested in it reads this live value to close along with it.
 */
const PaymentSuccessShown = React.createContext(false);

function PaymentSuccessContent({ total }: { total: number }) {
  const till = usePosPalette();
  const cardSurface = useThemedStyle(styles.successCard);
  const iconSurface = useThemedStyle(styles.successIcon);
  const reduceMotion = useReducedMotion();
  const card = useSharedValue(0);
  const check = useSharedValue(0.4);
  const checkOpacity = useSharedValue(0);

  React.useEffect(() => {
    if (reduceMotion) { card.value = 1; check.value = 1; checkOpacity.value = 1; return; }
    card.value = 0;
    check.value = 0.4;
    checkOpacity.value = 0;
    card.value = withTiming(1, {
      duration: cardPopTiming.enterMs,
      easing: cardPopTiming.easing,
    });
    check.value = withDelay(
      120,
      withSequence(
        withTiming(1.12, { duration: 270, easing: cardPopTiming.easing }),
        withTiming(1, { duration: 180, easing: cardPopTiming.easing }),
      ),
    );
    checkOpacity.value = withDelay(120, withTiming(1, { duration: 270, easing: cardPopTiming.easing }));
  }, [card, check, checkOpacity, reduceMotion]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: card.value,
    transform: [
      { scale: interpolate(card.value, [0, 1], [0.94, 1]) },
      { translateY: interpolate(card.value, [0, 1], [8, 0]) },
    ],
  }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: checkOpacity.value,
    transform: [{ scale: check.value }],
  }));

  return (
    <View style={styles.successContent}>
      <Animated.View style={[cardSurface, till && { backgroundColor: till.dark, borderRadius: 6 }, cardStyle]}>
        <Animated.View style={[iconSurface, checkStyle]}>
          <PwaIcon name="check" size={34} color={colors.success} strokeWidth={2.5} />
        </Animated.View>
        <Text style={styles.successTitle} translate>Оплата принята</Text>
        <Text style={styles.successText} translate>Платёж успешно подтверждён</Text>
        <Text style={styles.successAmount}>{money(total)}</Text>
        <View style={styles.successProgress}>
          <ActivityIndicator size="small" color={colors.textLight} />
          <Text style={styles.successProgressText} translate>Переходим к чеку…</Text>
        </View>
      </Animated.View>
    </View>
  );
}

function PaymentReceiptErrorContent({ error }: { error: string }) {
  return (
    <View>
      <Text style={styles.paymentCompleteText} translate>Не удалось загрузить чек. Оплата уже сохранена.</Text>
      {error ? <Text accessibilityRole="alert" style={styles.paymentCompleteError}>{error}</Text> : null}
    </View>
  );
}

function SplitBillSheet({
  visible: requested,
  mode = 'amount',
  instantDismiss,
  orderId,
  total,
  paymentMethods,
  qrAvailable,
  tablet,
  submitting,
  discount,
  printOption,
  onClose,
  onComplete,
}: {
  visible: boolean;
  mode?: AmountSplitMode;
  instantDismiss: boolean;
  orderId: string;
  total: number;
  paymentMethods: PaymentMethod[];
  qrAvailable: boolean;
  tablet?: boolean;
  submitting: boolean;
  /** «Скидки и акции»: the shares split the check with the chosen promotion. */
  discount?: React.ReactNode;
  /** «Напечатать товарный чек». */
  printOption?: React.ReactNode;
  onClose: () => void;
  onComplete: (totals: { payments: SplitPart[] }) => Promise<void>;
}) {
  // The payment sheet keeps its last content while it steps aside; the split must still close.
  const successShown = React.useContext(PaymentSuccessShown);
  const visible = requested && !successShown;
  const till = usePosPalette();
  const t = useT();
  // PWA: QR предлагается только с загруженным QR-кодом; «Смешанная» — при двух и более способах.
  const tenders = useMemo(() => tenderMethods(paymentMethods, qrAvailable), [paymentMethods, qrAvailable]);
  const availableMethods = useMemo(() => {
    const methods: { key: SplitMethod; label: string }[] = [...tenders];
    if (tenders.length >= 2) methods.push({ key: 'mixed', label: METHOD_LABELS.mixed });
    return methods;
  }, [tenders]);
  const allowed = (method: SplitMethod) => availableMethods.some(({ key }) => key === method);
  const defaultMethod: SplitMethod = allowed('cash') ? 'cash' : availableMethods[0]?.key ?? 'qr';
  const emptyPayment = () => ({ method: defaultMethod, tenders: EMPTY_TENDERS, paid: false });
  const [count, setCount] = useState(2);
  const [completionError, setCompletionError] = useState('');
  const completionOwner = React.useRef({ orderId, epoch: 0, pending: false, mounted: true });
  if (completionOwner.current.orderId !== orderId) {
    completionOwner.current = { orderId, epoch: completionOwner.current.epoch + 1, pending: false, mounted: true };
  }
  const [completing, setCompleting] = useState(false);
  const [payments, setPayments] = useState(() => Array.from({ length: 2 }, emptyPayment));
  const [amountInputs, setAmountInputs] = useState(() => splitAmounts(total, 2));
  const maxShares = maxSplitShares(total);

  React.useEffect(() => {
    setCount(2);
    setCompletionError('');
    setCompleting(false);
    setPayments(Array.from({ length: 2 }, emptyPayment));
    setAmountInputs(splitAmounts(total, 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);
  React.useEffect(() => {
    completionOwner.current.mounted = true;
    return () => { completionOwner.current.mounted = false; };
  }, []);

  const amounts = useMemo(() => amountInputs.map((value) => round2(amountValue(value))), [amountInputs]);
  const assignedValid = validSplitAmounts(total, amounts);
  const anyPaid = payments.some((payment) => payment.paid);
  const paidSum = payments.reduce((sum, payment, index) => (payment.paid ? sum + amounts[index] : sum), 0);
  const remaining = round2(total - paidSum);
  const busy = submitting || completing;
  const mixedParts = (payment: { tenders: Record<TenderMethod, string> }) => tenders.flatMap(({ key }) => {
    const amount = round2(amountValue(payment.tenders[key]));
    return amount > 0 ? [{ method: key, amount }] : [];
  });
  const invalidPaidMethod = payments.some((payment) => payment.paid && (!allowed(payment.method)
    || (payment.method === 'mixed' && (['cash', 'card', 'qr'] as TenderMethod[])
      .some((key) => amountValue(payment.tenders[key]) > 0 && !tenders.some((tender) => tender.key === key)))));

  React.useEffect(() => {
    if (busy) return;
    setPayments((current) => {
      let changed = false;
      const next = current.map((payment) => {
        if (payment.paid || allowed(payment.method) || !availableMethods.length) return payment;
        changed = true;
        return { ...payment, method: defaultMethod, tenders: EMPTY_TENDERS };
      });
      return changed ? next : current;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableMethods, defaultMethod, busy]);

  React.useEffect(() => {
    // Keep already accepted parts if the order changes while the sheet is open.
    // The remaining editable parts must be reconciled with the new total.
    if (!anyPaid) setAmountInputs(splitAmounts(total, count));
  }, [total, count, anyPaid]);

  const changeCount = (next: number) => {
    if (anyPaid || busy) return;
    const normalized = Math.max(2, Math.min(maxShares, next));
    setCount(normalized);
    setPayments(Array.from({ length: normalized }, emptyPayment));
    setAmountInputs(splitAmounts(total, normalized));
  };

  const patchPayment = (index: number, patch: Partial<{ method: SplitMethod; tenders: Record<TenderMethod, string> }>) => {
    if (busy || payments[index]?.paid || (patch.method && !allowed(patch.method))) return;
    setPayments((current) => current.map((payment, i) => (i === index ? { ...payment, ...patch } : payment)));
  };

  const onAmountChange = (index: number, value: string) => {
    if (payments[index]?.paid || busy || mode === 'equal') return;
    const clean = normalizeAmount(value);
    if (clean === null) return;
    setAmountInputs((current) => adjustSplitAmount(current, index, clean, payments.map(({ paid }) => paid), total));
  };

  const changeTender = (index: number, method: TenderMethod, value: string) => {
    const clean = normalizeAmount(value);
    if (clean === null) return;
    const other = tenders.length === 2 ? tenders.find(({ key }) => key !== method)?.key : undefined;
    patchPayment(index, { tenders: {
      ...payments[index].tenders,
      [method]: clean,
      ...(other && { [other]: clean === '' ? '' : String(Math.max(0, splitCents(amounts[index]) - splitCents(Number(clean))) / 100) }),
    } });
  };

  const canPay = (index: number) => {
    const payment = payments[index];
    if (!payment || payment.paid || amounts[index] <= 0 || !assignedValid || invalidPaidMethod || !allowed(payment.method)) return false;
    if (payment.method !== 'mixed') return true;
    const parts = mixedParts(payment);
    return parts.length >= 2 && parts.reduce((sum, { amount }) => sum + splitCents(amount), 0) === splitCents(amounts[index]);
  };

  const payOne = async (index: number) => {
    if (!canPay(index) || busy || completionOwner.current.pending) return;
    setCompletionError('');
    const next = payments.map((payment, i) => (i === index ? { ...payment, paid: true } : payment));
    setPayments(next);
    if (!next.every((payment) => payment.paid)) return;

    const splitParts: SplitPart[] = [];
    next.forEach((payment, i) => {
      if (payment.method !== 'mixed') splitParts.push({ method: payment.method, amount: amounts[i] });
      else splitParts.push(...mixedParts(payment));
    });

    const owner = completionOwner.current;
    owner.pending = true;
    setCompleting(true);
    try {
      await onComplete({ payments: splitParts });
    } catch (error) {
      if (completionOwner.current === owner && owner.mounted) {
        // The server did not confirm the combined payment; let the waiter retry
        // without losing the parts already marked before this last attempt.
        setPayments((current) => current.map((payment, i) => i === index ? { ...payment, paid: false } : payment));
        setCompletionError(apiError(error));
      }
    } finally {
      owner.pending = false;
      if (completionOwner.current === owner && owner.mounted) setCompleting(false);
    }
  };

  const unmark = (index: number) => {
    if (busy) return;
    setPayments((current) => current.map((payment, i) => i === index ? { ...payment, paid: false } : payment));
    setCompletionError('');
  };

  return (
    <BottomSheet visible={visible} onClose={() => { if (!busy) onClose(); }} dismissible={!busy} title="Разделение счёта"
      modal={tablet ? 576 : undefined} dialogFrom={768} till animationPreset={instantDismiss ? 'default' : 'split'}
      maxHeight={tablet ? '92%' : '88%'} panelStyle={{ maxWidth: tablet ? 576 : 448 }} footerStyle={tablet ? styles.splitFooterTablet : styles.splitFooter}
      footer={<>
        <Text style={styles.splitHint} translate>Осталось к оплате</Text>
        {busy ? <ActivityIndicator color={colors.primary} style={styles.splitSpinner} /> : (
          <Text style={[styles.splitRemaining, remaining <= 0 && { color: colors.success }]}>
            {money(Math.max(0, remaining))}
          </Text>
        )}
      </>}>
      {completionError ? <Text style={styles.splitError} accessibilityRole="alert">{completionError}</Text> : null}
      {invalidPaidMethod ? <Text style={styles.splitError} accessibilityRole="alert" translate>Способ оплаты отмеченного платежа отключён</Text> : null}
      {!availableMethods.length ? <Text style={styles.splitError} accessibilityRole="alert" translate>Нет доступных способов оплаты</Text> : null}
      <Text style={styles.splitIntro} translate>Заказ закроется после оплаты всех частей.</Text>
      {discount ? <View style={styles.splitDiscount}>{discount}</View> : null}
      {printOption}
      <View style={styles.splitHeader}>
        <View>
          <Text style={styles.splitHint} translate>Сумма к оплате</Text>
          <Text style={styles.splitTotal}>{money(total)}</Text>
        </View>
        <View style={styles.counter} accessibilityLabel={mode === 'equal' ? t('Количество гостей') : undefined}>
          <CounterButton label="−" disabled={anyPaid || count <= 2} onPress={() => changeCount(count - 1)} />
          <Text style={styles.counterValue}>{count}</Text>
          <CounterButton label="+" disabled={anyPaid || count >= maxShares} onPress={() => changeCount(count + 1)} />
        </View>
      </View>

      <SheetScrollView
        showsVerticalScrollIndicator={false}
        style={{ flexShrink: 1, minHeight: 0 }}
        keyboardShouldPersistTaps="handled"
      >
          <View style={styles.splitList}>
            {payments.map((payment, index) => (
              <View
                key={index}
                style={[
                  styles.splitCard,
                  payment.paid && styles.splitCardPaid,
                  till && [styles.splitCardTill, { backgroundColor: till.tile, borderColor: payment.paid ? till.green : till.tile }],
                ]}
              >
                <View style={styles.splitTopRow}>
                  <Text style={styles.splitTitle}>{t(mode === 'equal' ? 'Гость' : 'Платёж')} {index + 1}</Text>
                  {payment.paid || mode === 'equal' ? (
                    <Text style={styles.splitAmountText}>{money(amounts[index])}</Text>
                  ) : (
                    <View style={styles.splitAmountWrap}>
                      <TextInput
                        accessibilityLabel={t('Сумма платежа')}
                        value={amountInputs[index] ?? ''}
                        onChangeText={(value) => onAmountChange(index, value)}
                        keyboardType="decimal-pad"
                        editable={!busy}
                        style={[styles.splitAmountInput, till && styles.splitAmountInputTill]}
                      />
                      <Text style={styles.splitAmountCurrency} translate>с</Text>
                    </View>
                  )}
                </View>

                {payment.paid ? (
                  <View style={styles.paidRow}>
                    <PwaIcon name="check" size={16} color={colors.success} strokeWidth={2.5} />
                    <Text style={styles.paidText}>{t('Оплачен')} · {t(SPLIT_METHOD_LABELS[payment.method])}</Text>
                    <FastPressable disabled={busy} onPress={() => unmark(index)} style={styles.unmarkButton}>
                      <Text style={styles.unmarkText} translate>Снять отметку</Text>
                    </FastPressable>
                  </View>
                ) : (
                  <>
                    <View style={styles.splitActionRow}>
                      <SplitMethodSelect
                        value={payment.method}
                        methods={availableMethods}
                        disabled={busy || availableMethods.length === 0}
                        onChange={(method) => patchPayment(index, { method, tenders: EMPTY_TENDERS })}
                      />
                      <Button
                        title={`${t('Оплатить')} · ${money(amounts[index])}`}
                        size="md"
                        fontWeight="600"
                        onPress={() => void payOne(index)}
                        loading={busy && index === payments.findIndex((item) => !item.paid)}
                        disabled={!canPay(index) || busy}
                        style={styles.splitPayButton}
                      />
                    </View>

                    {payment.method === 'mixed' ? (
                      <View style={styles.splitMixedGrid}>
                        {tenders.map(({ key, label }) => (
                          <View key={key} style={styles.splitMixedCell}>
                            <Text style={styles.splitInputLabel} translate>{label}</Text>
                            <TextInput
                              accessibilityLabel={label}
                              value={payment.tenders[key]}
                              editable={!busy}
                              onChangeText={(value) => changeTender(index, key, value)}
                              keyboardType="decimal-pad"
                              placeholder="0"
                              placeholderTextColor={colors.textLight}
                              style={styles.splitMixedInput}
                            />
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {qrAvailable && (payment.method === 'qr' || (payment.method === 'mixed' && amountValue(payment.tenders.qr) > 0))
                      ? <SplitQrPreview /> : null}
                  </>
                )}
              </View>
            ))}
          </View>
          {!assignedValid ? (
            <Text style={styles.splitAssignError} accessibilityRole="alert" translate>Укажите положительные суммы всех платежей. Вместе они должны составлять сумму заказа.</Text>
          ) : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

/** Сворачиваемый QR-код внутри платежа (PWA PaymentQrPreview). */
function SplitQrPreview() {
  const settings = usePublicSettings();
  const url = resolveQrSrc(settings.data?.qrImageUrl);
  return url ? <PaymentQrPreview url={url} /> : null;
}

function CounterButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const till = usePosPalette();
  return (
    <FastPressable
      disabled={disabled}
      onPress={onPress}
      style={till ? [styles.counterTile, { backgroundColor: till.tile }] : [styles.counterButton, disabled && { opacity: 0.4 }]}
    >
      <Text style={till ? [styles.counterTileText, { color: disabled ? till.off : till.ink }] : styles.counterButtonText} translate>{label}</Text>
    </FastPressable>
  );
}

/** PWA Select in a split card. The list floats over the sheet and opens upwards near the bottom
 * edge, so the sheet's scroll view and the panel no longer clip it under the last guest. */
function SplitMethodSelect({
  value,
  methods,
  disabled,
  onChange,
}: {
  value: SplitMethod;
  methods: { key: SplitMethod; label: string }[];
  disabled: boolean;
  onChange: (value: SplitMethod) => void;
}) {
  const till = usePosPalette();
  return (
    <View style={styles.methodSelectWrap}>
      <AnchoredDropdown
        label="Способ оплаты"
        disabled={disabled}
        buttonStyle={[styles.methodSelectTrigger, till && [styles.methodSelectTill, { backgroundColor: till.dark, borderColor: till.dark }]]}
        width={METHOD_MENU_WIDTH}
        height={methods.length * METHOD_OPTION_HEIGHT + 10}
        trigger={(open) => (
          <>
            <Text style={[styles.methodSelectText, till && { fontSize: 16 }]} numberOfLines={1} translate>
              {SPLIT_METHOD_LABELS[value]}
            </Text>
            <View style={open && menuStyles.chevronOpen}>
              <PwaIcon name="chevronDown" size={16} color={colors.textLight} strokeWidth={2} />
            </View>
          </>
        )}
      >
        {(close) => methods.map((method) => {
          const active = method.key === value;
          return (
            <FastPressable
              key={method.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => { onChange(method.key); close(); }}
              style={[styles.methodOption, menuStyles.option, active && styles.methodOptionActive]}
            >
              <Text style={[styles.methodOptionText, active && styles.methodOptionTextActive]} numberOfLines={1} translate>
                {method.label}
              </Text>
              {active ? <PwaIcon name="check" size={16} color={colors.primary} strokeWidth={2.2} /> : null}
            </FastPressable>
          );
        })}
      </AnchoredDropdown>
    </View>
  );
}

const menuStyles = StyleSheet.create({
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  option: { height: METHOD_OPTION_HEIGHT, minHeight: METHOD_OPTION_HEIGHT },
});

const styles = StyleSheet.create({
  // PWA mobile-payment.css: блок управления, по центру сумма, кнопки способов 42px / радиус 10.
  controls: { gap: 10, paddingTop: 10 },
  subtitle: { fontSize: 13, color: colors.textMuted },
  totalBlock: { alignItems: 'center', gap: 2 },
  totalLabel: { fontSize: 13, color: colors.textSecondary },
  totalValue: { fontSize: 28, lineHeight: 35, fontWeight: '700', color: colors.textPrimary },
  warningBox: {
    marginTop: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  warningText: { fontSize: fontSize.sm, color: colors.warning, lineHeight: 18 },
  sectionLabel: { fontSize: 13, fontWeight: '600', color: colors.textSecondary, marginBottom: spacing.sm },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  // [aria-pressed='true']: link border and text on primary / 7%.
  tabActive: { borderColor: colors.primary, backgroundColor: 'rgba(0, 91, 255, 0.07)' },
  tabText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  tabTextActive: { color: colors.primary },
  content: { marginTop: 10, paddingBottom: 10, gap: 8 },
  mobilePaymentBody: { paddingHorizontal: 14, paddingVertical: 0 },
  mobilePaymentFooter: { paddingHorizontal: 14, paddingTop: 0, paddingBottom: 0 },
  noMethods: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  paymentError: { fontSize: fontSize.sm, lineHeight: 20, color: colors.danger },
  qrWaiting: { fontSize: 13, lineHeight: 18, color: colors.textMuted, textAlign: 'center' },
  splitIntro: { marginBottom: spacing.md, fontSize: fontSize.sm, color: colors.textMuted },
  splitDiscount: { marginBottom: spacing.md },
  // PWA CheckoutClient mt-3.
  client: { marginTop: 12 },
  splitMixedCell: { flexBasis: '47%', flexGrow: 1 },
  unmarkButton: { marginLeft: 'auto', paddingVertical: 4 },
  unmarkText: { fontSize: fontSize.sm, color: colors.primary },
  // PWA .mobile-payment-qr: a borderless centred column with 5 px gaps; the code on a white 5 px tile padded 6.
  qrBox: { alignItems: 'center', gap: 5 },
  qrHint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, textAlign: 'center' },
  qrTile: { maxWidth: '100%', borderRadius: 5, padding: 6, backgroundColor: '#FFFFFF' },
  qrMissingBox: { minHeight: 0, padding: 16, borderColor: 'rgba(255,155,0,0.3)', backgroundColor: 'rgba(255,155,0,0.05)' },
  qrMissing: { fontSize: fontSize.sm, lineHeight: 20, color: colors.warning, textAlign: 'center' },
  // space-y-2 rounded-xl border bg-background p-3; inputs .input h-10 w-32 text-right.
  mixedFields: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 8 },
  mixedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  mixedLabel: { fontSize: fontSize.base, color: colors.textSecondary },
  // PWA: inline-flex rounded-lg bg-card p-0.5 ring-1 ring-border; options h-8 rounded-md px-3 text-sm font-medium.
  nonCashSwitch: { flexDirection: 'row', padding: 2, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  nonCashOption: { height: 32, paddingHorizontal: 12, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  nonCashOptionActive: { backgroundColor: colors.primary },
  nonCashText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  nonCashTextActive: { color: colors.white },
  mixedInput: {
    width: 128,
    height: 40,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: fontSize.base,
    color: colors.textPrimary,
    textAlign: 'right',
  },
  // mt-3 space-y-1.5 border-t pt-3 text-sm.
  mixedSummary: { marginTop: 12, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, gap: 6 },
  mixedSummaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
  mixedSummaryLabel: { fontSize: fontSize.sm, color: colors.textMuted },
  mixedSummaryValue: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  mixedChange: { fontSize: fontSize.sm, color: colors.textPrimary },
  mixedSuccess: { color: colors.success },
  mixedDanger: { color: colors.danger },
  mixedHint: { marginTop: 8, fontSize: fontSize.xs, lineHeight: 16, color: colors.textLight },
  mixedError: { marginTop: 8, fontSize: fontSize.sm, lineHeight: 20, color: colors.danger },
  inlineError: { marginTop: spacing.md, fontSize: fontSize.sm, color: colors.danger },
  payActions: { paddingVertical: 9 },
  // PWA label: py-2 text-sm, the box beside the text.
  printOption: { paddingVertical: spacing.sm },
  printOptionText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary },
  splitButton: {
    minWidth: 126,
    maxWidth: 158,
    flexBasis: '34%',
    flexShrink: 0,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  splitButtonDisabled: { opacity: 0.5 },
  splitButtonText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  successContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  successCard: {
    ...softShadow,
    width: '100%',
    maxWidth: 300,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  successIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: { marginTop: spacing.lg, fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  successText: { marginTop: 4, fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center' },
  successAmount: { marginTop: spacing.md, fontSize: 24, fontWeight: '600', color: colors.textPrimary },
  successProgress: { marginTop: 20, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  successProgressText: { fontSize: fontSize.xs, color: colors.textLight },
  // The title «Оплата принята» is in the sheet header; the body is one text-sm line and the error below it.
  paymentCompleteText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  paymentCompleteError: { marginTop: spacing.sm, fontSize: fontSize.sm, lineHeight: 20, color: colors.danger },
  retryActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  receiptActions: { flexDirection: 'row', gap: spacing.sm },
  receiptBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  receiptCafe: { textAlign: 'center', fontSize: fontSize.md, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  receiptMeta: { textAlign: 'center', fontSize: fontSize.xs, lineHeight: 16, color: colors.textMuted },
  receiptOrderLine: { marginBottom: spacing.md },
  // space-y-1; names text-secondary, prices in the body colour.
  receiptItems: { gap: 4 },
  receiptItemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  receiptItemName: { flex: 1, fontSize: fontSize.sm, color: colors.textSecondary, lineHeight: 20 },
  receiptQty: { color: colors.textLight },
  receiptModifier: { fontSize: fontSize.xs, color: colors.textLight },
  receiptItemPrice: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary },
  receiptDiscount: { marginTop: spacing.sm, gap: 4, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  receiptLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
  },
  // Service and rounding rows: text-sm text-text-secondary; delivery in the body colour without a rule.
  receiptLineText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  receiptPlainRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  receiptDiscountName: { flexShrink: 1 },
  receiptPlainText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary },
  receiptRounding: { marginTop: spacing.sm },
  receiptTax: { marginTop: 6, flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  receiptComment: { marginTop: spacing.sm },
  receiptFooter: { marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, textAlign: 'center',
    fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary },
  receiptTaxText: { fontSize: fontSize.xs, lineHeight: 16, color: colors.textMuted },
  receiptTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.md,
    paddingTop: spacing.sm,
  },
  receiptTotalLabel: { fontSize: fontSize.md, lineHeight: 24, color: colors.textPrimary, fontWeight: '600' },
  receiptTotalValue: { fontSize: fontSize.md, lineHeight: 24, color: colors.textPrimary, fontWeight: '600' },
  receiptPayments: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: spacing.sm, paddingTop: spacing.sm, gap: 4 },
  receiptPaymentRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  receiptPaymentTitle: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary, fontWeight: '500' },
  receiptPaymentLabel: { flex: 1, fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  receiptPaymentAmount: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  splitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  splitHint: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  splitTotal: { fontSize: fontSize.xl, lineHeight: 28, fontWeight: '600', color: colors.textPrimary },
  counter: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  counterButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // pos.css .split-count.
  counterTile: { width: 52, height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  counterTileText: { fontSize: 26, lineHeight: 30 },
  tillPrintOption: { alignSelf: 'flex-start', paddingVertical: 8 },
  counterButtonText: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textSecondary },
  counterValue: { width: 20, textAlign: 'center', fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  // space-y-2.5; cards rounded-xl border p-3 with the action row mt-2 and the paid row mt-1.5.
  splitList: { gap: 10 },
  splitCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  splitCardPaid: { borderColor: 'rgba(22,163,74,0.4)', backgroundColor: 'rgba(22,163,74,0.05)' },
  // pos.css .split-part: a tile; a paid one has a green frame of 2.
  splitCardTill: { borderRadius: 6, borderWidth: 2, padding: 10 },
  splitAmountInputTill: { height: 44, borderRadius: 6, fontSize: 16 },
  methodSelectTill: { height: 52, borderRadius: 6 },
  splitTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  splitTitle: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  splitAmountText: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  splitAmountWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  splitAmountCurrency: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  // h-9 w-28 rounded-lg border bg-white px-2 text-right text-[15px] font-semibold.
  splitAmountInput: {
    width: 112,
    height: 36,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.sm,
    paddingVertical: 0,
    textAlign: 'right',
    fontSize: fontSize.base,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  splitActionRow: {
    position: 'relative',
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  splitPayButton: { flex: 1, minWidth: 0, height: 48 },
  // PWA Select h-12 min-w-[118px] shrink-0 basis-[36%]: rounded-xl, px-3.5, text-[15px] font-medium.
  methodSelectWrap: {
    position: 'relative',
    zIndex: 20,
    flexBasis: '36%',
    minWidth: 118,
    flexShrink: 0,
  },
  methodSelectTrigger: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
  },
  methodSelectTriggerOpen: { borderColor: colors.primary, backgroundColor: colors.white },
  methodSelectText: { flex: 1, minWidth: 0, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  methodSelectMenu: {
    position: 'absolute',
    top: 54,
    left: 0,
    right: 0,
    zIndex: 30,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    padding: 4,
    ...softShadow,
  },
  methodOption: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  methodOptionActive: { backgroundColor: colors.primaryFaint },
  methodOptionText: { flex: 1, minWidth: 0, fontSize: fontSize.base, color: colors.textSecondary },
  methodOptionTextActive: { color: colors.primary, fontWeight: '500' },
  splitMixedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  splitInputLabel: { fontSize: fontSize.xs, color: colors.textMuted, marginBottom: 4 },
  // .input mt-1 h-9 text-right text-sm.
  splitMixedInput: {
    height: 36,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 0,
    textAlign: 'right',
    fontSize: fontSize.sm,
    color: colors.textPrimary,
  },
  paidRow: { marginTop: -2, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  paidText: { fontSize: fontSize.sm, color: colors.success, fontWeight: '500' },
  splitError: { marginBottom: spacing.sm, color: colors.danger, fontSize: fontSize.sm, lineHeight: 20 },
  splitAssignError: { marginTop: spacing.sm, color: colors.danger, fontSize: fontSize.sm, lineHeight: 20 },
  // flex items-center justify-between border-t px-5 py-3; the sheet adds its bottom inset (at least 10) below.
  splitFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: spacing.md,
    paddingBottom: 2,
  },
  splitFooterTablet: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  splitSpinner: { width: 20, height: 20 },
  splitRemaining: { fontSize: fontSize.lg, lineHeight: 28, fontWeight: '600', color: colors.textPrimary },
});
