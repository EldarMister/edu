import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { activeCostRoutes, historicalCostRoutes, historicalCosts, knownSaleLineCost, orderProductSales,
  statisticsMovementSelect, statisticsOrderSelect } from '../admin/statistics-reports';
import { getCafeId } from '../tenant/tenant-context';
import { netItemAmount } from '../orders/order-net';
import { hiddenSourceCategories } from '../orders/source-catalog';
import { warehouseDateRange, warehouseDay } from './report-range';
import { normalizeUnit, unitDef, unitLabel } from './units';

type ReportDates = { from: string; to: string };
type PeriodName = 'current' | 'previous';
type Totals = { costIncomplete?: boolean; quantity: number; gross: number; revenue: number; cost: number | null; tax: number | null };
type IngredientFlow = { quantity: number; cost: number | null };
type PurchaseTotals = { quantity: Prisma.Decimal; total: Prisma.Decimal };
type DailyPurchase = PurchaseTotals & { ingredientId: string; date: string };
type IngredientPeriods = Record<PeriodName, IngredientFlow>;
type PriceTerm = {
  sourcePrice: number | null; unitFactor: number; extras: number; quantity: number; refunded: number;
  revenueWeight: number; taxWeight: number | null;
};
type Position = {
  pricing: Map<string, PriceTerm> | null;
  discountType: 'none' | 'percent' | 'fixed';
  discountValue: number;
  id: string;
  dishId: string | null;
  variantId: string | null;
  name: string;
  categoryId: string;
  category: string;
  price: number | null;
  priceBasis: number;
  priceUnit: 'pcs' | 'g' | 'ml';
  active: boolean;
  catalogKind: 'goods' | 'recipe';
  isSet: boolean;
  current: Totals;
  previous: Totals;
  days: Map<string, Totals>;
  ingredients: Map<string, IngredientPeriods>;
};

const elapsedDay = 24 * 60 * 60 * 1000;
const emptyTotals = (): Totals => ({ quantity: 0, gross: 0, revenue: 0, cost: 0, tax: 0 });
const emptyIngredientFlow = (): IngredientFlow => ({ quantity: 0, cost: 0 });
const emptyIngredientPeriods = (): IngredientPeriods => ({ current: emptyIngredientFlow(), previous: emptyIngredientFlow() });
const zero = new Prisma.Decimal(0);
const fixed = (value: number, places: number) => Number(new Prisma.Decimal(value).toDecimalPlaces(places));
const money = (value: number) => fixed(value, 2);
const addKnown = (left: number | null, right: number | null) => left == null || right == null ? null : left + right;
const nullableMoney = (value: number | null) => value == null ? null : money(value);

/** Detailed positions require a complete cost. Period totals include the documented part. */
function addTotals(total: Totals, line: Totals, knownCost?: number) {
  total.quantity += line.quantity;
  total.gross += line.gross;
  total.revenue += line.revenue;
  if (line.cost == null) total.costIncomplete = true;
  if (knownCost === undefined) {
    total.cost = addKnown(total.cost, line.cost);
    total.tax = addKnown(total.tax, line.tax);
  } else {
    total.cost = (total.cost ?? 0) + knownCost;
  }
}

function asMetric(totals: Totals) {
  return {
    quantity: fixed(totals.quantity, 6),
    gross: money(totals.gross),
    revenue: money(totals.revenue),
    cost: nullableMoney(totals.cost),
    ...(totals.costIncomplete && { costIncomplete: true }),
    tax: nullableMoney(totals.tax),
    margin: totals.cost == null || totals.tax == null ? null : money(totals.revenue - totals.cost - totals.tax),
    foodCostPercent: totals.cost == null || totals.revenue <= 0 ? null : fixed(totals.cost / totals.revenue * 100, 4),
  };
}

function addIngredient(map: Map<string, IngredientPeriods>, id: string, period: PeriodName, quantity: number, cost: number | null) {
  const flows = map.get(id) ?? emptyIngredientPeriods();
  flows[period].quantity += quantity;
  flows[period].cost = addKnown(flows[period].cost, cost);
  map.set(id, flows);
}

function reportScope(dates: ReportDates) {
  const { gte, lte } = warehouseDateRange(dates.from, dates.to) ?? {};
  if (!gte || !lte) throw new BadRequestException('Укажите начало и конец периода');
  const length = Math.round((lte.getTime() + 1 - gte.getTime()) / elapsedDay);
  // Compared periods and their series are read together in one reporting snapshot.
  if (length > 366) throw new BadRequestException('Выберите период не длиннее 366 дней');
  const precedingEnd = new Date(gte.getTime() - 1);
  const precedingStart = new Date(gte.getTime() - length * elapsedDay);
  return {
    range: { gte: precedingStart, lte },
    periods: {
      current: dates,
      previous: { from: warehouseDay(precedingStart), to: warehouseDay(precedingEnd) },
    },
    getPeriod: (date: string): PeriodName => date >= dates.from ? 'current' : 'previous',
  };
}

const foodCostOrderSelect = {
  ...statisticsOrderSelect,
  orderSourceId: true, orderSourceNameSnapshot: true,
  orderSource: { select: { cafeId: true, archivedAt: true, visibleOnPos: true } },
  items: {
    ...statisticsOrderSelect.items,
    select: {
      ...statisticsOrderSelect.items.select,
      weightGrams: true, modifierSelections: true,
      setComponents: { where: { action: { not: 'default' } }, select: { action: true }, take: 1 },
      dish: { select: { category: { select: { id: true, name: true, cafeId: true } }, name: true, price: true,
        discountType: true, discountValue: true, taxExempt: true,
        sourceRules: { select: { sourceId: true, cafeId: true, visible: true, price: true } },
        cafeId: true, catalogKind: true, isWeighted: true, weightedMeasure: true, weightedPriceBase: true, isActive: true, isSet: true } },
      dishVariant: { select: { dishId: true, cafeId: true, name: true, price: true,
        sourcePrices: { select: { sourceId: true, cafeId: true, price: true } } } },
    },
  },
} satisfies Prisma.OrderSelect;

type FoodCostItem = Prisma.OrderGetPayload<{ select: typeof foodCostOrderSelect }>['items'][number];
type FoodCostOrder = Prisma.OrderGetPayload<{ select: typeof foodCostOrderSelect }>;

function recordPriceTerm(position: Position, order: FoodCostOrder, item: FoodCostItem, revenue: number, tax: number | null,
  hidden: Set<string> | undefined, cafeId: string) {
  if (!position.pricing || item.refundedQuantity === item.quantity) return;
  const source = order.orderSource;
  const dishRule = item.dish?.sourceRules.find((rule) => rule.cafeId === cafeId && rule.sourceId === order.orderSourceId);
  // An orphaned source or option snapshot cannot identify the price a new check would use.
  if (!position.active || !Array.isArray(item.modifierSelections) || item.setComponents.length
    || ((!source || source.cafeId !== cafeId || !source.visibleOnPos || source.archivedAt) && (order.orderSourceId || order.orderSourceNameSnapshot))
    || dishRule?.visible === false || hidden?.has(position.categoryId)) {
    position.pricing = null;
    return;
  }
  let extras = 0;
  for (const option of item.modifierSelections) {
    if (!option || typeof option !== 'object' || Array.isArray(option) || (typeof option.price !== 'string' && typeof option.price !== 'number')
      || !Number.isFinite(Number(option.price)) || typeof option.quantity !== 'number' || !Number.isInteger(option.quantity) || option.quantity < 1) {
      position.pricing = null;
      return;
    }
    extras += Number(option.price) * option.quantity;
  }
  // A variant without an override inherits its own menu price, even when the parent dish has a fixed source price.
  const override = item.dishVariantId
    ? item.dishVariant?.sourcePrices.find((price) => price.cafeId === cafeId && price.sourceId === order.orderSourceId)?.price : dishRule?.price;
  const sourcePrice = override == null ? null : Number(override);
  const unitFactor = item.weightGrams == null ? 1 : item.weightGrams / position.priceBasis;
  const key = JSON.stringify([sourcePrice, unitFactor, extras, item.quantity, item.refundedQuantity]);
  const group = position.pricing.get(key) ?? { sourcePrice, unitFactor, extras, quantity: item.quantity, refunded: item.refundedQuantity,
    revenueWeight: 0, taxWeight: 0 };
  // Group identical portions, retaining the share of each sale left after receipt rounding and its recorded tax.
  const retained = Number(netItemAmount(item, item.finalPrice));
  const weight = retained > 0 ? revenue / retained : 1;
  group.revenueWeight += weight;
  group.taxWeight = tax == null || group.taxWeight == null || (revenue === 0 && item.dish?.taxExempt !== true)
    ? null : group.taxWeight + (revenue > 0 ? weight * tax / revenue : 0);
  position.pricing.set(key, group);
}

function positionId(item: FoodCostItem) {
  // For a weighted dish, the variant snapshot is the selected weight/volume, not a menu variant.
  return JSON.stringify([item.dishId ?? item.dishNameSnapshot,
    item.weightGrams != null ? 'weighted' : 'unit',
    item.weightGrams != null ? null : item.dishVariantId ?? item.dishVariantNameSnapshot]);
}

function menuPosition(item: FoodCostItem, id: string, cafeId: string): Position {
  const dish = item.dish?.cafeId === cafeId ? item.dish : null;
  const category = dish?.category.cafeId === cafeId ? dish.category : null;
  const weightedSale = item.weightGrams != null;
  const variant = !weightedSale && item.dishVariant?.cafeId === cafeId && item.dishVariant.dishId === item.dishId ? item.dishVariant : null;
  const variantName = weightedSale ? null : variant?.name ?? item.dishVariantNameSnapshot;
  const dishName = dish?.name ?? item.dishNameSnapshot;
  const menuPrice = !dish || dish.isWeighted !== weightedSale ? null
    : weightedSale ? dish.price : variantName || item.dishVariantId ? variant?.price : dish.price;
  return {
    id,
    dishId: dish ? item.dishId : null,
    variantId: variant ? item.dishVariantId : null,
    name: variantName ? `${dishName} · ${variantName}` : dishName,
    categoryId: category?.id ?? 'uncategorized',
    category: category?.name ?? 'Без категории',
    price: menuPrice == null ? null : Number(menuPrice),
    priceBasis: weightedSale && dish?.isWeighted ? dish.weightedPriceBase || 1 : 1,
    priceUnit: weightedSale && dish?.isWeighted ? dish.weightedMeasure === 'volume' ? 'ml' : 'g' : 'pcs',
    active: !!dish?.isActive && menuPrice != null,
    catalogKind: dish?.catalogKind === 'goods' && !dish.isSet ? 'goods' : 'recipe',
    isSet: !!dish?.isSet,
    pricing: new Map(), discountType: dish?.discountType ?? 'none', discountValue: Number(dish?.discountValue ?? 0),
    current: emptyTotals(),
    previous: emptyTotals(),
    days: new Map(),
    ingredients: new Map(),
  };
}

async function purchasesByDay(db: Prisma.TransactionClient, cafeId: string, range: { gte: Date; lte: Date }) {
  return db.$queryRaw<DailyPurchase[]>`
    SELECT pi.ingredient_id AS "ingredientId",
      (COALESCE(p.effective_at, p.stock_posted_at, p.date) + INTERVAL '6 hours')::date::text AS "date",
      SUM(pi.quantity_base) AS "quantity", SUM(pi.total) AS "total"
    FROM purchases p JOIN purchase_items pi ON pi.purchase_id = p.id
    WHERE p.cafe_id = ${cafeId} AND pi.cafe_id = ${cafeId} AND p.status = 'completed'
      AND COALESCE(p.effective_at, p.stock_posted_at, p.date) BETWEEN (${range.gte} AT TIME ZONE 'UTC') AND (${range.lte} AT TIME ZONE 'UTC')
      AND pi.quantity_base > 0
    GROUP BY pi.ingredient_id, 2
    ORDER BY "date"
  `;
}

export async function readFoodCostReport(db: Prisma.TransactionClient, input: ReportDates) {
  const cafeId = getCafeId();
  if (!cafeId) throw new BadRequestException('Заведение не назначено');
  const asOf = new Date().toISOString();
  const { range, periods, getPeriod } = reportScope({ from: input.from, to: input.to });
  const [orders, purchases] = await Promise.all([
    db.order.findMany({ where: { cafeId, status: 'paid', closedAt: range }, select: foodCostOrderSelect }),
    purchasesByDay(db, cafeId, range),
  ]);
  const sourceIds = new Set(orders.flatMap((order) => order.orderSourceId && order.closedAt && getPeriod(warehouseDay(order.closedAt)) === 'current'
    ? [order.orderSourceId] : []));
  const hiddenBySource = new Map(await Promise.all([...sourceIds].map(async (id) => [id, await hiddenSourceCategories(db, id)] as const)));

  const movements: Prisma.StockMovementGetPayload<{ select: typeof statisticsMovementSelect }>[] = [];
  for (let offset = 0; offset < orders.length; offset += 5000) {
    const batch = await db.stockMovement.findMany({
      where: { cafeId, sourceType: 'order', sourceId: { in: orders.slice(offset, offset + 5000).map(({ id }) => id) },
        type: { in: ['sale', 'return', 'writeoff'] } },
      select: statisticsMovementSelect,
    });
    for (const movement of batch) movements.push(movement);
  }

  const routes = historicalCostRoutes(movements);
  const costs = historicalCosts(routes);
  const ingredients = new Map<string, IngredientPeriods>();
  const purchaseByIngredient = new Map<string, DailyPurchase[]>();
  for (const purchase of purchases) {
    if (!purchaseByIngredient.has(purchase.ingredientId)) purchaseByIngredient.set(purchase.ingredientId, []);
    purchaseByIngredient.get(purchase.ingredientId)!.push(purchase);
    if (!ingredients.has(purchase.ingredientId)) ingredients.set(purchase.ingredientId, emptyIngredientPeriods());
  }

  const positions = new Map<string, Position>();
  const days = new Map<string, Totals>();
  const totals: Record<PeriodName, Totals> = { current: emptyTotals(), previous: emptyTotals() };

  for (const order of orders) {
    if (!order.closedAt) continue;
    const date = warehouseDay(order.closedAt);
    const period = getPeriod(date);
    const day = days.get(date) ?? emptyTotals();
    const { lines, totalTax } = orderProductSales(order, costs, true);
    // A receipt tax remains known for the day even when a legacy check lacks per-item bases.
    totals[period].tax = (totals[period].tax ?? 0) + totalTax;
    day.tax = (day.tax ?? 0) + totalTax;
    for (const line of lines) {
      const knownCost = knownSaleLineCost(line, routes);
      if (!line.quantity && !line.revenue && !knownCost) continue;
      const key = positionId(line.item);
      const position = positions.get(key) ?? menuPosition(line.item, key, cafeId);
      if (period === 'current') recordPriceTerm(position, order, line.item, line.revenue, line.tax,
        order.orderSourceId ? hiddenBySource.get(order.orderSourceId) : undefined, cafeId);
      const quantity = position.priceUnit !== 'pcs' && line.item.weightGrams != null
        ? line.quantity * line.item.weightGrams / position.priceBasis : line.quantity;
      const amounts = { ...line, quantity };
      const positionDay = position.days.get(date) ?? emptyTotals();
      addTotals(position[period], amounts);
      addTotals(positionDay, amounts);
      addTotals(totals[period], amounts, knownCost);
      addTotals(day, amounts, knownCost);
      position.days.set(date, positionDay);
      positions.set(key, position);
      const byLine = line.costOrigin ? routes.get(line.costOrigin) : null;
      if (!byLine || !line.costShare) continue;
      for (const route of activeCostRoutes(byLine.values())) {
        const consumed = (route.sold - route.released) * line.costShare;
        const cost = route.unknown ? null : route.cost * line.costShare;
        addIngredient(ingredients, route.ingredientId, period, consumed, cost);
        addIngredient(position.ingredients, route.ingredientId, period, consumed, cost);
      }
    }
    days.set(date, day);
  }

  const ingredientNames = ingredients.size ? await db.ingredient.findMany({ where: { cafeId, id: { in: [...ingredients.keys()] } },
    select: { id: true, name: true, displayUnit: true } }) : [];
  const details = new Map(ingredientNames.map(({ id, name, displayUnit }) => {
    const unit = normalizeUnit(displayUnit);
    return [id, { id, name, unit: unitLabel(unit), factor: unitDef(unit).factor }];
  }));
  const series = (values: Map<string, Totals>) => [...values].sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, ...asMetric(value) }));
  const allDays = Array.from({ length: Math.round((range.lte.getTime() + 1 - range.gte.getTime()) / elapsedDay) }, (_, offset) => {
    const date = warehouseDay(new Date(range.gte.getTime() + offset * elapsedDay));
    return { date, ...asMetric(days.get(date) ?? emptyTotals()) };
  });
  const periodResult = (period: PeriodName) => ({ ...periods[period], totals: asMetric(totals[period]),
    days: allDays.filter(({ date }) => getPeriod(date) === period) });
  return {
    asOf,
    current: periodResult('current'),
    previous: periodResult('previous'),
    positions: [...positions.values()].sort((a, b) => b.current.revenue - a.current.revenue || a.name.localeCompare(b.name, 'ru'))
      .map(({ current, previous, days, ingredients, pricing, discountType, discountValue, ...position }) => ({
        priceProjection: pricing ? { discountType, discountValue, terms: [...pricing.values()] } : null,
        ...position, current: asMetric(current), previous: asMetric(previous), days: series(days),
        ingredients: [...ingredients].flatMap(([id, flows]) => {
          const ingredient = details.get(id);
          if (!ingredient) return [];
          const currentCost = flows.current.cost;
          const previousCost = flows.previous.cost;
          return [{ id, name: ingredient.name, unit: ingredient.unit,
            currentCost: nullableMoney(currentCost), previousCost: nullableMoney(previousCost),
            currentUnitCost: currentCost != null && current.quantity > 0 ? fixed(currentCost / current.quantity, 4) : null,
            previousUnitCost: previousCost != null && previous.quantity > 0 ? fixed(previousCost / previous.quantity, 4) : null }];
        }).sort((a, b) => (b.currentCost ?? -1) - (a.currentCost ?? -1) || a.name.localeCompare(b.name, 'ru')),
      })),
    ingredients: ingredientNames.map(({ id }) => {
      const { factor, ...ingredient } = details.get(id)!;
      const flow = ingredients.get(id)!;
      const receipts = purchaseByIngredient.get(id) ?? [];
      const costFor = (period: PeriodName) => {
        const sums = receipts.filter(({ date }) => getPeriod(date) === period)
          .reduce((sum, row) => ({ quantity: sum.quantity.add(row.quantity), total: sum.total.add(row.total) }), { quantity: zero, total: zero });
        return { quantity: fixed(flow[period].quantity / factor, 6), cost: nullableMoney(flow[period].cost),
          purchasePrice: sums.quantity.gt(0) ? sums.total.div(sums.quantity).mul(factor).toDecimalPlaces(6).toNumber() : null };
      };
      return { ...ingredient, current: costFor('current'), previous: costFor('previous'),
        prices: receipts.map(({ date, quantity, total }) => ({ date, price: total.div(quantity).mul(factor).toDecimalPlaces(6).toNumber() })) };
    }).sort((a, b) => (b.current.cost ?? -1) - (a.current.cost ?? -1) || a.name.localeCompare(b.name, 'ru')),
  };
}

export type FoodCostReport = Awaited<ReturnType<typeof readFoodCostReport>>;
