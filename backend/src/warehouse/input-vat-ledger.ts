import { Prisma, type StockInputVatConfirmation } from '@prisma/client';
import { addInputVat, emptyInputVat, invoiceInputVat, readInputVatSnapshot, scaleInputVat, vatZero as zero, type InputVatValue } from './input-vat-evidence';

const movementSelect = {
  id: true, ingredientId: true, warehouseId: true, warehouseKey: true, sourceType: true, sourceId: true, type: true, createdAt: true, recordedAt: true,
  beforeStock: true, afterStock: true, change: true, receiptValue: true, costAtMoment: true, valuationAdjustment: true,
  costKnown: true, valuationKnown: true, beforeValuationKnown: true,
  recipeSnapshot: true, inputVatEvidence: true, saleLineId: true, orderItemId: true, saleCycle: true,
} as const;
type Movement = Prisma.StockMovementGetPayload<{ select: typeof movementSelect }>;
const invoiceCorrectionSelect = { id: true, sourceId: true, createdAt: true, recordedAt: true, recipeSnapshot: true } as const;
type InvoiceCorrection = Prisma.StockMovementGetPayload<{ select: typeof invoiceCorrectionSelect }>;
type Balance = { ingredientId: string; warehouseKey: string; stock: Prisma.Decimal; avgCost: Prisma.Decimal; valuationKnown: boolean };
type InvoiceLine = { ingredientId: string; quantityBase: Prisma.Decimal; total: Prisma.Decimal; taxRate: Prisma.Decimal | null; taxAmount: Prisma.Decimal; inputVatKnown: boolean };
type Lane = { stock: Prisma.Decimal; bookAmount: Prisma.Decimal; value: InputVatValue; lastNetPrice: Prisma.Decimal | null };
export type InputVatOrigin = { ingredientId: string; warehouseKey: string; sourceKey: string; sourceId: string | null; kind: string; date: Date | null;
  quantity: Prisma.Decimal; bookAmount: Prisma.Decimal | null; bookKnown: boolean; proof: StockInputVatConfirmation | null; valid: boolean };
const epsilon = new Prisma.Decimal('0.0000001');
export const taxLane = (ingredientId: string, warehouseKey: string) => JSON.stringify([ingredientId, warehouseKey]);
const rowLane = (row: Movement) => taxLane(row.ingredientId, row.warehouseKey);
const groupKey = (row: Movement) => JSON.stringify([row.sourceType, row.sourceId]);
const eventTime = (row: Pick<Movement, 'recordedAt' | 'createdAt'>) => (row.recordedAt ?? row.createdAt).getTime();
const totalBookChange = (row: Movement) => row.change.mul(row.costAtMoment).add(row.valuationAdjustment);
const positive = (n: Prisma.Decimal) => Prisma.Decimal.max(n, zero);
const near = (a: Prisma.Decimal, b: Prisma.Decimal) => a.sub(b).abs().lte(epsilon);
const object = (value: Prisma.JsonValue | null) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const unitNet = (stock: Prisma.Decimal, value: InputVatValue) => stock.gt(0) && near(stock, value.quantity) ? value.net.div(stock) : null;

function groupBy<T>(rows: readonly T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

function historicalReceipt(row: Movement, lines: InvoiceLine[]) {
  const matches = lines.filter((line) => line.ingredientId === row.ingredientId && line.quantityBase.eq(row.change)
    && (row.receiptValue?.eq(line.total) ?? line.total.div(line.quantityBase).toDecimalPlaces(8).eq(row.costAtMoment)));
  if (!matches.length || !matches.every((line) => line.taxRate !== null || line.inputVatKnown)) return null;
  const first = invoiceInputVat(matches[0]);
  return matches.every((line) => line.taxAmount.eq(first.vat) && line.total.eq(first.net)) ? first : null;
}

// Old purchase corrections retain the invoice before and after the edit. Only use the
// snapshots when the line totals and warehouse explain the booked change exactly.
function invoiceVersion(raw: Prisma.JsonValue | undefined) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.items)) return null;
  const lines: InvoiceLine[] = [];
  for (const entry of raw.items) {
    const item = object(entry);
    if (typeof item.ingredientId !== 'string' || typeof item.quantityBase !== 'number' || item.quantityBase <= 0
      || typeof item.total !== 'number' || typeof item.taxAmount !== 'number'
      || (item.taxRate != null && typeof item.taxRate !== 'number')) return null;
    lines.push({ ingredientId: item.ingredientId, quantityBase: new Prisma.Decimal(item.quantityBase), total: new Prisma.Decimal(item.total),
      taxAmount: new Prisma.Decimal(item.taxAmount), taxRate: item.taxRate == null ? null : new Prisma.Decimal(item.taxRate), inputVatKnown: item.inputVatKnown === true });
  }
  return { warehouseId: raw.warehouseId, lines };
}

function invoiceHistory(rows: InvoiceCorrection[]) {
  const versions = new Map<string, { row: InvoiceCorrection; before: NonNullable<ReturnType<typeof invoiceVersion>>; after: NonNullable<ReturnType<typeof invoiceVersion>> }[]>();
  for (const row of rows) {
    if (!row.sourceId) continue;
    const snapshot = object(row.recipeSnapshot);
    const before = invoiceVersion(snapshot.before), after = invoiceVersion(snapshot.after);
    if (!before || !after) continue;
    const history = versions.get(row.sourceId) ?? [];
    history.push({ row, before, after });
    versions.set(row.sourceId, history);
  }
  for (const history of versions.values()) history.sort((a,b) => eventTime(a.row) - eventTime(b.row));
  return versions;
}

function previousCorrection(row: Movement, history: ReturnType<typeof invoiceHistory>) {
  if (!row.sourceId) return null;
  const candidates = (history.get(row.sourceId) ?? []).filter((entry) => entry.row.id === row.id
    || (!!row.recordedAt && entry.row.recordedAt?.getTime() === row.recordedAt.getTime()));
  if (candidates.length !== 1) return null;
  const versionTotal = (version: typeof candidates[number]['before']) => {
    const lines = (version.warehouseId === row.warehouseId || (version.warehouseId == null && row.warehouseKey === 'default'))
      ? version.lines.filter((line) => line.ingredientId === row.ingredientId) : [];
    return { quantity: lines.reduce((sum,line) => sum.add(line.quantityBase), zero), amount: lines.reduce((sum,line) => sum.add(line.total), zero),
      tax: lines.reduce((sum,line) => addInputVat(sum,invoiceInputVat(line)), emptyInputVat()) };
  };
  const before = versionTotal(candidates[0].before), after = versionTotal(candidates[0].after);
  if (!after.quantity.sub(before.quantity).eq(row.change) || after.amount.sub(before.amount).sub(totalBookChange(row)).abs().gte('0.01')) return null;
  return addInputVat(after.tax, scaleInputVat(before.tax, -1));
}

export function replayInputVat(rows: Movement[], current: Balance[], proofs: StockInputVatConfirmation[], invoices: Map<string, InvoiceLine[]>,
  includeJournal = false, relatedCorrections: InvoiceCorrection[] = []) {
  const byLane = groupBy(rows, rowLane);
  const byDocument = groupBy(rows, groupKey);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const correctionEvents = [...rows.filter(row => row.sourceType === 'purchase' && row.type === 'correction'), ...relatedCorrections];
  const corrections = invoiceHistory(correctionEvents);
  const firstCorrectionTime = new Map<string, number>();
  for (const row of correctionEvents) if (row.sourceId) {
    firstCorrectionTime.set(row.sourceId, Math.min(firstCorrectionTime.get(row.sourceId) ?? Infinity, eventTime(row)));
  }
  const originalInvoices = new Map(invoices);
  for (const [purchaseId, firstTime] of firstCorrectionTime) {
    // The live invoice and a later revision cannot establish what the earliest edit replaced.
    originalInvoices.delete(purchaseId);
    const versions = corrections.get(purchaseId) ?? [];
    const [first, second] = versions;
    if (first && eventTime(first.row) === firstTime && (!second || eventTime(second.row) !== firstTime)) {
      originalInvoices.set(purchaseId, first.before.lines);
    }
  }
  const amendments = new Set<string>();
  const previousValues = new Map<string, InputVatValue>();
  const adjustments = new Map<string, InputVatValue>();
  // Tax-only invoice amendments restate the original receipt. Stock already transferred or consumed
  // must retain its proportion of the amended invoice even though its financial book value did not change.
  for (const row of rows) {
    if (row.sourceType !== 'purchase' || row.type !== 'correction') continue;
    const previous = !row.inputVatEvidence ? previousCorrection(row, corrections) : null;
    if (previous) previousValues.set(row.id, previous);
    if (!(object(row.inputVatEvidence).appliesToReceipt === true || (previous && row.change.isZero() && totalBookChange(row).isZero()))) continue;
    amendments.add(row.id);
    const value = readInputVatSnapshot(row.inputVatEvidence) ?? previous;
    if (!value || Object.values(value).every((amount) => amount.isZero())) continue;
    const originals = (byDocument.get(groupKey(row)) ?? []).filter((part) => part.type === 'purchase' && rowLane(part) === rowLane(row));
    const quantity = originals.reduce((sum, part) => sum.add(part.change), zero);
    if (!quantity.gt(0)) continue;
    for (const part of originals) adjustments.set(part.id, addInputVat(adjustments.get(part.id) ?? emptyInputVat(),
      scaleInputVat(value, part.change.div(quantity))));
  }
  const endBalances = new Map(current.map((row) => [taxLane(row.ingredientId, row.warehouseKey), row]));
  const proofKeys = new Map(proofs.map((p) => [JSON.stringify([p.ingredientId, p.warehouseKey, p.sourceKey]), p]));
  const lanes = new Map<string, Lane>();
  const origins: InputVatOrigin[] = [];
  const deltas = new Map<string, InputVatValue>();
  const journal: { row: Movement; delta: InputVatValue; closing: InputVatValue; complete: boolean }[] = [];
  function origin(ingredientId: string, warehouseKey: string, sourceKey: string, sourceId: string | null, kind: string, date: Date | null,
    quantity: Prisma.Decimal, bookAmount: Prisma.Decimal | null, bookKnown = true) {
    const proof = proofKeys.get(JSON.stringify([ingredientId, warehouseKey, sourceKey])) ?? null;
    const valid = !!proof && proof.quantity.eq(quantity) && !!bookAmount && proof.bookAmount.toDecimalPlaces(2).eq(bookAmount.toDecimalPlaces(2))
      && (!bookKnown || proof.bookAmount.eq(proof.netAmount) || proof.bookAmount.eq(proof.netAmount.add(proof.vatAmount)));
    origins.push({ ingredientId, warehouseKey, sourceKey, sourceId, kind, date, quantity, bookAmount, bookKnown, proof, valid });
    return valid ? { quantity, net: proof.netAmount, vat: proof.vatAmount } : emptyInputVat();
  }
  for (const key of new Set([...byLane.keys(), ...endBalances.keys()])) {
    const history = byLane.get(key) ?? [];
    const end = endBalances.get(key);
    if (!end) continue;
    const quantity = history.reduce((sum, row) => sum.sub(row.change), end.stock);
    const amount = history.reduce((sum, row) => sum.sub(totalBookChange(row)), end.stock.mul(end.avgCost));
    const firstDay = history.reduce((time, row) => Math.min(time, row.createdAt.getTime()), Infinity);
    const openingKnown = history.length ? history.filter((row) => row.createdAt.getTime() === firstDay).every((row) => row.beforeValuationKnown) : end.valuationKnown;
    const value = quantity.gt(0) ? origin(end.ingredientId, end.warehouseKey, 'opening', null, 'opening', null, quantity,
      amount.gte(-0.01) ? positive(amount) : null, openingKnown) : emptyInputVat();
    lanes.set(key, { stock: quantity, bookAmount: amount, value, lastNetPrice: unitNet(quantity, value) });
  }

  const openingLanes = new Map([...lanes].map(([key, lane]) => [key, { stock: lane.stock, value: lane.value }]));
  function dependencies(row: Movement) {
    const related = byDocument.get(groupKey(row)) ?? [];
    if (row.type === 'cancel') {
      const snapshot = object(row.recipeSnapshot);
      const originalId = snapshot.reversedMovementId ?? snapshot.originalMovementId;
      if (typeof originalId === 'string') return byId.has(originalId) ? [byId.get(originalId)!] : [];
      return related.filter((previous) => previous.type !== 'cancel' && rowLane(previous) === rowLane(row) && previous.change.eq(row.change.neg()));
    }
    if (row.sourceType === 'order' && row.type === 'return') {
      return related.filter((sale) => sale.type === 'sale' && sale.saleCycle === row.saleCycle && rowLane(sale) === rowLane(row)
        && sale.orderItemId === (row.saleLineId ?? row.orderItemId));
    }
    if (row.change.gt(0) && row.sourceType === 'transfer') {
      return related.filter((part) => part.type === 'transfer' && part.ingredientId === row.ingredientId && part.change.eq(row.change.neg()));
    }
    if (row.change.gt(0) && (row.sourceType === 'production' || row.sourceType === 'processing')) {
      return related.filter((part) => part.type !== 'cancel' && part.change.lt(0));
    }
    return [];
  }
  function valueOf(row: Movement, lane: Lane, deps: Movement[]): InputVatValue {
    if (row.sourceType === 'purchase') {
      if (amendments.has(row.id)) return emptyInputVat();
      let value = readInputVatSnapshot(row.inputVatEvidence) ?? previousValues.get(row.id) ?? null;
      if (!value && row.type === 'purchase' && row.sourceId) {
        const originalLines = originalInvoices.get(row.sourceId);
        if (originalLines) value = historicalReceipt(row, originalLines);
      }
      const amendment = adjustments.get(row.id);
      if (amendment) value = addInputVat(value ?? emptyInputVat(), amendment);
      if (value && (row.type !== 'purchase' || value.quantity.gt(0))) return value;
      if (row.type === 'purchase' && row.change.gt(0)) return origin(row.ingredientId, row.warehouseKey, row.id, row.sourceId,
        'purchase', row.createdAt, row.change, row.receiptValue ?? row.change.mul(row.costAtMoment));
      if (row.type === 'correction' && !value) {
        // A correction without attributable invoice lines needs documentary evidence for the whole
        // resulting balance. A reviewer can establish a new starting point at this specific movement.
        const book = lane.bookAmount.add(totalBookChange(row));
        const closing = row.afterStock.gt(0) ? origin(row.ingredientId, row.warehouseKey, row.id, row.sourceId,
          'correction_balance', row.createdAt, row.afterStock, book.gte(-0.01) ? positive(book) : null, row.valuationKnown) : emptyInputVat();
        return addInputVat(closing, scaleInputVat(lane.value, -1));
      }
      return emptyInputVat();
    }
    if (row.type === 'cancel' || row.type === 'return' || (row.sourceType === 'transfer' && row.change.gt(0))) {
      const original = deps.length === 1 && deps[0];
      if (original && !original.change.isZero()) return scaleInputVat(deltas.get(original.id) ?? emptyInputVat(), row.change.div(original.change));
      return row.change.lt(0) ? scaleInputVat(lane.value, -1) : emptyInputVat();
    }
    if (row.change.gt(0) && (row.sourceType === 'production' || row.sourceType === 'processing')) {
      if (!deps.length) return emptyInputVat();
      const share = row.sourceType === 'production' ? 1 : object(row.recipeSnapshot).costSharePercent;
      if (typeof share !== 'number' || share < 0 || share > (row.sourceType === 'production' ? 1 : 100)) return emptyInputVat();
      const factor = row.sourceType === 'production' ? 1 : share / 100;
      let complete = true;
      let total = emptyInputVat();
      for (const input of deps) {
        const delta = deltas.get(input.id) ?? emptyInputVat();
        complete &&= near(delta.quantity, input.change);
        total = addInputVat(total, scaleInputVat(delta, -factor));
      }
      return { ...total, quantity: complete ? row.change : zero };
    }
    if (row.change.lt(0) && lane.stock.gt(0)) {
      return scaleInputVat(lane.value, Prisma.Decimal.max(row.change.div(lane.stock), -1));
    }
    if (row.change.gt(0)) return origin(row.ingredientId, row.warehouseKey, row.id, row.sourceId,
      row.sourceType, row.createdAt, row.change, row.change.mul(row.costAtMoment), row.costKnown);
    return emptyInputVat();
  }
  function apply(row: Movement, deps: Movement[], reliable: boolean) {
    const lane = lanes.get(rowLane(row));
    if (!lane) return;
    if (!reliable || !lane.stock.eq(row.beforeStock)) lane.value = emptyInputVat();
    let delta = reliable ? valueOf(row, lane, deps) : emptyInputVat();
    deltas.set(row.id, delta);
    if (row.beforeStock.lt(0) && row.change.gt(0)) delta = scaleInputVat(delta, positive(row.afterStock).div(row.change));
    const beforeUnit = unitNet(lane.stock, lane.value);
    lane.bookAmount = lane.bookAmount.add(totalBookChange(row));
    lane.stock = row.afterStock;
    lane.value = row.afterStock.gt(0) ? addInputVat(lane.value, delta) : emptyInputVat();
    if (lane.value.quantity.lt(epsilon.neg()) || lane.value.quantity.gt(positive(row.afterStock).add(epsilon)) ||
      lane.value.net.lt(epsilon.neg()) || lane.value.vat.lt(epsilon.neg())) lane.value = emptyInputVat();
    lane.lastNetPrice = row.afterStock.gt(0) ? unitNet(lane.stock, lane.value)
      : reliable && row.change.lt(0) ? beforeUnit : null;
    if (includeJournal) journal.push({ row, delta: deltas.get(row.id)!, closing: lane.value, complete: near(lane.stock, lane.value.quantity) });
  }
  // Reuse the financial journal's before/after chain for same-time postings. A UUID cannot prove order.
  const chronological = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || eventTime(a) - eventTime(b));
  for (let start = 0; start < chronological.length;) {
    let end = start + 1;
    while (end < chronological.length && chronological[start].createdAt.getTime() === chronological[end].createdAt.getTime()
      && eventTime(chronological[start]) === eventTime(chronological[end])) end++;
    const pending = chronological.slice(start, end);
    while (pending.length) {
      const available = pending.filter((row) => lanes.get(rowLane(row))?.stock.eq(row.beforeStock)
        && dependencies(row).every((dep) => deltas.has(dep.id)));
      const byReadyLane = groupBy(available, rowLane);
      const ready = available.find((row) => byReadyLane.get(rowLane(row))!.length === 1);
      if (!ready) {
        const disputed = new Set(pending.map(rowLane));
        for (const row of pending) apply(row, [], false);
        for (const key of disputed) { const lane = lanes.get(key); if (lane) { lane.value = emptyInputVat(); lane.lastNetPrice = null; } }
        break;
      }
      apply(ready, dependencies(ready), true);
      pending.splice(pending.indexOf(ready), 1);
    }
    start = end;
  }
  return { lanes, openingLanes, origins, journal };
}

export function inputVatWarehouseTotals(lanes: ReturnType<typeof replayInputVat>['lanes'], warehouseKeys: string[]) {
  const totals = new Map<string, { gross: Prisma.Decimal; known: boolean }>();
  const selected = new Set(warehouseKeys);
  for (const [key, lane] of lanes) {
    const [id, warehouse] = JSON.parse(key) as [string, string];
    if (selected.size && !selected.has(warehouse)) continue;
    const total = totals.get(id) ?? { gross: zero, known: true };
    total.known &&= lane.stock.gte(0) && near(lane.stock, lane.value.quantity);
    total.gross = total.gross.add(lane.value.net).add(lane.value.vat);
    totals.set(id, total);
  }
  return totals;
}

export async function loadInputVatLedger(db: Prisma.TransactionClient, cafeId: string, ingredientIds: readonly string[], includeJournal = false) {
  // Conversions may have consumed other ingredients on another warehouse. Load their source history, once per ingredient.
  const loaded = new Set<string>();
  let requested = [...new Set(ingredientIds)];
  const rows: Movement[] = [];
  while (requested.length) {
    const batch = await db.stockMovement.findMany({ where: { cafeId, ingredientId: { in: requested } }, select: movementSelect });
    requested.forEach((id) => loaded.add(id));
    rows.push(...batch);
    const conversions = [...new Set(batch.filter((row) => (row.sourceType === 'production' || row.sourceType === 'processing')
      && row.type !== 'cancel' && row.change.gt(0)).flatMap((row) => row.sourceId ?? []))];
    const inputs = conversions.length ? await db.stockMovement.findMany({ where: { cafeId, sourceId: { in: conversions },
      sourceType: { in: ['production', 'processing'] }, change: { lt: 0 }, type: { not: 'cancel' } }, select: { ingredientId: true }, distinct: ['ingredientId'] }) : [];
    requested = inputs.map((row) => row.ingredientId).filter((id) => !loaded.has(id));
  }
  const ids = [...loaded];
  const receiptIds = [...new Set(rows.filter((row) => row.sourceType === 'purchase' && row.type === 'purchase' && !row.inputVatEvidence)
    .flatMap((row) => row.sourceId ?? []))];
  const legacyPurchases = [...new Set(rows.filter(row => row.sourceType === 'purchase' && !row.inputVatEvidence)
    .flatMap(row => row.sourceId ?? []))];
  const [ingredients, others, confirmations, lines, relatedCorrections] = await Promise.all([
    db.ingredient.findMany({ where: { cafeId, id: { in: ids } }, select: { id: true, stock: true, avgCost: true, valuationKnown: true } }),
    db.warehouseStock.findMany({ where: { cafeId, ingredientId: { in: ids }, warehouse: { isDefault: false } },
      select: { ingredientId: true, warehouseId: true, stock: true, avgCost: true, valuationKnown: true } }),
    db.stockInputVatConfirmation.findMany({ where: { cafeId, ingredientId: { in: ids } } }),
    receiptIds.length ? db.purchaseItem.findMany({ where: { cafeId, purchaseId: { in: receiptIds } },
      select: { ingredientId: true, purchaseId: true, quantityBase: true, total: true, inputVatKnown: true, taxRate: true, taxAmount: true } }) : [],
    // A legacy edit stored the before/after version of the whole invoice on one of its ingredient rows.
    // Read the other rows' evidence without adding their quantities to the requested stock journal.
    legacyPurchases.length ? db.stockMovement.findMany({ where: { cafeId, sourceType: 'purchase', type: 'correction',
      sourceId: { in: legacyPurchases }, ingredientId: { notIn: ids } }, select: invoiceCorrectionSelect }) : [],
  ]);
  return replayInputVat(rows, [...ingredients.map((row) => ({ ...row, ingredientId: row.id, warehouseKey: 'default' })),
    ...others.map((row) => ({ ...row, warehouseKey: row.warehouseId }))], confirmations, groupBy(lines, (line) => line.purchaseId),
    includeJournal, relatedCorrections);
}
