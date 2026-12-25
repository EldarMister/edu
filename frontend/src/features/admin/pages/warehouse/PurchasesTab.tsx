import { useEffect, useId, useRef, useState } from 'react';
import { DateTimePicker } from '@/components/DatePicker';
import { EditorPage, useEditorDirty } from './EditorPage';
import { Select } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { printReport } from '@/lib/report-output';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { IconPrinter, IconTrash } from '../../components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { useStockDocuments } from './stock-documents-api';
import { useSuppliers } from './settings-api';
import { usePackageMutations, usePackages } from './extended-api';
import { DocumentField, DocumentFooter } from './WarehouseUi';
import { DocumentProductPicker } from './DocumentProductPicker';
import { focusDocumentInput } from './document-focus';
import { StockOperationDateField } from './StockOperationDateField';
import { PurchaseSettlementPanel } from './PurchaseSettlementPanel';
import { paymentDraft, PurchasePaymentFields, recordedPaymentRows } from './PurchasePaymentFields';
import { usePurchaseSettlementAccounts } from './purchase-settlement-api';
import { SupplierForm } from './SupplierForm';
import { PurchaseInvoiceImport } from './PurchaseInvoiceImport';
import { INVOICE_PACK_UNIT, invoicePackBase, invoicePackEditorRow, invoicePackWireRow, invoiceOpenIssues, invoicePackHint, invoiceRows, invoiceSupplierMatch, invoiceUnit, invoiceUnitChoice, type InvoiceIssue, type InvoiceLine,
  type InvoicePackOffer, type InvoicePackaging, type InvoicePreview, type InvoiceStock } from './invoice-import-values';
import { ItemCard } from './ItemCard';
import { inventoryLocalTime, inventoryTimeDisplay, inventoryTimingError, inventoryTimingFor, inventoryTimingValue } from './inventory-time';
import './document-workspace.css';
import './inventory-workspace.css';
import './warehouse-supplies.css';
import { documentStatus, formatDocumentDate } from './stock-document-format';
import {
  useIngredients,
  usePurchase,
  usePurchaseMutations,
  useLastPurchasePrices,
  usePurchaseTaxOptions,
  purchaseNumber,
  type Ingredient,
  type Purchase,
  type WarehouseLocation,
} from './api';
import { ALL_UNITS, unitsForType, unitLabel, type UnitCode } from './units';
import { balanceMoney } from './balance-format';
import {
  convertPurchasePrice,
  formatPurchaseUnitPrice,
  purchasePriceChange,
  purchasePriceFromTotal,
  purchaseRowTotal,
  purchaseRowTotalText,
  purchaseTaxTotal,
  purchaseUnitFactor,
  roundPurchaseMoney,
  roundPurchaseQuantity,
  selectPurchaseProduct,
  type PurchaseRowValues,
} from './purchase-form-values';

export function PurchaseModal({
  id,
  warehouseId,
  locations,
  onClose,
  onReturn,
  onOpenDocument,
  openPayment = false,
  edit = false,
  importInvoice = false,
}: {
  id?: string;
  warehouseId: string;
  locations: WarehouseLocation[];
  onClose: () => void;
  onReturn?: (id: string, warehouseId: string) => void;
  onOpenDocument?: (id: string) => void;
  openPayment?: boolean;
  edit?: boolean;
  importInvoice?: boolean;
}) {
  const query = usePurchase(id ?? null);
  const permissions = usePermissions();
  const [requestedCorrection, setCorrecting] = useState(edit);
  const [editingPayment, setEditingPayment] = useState(openPayment);
  const correcting = requestedCorrection && query.data?.status === 'completed' &&
    permissions.canEditSection('warehouse') && permissions.canAction('warehouseReceive') && permissions.canAction('warehouseCosts');
  return (
    <EditorPage
      open
      onClose={onClose}
      title={
        !id ? 'Добавление поставки' : query.data && (correcting || editingPayment || query.data.status === 'draft')
          ? 'Редактирование поставки' : query.data ? `Поставка ${purchaseNumber(query.data.number)}` : 'Поставка'
      }
      className="supply-editor"
    >
      {id && query.isPending && (
        <div className="flex justify-center p-8">
          <Spinner />
        </div>
      )}
      {query.isError && (
        <p role="alert" className="text-danger">
          {apiError(query.error)}
        </p>
      )}
      {(!id || query.data) && (
        <PurchaseForm
          key={`${id ?? 'new'}:${query.data?.status ?? ''}:${correcting}:${editingPayment}:${!correcting && !editingPayment && query.data?.status === 'completed' ? query.data.updatedAt : ''}`}
          purchase={query.data}
          warehouseId={warehouseId}
          locations={locations}
          onClose={onClose}
          onReturn={onReturn}
          onOpenDocument={onOpenDocument}
          editingPayment={editingPayment}
          onEditingPayment={setEditingPayment}
          correcting={correcting}
          importInvoice={importInvoice}
          onCorrecting={setCorrecting}
        />
      )}
    </EditorPage>
  );
}

type Row = PurchaseRowValues & { key: string; ingredientId: string; unit: string; taxId?: string | null;
  invoiceFiles?: string[];
  sourceName?: string; sourceUnit?: string; sourcePrice?: number | null; sourceTax?: InvoiceLine['tax']; taxReview?: boolean;
  // Что прочитано в накладной: количество, фасовка и её пересчёт в складские единицы.
  normalizedName?: string; sourceQuantity?: number | null; packaging?: InvoicePackaging | null; stock?: InvoiceStock | null;
  /** Фасовки из накладной нет в справочнике: создаётся только по нажатию пользователя. */
  packOffer?: InvoicePackOffer;
  /** В черновике строка записана в обычных единицах, а в редакторе считается фасовкой из накладной. */
  invoicePack?: boolean;
  confidence?: number; matchSource?: 'confirmed' | 'exact' | 'name' | null; candidates?: string[];
  /** Критические замечания распознавания: снимаются правкой чисел в строке или подтверждением пользователя. */
  review?: string[]; notes?: string[] };
/** Сведения о накладной, из которой заполнена поставка. Сохраняются в черновике вместе со строками. */
type ImportedInvoice = { filename: string; entireInvoice: boolean; lines: number; supplier: string; number: string; total: number | null;
  warnings: string[]; issues: InvoiceIssue[]; method?: string; confirmed?: boolean };
const leavePrompt = { title: 'Сохранить поставку?', save: 'Сохранить черновик и выйти',
  question: 'В поставке есть несохранённые изменения. Черновик не меняет остатки, себестоимость и расчёты с поставщиком.' };
/** The editor rows of a saved draft, including the ones that could not become receipt lines yet. */
function savedDraft(purchase?: Purchase): { rows: Row[]; invoice?: ImportedInvoice; discount?: string } | undefined {
  const draft = purchase?.status === 'draft' ? purchase.draft : undefined;
  if (!draft || !Array.isArray(draft.rows)) return undefined;
  const text = (value: unknown) => typeof value === 'string' ? value : '';
  const rows = draft.rows.flatMap((raw): Row[] => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    const row = raw as Partial<Row>;
    return [invoicePackEditorRow({ ...row, key: text(row.key) || crypto.randomUUID(), ingredientId: text(row.ingredientId), quantity: text(row.quantity),
      unit: text(row.unit), price: text(row.price), total: typeof row.total === 'string' ? row.total : undefined })];
  });
  const invoice = draft.invoice as Partial<ImportedInvoice> | undefined;
  return rows.length ? { rows, discount: typeof draft.discount === 'string' ? draft.discount : undefined,
    invoice: invoice && typeof invoice.filename === 'string' && Array.isArray(invoice.issues) && Array.isArray(invoice.warnings)
      ? invoice as ImportedInvoice : undefined } : undefined;
}
const priceChangeFormatter = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const emptyRow = (): Row => ({
  key: crypto.randomUUID(),
  ingredientId: '',
  quantity: '',
  unit: 'pcs',
  price: '',
});
function PurchaseForm({
  purchase: latestPurchase,
  warehouseId,
  locations,
  onClose,
  onReturn,
  onOpenDocument,
  editingPayment,
  onEditingPayment,
  correcting,
  onCorrecting,
  importInvoice,
}: {
  purchase?: Purchase;
  warehouseId: string;
  locations: WarehouseLocation[];
  onClose: () => void;
  onReturn?: (id: string, warehouseId: string) => void;
  onOpenDocument?: (id: string) => void;
  editingPayment: boolean;
  onEditingPayment: (value: boolean) => void;
  correcting: boolean;
  onCorrecting: (value: boolean) => void;
  importInvoice: boolean;
}) {
  const purchaseSnapshot = useRef(latestPurchase).current;
  const purchase = !correcting && !editingPayment && latestPurchase?.status === 'completed' ? latestPurchase : purchaseSnapshot;
  const { can, canEditSection } = usePermissions();
  const costs = can('actions.warehouseCosts');
  const canReceive = canEditSection('warehouse') && can('actions.warehouseReceive') && costs;
  const canCreateSupplier = canEditSection('warehouse') && can('actions.warehouseSettings');
  const [requestKey] = useState(() => crypto.randomUUID());
  const [location, setLocation] = useState(purchase?.warehouseId ?? warehouseId);
  const suppliers = useSuppliers();
  const noSupplier = { id: '', name: 'Без поставщика' };
  const originalSupplier = purchase && (purchase.supplierId || (purchase.supplier && purchase.supplier !== noSupplier.name))
    ? { id: purchase.supplierId ?? 'legacy-supplier', name: purchase.supplier }
    : noSupplier;
  const [supplier, setSupplier] = useState(originalSupplier);
  const [newSupplierName, setNewSupplierName] = useState<string>();
  const supplierOptions = [noSupplier, ...(suppliers.data ?? [])];
  if (!supplierOptions.some(({ id }) => id === originalSupplier.id)) supplierOptions.push(originalSupplier);
  const [initialOperationAt] = useState(() => purchase?.effectiveAt ?? purchase?.postedAt ?? new Date().toISOString());
  const [date, setDate] = useState(() => inventoryLocalTime(purchase?.date ?? initialOperationAt));
  const [separateInvoiceDate, setSeparateInvoiceDate] = useState(() => !!purchase && inventoryLocalTime(purchase.date) !== inventoryLocalTime(initialOperationAt));
  const [dateValid, setDateValid] = useState(true);
  const [timing, setTiming] = useState(() => inventoryTimingFor(purchase ? purchase.effectiveAt ?? purchase.postedAt : initialOperationAt));
  const [timingValid, setTimingValid] = useState(true);
  const packages = usePackages();
  const packMutations = usePackageMutations();
  const [restored] = useState(() => savedDraft(purchase));
  const [newProduct, setNewProduct] = useState<{ key: string; name: string }>();
  const [rows, setRows] = useState<Row[]>(
    () =>
      restored?.rows ?? purchase?.items?.map((item) => ({
        key: item.id,
        ingredientId: item.ingredientId,
        taxId: item.taxId ?? null,
        quantity: String(item.quantity),
        unit: item.packageId ? `package:${item.packageId}` : item.unitCode,
        price: item.purchasePrice == null ? '' : String(item.purchasePrice),
        total: item.grossTotal == null ? undefined : String(item.grossTotal),
      })) ?? [emptyRow()],
  );
  const [discount, setDiscount] = useState(restored?.discount ?? String(purchase?.discount ?? 0));
  const [discountVisible, setDiscountVisible] = useState(Number(restored?.discount ?? purchase?.discount ?? 0) > 0);
  const [note, setNote] = useState(purchase?.note ?? '');
  const [error, setError] = useState('');
  const [readingInvoice, setReadingInvoice] = useState(false);
  const [imported, setImported] = useState<ImportedInvoice | undefined>(restored?.invoice);
  const issuesRef = useRef<HTMLElement>(null);
  // A second press before React has re-rendered the disabled buttons must not start another request.
  const saving = useRef(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  const formId = useId();
  const mutations = usePurchaseMutations();
  const ingredients = useIngredients('', location);
  const byId = new Map((ingredients.data ?? []).map((item) => [item.id, item]));
  const editable = canReceive && (!purchase || purchase.status === 'draft' || correcting);
  const canPay = canReceive && canEditSection('finance') && purchase?.status !== 'cancelled' && purchase?.paymentStatus !== 'untracked';
  const paymentEditable = canPay && (editable || editingPayment);
  const accounts = usePurchaseSettlementAccounts(paymentEditable);
  const [initialPayments] = useState(() => recordedPaymentRows(purchase?.payments));
  const [paymentRows, setPaymentRows] = useState(initialPayments);
  const [paymentRequestKey] = useState(() => crypto.randomUUID());
  const payment = paymentDraft(paymentRows, initialPayments);
  const stockEditable = editable && (purchase?.status !== 'completed' || purchase.canCorrectStock === true);
  const taxOptions = usePurchaseTaxOptions(stockEditable);
  const showTax = !!taxOptions.data?.length || !!purchase?.items?.some(item => item.taxId) || rows.some(row => row.sourceTax);
  function rateFor(row: Row) {
    if (!row.taxId) return 0;
    const saved = purchase?.items?.find(item => item.id === row.key && item.ingredientId === row.ingredientId && item.taxId === row.taxId);
    return saved?.taxRate ?? Number(taxOptions.data?.find(tax => tax.id === row.taxId)?.rate ?? 0);
  }
  const historicalCorrection = correcting && purchase?.historicalStockCorrection === true;
  const compositionEditable = stockEditable && !historicalCorrection;
  const timingEditable = editable && (!purchase || purchase.status === 'draft');
  const effectiveAt = inventoryTimingValue(timing, purchase?.effectiveAt ?? (!purchase ? initialOperationAt : undefined));
  const timingReady = !timingEditable || (timingValid && effectiveAt !== undefined && !inventoryTimingError(timing, undefined, true));
  const push = useNotifications((state) => state.push);
  const signature = JSON.stringify({ location, supplier, date, separateInvoiceDate, timing, rows, discount, note, confirmed: imported?.confirmed });
  const initialSignature = useRef(signature);
  const documentChanged = signature !== initialSignature.current;
  const paymentOnly = purchase?.status === 'completed' && payment.dirty && !documentChanged;
  // A new receipt and a draft can be left through «save draft and leave»; a posted receipt has no draft to save.
  const draftable = editable && !correcting && (!purchase || purchase.status === 'draft');
  const { markSaved } = useEditorDirty((editable && (documentChanged || !dateValid || !timingReady)) || payment.dirty,
    draftable ? () => persist(false, true) : undefined, draftable ? leavePrompt : undefined);
  const previousPriceBefore = correcting ? purchase?.effectiveAt ?? purchase?.date : effectiveAt ??
    (separateInvoiceDate ? inventoryTimingValue({ mode: 'past', local: date }, purchase?.date ?? initialOperationAt) ?? undefined : undefined);
  const previousPriceItems = stockEditable && timingReady && location ? rows.map((row) => row.ingredientId) : [];
  const lastPrices = useLastPurchasePrices(previousPriceItems, location, purchase?.id, previousPriceBefore);
  const returns = useStockDocuments(purchase?.warehouseId ?? undefined, 'supplier_return');
  const linkedReturns = (returns.data ?? []).filter((document) => document.sourcePurchaseId === purchase?.id);
  const catalogReady = ingredients.isSuccess && packages.isSuccess;
  const busy = readingInvoice ||
    mutations.create.isPending ||
    mutations.update.isPending ||
    mutations.complete.isPending ||
    mutations.cancel.isPending;
  const subtotal = roundPurchaseMoney(rows.reduce((sum, row) => sum + purchaseRowTotal(row), 0));
  const discountInput = Number(discount || 0);
  const discountAmount = roundPurchaseMoney(discountInput);
  const taxTotal = !stockEditable && purchase ? roundPurchaseMoney((purchase.items ?? []).reduce((sum, item) => sum + (item.taxAmount ?? 0), 0))
    : purchaseTaxTotal(rows.map(row => ({ amount: purchaseRowTotal(row), rate: rateFor(row) })), discountAmount);
  const total = !stockEditable && purchase ? purchase.totalAmount : roundPurchaseMoney(subtotal - discountAmount + taxTotal);
  const payableTotal = roundPurchaseMoney(total - (purchase?.returnedAmount ?? 0));
  const paidAmount = (purchase?.paidAmount ?? 0) + payment.amountChange;
  const showPaymentRows = paymentEditable || paymentRows.length > 0 || !paidAmount;
  const amountDue = purchase?.status === 'cancelled' || purchase?.paymentStatus === 'untracked'
    ? null : Math.max(0, roundPurchaseMoney(payableTotal - paidAmount));
  const paymentError = !payment.dirty ? '' : payment.payments.length > 20 || payment.reversePayments.length > 20
    ? 'За одно сохранение можно изменить до 20 платежей.'
    : payment.payments.length > 0 && roundPurchaseMoney(paidAmount) > payableTotal
      ? purchase?.returnedAmount ? 'Сумма платежей превышает сумму поставки за вычетом возврата.' : 'Сумма платежей превышает сумму поставки.' : '';
  const enteredRows = rows.filter((row) => row.ingredientId || row.quantity || row.price || row.total || row.sourceName);
  const locationError = location ? '' : 'Выберите склад.';
  const discountError = !Number.isFinite(discountInput) || discountInput < 0 || discountAmount > subtotal
    ? 'Скидка должна быть от 0 до суммы товаров.' : '';
  const rowErrors = new Map<string, { product?: string; unit?: string; quantity?: string; price?: string; total?: string; tax?: string }>();
  for (const row of enteredRows) {
    const issues: { product?: string; unit?: string; quantity?: string; price?: string; total?: string; tax?: string } = {};
    if (row.taxReview) issues.tax = 'Сверьте налог с накладной и выберите ставку.';
    if (!row.ingredientId) issues.product = 'Выберите продукт.';
    if (row.ingredientId && !row.unit) issues.unit = 'Укажите единицу из накладной.';
    if (!Number.isFinite(Number(row.quantity)) || !(roundPurchaseQuantity(Number(row.quantity)) > 0))
      issues.quantity = 'Введите количество больше нуля.';
    if (!(row.total ?? row.price).trim() || !Number.isFinite(Number(row.total ?? row.price)) ||
      Number(row.total ?? row.price) < 0 || !Number.isFinite(purchaseRowTotal(row)) || purchaseRowTotal(row) < 0)
      issues[row.total === undefined ? 'price' : 'total'] = row.total === undefined
        ? 'Введите цену. Для бесплатного товара укажите 0.' : 'Введите сумму не меньше 0.';
    if (Object.keys(issues).length) rowErrors.set(row.key, issues);
  }
  if (!enteredRows.length && rows[0]) rowErrors.set(rows[0].key, { product: 'Добавьте хотя бы один продукт.' });
  // Critical findings of the invoice check stay open until the numbers are corrected or the user confirms them.
  const reviewRows = enteredRows.filter((row) => row.review?.length);
  const documentIssues = imported ? invoiceOpenIssues(imported, total, imported.entireInvoice) : [];
  const invoiceBlocked = reviewRows.length > 0 || (documentIssues.length > 0 && !imported?.confirmed);
  const canCreateProduct = canEditSection('warehouse') && can('actions.warehouseReceive');
  useEffect(() => {
    if (validationAttempt)
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"] button')?.focus();
  }, [validationAttempt]);
  /** Base units in one unit of the row; the pack of the invoice is known from the row itself. */
  function rowUnitFactor(row: Row, unit: string, item?: Ingredient, original?: { packageId?: string | null; packageFactor?: number | null }) {
    return unit === INVOICE_PACK_UNIT ? (row.packOffer ? invoicePackBase(row.packOffer) : undefined)
      : purchaseUnitFactor(unit, item, packages.data, original);
  }
  /** A recognized line keeps its invoice amount: the product decides only the unit and the pack. */
  function matchedRow(source: Row, item: Ingredient): Row {
    const manual = { ...source, ingredientId: item.id, matchSource: null };
    if (source.sourceQuantity === undefined) return { ...manual, unit: invoiceUnit(source.sourceUnit ?? '', item) };
    const choice = invoiceUnitChoice({ unit: source.sourceUnit ?? '', quantity: source.sourceQuantity, packaging: source.packaging, stock: source.stock },
      item, packages.data);
    const quantity = choice.quantity == null ? source.quantity : String(choice.quantity);
    const amount = purchaseRowTotalText(source);
    return { ...manual, unit: choice.unit, packOffer: choice.packOffer, quantity,
      ...(amount ? { price: purchasePriceFromTotal(quantity, amount), total: source.total === undefined ? undefined : amount } : {}) };
  }
  function chooseItem(key: string, item: Ingredient) {
    setRows((current) => {
      const index = current.findIndex((row) => row.key === key);
      if (index < 0) return current;
      const source = current[index];
      const selected = source.sourceName ? matchedRow(source, item) : selectPurchaseProduct(source, item);
      return selected === current[index]
        ? current
        : current.map((row, rowIndex) => rowIndex === index ? selected : row);
    });
  }
  function choose(key: string, ingredientId: string) {
    const item = byId.get(ingredientId);
    if (item) chooseItem(key, item);
  }
  function update(key: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => {
      if (row.key !== key) return row;
      // Correcting a number answers the finding about that line.
      const corrected = !('review' in patch) && !!row.review && (['quantity', 'price', 'total'] as const)
        .some((field) => field in patch && !Object.is(Number(patch[field] ?? NaN), Number(row[field] ?? NaN)));
      return { ...row, ...patch, ...(corrected ? { review: undefined } : {}) };
    }));
  }
  /** Creates the pack printed on the invoice after the user asked for it; stock and the line amount stay the same. */
  async function createPack(row: Row) {
    const offer = row.packOffer;
    const item = byId.get(row.ingredientId);
    if (!offer || !item || packMutations.save.isPending) return;
    const packBase = offer.quantity * (ALL_UNITS.find((unit) => unit.code === offer.unit)?.factor ?? 0);
    const count = Number(row.quantity) * (rowUnitFactor(row, row.unit, item) ?? 0) / packBase;
    if (!(packBase > 0) || !(count > 0) || Math.abs(count - roundPurchaseQuantity(count)) > 1e-9) {
      setError('Количество в строке не делится на эту фасовку без остатка. Проверьте количество.');
      return;
    }
    setError('');
    try {
      const created = await packMutations.save.mutateAsync({ name: offer.name, unit: offer.unit, quantity: offer.quantity }) as { id: string };
      await packages.refetch();
      const amount = purchaseRowTotalText(row);
      const quantity = String(roundPurchaseQuantity(count));
      setRows((current) => current.map((entry) => entry.key === row.key ? { ...entry, unit: `package:${created.id}`, quantity, packOffer: undefined,
        ...(amount ? { price: purchasePriceFromTotal(quantity, amount), total: amount } : {}) } : entry));
    } catch (err) {
      setError(apiError(err));
    }
  }
  function selectTax(row: Row, taxId: string) {
    const change: Partial<Row> = { taxId: taxId || null, taxReview: false };
    if (row.taxReview && row.sourceTax?.totalWithTax != null && !row.price && row.total == null) {
      const rate = Number(taxOptions.data?.find(tax => tax.id === taxId)?.rate ?? 0);
      change.total = String(roundPurchaseMoney(row.sourceTax.totalWithTax / (1 + rate / 100)));
      change.price = purchasePriceFromTotal(row.quantity, change.total);
    }
    update(row.key, change);
  }
  function changeUnit(row: Row, unit: string) {
    if (!row.unit && row.sourceName) {
      update(row.key, { unit, review: row.review });
      return;
    }
    const item = byId.get(row.ingredientId);
    const original = purchase?.items?.find((entry) => entry.id === row.key && entry.ingredientId === row.ingredientId);
    const fromFactor = rowUnitFactor(row, row.unit, item, original);
    const toFactor = rowUnitFactor(row, unit, item, original);
    const price = convertPurchasePrice(row.price, fromFactor, toFactor);
    const count = Number(row.quantity);
    if (row.sourceName && fromFactor && toFactor && Number.isFinite(count) && count > 0) {
      // A different unit for a recognized invoice line must keep the amount of stock unchanged.
      const exact = count * fromFactor / toFactor;
      const converted = roundPurchaseQuantity(exact);
      if (!(converted > 0) || Math.abs(exact - converted) > 1e-9) {
        setError('Для этой фасовки количество из накладной пришлось бы округлить. Выберите другую единицу.');
        return;
      }
      const amount = (row.total ?? row.price).trim() && Number(row.total ?? row.price) >= 0
        ? purchaseRowTotalText(row) : undefined;
      const quantity = String(converted);
      setError('');
      update(row.key, { unit, quantity, price: amount == null ? price : purchasePriceFromTotal(quantity, amount), total: amount, review: row.review });
      return;
    }
    update(row.key, { unit, price, total: undefined, review: row.review });
  }
  function addInvoice(preview: InvoicePreview, filename: string, fileIds: string[]) {
    const added: Row[] = invoiceRows(preview.lines, ingredients.data ?? [], taxOptions.data, packages.data ?? [], preview.issues ?? [])
      .map(row => ({ ...row, invoiceFiles: fileIds }));
    setRows(current => [...current.filter(row => row.ingredientId || row.quantity || row.price || row.total || row.sourceName), ...added]);
    const knownSupplier = (suppliers.data ?? []).find((entry) => entry.id === preview.supplierId) ?? invoiceSupplierMatch(preview.supplier, suppliers.data ?? []);
    if (!note.trim() && preview.number) setNote(`Накладная № ${preview.number}`);
    if (!supplier.id && knownSupplier) setSupplier({ id: knownSupplier.id, name: knownSupplier.name });
    if (!separateInvoiceDate && preview.invoiceDate) {
      setSeparateInvoiceDate(true);
      setDate(preview.invoiceDate + 'T' + date.slice(11));
      setDateValid(true);
    }
    setImported({ filename, entireInvoice: enteredRows.length === 0, lines: preview.lines.length, supplier: preview.supplier,
      number: preview.number ?? '', total: preview.total, warnings: preview.warnings, issues: preview.issues ?? [], method: preview.method });
    setError('');
  }
  function printSupply() {
    const title = purchase ? `Поставка ${purchaseNumber(purchase.number)}${editable ? ' · черновик печати' : ''}` : 'Новая поставка · черновик печати';
    const operationDate = effectiveAt ?? purchase?.effectiveAt ?? purchase?.postedAt ?? purchase?.date ?? initialOperationAt;
    const locationName = locations.find((entry) => entry.id === location)?.name ?? '—';
    const caption = `${inventoryTimeDisplay(operationDate)} · ${locationName} · ${supplier.name}`;
    const previewHasDiscount = stockEditable && discountAmount > 0;
    const headings = ['Наименование', 'Фасовка', 'Количество', 'Цена за единицу',
      previewHasDiscount ? 'Сумма до скидки без налога' : 'Сумма без налога',
      ...(showTax ? ['Налог', ...(!previewHasDiscount ? ['Сумма с налогом'] : [])] : [])];
    const data = enteredRows.map((row) => {
      const item = byId.get(row.ingredientId);
      const original = purchase?.items?.find((entry) => entry.id === row.key && entry.ingredientId === row.ingredientId);
      const pack = packages.data?.find((entry) => row.unit === `package:${entry.id}`);
      const customPack = row.unit.startsWith('pack:') ? item?.purchaseUnits?.[Number(row.unit.slice(5))]?.name ?? item?.purchaseUnit : undefined;
      const savedPack = original?.packageId && row.unit === `package:${original.packageId}` ? original.packageName : undefined;
      const invoicePack = row.unit === INVOICE_PACK_UNIT ? row.packOffer?.name : undefined;
      const unit = savedPack || pack?.name || customPack || invoicePack || (row.unit ? unitLabel(row.unit as UnitCode) : '—');
      const amount = !stockEditable && original ? original.total : purchaseRowTotal(row);
      const rate = rateFor(row);
      const tax = !stockEditable && original ? original.taxAmount ?? 0 : roundPurchaseMoney(amount * rate / 100);
      const taxName = original?.taxId === row.taxId ? original?.taxName : taxOptions.data?.find((entry) => entry.id === row.taxId)?.name;
      return [
        original?.ingredientName ?? item?.name ?? row.sourceName ?? '—', unit,
        Number(row.quantity).toLocaleString('ru-RU', { maximumFractionDigits: 3 }),
        formatPurchaseUnitPrice(row.price), balanceMoney(amount),
        ...(showTax ? [row.taxId ? `${rate}%${taxName ? ` (${taxName})` : ''}` : 'Без налога',
          ...(!previewHasDiscount ? [balanceMoney(roundPurchaseMoney(amount + tax))] : [])] : []),
      ];
    });
    const summary = [
      discountAmount > 0 ? `Скидка — ${balanceMoney(discountAmount)}` : '',
      showTax ? `Налог — ${balanceMoney(taxTotal)}` : '',
      `Итого — ${balanceMoney(total)}`,
      purchase?.returnedAmount ? `Возвращено поставщику — ${balanceMoney(purchase.returnedAmount)}` : '',
      !editable && purchase?.debtAmount != null ? `К оплате — ${balanceMoney(purchase.debtAmount)}` : '',
      note.trim(),
    ].filter(Boolean).join('\n');
    if (!printReport(title, caption, headings, data, { title: 'Итого по поставке', text: summary })) {
      push({ message: 'Разрешите открытие окна печати в браузере.', at: new Date().toISOString() });
    }
  }
  /** The receipt line sent to the server for a finished row. */
  function itemBody(row: Row) {
    const quantity = roundPurchaseQuantity(Number(row.quantity));
    const item = byId.get(row.ingredientId);
    const packs = item?.purchaseUnits?.length
      ? item.purchaseUnits
      : item?.purchaseUnit && item.purchaseFactor
        ? [{ name: item.purchaseUnit, factor: item.purchaseFactor }]
        : [];
    const globalPackage = row.unit.startsWith('package:') ? row.unit.slice(8) : undefined;
    const original = purchase?.items?.find((entry) => entry.id === row.key && entry.ingredientId === row.ingredientId && (entry.packageId ?? undefined) === globalPackage);
    const lineValue =
      row.total === undefined
        ? { purchasePrice: Number(row.price) }
        : { total: purchaseRowTotal(row) };
    // The server remembers «name on the invoice → product» once the receipt is posted.
    const source = row.sourceName?.trim() ? { sourceName: row.sourceName.trim().slice(0, 240) } : {};
    if (globalPackage)
      return {
        ingredientId: row.ingredientId,
        quantity,
        packageId: globalPackage,
        taxId: row.taxId ?? null,
        ...(original ? { purchaseItemId: original.id } : {}),
        ...lineValue,
        ...source,
      };
    if (row.unit === INVOICE_PACK_UNIT && row.packOffer)
      // The pack of the invoice is not in the directory: the line is received in its plain unit, for the same amount.
      return {
        ingredientId: row.ingredientId,
        quantity: roundPurchaseQuantity(quantity * row.packOffer.quantity),
        taxId: row.taxId ?? null,
        unit: row.packOffer.unit,
        total: purchaseRowTotal(row),
        ...source,
      };
    const pack = row.unit.startsWith('pack:');
    const factor = pack ? (packs[Number(row.unit.slice(5))]?.factor ?? 1) : 1;
    return {
      ingredientId: row.ingredientId,
      quantity: quantity * factor,
      taxId: row.taxId ?? null,
      ...(original ? { purchaseItemId: original.id } : {}),
      unit: pack ? item?.displayUnit : row.unit,
      ...(row.total === undefined && !pack
        ? { purchasePrice: Number(row.price) / factor }
        : { total: purchaseRowTotal(row) }),
      ...source,
    };
  }
  /**
   * Saves the receipt. A draft takes every row as it is — unmatched and unfinished ones too — and posts nothing;
   * posting needs every row finished and the invoice findings resolved. Resolves to false when nothing was saved.
   */
  async function persist(complete: boolean, leaving = false): Promise<boolean> {
    if (busy || saving.current) return false;
    if (!editable && !paymentOnly || !paymentOnly && ((stockEditable && !catalogReady) || !dateValid || !date || !timingReady)) {
      if (leaving) setError('Черновик не сохранён: проверьте дату поставки и дождитесь загрузки продуктов и фасовок.');
      return false;
    }
    const asDraft = !complete && draftable;
    setError('');
    if (!asDraft) setValidationAttempt((attempt) => attempt + 1);
    if (payment.dirty && (!complete || !paymentEditable || paymentError || payment.errors.size)) {
      if (!complete) setError('Черновик сохраняется без оплаты. Удалите строки оплаты или проведите поставку.');
      return false;
    }
    if (!asDraft && discountError) setDiscountVisible(true);
    if (!asDraft && !paymentOnly && stockEditable && (locationError || discountError || rowErrors.size)) return false;
    if (!paymentOnly && stockEditable && !enteredRows.length) {
      setError(asDraft ? 'Черновик пуст. Добавьте продукт или загрузите накладную.' : 'Добавьте хотя бы один продукт.');
      return false;
    }
    if (!asDraft && !paymentOnly && stockEditable && (!Number.isFinite(total) || total < 0)) {
      setError('Проверьте общую сумму поставки и скидку.');
      return false;
    }
    if (complete && !paymentOnly && stockEditable && invoiceBlocked) {
      setError('Поставку нельзя провести, пока не устранены критические расхождения с накладной. Исправьте отмеченные строки или сохраните черновик.');
      issuesRef.current?.scrollIntoView({ block: 'center' });
      issuesRef.current?.focus({ preventScroll: true });
      return false;
    }
    saving.current = true;
    try {
      const settlement = payment.dirty ? { payments: payment.payments, reversePayments: payment.reversePayments, paymentRequestKey } : {};
      if (paymentOnly && purchase) {
        await mutations.update.mutateAsync({ id: purchase.id, expectedUpdatedAt: purchase.updatedAt, ...settlement });
        markSaved();
        push({ type: 'success', at: new Date().toISOString(), message: 'Оплата поставки сохранена' });
        onClose();
        return true;
      }
      // Keep the original link and label when editing other fields, even if the supplier is archived.
      const supplierChange = purchase && supplier.id === originalSupplier.id ? {}
        : { supplier: supplier.id ? supplier.name : '', supplierId: supplier.id || undefined };
      const body = {
        warehouseId: location || undefined,
        ...supplierChange,
        date: inventoryTimingValue({ mode: 'past', local: date }, purchase?.date ?? initialOperationAt)!,
        ...(timingEditable ? { effectiveAt } : {}),
        note: note.trim(),
        discount: asDraft && discountError ? 0 : discountAmount,
        // Only finished rows become receipt lines of a draft; the rest waits in the editor state.
        items: (asDraft ? enteredRows.filter((row) => !rowErrors.has(row.key)) : enteredRows).map(itemBody),
        ...(asDraft ? { draft: { version: 1, rows: enteredRows.map(invoicePackWireRow), invoice: imported, discount,
          ...(Number.isFinite(total) && total >= 0 ? { total } : {}) } } : {}),
      };
      if (purchase) {
        await mutations.update.mutateAsync({ id: purchase.id,
          ...(purchase.status === 'completed' && !stockEditable ? { date: body.date, ...supplierChange, note: body.note } : body),
          expectedUpdatedAt: purchase.updatedAt, complete: purchase.status === 'completed' ? false : complete, ...settlement });
      } else {
        await mutations.create.mutateAsync({ ...body, supplier: supplier.id ? supplier.name : '', complete, requestKey,
          ...(payment.dirty ? { payments: payment.payments } : {}) });
      }
      markSaved();
      push({ type: 'success', at: new Date().toISOString(), message: correcting ? 'Исправления поставки сохранены' : complete ? 'Поставка проведена. Остатки обновлены.' : 'Черновик сохранён. Остатки не изменились.' });
      // Leaving through the «save draft and leave» dialog: the navigation that was held back goes on by itself.
      if (!leaving) onClose();
      return true;
    } catch (err) {
      setError(apiError(err));
      return false;
    } finally {
      saving.current = false;
    }
  }
  return (
    <div ref={formRef} className="poster-form poster-form--document poster-purchase-form">
      {costs && can('actions.exportReports') && <WorkspaceHeaderActions>
        <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать"
          disabled={busy || !enteredRows.length || (stockEditable && (!catalogReady || !dateValid || !timingReady || !!locationError || !!discountError || !!rowErrors.size))}
          onClick={printSupply} />
      </WorkspaceHeaderActions>}
      {!costs && (
        <p role="alert" className="rounded-lg bg-warning/10 p-3 text-sm">
          Для приёмки товара с закупочными ценами нужен доступ к себестоимости. Обратитесь к владельцу.
        </p>
      )}
      {purchase?.status === 'completed' ? (
        <div className="supply-form-notice space-y-1 text-sm text-text-muted">
          <p>Поставка проведена{purchase.postedAt ? ` ${inventoryTimeDisplay(purchase.postedAt)} (Бишкек)` : ''}.{purchase.effectiveAt ? ' Остатки и себестоимость пересчитаны с даты складской операции.' : ' Остатки изменены в момент проведения.'}</p>
          {correcting && !stockEditable && <p role="status">{purchase.correctionBlockedReason} Доступно исправление реквизитов и комментария.</p>}
          {correcting && stockEditable && <p>{historicalCorrection
            ? 'Можно исправить количество и цену существующих товаров. Последующие движения и себестоимость будут пересчитаны. Склад, товары и фасовки сохраняются; предыдущая версия останется в истории.'
            : 'Исправление обновит остатки и себестоимость. Предыдущая версия останется в истории.'}</p>}
        </div>
      ) : null}
      <div className="supply-form-fields">
        {timingEditable ? <StockOperationDateField label="Дата и время поставки" value={timing} onChange={(next) => {
          setTiming(next);
          if (!separateInvoiceDate) { setDate(next.local); setDateValid(true); }
        }} onValidityChange={setTimingValid} disabled={busy} /> : <DocumentField label="Дата и время поставки">
          <span className="poster-readonly">{inventoryTimeDisplay(purchase?.effectiveAt ?? purchase?.postedAt ?? purchase?.date ?? initialOperationAt)}</span>
        </DocumentField>}
        <DocumentField label="Поставщик">
          {editable ? (
            <DocumentProductPicker
              label="Поставщик"
              placeholder="Выберите поставщика…"
              value={supplier.id}
              options={supplierOptions}
              fallbackName={supplier.name}
              onChange={(id) => {
                const selected = supplierOptions.find((option) => option.id === id);
                if (selected) setSupplier({ id: selected.id, name: selected.name });
              }}
              onCreate={canCreateSupplier ? setNewSupplierName : undefined}
              createLabel={(name) => name ? '+ Добавить поставщика «' + name + '»' : '+ Добавить нового поставщика'}
              disabled={busy}
            />
          ) : (
            <span className="poster-readonly">{supplier.name}</span>
          )}
          {editable && suppliers.isPending && <p role="status" className="mt-1 text-xs text-text-muted">Загрузка поставщиков…</p>}
          {editable && suppliers.isError && <p role="alert" className="mt-1 text-xs text-text-muted">
            Список поставщиков не загрузился. <button type="button" className="text-primary" onClick={() => void suppliers.refetch()}>Повторить загрузку</button>
          </p>}
        </DocumentField>
        {newSupplierName !== undefined && <SupplierForm initialName={newSupplierName}
          onSaved={({ id, name }) => setSupplier({ id, name })} onClose={() => setNewSupplierName(undefined)} />}
        <DocumentField label="Склад">
          {compositionEditable ? (
            <div data-invalid={!!validationAttempt && !!locationError || undefined}>
            <Select
              ariaLabel="Склад поставки"
              ariaInvalid={!!validationAttempt && !!locationError || undefined}
              ariaDescribedBy={validationAttempt && locationError ? `${formId}-location-error` : undefined}
              className="h-10 w-full"
              value={location}
              onChange={setLocation}
              options={locations.map((l) => ({ value: l.id, label: l.name }))}
              disabled={busy}
            />
            {!!validationAttempt && locationError && <p id={`${formId}-location-error`} className="mt-1 text-xs text-danger">{locationError}</p>}
            </div>
          ) : (
            <span className="poster-readonly whitespace-pre-wrap">
              {locations.find((entry) => entry.id === location)?.name ?? '—'}
            </span>
          )}
        </DocumentField>
        {(paymentEditable || purchase?.status === 'completed') && <DocumentField label="Оплата">
          {purchase?.paymentStatus !== 'untracked' && (showPaymentRows ? <PurchasePaymentFields rows={paymentRows} setRows={setPaymentRows}
            accounts={accounts.data ?? []} pending={accounts.isPending} loadError={accounts.isError} onRetry={() => { void accounts.refetch(); }}
            amountDue={amountDue} disabled={busy} editing={paymentEditable} autoAdd={editingPayment}
            errors={validationAttempt ? payment.errors : undefined} validationError={paymentError} />
            : <span className="poster-readonly">Оплачено {balanceMoney(paidAmount)}</span>)}
          {!paymentEditable && canPay && (amountDue ?? 0) > 0 && <button type="button" className="supply-payment-link"
            onClick={() => onEditingPayment(true)}>+ Добавить платёж</button>}
          {purchase?.status === 'completed' && <PurchaseSettlementPanel purchase={purchase} onReconciled={() => onCorrecting(false)}
            canReconcile={canReceive && canEditSection('finance') && !editingPayment && !documentChanged} />}
        </DocumentField>}
        <DocumentField label="Комментарий">
          {editable ? (
            <textarea
              className="input h-14 min-h-14 w-full"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          ) : (
            <span className="poster-readonly whitespace-pre-wrap">{note || '—'}</span>
          )}
        </DocumentField>
      </div>
      <div className="poster-purchase-products">
        {compositionEditable && !purchase && <div className="supply-import-area">
          <PurchaseInvoiceImport focusOnOpen={importInvoice} disabled={busy || !catalogReady || taxOptions.isPending}
            supplierId={suppliers.data?.some((entry) => entry.id === supplier.id) ? supplier.id : undefined}
            appliedFiles={new Set(rows.flatMap(row => row.invoiceFiles ?? []))} onBusy={setReadingInvoice} onRead={addInvoice} />
        </div>}
        {imported && compositionEditable && <section ref={issuesRef} tabIndex={-1} className="supply-invoice-check" aria-label="Проверка накладной"
          data-state={invoiceBlocked ? 'blocked' : 'ok'}>
          <p className="supply-invoice-check__title">{invoiceBlocked ? 'Накладная требует проверки' : 'Накладная распознана — сверьте позиции'}</p>
          <p className="text-text-secondary">«{imported.filename}»{imported.number ? ` · № ${imported.number}` : ''} · позиций — {imported.lines}
            {imported.total != null ? <> · итого {balanceMoney(imported.total)}</> : null}
            {imported.supplier ? <> · {imported.supplier}</> : null}</p>
          {imported.supplier && !supplier.id && <p className="text-text-muted">Поставщика нет в справочнике: выберите его или оставьте поставку без поставщика.</p>}
          {imported.entireInvoice && imported.total != null && Math.abs(total - imported.total) >= 0.009 &&
            <p className="text-warning">Разница с итогом поставки — {balanceMoney(Math.abs(total - imported.total))}. Проверьте строки, скидку и налог.</p>}
          {documentIssues.length > 0 && <ul className="supply-invoice-check__issues">
            {documentIssues.map((issue, i) => <li key={i}>{issue.message}</li>)}
          </ul>}
          {reviewRows.length > 0 && <p className="text-danger">Строки с расхождениями ({reviewRows.length}) отмечены в таблице: исправьте числа или подтвердите, что они верны.</p>}
          {documentIssues.length > 0 && <label className="supply-invoice-check__confirm">
            <input type="checkbox" checked={!!imported.confirmed} disabled={busy}
              onChange={(event) => setImported({ ...imported, confirmed: event.target.checked })} />
            <span>Я сверил(а) позиции и итог с бумажной накладной — расхождение проверено</span>
          </label>}
          {invoiceBlocked && <p className="text-text-muted">Провести поставку можно после проверки. Сохранить её как черновик можно в любой момент.</p>}
          {(imported.warnings.length > 0 || imported.issues.some((issue) => issue.severity === 'warning' && issue.line === undefined)) &&
            <details className="mt-1"><summary className="cursor-pointer text-warning">Замечания к распознаванию</summary>
              {imported.issues.filter((issue) => issue.severity === 'warning' && issue.line === undefined).map((issue, i) => <p key={'i' + i}>{issue.message}</p>)}
              {imported.warnings.map((line, i) => <p key={i}>{line}</p>)}</details>}
        </section>}
        {stockEditable && (ingredients.isPending || packages.isPending) && <p role="status" className="mb-3 text-sm text-text-muted">Загрузка продуктов и фасовок…</p>}
        {stockEditable && (ingredients.isError || packages.isError) && (
          <div role="alert" className="mb-3 text-sm text-danger">
            Не удалось загрузить продукты или фасовки. {apiError(ingredients.error ?? packages.error)}{' '}
            <button type="button" className="text-primary" onClick={() => { void ingredients.refetch(); void packages.refetch(); }}>Повторить загрузку</button>
          </div>
        )}
        <div className="poster-document-table overflow-x-auto" role="region" aria-label="Позиции поставки" tabIndex={0}>
          {taxOptions.isError && <p className="mb-2 text-sm text-danger" role="alert">Не удалось загрузить ставки налога. <button type="button" className="text-primary" onClick={() => void taxOptions.refetch()}>Повторить</button></p>}
          <table className="poster-table poster-purchase-table supply-lines-editor w-full table-fixed text-left text-sm">
            <colgroup>
              <col />
              <col style={{ width: showTax ? '12%' : '16%' }} />
              <col style={{ width: showTax ? '11%' : '17%' }} />
              <col style={{ width: showTax ? '13%' : '18%' }} />
              <col style={{ width: showTax ? '12%' : '17%' }} />
              {showTax && <><col style={{ width: '12%' }} /><col style={{ width: '12%' }} /></>}
              <col style={{ width: 40 }} />
            </colgroup>
            <thead>
              <tr className="border-b border-border text-xs font-normal text-text-muted">
                <th className="pb-3 pr-2 font-normal">Наименование</th>
                <th className="px-2 pb-3 font-normal">Фасовки</th>
                <th className="px-2 pb-3 font-normal">Количество</th>
                <th className="px-2 pb-3 font-normal">{costs && <>Цена<br />за единицу</>}</th>
                <th className="px-2 pb-3 font-normal">{costs && (showTax ? <>Сумма<br />без налога</> : <>Общая<br />сумма</>)}</th>
                {showTax && <><th className="px-2 pb-3 font-normal">Налог</th><th className="px-2 pb-3 text-right font-normal">Общая сумма</th></>}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const item = byId.get(row.ingredientId);
                const issues = validationAttempt ? rowErrors.get(row.key) : undefined;
                const errorId = `${formId}-${row.key}`;
                const options = item
                  ? unitsForType(item.unitType).map((u) => ({ ...u, value: String(u.value) }))
                  : [];
                const packs = item?.purchaseUnits?.length
                  ? item.purchaseUnits
                  : item?.purchaseUnit && item.purchaseFactor
                    ? [{ name: item.purchaseUnit, factor: item.purchaseFactor }]
                    : [];
                (packages.data ?? [])
                  .filter((p) => p.isActive && item && unitsForType(item.unitType).some((u) => u.value === p.unit))
                  .forEach((p) =>
                    options.push({
                      value: `package:${p.id}`,
                      label: `${p.name} (${p.quantity} ${unitLabel(p.unit)})`,
                    }),
                  );
                const original = purchase?.items?.find((i) => i.id === row.key && i.ingredientId === row.ingredientId);
                const previousPrice = lastPrices.data?.find((entry) => entry.ingredientId === row.ingredientId);
                const previousConverted = previousPrice ? convertPurchasePrice(
                  String(previousPrice.unitPrice),
                  purchaseUnitFactor(previousPrice.unitCode, item, packages.data),
                  rowUnitFactor(row, row.unit, item, original),
                ) : '';
                const previousPriceDelta = purchasePriceChange(row.price, previousConverted);
                const previousPriceAmount = formatPurchaseUnitPrice(previousConverted);
                const previousPriceDetails = previousPrice
                  ? [`Поставка от ${inventoryTimeDisplay(previousPrice.date)} (Бишкек) · ${previousPrice.supplier}`,
                    previousPriceDelta?.ratio == null ? '' : `Изменение цены: ${priceChangeFormatter.format(previousPriceDelta.ratio)}`].filter(Boolean).join('. ')
                  : '';
                if (original?.packageId && row.unit === `package:${original.packageId}`) {
                  const selected = options.find((option) => option.value === row.unit);
                  if (selected && original.packageName) {
                    selected.label = `${original.packageName}${original.packageQuantity != null && original.packageUnit
                      ? ` (${original.packageQuantity} ${unitLabel(original.packageUnit as UnitCode)})`
                      : ''}`;
                  }
                }
                if (row.packOffer && item) options.push({ value: INVOICE_PACK_UNIT, label: row.packOffer.name });
                if (row.unit && !options.some((o) => o.value === row.unit))
                  options.push({
                    value: row.unit,
                    label: original?.packageName ?? unitLabel((original?.unit ?? row.unit) as UnitCode),
                  });
                packs.forEach((pack, index) =>
                  options.push({
                    value: `pack:${index}`,
                    label: `${pack.name} (${pack.factor} ${item?.unit})`,
                  }),
                );
                return (
                  <tr key={row.key} className="border-b border-border" data-review={row.review?.length ? true : undefined}>
                    <td className="py-2 pr-2" data-cell="name">
                      {compositionEditable ? (
                        <DocumentProductPicker
                          id={`${errorId}-product-input`}
                          placeholder={row.sourceName ? 'Сопоставить с продуктом…' : undefined}
                          value={row.ingredientId}
                          options={(ingredients.data ?? []).filter((entry) => entry.preparationMode !== 'virtual').map((entry) => ({ ...entry, detail: entry.category ?? undefined }))}
                          onChange={(id) => choose(row.key, id)}
                          onSelected={() => focusDocumentInput(`${errorId}-quantity-input`)}
                          disabled={busy}
                          loading={ingredients.isPending}
                          loadError={ingredients.isError ? 'Не удалось загрузить продукты.' : undefined}
                          onRetry={() => void ingredients.refetch()}
                          error={issues?.product}
                          onCreate={canCreateProduct ? (name) => setNewProduct({ key: row.key, name: name || row.normalizedName || row.sourceName || '' }) : undefined}
                          createLabel={(name) => name ? '+ Создать товар «' + name + '»' : '+ Создать новый товар'}
                          label="Наименование продукта"
                          fallbackName={
                            purchase?.items?.find((entry) => entry.ingredientId === row.ingredientId)
                              ?.ingredientName
                          }
                        />
                      ) : (
                        <span>{original?.ingredientName ?? item?.name ?? 'Продукт'}</span>
                      )}
                      {row.sourceName && <p className="supply-line-note text-text-muted">В накладной — {row.sourceName}{row.sourceUnit ? ', ' + row.sourceUnit : ''}</p>}
                      {compositionEditable && row.sourceName && !row.ingredientId && <div className="supply-line-actions">
                        {!!row.candidates?.length && <span className="text-text-muted">Возможно:</span>}
                        {row.candidates?.flatMap((id) => byId.get(id) ?? []).map((candidate) => <button key={candidate.id} type="button"
                          className="supply-chip" disabled={busy} onClick={() => chooseItem(row.key, candidate)}>{candidate.name}</button>)}
                        {canCreateProduct && <button type="button" className="supply-chip supply-chip--new" disabled={busy}
                          onClick={() => setNewProduct({ key: row.key, name: row.normalizedName || row.sourceName || '' })}>+ Создать товар</button>}
                      </div>}
                      {row.ingredientId && row.matchSource === 'confirmed' && <p className="supply-line-note text-text-muted">Сопоставлено по прошлым поставкам.</p>}
                      {row.confidence != null && row.confidence < 0.7 && !row.review?.length &&
                        <p className="supply-line-note text-warning">Строка распознана неуверенно — сверьте с накладной.</p>}
                      {row.notes?.map((message, i) => <p key={i} className="supply-line-note text-warning">{message}</p>)}
                      {!!row.review?.length && <div className="supply-line-review" role="alert">
                        {row.review.map((message, i) => <p key={i}>{message}</p>)}
                        {compositionEditable && <button type="button" className="supply-chip" disabled={busy}
                          onClick={() => update(row.key, { review: undefined })}>Проверено, данные верны</button>}
                      </div>}
                    </td>
                    <td className="px-2 py-2" data-cell="unit">
                      <span className="supply-cell-label" aria-hidden="true">Фасовка</span>
                      {compositionEditable ? (
                        <Select
                          ariaLabel="Единица закупки"
                          ariaInvalid={!!issues?.unit}
                          placeholder="Выберите единицу"
                          className="h-9 w-full"
                          value={row.unit}
                          options={
                            !row.ingredientId
                              ? [{ value: row.unit, label: '—' }]
                              : options.length
                                ? options
                                : [{ value: row.unit, label: unitLabel(row.unit as UnitCode) }]
                          }
                          disabled={busy || !row.ingredientId || !catalogReady}
                          onChange={(unit) => changeUnit(row, unit)}
                        />
                      ) : (
                        <span>
                          {original?.packageName
                            ? `${original.packageName}${original.packageQuantity != null && original.packageUnit ? ` (${original.packageQuantity} ${unitLabel(original.packageUnit as UnitCode)})` : ''}`
                            : original?.unit ?? options.find((entry) => entry.value === row.unit)?.label ?? row.unit}
                        </span>
                      )}
                      {issues?.unit && <p className="mt-1 text-xs text-danger">{issues.unit}</p>}
                      {compositionEditable && row.sourceName && item && !row.unit && row.sourceUnit && <p className="supply-line-note text-warning">
                        В накладной — «{row.sourceUnit}», а «{item.name}» учитывается в «{item.unit}». Выберите единицу и проверьте количество.</p>}
                      {invoicePackHint(row) && <p className="supply-line-note flex flex-wrap gap-x-2 text-text-muted" title="Пересчёт фасовки из накладной в складские единицы">
                        <span>{invoicePackHint(row)}</span>
                        {compositionEditable && row.packOffer && item && canCreateSupplier && <><button type="button" className="supply-quiet-link"
                          title={`Добавить фасовку «${row.packOffer.name}» в справочник, чтобы выбирать её в следующих поставках`}
                          disabled={busy || packMutations.save.isPending} onClick={() => void createPack(row)}>в справочник</button></>}
                      </p>}
                    </td>
                    <td className="px-2 py-2" data-cell="quantity">
                      <span className="supply-cell-label" aria-hidden="true">Количество</span>
                      {stockEditable ? (
                        <>
                        <input
                          id={`${errorId}-quantity-input`}
                          className="input h-9 w-full text-right"
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          aria-label={`Количество ${item?.name ?? 'продукта'}`}
                          onFocus={(event) => event.currentTarget.select()}
                          aria-invalid={!!issues?.quantity || undefined}
                          aria-describedby={issues?.quantity ? `${errorId}-quantity` : undefined}
                          value={row.quantity}
                          disabled={busy || !row.ingredientId}
                          onChange={(e) => update(row.key, { quantity: e.target.value, total: undefined })}
                        onBlur={() => {
                          const quantity = Number(row.quantity);
                          if (row.quantity.trim() && Number.isFinite(quantity) && quantity >= 0)
                            update(row.key, { quantity: String(roundPurchaseQuantity(quantity)) });
                        }}
                        />
                        {issues?.quantity && <p id={`${errorId}-quantity`} className="mt-1 text-xs text-danger">{issues.quantity}</p>}
                        </>
                      ) : (
                        <span className="block text-right tabular-nums">
                          {Number(row.quantity).toLocaleString('ru-RU')}
                        </span>
                      )}
                    </td>
                    <td className="relative px-2 py-2" data-cell="price">
                      {costs && <span className="supply-cell-label" aria-hidden="true">Цена за единицу</span>}
                      {costs &&
                        (stockEditable ? (
                          <>
                            <span
                              aria-hidden
                              className="supply-table-operator"
                            >
                              ×
                            </span>
                            <div className="poster-value-unit">
                              <input
                                className="input h-9 min-w-0 w-full text-right"
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                aria-label={`Цена ${item?.name ?? 'продукта'}`}
                                aria-invalid={!!issues?.price || undefined}
                                aria-describedby={issues?.price ? `${errorId}-price` : undefined}
                                value={row.price}
                                onBlur={() => update(row.key, { price: formatPurchaseUnitPrice(row.price, true) })}
                                disabled={busy || !row.ingredientId}
                                onChange={(e) => update(row.key, { price: e.target.value, total: undefined })}
                              />
                              <span className="poster-value-unit__suffix">с</span>
                            </div>
                            {previousPriceAmount && <button type="button" className="supply-previous-price mt-1 text-xs text-primary hover:underline"
                              aria-label={`Подставить предыдущую цену ${previousPriceAmount}`} disabled={busy} title={previousPriceDetails}
                              onClick={() => update(row.key, { price: previousConverted, total: undefined })}>
                              <span className="supply-previous-price__label">Прошлая цена </span>{previousPriceAmount}
                              {previousPriceDelta && previousPriceDelta.difference !== 0 && <span aria-hidden="true"
                                className={previousPriceDelta.difference > 0 ? 'ml-1 text-warning' : 'ml-1 text-success'}>
                                {previousPriceDelta.difference > 0 ? '↑' : '↓'}
                                {previousPriceDelta.ratio != null && <span className="supply-previous-price__label"> {priceChangeFormatter.format(previousPriceDelta.ratio)}</span>}
                              </span>}
                            </button>}
                            {row.sourcePrice != null && <p className="mt-1 text-xs text-warning">В накладной цена {formatPurchaseUnitPrice(String(row.sourcePrice))}. Проверьте расхождение с суммой строки.</p>}
                            {issues?.price && <p id={`${errorId}-price`} className="mt-1 text-xs text-danger">{issues.price}</p>}
                          </>
                        ) : (
                          <span className="block text-right tabular-nums">{formatPurchaseUnitPrice(row.price)}</span>
                        ))}
                    </td>
                    <td className="relative px-2 py-2" data-cell="total">
                      {costs && <span className="supply-cell-label" aria-hidden="true">{showTax ? 'Сумма без налога' : 'Сумма'}</span>}
                      {costs &&
                        (stockEditable ? (
                          <>
                            <span
                              aria-hidden
                              className="supply-table-operator"
                            >
                              =
                            </span>
                            <div className="poster-value-unit">
                              <input
                                className="input h-9 min-w-0 w-full text-right tabular-nums"
                                type="number"
                                min="0"
                                step="0.01"
                                inputMode="decimal"
                                aria-label={`Общая сумма ${item?.name ?? 'продукта'}`}
                                aria-invalid={!!issues?.total || undefined}
                                aria-describedby={issues?.total ? `${errorId}-total` : undefined}
                                value={purchaseRowTotalText(row)}
                                disabled={busy || !row.ingredientId || !(Number(row.quantity) > 0)}
                                onChange={(e) => update(row.key, {
                                  total: e.target.value,
                                  price: purchasePriceFromTotal(row.quantity, e.target.value),
                                })}
                              />
                              <span className="poster-value-unit__suffix">с</span>
                            </div>
                            {issues?.total && <p id={`${errorId}-total`} className="mt-1 text-xs text-danger">{issues.total}</p>}
                          </>
                        ) : (
                          <span className="block text-right font-medium tabular-nums">
                            {balanceMoney(purchaseRowTotal(row))}
                          </span>
                        ))}
                    </td>
                    {showTax && <>
                      <td className="px-2 py-2" data-cell="tax">
                        <span className="supply-cell-label" aria-hidden="true">Налог</span>
                        {stockEditable ? <Select ariaLabel={`Налог ${item?.name ?? 'продукта'}`} ariaInvalid={!!issues?.tax}
                          placeholder="Выберите налог" value={row.taxReview ? '' : row.taxId || 'none'}
                          options={[{ value: 'none', label: 'Без налога' }, ...(taxOptions.data ?? []).filter(t => t.id !== original?.taxId)
                            .map(t => ({ value: t.id, label: `${Number(t.rate)}% (${t.name})` })),
                            ...(original?.taxId ? [{ value: original.taxId, label: `${original.taxRate}% (${original.taxName})` }] : [])]}
                          disabled={busy || !row.ingredientId} onChange={taxId => selectTax(row, taxId === 'none' ? '' : taxId)} />
                        : <span>{original?.taxId ? `${original.taxRate}% (${original.taxName})` : 'Без налога'}</span>}
                        {row.sourceTax && <p className="mt-1 text-xs text-text-muted">
                          НДС в накладной{row.sourceTax.rate != null ? ' ' + row.sourceTax.rate + '%' : ''}
                          {row.sourceTax.amount != null ? ' · ' + balanceMoney(row.sourceTax.amount) : ''}
                          {row.sourceTax.totalWithTax != null ? ' · Всего ' + balanceMoney(row.sourceTax.totalWithTax) : ''}
                        </p>}
                        {row.taxReview && <p className="mt-1 text-xs text-warning">{issues?.tax ?? 'Проверьте сумму и выберите налог.'}</p>}
                      </td>
                      <td className="px-2 py-2 text-right" data-cell="tax-total">
                        <span className="supply-cell-label" aria-hidden="true">Сумма с налогом</span>
                        {stockEditable && row.taxId ? <input className="input h-9 w-full text-right" aria-label={`Сумма с налогом ${item?.name ?? ''}`}
                          type="number" inputMode="decimal" min="0" step="0.01" disabled={busy || !row.ingredientId || !(Number(row.quantity) > 0)}
                          value={purchaseRowTotalText(row) === '' ? '' : String(roundPurchaseMoney(purchaseRowTotal(row) * (1 + rateFor(row) / 100)))}
                          onChange={e => {
                            const net = e.target.value === '' ? '' : String(roundPurchaseMoney(Number(e.target.value) / (1 + rateFor(row) / 100)));
                            update(row.key, { total: net, price: purchasePriceFromTotal(row.quantity, net) });
                          }} /> : <span>{balanceMoney(roundPurchaseMoney(purchaseRowTotal(row) * (1 + rateFor(row) / 100)))}</span>}
                      </td>
                    </>}
                    <td className="!px-0 py-2 text-center" data-cell="remove">
                      {compositionEditable && (
                        <button
                          type="button"
                          className="supply-remove"
                          disabled={busy}
                          aria-label={`Убрать ${item?.name ?? 'строку'}`}
                          onClick={() =>
                            setRows((current) =>
                              current.length > 1 ? current.filter((r) => r.key !== row.key) : [emptyRow()],
                            )
                          }
                        >
                          <IconTrash className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="poster-purchase-table-actions flex flex-wrap items-center justify-between gap-3">
          {compositionEditable && (
            <button
              type="button"
              className="py-3 text-sm text-primary"
              disabled={busy}
              onClick={() => {
                const row = emptyRow();
                setRows((current) => [...current, row]);
                focusDocumentInput(`${formId}-${row.key}-product-input`);
              }}
            >
              + Добавить ещё
            </button>
          )}
          {stockEditable && !discountVisible && (
            <button className="py-3 text-sm text-primary" type="button" disabled={busy} onClick={() => setDiscountVisible(true)}>
              + Скидка поставщика
            </button>
          )}
        </div>
        {costs && discountVisible && (
          <div className="poster-purchase-discount mt-3 flex flex-wrap items-center justify-end gap-3 text-sm">
            {discountAmount > 0 && <span className="text-text-muted">До скидки: {balanceMoney(subtotal)}</span>}
            <span>Скидка поставщика</span>
            {stockEditable ? (
              <div className="poster-value-unit w-40">
                <input
                  className="input h-9 min-w-0 w-full text-right"
                  aria-label="Скидка поставщика"
                  aria-invalid={!!validationAttempt && !!discountError || undefined}
                  aria-describedby={validationAttempt && discountError ? `${formId}-discount-error` : undefined}
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={discount}
                  disabled={busy}
                  onChange={(event) => setDiscount(event.target.value)}
                  onBlur={() => {
                    if (Number.isFinite(discountInput) && discountInput >= 0)
                      setDiscount(discountAmount.toFixed(2));
                  }}
                />
                <span className="poster-value-unit__suffix">с</span>
              </div>
            ) : <span>{balanceMoney(discountAmount)}</span>}
            {!!validationAttempt && discountError && <p id={`${formId}-discount-error`} className="w-full text-right text-xs text-danger">{discountError}</p>}
          </div>
        )}
        {costs && showTax && <p className="text-right text-sm">Сумма без налога — {balanceMoney(roundPurchaseMoney(subtotal - discountAmount))} · Налог — {balanceMoney(taxTotal)}</p>}
      </div>
      {(editable || separateInvoiceDate) && (
        <details className="poster-advanced">
          <summary className="cursor-pointer text-sm font-medium">Накладная и дополнительные реквизиты</summary>
          <div className="mt-3 space-y-3">
            {editable && <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={separateInvoiceDate} disabled={busy} onChange={(event) => {
                setSeparateInvoiceDate(event.target.checked);
                if (!event.target.checked) { setDate(timing.local); setDateValid(true); }
              }} />
              Дата накладной отличается от даты поставки
            </label>}
            {separateInvoiceDate && <DocumentField label="Дата накладной">
              {editable ? <div className="w-[250px] max-w-full"><DateTimePicker aria-label="Дата накладной" className="input h-9" value={date} onChange={setDate} onValidityChange={setDateValid} required disabled={busy} /></div>
                : <span className="poster-readonly">{inventoryTimeDisplay(purchase?.date ?? initialOperationAt)}</span>}
            </DocumentField>}
          </div>
        </details>
      )}
      {purchase?.status === 'completed' && <section className="space-y-3 border-t border-border pt-4">
        <h3 className="font-medium">Возвраты по поставке</h3>
        {returns.isPending && <p className="text-sm text-text-muted">Загрузка возвратов…</p>}
        {returns.isError && <p role="alert" className="text-sm text-danger">Не удалось загрузить возвраты. <button type="button" className="text-primary" onClick={() => void returns.refetch()}>Повторить</button></p>}
        {returns.isSuccess && !linkedReturns.length && <p className="text-sm text-text-muted">Возвратов пока нет. Новый возврат и его черновик будут доступны здесь.</p>}
        {linkedReturns.map((document) => <div key={document.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-sm">
          <span>Возврат · {formatDocumentDate(document.createdAt)}</span>
          <span className="document-status" data-status={document.status}>{documentStatus(document.status)}</span>
          {onOpenDocument && <button type="button" className="text-primary" onClick={() => onOpenDocument(document.id)}>Открыть возврат</button>}
        </div>)}
      </section>}
      {!!purchase?.corrections?.length && <details className="poster-advanced">
        <summary className="cursor-pointer text-sm font-medium">История исправлений ({purchase.corrections.length})</summary>
        <div className="mt-3 space-y-3 text-sm">{purchase.corrections.map((correction) => <div key={correction.id} className="border-b border-border pb-2">
          <p>{formatDocumentDate(correction.createdAt)} · {correction.actorName ?? 'Сотрудник'}</p>
          <p className="text-text-muted">{correction.reason}{costs && correction.before.totalAmount !== correction.after.totalAmount ? ` · ${balanceMoney(correction.before.totalAmount)} → ${balanceMoney(correction.after.totalAmount)}` : ''}</p>
        </div>)}</div>
      </details>}
      {newProduct && <ItemCard compact defaultKind="raw" initialName={newProduct.name}
        onClose={() => setNewProduct(undefined)} onSaved={(item) => chooseItem(newProduct.key, item)} />}
      {error && (
        <p role="alert" className="supply-form-error text-sm text-danger">
          {error}
        </p>
      )}
      <DocumentFooter total={costs ? <div className="supply-footer-totals">
        {amountDue != null && Number.isFinite(amountDue) && <span>К оплате: <strong className={amountDue > 0 ? 'text-danger' : undefined}>{balanceMoney(amountDue)}</strong></span>}
        <span>Итого: <strong>{Number.isFinite(total) ? balanceMoney(total) : '—'}</strong></span>
      </div> : undefined}>
        {editable || editingPayment ? (
          <>
            <button
              type="button"
              className="btn-primary btn-md"
              disabled={busy || !editable && !paymentOnly || !paymentOnly && ((stockEditable && !catalogReady) || !dateValid || !date || !timingReady)}
              onClick={() => void persist(true)}
            >
              Сохранить
            </button>
            {correcting || editingPayment ? <button type="button" className="btn-secondary btn-md" disabled={busy}
              onClick={() => { markSaved(); onCorrecting(false); onEditingPayment(false); }}>Отменить изменения</button> : <button
              type="button"
              className="btn-secondary btn-md"
              disabled={busy || (stockEditable && !catalogReady) || !dateValid || !date || !timingReady || payment.dirty}
              title={payment.dirty ? 'Чтобы сохранить черновик, удалите строки оплаты.' : undefined}
              onClick={() => void persist(false)}
            >
              Сохранить черновик
            </button>}
          </>
        ) : (
          <>
            <span className="document-status mr-auto self-center" data-status={purchase?.status}>
              {purchase?.status === 'cancelled'
                ? 'Проведение отменено'
                : purchase?.status === 'draft'
                  ? 'Черновик'
                  : 'Поставка проведена'}
            </span>
            {purchase?.status === 'completed' && canReceive && <button type="button" className="btn-primary btn-md" onClick={() => onCorrecting(true)}>{purchase.canCorrectStock ? 'Исправить' : 'Исправить реквизиты'}</button>}
            {purchase?.status === 'completed' && canReceive && onReturn && (
              <button
                type="button"
                className="btn-secondary btn-md"
                disabled={purchase.returnableItems?.every((item) => item.remainingQuantity <= 0)}
                onClick={() => onReturn(purchase.id, purchase.warehouseId ?? location)}
              >
                Возврат поставщику
              </button>
            )}
          </>
        )}
      </DocumentFooter>
    </div>
  );
}
