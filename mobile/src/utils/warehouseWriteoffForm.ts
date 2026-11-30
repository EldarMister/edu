import { randomUUID } from 'expo-crypto';
import { ALL_UNITS, type UnitCode } from '@/services/api/warehouseUnits';
import type { StockDocument, StockDocumentItem, WriteoffFileLine, WriteoffSourceInput, WriteoffSourceLine } from '@/services/api/stockDocuments';
import type { WarehousePackage as PackageUnit } from '@/services/api/warehouse';

export interface DraftWriteoffLine {
  sourceLineId: string;
  kind: 'ingredient' | 'dish';
  sourceId: string;
  variantId?: string;
  packageId?: string;
  packageSnapshotLineId?: string;
  packageName?: string;
  packageQuantity?: number;
  packageUnit?: UnitCode;
  packageFactor?: number;
  quantity: string;
  unit: UnitCode;
  name?: string;
  details?: string;
  /** Text recognized in an imported file when no product or quantity could be matched. */
  imported?: string;
}

export const emptyWriteoffLine = (): DraftWriteoffLine => ({ sourceLineId: randomUUID(), kind: 'ingredient', sourceId: '', quantity: '', unit: 'pcs' });

export type WriteoffLineIssue = { product?: string; quantity?: string };

/** PWA useWriteoffLines issues: one message per field of each started row. */
export function writeoffLineIssues(rows: DraftWriteoffLine[]): Map<string, WriteoffLineIssue> {
  return new Map(rows.map((row) => {
    const text = row.quantity.trim();
    const quantity = Number(text.replace(',', '.'));
    const quantityError = !(row.sourceId || row.quantity) ? undefined
      : !text || !/^\d+(?:[.,]\d+)?$/.test(text) || !Number.isFinite(quantity) || quantity <= 0 ? 'Введите количество больше нуля.'
        : quantity < 0.000001 ? 'Минимальное количество — 0,000001.' : undefined;
    return [row.sourceLineId, { product: !row.sourceId && !!(row.quantity || row.imported) ? 'Выберите продукт.' : undefined, quantity: quantityError }];
  }));
}

export function writeoffLineInput(row: DraftWriteoffLine): WriteoffSourceInput {
  return { sourceLineId: row.sourceLineId, kind: row.kind, sourceId: row.sourceId, variantId: row.variantId || undefined, quantity: Number(row.quantity.replace(',', '.')), unit: row.unit,
    details: row.details?.trim(),
    ...(row.packageId ? { packageId: row.packageId, ...(row.packageSnapshotLineId ? { packageSnapshotLineId: row.packageSnapshotLineId } : {}) } : {}) };
}

/** Switching the display unit preserves the physical amount; the server recalculates its recipe. */
export function changeWriteoffUnit(row: DraftWriteoffLine, unit: UnitCode): DraftWriteoffLine {
  const from = ALL_UNITS.find((entry) => entry.code === row.unit);
  const to = ALL_UNITS.find((entry) => entry.code === unit);
  if (!from || !to || from.type !== to.type || (row.unit === unit && !row.packageId)) return row;
  const quantity = Number(row.quantity.replace(',', '.'));
  const factor = row.packageId ? row.packageFactor ?? from.factor : from.factor;
  return { ...row, unit, packageId: undefined, packageSnapshotLineId: undefined, packageName: undefined, packageQuantity: undefined, packageUnit: undefined, packageFactor: undefined,
    quantity: row.quantity.trim() && Number.isFinite(quantity) ? String(Number((quantity * factor / to.factor).toPrecision(15))) : row.quantity };
}

export function changeWriteoffPackage(row: DraftWriteoffLine, pack: PackageUnit): DraftWriteoffLine {
  const sourceUnit = ALL_UNITS.find((unit) => unit.code === row.unit);
  const packageUnit = ALL_UNITS.find((unit) => unit.code === pack.unit);
  if (!sourceUnit || !packageUnit || sourceUnit.type !== packageUnit.type || !pack.isActive || !(pack.quantity > 0)) return row;
  return { ...row, unit: pack.unit, packageId: pack.id, packageSnapshotLineId: undefined,
    packageName: pack.name, packageQuantity: pack.quantity, packageUnit: pack.unit, packageFactor: pack.quantity * packageUnit.factor };
}

export function sameWriteoffSource(row: DraftWriteoffLine, snapshot: WriteoffSourceLine): boolean {
  return row.sourceLineId === snapshot.sourceLineId && row.kind === snapshot.kind && row.sourceId === snapshot.sourceId &&
    (row.variantId || '') === (snapshot.variantId || '') && row.quantity.trim() !== '' &&
    Number(row.quantity.replace(',', '.')) === snapshot.quantity && row.unit === snapshot.unitCode && (row.packageId ?? '') === (snapshot.packageId ?? '') &&
    (!row.packageId || row.packageSnapshotLineId === snapshot.sourceLineId);
}

export function writeoffFormKey(rows: DraftWriteoffLine[]): string {
  return JSON.stringify(rows.filter((row) => row.sourceId || row.quantity || row.imported).map((row) => ({
    ...writeoffLineInput(row), imported: row.imported, quantity: row.quantity.trim() && Number.isFinite(Number(row.quantity.replace(',', '.'))) ? Number(row.quantity.replace(',', '.')) : row.quantity,
  })));
}

export function writeoffPreviewPlan(rows: DraftWriteoffLine[], snapshots: WriteoffSourceLine[], refreshAll = false) {
  const entered = rows.filter((row) => row.sourceId || row.quantity);
  const saved = new Map(snapshots.map((line) => [line.sourceLineId, line]));
  const inputs = entered.map((row) => {
    const snapshot = saved.get(row.sourceLineId);
    return { ...writeoffLineInput(row), details: undefined,
      recipeSignature: !refreshAll && snapshot?.recipeSignature && sameWriteoffSource(row, snapshot) ? snapshot.recipeSignature : undefined };
  });
  return { inputs, needed: entered.length > 0 && (refreshAll || entered.length !== snapshots.length || inputs.some((input) => !input.recipeSignature)) };
}

export function writeoffDraftLines(sourceLines: WriteoffSourceLine[] = [], items: StockDocumentItem[] = []): DraftWriteoffLine[] {
  if (sourceLines.length) return sourceLines.map((line) => ({ sourceLineId: line.sourceLineId, kind: line.kind, sourceId: line.sourceId,
    variantId: line.variantId, quantity: String(line.quantity), unit: line.unitCode, name: line.name, details: line.details,
    ...(line.packageId ? { packageId: line.packageId, packageSnapshotLineId: line.sourceLineId, packageName: line.packageName,
      packageQuantity: line.packageQuantity, packageUnit: line.packageUnit, packageFactor: line.packageFactor } : {}) }));
  if (items.length) return items.map((item) => ({ sourceLineId: randomUUID(), kind: 'ingredient', sourceId: item.ingredientId,
    quantity: item.quantity == null ? '' : String(item.quantity), unit: stockItemUnit(item.unit), name: item.name }));
  return [emptyWriteoffLine()];
}

function stockItemUnit(value: string): UnitCode {
  return ALL_UNITS.find((unit) => unit.label === value || unit.code === value)?.code ?? 'pcs';
}

/** A historical amount belongs to the stored rows. A comment does not change
 * stock, but the current warehouse balances cannot price a changed document. */
export function recordedWriteoffAmounts(
  document: Pick<StockDocument, 'sourceLines' | 'items'>,
  rows: DraftWriteoffLine[],
  stockContextChanged: boolean,
) {
  if (stockContextChanged) return null;
  const entered = rows.filter((row) => row.sourceId || row.quantity || row.imported);
  if (document.sourceLines?.length) {
    const saved = new Map(document.sourceLines.map((line) => [line.sourceLineId, line]));
    if (entered.length !== saved.size || new Set(entered.map((row) => row.sourceLineId)).size !== entered.length) return null;
    const amounts = new Map<string, number | null>();
    for (const row of entered) {
      const line = saved.get(row.sourceLineId);
      if (!line || !sameWriteoffSource(row, line)) return null;
      amounts.set(row.sourceLineId, line.total);
    }
    return amounts;
  }
  const saved = new Map((document.items ?? []).map((item) => [item.ingredientId, item]));
  if (entered.length !== saved.size || new Set(entered.map((row) => row.sourceId)).size !== entered.length) return null;
  const amounts = new Map<string, number | null>();
  for (const row of entered) {
    const item = saved.get(row.sourceId);
    if (!item || row.kind !== 'ingredient' || row.packageId || !row.quantity.trim() ||
      row.unit !== stockItemUnit(item.unit) || Number(row.quantity.replace(',', '.')) !== item.quantity) return null;
    amounts.set(row.sourceLineId, item.value == null ? null : Math.abs(item.value));
  }
  return amounts;
}

/** Posted, not deleted documents; the amount is partial when any value is unknown. */
export function writeoffPostedTotals(documents: Pick<StockDocument, 'status' | 'deletedAt' | 'varianceValue'>[]) {
  const posted = documents.filter(({ status, deletedAt }) => status === 'posted' && !deletedAt);
  const known = posted.filter(({ varianceValue }) => varianceValue != null);
  return { count: posted.length, amount: known.reduce((sum, { varianceValue }) => sum + Math.abs(varianceValue!), 0),
    partial: known.length !== posted.length };
}

export type WriteoffChoice = { kind: 'ingredient' | 'dish'; sourceId: string; variantId?: string; name: string; unit: UnitCode };

/** Appends recognized file lines; a product and quantity are filled only on an exact, unambiguous match. */
export function importWriteoffRows(rows: DraftWriteoffLine[], lines: WriteoffFileLine[], choices: WriteoffChoice[]): DraftWriteoffLine[] | null {
  const existing = rows.filter((row) => row.sourceId || row.quantity || row.imported);
  if (existing.length + lines.length > 200) return null;
  const normalize = (value: string) => value.trim().toLocaleLowerCase('ru').replace(/\s+/gu, ' ');
  const typeOf = (code: UnitCode) => ALL_UNITS.find((unit) => unit.code === code)?.type;
  const next = lines.map((line): DraftWriteoffLine => {
    const matches = choices.filter((choice) => normalize(choice.name) === normalize(line.name));
    const unitText = normalize(line.unit).replace(/\.$/u, '');
    const unit = ALL_UNITS.find((item) => item.label === unitText || item.code === unitText)?.code
      ?? (unitText === 'порц' ? 'pcs' : undefined);
    const match = matches.length === 1 ? matches[0] : undefined;
    const quantity = line.quantity != null && line.quantity > 0 && match && unit && typeOf(unit) === typeOf(match.unit)
      ? String(line.quantity) : '';
    const imported = !quantity ? [line.name, [line.quantity, line.unit].filter((value) => value != null && value !== '').join(' ')]
      .filter(Boolean).join(' · ') : undefined;
    return { ...emptyWriteoffLine(), sourceId: match?.sourceId ?? '', kind: match?.kind ?? 'ingredient',
      variantId: match?.variantId, name: match?.name, unit: quantity && unit ? unit : match?.unit ?? 'pcs',
      quantity, details: line.details, imported };
  });
  return [...existing, ...next];
}
