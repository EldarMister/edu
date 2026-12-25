import { ForbiddenException, Injectable } from '@nestjs/common';
import { AdminOrdersService } from '../admin/admin-orders.service';
import { StatisticsService } from '../admin/statistics.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { FinanceService } from '../finance/finance.service';
import { IngredientsService } from '../warehouse/ingredients.service';
import { PurchasesService } from '../warehouse/purchases.service';
import { RecipesService } from '../warehouse/recipes.service';
import { aiCan, aiSeesCosts, type AiActor } from './ai-access';
import type { AiPeriod, AiReportKind } from './ai-tools';
import type { AiReportColumn, AiReportView } from './ai-types';

const DAY = 24 * 60 * 60 * 1000;
const OFFSET = 6 * 60 * 60 * 1000; // Бишкек, UTC+6, без перехода на летнее время
const iso = (date: Date) => date.toISOString().slice(0, 10);
const human = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const PERIOD_NAMES: Record<AiPeriod, string> = {
  today: 'Сегодня', yesterday: 'Вчера', this_week: 'Эта неделя', last_week: 'Прошлая неделя', this_month: 'Этот месяц', last_month: 'Прошлый месяц',
  last_7_days: 'Последние 7 дней', last_30_days: 'Последние 30 дней', custom: 'Период',
};

export interface ResolvedPeriod { from: string; to: string; label: string; days: number }

/**
 * Период по календарю заведения (Бишкек). Неделя — с понедельника по воскресенье,
 * «прошлая неделя» — предыдущая полная. Границы включительные, как на экранах статистики.
 */
export function resolvePeriod(period: AiPeriod | null, from: string | null, to: string | null, now = new Date(), maxDays = 366): ResolvedPeriod {
  const today = new Date(Date.parse(iso(new Date(now.getTime() + OFFSET)) + 'T00:00:00Z'));
  const shift = (days: number) => new Date(today.getTime() + days * DAY);
  const weekday = (today.getUTCDay() + 6) % 7; // понедельник — 0
  let start = today, end = today;
  const kind = period ?? 'today';
  if (kind === 'yesterday') start = end = shift(-1);
  else if (kind === 'this_week') start = shift(-weekday);
  else if (kind === 'last_week') { start = shift(-weekday - 7); end = shift(-weekday - 1); }
  else if (kind === 'this_month') start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  else if (kind === 'last_month') {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
  } else if (kind === 'last_7_days') start = shift(-6);
  else if (kind === 'last_30_days') start = shift(-29);
  else if (kind === 'custom') {
    const valid = (value: string | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z'));
    if (!valid(from) && !valid(to)) throw new ReportInputError('Для произвольного периода укажи даты from и to в формате ГГГГ-ММ-ДД.');
    start = new Date(Date.parse((valid(from) ? from : to!) + 'T00:00:00Z'));
    end = new Date(Date.parse((valid(to) ? to : from!) + 'T00:00:00Z'));
    if (start > end) [start, end] = [end, start];
    if (end.getTime() - start.getTime() > maxDays * DAY) throw new ReportInputError(maxDays > 366 ? 'Период слишком длинный.' : 'Период не может быть длиннее года.');
  }
  const a = iso(start), b = iso(end);
  return { from: a, to: b, days: Math.round((end.getTime() - start.getTime()) / DAY) + 1,
    label: `${PERIOD_NAMES[kind]}: ${a === b ? human(a) : `${human(a)} — ${human(b)}`}` };
}

/** Модель попросила отчёт с параметрами, по которым его нельзя посчитать. Текст возвращается модели. */
export class ReportInputError extends Error {}

export interface ReportArgs {
  report: AiReportKind;
  period: AiPeriod | null; from: string | null; to: string | null;
  search: string | null; sort: 'revenue' | 'quantity' | 'food_cost' | 'name' | null; limit: number | null;
  minFoodCostPercent: number | null; maxFoodCostPercent: number | null; stockFilter: 'low' | 'empty' | null;
}

const base = (kind: string, title: string, period: ResolvedPeriod | null): Pick<AiReportView, 'kind' | 'title' | 'period' | 'currency' | 'timezone' | 'filters' | 'gaps'> =>
  ({ kind, title, period: period?.label ?? null, currency: 'сом', timezone: 'Бишкек (UTC+6)', filters: [], gaps: [] });

/**
 * Отчёты в чате. Все цифры считают штатные сервисы EDU POS — те же, что стоят за экранами статистики и склада;
 * модель только выбирает отчёт и фильтры, а потом объясняет результат.
 */
@Injectable()
export class AiReportsService {
  constructor(
    private readonly statistics: StatisticsService,
    private readonly recipes: RecipesService,
    private readonly ingredients: IngredientsService,
    private readonly purchases: PurchasesService,
    private readonly orders: AdminOrdersService,
    private readonly finance: FinanceService,
  ) {}

  async run(actor: AiActor, args: ReportArgs, now = new Date()): Promise<AiReportView> {
    const limit = Math.min(50, Math.max(1, Math.round(args.limit ?? 10)));
    const search = args.search?.trim().slice(0, 160) || null;
    const deny = (): never => { throw new ForbiddenException('У вас нет доступа к этому отчёту'); };
    if (args.report === 'revenue') return aiCan(actor, 'reportSales') ? this.revenue(resolvePeriod(args.period, args.from, args.to, now)) : deny();
    if (args.report === 'dish_sales') {
      return aiCan(actor, 'reportSales') ? this.dishSales(actor, resolvePeriod(args.period, args.from, args.to, now), search, args.sort === 'quantity' ? 'quantity' : 'revenue', limit) : deny();
    }
    if (args.report === 'stock') return aiCan(actor, 'reportStock') ? this.stock(actor, search, args.stockFilter, limit) : deny();
    if (args.report === 'purchases') return aiCan(actor, 'reportPurchases') ? this.supplies(resolvePeriod(args.period ?? 'last_30_days', args.from, args.to, now), search, limit) : deny();
    if (args.report === 'food_cost') return aiCan(actor, 'reportFoodCost') ? this.foodCost(search, args.minFoodCostPercent, args.maxFoodCostPercent, args.sort === 'name' ? 'name' : 'food_cost', limit) : deny();
    const sales = () => resolvePeriod(args.period, args.from, args.to, now);
    if (args.report === 'summary') return aiCan(actor, 'reportSales') ? this.summary(actor, sales()) : deny();
    if (args.report === 'payments') return aiCan(actor, 'reportSales') ? this.payments(sales()) : deny();
    if (args.report === 'staff') return aiCan(actor, 'reportSales') ? this.staff(actor, sales(), search, limit) : deny();
    if (args.report === 'categories') return aiCan(actor, 'reportSales') ? this.categories(actor, sales(), search, limit) : deny();
    if (args.report === 'abc') return aiCan(actor, 'reportSales') ? this.abc(actor, resolvePeriod(args.period ?? 'last_30_days', args.from, args.to, now), search, limit) : deny();
    if (args.report === 'orders') return aiCan(actor, 'reportOrders') ? this.ordersNow(sales()) : deny();
    if (args.report === 'finance') return aiCan(actor, 'financeRead') ? this.accounts(actor) : deny();
    if (args.report === 'profit_loss') return aiCan(actor, 'financeRead') && aiSeesCosts(actor) ? this.profitLoss(actor, resolvePeriod(args.period ?? 'this_month', args.from, args.to, now)) : deny();
    throw new ReportInputError('Такого отчёта нет.');
  }

  private statsLink(view: string, period: ResolvedPeriod) {
    return `?section=stats&view=${view}&statsPeriod=custom&statsFrom=${period.from}&statsTo=${period.to}`;
  }

  private async revenue(period: ResolvedPeriod): Promise<AiReportView> {
    const data = await this.statistics.reports({ period: 'custom', from: period.from, to: period.to }, false);
    const rows = data.sales.map((row) => ({ date: row.date, orders: row.orders, revenue: row.revenue, avgCheck: row.avgCheck, refunded: row.refundedAmount, discount: row.discount }));
    const revenue = round2(rows.reduce((sum, row) => sum + row.revenue, 0));
    const orders = rows.reduce((sum, row) => sum + row.orders, 0);
    const view: AiReportView = {
      ...base('revenue', 'Выручка по дням', period),
      columns: [{ key: 'date', label: 'Дата', kind: 'date' }, { key: 'orders', label: 'Чеков', kind: 'number' }, { key: 'revenue', label: 'Выручка', kind: 'money' },
        { key: 'avgCheck', label: 'Средний чек', kind: 'money' }, { key: 'refunded', label: 'Возвраты', kind: 'money' }, { key: 'discount', label: 'Скидки', kind: 'money' }],
      rows, totalRows: rows.length,
      totals: [{ label: 'Выручка', value: revenue, kind: 'money' }, { label: 'Чеков', value: orders, kind: 'number' },
        { label: 'Средний чек', value: orders ? round2(revenue / orders) : 0, kind: 'money' }],
      link: { label: 'Открыть отчёт «Продажи»', href: this.statsLink('sales', period) },
    };
    // День без строки — это день без оплаченных заказов, а не потерянные данные.
    if (rows.length < period.days) view.gaps.push(`Дней без оплаченных заказов: ${period.days - rows.length} из ${period.days}. В таблице их нет.`);
    return view;
  }

  /** Сводка одним отчётом: деньги, прибыль, оплаты, лучший сотрудник и лучшие блюда — вместо нескольких таблиц подряд. */
  private async summary(actor: AiActor, period: ResolvedPeriod): Promise<AiReportView> {
    const costs = aiSeesCosts(actor);
    const data = await this.statistics.reports({ period: 'custom', from: period.from, to: period.to }, costs);
    const sum = <T>(rows: T[], pick: (row: T) => number) => round2(rows.reduce((total, row) => total + pick(row), 0));
    const revenue = sum(data.sales, (row) => row.revenue), orders = data.sales.reduce((total, row) => total + row.orders, 0);
    const dishes = new Map<string, { name: string; category: string; quantity: number; revenue: number; cost: number | null }>();
    for (const row of data.products) {
      const key = `${row.productKey}\u0000${row.variantKey}`;
      const current = dishes.get(key);
      if (!current) dishes.set(key, { name: row.name, category: row.category, quantity: row.quantity, revenue: row.revenue, cost: row.costBasis });
      else { current.quantity += row.quantity; current.revenue += row.revenue; current.cost = current.cost == null || row.costBasis == null ? null : current.cost + row.costBasis; }
    }
    const all = [...dishes.values()].sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity);
    const unknownCost = all.filter((row) => row.cost == null).length;
    const cost = costs && all.length && !unknownCost ? round2(all.reduce((total, row) => total + row.cost!, 0)) : null;
    const dishRevenue = round2(all.reduce((total, row) => total + row.revenue, 0));
    const profit = cost == null ? null : round2(dishRevenue - cost);
    const waiter = data.staff[0], category = data.categories[0];
    const columns: AiReportColumn[] = [{ key: 'name', label: 'Лучшие позиции', kind: 'text' }, { key: 'category', label: 'Категория', kind: 'text' },
      { key: 'quantity', label: 'Продано', kind: 'number' }, { key: 'revenue', label: 'Выручка', kind: 'money' }, { key: 'share', label: 'Доля', kind: 'percent' }];
    if (costs) columns.push({ key: 'profit', label: 'Прибыль', kind: 'money' }, { key: 'margin', label: 'Маржа', kind: 'percent' });
    const view: AiReportView = {
      ...base('summary', 'Сводка продаж', period), columns,
      rows: all.slice(0, 5).map((row) => ({ name: row.name, category: row.category, quantity: Math.round(row.quantity * 1000) / 1000, revenue: round2(row.revenue),
        share: dishRevenue ? round2(row.revenue / dishRevenue * 100) : 0,
        ...(costs ? { profit: row.cost == null ? null : round2(row.revenue - row.cost), margin: row.cost == null || !row.revenue ? null : round2((row.revenue - row.cost) / row.revenue * 100) } : {}) })),
      totalRows: all.length,
      totals: [
        { label: 'Выручка', value: revenue, kind: 'money' }, { label: 'Чеков', value: orders, kind: 'number' }, { label: 'Средний чек', value: orders ? round2(revenue / orders) : 0, kind: 'money' },
        { label: 'Скидки', value: sum(data.sales, (row) => row.discount), kind: 'money' }, { label: 'Возвраты', value: sum(data.sales, (row) => row.refundedAmount), kind: 'money' },
        ...(costs ? [{ label: 'Себестоимость', value: cost, kind: 'money' as const }, { label: 'Прибыль с блюд', value: profit, kind: 'money' as const },
          { label: 'Маржа', value: profit == null || !dishRevenue ? null : round2(profit / dishRevenue * 100), kind: 'percent' as const },
          { label: 'Фудкост', value: cost == null || !dishRevenue ? null : round2(cost / dishRevenue * 100), kind: 'percent' as const }] : []),
        { label: 'Наличные', value: sum(data.payments, (row) => row.cash), kind: 'money' }, { label: 'Карта', value: sum(data.payments, (row) => row.card), kind: 'money' },
        { label: 'QR', value: sum(data.payments, (row) => row.qr), kind: 'money' },
        ...(waiter ? [{ label: 'Лучший сотрудник', value: `${waiter.name} — ${round2(waiter.revenue)} сом, чеков: ${waiter.orders}`, kind: 'text' as const }] : []),
        ...(category ? [{ label: 'Лучшая категория', value: `${category.name} — ${round2(category.revenue)} сом`, kind: 'text' as const }] : []),
      ],
      link: { label: 'Открыть статистику', href: this.statsLink('sales', period) },
    };
    if (!orders) view.gaps.push('За этот период оплаченных заказов нет.');
    if (costs && unknownCost) view.gaps.push(`Себестоимость неизвестна у ${unknownCost} поз. — прибыль, маржа и фудкост за период не посчитаны целиком. Это не ноль.`);
    if (!costs) view.gaps.push('Себестоимость и прибыль вам не показываются: нет права видеть цены закупки.');
    return view;
  }

  private async payments(period: ResolvedPeriod): Promise<AiReportView> {
    const data = await this.statistics.reports({ period: 'custom', from: period.from, to: period.to }, false);
    const sum = (pick: (row: typeof data.payments[number]) => number) => round2(data.payments.reduce((total, row) => total + pick(row), 0));
    const total = sum((row) => row.total);
    const share = (value: number) => total ? ` (${round2(value / total * 100)}%)` : '';
    const cash = sum((row) => row.cash), card = sum((row) => row.card), qr = sum((row) => row.qr), other = sum((row) => row.other);
    const view: AiReportView = {
      ...base('payments', 'Оплаты по способам', period),
      columns: [{ key: 'date', label: 'Дата', kind: 'date' }, { key: 'orders', label: 'Чеков', kind: 'number' }, { key: 'cash', label: 'Наличные', kind: 'money' },
        { key: 'card', label: 'Карта', kind: 'money' }, { key: 'qr', label: 'QR', kind: 'money' }, { key: 'other', label: 'Другое', kind: 'money' }, { key: 'total', label: 'Всего', kind: 'money' }],
      rows: data.payments.map((row) => ({ date: row.date, orders: row.orders, cash: row.cash, card: row.card, qr: row.qr, other: row.other, total: row.total })),
      totalRows: data.payments.length,
      totals: [{ label: 'Всего', value: total, kind: 'money' }, { label: 'Наличные', value: `${cash} сом${share(cash)}`, kind: 'text' }, { label: 'Карта', value: `${card} сом${share(card)}`, kind: 'text' },
        { label: 'QR', value: `${qr} сом${share(qr)}`, kind: 'text' }, ...(other ? [{ label: 'Другое', value: `${other} сом${share(other)}`, kind: 'text' as const }] : [])],
      link: { label: 'Открыть отчёт «Оплаты»', href: this.statsLink('payments', period) },
    };
    if (!data.payments.length) view.gaps.push('За этот период оплат нет.');
    return view;
  }

  private async staff(actor: AiActor, period: ResolvedPeriod, search: string | null, limit: number): Promise<AiReportView> {
    const costs = aiSeesCosts(actor);
    const data = await this.statistics.reports({ period: 'custom', from: period.from, to: period.to }, costs);
    const needle = search?.toLowerCase();
    const all = data.staff.filter((row) => !needle || row.name.toLowerCase().includes(needle));
    const revenue = round2(all.reduce((total, row) => total + row.revenue, 0));
    const columns: AiReportColumn[] = [{ key: 'name', label: 'Сотрудник', kind: 'text' }, { key: 'orders', label: 'Чеков', kind: 'number' }, { key: 'revenue', label: 'Выручка', kind: 'money' },
      { key: 'share', label: 'Доля', kind: 'percent' }, { key: 'avgCheck', label: 'Средний чек', kind: 'money' }, { key: 'minutes', label: 'Заказ, мин', kind: 'number' }];
    if (costs) columns.push({ key: 'profit', label: 'Прибыль', kind: 'money' });
    const view: AiReportView = {
      ...base('staff', 'Продажи по сотрудникам', period), columns,
      rows: all.slice(0, limit).map((row) => ({ name: row.name, orders: row.orders, revenue: row.revenue, share: revenue ? round2(row.revenue / revenue * 100) : 0, avgCheck: row.avgCheck,
        minutes: row.avgSeconds == null ? null : Math.round(row.avgSeconds / 6) / 10, ...(costs ? { profit: row.profit ?? null } : {}) })),
      totalRows: all.length,
      totals: [{ label: 'Выручка', value: revenue, kind: 'money' }, { label: 'Сотрудников с продажами', value: all.length, kind: 'number' },
        ...(all[0] ? [{ label: 'Лидер', value: all[0].name, kind: 'text' as const }] : [])],
      link: { label: 'Открыть отчёт «Сотрудники»', href: this.statsLink('staff', period) },
    };
    if (search) view.filters.push(`Имя содержит «${search}»`);
    if (!all.length) view.gaps.push('За этот период продаж по сотрудникам нет.');
    if (costs && all.some((row) => row.profit == null)) view.gaps.push('Прибыль посчитана не у всех: по части продаж себестоимость неизвестна. Это не ноль.');
    return view;
  }

  private async categories(actor: AiActor, period: ResolvedPeriod, search: string | null, limit: number): Promise<AiReportView> {
    const costs = aiSeesCosts(actor);
    const data = await this.statistics.reports({ period: 'custom', from: period.from, to: period.to }, costs);
    const needle = search?.toLowerCase();
    const all = data.categories.filter((row) => !needle || row.name.toLowerCase().includes(needle));
    const revenue = round2(all.reduce((total, row) => total + row.revenue, 0));
    const columns: AiReportColumn[] = [{ key: 'name', label: 'Категория', kind: 'text' }, { key: 'quantity', label: 'Продано', kind: 'number' }, { key: 'revenue', label: 'Выручка', kind: 'money' },
      { key: 'share', label: 'Доля', kind: 'percent' }];
    if (costs) columns.push({ key: 'cost', label: 'Себестоимость', kind: 'money' }, { key: 'profit', label: 'Прибыль', kind: 'money' }, { key: 'margin', label: 'Маржа', kind: 'percent' });
    const view: AiReportView = {
      ...base('categories', 'Продажи по категориям', period), columns,
      rows: all.slice(0, limit).map((row) => ({ name: row.name, quantity: Math.round(row.quantity * 1000) / 1000, revenue: row.revenue, share: revenue ? round2(row.revenue / revenue * 100) : 0,
        ...(costs ? { cost: row.cost, profit: row.profit ?? null, margin: row.profit == null || !row.revenue ? null : round2(row.profit / row.revenue * 100) } : {}) })),
      totalRows: all.length,
      totals: [{ label: 'Выручка', value: revenue, kind: 'money' }, { label: 'Категорий с продажами', value: all.length, kind: 'number' }],
      link: { label: 'Открыть отчёт «Категории»', href: this.statsLink('categories', period) },
    };
    if (search) view.filters.push(`Название содержит «${search}»`);
    if (!all.length) view.gaps.push('За этот период продаж нет.');
    if (costs && all.some((row) => row.cost == null)) view.gaps.push('У части категорий себестоимость неизвестна: прибыль и маржа по ним не посчитаны. Это не ноль.');
    return view;
  }

  private async abc(actor: AiActor, period: ResolvedPeriod, search: string | null, limit: number): Promise<AiReportView> {
    const costs = aiSeesCosts(actor);
    const data = await this.statistics.abc({ from: period.from, to: period.to }, costs, actor.cafeId ?? null);
    const needle = search?.toLowerCase();
    const all = data.rows.filter((row) => !needle || row.name.toLowerCase().includes(needle));
    const columns: AiReportColumn[] = [{ key: 'name', label: 'Позиция', kind: 'text' }, { key: 'quantity', label: 'Продано', kind: 'number' }, { key: 'quantityClass', label: 'Класс по количеству', kind: 'text' },
      { key: 'revenue', label: 'Выручка', kind: 'money' }, { key: 'revenueClass', label: 'Класс по выручке', kind: 'text' }];
    if (costs) columns.push({ key: 'profit', label: 'Прибыль', kind: 'money' }, { key: 'profitClass', label: 'Класс по прибыли', kind: 'text' });
    const count = (letter: string) => all.filter((row) => row.revenue.class === letter).length;
    const view: AiReportView = {
      ...base('abc', 'ABC-анализ меню', period), columns,
      rows: all.slice(0, limit).map((row) => ({ name: row.name, quantity: Math.round(row.quantity.value * 1000) / 1000, quantityClass: row.quantity.class, revenue: row.revenue.value,
        revenueClass: row.revenue.class, ...(costs ? { profit: row.profit?.value ?? null, profitClass: row.profit?.class ?? '—' } : {}) })),
      totalRows: all.length,
      totals: [{ label: 'A — дают основную выручку', value: count('A'), kind: 'number' }, { label: 'B', value: count('B'), kind: 'number' }, { label: 'C — слабые позиции', value: count('C'), kind: 'number' }],
      link: { label: 'Открыть ABC-анализ', href: this.statsLink('abc', period) },
    };
    if (search) view.filters.push(`Название содержит «${search}»`);
    if (!all.length) view.gaps.push('За этот период продаж нет.');
    if (costs && all.some((row) => row.profit?.partial)) view.gaps.push('Себестоимость части позиций неизвестна, поэтому классы по прибыли не определены.');
    return view;
  }

  private async ordersNow(period: ResolvedPeriod): Promise<AiReportView> {
    const [now, summary] = await Promise.all([this.orders.overview(), this.orders.summary({ dateFrom: period.from, dateTo: period.to })]);
    return {
      ...base('orders', 'Заказы', period), columns: [{ key: 'name', label: 'Показатель', kind: 'text' }, { key: 'value', label: 'Значение', kind: 'number' }],
      rows: [{ name: 'Всего заказов за период', value: summary.total }, { name: 'Оплачено', value: summary.paid }, { name: 'Не оплачено (в работе)', value: summary.unpaid },
        { name: 'Отменено', value: summary.cancelled }],
      totalRows: 4,
      totals: [{ label: 'Сейчас открыто заказов', value: now.activeCount, kind: 'number' }, { label: 'Выручка за период', value: round2(summary.revenue), kind: 'money' },
        { label: 'Заказов сегодня', value: now.ordersToday, kind: 'number' }],
      link: { label: 'Открыть заказы', href: '?section=orders' },
    };
  }

  private async accounts(actor: AiActor): Promise<AiReportView> {
    const data = await this.finance.overview(actor as unknown as AuthUser, {});
    const rows = data.accounts.map((account) => ({ name: account.name, type: account.type === 'cash' ? 'Наличные' : 'Безналичный', balance: account.balance }));
    const known = rows.filter((row) => row.balance != null);
    const view: AiReportView = {
      ...base('finance', 'Счета и остатки денег', null),
      columns: [{ key: 'name', label: 'Счёт', kind: 'text' }, { key: 'type', label: 'Тип', kind: 'text' }, { key: 'balance', label: 'Остаток', kind: 'money' }],
      rows, totalRows: rows.length,
      totals: [{ label: 'Всего на счетах', value: known.length ? round2(known.reduce((total, row) => total + (row.balance ?? 0), 0)) : null, kind: 'money' }],
      link: { label: 'Открыть финансы', href: '?section=finance' },
    };
    view.period = 'На текущий момент';
    if (known.length < rows.length) view.gaps.push('Остатки счетов вам не показываются: в финансах доступны только ваши операции.');
    return view;
  }

  private async profitLoss(actor: AiActor, period: ResolvedPeriod): Promise<AiReportView> {
    const data = await this.finance.profitLoss(actor as unknown as AuthUser, { from: period.from, to: period.to });
    const find = (label: string) => data.rows.find((row) => row.label === label)?.value ?? null;
    const view: AiReportView = {
      ...base('profit_loss', 'Прибыль и убытки (P&L)', period),
      columns: [{ key: 'name', label: 'Статья', kind: 'text' }, { key: 'value', label: 'Сумма', kind: 'money' }, { key: 'percent', label: 'Доля дохода', kind: 'percent' }],
      rows: data.rows.map((row) => ({ name: `${row.detail ? '· ' : ''}${row.label}${row.partial ? ' *' : ''}`, value: row.value, percent: row.percent })),
      totalRows: data.rows.length,
      totals: [{ label: 'Доходы', value: find('Доходы'), kind: 'money' }, { label: 'Себестоимость', value: find('Себестоимость'), kind: 'money' }, { label: 'Расходы', value: find('Расходы'), kind: 'money' },
        { label: 'Прибыль после налогов', value: find('Прибыль после налогообложения'), kind: 'money' }],
      link: { label: 'Открыть финансы', href: '?section=finance' },
    };
    if (data.rows.some((row) => row.partial)) view.gaps.push('Строки со звёздочкой — предварительный итог: у части товара нет подтверждённой цены, он посчитан по последней известной.');
    return view;
  }

  private async dishSales(actor: AiActor, period: ResolvedPeriod, search: string | null, sort: 'revenue' | 'quantity', limit: number): Promise<AiReportView> {
    const costs = aiSeesCosts(actor);
    const data = await this.statistics.reports({ period: 'custom', from: period.from, to: period.to }, costs);
    // Штатный отчёт делит продажи по официантам; здесь, как на экране «Товары», строки одного блюда складываются.
    const grouped = new Map<string, { name: string; category: string; quantity: number; revenue: number; discount: number; cost: number | null }>();
    for (const row of data.products) {
      const key = `${row.productKey}\u0000${row.variantKey}`;
      const current = grouped.get(key);
      if (!current) grouped.set(key, { name: row.name, category: row.category, quantity: row.quantity, revenue: row.revenue, discount: row.discount, cost: row.costBasis });
      else {
        current.quantity += row.quantity; current.revenue += row.revenue; current.discount += row.discount;
        current.cost = current.cost == null || row.costBasis == null ? null : current.cost + row.costBasis;
      }
    }
    const needle = search?.toLowerCase();
    const all = [...grouped.values()].filter((row) => !needle || row.name.toLowerCase().includes(needle) || row.category.toLowerCase().includes(needle))
      .sort((a, b) => sort === 'quantity' ? b.quantity - a.quantity || b.revenue - a.revenue : b.revenue - a.revenue || b.quantity - a.quantity);
    const revenue = round2(all.reduce((sum, row) => sum + row.revenue, 0));
    const columns: AiReportColumn[] = [{ key: 'name', label: 'Блюдо', kind: 'text' }, { key: 'category', label: 'Категория', kind: 'text' },
      { key: 'quantity', label: 'Продано', kind: 'number' }, { key: 'revenue', label: 'Выручка', kind: 'money' }, { key: 'share', label: 'Доля', kind: 'percent' }];
    if (costs) columns.push({ key: 'cost', label: 'Себестоимость', kind: 'money' }, { key: 'profit', label: 'Прибыль', kind: 'money' }, { key: 'margin', label: 'Маржа', kind: 'percent' });
    const view: AiReportView = {
      ...base('dish_sales', 'Продажи по блюдам', period), columns,
      rows: all.slice(0, limit).map((row) => ({ name: row.name, category: row.category, quantity: Math.round(row.quantity * 1000) / 1000, revenue: round2(row.revenue),
        share: revenue ? round2(row.revenue / revenue * 100) : 0, ...(costs ? { cost: row.cost == null ? null : round2(row.cost), profit: row.cost == null ? null : round2(row.revenue - row.cost),
          margin: row.cost == null || !row.revenue ? null : round2((row.revenue - row.cost) / row.revenue * 100) } : {}) })),
      totalRows: all.length,
      totals: [{ label: 'Выручка по блюдам', value: revenue, kind: 'money' }, { label: 'Позиций', value: all.length, kind: 'number' }],
      link: { label: 'Открыть отчёт «Товары»', href: this.statsLink('products', period) },
    };
    if (search) view.filters.push(`Название содержит «${search}»`);
    view.filters.push(sort === 'quantity' ? 'Сортировка: по количеству' : 'Сортировка: по выручке');
    if (!all.length) view.gaps.push('За этот период продаж нет.');
    const unknown = costs ? all.filter((row) => row.cost == null).length : 0;
    if (unknown) view.gaps.push(`Себестоимость неизвестна у ${unknown} поз. — это не ноль: по ним нет списаний с известной ценой.`);
    return view;
  }

  private async stock(actor: AiActor, search: string | null, filter: 'low' | 'empty' | null, limit: number): Promise<AiReportView> {
    const costs = aiSeesCosts(actor);
    const data = await this.ingredients.balances({ ...(search ? { search } : {}), ...(filter ? { stockFilter: filter } : {}), page: 1, pageSize: limit });
    const columns: AiReportColumn[] = [{ key: 'name', label: 'Товар', kind: 'text' }, { key: 'category', label: 'Категория', kind: 'text' },
      { key: 'stock', label: 'Остаток', kind: 'number' }, { key: 'unit', label: 'Ед.', kind: 'text' }];
    if (costs) columns.push({ key: 'avgCost', label: 'Себестоимость', kind: 'money' }, { key: 'value', label: 'Сумма', kind: 'money' });
    const view: AiReportView = {
      ...base('stock', filter === 'low' ? 'Остатки: заканчиваются' : filter === 'empty' ? 'Остатки: закончились' : 'Остатки на складе', null), columns,
      rows: data.rows.map((row) => ({ name: row.name, category: row.category ?? '', stock: row.stock, unit: row.unit,
        ...(costs ? { avgCost: row.avgCost, value: row.stockValue } : {}) })),
      totalRows: data.totalRows,
      totals: [{ label: 'Позиций', value: data.totalRows, kind: 'number' }, ...(costs ? [{ label: 'Сумма остатков', value: round2(data.stockValue), kind: 'money' as const }] : [])],
      link: { label: 'Открыть остатки', href: '?section=warehouse&view=balances' },
    };
    view.period = 'На текущий момент';
    if (search) view.filters.push(`Название содержит «${search}»`);
    if (filter) view.filters.push(filter === 'low' ? 'Только заканчивающиеся' : 'Только закончившиеся');
    if (costs && data.incompleteStockValue) view.gaps.push('У части товаров себестоимость неизвестна: сумма остатков посчитана без них.');
    return view;
  }

  private async supplies(period: ResolvedPeriod, search: string | null, limit: number): Promise<AiReportView> {
    const all = await this.purchases.findAll({ from: period.from, to: period.to, ...(search ? { search } : {}) });
    const posted = all.filter((row) => row.status === 'completed');
    const total = round2(posted.reduce((sum, row) => sum + row.totalAmount, 0));
    const bySupplier = new Map<string, number>();
    for (const row of posted) bySupplier.set(row.supplier || 'Без поставщика', (bySupplier.get(row.supplier || 'Без поставщика') ?? 0) + row.totalAmount);
    const top = [...bySupplier.entries()].sort((a, b) => b[1] - a[1])[0];
    const view: AiReportView = {
      ...base('purchases', 'Поставки', period),
      columns: [{ key: 'number', label: '№', kind: 'text' }, { key: 'date', label: 'Дата', kind: 'date' }, { key: 'supplier', label: 'Поставщик', kind: 'text' },
        { key: 'items', label: 'Позиций', kind: 'number' }, { key: 'total', label: 'Сумма', kind: 'money' }, { key: 'status', label: 'Статус', kind: 'text' }],
      rows: all.slice(0, limit).map((row) => ({ number: String(row.number), date: new Date(new Date(row.effectiveAt ?? row.postedAt ?? row.date).getTime() + OFFSET).toISOString().slice(0, 10),
        supplier: row.supplier || '—', items: row.itemsCount, total: round2(row.totalAmount),
        status: row.status === 'completed' ? 'Проведена' : row.status === 'draft' ? 'Черновик' : 'Отменена' })),
      totalRows: all.length,
      totals: [{ label: 'Проведено на сумму', value: total, kind: 'money' }, { label: 'Проведённых поставок', value: posted.length, kind: 'number' },
        ...(top ? [{ label: `Крупнейший поставщик — ${top[0]}`, value: round2(top[1]), kind: 'money' as const }] : [])],
      link: { label: 'Открыть поставки', href: `?section=warehouse&view=supplies&supplyPeriod=custom&supplyFrom=${period.from}&supplyTo=${period.to}` },
    };
    if (search) view.filters.push(`Поиск: «${search}»`);
    const drafts = all.filter((row) => row.status === 'draft').length;
    if (drafts) view.gaps.push(`Черновиков: ${drafts}. В сумму они не входят — остатки по ним не менялись.`);
    if (!all.length) view.gaps.push('За этот период поставок нет.');
    return view;
  }

  private async foodCost(search: string | null, min: number | null, max: number | null, sort: 'name' | 'food_cost', limit: number): Promise<AiReportView> {
    type Row = Awaited<ReturnType<RecipesService['costSummary']>>['rows'][number];
    const rows: Row[] = [];
    let total = 0;
    // Штатный расчёт отдаёт техкарты страницами по 50; больше 400 блюд за один запрос не читаем.
    for (let offset = 0; offset < 400; offset += 50) {
      const page = await this.recipes.costSummary({ ...(search ? { search } : {}), offset, limit: 50 });
      rows.push(...page.rows);
      total = page.total;
      if (offset + 50 >= page.total) break;
    }
    const known = rows.filter((row) => row.foodCostPercent != null);
    const unknown = rows.filter((row) => row.foodCostPercent == null);
    const filtered = known.filter((row) => (min == null || row.foodCostPercent! > min) && (max == null || row.foodCostPercent! < max))
      .sort((a, b) => sort === 'name' ? a.dishName.localeCompare(b.dishName, 'ru') : b.foodCostPercent! - a.foodCostPercent!);
    const average = known.length ? round2(known.reduce((sum, row) => sum + row.foodCostPercent!, 0) / known.length) : null;
    const view: AiReportView = {
      ...base('food_cost', 'Фудкост блюд', null),
      columns: [{ key: 'name', label: 'Блюдо', kind: 'text' }, { key: 'category', label: 'Категория', kind: 'text' }, { key: 'price', label: 'Цена', kind: 'money' },
        { key: 'cost', label: 'Себестоимость', kind: 'money' }, { key: 'percent', label: 'Фудкост', kind: 'percent' }],
      rows: filtered.slice(0, limit).map((row) => ({ name: row.variantName ? `${row.dishName} · ${row.variantName}` : row.dishName, category: row.categoryName,
        price: row.price, cost: row.foodCost, percent: row.foodCostPercent })),
      totalRows: filtered.length,
      totals: [{ label: min != null || max != null ? 'Подходит блюд' : 'Блюд с известным фудкостом', value: filtered.length, kind: 'number' },
        ...(average == null ? [] : [{ label: 'Средний фудкост по меню', value: average, kind: 'percent' as const }])],
      link: { label: 'Открыть техкарты', href: '?section=menu&view=recipes' },
    };
    view.period = 'По текущим ценам закупки';
    if (min != null) view.filters.push(`Фудкост выше ${min}%`);
    if (max != null) view.filters.push(`Фудкост ниже ${max}%`);
    if (search) view.filters.push(`Название содержит «${search}»`);
    if (unknown.length) {
      const names = unknown.slice(0, 5).map((row) => row.dishName).join(', ');
      view.gaps.push(`Фудкост не посчитан у ${unknown.length} поз. (${names}${unknown.length > 5 ? ' и др.' : ''}): нет техкарты, цены закупки или цены продажи. Это не ноль — в таблицу они не попали.`);
    }
    if (total > rows.length && total > 400) view.gaps.push(`В меню ${total} блюд, посчитаны первые 400 по алфавиту. Уточните запрос названием или категорией.`);
    return view;
  }
}

/** Отчёт в сжатом виде для модели: итоги, первые строки и пропуски данных. */
export function reportForModel(view: AiReportView) {
  return {
    title: view.title, period: view.period, filters: view.filters, currency: view.currency, totals: view.totals.map((total) => ({ [total.label]: total.value })),
    columns: view.columns.map((column) => column.label), totalRows: view.totalRows, shownRows: view.rows.length,
    rows: view.rows.slice(0, 50).map((row) => view.columns.map((column) => row[column.key] ?? null)),
    dataGaps: view.gaps,
  };
}
