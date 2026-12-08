import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AbcQueryDto } from './dto';
import type { warehouseDateRange } from '../warehouse/report-range';
import {
  historicalCostRoutes, historicalCosts, knownSaleLineCost, orderProductSales, statisticsMovementSelect, statisticsOrderSelect,
} from './statistics-reports';

const pageSize = 2000;
const qrWaiter = 'qr';
const uncategorized = 'uncategorized';
const byName = new Intl.Collator('ru');
type Product = {
  id: string;
  dishId: string | null;
  name: string;
  quantity: number;
  revenueCents: number;
  profit: Prisma.Decimal;
  partial: boolean;
};
type AbcClass = 'A' | 'B' | 'C';

const abcOrderSelect = {
  ...statisticsOrderSelect,
  items: {
    ...statisticsOrderSelect.items,
    select: {
      ...statisticsOrderSelect.items.select,
      dish: { select: { name: true, category: { select: { id: true, name: true } } } },
    },
  },
} satisfies Prisma.OrderSelect;

/** Classification follows the same revenue order for all three metrics. */
function classify(values: number[]) {
  const total = values.reduce((sum, value) => sum.add(Math.max(0, value)), new Prisma.Decimal(0));
  let cumulativePercent = new Prisma.Decimal(0);
  return values.map((value): { share: number; class: AbcClass } => {
    if (value <= 0) return { share: 0, class: 'C' };
    const rowPercent = new Prisma.Decimal(value).mul(100);
    const first = cumulativePercent.isZero();
    cumulativePercent = cumulativePercent.add(rowPercent);
    const category = first || cumulativePercent.lte(total.mul(80)) ? 'A'
      : cumulativePercent.lte(total.mul(95)) || rowPercent.gt(total.mul(5)) ? 'B' : 'C';
    return { share: rowPercent.div(total).toNumber(), class: category };
  });
}

export function rankAbcProducts(products: Iterable<Product>, showCosts: boolean) {
  const rows = [...products].sort((a, b) => b.revenueCents - a.revenueCents || byName.compare(a.name, b.name)
    || a.id.localeCompare(b.id));
  const quantities = classify(rows.map(({ quantity }) => quantity));
  const revenues = classify(rows.map(({ revenueCents }) => revenueCents));
  const profitCents = rows.map(({ profit }) => profit.mul(100).round().toNumber());
  const profits = classify(profitCents);
  const incompleteProfit = rows.some(({ partial }) => partial);
  return rows.map((row, index) => {
    const noSale = row.quantity === 0 && row.revenueCents === 0 && profitCents[index] === 0 && !row.partial;
    const profitClass = incompleteProfit && !noSale ? { share: null, class: null } : profits[index];
    return {
      id: row.id, dishId: row.dishId, name: row.name,
      quantity: { value: row.quantity, ...quantities[index] },
      revenue: { value: row.revenueCents / 100, ...revenues[index] },
      profit: showCosts ? { value: profitCents[index] / 100, partial: row.partial, ...profitClass } : null,
    };
  });
}

export async function readStatisticsAbc(
  db: Prisma.TransactionClient, query: AbcQueryDto, closedAt: NonNullable<ReturnType<typeof warehouseDateRange>>, showCosts: boolean,
  cafeId: string | null,
) {
  const [waiters, categories, qrOrders, catalogue] = await Promise.all([
    db.user.findMany({
      where: { cafeId, OR: [
        { role: 'WAITER', isActive: true, deletedAt: null },
        { orders: { some: { cafeId, status: 'paid' } } },
      ] },
      select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
    db.category.findMany({ where: { cafeId }, select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
    db.order.findFirst({ where: { cafeId, status: 'paid', waiterId: null }, select: { id: true } }),
    query.categoryId === uncategorized ? [] : db.dish.findMany({
      where: { cafeId, categoryId: query.categoryId, archivedAt: null, isActive: true, createdAt: { lte: closedAt.lte },
        category: { isActive: true, archivedAt: null } },
      select: { id: true, name: true },
    }),
  ]);
  if (qrOrders) waiters.push({ id: qrWaiter, name: 'QR-меню' });
  categories.push({ id: uncategorized, name: 'Без категории' });
  if (query.waiterId && !waiters.some(({ id }) => id === query.waiterId)) throw new BadRequestException('Официант не найден');
  if (query.categoryId && !categories.some(({ id }) => id === query.categoryId)) throw new BadRequestException('Категория не найдена');

  const products = new Map<string, Product>();
  const getProduct = (id: string, dishId: string | null, name: string) => {
    let product = products.get(id);
    if (!product) {
      product = { id, dishId, name, quantity: 0, revenueCents: 0, profit: new Prisma.Decimal(0), partial: false };
      products.set(id, product);
    }
    return product;
  };
  for (const dish of catalogue) getProduct(dish.id, dish.id, dish.name);

  let afterId: string | undefined;
  for (;;) {
    const orders = await db.order.findMany({
      where: { cafeId, status: 'paid', closedAt, id: { gt: afterId },
        waiterId: query.waiterId === qrWaiter ? null : query.waiterId },
      take: pageSize, orderBy: { id: 'asc' }, select: abcOrderSelect,
    });
    if (!orders.length) break;
    const movements = showCosts ? await db.stockMovement.findMany({
      where: { cafeId, sourceType: 'order', sourceId: { in: orders.map(({ id }) => id) },
        type: { in: ['sale', 'return', 'writeoff'] } },
      select: statisticsMovementSelect,
    }) : [];
    const routes = historicalCostRoutes(movements);
    const costs = historicalCosts(routes);
    for (const order of orders) {
      for (const line of orderProductSales(order, costs, showCosts).lines) {
        const { item, quantity, revenue, tax } = line;
        const categoryId = item.dish?.category.id ?? uncategorized;
        if (query.categoryId && query.categoryId !== categoryId) continue;
        const cost = showCosts ? knownSaleLineCost(line, routes) : 0;
        if (!quantity && !revenue && !cost && !tax) continue;
        const dishId = item.dish ? item.dishId : null;
        const id = dishId ?? `historical:${item.dishNameSnapshot}`;
        const product = getProduct(id, dishId, item.dish?.name ?? item.dishNameSnapshot);
        product.quantity += quantity;
        product.revenueCents += Math.round(revenue * 100);
        if (showCosts) {
          product.profit = product.profit.add(revenue).sub(cost).sub(tax ?? 0);
          product.partial ||= line.cost == null || tax == null;
        }
      }
    }
    if (orders.length < pageSize) break;
    afterId = orders[orders.length - 1].id;
  }
  return { access: { costs: showCosts }, filters: { waiters, categories }, rows: rankAbcProducts(products.values(), showCosts) };
}
