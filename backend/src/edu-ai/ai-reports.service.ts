import { ForbiddenException, Injectable } from '@nestjs/common';
import { StatisticsService } from '../admin/statistics.service';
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
export function resolvePeriod(period: AiPeriod | null, from: string | null, to: string | null, now = new Date()): ResolvedPeriod {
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
    if (end.getTime() - start.getTime() > 366 * DAY) throw new ReportInputError('Период не может быть длиннее года.');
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
    if (costs) columns.push({ key: 'cost', label: 'Себестоимость', kind: 'money' });
    const view: AiReportView = {
      ...base('dish_sales', 'Продажи по блюдам', period), columns,
      rows: all.slice(0, limit).map((row) => ({ name: row.name, category: row.category, quantity: Math.round(row.quantity * 1000) / 1000, revenue: round2(row.revenue),
        share: revenue ? round2(row.revenue / revenue * 100) : 0, ...(costs ? { cost: row.cost == null ? null : round2(row.cost) } : {}) })),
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
    rows: view.rows.slice(0, 15).map((row) => view.columns.map((column) => row[column.key] ?? null)),
    dataGaps: view.gaps,
  };
}
