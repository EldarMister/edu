import type { FoodCostMetric, FoodCostPosition, FoodCostReport } from './food-cost-api';

export const DEFAULT_TARGET_FOOD_COST = 30;
export const MAX_MENU_PRICE = 99_999_999.99;
const projectionDays = 30;

export function percentChange(current: number | null, previous: number | null) {
  return current == null || previous == null || previous === 0
    ? null
    : 100 * (current - previous) / Math.abs(previous);
}

export function foodCostPercent(cost: number | null, revenue: number) {
  return cost == null || revenue <= 0 ? null : 100 * cost / revenue;
}

export function hasIncompleteCost(metric: FoodCostMetric) {
  return metric.costIncomplete === true || metric.cost == null;
}

export function aggregateFoodCostMetrics(metrics: readonly FoodCostMetric[]): FoodCostMetric {
  const total: Omit<FoodCostMetric, 'foodCostPercent'> = { quantity: 0, gross: 0, revenue: 0, cost: 0, tax: 0, margin: 0 };
  for (const metric of metrics) {
    total.quantity += metric.quantity;
    total.gross += metric.gross;
    total.revenue += metric.revenue;
    total.cost = addKnown(total.cost, metric.cost);
    total.tax = addKnown(total.tax, metric.tax);
    total.margin = addKnown(total.margin, metric.margin);
  }
  return { ...total, foodCostPercent: foodCostPercent(total.cost, total.revenue) };
}

function addKnown(a: number | null, b: number | null) {
  return a == null || b == null ? null : a + b;
}

function inclusiveDays({ from, to }: FoodCostReport['current']) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
}

export type FoodCostProjection = Pick<FoodCostMetric, 'revenue' | 'cost' | 'tax' | 'margin' | 'foodCostPercent'> & {
  baselineFoodCostPercent: number | null;
  baselineMonthlyMargin: number | null;
  monthlyMargin: number | null;
  monthlyMarginChange: number | null;
};

type PriceChange = { revenue: number; tax: number | null };
type PriceScenario = { before: PriceChange; after: PriceChange };

export type FoodCostPriceProjection = { position: FoodCostProjection; category: FoodCostProjection; business: FoodCostProjection };

const unchanged: PriceChange = { revenue: 0, tax: 0 };
const unmodified: PriceScenario = { before: unchanged, after: unchanged };

function priceSensitivity({ current }: FoodCostPosition) {
  if (current.quantity <= 0) return 0;
  const netShare = current.gross > 0 ? Math.min(1, Math.max(0, current.revenue / current.gross)) : 1;
  return current.quantity * netShare;
}

function changeFromHistoricalSales(row: FoodCostPosition, price: number): PriceChange | null {
  if (!Number.isFinite(price) || price < 0 || price > MAX_MENU_PRICE || row.current.quantity <= 0 || row.priceProjection === null) return null;
  const { current } = row;
  if (row.priceProjection) {
    const { terms, discountType, discountValue } = row.priceProjection;
    let revenue = 0;
    let tax: number | null = 0;
    for (const term of terms) {
      // The terminal discounts the unit with its modifiers, then rounds the line and any returned portions.
      const catalogPrice = term.sourcePrice ?? price;
      const unit = term.unitFactor === 1 ? (Math.round(catalogPrice * 100) + Math.round(term.extras * 100)) / 100
        : catalogPrice * Math.round(term.unitFactor * row.priceBasis) / row.priceBasis + term.extras;
      const discount = discountType === 'percent' ? unit * discountValue / 100 : discountType === 'fixed' ? discountValue : 0;
      const unitFinal = Math.max(0, unit - Math.max(0, discount));
      const lineCents = row.isSet ? Math.round(unitFinal * 100) * term.quantity : Math.round(unitFinal * term.quantity * 100);
      const retained = (lineCents - Math.round(lineCents * term.refunded / term.quantity)) / 100;
      revenue += retained * term.revenueWeight;
      if (retained) tax = addKnown(tax, term.taxWeight == null ? null : retained * term.taxWeight);
    }
    return { revenue: Math.round(revenue * 100) / 100 - current.revenue,
      tax: tax == null || current.tax == null ? null : Math.round(tax * 100) / 100 - current.tax };
  }
  // Older report endpoints provide only period totals.
  const revenue = price * priceSensitivity(row) - current.revenue;
  if (revenue === 0) return unchanged;
  const tax = current.tax == null || current.revenue <= 0 ? null : revenue * current.tax / current.revenue;
  return { revenue, tax };
}

function addPriceChange(a: PriceChange, b: PriceChange): PriceChange {
  return { revenue: a.revenue + b.revenue, tax: addKnown(a.tax, b.tax) };
}

function priceScenario(row: FoodCostPosition, newPrice: number): PriceScenario | null {
  if (row.price == null) return null;
  // Reprice the same observed sales at each menu price so historical price changes do not affect the comparison.
  const before = changeFromHistoricalSales(row, row.price);
  const after = changeFromHistoricalSales(row, newPrice);
  return before && after ? { before, after } : null;
}

function addScenarios(a: PriceScenario, b: PriceScenario): PriceScenario {
  return { before: addPriceChange(a.before, b.before), after: addPriceChange(a.after, b.after) };
}

function project(base: FoodCostMetric, { before, after }: PriceScenario, days: number): FoodCostProjection {
  const revenue = base.revenue + after.revenue;
  const cost = hasIncompleteCost(base) ? null : base.cost;
  const knownMargin = cost == null ? null : base.margin;
  const baselineMargin = addKnown(knownMargin, before.tax == null ? null : before.revenue - before.tax);
  const margin = addKnown(knownMargin, after.tax == null ? null : after.revenue - after.tax);
  return { revenue, cost, tax: addKnown(base.tax, after.tax), margin,
    baselineFoodCostPercent: foodCostPercent(cost, base.revenue + before.revenue),
    baselineMonthlyMargin: baselineMargin == null ? null : baselineMargin * projectionDays / days,
    foodCostPercent: foodCostPercent(cost, revenue),
    monthlyMargin: margin == null ? null : margin * projectionDays / days,
    monthlyMarginChange: margin == null || baselineMargin == null ? null : (margin - baselineMargin) * projectionDays / days };
}

export function projectFoodCostBasket(report: FoodCostReport, changes: Readonly<Record<string, number>>) {
  const days = inclusiveDays(report.current);
  const positions: Record<string, FoodCostProjection> = Object.create(null);
  const categories: Record<string, FoodCostProjection> = Object.create(null);
  const groups = new Map<string, { metrics: FoodCostMetric[]; scenario: PriceScenario }>();
  const incompleteCategories = new Set<string>();
  let totalScenario = unmodified;
  for (const row of report.positions) {
    const group = groups.get(row.categoryId) ?? { metrics: [], scenario: unmodified };
    group.metrics.push(row.current);
    groups.set(row.categoryId, group);
    if (!Object.prototype.hasOwnProperty.call(changes, row.id)) continue;
    const scenario = priceScenario(row, changes[row.id]);
    if (!scenario) {
      incompleteCategories.add(row.categoryId);
      continue;
    }
    positions[row.id] = project(row.current, scenario, days);
    group.scenario = addScenarios(group.scenario, scenario);
    totalScenario = addScenarios(totalScenario, scenario);
  }
  for (const [key, group] of groups) {
    if (incompleteCategories.has(key)) continue;
    categories[key] = project(aggregateFoodCostMetrics(group.metrics), group.scenario, days);
  }
  const complete = Object.keys(changes).every((id) => positions[id] != null);
  return { positions, categories, business: complete ? project(report.current.totals, totalScenario, days) : null };
}

export function projectFoodCostPrice(report: FoodCostReport, positionId: string, newPrice: number): FoodCostPriceProjection | null {
  const row = report.positions.find(({ id }) => id === positionId);
  const scenario = row && priceScenario(row, newPrice);
  if (!row || !scenario) return null;
  const days = inclusiveDays(report.current);
  const categoryMetrics = report.positions.filter(({ categoryId }) => categoryId === row.categoryId).map(({ current }) => current);
  return {
    position: project(row.current, scenario, days),
    category: project(aggregateFoodCostMetrics(categoryMetrics), scenario, days),
    business: project(report.current.totals, scenario, days),
  };
}

export type FoodCostDriver = {
  kind: 'ingredients' | 'mix' | 'composition';
  title: string;
  text: string;
};

export type FoodCostRecommendation = {
  id: string;
  kind: 'price' | 'purchase' | 'promotion';
  priority: 'critical' | 'important' | 'opportunity';
  title: string;
  text: string;
  monthlyMarginChange: number | null;
  positionId?: string;
  newPrice?: number;
};

const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const decimals = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const som = (value: number) => money.format(value) + ' с';
const percent = (value: number) => decimals.format(value) + '%';

function pricesAndVolumes(report: FoodCostReport) {
  return report.ingredients.flatMap(({ id, name, unit, current, previous }) => {
    if (current.purchasePrice == null || previous.purchasePrice == null) return [];
    const change = current.purchasePrice - previous.purchasePrice;
    if (Math.abs(change) < 0.005) return [];
    return [{ id, name, unit, before: previous.purchasePrice, now: current.purchasePrice,
      change, quantity: current.quantity, turnover: current.cost ?? 0 }];
  }).sort((a, b) => Math.abs(b.change * b.quantity) - Math.abs(a.change * a.quantity) || b.turnover - a.turnover);
}

function ingredientDriver(changes: ReturnType<typeof pricesAndVolumes>): FoodCostDriver | undefined {
  const changesText = changes.slice(0, 3).map(({ name, before, now, unit }) =>
    `${name} — ${som(before)} → ${som(now)} за ${unit}`);
  if (!changesText.length) return undefined;
  return { kind: 'ingredients', title: 'Закупочные цены', text: changesText.join(', ') + '.' };
}

function salesMixDriver(report: FoodCostReport): FoodCostDriver | undefined {
  if (report.current.totals.revenue <= 0) return undefined;
  const categories = new Map<string, { name: string; current: number; previous: number }>();
  for (const row of report.positions) {
    const group = categories.get(row.categoryId) ?? { name: row.category, current: 0, previous: 0 };
    group.current += row.current.revenue;
    group.previous += row.previous.revenue;
    categories.set(row.categoryId, group);
  }
  const [leading] = [...categories.values()].sort((a, b) => b.current - a.current);
  if (!leading || leading.current <= 0) return undefined;
  const currentShare = 100 * leading.current / report.current.totals.revenue;
  const previousShare = report.previous.totals.revenue > 0 ? 100 * leading.previous / report.previous.totals.revenue : null;
  const movement = previousShare == null ? '' : ` Доля в прошлом периоде составляла ${percent(previousShare)}.`;
  return { kind: 'mix', title: 'Структура продаж',
    text: `«${leading.name}» дала ${percent(currentShare)} выручки (${som(leading.current)}).${movement}` };
}

function componentCostDriver(report: FoodCostReport): FoodCostDriver | undefined {
  let largest: { position: string; ingredient: string; before: number; now: number } | undefined;
  for (const row of report.positions) {
    if (row.current.quantity <= 0 || row.previous.quantity <= 0 || row.current.cost == null || row.previous.cost == null) continue;
    for (const ingredient of row.ingredients) {
      if (ingredient.currentCost == null || ingredient.previousCost == null) continue;
      const before = ingredient.previousUnitCost ?? ingredient.previousCost / row.previous.quantity;
      const now = ingredient.currentUnitCost ?? ingredient.currentCost / row.current.quantity;
      if (Math.abs(now - before) < 0.01) continue;
      if (!largest || Math.abs(now - before) > Math.abs(largest.now - largest.before)) {
        largest = { position: row.name, ingredient: ingredient.name, before, now };
      }
    }
  }
  if (!largest) return undefined;
  return { kind: 'composition', title: 'Себестоимость состава',
    text: `В позиции «${largest.position}» стоимость компонента «${largest.ingredient}» на единицу продажи изменилась с ${som(largest.before)} до ${som(largest.now)}.` };
}

function priceRecommendation(row: FoodCostPosition, target: number, days: number): FoodCostRecommendation | null {
  const { current } = row;
  if (!row.active || !row.dishId || row.price == null || current.revenue <= 0 ||
      current.cost == null || current.foodCostPercent == null || current.foodCostPercent <= target) return null;
  const targetRevenue = 100 * current.cost / target;
  let newPrice: number;
  if (row.priceProjection !== undefined) {
    if (!row.priceProjection?.terms.some((term) => term.sourcePrice == null && term.revenueWeight > 0)) return null;
    const reachesTarget = (price: number) => {
      const change = changeFromHistoricalSales(row, price);
      return change != null && current.revenue + change.revenue >= targetRevenue;
    };
    let low = Math.floor(row.price);
    let high = Math.floor(MAX_MENU_PRICE);
    if (reachesTarget(row.price) || !reachesTarget(high)) return null;
    while (high - low > 1) {
      const midpoint = Math.floor((low + high) / 2);
      if (reachesTarget(midpoint)) high = midpoint;
      else low = midpoint;
    }
    newPrice = high;
  } else {
    const sensitivity = priceSensitivity(row);
    if (sensitivity <= 0) return null;
    newPrice = Math.ceil(targetRevenue / sensitivity);
  }
  const scenario = priceScenario(row, newPrice);
  if (!scenario || newPrice <= row.price) return null;
  const projected = project(current, scenario, days);
  return { id: 'price:' + row.id, kind: 'price', priority: current.margin != null && current.margin <= 0 ? 'critical' : 'important',
    title: `Проверить цену «${row.name}»`,
    text: `Фудкост за период — ${percent(current.foodCostPercent)}. Цена ${som(newPrice)} приблизит его к цели ${percent(target)} при том же объёме продаж и себестоимости.`,
    monthlyMarginChange: projected.monthlyMarginChange, positionId: row.id, newPrice };
}

export function foodCostInsights(report: FoodCostReport, targetFoodCost = DEFAULT_TARGET_FOOD_COST) {
  const target = targetFoodCost > 0 && targetFoodCost <= 100 ? targetFoodCost : DEFAULT_TARGET_FOOD_COST;
  const changes = pricesAndVolumes(report);
  const drivers = [ingredientDriver(changes), salesMixDriver(report), componentCostDriver(report)]
    .filter((driver): driver is FoodCostDriver => !!driver);
  const days = inclusiveDays(report.current);
  const recommendations = report.positions
    .map((row) => priceRecommendation(row, target, days))
    .filter((recommendation): recommendation is FoodCostRecommendation => recommendation !== null)
    .sort((a, b) => Number(b.priority === 'critical') - Number(a.priority === 'critical') ||
      (b.monthlyMarginChange ?? 0) - (a.monthlyMarginChange ?? 0)).slice(0, 4);
  const increasedPrice = changes.find(({ change, quantity }) => change > 0 && quantity > 0);
  if (increasedPrice) {
    const { id, name, unit, before, now, change, quantity } = increasedPrice;
    recommendations.push({ id: 'purchase:' + id, kind: 'purchase', priority: 'important',
      title: `Проверить закупки «${name}»`,
      text: `Средняя цена выросла с ${som(before)} до ${som(now)} за ${unit}. Оценка экономии рассчитана при прежней закупочной цене и текущем расходе.`,
      monthlyMarginChange: quantity * change * projectionDays / days });
  }
  const profitable = report.positions
    .filter(({ active, current }) => active && current.quantity > 0 && current.margin != null && current.margin > 0 &&
      current.foodCostPercent != null && current.foodCostPercent < target)
    .sort((a, b) => (b.current.margin ?? 0) - (a.current.margin ?? 0))[0];
  if (profitable?.current.margin != null) {
    recommendations.push({ id: 'promotion:' + profitable.id, kind: 'promotion', priority: 'opportunity',
      title: `Предлагать «${profitable.name}» чаще`,
      text: 'Оценка показывает, сколько маржи даст сценарий роста объёма на 20% при текущей марже на единицу продажи.',
      monthlyMarginChange: profitable.current.margin * 0.2 * projectionDays / days, positionId: profitable.id });
  }
  return { drivers, recommendations };
}
