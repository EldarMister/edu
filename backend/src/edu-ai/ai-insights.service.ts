import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { aiCan, type AiActor } from './ai-access';
import { plural } from './ai-batch.service';
import { AiReportsService, type ReportArgs } from './ai-reports.service';

/** Подсказка на главном экране чата. prompt — готовый вопрос; attach — сначала нужно приложить файл. */
export interface AiInsight { id: string; tone: 'info' | 'warn'; title: string; text: string; prompt: string; attach?: boolean }

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_MS = 10 * 60 * 1000;
const MAX_SHOWN = 4;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
const som = (value: number) => Math.round(value).toLocaleString('ru-RU').replace(/\u00a0/g, ' ');

/**
 * Подсказки считает сервер обычными запросами, без модели: они ничего не стоят заведению и не ошибаются в цифрах.
 * Каждая видна, только если у пользователя есть право и на эти данные, и на действие, которое она предлагает.
 */
@Injectable()
export class AiInsightsService {
  private readonly logger = new Logger('EduAiInsights');
  private readonly cache = new Map<string, { until: number; items: AiInsight[] }>();

  constructor(private readonly prisma: PrismaService, private readonly reports: AiReportsService) {}

  async list(actor: AiActor, now = new Date()): Promise<AiInsight[]> {
    const key = `${actor.cafeId}:${actor.id}`;
    const saved = this.cache.get(key);
    if (saved && saved.until > now.getTime()) return saved.items;
    // Одна неудавшаяся подсказка не прячет остальные.
    const checks = await Promise.allSettled([this.menu(actor), this.revenue(actor, now), this.stock(actor), this.foodCost(actor)]);
    for (const check of checks) if (check.status === 'rejected') this.logger.warn(`Insight failed: ${check.reason instanceof Error ? check.reason.message : check.reason}`);
    const order = ['menu_empty', 'revenue_drop', 'stock_low', 'no_recipe', 'food_cost', 'stop_list', 'no_description'];
    const items = checks.flatMap((check) => check.status === 'fulfilled' ? check.value : []).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).slice(0, MAX_SHOWN);
    if (this.cache.size > 2000) this.cache.clear();
    // Пустое меню наполняют прямо сейчас: такую подсказку не держим.
    if (!items.some((item) => item.id === 'menu_empty')) this.cache.set(key, { until: now.getTime() + CACHE_MS, items });
    return items;
  }

  /** Меню изменилось через помощника: подсказки «без техкарты» и «без описания» пора пересчитать. */
  forget(actor: AiActor) { this.cache.delete(`${actor.cafeId}:${actor.id}`); }

  private async menu(actor: AiActor): Promise<AiInsight[]> {
    if (!aiCan(actor, 'menuRead')) return [];
    const where = { cafeId: actor.cafeId!, archivedAt: null };
    const own = { ...where, isActive: true, isSet: false };
    const [total, noRecipe, stopped, noDescription] = await Promise.all([
      this.prisma.dish.count({ where }),
      this.prisma.dish.count({ where: { ...own, catalogKind: { not: 'goods' }, stockIngredientId: null, recipeItems: { none: {} }, variants: { none: { stockIngredientId: { not: null } } } } }),
      this.prisma.dish.count({ where: { ...where, isActive: true, isAvailable: false } }),
      this.prisma.dish.count({ where: { ...own, OR: [{ description: null }, { description: '' }] } }),
    ]);
    const write = aiCan(actor, 'menuWrite');
    if (write && total < 5) {
      return [{ id: 'menu_empty', tone: 'info', title: 'Перенесите меню за минуту', text: 'Сфотографируйте бумажное меню или приложите PDF либо Excel: блюда, цены и категории заполнятся сами.', prompt: 'Добавь блюда из этого меню и распредели по категориям', attach: true }];
    }
    return [
      ...(aiCan(actor, 'recipeWrite') && noRecipe ? [{ id: 'no_recipe', tone: 'info' as const, title: `Без техкарты: ${plural(noRecipe, 'блюдо', 'блюда', 'блюд')}`, text: 'Склад по ним не списывается, себестоимость неизвестна. Помощник предложит состав, вы проверите.', prompt: 'Составь техкарты для блюд, у которых их ещё нет' }] : []),
      ...(stopped ? [{ id: 'stop_list', tone: 'info' as const, title: `В стоп-листе: ${plural(stopped, 'позиция', 'позиции', 'позиций')}`, text: 'Проверьте, что из этого уже можно вернуть в продажу.', prompt: 'Что сейчас в стоп-листе и что можно вернуть в продажу?' }] : []),
      ...(write && noDescription >= 3 ? [{ id: 'no_description', tone: 'info' as const, title: `Без описания: ${plural(noDescription, 'позиция', 'позиции', 'позиций')}`, text: 'Описания видят гости в QR-меню и онлайн-меню.', prompt: 'Напиши описания для блюд, у которых их нет' }] : []),
    ];
  }

  /** Вчерашний день против того же дня недели за четыре прошлые недели. */
  private async revenue(actor: AiActor, now: Date): Promise<AiInsight[]> {
    if (!aiCan(actor, 'reportSales')) return [];
    const yesterday = now.getTime() + 6 * 60 * 60 * 1000 - DAY_MS;
    const report = await this.reports.run(actor, { report: 'revenue', period: 'custom', from: isoDay(yesterday - 28 * DAY_MS), to: isoDay(yesterday) } as ReportArgs, now);
    const byDay = new Map(report.rows.map((row) => [String(row.date).slice(0, 10), Number(row.revenue)]));
    const usual = [7, 14, 21, 28].map((back) => byDay.get(isoDay(yesterday - back * DAY_MS))).filter((value): value is number => !!value);
    const last = byDay.get(isoDay(yesterday)) ?? 0;
    // День без единого чека — это выходной, а не падение.
    if (usual.length < 3 || !last) return [];
    const average = usual.reduce((sum, value) => sum + value, 0) / usual.length;
    const drop = Math.round((1 - last / average) * 100);
    if (drop < 25) return [];
    return [{ id: 'revenue_drop', tone: 'warn', title: `Вчера выручка ниже обычной на ${drop}%`, text: `${som(last)} сом против ${som(average)} в среднем за ${WEEKDAYS[new Date(yesterday).getUTCDay()]}.`, prompt: 'Почему вчера выручка была ниже обычной?' }];
  }

  private async stock(actor: AiActor): Promise<AiInsight[]> {
    if (!aiCan(actor, 'reportStock')) return [];
    const report = await this.reports.run(actor, { report: 'stock', stockFilter: 'low', limit: 3 } as ReportArgs);
    if (!report.totalRows) return [];
    return [{ id: 'stock_low', tone: 'warn', title: `Заканчивается: ${plural(report.totalRows, 'товар', 'товара', 'товаров')}`, text: report.rows.map((row) => String(row.name)).join(', ') + (report.totalRows > report.rows.length ? ' и другие' : ''), prompt: 'Что заканчивается на складе и сколько заказать на неделю?' }];
  }

  private async foodCost(actor: AiActor): Promise<AiInsight[]> {
    if (!aiCan(actor, 'reportFoodCost')) return [];
    const report = await this.reports.run(actor, { report: 'food_cost', minFoodCostPercent: 45, limit: 3 } as ReportArgs);
    if (!report.totalRows) return [];
    return [{ id: 'food_cost', tone: 'warn', title: `Фудкост выше 45%: ${plural(report.totalRows, 'блюдо', 'блюда', 'блюд')}`, text: report.rows.map((row) => String(row.name)).join(', '), prompt: 'У каких блюд фудкост выше 45% и что с этим сделать?' }];
  }
}
