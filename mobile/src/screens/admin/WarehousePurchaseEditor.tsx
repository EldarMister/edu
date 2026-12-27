import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import * as Crypto from 'expo-crypto';
import { isAxiosError } from 'axios';
import { Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import {
  purchaseNumber as formatPurchaseNumber, useIngredients, useLastPurchasePrices, usePurchase, usePurchaseMutations, useWarehouseLocations,
  useWarehousePackageMutations, useWarehousePackages, useWarehouseSuppliers,
  type Ingredient, type Purchase, type WarehouseLocation,
} from '@/services/api/warehouse';
import { unitLabel, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import { useStockDocuments } from '@/services/api/stockDocuments';
import { colors, radius, spacing } from '@/theme';
import { useNotifications } from '@/store/notifications';
import { balanceMoney } from '@/utils/warehouseBalance';
import {
  answerInvoiceReview, applyCreatedPack, INVOICE_PACK_UNIT, changeInvoiceLineUnit, formatPurchaseUnitPrice, matchInvoiceLine, newPurchaseLine, purchaseCustomUnits,
  purchaseDraftLines, purchaseDraftRows, purchaseFormIssues, purchaseLastPrice, purchaseLineEntered,
  purchaseLineGross, purchaseLineInput, purchaseMoney, purchaseNumber, purchasePriceFromTotal, purchaseQuantity, purchaseRowTotalText,
  purchaseTaxTotal, purchaseUnitRoundingError, savedPurchaseLine, type PurchaseFormLine,
} from '@/utils/warehousePurchaseForm';
import {
  warehouseDateTimeIso, warehouseLocalTime, warehouseTimeDisplay, warehouseTimingError, warehouseTimingFor, warehouseTimingValue,
} from '@/utils/warehouseTiming';
import { WarehouseDateTimeField } from './WarehouseTimingField';
import { WarehouseOperationDateField } from './WarehouseOperationDateField';
import { Checkbox } from './MenuListTools';
import { WarehouseSupplierReturnForm } from './WarehouseSupplierReturnForm';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WarehousePurchaseSettlement } from './WarehousePurchaseSettlement';
import { WarehouseSupplierForm } from './WarehouseSupplierForm';
import { WarehousePurchaseInvoiceImport } from './WarehousePurchaseInvoiceImport';
import { WarehouseStatusChip, WarehouseToolButton } from './WarehouseUiKit';
import { printWarehouseTable } from './warehouseMovementPrint';
import { usePurchaseSettlementAccounts, usePurchaseTaxOptions } from '@/services/api/warehousePurchasing';
import { paymentDraft, recordedPaymentRows } from '@/utils/warehousePurchasePayments';
import { WarehousePurchasePaymentFields } from './WarehousePurchasePaymentFields';
import {
  invoiceOpenIssues, invoicePackHint, invoiceRows, invoiceSupplierMatch, invoiceUnit, invoiceUnitChoice, type InvoiceIssue, type InvoicePreview,
} from '@/utils/warehouseInvoiceImport';
import { CatalogueIngredientEditor } from './CatalogueIngredientEditor';


/** The invoice a supply was filled from. Kept in the draft together with the rows (the PWA reads the same fields). */
type ImportedInvoice = { filename: string; entireInvoice: boolean; lines: number; supplier: string; number: string; total: number | null;
  warnings: string[]; issues: InvoiceIssue[]; method?: string; confirmed?: boolean };
const leavePrompt = { title: 'Сохранить поставку?', save: 'Сохранить черновик и выйти',
  question: 'В поставке есть несохранённые изменения. Черновик не меняет остатки, себестоимость и расчёты с поставщиком.' };

function savedInvoice(purchase?: Purchase): ImportedInvoice | undefined {
  const invoice = purchase?.status === 'draft' ? purchase.draft?.invoice as Partial<ImportedInvoice> | undefined : undefined;
  return invoice && typeof invoice.filename === 'string' && Array.isArray(invoice.issues) && Array.isArray(invoice.warnings)
    ? invoice as ImportedInvoice : undefined;
}

type Props = {
  purchaseId: string | null;
  warehouse?: WarehouseLocation;
  warehouseLabel: (id?: string | null) => string;
  onClose: () => void;
  initialCorrecting?: boolean;
  /** Shows invoice recognition right away (PWA «Импорт с ИИ»). */
  importInvoice?: boolean;
  /** Opens a posted supply with its payments editable and a new payment row (PWA «Добавить платёж»). */
  openPayment?: boolean;
};

export function PurchaseEditor({ purchaseId, initialCorrecting = false, importInvoice = false, openPayment = false, ...props }: Props) {
  const query = usePurchase(purchaseId);
  const [reloadCount, setReloadCount] = useState(0);
  const [correcting, setCorrecting] = useState(initialCorrecting);
  const [editingPayment, setEditingPayment] = useState(openPayment);
  const [supplierReturn, setSupplierReturn] = useState<{ documentId: string } | { sourcePurchaseId: string; warehouseId?: string } | null>(null);
  const title = !purchaseId ? 'Добавление поставки' : !query.data ? 'Поставка'
    : correcting && query.data.status === 'completed' || editingPayment || query.data.status === 'draft' ? 'Редактирование поставки'
    : `Поставка ${formatPurchaseNumber(query.data.number)}`;
  if (supplierReturn) return <WarehouseSupplierReturnForm {...supplierReturn} onClose={() => setSupplierReturn(null)} />;
  if (purchaseId && !query.data) return <WarehouseWorkspace title={title} onClose={props.onClose}>
    <ScrollView contentContainerStyle={styles.content}>{query.isError ? <View style={styles.stack}>
      <Text style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить загрузку" variant="secondary" onPress={() => void query.refetch()} />
    </View> : <ActivityIndicator color={colors.primary} />}</ScrollView>
  </WarehouseWorkspace>;
  const openedVersion = query.data?.status === 'completed' && !correcting && !editingPayment ? query.data.updatedAt : '';
  return <PurchaseForm key={`${purchaseId ?? 'new'}:${reloadCount}:${correcting}:${editingPayment}:${openedVersion}`}
    {...props} title={title} purchase={query.data} correcting={correcting} onCorrecting={setCorrecting}
    editingPayment={editingPayment} onEditingPayment={setEditingPayment} importInvoice={importInvoice}
    onStartReturn={(sourcePurchaseId, warehouseId) => setSupplierReturn({ sourcePurchaseId, warehouseId })}
    onOpenReturn={(documentId) => setSupplierReturn({ documentId })}
    onReload={async () => {
      const result = await query.refetch({ throwOnError: true });
      if (result.data) setReloadCount((value) => value + 1);
    }} />;
}

function PurchaseForm({ title, warehouse, warehouseLabel, onClose, purchase, correcting, onCorrecting, editingPayment, onEditingPayment,
  onStartReturn, onOpenReturn, onReload, importInvoice }: Pick<Props, 'warehouse' | 'warehouseLabel' | 'onClose'> & {
  importInvoice: boolean;
  editingPayment: boolean;
  onEditingPayment: (value: boolean) => void;
  title: string;
  purchase?: Purchase;
  correcting: boolean;
  onCorrecting: (value: boolean) => void;
  onStartReturn: (purchaseId: string, warehouseId?: string) => void;
  onOpenReturn: (documentId: string) => void;
  onReload: () => Promise<void>;
}) {
  const [original] = useState(purchase);
  const [requestKey] = useState(() => Crypto.randomUUID());
  const noSupplier = { id: '', name: 'Без поставщика' };
  const originalSupplier = original && (original.supplierId || (original.supplier && original.supplier !== noSupplier.name))
    ? { id: original.supplierId ?? 'legacy-supplier', name: original.supplier } : noSupplier;
  const [supplier, setSupplier] = useState(originalSupplier);
  const [newSupplierName, setNewSupplierName] = useState<string>();
  const [readingInvoice, setReadingInvoice] = useState(false);
  // A draft opens with every row of its editor, also the ones that are not receipt lines yet.
  const [draftLines] = useState(() => original?.status === 'draft' ? purchaseDraftLines(original.draft, () => Crypto.randomUUID()) : undefined);
  const [imported, setImported] = useState<ImportedInvoice | undefined>(() => draftLines ? savedInvoice(original) : undefined);
  const [creatingProduct, setCreatingProduct] = useState<{ key: string; name: string }>();
  const [note, setNote] = useState(original?.note ?? '');
  const [correctionsOpen, setCorrectionsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const scroller = React.useRef<ScrollView>(null);
  const importShown = React.useRef(!importInvoice);
  // The supply date is the stock operation; the invoice date differs only when it was entered separately.
  const [initialOperationAt] = useState(() => original?.effectiveAt ?? original?.postedAt ?? new Date().toISOString());
  const [timing, setTiming] = useState(() => warehouseTimingFor(original ? original.effectiveAt ?? original.postedAt : initialOperationAt));
  const [invoiceTime, setInvoiceTime] = useState(() => warehouseLocalTime(original?.date ?? initialOperationAt));
  const [separateInvoiceDate, setSeparateInvoiceDate] = useState(() => {
    if (!original) return false;
    const invoice = warehouseLocalTime(original.date);
    const operation = warehouseLocalTime(initialOperationAt);
    return invoice.date !== operation.date || invoice.time !== operation.time;
  });
  const [lines, setLines] = useState<PurchaseFormLine[]>(() => draftLines ?? (original?.items?.length
    ? original.items.map(savedPurchaseLine) : [newPurchaseLine(Crypto.randomUUID())]));
  const draftDiscount = draftLines && typeof original?.draft?.discount === 'string' ? original.draft.discount : undefined;
  const [discount, setDiscount] = useState(draftDiscount ?? String(original?.discount ?? 0));
  const [discountVisible, setDiscountVisible] = useState(Number(original?.discount ?? 0) > 0 || purchaseNumber(draftDiscount ?? '') > 0);
  const [warehouseSelection, setWarehouseSelection] = useState(original?.warehouseId ?? warehouse?.id ?? '');
  const [errorText, setErrorText] = useState('');
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const working = React.useRef(false);
  const wide = useWindowDimensions().width >= 850;
  const permissions = usePermissions();
  const notify = useNotifications((state) => state.push);
  const completed = original?.status === 'completed';
  const costs = permissions.can('actions.warehouseCosts');
  const canEdit = permissions.canEditSection('warehouse') && permissions.can('actions.warehouseReceive') && costs;
  const canCreateSupplier = permissions.canEditSection('warehouse') && permissions.canAction('warehouseSettings');
  const editable = canEdit && (!original || original.status === 'draft' || (completed && correcting));
  const stockEditable = editable && (!completed || original?.canCorrectStock === true);
  const historical = completed && correcting && original?.historicalStockCorrection === true;
  const compositionEditable = stockEditable && !historical;
  const timingEditable = editable && (!original || original.status === 'draft');
  // PWA PurchasesTab: payments are entered in the form and saved with the supply.
  const canPay = canEdit && permissions.canEditSection('finance') && original?.status !== 'cancelled' && original?.paymentStatus !== 'untracked';
  const paymentEditable = canPay && (editable || editingPayment);
  const accounts = usePurchaseSettlementAccounts(paymentEditable);
  const [initialPayments] = useState(() => recordedPaymentRows(original?.payments));
  const [paymentRows, setPaymentRows] = useState(initialPayments);
  const [paymentRequestKey] = useState(() => Crypto.randomUUID());
  const payment = paymentDraft(paymentRows, initialPayments);
  const effectiveAt = warehouseTimingValue(timing, original?.effectiveAt ?? (!original ? initialOperationAt : undefined));
  const timingReady = !timingEditable || (effectiveAt !== undefined && !warehouseTimingError(timing));
  const invoiceDate = warehouseDateTimeIso(invoiceTime, original?.date ?? initialOperationAt);
  const dateValid = !!invoiceDate;
  const locations = useWarehouseLocations();
  const defaultWarehouse = locations.data?.locations.find(({ isDefault }) => isDefault);
  const warehouseId = warehouseSelection || defaultWarehouse?.id;
  const ingredients = useIngredients('', warehouseId, stockEditable);
  const packages = useWarehousePackages(compositionEditable);
  const suppliers = useWarehouseSuppliers(editable);
  const supplierOptions = [noSupplier, ...(suppliers.data ?? []).map(({ id, name }) => ({ id, name }))];
  if (!supplierOptions.some(({ id }) => id === originalSupplier.id)) supplierOptions.push(originalSupplier);
  const taxOptions = usePurchaseTaxOptions(stockEditable);
  const showTax = !!taxOptions.data?.length || !!original?.items?.some((item) => item.taxId) || lines.some((line) => line.sourceTax);
  const rateFor = (line: PurchaseFormLine) => {
    if (!line.taxId) return 0;
    if (line.saved?.taxId === line.taxId && line.saved.taxRate != null) return line.saved.taxRate;
    return Number(taxOptions.data?.find((tax) => tax.id === line.taxId)?.rate ?? 0);
  };
  // Previous prices are taken before the supply date, so a back-dated supply compares with older invoices.
  const previousPriceBefore = correcting ? original?.effectiveAt ?? original?.date ?? undefined
    : effectiveAt ?? (separateInvoiceDate ? invoiceDate : undefined);
  const lastPrices = useLastPurchasePrices(lines.map(({ ingredientId }) => ingredientId), warehouseId, original?.id,
    stockEditable && timingReady && !!warehouseId, previousPriceBefore);
  const returns = useStockDocuments('supplier_return', original?.warehouseId ?? undefined, undefined, !!completed);
  const linkedReturns = (returns.data ?? []).filter(({ sourcePurchaseId }) => sourcePurchaseId === original?.id);
  const availablePackages = packages.data ?? [];
  const ingredientById = new Map((ingredients.data ?? []).map((ingredient) => [ingredient.id, ingredient]));
  const ingredientOptions = (ingredients.data ?? []).filter(({ isActive, preparationMode }) => isActive && preparationMode !== 'virtual')
    .map(({ id, name, category }) => ({ value: id, label: name, searchText: category ?? undefined, detail: category ?? undefined, translate: false }));
  const mutations = usePurchaseMutations();
  const packMutations = useWarehousePackageMutations();
  const busy = readingInvoice || reloading || mutations.create.isPending || mutations.update.isPending || mutations.cancel.isPending
    || packMutations.save.isPending;
  const subtotal = purchaseMoney(lines.reduce((total, line) => total + (Number.isFinite(purchaseLineGross(line)) ? purchaseLineGross(line) : 0), 0));
  const discountInput = discount.trim() ? purchaseNumber(discount) : 0;
  const discountAmount = purchaseMoney(discountInput);
  const safeDiscount = Number.isFinite(discountAmount) ? discountAmount : 0;
  const taxTotal = !stockEditable && original ? purchaseMoney((original.items ?? []).reduce((sum, item) => sum + (item.taxAmount ?? 0), 0))
    : purchaseTaxTotal(lines.map((line) => ({ amount: Number.isFinite(purchaseLineGross(line)) ? purchaseLineGross(line) : 0, rate: rateFor(line) })), safeDiscount);
  const total = !stockEditable && original ? original.totalAmount : purchaseMoney(subtotal - safeDiscount + taxTotal);
  const payableTotal = purchaseMoney(total - (original?.returnedAmount ?? 0));
  const paidAmount = (original?.paidAmount ?? 0) + payment.amountChange;
  const amountDue = original?.status === 'cancelled' || original?.paymentStatus === 'untracked'
    ? null : Math.max(0, purchaseMoney(payableTotal - paidAmount));
  const showPaymentRows = paymentEditable || paymentRows.length > 0 || !paidAmount;
  const paymentError = !payment.dirty ? '' : payment.payments.length > 20 || payment.reversePayments.length > 20
    ? 'За одно сохранение можно изменить до 20 платежей.'
    : payment.payments.length > 0 && purchaseMoney(paidAmount) > payableTotal
      ? original?.returnedAmount ? 'Сумма платежей превышает сумму поставки за вычетом возврата.' : 'Сумма платежей превышает сумму поставки.' : '';
  const enteredLines = lines.filter(purchaseLineEntered);
  const locationError = warehouseId ? '' : 'Выберите склад.';
  const discountError = !Number.isFinite(discountInput) || discountInput < 0 || discountAmount > subtotal
    ? 'Скидка должна быть от 0 до суммы товаров.' : '';
  const rowIssues = purchaseFormIssues(lines);
  const ready = !stockEditable || ingredients.isSuccess && (!compositionEditable || packages.isSuccess);
  // Critical findings of the invoice check stay open until the numbers are corrected or the user confirms them.
  const reviewLines = enteredLines.filter((line) => line.review?.length);
  const documentIssues = imported ? invoiceOpenIssues(imported, total, imported.entireInvoice) : [];
  const documentWarnings = imported?.issues.filter((issue) => issue.severity === 'warning' && issue.line === undefined) ?? [];
  const invoiceBlocked = reviewLines.length > 0 || (documentIssues.length > 0 && !imported?.confirmed);
  const draftable = editable && !correcting && (!original || original.status === 'draft');
  const canCreateProduct = permissions.canEditSection('warehouse') && permissions.can('actions.warehouseReceive');
  const signature = JSON.stringify({ supplier, note, invoiceTime, separateInvoiceDate, timing, lines, discount, warehouseSelection,
    confirmed: imported?.confirmed });
  const initialSignature = React.useRef(signature).current;
  const documentChanged = signature !== initialSignature;
  // Payments of a posted supply are saved alone, without touching its document (PWA paymentOnly).
  const paymentOnly = completed && payment.dirty && !documentChanged;
  // The dialog of an unsaved supply keeps it as a draft; the latest save() is called, not the one of the first render.
  const saveRef = React.useRef<(complete: boolean, leaving?: boolean) => Promise<boolean>>(async () => false);
  const saveDraftAndLeave = React.useCallback(() => saveRef.current(false, true), []);
  const { markSaved, confirmClose } = useEditorDirty((editable && (documentChanged || !dateValid || !timingReady)) || payment.dirty,
    draftable ? saveDraftAndLeave : undefined, draftable ? leavePrompt : undefined);

  const updateLine = (key: string, update: (line: PurchaseFormLine) => PurchaseFormLine) =>
    setLines((current) => current.map((line) => line.key === key ? answerInvoiceReview(line, update(line)) : line));

  /** A recognized line keeps its invoice amount: the product decides only the unit and the pack. */
  function matchedLine(line: PurchaseFormLine, item: Ingredient): PurchaseFormLine {
    if (line.sourceQuantity === undefined) return { ...line, ingredientId: item.id, matchSource: null, unit: invoiceUnit(line.sourceUnit ?? '', item) };
    return matchInvoiceLine(line, item.id, invoiceUnitChoice({ unit: line.sourceUnit ?? '', quantity: line.sourceQuantity,
      packaging: line.packaging, stock: line.stock }, item, availablePackages));
  }

  function chooseProduct(key: string, item: Ingredient) {
    setLines((current) => current.map((line) => line.key !== key || line.ingredientId === item.id ? line
      : line.sourceName ? matchedLine(line, item)
      : { ...newPurchaseLine(line.key), ingredientId: item.id, unit: item.displayUnit ?? 'kg', quantity: '1' }));
  }

  /** Creates the pack printed on the invoice after the user asked for it; stock and the line amount stay the same. */
  async function createPack(line: PurchaseFormLine) {
    const offer = line.packOffer;
    const item = ingredientById.get(line.ingredientId);
    if (!offer || !item || busy || working.current) return;
    if (!applyCreatedPack(line, 'new', item, availablePackages)) {
      setErrorText('Количество в строке не делится на эту фасовку без остатка. Проверьте количество.');
      return;
    }
    setErrorText('');
    working.current = true;
    try {
      const created = await packMutations.save.mutateAsync({ name: offer.name, unit: offer.unit, quantity: offer.quantity });
      const known = (await packages.refetch()).data ?? availablePackages;
      setLines((current) => current.map((entry) => entry.key === line.key
        ? applyCreatedPack(entry, created.id, item, known) ?? entry : entry));
    } catch (error) {
      setErrorText(apiError(error));
    } finally {
      working.current = false;
    }
  }

  function selectTax(line: PurchaseFormLine, taxId: string): PurchaseFormLine {
    const change: Partial<PurchaseFormLine> = { taxId: taxId || null, taxReview: false };
    if (line.taxReview && line.sourceTax?.totalWithTax != null && !line.price.trim() && line.gross === undefined) {
      const rate = Number(taxOptions.data?.find((tax) => tax.id === taxId)?.rate ?? 0);
      change.gross = String(purchaseMoney(line.sourceTax.totalWithTax / (1 + rate / 100)));
      change.price = purchasePriceFromTotal(line.quantity, change.gross);
    }
    return { ...line, ...change };
  }

  function changeUnit(line: PurchaseFormLine, unit: string) {
    const next = changeInvoiceLineUnit(line, unit, ingredientById.get(line.ingredientId), availablePackages);
    if (!next) {
      setErrorText(purchaseUnitRoundingError);
      return;
    }
    if (line.sourceName) setErrorText('');
    // Another unit is the same amount of stock: a finding about the row stays until its numbers are corrected.
    setLines((current) => current.map((entry) => entry.key === line.key ? next : entry));
  }

  function changeTiming(next: typeof timing) {
    setTiming(next);
    if (!separateInvoiceDate) setInvoiceTime({ date: next.date, time: next.time });
  }

  function addInvoice(preview: InvoicePreview, filename: string, fileIds: string[]) {
    const added = invoiceRows(preview.lines, ingredients.data ?? [], taxOptions.data, () => Crypto.randomUUID(), availablePackages, preview.issues ?? [])
      .map((line) => ({ ...line, invoiceFiles: fileIds }));
    setLines([...enteredLines, ...added]);
    const known = (suppliers.data ?? []).find(({ id }) => id === preview.supplierId) ?? invoiceSupplierMatch(preview.supplier, suppliers.data ?? []);
    if (!note.trim() && preview.number) setNote(`Накладная № ${preview.number}`);
    if (!supplier.id && known) setSupplier({ id: known.id, name: known.name });
    if (!separateInvoiceDate && preview.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(preview.invoiceDate)) {
      setSeparateInvoiceDate(true);
      setInvoiceTime((current) => ({ ...current, date: preview.invoiceDate! }));
    }
    setImported({ filename, entireInvoice: enteredLines.length === 0, lines: preview.lines.length, supplier: preview.supplier,
      number: preview.number ?? '', total: preview.total, warnings: preview.warnings, issues: preview.issues ?? [], method: preview.method });
    setErrorText('');
  }

  function printSupply() {
    const heading = original ? `Поставка ${formatPurchaseNumber(original.number)}${editable ? ' · черновик печати' : ''}` : 'Новая поставка · черновик печати';
    const operationAt = effectiveAt ?? original?.effectiveAt ?? original?.postedAt ?? original?.date ?? initialOperationAt;
    const locationName = locations.data?.locations.find(({ id }) => id === warehouseId)?.name ?? '—';
    const caption = `${warehouseTimeDisplay(operationAt)} · ${locationName} · ${supplier.name}`;
    const hasDiscount = stockEditable && safeDiscount > 0;
    const headings = ['Наименование', 'Фасовка', 'Количество', 'Цена за единицу', hasDiscount ? 'Сумма до скидки без налога' : 'Сумма без налога',
      ...(showTax ? ['Налог', ...(!hasDiscount ? ['Сумма с налогом'] : [])] : [])];
    const printed = enteredLines.map((line) => {
      const ingredient = ingredientById.get(line.ingredientId);
      const pack = availablePackages.find(({ id }) => line.unit === `package:${id}`);
      const customIndex = line.unit.startsWith('custom:') ? Number(line.unit.slice(7)) : undefined;
      const customPack = customIndex !== undefined ? purchaseCustomUnits(ingredient)[customIndex]?.name : undefined;
      const invoicePack = line.unit === INVOICE_PACK_UNIT ? line.packOffer?.name : undefined;
      const unit = line.saved?.packageName || pack?.name || customPack || invoicePack || (line.unit ? unitLabel(line.unit as UnitCode) : '—');
      const amount = !stockEditable && line.saved ? line.saved.total : purchaseLineGross(line);
      const rate = rateFor(line);
      const tax = !stockEditable && line.saved ? line.saved.taxAmount ?? 0 : purchaseMoney(amount * rate / 100);
      const taxName = line.saved?.taxId === line.taxId ? line.saved?.taxName : taxOptions.data?.find(({ id }) => id === line.taxId)?.name;
      return [line.saved?.ingredientName ?? ingredient?.name ?? line.sourceName ?? '—', unit,
        purchaseNumber(line.quantity).toLocaleString('ru-RU', { maximumFractionDigits: 3 }),
        formatPurchaseUnitPrice(line.price), balanceMoney(amount),
        ...(showTax ? [line.taxId ? `${rate}%${taxName ? ` (${taxName})` : ''}` : 'Без налога',
          ...(!hasDiscount ? [balanceMoney(purchaseMoney(amount + tax))] : [])] : [])];
    });
    const summary = [
      safeDiscount > 0 ? `Скидка — ${balanceMoney(safeDiscount)}` : '',
      showTax ? `Налог — ${balanceMoney(taxTotal)}` : '',
      `Итого — ${balanceMoney(total)}`,
      original?.returnedAmount ? `Возвращено поставщику — ${balanceMoney(original.returnedAmount)}` : '',
      !editable && original?.debtAmount != null ? `К оплате — ${balanceMoney(original.debtAmount)}` : '',
      note.trim(),
    ].filter(Boolean).join('\n');
    void printWarehouseTable(heading, caption, headings, printed, { title: 'Итого по поставке', text: summary })
      .catch((error) => setErrorText(apiError(error)));
  }

  /**
   * Saves the supply. A draft takes every row as it is, unmatched and unfinished ones too, and posts nothing;
   * posting needs every row finished and the invoice findings resolved. Resolves to false when nothing was saved.
   */
  async function save(complete: boolean, leaving = false): Promise<boolean> {
    if (busy || working.current) return false;
    if (stale || !paymentOnly && (!editable || (stockEditable && !ready) || !dateValid || !timingReady)) {
      if (leaving) setErrorText('Черновик не сохранён: проверьте дату поставки и дождитесь загрузки продуктов и фасовок.');
      return false;
    }
    if (original && completed && !original.updatedAt) {
      setErrorText('Обновите поставку перед исправлением.');
      setStale(true);
      return false;
    }
    const asDraft = !complete && draftable;
    setErrorText('');
    if (!asDraft) setValidationAttempt((attempt) => attempt + 1);
    if (payment.dirty && (!complete || !paymentEditable || paymentError || payment.errors.size)) {
      if (!complete) setErrorText('Черновик сохраняется без оплаты. Удалите строки оплаты или проведите поставку.');
      return false;
    }
    if (!asDraft && discountError) setDiscountVisible(true);
    if (paymentOnly && original) return savePayments(original);
    if (!asDraft && stockEditable && (locationError || discountError || rowIssues.size)) return false;
    if (stockEditable && !enteredLines.length) {
      setErrorText(asDraft ? 'Черновик пуст. Добавьте продукт или загрузите накладную.' : 'Добавьте хотя бы один продукт.');
      return false;
    }
    if (!asDraft && stockEditable && (!Number.isFinite(total) || total < 0)) {
      setErrorText('Проверьте общую сумму поставки и скидку.');
      return false;
    }
    if (complete && stockEditable && invoiceBlocked) {
      setErrorText('Поставку нельзя провести, пока не устранены критические расхождения с накладной. Исправьте отмеченные строки или сохраните черновик.');
      return false;
    }
    // Keep the original link and label when editing other fields, even if the supplier is archived.
    const metadata = {
      ...(original && supplier.id === originalSupplier.id ? {} : { supplier: supplier.id ? supplier.name : '', supplierId: supplier.id || undefined }),
      date: invoiceDate, note: note.trim() || null,
    };
    // Only finished rows become receipt lines of a draft; the rest waits in the editor state.
    const finished = asDraft ? enteredLines.filter((line) => !rowIssues.has(line.key)) : enteredLines;
    const built = stockEditable ? finished.map((line) => purchaseLineInput(line, ingredientById.get(line.ingredientId))) : undefined;
    const items = asDraft ? built?.filter((item) => item !== null) : built;
    if (!asDraft && stockEditable && (!items?.length || items.some((item) => item === null))) {
      setErrorText('Добавьте товары и проверьте количество, единицы и цену.');
      return false;
    }
    const receiptLines = items?.every((item) => item !== null) ? items : undefined;
    const draft = asDraft && stockEditable ? { draft: { version: 1 as const, rows: purchaseDraftRows(enteredLines), invoice: imported, discount,
      ...(Number.isFinite(total) && total >= 0 ? { total } : {}) } } : {};
    const savedDiscount = asDraft && discountError ? 0 : discountAmount;
    const stock = receiptLines ? { items: receiptLines, discount: savedDiscount, warehouseId, ...draft } : {};
    working.current = true;
    try {
      const saved = original ? await mutations.update.mutateAsync({
        id: original.id, expectedUpdatedAt: original.updatedAt, ...metadata, ...stock,
        ...(!completed ? { ...(timingEditable ? { effectiveAt } : {}), complete } : {}),
        ...(payment.dirty ? { payments: payment.payments, reversePayments: payment.reversePayments, paymentRequestKey } : {}),
      }) : receiptLines ? await mutations.create.mutateAsync({
        ...metadata, supplier: supplier.id ? supplier.name : '', requestKey, items: receiptLines, discount: savedDiscount, warehouseId, effectiveAt, complete, ...draft,
        ...(payment.dirty ? { payments: payment.payments } : {}),
      }) : undefined;
      if (!saved) return false;
      markSaved();
      notify({ message: correcting ? 'Исправления поставки сохранены' : complete
        ? 'Поставка проведена. Остатки обновлены.' : 'Черновик сохранён. Остатки не изменились.', type: 'success', at: new Date().toISOString() });
      // Leaving through the «save draft and leave» dialog: the close that was held back goes on by itself.
      if (!leaving) onClose();
      return true;
    } catch (error) {
      failed(error);
      return false;
    } finally {
      working.current = false;
    }
  }

  function failed(error: unknown) {
    const message = apiError(error);
    setErrorText(message);
    setStale(!!original && isAxiosError(error) && error.response?.status === 409 && message.includes('Поставка изменилась'));
  }

  async function savePayments({ id, updatedAt }: Purchase) {
    working.current = true;
    try {
      await mutations.update.mutateAsync({ id, expectedUpdatedAt: updatedAt,
        payments: payment.payments, reversePayments: payment.reversePayments, paymentRequestKey });
      markSaved();
      notify({ message: 'Оплата поставки сохранена', type: 'success', at: new Date().toISOString() });
      onClose();
      return true;
    } catch (error) {
      failed(error);
      return false;
    } finally {
      working.current = false;
    }
  }
  saveRef.current = save;

  async function reload() {
    setReloading(true);
    try { await onReload(); }
    catch (error) { setErrorText(apiError(error)); }
    finally { setReloading(false); }
  }

  function close() {
    if (busy) return;
    confirmClose(onClose);
  }

  const saveDisabled = busy || stale || !paymentOnly && (!editable || !ready || !dateValid || !timingReady);
  const footer = <View style={styles.footer}>
    <View style={[styles.actions, styles.footerActions]}>
      {editable || editingPayment ? <>
        <View style={styles.footerButton}><Button title="Сохранить" size="md" disabled={saveDisabled} onPress={() => void save(true)} /></View>
        <View style={styles.footerButton}>{correcting || editingPayment
          ? <Button title="Отменить изменения" size="md" variant="secondary" disabled={busy}
            onPress={() => { markSaved(); onCorrecting(false); onEditingPayment(false); }} />
          : <Button title="Сохранить черновик" size="md" variant="secondary" disabled={saveDisabled || payment.dirty} onPress={() => void save(false)} />}</View>
      </> : <>
        <WarehouseStatusChip status={original?.status ?? 'draft'}>
          {original?.status === 'cancelled' ? 'Проведение отменено' : original?.status === 'draft' ? 'Черновик' : 'Поставка проведена'}
        </WarehouseStatusChip>
        {completed && canEdit && <Button title={original.canCorrectStock ? 'Исправить' : 'Исправить реквизиты'} size="md"
          onPress={() => onCorrecting(true)} />}
        {completed && canEdit && <Button title="Возврат поставщику" size="md" variant="secondary"
          disabled={(purchase ?? original).returnableItems?.every((item) => item.remainingQuantity <= 0)}
          onPress={() => onStartReturn(original.id, original.warehouseId ?? warehouseId)} />}
      </>}
    </View>
    {costs ? <View style={styles.footerTotals}>
      {amountDue != null && Number.isFinite(amountDue) ? <Text style={styles.footerTotal}><Text translate>К оплате</Text>:{' '}
        <Text style={[styles.label, amountDue > 0 && styles.error]}>{balanceMoney(amountDue)}</Text></Text> : null}
      <Text style={styles.footerTotal}><Text translate>Итого</Text>: <Text style={styles.label}>{Number.isFinite(total) ? balanceMoney(total) : '—'}</Text></Text>
    </View> : null}
  </View>;
  const issuesFor = (key: string) => validationAttempt ? rowIssues.get(key) : undefined;

  const headerActions = costs && permissions.can('actions.exportReports') ? <WarehouseToolButton icon="adminPrinter" label="Печать"
    disabled={busy || !enteredLines.length || (stockEditable && (!ready || !dateValid || !timingReady || !!locationError || !!discountError || !!rowIssues.size))}
    onPress={printSupply} /> : undefined;

  return <WarehouseWorkspace title={title} onClose={close} headerActions={headerActions} footer={footer}>
    <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <AnchoredSelectScope>
    <View style={styles.stack}>
      {!costs ? <Text accessibilityRole="alert" style={styles.notice} translate>
        Для приёмки товара с закупочными ценами нужен доступ к себестоимости. Обратитесь к владельцу.</Text> : null}
      {newSupplierName !== undefined ? <WarehouseSupplierForm initialName={newSupplierName}
        onSaved={({ id, name }) => setSupplier({ id, name })} onClose={() => setNewSupplierName(undefined)} /> : null}
      {creatingProduct ? <CatalogueIngredientEditor item={null} compact defaultKind="raw" initialName={creatingProduct.name}
        warehouse={locations.data?.locations.find(({ id }) => id === warehouseId) ?? warehouse}
        onSaved={(item) => chooseProduct(creatingProduct.key, item)} onClose={() => setCreatingProduct(undefined)} /> : null}
      {completed ? <View style={styles.fieldGroup}>
        <Text style={styles.muted}>
          <Text translate>Поставка проведена</Text>{original.postedAt ? ' ' + warehouseTimeDisplay(original.postedAt) + ' (Бишкек)' : ''}.{' '}
          <Text translate>{original.effectiveAt ? 'Остатки и себестоимость пересчитаны с даты складской операции.' : 'Остатки изменены в момент проведения.'}</Text>
        </Text>
        {correcting && !stockEditable ? <Text accessibilityRole="alert" style={styles.muted}>
          {original.correctionBlockedReason ? original.correctionBlockedReason + ' ' : ''}<Text translate>Доступно исправление реквизитов и комментария.</Text>
        </Text> : null}
        {correcting && stockEditable ? <Text style={styles.muted} translate>{historical
          ? 'Можно исправить количество и цену существующих товаров. Последующие движения и себестоимость будут пересчитаны. Склад, товары и фасовки сохраняются; предыдущая версия останется в истории.'
          : 'Исправление обновит остатки и себестоимость. Предыдущая версия останется в истории.'}</Text> : null}
      </View> : null}
      <Card style={styles.metadata}>
        {timingEditable ? <WarehouseOperationDateField label="Дата и время поставки" value={timing} onChange={changeTiming} disabled={busy} />
          : <ReadValue label="Дата и время поставки"
            value={warehouseTimeDisplay(original?.effectiveAt ?? original?.postedAt ?? original?.date ?? initialOperationAt)} />}
        {editable ? <View style={styles.fieldGroup}>
          <Text style={styles.smallLabel} translate>Поставщик</Text>
          <Select title="Поставщик" value={supplier.id} searchable placeholder="Выберите поставщика…" disabled={busy} style={styles.select}
            options={supplierOptions.map(({ id, name }) => ({ value: id, label: name, translate: !id }))}
            createOption={canCreateSupplier ? { onCreate: setNewSupplierName,
              label: (name) => name ? '+ Добавить поставщика «' + name + '»' : '+ Добавить нового поставщика' } : undefined}
            onChange={(id) => {
              const selected = supplierOptions.find((option) => option.id === id);
              if (selected) setSupplier(selected);
            }} />
          {suppliers.isPending ? <Text style={styles.muted} accessibilityRole="text" translate>Загрузка поставщиков…</Text> : null}
          {suppliers.isError && <View style={styles.actions}><Text style={styles.muted} accessibilityRole="alert" translate>Список поставщиков не загрузился.</Text>
            <InlineAction label="Повторить загрузку" onPress={() => void suppliers.refetch()} /></View>}
        </View> : <ReadValue label="Поставщик" value={supplier.name} />}
        {compositionEditable ? <View style={styles.fieldGroup}>
          <Text style={styles.smallLabel} translate>Склад</Text>
          <Select title="Склад поставки" placeholder="Выберите склад" value={warehouseId ?? ''} disabled={busy} onChange={setWarehouseSelection}
            style={selectStyle(!!validationAttempt && !!locationError)}
            options={(locations.data?.locations ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false }))} />
          {validationAttempt && locationError ? <Text style={styles.fieldError} translate>{locationError}</Text> : null}
        </View> : <ReadValue label="Склад" value={warehouseLabel(original?.warehouseId ?? warehouseId)} />}
        {paymentEditable || completed ? <View style={styles.fieldGroup}>
          <Text style={styles.smallLabel} translate>Оплата</Text>
          {original?.paymentStatus === 'untracked' ? null : showPaymentRows
            ? <WarehousePurchasePaymentFields rows={paymentRows} setRows={setPaymentRows} accounts={accounts.data ?? []}
              pending={accounts.isPending} loadError={accounts.isError} onRetry={() => void accounts.refetch()} amountDue={amountDue}
              disabled={busy} editing={paymentEditable} autoAdd={editingPayment}
              errors={validationAttempt ? payment.errors : undefined} validationError={paymentError} />
            : <Text style={styles.readValue}><Text translate>Оплачено</Text> {balanceMoney(paidAmount)}</Text>}
          {!paymentEditable && canPay && (amountDue ?? 0) > 0
            ? <InlineAction label="+ Добавить платёж" onPress={() => onEditingPayment(true)} /> : null}
          {completed ? <WarehousePurchaseSettlement purchase={purchase ?? original} onReconciled={() => onCorrecting(false)}
            canReconcile={canEdit && permissions.canEditSection('finance') && !editingPayment && !documentChanged} /> : null}
        </View> : null}
        {editable ? <Field label="Комментарий" value={note} onChangeText={setNote} editable={!busy} maxLength={2000}
          multiline style={styles.note} /> : <ReadValue label="Комментарий" value={note || '—'} />}
      </Card>
      {compositionEditable && !original ? <View onLayout={({ nativeEvent: { layout } }) => {
        // «Импорт с ИИ» leads to the file field, as the PWA focuses it.
        if (importShown.current) return;
        importShown.current = true;
        scroller.current?.scrollTo({ y: layout.y, animated: true });
      }}>
        <WarehousePurchaseInvoiceImport disabled={busy || !ready || taxOptions.isPending} supplierId={supplier.id || undefined}
          appliedFiles={new Set(lines.flatMap((line) => line.invoiceFiles ?? []))} onBusy={setReadingInvoice} onRead={addInvoice} />
      </View> : null}
      {compositionEditable && imported ? <Card style={[styles.advanced, invoiceBlocked ? styles.checkBlocked : null]}>
        <Text style={styles.label} accessibilityRole="header" translate>{invoiceBlocked ? 'Накладная требует проверки' : 'Накладная распознана — сверьте позиции'}</Text>
        <Text style={styles.readValue}>«{imported.filename}»{imported.number ? ` · № ${imported.number}` : ''} · позиций — {imported.lines}
          {imported.total != null ? ` · итого ${balanceMoney(imported.total)}` : ''}{imported.supplier ? ` · ${imported.supplier}` : ''}</Text>
        {imported.supplier && !supplier.id ? <Text style={styles.muted} translate>Поставщика нет в справочнике: выберите его или оставьте поставку без поставщика.</Text> : null}
        {imported.entireInvoice && imported.total != null && Math.abs(total - imported.total) >= 0.009
          ? <Text style={styles.warning}>Разница с итогом поставки — {balanceMoney(Math.abs(total - imported.total))}. Проверьте строки, скидку и налог.</Text> : null}
        {documentIssues.map((issue, index) => <Text key={index} accessibilityRole="alert" style={styles.fieldNote}>• {issue.message}</Text>)}
        {reviewLines.length ? <Text style={styles.fieldNote}>Строки с расхождениями ({reviewLines.length}) отмечены в таблице: исправьте числа или подтвердите, что они верны.</Text> : null}
        {documentIssues.length ? <Checkbox label="Я сверил(а) позиции и итог с бумажной накладной — расхождение проверено"
          checked={!!imported.confirmed} disabled={busy} onChange={(confirmed) => setImported({ ...imported, confirmed })} /> : null}
        {invoiceBlocked ? <Text style={styles.muted} translate>Провести поставку можно после проверки. Сохранить её как черновик можно в любой момент.</Text> : null}
        {imported.warnings.length || documentWarnings.length ? <>
          <SectionToggle title="Замечания к распознаванию" warning open={warningsOpen} onPress={() => setWarningsOpen((value) => !value)} />
          {warningsOpen ? <>
            {documentWarnings.map((issue, index) => <Text key={'i' + index} style={styles.muted}>{issue.message}</Text>)}
            {imported.warnings.map((line, index) => <Text key={index} style={styles.muted}>{line}</Text>)}
          </> : null}
        </> : null}
      </Card> : null}
      {stockEditable && !ready && !ingredients.isError && !packages.isError &&
        <Text style={styles.muted} accessibilityRole="text" translate>Загрузка продуктов и фасовок…</Text>}
      {stockEditable && (ingredients.isError || packages.isError) ? <View style={styles.actions}>
        <Text style={styles.error} accessibilityRole="alert">
          <Text translate>Не удалось загрузить продукты или фасовки.</Text> {apiError(ingredients.error ?? packages.error)}
        </Text>
        <InlineAction label="Повторить загрузку" onPress={() => { void ingredients.refetch(); if (compositionEditable) void packages.refetch(); }} />
      </View> : null}
      <Card style={styles.products}>
        {taxOptions.isError ? <View style={styles.actions}><Text style={styles.error} accessibilityRole="alert" translate>Не удалось загрузить ставки налога.</Text>
          <InlineAction label="Повторить" onPress={() => void taxOptions.refetch()} /></View> : null}
        {lines.map((line) => {
        const ingredient = ingredientById.get(line.ingredientId);
        const issues = issuesFor(line.key);
        const options = ingredientOptions.some(({ value }) => value === line.ingredientId) || !line.saved ? ingredientOptions
          : [...ingredientOptions, { value: line.ingredientId, label: line.saved.ingredientName, searchText: undefined, detail: undefined, translate: false }];
        const compatible = availablePackages.filter((pack) => pack.isActive && pack.unitType === ingredient?.unitType);
        const unitOptions = [...(ingredient ? unitsForType(ingredient.unitType) : []), ...compatible
          .map((pack) => ({ value: `package:${pack.id}`, label: `${pack.name} (${pack.quantity} ${unitLabel(pack.unit)})`, translate: false })),
        ...purchaseCustomUnits(ingredient)
          .map(({ name, factor }, index) => ({ value: `custom:${index}`, label: `${name} (${factor} ${ingredient?.unit ?? ''})`, translate: false }))];
        const savedUnit = line.saved?.packageName
          ? line.saved.packageName + (line.saved.packageQuantity != null && line.saved.packageUnit
            ? ` (${line.saved.packageQuantity} ${unitLabel(line.saved.packageUnit)})` : '')
          : line.saved?.unit ?? '—';
        if (line.saved?.packageId && line.unit === `package:${line.saved.packageId}`) {
          const choice = unitOptions.find((option) => option.value === line.unit);
          if (choice) { choice.label = savedUnit; }
        }
        // The pack printed on the invoice: the row is counted in it without adding it to the directory.
        if (line.packOffer && ingredient) unitOptions.push({ value: INVOICE_PACK_UNIT, label: line.packOffer.name, translate: false });
        if (line.unit && !unitOptions.some(({ value }) => value === line.unit)) {
          unitOptions.push({ value: line.unit, label: line.saved ? savedUnit : unitLabel(line.unit as UnitCode), translate: false });
        }
        const gross = purchaseLineGross(line);
        const previous = lastPrices.data?.find(({ ingredientId }) => ingredientId === line.ingredientId);
        const previousPrice = previous ? purchaseLastPrice(line, previous, ingredient, availablePackages) : undefined;
        const disabled = busy || !ready || !line.ingredientId;
        const name = ingredient?.name ?? line.saved?.ingredientName;
        const packHint = invoicePackHint(line);
        // The previous price is shown for comparison only; it is applied by the user's own tap.
        const previousPriceNote = costs && stockEditable && ((previous && previousPrice !== undefined) || line.sourcePrice != null) ? <>
          {previous && previousPrice !== undefined ? <PreviousPrice price={previousPrice} date={previous.date} supplier={previous.supplier}
            current={purchaseNumber(line.price)} disabled={busy} wide={wide}
            onApply={() => updateLine(line.key, (value) => ({ ...value, price: String(previousPrice), gross: undefined }))} /> : null}
          {line.sourcePrice != null ? <Text style={styles.warning}>В накладной цена {formatPurchaseUnitPrice(String(line.sourcePrice))}. Проверьте расхождение с суммой строки.</Text> : null}
        </> : null;
        return <View key={line.key} style={[wide ? styles.line : styles.lineCard, line.review?.length ? wide ? styles.lineReview : styles.invalid : null]}>
          <View style={styles.lineHeading}>
          <View style={styles.product}>
          {compositionEditable ? <Select title="Наименование продукта" placeholder={line.sourceName ? 'Сопоставить с продуктом…' : 'Наименование'}
            value={line.ingredientId} options={options} searchable disabled={busy || !ready}
            style={selectStyle(!!issues?.product)}
            createOption={canCreateProduct ? { onCreate: (typed) => setCreatingProduct({ key: line.key, name: typed || line.normalizedName || line.sourceName || '' }),
              label: (typed) => typed ? '+ Создать товар «' + typed + '»' : '+ Создать новый товар' } : undefined}
            onChange={(ingredientId) => {
              const item = ingredientById.get(ingredientId);
              if (item) chooseProduct(line.key, item);
            }} />
            : <Text style={styles.label}>{name ?? 'Продукт'}</Text>}
          {issues?.product ? <Text style={styles.fieldError} translate>{issues.product}</Text> : null}
          {line.sourceName ? <Text style={styles.muted}>В накладной — {line.sourceName}{line.sourceUnit ? ', ' + line.sourceUnit : ''}</Text> : null}
          {compositionEditable && line.sourceName && line.ingredientId && line.matchSource === 'confirmed'
            ? <Text style={styles.muted} translate>Сопоставлено по прошлым поставкам.</Text> : null}
          {compositionEditable && line.sourceName && !line.ingredientId ? <View style={styles.chips}>
            {line.candidates?.length ? <Text style={styles.muted} translate>Возможно:</Text> : null}
            {(line.candidates ?? []).map((id) => ingredientById.get(id)).map((item) => item
              ? <FastPressable key={item.id} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Выбрать ${item.name}`}
                disabled={busy} onPress={() => chooseProduct(line.key, item)}>
                <Text style={styles.chipText} numberOfLines={1}>{item.name}</Text>
              </FastPressable> : null)}
            {canCreateProduct ? <FastPressable style={[styles.chip, styles.chipDashed]} accessibilityRole="button" disabled={busy}
              onPress={() => setCreatingProduct({ key: line.key, name: line.normalizedName || line.sourceName || '' })}>
              <Text style={styles.chipText} translate>+ Создать товар</Text>
            </FastPressable> : null}
          </View> : null}
          {line.confidence != null && line.confidence < 0.7 && !line.review?.length
            ? <Text style={styles.warning} translate>Строка распознана неуверенно — сверьте с накладной.</Text> : null}
          {line.notes?.map((note, index) => <Text key={index} style={styles.warning}>{note}</Text>)}
          </View>
          {compositionEditable && <FastPressable style={styles.remove} accessibilityRole="button" accessibilityLabel={`Убрать ${name ?? 'строку'}`} disabled={busy}
            onPress={() => setLines((current) => current.length > 1 ? current.filter(({ key }) => key !== line.key) : [newPurchaseLine(Crypto.randomUUID())])}>
            <PwaIcon name="trash" size={16} color={colors.danger} />
          </FastPressable>}
          </View>
          {line.review?.length ? <View style={styles.review} accessibilityRole="alert">
            {line.review.map((message, index) => <Text key={index} style={styles.fieldNote}>{message}</Text>)}
            {compositionEditable ? <FastPressable style={[styles.chip, styles.reviewAction]} accessibilityRole="button" disabled={busy}
              onPress={() => setLines((current) => current.map((entry) => entry.key === line.key ? { ...entry, review: undefined } : entry))}>
              <Text style={styles.chipText} translate>Проверено, данные верны</Text>
            </FastPressable> : null}
          </View> : null}
          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={[styles.cell, wide && styles.cellWide]}>
              <Text style={styles.smallLabel} translate>Фасовка</Text>
              {compositionEditable ? <Select title="Единица закупки" placeholder="Выберите единицу" value={line.unit}
                options={!line.ingredientId ? [{ value: line.unit, label: '—', translate: false }] : unitOptions}
                disabled={disabled} style={selectStyle(!!issues?.unit)}
                onChange={(unit) => changeUnit(line, unit)} />
                : <Text style={styles.readValue}>{savedUnit}</Text>}
              {issues?.unit ? <Text style={styles.fieldError} translate>{issues.unit}</Text> : null}
              {compositionEditable && line.sourceName && ingredient && !line.unit && line.sourceUnit
                ? <Text style={styles.warning}>В накладной — «{line.sourceUnit}», а «{ingredient.name}» учитывается в «{ingredient.unit}». Выберите единицу и проверьте количество.</Text> : null}
            </View>
            <View style={[styles.cell, wide && styles.cellWide]}>
              <Text style={styles.smallLabel} translate>Количество</Text>
              {stockEditable ? <Field accessibilityLabel={`Количество ${name ?? 'продукта'}`} value={line.quantity} keyboardType="decimal-pad"
                editable={!disabled} style={[styles.numeric, issues?.quantity ? styles.invalid : null]} selectTextOnFocus
                onChangeText={(quantity) => updateLine(line.key, (value) => ({ ...value, quantity, gross: undefined }))}
                onBlur={() => {
                  const quantity = purchaseNumber(line.quantity);
                  if (line.quantity.trim() && Number.isFinite(quantity) && quantity >= 0) {
                    updateLine(line.key, (value) => ({ ...value, quantity: String(purchaseQuantity(quantity)) }));
                  }
                }} />
                : <Text style={styles.readValue}>{line.quantity ? purchaseNumber(line.quantity).toLocaleString('ru-RU') : '—'}</Text>}
              {issues?.quantity ? <Text style={styles.fieldError} translate>{issues.quantity}</Text> : null}
            </View>
            {compositionEditable && packHint ? <View style={[styles.cellFull, styles.packNote]}>
              <Text style={styles.muted} accessibilityLabel={`В накладной: ${packHint}`}
                accessibilityHint="Пересчёт фасовки из накладной в складские единицы">{packHint}</Text>
              {line.packOffer && ingredient && canCreateSupplier ? <FastPressable accessibilityRole="button" disabled={busy} hitSlop={10}
                accessibilityLabel={`Добавить фасовку «${line.packOffer.name}» в справочник`}
                accessibilityHint="Фасовку можно будет выбирать в следующих поставках"
                onPress={() => void createPack(line)}>
                <Text style={[styles.quietLink, busy && styles.muted]} translate>в справочник</Text>
              </FastPressable> : null}
            </View> : null}
            {costs && <>
              <View style={[styles.cell, wide && styles.cellWide]}>
                <Text style={styles.smallLabel} translate>Цена за единицу</Text>
                {stockEditable ? <Field accessibilityLabel={`Цена ${name ?? 'продукта'}`} value={line.price} keyboardType="decimal-pad"
                  editable={!disabled} style={[styles.numeric, styles.money, issues?.price ? styles.invalid : null]}
                  rightSlot={<Text style={styles.suffix}>с</Text>}
                  onBlur={() => updateLine(line.key, (value) => ({ ...value, price: formatPurchaseUnitPrice(value.price, true) }))}
                  onChangeText={(price) => updateLine(line.key, (value) => ({ ...value, price, gross: undefined }))} />
                  : <Text style={styles.readValue}>{line.price ? formatPurchaseUnitPrice(line.price) : '—'}</Text>}
                {wide ? previousPriceNote : null}
                {issues?.price ? <Text style={styles.fieldError} translate>{issues.price}</Text> : null}
              </View>
              <View style={[styles.cell, wide && styles.cellWide]}>
                <Text style={styles.smallLabel} translate>{showTax ? 'Сумма без налога' : wide ? 'Общая сумма' : 'Сумма'}</Text>
                {stockEditable ? <Field accessibilityLabel={`Общая сумма ${name ?? 'продукта'}`} keyboardType="decimal-pad"
                  value={purchaseRowTotalText(line)} rightSlot={<Text style={styles.suffix}>с</Text>}
                  editable={!disabled && purchaseNumber(line.quantity) > 0} style={[styles.numeric, styles.money, issues?.total ? styles.invalid : null]}
                  onChangeText={(sum) => updateLine(line.key, (value) => ({ ...value, gross: sum, price: purchasePriceFromTotal(value.quantity, sum) }))} />
                  : <Text style={styles.readValue}>{Number.isFinite(gross) ? balanceMoney(gross) : '—'}</Text>}
                {issues?.total ? <Text style={styles.fieldError} translate>{issues.total}</Text> : null}
              </View>
              {!wide && previousPriceNote ? <View style={styles.cellFull}>{previousPriceNote}</View> : null}
              {showTax ? <>
                <View style={[styles.cell, wide && styles.cellWide]}>
                  <Text style={styles.smallLabel} translate>Налог</Text>
                  {stockEditable ? <Select title={`Налог ${name ?? 'продукта'}`} placeholder="Выберите налог" value={line.taxReview ? '' : line.taxId || 'none'}
                    style={selectStyle(!!issues?.tax)} disabled={busy || !line.ingredientId}
                    options={[{ value: 'none', label: 'Без налога' }, ...(taxOptions.data ?? []).filter((tax) => tax.id !== line.saved?.taxId)
                      .map((tax) => ({ value: tax.id, label: `${Number(tax.rate)}% (${tax.name})`, translate: false })),
                      ...(line.saved?.taxId ? [{ value: line.saved.taxId, label: `${line.saved.taxRate}% (${line.saved.taxName})`, translate: false }] : [])]}
                    onChange={(taxId) => updateLine(line.key, (value) => selectTax(value, taxId === 'none' ? '' : taxId))} />
                    : <Text style={styles.readValue}>{line.saved?.taxId ? `${line.saved.taxRate}% (${line.saved.taxName})` : 'Без налога'}</Text>}
                  {line.sourceTax ? <Text style={styles.muted}>НДС в накладной{line.sourceTax.rate != null ? ' ' + line.sourceTax.rate + '%' : ''}
                    {line.sourceTax.amount != null ? ' · ' + balanceMoney(line.sourceTax.amount) : ''}
                    {line.sourceTax.totalWithTax != null ? ' · Всего ' + balanceMoney(line.sourceTax.totalWithTax) : ''}</Text> : null}
                  {line.taxReview ? <Text style={styles.warning} translate>{issues?.tax ?? 'Проверьте сумму и выберите налог.'}</Text> : null}
                </View>
                <View style={[styles.cell, wide && styles.cellWide]}>
                  <Text style={styles.smallLabel} translate>Сумма с налогом</Text>
                  {stockEditable && line.taxId ? <Field accessibilityLabel={`Сумма с налогом ${name ?? ''}`} keyboardType="decimal-pad"
                    editable={!disabled && purchaseNumber(line.quantity) > 0} style={[styles.numeric, styles.money]} rightSlot={<Text style={styles.suffix}>с</Text>}
                    value={purchaseRowTotalText(line) === '' ? '' : String(purchaseMoney(gross * (1 + rateFor(line) / 100)))}
                    onChangeText={(text) => updateLine(line.key, (value) => {
                      const net = text.trim() === '' ? '' : String(purchaseMoney(purchaseNumber(text) / (1 + rateFor(value) / 100)));
                      return { ...value, gross: net, price: purchasePriceFromTotal(value.quantity, net) };
                    })} />
                    : <Text style={styles.readValue}>{Number.isFinite(gross) ? balanceMoney(purchaseMoney(gross * (1 + rateFor(line) / 100))) : '—'}</Text>}
                </View>
              </> : null}
            </>}
          </View>
        </View>;
        })}
        <View style={[styles.actions, styles.spread]}>
          {compositionEditable && <InlineAction label="+ Добавить ещё" disabled={busy}
            onPress={() => setLines((current) => [...current, newPurchaseLine(Crypto.randomUUID())])} />}
          {stockEditable && !discountVisible && <InlineAction label="+ Скидка поставщика" disabled={busy} onPress={() => setDiscountVisible(true)} />}
        </View>
        {costs && discountVisible && <View style={styles.discount}>
          {discountAmount > 0 && <Text style={styles.muted}>До скидки: {balanceMoney(subtotal)}</Text>}
          {stockEditable ? <Field label="Скидка поставщика" value={discount} onChangeText={setDiscount} accessibilityLabel="Скидка поставщика"
            keyboardType="decimal-pad" editable={!busy} style={[styles.numeric, styles.money, validationAttempt && discountError ? styles.invalid : null]}
            rightSlot={<Text style={styles.suffix}>с</Text>}
            onBlur={() => { if (Number.isFinite(discountInput) && discountInput >= 0) setDiscount(discountAmount.toFixed(2)); }} />
            : <ReadValue label="Скидка поставщика" value={balanceMoney(discountAmount)} />}
          {validationAttempt && discountError ? <Text style={[styles.fieldError, styles.right]} translate>{discountError}</Text> : null}
        </View>}
        {costs && showTax ? <Text style={styles.taxSummary}>Сумма без налога — {balanceMoney(purchaseMoney(subtotal - safeDiscount))} · Налог — {balanceMoney(taxTotal)}</Text> : null}
      </Card>
      {editable || separateInvoiceDate ? <Card style={styles.advanced}>
        <SectionToggle title="Накладная и дополнительные реквизиты" open={detailsOpen} onPress={() => setDetailsOpen((value) => !value)} />
        {detailsOpen ? <View style={styles.fieldGroup}>
          {editable ? <Checkbox label="Дата накладной отличается от даты поставки" checked={separateInvoiceDate} disabled={busy}
            onChange={(checked) => {
              setSeparateInvoiceDate(checked);
              if (!checked) setInvoiceTime({ date: timing.date, time: timing.time });
            }} /> : null}
          {separateInvoiceDate ? editable ? <>
            <WarehouseDateTimeField label="Дата накладной" value={invoiceTime} onChange={setInvoiceTime} disabled={busy} />
            {!dateValid ? <Text style={styles.fieldError} translate>Укажите дату и время накладной.</Text> : null}
          </> : <ReadValue label="Дата накладной" value={warehouseTimeDisplay(original?.date ?? initialOperationAt)} /> : null}
        </View> : null}
      </Card> : null}
      {completed && <Card style={styles.advanced}>
        <Text style={styles.label} accessibilityRole="header" translate>Возвраты по поставке</Text>
        {returns.isPending && <Text style={styles.muted} translate>Загрузка возвратов…</Text>}
        {returns.isError && <View style={styles.actions}>
          <Text style={styles.error} accessibilityRole="alert" translate>Не удалось загрузить возвраты.</Text>
          <InlineAction label="Повторить" onPress={() => void returns.refetch()} />
        </View>}
        {returns.isSuccess && !linkedReturns.length && <Text style={styles.muted} translate>Возвратов пока нет. Новый возврат и его черновик будут доступны здесь.</Text>}
        {linkedReturns.map((entry) => <View key={entry.id} style={[styles.actions, styles.returnRow]}>
          <Text style={styles.readValue}><Text translate>Возврат</Text> · {warehouseTimeDisplay(entry.createdAt)}</Text>
          <WarehouseStatusChip status={entry.status}>{returnStatus(entry.status)}</WarehouseStatusChip>
          <InlineAction label="Открыть возврат" onPress={() => onOpenReturn(entry.id)} />
        </View>)}
      </Card>}
      {!!original?.corrections?.length && <Card style={styles.advanced}>
        <SectionToggle title={`История исправлений (${original.corrections.length})`} open={correctionsOpen}
          onPress={() => setCorrectionsOpen((value) => !value)} />
        {correctionsOpen && original.corrections.map((entry) => <View key={entry.id} style={styles.correction}>
          <Text style={styles.readValue}>{warehouseTimeDisplay(entry.createdAt)} · {entry.actorName ?? 'Сотрудник'}</Text>
          <Text style={styles.muted}>{entry.reason ?? 'Исправление реквизитов'}{costs && entry.before.totalAmount !== entry.after.totalAmount
            ? ` · ${balanceMoney(entry.before.totalAmount)} → ${balanceMoney(entry.after.totalAmount)}` : ''}</Text>
        </View>)}
      </Card>}
      {errorText ? <Text accessibilityRole="alert" style={styles.error} translate>{errorText}</Text> : null}
      {stale && <Button title="Загрузить изменения" size="md" variant="secondary" loading={reloading} onPress={() => void reload()} />}
    </View>
    </AnchoredSelectScope>
    </ScrollView>
  </WarehouseWorkspace>;
}

const selectStyle = (invalid: boolean) => invalid ? { ...styles.select, ...styles.invalid } : styles.select;

/** PWA stock-document-format labels for the supplier returns of a supply. */
function returnStatus(status: string) {
  return status === 'posted' ? 'Проведён' : status === 'reversed' ? 'Сторнирован' : status === 'submitted' ? 'На утверждении' : 'Черновик';
}

/** PWA «Прошлая цена»: one tap fills it in; the supply it comes from is read out as the hint (a tooltip on the PWA). */
function PreviousPrice({ price, date, supplier, current, disabled, wide, onApply }: {
  price: number; date: string; supplier?: string; current: number; disabled: boolean; wide: boolean; onApply: () => void;
}) {
  const difference = Number.isFinite(current) ? Math.round((current - price) * 1e8) / 1e8 : 0;
  const ratio = price > 0 ? difference / price : null;
  const amount = formatPurchaseUnitPrice(String(price));
  return <FastPressable accessibilityRole="button" accessibilityLabel={`Подставить предыдущую цену ${amount}`} disabled={disabled}
    accessibilityHint={`Поставка от ${warehouseTimeDisplay(date)} (Бишкек)${supplier ? ` · ${supplier}` : ''}`} style={styles.previous} onPress={onApply}>
    <Text style={styles.previousText}>{wide ? null : <><Text translate>Прошлая цена</Text>{' '}</>}{amount}
      {difference ? <Text style={difference > 0 ? styles.warning : styles.success}> {difference > 0 ? '↑' : '↓'}
        {!wide && ratio != null ? ` ${ratio > 0 ? '+' : '−'}${Math.abs(ratio * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} %` : ''}</Text> : null}
    </Text>
  </FastPressable>;
}

function InlineAction({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return <FastPressable style={styles.inlineAction} accessibilityRole="button" disabled={disabled} onPress={onPress}>
    <Text style={[styles.link, disabled && styles.muted]} translate>{label}</Text>
  </FastPressable>;
}

function ReadValue({ label, value }: { label: string; value: string }) {
  return <View style={styles.readRow}>
    <Text style={styles.smallLabel} translate>{label}</Text>
    <Text style={styles.readValueRight}>{value}</Text>
  </View>;
}

function SectionToggle({ title, open, warning, onPress }: { title: string; open: boolean; warning?: boolean; onPress: () => void }) {
  return <FastPressable style={styles.lineHeading} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress}>
    <Text style={warning ? styles.warning : styles.label} translate>{title}</Text>
    <View style={open && { transform: [{ rotate: '180deg' }] }}><PwaIcon name="chevronDown" size={16} color={colors.textMuted} /></View>
  </FastPressable>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.lg },
  stack: { gap: spacing.md },
  metadata: { padding: 12, gap: 12 },
  products: { paddingHorizontal: 12, paddingVertical: 6, gap: 6 },
  advanced: { padding: 12, gap: 8 },
  fieldGroup: { gap: 5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  footerActions: { flexGrow: 1, alignItems: 'center' },
  footerButton: { flexGrow: 1, maxWidth: 240 },
  footerTotals: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 2 },
  footerTotal: { color: colors.textPrimary, fontSize: 14 },
  // Two equal columns that end at the edges of the card; a wide screen keeps one row.
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', rowGap: spacing.sm, columnGap: 8 },
  columnsWide: { flexWrap: 'nowrap' },
  cell: { flexBasis: '45%', flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 5 },
  cellWide: { flexBasis: 0 },
  cellFull: { flexBasis: '100%', minWidth: 0, gap: 5, alignItems: 'flex-start' },
  line: { paddingVertical: 10, gap: spacing.sm, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  // Phones: every receipt line is a card (PWA warehouse-supplies.css).
  lineCard: { padding: 10, marginBottom: 4, gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  correction: { paddingVertical: 10, gap: 4, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  lineReview: { borderLeftWidth: 3, borderLeftColor: colors.danger, paddingLeft: 8 },
  review: { gap: 6, padding: 8, borderRadius: radius.sm, backgroundColor: colors.dangerSoft, alignItems: 'flex-start' },
  reviewAction: { backgroundColor: colors.card },
  checkBlocked: { borderColor: colors.danger },
  fieldNote: { color: colors.danger, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 2 },
  chip: { minHeight: 32, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  chipDashed: { borderStyle: 'dashed' },
  chipText: { color: colors.primary, fontSize: 13 },
  lineHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  product: { flex: 1, minWidth: 0 },
  remove: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.textPrimary, fontWeight: '600' },
  smallLabel: { color: colors.textSecondary, fontSize: 13 },
  // One height for every control of a row, so a pair of fields is level.
  select: { height: 40, borderRadius: radius.sm, paddingHorizontal: 9 },
  documentField: { height: 40, borderRadius: radius.sm },
  numeric: { height: 40, borderRadius: radius.sm, textAlign: 'right', paddingHorizontal: 10, paddingVertical: 0 },
  // The currency sign sits inside the field, next to the amount.
  money: { paddingRight: 30 },
  note: { minHeight: 56, height: 'auto', textAlignVertical: 'top', borderRadius: radius.sm, paddingTop: 8, paddingBottom: 8 },
  readRow: { flexDirection: 'row', gap: 10, justifyContent: 'space-between', alignItems: 'flex-start' },
  readValue: { color: colors.textPrimary, fontSize: 14, flexShrink: 1 },
  readValueRight: { color: colors.textPrimary, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  inlineAction: { minHeight: 32, justifyContent: 'center' },
  link: { color: colors.primary, fontSize: 13 },
  packNote: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  quietLink: { color: colors.primary, fontSize: 13, textDecorationLine: 'underline', textDecorationStyle: 'dotted' },
  muted: { color: colors.textMuted, fontSize: 13 },
  error: { color: colors.danger },
  warning: { color: colors.warning, fontSize: 13 },
  success: { color: colors.success },
  taxSummary: { textAlign: 'right', fontSize: 14, color: colors.textPrimary, paddingVertical: 6 },
  previous: { minHeight: 28, justifyContent: 'center' },
  previousText: { color: colors.primary, fontSize: 12 },
  notice: { borderRadius: radius.sm, padding: 12, fontSize: 14, color: colors.textPrimary, backgroundColor: colors.warningSoft },
  invalid: { borderColor: colors.danger },
  fieldError: { color: colors.danger, fontSize: 12 },
  suffix: { color: colors.textMuted, fontSize: 13, width: 30, textAlign: 'center', alignSelf: 'flex-end' },
  spread: { justifyContent: 'space-between', alignItems: 'center' },
  discount: { gap: 5, alignItems: 'flex-end', paddingVertical: 6 },
  right: { textAlign: 'right', alignSelf: 'stretch' },
  returnRow: { justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
