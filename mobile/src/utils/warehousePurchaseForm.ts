import type { Ingredient, LastPurchasePrice, PurchaseItem, PurchaseLineInput, WarehousePackage } from '@/services/api/warehouse';
import { ALL_UNITS, type UnitCode } from '@/services/api/warehouseUnits';

export interface InvoicePackaging { type: string; size: number; unit: UnitCode }
export interface InvoiceStock { unit: 'g' | 'ml' | 'pcs'; quantity: number }
/** A pack of the invoice that is not in the directory yet: created only when the user asks for it. */
export interface InvoicePackOffer { name: string; unit: UnitCode; quantity: number; count: number }
/** Row unit «the pack printed on the invoice»: counted in packs while the pack is not in the directory. */
export const INVOICE_PACK_UNIT = 'invoice-pack';

export type PurchaseFormLine = {
  key: string;
  ingredientId: string;
  quantity: string;
  unit: string;
  price: string;
  gross?: string;
  saved?: PurchaseItem;
  taxId?: string | null;
  /** Recognized invoice line the row was created from. */
  sourceName?: string;
  sourceUnit?: string;
  sourcePrice?: number | null;
  sourceTax?: { rate: number | null; amount: number | null; totalWithTax: number | null; needsReview: boolean };
  taxReview?: boolean;
  invoiceFiles?: string[];
  /** What was read on the invoice: quantity, pack and the same amount in stock units. */
  normalizedName?: string;
  sourceQuantity?: number | null;
  packaging?: InvoicePackaging | null;
  stock?: InvoiceStock | null;
  packOffer?: InvoicePackOffer;
  confidence?: number;
  matchSource?: 'confirmed' | 'exact' | 'name' | null;
  /** Catalogue products the server found similar, best first. */
  candidates?: string[];
  /** Critical findings of the invoice check: answered by correcting a number or by the user's confirmation. */
  review?: string[];
  notes?: string[];
};

export const purchaseNumber = (value: string) => value.trim() ? Number(value.trim().replace(',', '.')) : NaN;
export const purchaseMoney = (value: number) => Math.round((value + Number.EPSILON * Math.abs(value)) * 100) / 100;
export const purchaseQuantity = (value: number) => Math.round((value + Number.EPSILON * Math.abs(value)) * 1000) / 1000;
const unitFactor = (unit: string) => ALL_UNITS.find(({ code }) => code === unit)?.factor ?? 1;
const packageIdFor = (unit: string) => unit.startsWith('package:') ? unit.slice(8) : undefined;
const customUnitIndex = (unit: string) => unit.startsWith('custom:') ? Number(unit.slice(7)) : undefined;
/** Base units (g, ml, pcs) in one pack of the invoice. */
export const invoicePackBase = (offer: Pick<InvoicePackOffer, 'unit' | 'quantity'>) =>
  offer.quantity * (ALL_UNITS.find(({ code }) => code === offer.unit)?.factor ?? 0);

export function purchaseCustomUnits(ingredient?: Ingredient) {
  if (ingredient?.purchaseUnits?.length) return ingredient.purchaseUnits;
  return ingredient?.purchaseUnit && ingredient.purchaseFactor
    ? [{ name: ingredient.purchaseUnit, factor: ingredient.purchaseFactor }] : [];
}

export function newPurchaseLine(key: string): PurchaseFormLine {
  return { key, ingredientId: '', quantity: '', unit: 'kg', price: '' };
}

export function savedPurchaseLine(item: PurchaseItem): PurchaseFormLine {
  return {
    key: item.id, ingredientId: item.ingredientId, quantity: String(item.quantity),
    unit: item.packageId ? `package:${item.packageId}` : item.unitCode,
    price: String(item.purchasePrice), gross: String(item.grossTotal ?? purchaseMoney(item.quantity * item.purchasePrice)),
    saved: item, taxId: item.taxId ?? null,
  };
}

export function purchaseLineGross(line: PurchaseFormLine): number {
  return line.gross !== undefined ? purchaseNumber(line.gross)
    : purchaseMoney(purchaseQuantity(purchaseNumber(line.quantity)) * purchaseNumber(line.price));
}

/** Base units (g, ml, pcs) in one unit of the row. */
export function purchaseLineFactor(line: PurchaseFormLine, ingredient: Ingredient | undefined, packages: WarehousePackage[]) {
  return factorFor(line, ingredient, packages);
}

function factorFor(line: PurchaseFormLine, ingredient: Ingredient | undefined, packages: WarehousePackage[]) {
  // The pack of the invoice is known from the row itself.
  if (line.unit === INVOICE_PACK_UNIT) return line.packOffer ? invoicePackBase(line.packOffer) || undefined : undefined;
  const packageId = packageIdFor(line.unit);
  if (packageId) {
    return line.saved?.packageId === packageId && line.saved.packageFactor
      ? line.saved.packageFactor : packages.find(({ id }) => id === packageId)?.quantityBase;
  }
  const index = customUnitIndex(line.unit);
  if (index === undefined) return unitFactor(line.unit);
  const factor = purchaseCustomUnits(ingredient)[index]?.factor;
  return factor && ingredient ? factor * unitFactor(ingredient.displayUnit) : undefined;
}

export function purchaseAttachmentLinks(value: string): string[] | undefined {
  const links = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  try {
    return links.every((link) => link.length <= 2000 && ['http:', 'https:'].includes(new URL(link).protocol)) ? links : undefined;
  } catch {
    return undefined;
  }
}

export function purchaseLastPrice(
  line: PurchaseFormLine, previous: LastPurchasePrice, ingredient: Ingredient | undefined, packages: WarehousePackage[],
) {
  const currentFactor = factorFor(line, ingredient, packages);
  if (!currentFactor || !Number.isFinite(previous.unitPrice)) return undefined;
  return Math.round(previous.unitPrice / unitFactor(previous.unitCode) * currentFactor * 1e8) / 1e8;
}

export function changePurchaseLineUnit(line: PurchaseFormLine, unit: string, ingredient: Ingredient | undefined, packages: WarehousePackage[]): PurchaseFormLine {
  if (unit === line.unit) return line;
  const next: PurchaseFormLine = { ...line, unit, saved: undefined, gross: undefined };
  const oldFactor = factorFor(line, ingredient, packages);
  const newFactor = factorFor(next, ingredient, packages);
  const oldPrice = purchaseNumber(line.price);
  return oldFactor && newFactor && Number.isFinite(oldPrice)
    ? { ...next, price: String(Math.round(oldPrice / oldFactor * newFactor * 1e8) / 1e8) } : next;
}

/** The server applies the invoice discount to gross amounts. Do not send the
 * already-discounted line total when editing it again. */
export function purchaseLineInput(line: PurchaseFormLine, ingredient?: Ingredient): PurchaseLineInput | null {
  const quantity = purchaseQuantity(purchaseNumber(line.quantity));
  const price = purchaseNumber(line.price);
  const gross = purchaseLineGross(line);
  if (!line.ingredientId || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(gross) || gross < 0) return null;
  // The server remembers «name on the invoice → product» once the supply is posted.
  const source = line.sourceName?.trim() ? { sourceName: line.sourceName.trim().slice(0, 240) } : {};
  const priceOrTotal = { ...(line.gross === undefined ? { purchasePrice: price } : { total: purchaseMoney(gross) }), taxId: line.taxId ?? null, ...source };
  const packageId = packageIdFor(line.unit);
  if (packageId) {
    return { ingredientId: line.ingredientId, quantity, packageId, ...priceOrTotal,
      ...(line.saved?.packageId === packageId && line.saved.ingredientId === line.ingredientId ? { purchaseItemId: line.saved.id } : {}) };
  }
  if (line.unit === INVOICE_PACK_UNIT) {
    // The pack of the invoice is not in the directory: the line is received in its plain unit, for the same amount.
    return line.packOffer ? { ingredientId: line.ingredientId, quantity: purchaseQuantity(quantity * line.packOffer.quantity),
      unit: line.packOffer.unit, total: purchaseMoney(gross), taxId: line.taxId ?? null, ...source } : null;
  }
  const customIndex = customUnitIndex(line.unit);
  if (customIndex !== undefined) {
    const pack = purchaseCustomUnits(ingredient)[customIndex];
    return pack && ingredient
      ? { ingredientId: line.ingredientId, quantity: purchaseQuantity(quantity * pack.factor), unit: ingredient.displayUnit,
        total: purchaseMoney(gross), taxId: line.taxId ?? null, ...source }
      : null;
  }
  return { ingredientId: line.ingredientId, quantity, unit: line.unit as UnitCode, ...priceOrTotal,
    ...(line.saved && !line.saved.packageId && line.saved.ingredientId === line.ingredientId ? { purchaseItemId: line.saved.id } : {}) };
}

/** Allocate an invoice-wide discount in cents the same way as the posting transaction. */
export function purchaseTaxTotal(lines: { amount: number; rate: number }[], discount: number) {
  const subtotal = purchaseMoney(lines.reduce((sum, row) => sum + row.amount, 0));
  if (!(subtotal > 0)) return 0;
  let running = 0;
  let allocated = 0;
  let tax = 0;
  for (const row of lines) {
    running = purchaseMoney(running + row.amount);
    const target = purchaseMoney(running * discount / subtotal);
    const discountedAmount = purchaseMoney(row.amount - (target - allocated));
    tax += purchaseMoney(discountedAmount * row.rate / 100);
    allocated = target;
  }
  return purchaseMoney(tax);
}

/** Unit price that reproduces an entered line total for the quantity. */
export function purchasePriceFromTotal(quantity: string, total: string): string {
  const count = purchaseQuantity(purchaseNumber(quantity));
  const amount = purchaseNumber(total);
  return count > 0 && Number.isFinite(amount) ? String(Math.round(amount / count * 1e8) / 1e8) : '';
}

const unitPriceDigits = { minimumFractionDigits: 2, maximumFractionDigits: 8 };

/** PWA formatPurchaseUnitPrice: «12,50 с» for display, «12.50» after leaving the input. */
export function formatPurchaseUnitPrice(value: string, forInput = false): string {
  const price = purchaseNumber(value);
  if (!value.trim() || !Number.isFinite(price)) return value;
  return forInput ? price.toLocaleString('en-US', { ...unitPriceDigits, useGrouping: false })
    : `${price.toLocaleString('ru-RU', unitPriceDigits)} с`;
}

/** Text of the «Общая сумма» input: the typed amount, or quantity × price with kopecks. */
export function purchaseRowTotalText(line: PurchaseFormLine): string {
  if (line.gross !== undefined) return line.gross;
  if (!line.quantity.trim() || !line.price.trim()) return '';
  const total = purchaseLineGross(line);
  return Number.isFinite(total) ? total.toFixed(2) : '';
}

export function purchaseLineEntered(line: PurchaseFormLine) {
  return !!(line.ingredientId || line.quantity.trim() || line.price.trim() || line.gross?.trim() || line.sourceName);
}

export type PurchaseRowIssues = { product?: string; unit?: string; quantity?: string; price?: string; total?: string; tax?: string };

/** Field messages of a supply row, as in the PWA purchase form. */
export function purchaseRowIssues(line: PurchaseFormLine): PurchaseRowIssues {
  const issues: PurchaseRowIssues = {};
  if (line.taxReview) issues.tax = 'Сверьте налог с накладной и выберите ставку.';
  if (!line.ingredientId) issues.product = 'Выберите продукт.';
  if (line.ingredientId && !line.unit) issues.unit = 'Укажите единицу из накладной.';
  const quantity = purchaseNumber(line.quantity);
  if (!Number.isFinite(quantity) || !(purchaseQuantity(quantity) > 0)) issues.quantity = 'Введите количество больше нуля.';
  const value = line.gross ?? line.price;
  const amount = purchaseNumber(value);
  const gross = purchaseLineGross(line);
  if (!value.trim() || !Number.isFinite(amount) || amount < 0 || !Number.isFinite(gross) || gross < 0) {
    if (line.gross === undefined) issues.price = 'Введите цену. Для бесплатного товара укажите 0.';
    else issues.total = 'Введите сумму не меньше 0.';
  }
  return issues;
}

/** Errors of every entered row; an empty supply marks its first row. */
export function purchaseFormIssues(lines: PurchaseFormLine[]) {
  const issues = new Map<string, PurchaseRowIssues>();
  const entered = lines.filter(purchaseLineEntered);
  for (const line of entered) {
    const found = purchaseRowIssues(line);
    if (Object.keys(found).length) issues.set(line.key, found);
  }
  if (!entered.length && lines[0]) issues.set(lines[0].key, { product: 'Добавьте хотя бы один продукт.' });
  return issues;
}

export const purchaseUnitRoundingError = 'Для этой фасовки количество из накладной пришлось бы округлить. Выберите другую единицу.';

/**
 * A different unit for a recognized invoice line keeps the amount of stock unchanged.
 * Returns null when the converted quantity would have to be rounded.
 */
export function changeInvoiceLineUnit(line: PurchaseFormLine, unit: string, ingredient: Ingredient | undefined,
  packages: WarehousePackage[]): PurchaseFormLine | null {
  if (!line.unit && line.sourceName) return { ...line, unit };
  const next: PurchaseFormLine = { ...line, unit, saved: undefined, gross: undefined };
  const fromFactor = factorFor(line, ingredient, packages);
  const toFactor = factorFor(next, ingredient, packages);
  const count = purchaseNumber(line.quantity);
  if (!line.sourceName || !fromFactor || !toFactor || !Number.isFinite(count) || count <= 0) {
    return changePurchaseLineUnit(line, unit, ingredient, packages);
  }
  const exact = count * fromFactor / toFactor;
  const converted = purchaseQuantity(exact);
  if (!(converted > 0) || Math.abs(exact - converted) > 1e-9) return null;
  const value = line.gross ?? line.price;
  const amount = value.trim() && purchaseNumber(value) >= 0 ? purchaseRowTotalText(line) : undefined;
  const quantity = String(converted);
  const oldPrice = purchaseNumber(line.price);
  const price = amount == null
    ? Number.isFinite(oldPrice) ? String(Math.round(oldPrice / fromFactor * toFactor * 1e8) / 1e8) : ''
    : purchasePriceFromTotal(quantity, amount);
  return { ...next, quantity, price, gross: amount };
}

/** Correcting a number of the row answers the invoice finding about that row. */
export function answerInvoiceReview(before: PurchaseFormLine, after: PurchaseFormLine): PurchaseFormLine {
  if (!before.review?.length || after.review !== before.review) return after;
  const changed = (a?: string, b?: string) => !Object.is(purchaseNumber(a ?? ''), purchaseNumber(b ?? ''));
  return changed(before.quantity, after.quantity) || changed(before.price, after.price) || changed(before.gross, after.gross)
    ? { ...after, review: undefined } : after;
}

/**
 * A recognized line gets its product: the amount of the invoice stays, the product decides only the unit and the pack.
 * `choice` is the unit found for the pack of the invoice (invoiceUnitChoice).
 */
export function matchInvoiceLine(line: PurchaseFormLine, ingredientId: string,
  choice: { unit: string; quantity: number | null; packOffer?: InvoicePackOffer }): PurchaseFormLine {
  const quantity = choice.quantity == null ? line.quantity : String(choice.quantity);
  const amount = purchaseRowTotalText(line);
  return { ...line, ingredientId, matchSource: null, unit: choice.unit, packOffer: choice.packOffer, quantity, saved: undefined,
    ...(amount ? { price: purchasePriceFromTotal(quantity, amount), gross: line.gross === undefined ? undefined : amount } : {}) };
}

/**
 * The pack named on the invoice was created: the row is counted in it. Stock and the line amount stay the same.
 * Returns null when the quantity is not a whole number of such packs.
 */
export function applyCreatedPack(line: PurchaseFormLine, packageId: string, ingredient: Ingredient | undefined,
  packages: WarehousePackage[]): PurchaseFormLine | null {
  const offer = line.packOffer;
  if (!offer) return null;
  const packBase = offer.quantity * unitFactor(offer.unit);
  const count = purchaseNumber(line.quantity) * (factorFor(line, ingredient, packages) ?? 0) / packBase;
  if (!(packBase > 0) || !(count > 0) || Math.abs(count - purchaseQuantity(count)) > 1e-9) return null;
  const amount = purchaseRowTotalText(line);
  const quantity = String(purchaseQuantity(count));
  return { ...line, unit: `package:${packageId}`, quantity, packOffer: undefined, saved: undefined,
    ...(amount ? { price: purchasePriceFromTotal(quantity, amount), gross: amount } : {}) };
}

const wireNumber = (value: string) => Number.isFinite(purchaseNumber(value)) ? value.trim().replace(',', '.') : value;
const scaledPrice = (price: string, by: number) => {
  const value = purchaseNumber(price) * by;
  return price.trim() && Number.isFinite(value) && value >= 0 ? String(Number(value.toFixed(8))) : '';
};
type PackRow = { unit: string; quantity: string; price: string; packOffer?: InvoicePackOffer };
/**
 * A row counted in the pack of the invoice is stored in plain units, so every client that reads drafts understands it;
 * `invoicePack` lets the editors show the pack again.
 */
function invoicePackWireRow<T extends PackRow>(row: T): T & { invoicePack?: true } {
  const offer = row.packOffer;
  if (row.unit !== INVOICE_PACK_UNIT || !offer || !(offer.quantity > 0)) return row;
  const count = purchaseNumber(row.quantity);
  return { ...row, unit: offer.unit, invoicePack: true,
    quantity: Number.isFinite(count) ? String(purchaseQuantity(count * offer.quantity)) : row.quantity,
    price: scaledPrice(row.price, 1 / offer.quantity) };
}
/** The reverse; a row whose unit or quantity no longer fits the pack stays in plain units. */
function invoicePackEditorRow<T extends PackRow>(row: T): T {
  const offer = row.packOffer;
  if (!offer || typeof offer !== 'object' || row.unit !== offer.unit || !(offer.quantity > 0)) return row;
  const count = purchaseNumber(row.quantity) / offer.quantity;
  const whole = Number.isFinite(count) && Math.abs(count - purchaseQuantity(count)) <= 1e-6 * Math.max(1, Math.abs(count));
  if (row.quantity.trim() && !whole) return row;
  return { ...row, unit: INVOICE_PACK_UNIT, quantity: row.quantity.trim() ? String(purchaseQuantity(count)) : row.quantity,
    price: scaledPrice(row.price, offer.quantity) };
}

/**
 * Editor rows of a draft in the format shared with the PWA: the same draft opens in both clients.
 * The PWA names a row amount `total` and a product's own pack `pack:N`.
 */
export function purchaseDraftRows(lines: PurchaseFormLine[]): Record<string, unknown>[] {
  return lines.filter(purchaseLineEntered).map(invoicePackWireRow).map(({ saved: _saved, gross, unit, quantity, price, ...rest }) => ({
    ...rest, quantity: wireNumber(quantity), price: wireNumber(price),
    unit: unit.startsWith('custom:') ? 'pack:' + unit.slice(7) : unit,
    ...(gross === undefined ? {} : { total: wireNumber(gross) }),
  }));
}

/** Rows of a saved draft, including the ones that could not become receipt lines yet. */
export function purchaseDraftLines(draft: unknown, newKey: () => string): PurchaseFormLine[] | undefined {
  const rows = draft && typeof draft === 'object' ? (draft as { rows?: unknown }).rows : undefined;
  if (!Array.isArray(rows)) return undefined;
  const text = (value: unknown) => typeof value === 'string' ? value : '';
  const lines = rows.flatMap((raw): PurchaseFormLine[] => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    const { total, saved: _saved, gross: _gross, invoicePack, ...row } = raw as Partial<PurchaseFormLine> & { total?: unknown; invoicePack?: unknown };
    const unit = text(row.unit);
    const line: PurchaseFormLine = { ...row, key: text(row.key) || newKey(), ingredientId: text(row.ingredientId), quantity: text(row.quantity),
      unit: unit.startsWith('pack:') ? 'custom:' + unit.slice(5) : unit, price: text(row.price),
      ...(typeof total === 'string' ? { gross: total } : {}) };
    return [invoicePack === true ? invoicePackEditorRow(line) : line];
  });
  return lines.length ? lines : undefined;
}
