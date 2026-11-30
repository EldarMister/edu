import type { Ingredient } from '@/services/api/warehouse';
import { ALL_UNITS, type UnitCode } from '@/services/api/warehouseUnits';
import { purchasePriceFromTotal, type PurchaseFormLine } from './warehousePurchaseForm';

export interface InvoiceLine {
  name: string;
  unit: string;
  quantity: number | null;
  price: number | null;
  total: number | null;
  details?: string;
  tax?: { rate: number | null; amount: number | null; totalWithTax: number | null; needsReview: boolean };
}
export interface InvoicePreview {
  lines: InvoiceLine[];
  supplier: string;
  invoiceDate: string;
  total: number | null;
  warnings: string[];
}

type CatalogEntry = Pick<Ingredient, 'id' | 'name' | 'unitType' | 'isActive' | 'preparationMode'>;

function words(value: string) {
  return value.toLowerCase().normalize('NFKC').replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
}

/** A supplier is chosen automatically only when exactly one directory entry has the same name. */
export function invoiceSupplierMatch<T extends { name: string }>(name: string, suppliers: readonly T[]) {
  const normalized = words(name);
  if (!normalized) return undefined;
  const matches = suppliers.filter((supplier) => words(supplier.name) === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}

function matchName(name: string, items: CatalogEntry[]) {
  const normalized = words(name);
  const exact = items.filter((item) => words(item.name) === normalized);
  if (exact.length === 1) return exact[0];
  if (exact.length || !normalized) return undefined;
  const matches = items.filter((item) => {
    const catalogName = words(item.name);
    return catalogName.length >= 4 && (' ' + normalized + ' ').includes(' ' + catalogName + ' ');
  });
  return matches.length === 1 ? matches[0] : undefined;
}

const recognizedUnits: Record<string, UnitCode> = {
  г: 'g', гp: 'g', гр: 'g', g: 'g', кг: 'kg', kg: 'kg', kr: 'kg', кr: 'kg', kг: 'kg', л: 'l', литр: 'l', l: 'l',
  мл: 'ml', ml: 'ml', шт: 'pcs', штук: 'pcs', pcs: 'pcs', pc: 'pcs',
};

/** The invoice unit, when it is of the product's unit type; empty asks the user to choose. */
export function invoiceUnit(unit: string, item?: CatalogEntry): string {
  const code = recognizedUnits[words(unit)];
  const type = ALL_UNITS.find((entry) => entry.code === code)?.type;
  return item && code && type === item.unitType ? code : '';
}

/** Recognized lines become rows to check; a product, unit and tax are filled only when unambiguous. */
export function invoiceRows(lines: InvoiceLine[], catalog: CatalogEntry[], taxes: { id: string; rate: number | string }[] = [],
  newKey: () => string): PurchaseFormLine[] {
  const items = catalog.filter((item) => item.isActive && item.preparationMode !== 'virtual');
  return lines.map((line) => {
    const item = matchName(line.name, items);
    const quantity = line.quantity == null ? '' : String(line.quantity);
    const net = line.total == null ? undefined : String(line.total);
    const computedPrice = net === undefined ? '' : purchasePriceFromTotal(quantity, net);
    const disagreement = line.price !== null && line.total !== null && line.quantity !== null &&
      Math.abs(line.price * line.quantity - line.total) > 0.011;
    const sourceTax = line.tax;
    const matches = sourceTax?.rate == null || sourceTax.needsReview ? [] : taxes.filter((tax) => Number(tax.rate) === sourceTax.rate);
    const taxId = matches.length === 1 ? matches[0].id : null;
    const taxReview = !!sourceTax && (sourceTax.needsReview || (!taxId && sourceTax.rate !== 0));
    return { key: newKey(), ingredientId: item?.id ?? '', quantity, unit: invoiceUnit(line.unit, item),
      price: net !== undefined ? computedPrice : line.price == null ? '' : String(line.price), gross: net,
      sourceName: line.name, sourceUnit: line.unit, sourcePrice: disagreement ? line.price : null, sourceTax, taxId, taxReview };
  });
}
