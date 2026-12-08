require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Prisma } = require('@prisma/client');
const XLSX = require('xlsx');
const { calculateSaleTaxes, recordOrderTaxes, dishTaxFields } = require('../src/settings/order-taxes.ts');
const { TaxesService } = require('../src/settings/taxes.service.ts');
const { goodsExportColumns, includesGoodsCosts, writeGoodsWorkbook } = require('../src/admin/goods-xlsx.ts');
const { runWithTenant } = require('../src/tenant/tenant-context.ts');

const decimal = (value) => new Prisma.Decimal(value);
const vat = { id: 'vat', cafeId: 'cafe', name: 'НДС', type: 'vat', rate: decimal(12) };
const turnover = { id: 'turnover', cafeId: 'cafe', name: 'Налог с оборота', type: 'turnover', rate: decimal(4) };

test('VAT and turnover are calculated from prices after discounts and rounded once per rate', () => {
  const rows = calculateSaleTaxes([
    { rate: vat, salesAmount: decimal('79.99') },
    { rate: vat, salesAmount: decimal('32.01') },
    { rate: turnover, salesAmount: decimal('37.49') },
    { rate: turnover, salesAmount: decimal('0') },
  ]);
  assert.deepEqual(rows.map((row) => [row.taxId, String(row.salesAmount), String(row.amount)]),
    [['vat', '112', '12'], ['turnover', '37.49', '1.5']]);
  const [grouped] = calculateSaleTaxes([{ rate: vat, salesAmount: decimal('0.04') }, { rate: vat, salesAmount: decimal('0.04') }]);
  assert.equal(String(grouped.amount), '0.01');
});

test('at payment a dish inherits the category rate, overrides it or can be exempt', async () => {
  let snapshot;
  let untaxed;
  const foreign = { ...vat, cafeId: 'another' };
  const zero = { ...vat, id: 'zero', name: 'НДС 0%', rate: decimal(0) };
  const tx = {
    settings: { findFirst: async ({ where }) => {
      assert.deepEqual(where, { cafeId: 'cafe' });
      return { taxesEnabled: true };
    } },
    dish: { findMany: async () => [
      { id: 'inherit', taxExempt: false, tax: null, category: { tax: vat } },
      { id: 'override', taxExempt: false, tax: turnover, category: { tax: vat } },
      { id: 'exempt', taxExempt: true, tax: null, category: { tax: vat } },
      { id: 'zero', taxExempt: false, tax: zero, category: { tax: vat } },
      { id: 'unassigned', taxExempt: false, tax: null, category: { tax: null } },
      { id: 'foreign', taxExempt: false, tax: foreign, category: { tax: null } },
    ] },
    orderTax: { createMany: async ({ data }) => { snapshot = data; } },
    orderUntaxedSale: { create: async ({ data }) => { untaxed = data; } },
  };
  const soldAt = new Date('2026-11-21T12:00:00+06:00');
  const item = (dishId, finalPrice, status = 'served') => ({ id: 'line-' + dishId, dishId, finalPrice: decimal(finalPrice), status });
  await recordOrderTaxes(tx, 'order', 'cafe',
    [item('inherit', '112'), item('override', '50'), item('exempt', '70'), item('zero', '20'),
      item('unassigned', '20'), item('foreign', '20'), item('inherit', '20', 'cancelled')],
    soldAt);
  assert.deepEqual(snapshot.map((row) => [row.taxId, String(row.amount), row.soldAt]),
    [['vat', '12', soldAt], ['turnover', '2', soldAt], ['zero', '0', soldAt]]);
  assert.deepEqual(snapshot.map((row) => row.itemAmounts), [{ 'line-inherit': '112' }, { 'line-override': '50' }, { 'line-zero': '20' }]);
  assert.deepEqual(untaxed.itemAmounts, { 'line-exempt': '70', 'line-unassigned': '20', 'line-foreign': '20' });
  assert.equal(String(untaxed.salesAmount), '110');
  await recordOrderTaxes(tx, 'order', 'cafe',
    [item('exempt', '0.67'), item('inherit', '0.67'), item('override', '0.67')], soldAt, decimal(2));
  assert.deepEqual(snapshot.map((row) => [row.taxId, String(row.salesAmount), row.itemAmounts]), [
    ['vat', '0.67', { 'line-inherit': '0.67' }], ['turnover', '0.66', { 'line-override': '0.66' }],
  ]);
  assert.deepEqual(untaxed.itemAmounts, { 'line-exempt': '0.67' });
  await recordOrderTaxes({ settings: { findFirst: async () => ({ taxesEnabled: false }) } }, 'order', 'cafe', [item('inherit', '112')], soldAt);
});

test('a rate must belong to the current cafe and clearing a rate restores inheritance', async () => {
  const tx = { menuTax: { findFirst: async ({ where }) => {
    assert.equal(where.cafeId, 'cafe');
    return where.id === 'vat' ? vat : null;
  } } };
  await runWithTenant({ cafeId: 'cafe' }, async () => {
    await assert.rejects(dishTaxFields(tx, { taxId: 'foreign' }), /Налог не найден/);
    assert.deepEqual(await dishTaxFields(tx, { taxId: 'vat' }), { taxId: 'vat', taxExempt: false });
    assert.deepEqual(await dishTaxFields(tx, { taxId: null }), { taxId: null, taxExempt: false });
    assert.deepEqual(await dishTaxFields(tx, { taxExempt: true }), { taxId: null, taxExempt: true });
  });
});

test('a reversal belongs to its own business day and uses the original rate and amount', async () => {
  const entry = {
    taxId: vat.id, name: vat.name, rate: vat.rate, type: vat.type,
    salesAmount: decimal(112), amount: decimal(12),
    soldAt: new Date('2026-11-20T23:55:00+06:00'),
    reversedAt: new Date('2026-11-21T00:05:00+06:00'),
    fiscalizedAt: new Date('2026-11-20T23:56:00+06:00'),
  };
  const service = new TaxesService({ orderTax: { findMany: async ({ where }) => {
    assert.equal(where.cafeId, 'cafe');
    return [entry];
  } }, orderRefund: { findMany: async () => [] }, order: { findMany: async () => [] } }, {});
  await runWithTenant({ cafeId: 'cafe' }, async () => {
    const sale = await service.report({ from: '2026-11-20', to: '2026-11-20' });
    const reversal = await service.report({ from: '2026-11-21', to: '2026-11-21' });
    assert.deepEqual(sale.map((row) => [row.kind, row.rate, String(row.amount)]), [['fiscal', 12, '12']]);
    assert.deepEqual(reversal.map((row) => [row.kind, row.rate, String(row.amount)]), [['reversal', 12, '-12']]);
  });
});

function workbookRows(buffer) {
  const book = XLSX.read(buffer, { type: 'buffer' });
  return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 });
}

test('no assigned rate is one report row, retaining its operation filters and staying distinct from a 0% rate', async () => {
  const soldAt = new Date('2026-12-07T18:00:00Z');
  const refundedAt = new Date('2026-12-08T18:00:00Z');
  const fiscalSale = { fiscalizedAt: soldAt, untaxedSale: { salesAmount: decimal('100.33') } };
  const ordinarySale = { fiscalizedAt: null, untaxedSale: { salesAmount: decimal(20) } };
  const entry = { ...vat, taxId: 'zero', name: 'НДС 0%', rate: decimal(0), salesAmount: decimal(50), amount: decimal(0),
    soldAt, reversedAt: null, fiscalizedAt: soldAt };
  const includes = (where, date) => !where || (!where.gte || date >= where.gte) && (!where.lte || date <= where.lte);
  const service = new TaxesService({
    orderTax: { findMany: async () => [entry] },
    order: { findMany: async ({ where }) => {
      assert.equal(where.cafeId, 'cafe');
      assert.equal(where.status, 'paid');
      assert.deepEqual(where.untaxedSale, { isNot: null });
      return includes(where.closedAt, soldAt) ? [fiscalSale, ordinarySale] : [];
    } },
    orderRefund: { findMany: async ({ where }) => {
      assert.equal(where.status, 'approved');
      return includes(where.decidedAt, refundedAt) ? [
        { fiscalRefundReference: 'R-31', taxReversals: [], untaxedSalesAmount: decimal('20.20') },
        { fiscalRefundReference: 'MOCK-R-32', taxReversals: [], untaxedSalesAmount: decimal('0.13') },
        { fiscalRefundReference: null, taxReversals: [], untaxedSalesAmount: null },
      ] : [];
    } },
  }, {});
  await runWithTenant({ cafeId: 'cafe' }, async () => {
    const summarize = ({ name, rate, type, kind, operation, salesAmount, amount }) =>
      [name, rate, type, kind, operation, String(salesAmount), String(amount)];
    const rows = await service.report({ sort: 'rate' });
    assert.deepEqual(rows.map(summarize), [
      ['НДС 0%', 0, 'vat', 'fiscal', 'fiscal', '50', '0'],
      ['Налог не указан', null, null, 'all', null, '100', '0'],
    ]);
    const [untaxed] = await service.report({ search: 'НЕ УКАЗАН', from: '2026-12-08', to: '2026-12-08' });
    assert.equal(String(untaxed.salesAmount), '120.33');
    const query = { search: 'не указан', from: '2026-12-09', to: '2026-12-09', kind: 'reversal' };
    const [, refund, total] = workbookRows(await service.exportReport(query));
    assert.deepEqual(refund, ['Налог не указан', '—', '—', 'Все возвраты', -20.33, 0]);
    assert.deepEqual(total.slice(4), [-20.33, 0]);
    const [nonFiscal] = await service.report({ kind: 'nonFiscalReversal' });
    assert.equal(String(nonFiscal.salesAmount), '-0.13');
    const [fiscal] = await service.report({ kind: 'fiscal', search: 'не указан' });
    assert.equal(String(fiscal.salesAmount), '100.33');
    assert.deepEqual(await service.report({ from: '2026-12-10', to: '2026-12-10' }), []);
  });
});

test('tax statistics separate refunds backed by a KKM receipt from ordinary and test refunds', async () => {
  const reversal = { taxId: vat.id, name: vat.name, rate: '12', type: vat.type, salesAmount: '56', amount: '6' };
  const service = new TaxesService({
    orderTax: { findMany: async () => [] },
    orderRefund: { findMany: async ({ where, select }) => {
      assert.equal(where.cafeId, 'cafe');
      assert.equal(where.status, 'approved');
      assert.equal(select.fiscalRefundReference, true);
      return ['123', null, 'MOCK-123'].map((fiscalRefundReference) => ({ fiscalRefundReference, taxReversals: [reversal] }));
    } },
  }, {});
  const summary = (rows) => rows.map(({ kind, operation, amount }) => [kind, operation, String(amount)]);
  await runWithTenant({ cafeId: 'cafe' }, async () => {
    assert.deepEqual(summary(await service.report({ kind: 'reversal' })), [
      ['reversal', 'fiscalReversal', '-6'], ['reversal', 'nonFiscalReversal', '-12'],
    ]);
    assert.deepEqual(summary(await service.report({ kind: 'fiscalReversal' })), [['reversal', 'fiscalReversal', '-6']]);
    assert.deepEqual(summary(await service.report({ kind: 'nonFiscalReversal' })), [['reversal', 'nonFiscalReversal', '-12']]);
    const [, reportRow] = workbookRows(await service.exportReport({ kind: 'fiscalReversal' }));
    assert.deepEqual(reportRow.slice(3), ['Возвраты с чеком ККМ', -56, -6]);
  });
});

test('tax report search matches original sale and refund names and exports the same signed totals', async () => {
  const sale = {
    taxId: vat.id, name: vat.name, rate: vat.rate, type: vat.type,
    salesAmount: decimal('56.30'), amount: decimal('6.03'),
    soldAt: new Date('2026-11-20T23:55:00+06:00'), reversedAt: null, fiscalizedAt: null,
  };
  const service = new TaxesService({
    orderTax: { findMany: async () => [
      sale,
      { ...sale, taxId: turnover.id, name: turnover.name, rate: turnover.rate, type: turnover.type },
    ] },
    orderRefund: { findMany: async () => [{
      fiscalRefundReference: 'R-123',
      taxReversals: [{ taxId: vat.id, name: vat.name, rate: '12', type: vat.type, salesAmount: '14.10', amount: '1.51' }],
    }] },
  }, {});
  await runWithTenant({ cafeId: 'cafe' }, async () => {
    const query = { search: '  ндс ', sort: 'salesAmount', direction: 'desc' };
    const rows = await service.report(query);
    assert.deepEqual(rows.map((row) => [row.name, String(row.salesAmount), String(row.amount)]), [
      ['НДС', '56.3', '6.03'], ['НДС', '-14.1', '-1.51'],
    ]);
    const [, ...exported] = workbookRows(await service.exportReport(query));
    assert.deepEqual(exported.map((row) => [row[0], ...row.slice(4)]), [
      ['НДС', 56.3, 6.03], ['НДС', -14.1, -1.51], ['Итого по строкам отчёта', 42.2, 4.52],
    ]);
    assert.equal(workbookRows(await service.exportReport({ search: 'missing' })).length, 1);
  });
});

test('goods export matches tax sorting, with no-tax and exempt products before taxed products', () => {
  const item = (name, taxId, inheritedTax, taxExempt = false) => ({
    name, taxId, taxExempt, category: { name: 'Категория', taxId: inheritedTax },
    goodsUnits: [], variants: [],
  });
  const goods = [item('Абрикос', 'vat', null), item('Банан', null, 'vat'), item('Вода', null, null), item('Груша', null, 'vat', true)];
  const taxes = new Map([[vat.id, vat.name]]);
  const order = (taxSort) => workbookRows(writeGoodsWorkbook(goods, { taxSort }, ['name', 'tax'], new Map(), taxes))
    .slice(1).map(([name]) => name);
  assert.deepEqual(order('asc'), ['Вода', 'Груша', 'Абрикос', 'Банан']);
  assert.deepEqual(order('desc'), ['Абрикос', 'Банан', 'Вода', 'Груша']);
});

test('goods export keeps supported VAT-free procurement cost and accounting cost as separate columns', () => {
  const columns = goodsExportColumns('name,foodCostExcludingVat,foodCost,markupPercent');
  const rows = [
    { name: 'Напиток', foodCostExcludingVat: 40, foodCost: 50 },
    { name: 'Товар без данных о НДС', foodCostExcludingVat: null, foodCost: 23 },
  ].map(({ name, foodCost, foodCostExcludingVat }) => ({
    name, category: { name: 'Главный экран' }, goodsUnits: ['шт'], variants: [],
    goodsCosts: [{ foodCost, foodCostExcludingVat, markupPercent: 120 }],
  }));
  assert.equal(includesGoodsCosts(goodsExportColumns('foodCostExcludingVat')), true);
  assert.deepEqual(workbookRows(writeGoodsWorkbook(rows, {}, columns, new Map())), [
    ['Название', 'Себестоимость без НДС', 'Себестоимость', 'Наценка'],
    ['Напиток', 40, 50, 1.2],
    ['Товар без данных о НДС', '—', 23, 1.2],
  ]);
});
