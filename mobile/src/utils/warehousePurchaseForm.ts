import type { Ingredient, LastPurchasePrice, PurchaseItem, PurchaseLineInput, WarehousePackage } from '@/services/api/warehouse';
import { ALL_UNITS, type UnitCode } from '@/services/api/warehouseUnits';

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
};

export const purchaseNumber = (value: string) => value.trim() ? Number(value.trim().replace(',', '.')) : NaN;
export const purchaseMoney = (value: number) => Math.round((value + Number.EPSILON * Math.abs(value)) * 100) / 100;
export const purchaseQuantity = (value: number) => Math.round((value + Number.EPSILON * Math.abs(value)) * 1000) / 1000;
const unitFactor = (unit: string) => ALL_UNITS.find(({ code }) => code === unit)?.factor ?? 1;
const packageIdFor = (unit: string) => unit.startsWith('package:') ? unit.slice(8) : undefined;
const customUnitIndex = (unit: string) => unit.startsWith('custom:') ? Number(unit.slice(7)) : undefined;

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

function factorFor(line: PurchaseFormLine, ingredient: Ingredient | undefined, packages: WarehousePackage[]) {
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
  const priceOrTotal = { ...(line.gross === undefined ? { purchasePrice: price } : { total: purchaseMoney(gross) }), taxId: line.taxId ?? null };
  const packageId = packageIdFor(line.unit);
  if (packageId) {
    return { ingredientId: line.ingredientId, quantity, packageId, ...priceOrTotal,
      ...(line.saved?.packageId === packageId && line.saved.ingredientId === line.ingredientId ? { purchaseItemId: line.saved.id } : {}) };
  }
  const customIndex = customUnitIndex(line.unit);
  if (customIndex !== undefined) {
    const pack = purchaseCustomUnits(ingredient)[customIndex];
    return pack && ingredient
      ? { ingredientId: line.ingredientId, quantity: purchaseQuantity(quantity * pack.factor), unit: ingredient.displayUnit,
        total: purchaseMoney(gross), taxId: line.taxId ?? null }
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
