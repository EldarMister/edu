import { Prisma } from '@prisma/client';

export type InputVatValue = { quantity: Prisma.Decimal; net: Prisma.Decimal; vat: Prisma.Decimal };
export const vatZero = new Prisma.Decimal(0);
export const emptyInputVat = (): InputVatValue => ({ quantity: vatZero, net: vatZero, vat: vatZero });

export function scaleInputVat(value: InputVatValue, factor: Prisma.Decimal.Value): InputVatValue {
  return { quantity: value.quantity.mul(factor), net: value.net.mul(factor), vat: value.vat.mul(factor) };
}

export function addInputVat(a: InputVatValue, b: InputVatValue): InputVatValue {
  return { quantity: a.quantity.add(b.quantity), net: a.net.add(b.net), vat: a.vat.add(b.vat) };
}

export function invoiceInputVat(line: { quantityBase: Prisma.Decimal; total: Prisma.Decimal; inputVatKnown?: boolean; taxRate: Prisma.Decimal | null; taxAmount: Prisma.Decimal }) {
  return line.inputVatKnown || line.taxRate !== null
    ? { quantity: line.quantityBase, net: line.total, vat: line.taxAmount }
    : emptyInputVat();
}

// A return references the supply and SKU. A partial credit is identifiable only when its
// receipt lines have the same per-unit tax. Allocate cents cumulatively across partial returns.
export function supplierReturnVat(lines: { quantityBase: Prisma.Decimal; taxAmount: Prisma.Decimal; inputVatKnown: boolean; taxRate: Prisma.Decimal | null }[],
  alreadyReturned: Prisma.Decimal, returning: Prisma.Decimal) {
  if (!lines.length || lines.some((line) => line.taxRate === null && !line.inputVatKnown)) return null;
  const quantity = lines.reduce((sum, line) => sum.add(line.quantityBase), vatZero);
  if (!quantity.gt(0)) return null;
  const tax = lines.reduce((sum, line) => sum.add(line.taxAmount), vatZero);
  if (alreadyReturned.isZero() && returning.eq(quantity)) return tax.neg();
  const first = lines[0];
  if (!lines.every((line) => line.taxAmount.mul(first.quantityBase).eq(first.taxAmount.mul(line.quantityBase)))) return null;
  const cumulative = (q: Prisma.Decimal) => tax.mul(q).div(quantity).toDecimalPlaces(2);
  return cumulative(alreadyReturned).sub(cumulative(alreadyReturned.add(returning)));
}

export function documentedInputVat(raw: Prisma.JsonValue | null): Prisma.Decimal | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.documentVat !== 'string') return null;
  const amount = new Prisma.Decimal(raw.documentVat);
  return amount.isFinite() ? amount : null;
}

export function inputVatSnapshot(value: InputVatValue) {
  return { quantity: value.quantity.toString(), net: value.net.toString(), vat: value.vat.toString() };
}

export function readInputVatSnapshot(raw: Prisma.JsonValue | null): InputVatValue | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { quantity, net, vat } = raw;
  if (typeof quantity !== 'string' || typeof net !== 'string' || typeof vat !== 'string') return null;
  try {
    const value = { quantity: new Prisma.Decimal(quantity), net: new Prisma.Decimal(net), vat: new Prisma.Decimal(vat) };
    return Object.values(value).every((amount) => amount.isFinite()) ? value : null;
  } catch { return null; }
}
