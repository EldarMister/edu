import { Prisma } from '@prisma/client';
import { orderProductSales, saleCosts, statisticsMovementSelect, statisticsOrderSelect, type SaleCosts } from '../admin/statistics-reports';
import { amountWithoutDelivery, netOrderAmount } from '../orders/order-net';
import { warehouseMoneyFormat, writeWarehouseWorkbook } from '../warehouse/warehouse-register-xlsx';

type Amount = number | null;
type Period = { from: Date; to: Date };
const rounded = (value: Amount) => value == null ? null : new Prisma.Decimal(value).toDecimalPlaces(2).toNumber();

type StockGroup = { source: string; value: Prisma.Decimal | null; incomplete: boolean };
type LedgerRow = { kind: string; category: string; amount: Prisma.Decimal };
type CheckOrder = Parameters<typeof orderProductSales>[0];

/** Sales figures of one closed check, as P&L and the statistics overview count them. */
export function checkSale(order: CheckOrder, costs: SaleCosts) {
  const { lines, totalTax, taxByRate, stockLoss, stockLossUnknown, checkPackagingUnknown } = orderProductSales(order, costs);
  const paid = netOrderAmount(order);
  // Per-item refunds leave the delivery fee paid until the rest of the check is returned.
  const delivery = Prisma.Decimal.min(order.deliveryFee ?? 0, Prisma.Decimal.max(paid, 0));
  let itemSales = 0, itemCost = 0, costIncomplete = checkPackagingUnknown;
  if (!lines.length && paid.gt(delivery)) {
    const beforeDelivery = amountWithoutDelivery(order);
    const goods = Prisma.Decimal.max(0, beforeDelivery.sub(order.serviceChargeAmount ?? 0));
    const retainedGoods = beforeDelivery.gt(0)
      ? paid.sub(delivery).mul(goods).div(beforeDelivery).toDecimalPlaces(2) : new Prisma.Decimal(0);
    itemSales += retainedGoods.toNumber();
    costIncomplete ||= retainedGoods.gt(0);
  }
  const sold = lines.map((line) => {
    const { knownCost } = line;
    const counted = !!(line.quantity || line.revenue || knownCost);
    itemSales += line.revenue;
    if (counted) {
      itemCost += knownCost;
      costIncomplete ||= line.cost == null;
    }
    return { ...line, knownCost: counted ? knownCost : 0, costUnknown: counted && line.cost == null };
  });
  return { paid: paid.toNumber(), delivery: delivery.toNumber(), itemSales, itemCost, costIncomplete, stockLoss, stockLossIncomplete: stockLossUnknown,
    tax: totalTax, taxByRate, lines: sold };
}

/**
 * Stock and ledger totals that P&L adds to the checks of a period. Everything bought and no longer in stock must be here:
 * - inventory, writeoff, expense: counts and write-offs;
 * - cancelled: what the orders closed without payment used up (cooked and then cancelled);
 * - revaluation: the stock got another price. A supply covered goods already sold beyond the stock at the last known price,
 *   or goods went back to the supplier at the price of the supply while the stock held them at the average one.
 *   A corrected supply is not a cost: its adjustment only changes the value of the stock.
 */
export function readProfitLossLedger(db: Prisma.TransactionClient, cafeId: string, bounds: Period) {
  return Promise.all([
    db.$queryRaw<StockGroup[]>`
      SELECT CASE WHEN m.source_type = 'writeoff' AND (r.expense OR d.reason = ANY(s.expense_writeoff_reasons))
                  THEN 'expense' ELSE m.source_type::text END AS source,
             SUM(-m.change * m.cost_at_moment) AS value,
             BOOL_OR(NOT m.cost_known) AS incomplete
      FROM stock_movements m LEFT JOIN warehouse_documents d ON d.cafe_id = m.cafe_id AND d.id = m.source_id
      LEFT JOIN writeoff_reasons r ON r.cafe_id = d.cafe_id AND r.id = d.writeoff_reason_id
      LEFT JOIN settings s ON s.cafe_id = m.cafe_id
      WHERE m.cafe_id = ${cafeId} AND m.source_type IN ('inventory', 'writeoff') AND m.change <> 0
        AND (m.source_type <> 'writeoff' OR d.deleted_at IS NULL)
        AND m.created_at >= (${bounds.from} AT TIME ZONE 'UTC') AND m.created_at < (${bounds.to} AT TIME ZONE 'UTC')
      GROUP BY 1
      UNION ALL
      SELECT 'cancelled', SUM(-m.change * m.cost_at_moment), BOOL_OR(m.type = 'writeoff' AND NOT m.cost_known)
      FROM orders o JOIN stock_movements m ON m.cafe_id = o.cafe_id AND m.source_type = 'order' AND m.source_id = o.id
      WHERE o.cafe_id = ${cafeId} AND o.status IN ('cancelled', 'rejected')
        AND COALESCE(o.closed_at, o.created_at) >= (${bounds.from} AT TIME ZONE 'UTC')
        AND COALESCE(o.closed_at, o.created_at) < (${bounds.to} AT TIME ZONE 'UTC')
      HAVING COUNT(*) > 0
      UNION ALL
      SELECT 'revaluation', SUM(-m.valuation_adjustment - CASE WHEN supply.price IS NULL THEN 0 ELSE m.change * (m.cost_at_moment - supply.price) END), false
      FROM stock_movements m
      LEFT JOIN warehouse_documents d ON m.source_type = 'supplier_return' AND d.cafe_id = m.cafe_id AND d.id = m.source_id
      LEFT JOIN LATERAL (SELECT SUM(i.quantity_base * i.unit_price_base) / NULLIF(SUM(i.quantity_base), 0) AS price
        FROM purchase_items i WHERE i.purchase_id = d.source_purchase_id AND i.ingredient_id = m.ingredient_id) supply ON true
      WHERE m.cafe_id = ${cafeId} AND (m.valuation_adjustment <> 0 OR m.source_type = 'supplier_return')
        AND NOT (m.source_type = 'purchase' AND m.type = 'correction')
        AND m.created_at >= (${bounds.from} AT TIME ZONE 'UTC') AND m.created_at < (${bounds.to} AT TIME ZONE 'UTC')
      HAVING COUNT(*) > 0`,
    db.$queryRaw<LedgerRow[]>`
      SELECT e.kind::text, COALESCE(c.name, CASE WHEN e.kind = 'salary' THEN 'Зарплата' ELSE 'Без категории' END) AS category,
        SUM(e.amount) AS amount
      FROM finance_entries e LEFT JOIN finance_categories c ON c.id = e.category_id AND c.cafe_id = e.cafe_id
      LEFT JOIN purchases p ON p.id = e.purchase_id AND p.cafe_id = e.cafe_id
      WHERE e.cafe_id = ${cafeId} AND COALESCE(c.show_in_profit_loss, true) AND e.kind IN ('income', 'expense', 'salary')
        AND e.cash_custodian_id IS NULL AND NOT e.pending_cash_shift
        AND COALESCE(e.source_key, '') NOT LIKE 'cash-handover:%'
        AND COALESCE(e.source_key, '') NOT LIKE 'void:%'
        AND NOT EXISTS (SELECT 1 FROM finance_entries v WHERE v.cafe_id = e.cafe_id AND v.source_key = 'void:' || e.id)
        AND COALESCE(p.effective_at, p.date, e.deal_date::timestamp - INTERVAL '6 hours', e.occurred_at) >= (${bounds.from} AT TIME ZONE 'UTC')
        AND COALESCE(p.effective_at, p.date, e.deal_date::timestamp - INTERVAL '6 hours', e.occurred_at) < (${bounds.to} AT TIME ZONE 'UTC')
      GROUP BY e.kind, category ORDER BY category, e.kind`,
  ]);
}

export type CheckSales = { receipts: number; itemSales: number; deliverySales: number; tax: number; itemCost: number; salesCostIncomplete: boolean;
  stockLoss: number; stockLossIncomplete: boolean };

/** P&L figures before rounding: stock without a confirmed price counts at the last known one and marks the figure as partial. */
export function profitLossFigures(sales: CheckSales, [stock, ledger]: [StockGroup[], LedgerRow[]]) {
  const stockValue = (source: string) => stock.find((group) => group.source === source)?.value?.toNumber() ?? 0;
  const incompleteStock = new Set(stock.filter(group => group.incomplete).map(group => group.source));
  if (sales.stockLossIncomplete) incompleteStock.add('cancelled');
  const inventory = stockValue('inventory'), writeoffs = stockValue('writeoff'), writtenOffToExpenses = stockValue('expense');
  const cancelled = stockValue('cancelled') + sales.stockLoss, revaluation = stockValue('revaluation');
  const incomeRows = ledger.filter((entry) => entry.kind === 'income');
  const expenseRows = ledger.filter((entry) => entry.kind !== 'income');
  const otherIncome = incomeRows.reduce((total, row) => total + row.amount.toNumber(), 0);
  const income = sales.receipts + otherIncome;
  const expenses = writtenOffToExpenses + expenseRows.reduce((total, row) => total - row.amount.toNumber(), 0);
  const cost = sales.itemCost + inventory + writeoffs + cancelled + revaluation;
  const beforeTax = income - cost - expenses;
  const stockLossesIncomplete = ['inventory', 'writeoff', 'cancelled'].some((source) => incompleteStock.has(source));
  const stockCostIncomplete = sales.salesCostIncomplete || stockLossesIncomplete;
  const expenseIncomplete = incompleteStock.has('expense');
  return { ...sales, otherIncome, income, incomeRows, expenseRows, inventory, writeoffs, cancelled, revaluation, writtenOffToExpenses, expenses, cost, beforeTax,
    afterTax: beforeTax - sales.tax, incompleteStock, stockLossesIncomplete, stockCostIncomplete, expenseIncomplete, profitIncomplete: stockCostIncomplete || expenseIncomplete };
}

export async function readProfitLoss(db: Prisma.TransactionClient, cafeId: string, bounds: Period) {
  const range = { gte: bounds.from, lt: bounds.to };
  const ledger = await readProfitLossLedger(db, cafeId, bounds);
  const sales: CheckSales = { receipts: 0, itemSales: 0, deliverySales: 0, tax: 0, itemCost: 0, salesCostIncomplete: false,
    stockLoss: 0, stockLossIncomplete: false };
  const taxes = new Map<string, number>();
  let afterId: string | undefined;
  for (;;) {
    const checks = await db.order.findMany({ where: { cafeId, status: 'paid', closedAt: range, id: { gt: afterId } },
      take: 2000, orderBy: { id: 'asc' }, select: { ...statisticsOrderSelect,
        taxes: { ...statisticsOrderSelect.taxes, select: { ...statisticsOrderSelect.taxes.select, name: true, rate: true } } } });
    if (!checks.length) break;
    afterId = checks[checks.length - 1].id;
    const movements = await db.stockMovement.findMany({ where: { cafeId, sourceType: 'order',
      type: { in: ['sale', 'return', 'writeoff'] }, sourceId: { in: checks.map(({ id }) => id) } }, select: statisticsMovementSelect });
    const costs = saleCosts(movements);
    for (const order of checks) {
      const sale = checkSale(order, costs);
      sales.receipts += sale.paid;
      sales.deliverySales += sale.delivery;
      sales.itemSales += sale.itemSales;
      sales.itemCost += sale.itemCost;
      sales.tax += sale.tax;
      sales.salesCostIncomplete ||= sale.costIncomplete;
      sales.stockLoss += sale.stockLoss;
      sales.stockLossIncomplete ||= sale.stockLossIncomplete;
      for (const rate of order.taxes) {
        const amount = sale.taxByRate.get(rate.taxId);
        if (amount == null) continue;
        const label = rate.name + ' (' + rate.rate.toString() + '%)';
        taxes.set(label, (taxes.get(label) ?? 0) + amount);
        sale.taxByRate.delete(rate.taxId);
      }
    }
    if (checks.length < 2000) break;
  }
  const pl = profitLossFigures(sales, ledger);
  const rows: { label: string; value: Amount; percent: Amount; detail: boolean; partial?: boolean }[] = [];
  function row(label: string, amount: Amount, detail = false, partial = false) {
    const value = rounded(amount);
    if (detail && value === 0 && !partial) return;
    rows.push({ label, value, percent: value != null && pl.income > 0 ? rounded(value * 100 / pl.income) : null, detail, ...(partial && { partial: true }) });
  }
  row('Доходы', pl.income);
  row('Продажи товаров и техкарт', pl.itemSales, true);
  row('Доставка', pl.deliverySales, true);
  row('Обслуживание', pl.receipts - pl.itemSales - pl.deliverySales, true);
  for (const entry of pl.incomeRows) row(entry.category, entry.amount.toNumber(), true);
  row('Себестоимость', pl.cost, false, pl.stockCostIncomplete);
  row('Себестоимость продаж', pl.itemCost, true, pl.salesCostIncomplete);
  row('Результат инвентаризаций', pl.inventory, true, pl.incompleteStock.has('inventory'));
  row('Складские списания', pl.writeoffs, true, pl.incompleteStock.has('writeoff'));
  row('Отменённые после приготовления', pl.cancelled, true, pl.incompleteStock.has('cancelled'));
  row('Пересчёт стоимости склада', pl.revaluation, true);
  row('Маржа от продаж', pl.itemSales - pl.itemCost, false, pl.salesCostIncomplete);
  row('Расходы', pl.expenses, false, pl.expenseIncomplete);
  row('Списания на расходы', pl.writtenOffToExpenses, true, pl.expenseIncomplete);
  for (const entry of pl.expenseRows) row(entry.category, -entry.amount.toNumber(), true);
  row('Прибыль до налогообложения', pl.beforeTax, false, pl.profitIncomplete);
  row('Налоги с продаж', pl.tax);
  for (const [label, amount] of taxes) row(label, amount, true);
  row('Прибыль после налогообложения', pl.afterTax, false, pl.profitIncomplete);
  return { rows };
}

export function profitLossWorkbook(report: Awaited<ReturnType<typeof readProfitLoss>>, from: string, to: string) {
  return writeWarehouseWorkbook([{ name: 'P&L', columns: [
    { label: 'Статья', width: 42 }, { label: 'Сумма', width: 19, format: warehouseMoneyFormat },
    { label: 'Доля дохода', width: 19, format: '0.00"%"' },
  ], rows: [[from + ' — ' + to, null, null], ...report.rows.map((row) => [row.partial ? row.label + ' *' : row.label, row.value, row.percent]),
    ...(report.rows.some(row => row.partial) ? [['* Предварительный итог. Товар без подтверждённой цены учтён по последней известной.', null, null]] : [])] }]);
}
