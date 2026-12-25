import { ForbiddenException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CatalogService } from '../admin/catalog.service';
import type { MenuEntryDto } from '../admin/menu-entry.dto';
import { MenuEntryService } from '../admin/menu-entry.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { FinanceService } from '../finance/finance.service';
import { stationCatalog } from '../kitchen/preparation-stations';
import { PrismaService } from '../prisma/prisma.service';
import { aiCan, type AiActor } from './ai-access';
import { AiActionInputError } from './ai-actions.service';
import { assembleMenu, MAX_IMPORT_ROWS, type ReadMenuPage } from './ai-menu.service';
import { nameKey, nameScore, normName } from './ai-text';
import type {
  AiLink, BatchKind, BatchPayload, FinanceBatchPayload, FinanceBatchRow, MenuBulkPayload, MenuBulkRow, MenuImportCategory, MenuImportPayload, MenuImportRow,
} from './ai-types';

type Built = { title: string; preview: Record<string, unknown>; basis: Record<string, unknown> };
type Applied = { entity: { type: string; id: string }; message: string; links: AiLink[]; next?: string[] };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_FINANCE_ROWS = 100;
/** Одна транзакция создаёт столько блюд: блокировка каталога не держится минутами. */
const CREATE_CHUNK = 100;
const str = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
const num = (value: unknown, max = 99_999_999): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value * 100) / 100 : null;
const signed = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 99_999_999 ? value : null;
const day = (value: unknown): string | null => typeof value === 'string' && DAY.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) ? value : null;
const money = (value: number) => (Math.round(value * 100) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }).replace(/\u00a0/g, ' ');
const today = () => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10); // Бишкек, UTC+6
const list = (names: string[], shown = 5) => names.slice(0, shown).join(', ') + (names.length > shown ? ` и ещё ${names.length - shown}` : '');
/** «1 позиция», «3 позиции», «12 позиций». */
export const plural = (count: number, one: string, few: string, many: string) => {
  const tens = count % 100, units = count % 10;
  return `${count} ${tens > 10 && tens < 20 ? many : units === 1 ? one : units > 1 && units < 5 ? few : many}`;
};
const POSITIONS = ['позиция', 'позиции', 'позиций'] as const;

type MenuDish = Awaited<ReturnType<AiBatchService['dishes']>>[number];
type ImportState = { action: 'create' | 'price' | 'same'; problem: string | null; hint: string | null; was: string | null; twin: MenuDish | null; variants: { id: string; name: string; price: number }[] };

/**
 * Предложения EDU AI со многими строками: меню по фото, массовое изменение меню и несколько финансовых операций.
 * Модель только заполняет строки; сверку с текущим меню и запись делает сервер через штатные сервисы EDU POS.
 */
@Injectable()
export class AiBatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly menu: MenuEntryService,
    private readonly catalog: CatalogService,
    private readonly finance: FinanceService,
  ) {}

  assert(actor: AiActor, kind: BatchKind) {
    if (kind === 'finance_batch') { if (!aiCan(actor, 'financeWrite')) throw new ForbiddenException('У вас нет права изменять финансы'); }
    else if (!aiCan(actor, 'menuWrite')) throw new ForbiddenException('У вас нет права изменять меню');
  }

  clean(kind: BatchKind, input: unknown, previous: BatchPayload): BatchPayload {
    const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    if (kind === 'menu_import') return this.cleanImport(source, previous as MenuImportPayload);
    if (kind === 'menu_bulk') return this.cleanBulk(source, previous as MenuBulkPayload);
    return this.cleanFinance(source, previous as FinanceBatchPayload);
  }

  build(actor: AiActor, kind: BatchKind, payload: BatchPayload): Promise<Built> {
    if (kind === 'menu_import') return this.buildImport(actor, payload as MenuImportPayload);
    if (kind === 'menu_bulk') return this.buildBulk(actor, payload as MenuBulkPayload);
    return this.buildFinance(actor, payload as FinanceBatchPayload);
  }

  /** alive отмечает, что запись идёт: большая правка занимает больше времени, чем живёт блокировка предложения. */
  apply(actor: AiActor, proposalId: string, kind: BatchKind, payload: BatchPayload, alive: () => Promise<unknown>): Promise<Applied> {
    if (kind === 'menu_import') return this.applyImport(actor, proposalId, payload as MenuImportPayload, alive);
    if (kind === 'menu_bulk') return this.applyBulk(actor, payload as MenuBulkPayload, alive);
    return this.applyFinance(actor, payload as FinanceBatchPayload, alive);
  }

  // ---------- Меню целиком ----------

  async prepareImport(actor: AiActor, source: { pages: ReadMenuPage[]; attachmentIds?: string[]; fileNames?: string[]; total?: number; unread?: number[]; warnings?: string[] }): Promise<MenuImportPayload> {
    const menu = assembleMenu(source.pages);
    if (!menu.rows.length) throw new AiActionInputError('В меню нет ни одной позиции. Попроси пользователя прислать меню ещё раз.');
    const cafeId = actor.cafeId!;
    const [current, stations] = await Promise.all([this.categories(cafeId), this.stations(cafeId)]);
    const kitchen = stations[0]?.id ?? null;
    const bar = stations.find((station) => station.id === 'bar')?.id ?? kitchen;
    const categories: MenuImportCategory[] = [];
    const moved = new Map<string, string>();
    for (const category of menu.categories) {
      // Совпадение проверяется в обе стороны: «Пиццы» — это «Пицца», а «Горячие напитки» — не просто «Напитки».
      const same = current.find((item) => normName(item.name) === normName(category.name))
        ?? current.find((item) => nameScore(category.name, item.name) >= 66 && nameScore(item.name, category.name) >= 66);
      const taken = same && categories.find((item) => item.categoryId === same.id);
      if (taken) { moved.set(category.key, taken.key); continue; }
      categories.push({ key: category.key, name: same?.name ?? category.name, categoryId: same?.id ?? null, station: same ? null : category.drinks ? bar : kitchen });
    }
    const warnings = [...(source.warnings ?? [])];
    if (menu.merged) warnings.push(`Повторы сложены в одну позицию: ${menu.merged}.`);
    if (menu.dropped) warnings.push(`За один раз добавляется до ${MAX_IMPORT_ROWS} позиций. Не вошло: ${menu.dropped} — пришлите эту часть меню отдельно.`);
    if (menu.packaged.length) {
      warnings.push(`Похоже на готовые товары: ${list(menu.packaged)}. Если ведёте их остатки, поменяйте тип на «Товар» — тогда продавать их можно после первой поставки.`);
    }
    const payload: MenuImportPayload = {
      source: source.attachmentIds?.length ? 'file' : 'text', attachmentIds: source.attachmentIds ?? [], fileNames: source.fileNames ?? [],
      pages: source.total ?? source.pages.length, unreadPages: source.unread ?? [], categories,
      rows: menu.rows.map((row) => ({ ...row, categoryKey: moved.get(row.categoryKey) ?? row.categoryKey })), warnings,
    };
    // То, что уже есть в меню с той же ценой, заранее снято: менять там нечего.
    const state = this.importState(payload, await this.dishes(cafeId));
    for (const row of payload.rows) if (state.get(row.key)!.action === 'same') row.include = false;
    return payload;
  }

  private cleanImport(source: Record<string, unknown>, previous: MenuImportPayload): MenuImportPayload {
    const categories = new Map(previous.categories.map((item) => [item.key, item]));
    const nextCategories = (Array.isArray(source.categories) ? source.categories : previous.categories).slice(0, 100).flatMap((raw): MenuImportCategory[] => {
      const item = (raw ?? {}) as Partial<MenuImportCategory>;
      const before = typeof item.key === 'string' ? categories.get(item.key) : undefined;
      if (!before) return [];
      return [{ key: before.key, name: str(item.name ?? before.name, 60), categoryId: item.categoryId === undefined ? before.categoryId : str(item.categoryId, 160) || null,
        station: item.station === undefined ? before.station : str(item.station, 64) || null }];
    });
    const keys = new Set(nextCategories.map((item) => item.key));
    const rows = new Map(previous.rows.map((row) => [row.key, row]));
    return {
      ...previous, categories: nextCategories,
      rows: (Array.isArray(source.rows) ? source.rows : previous.rows).slice(0, MAX_IMPORT_ROWS).flatMap((raw): MenuImportRow[] => {
        const row = (raw ?? {}) as Partial<MenuImportRow>;
        const before = typeof row.key === 'string' ? rows.get(row.key) : undefined;
        if (!before) return [];
        const variants = Array.isArray(row.variants) ? row.variants.slice(0, 20).flatMap((entry) => {
          const known = before.variants.find((variant) => variant.key === entry?.key);
          return known ? [{ key: known.key, name: str(entry.name, 80), price: num(entry.price) }] : [];
        }) : before.variants;
        const next = { name: str(row.name ?? before.name, 120), price: row.price === undefined ? before.price : num(row.price), variants };
        const touched = next.name !== before.name || next.price !== before.price || JSON.stringify(variants) !== JSON.stringify(before.variants);
        return [{ key: before.key, categoryKey: typeof row.categoryKey === 'string' && keys.has(row.categoryKey) ? row.categoryKey : before.categoryKey, include: row.include === undefined ? before.include : row.include === true,
          type: row.type === 'goods' || row.type === 'dish' ? row.type : before.type, ...next, description: str(row.description ?? before.description, 300), page: before.page,
          // Поправил — значит, сверил с меню.
          unclear: before.unclear && !touched }];
      }),
    };
  }

  /** Что станет с каждой строкой: новая позиция, новая цена у существующей или ничего. */
  private importState(payload: MenuImportPayload, dishes: MenuDish[]): Map<string, ImportState> {
    const byName = new Map<string, MenuDish>();
    const byKey = new Map<string, MenuDish>();
    for (const dish of dishes) {
      if (!byName.has(normName(dish.name))) byName.set(normName(dish.name), dish);
      if (!byKey.has(nameKey(dish.name))) byKey.set(nameKey(dish.name), dish);
    }
    const categories = new Map(payload.categories.map((item) => [item.key, item.name]));
    const used = new Set<string>();
    return new Map(payload.rows.map((row) => {
      const name = normName(row.name);
      const twin = name ? byName.get(name) ?? null : null;
      const state: ImportState = { action: 'create', problem: null, hint: null, was: null, twin, variants: [] };
      const missing = row.variants.length ? row.variants.some((variant) => !variant.price) : !row.price;
      if (twin) {
        state.was = twin.variants.length ? twin.variants.map((variant) => `${variant.name} ${money(variant.price)}`).join(' / ') : money(twin.price);
        state.action = 'same';
        if (twin.isSet) state.hint = 'Это сет: его цена меняется в карточке';
        else if (!row.variants.length && !twin.variants.length) {
          if (row.price && row.price !== twin.price) state.action = 'price';
        } else {
          const pairs = row.variants.map((variant) => ({ variant, own: twin.variants.find((item) => normName(item.name) === normName(variant.name)) }));
          if (!pairs.length || pairs.some(({ own }) => !own)) state.hint = 'Уже есть в меню, но размеры другие — измените их в карточке';
          else {
            state.variants = twin.variants.map((item) => ({ ...item, price: pairs.find(({ own }) => own === item)?.variant.price || item.price }));
            if (state.variants.some((item, index) => item.price !== twin.variants[index].price)) state.action = 'price';
          }
        }
      } else {
        const similar = byKey.get(nameKey(row.name)) ?? byKey.get(nameKey(`${categories.get(row.categoryKey) ?? ''} ${row.name}`));
        if (similar) state.hint = `Похоже на «${similar.name}» из вашего меню`;
        if (!name) state.problem = 'Укажите название';
        else if (missing) state.problem = row.variants.length ? 'Укажите цену каждого размера' : 'Укажите цену';
        else if (new Set(row.variants.map((variant) => normName(variant.name))).size !== row.variants.length || row.variants.some((variant) => !normName(variant.name))) state.problem = 'Проверьте названия размеров';
        if (row.include && name) {
          if (used.has(name)) state.problem = 'Такое название уже есть выше';
          used.add(name);
        }
      }
      return [row.key, state] as const;
    }));
  }

  /** Категория строки сейчас: выбранная, одноимённая существующая или новая. */
  private resolveCategories(payload: MenuImportPayload, current: { id: string; name: string }[]) {
    return new Map(payload.categories.map((category) => [category.key, (category.categoryId ? current.find((item) => item.id === category.categoryId) : undefined)
      ?? current.find((item) => normName(item.name) === normName(category.name)) ?? null]));
  }

  private async buildImport(actor: AiActor, payload: MenuImportPayload): Promise<Built> {
    const cafeId = actor.cafeId!;
    const [dishes, current, stations, settings] = await Promise.all([this.dishes(cafeId), this.categories(cafeId), this.stations(cafeId),
      this.prisma.settings.findFirst({ where: { cafeId }, select: { allowNegativeIngredientStock: true } })]);
    const state = this.importState(payload, dishes);
    const resolved = this.resolveCategories(payload, current);
    const chosen = payload.rows.filter((row) => row.include && state.get(row.key)!.action !== 'same');
    const creating = chosen.filter((row) => state.get(row.key)!.action === 'create');
    const problems: string[] = [];
    const broken = (test: (problem: string) => boolean) => chosen.filter((row) => { const problem = state.get(row.key)!.problem; return !!problem && test(problem); });
    const priceless = broken((problem) => problem.startsWith('Укажите цену'));
    if (priceless.length) problems.push(`Нет цены — ${plural(priceless.length, ...POSITIONS)}: ${list(priceless.map((row) => row.name))}. Впишите цену или снимите отметку.`);
    const repeated = broken((problem) => problem.startsWith('Такое название'));
    if (repeated.length) problems.push(`Название повторяется: ${list(repeated.map((row) => row.name))}. Уточните его или снимите отметку.`);
    const other = broken((problem) => !problem.startsWith('Укажите цену') && !problem.startsWith('Такое название'));
    if (other.length) problems.push(`Проверьте отмеченные строки: ${plural(other.length, ...POSITIONS)}.`);
    const nameless = payload.categories.filter((category) => !category.name.trim() && !resolved.get(category.key) && creating.some((row) => row.categoryKey === category.key));
    if (nameless.length) problems.push('Укажите название категории');
    if (!chosen.length) problems.push(payload.rows.every((row) => state.get(row.key)!.action === 'same') ? 'Все эти позиции уже есть в меню с такими же ценами' : 'Отметьте хотя бы одну позицию');
    const goods = creating.filter((row) => row.type === 'goods');
    const notes = [...payload.warnings];
    const unclear = chosen.filter((row) => row.unclear);
    if (unclear.length) notes.unshift(`Прочитано неуверенно — ${plural(unclear.length, ...POSITIONS)}: сверьте их с меню.`);
    if (goods.length && !settings?.allowNegativeIngredientStock) notes.push(`Товары нельзя продать, пока их нет на складе: ${list(goods.map((row) => row.name))}. Примите их поставкой.`);
    const updates = chosen.length - creating.length;
    const fresh = payload.categories.filter((category) => !resolved.get(category.key) && creating.some((row) => row.categoryKey === category.key));
    return {
      title: `Меню: ${[creating.length && `${plural(creating.length, 'новая позиция', 'новые позиции', 'новых позиций')}`, updates && `${plural(updates, 'новая цена', 'новые цены', 'новых цен')}`].filter(Boolean).join(', ') || plural(payload.rows.length, ...POSITIONS)}`,
      preview: {
        rows: payload.rows.map((row) => { const { action, problem, hint, was } = state.get(row.key)!; return { key: row.key, action, problem, hint, was }; }),
        categories: payload.categories.map((category) => ({ key: category.key, isNew: !resolved.get(category.key), name: resolved.get(category.key)?.name ?? category.name })),
        counts: { create: creating.length, price: updates, same: payload.rows.filter((row) => state.get(row.key)!.action === 'same').length, categories: fresh.length },
        problems, notes, creates: [], estimated: false,
        options: { categories: current, stations },
      },
      basis: { rows: chosen.map((row) => { const { action, twin } = state.get(row.key)!; return [row.key, action, twin && [twin.id, twin.price, twin.variants.map((variant) => [variant.id, variant.price])]]; }),
        categories: payload.categories.map((category) => [category.key, resolved.get(category.key)?.id ?? null]) },
    };
  }

  private async applyImport(actor: AiActor, proposalId: string, payload: MenuImportPayload, alive: () => Promise<unknown>): Promise<Applied> {
    const cafeId = actor.cafeId!;
    const editor = { id: actor.id, name: actor.name, role: actor.role };
    const [dishes, current, last] = await Promise.all([this.dishes(cafeId), this.categories(cafeId),
      this.prisma.category.aggregate({ where: { cafeId, archivedAt: null }, _max: { sortOrder: true } })]);
    const state = this.importState(payload, dishes);
    const resolved = this.resolveCategories(payload, current);
    const chosen = payload.rows.filter((row) => row.include && state.get(row.key)!.action !== 'same');
    const creating = chosen.filter((row) => state.get(row.key)!.action === 'create');

    // Категории — по порядку меню, после уже существующих.
    const categoryIds = new Map<string, string>();
    const made = new Map<string, string>();
    let order = last._max.sortOrder ?? 0;
    for (const category of payload.categories) {
      const name = category.name.trim();
      const existing = resolved.get(category.key)?.id ?? made.get(normName(name));
      if (existing) { categoryIds.set(category.key, existing); continue; }
      if (!creating.some((row) => row.categoryKey === category.key)) continue;
      const saved = await this.catalog.createCategory({ name, sortOrder: ++order, ...(category.station ? { prepStation: category.station } : {}) }, editor);
      categoryIds.set(category.key, saved.id);
      made.set(normName(name), saved.id);
    }

    const entries = creating.map((row): MenuEntryDto => ({
      catalogKind: row.type === 'goods' ? 'goods' : 'recipe', requestKey: `ai-${proposalId}-${row.key}`,
      dish: { name: row.name, categoryId: categoryIds.get(row.categoryKey)!, ...(row.description ? { description: row.description } : {}),
        ...(row.variants.length ? { variants: row.variants.map((variant) => ({ name: variant.name, price: variant.price! })) } : { price: row.price! }) } as MenuEntryDto['dish'],
    }));
    const ids: string[] = [];
    for (let at = 0; at < entries.length; at += CREATE_CHUNK) {
      ids.push(...(await this.menu.createMany(entries.slice(at, at + CREATE_CHUNK), editor)).map((entry) => entry.id));
      await alive();
    }
    if (ids.length) {
      // Порядок позиций в разделе — как в меню, а не по алфавиту.
      await this.prisma.$executeRaw`UPDATE dishes AS d SET sort_order = v.ord FROM unnest(${ids}::text[], ${ids.map((_, index) => index + 1)}::int[]) AS v(id, ord) WHERE d.id = v.id AND d.cafe_id = ${cafeId}`;
    }
    const updating = chosen.filter((row) => state.get(row.key)!.action === 'price');
    for (const [index, row] of updating.entries()) {
      const { twin, variants } = state.get(row.key)!;
      await this.catalog.updateDish(twin!.id, variants.length ? { price: Math.min(...variants.map((variant) => variant.price)), variants } : { price: row.price! }, editor);
      if (index % 20 === 19) await alive();
    }
    const said = [ids.length && `добавлено ${plural(ids.length, ...POSITIONS)}`, made.size && `создано ${plural(made.size, 'категория', 'категории', 'категорий')}`,
      updating.length && `обновлено ${plural(updating.length, 'цена', 'цены', 'цен')}`].filter(Boolean).join(', ');
    const dishesMade = creating.some((row) => row.type === 'dish');
    return {
      entity: { type: 'menu', id: ids[0] ?? updating.map((row) => state.get(row.key)!.twin!.id)[0] ?? '' }, message: `Меню сохранено: ${said}.`,
      links: [{ label: 'Открыть меню', href: '?section=menu&view=recipes' }],
      next: [...(dishesMade && aiCan(actor, 'recipeWrite') ? ['Составь техкарты для блюд, у которых их ещё нет'] : []),
        ...(creating.some((row) => !row.description) ? ['Напиши описания для блюд, у которых их нет'] : [])],
    };
  }

  // ---------- Массовое изменение меню ----------

  async prepareBulk(actor: AiActor, args: Record<string, unknown>): Promise<MenuBulkPayload> {
    const cafeId = actor.cafeId!;
    const fail = (message: string): never => { throw new AiActionInputError(message); };
    const ids = (value: unknown) => (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === 'string' && !!id);
    const [dishes, categories] = await Promise.all([this.dishes(cafeId), this.categories(cafeId)]);
    const byId = new Map(dishes.map((dish) => [dish.id, dish]));
    const items = (Array.isArray(args.items) ? args.items : []).filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
    const unknown = [...ids(args.dishIds), ...ids(args.exceptDishIds), ...items.map((item) => String(item.dishId ?? ''))].find((id) => !byId.has(id));
    if (unknown !== undefined) return fail(`Позиции с id «${unknown.slice(0, 60)}» в меню нет. Возьми id из search_catalog или query_data (menu) и не придумывай их.`);
    const foreign = [...ids(args.categoryIds), ...(typeof args.categoryId === 'string' && args.categoryId ? [args.categoryId] : []),
      ...items.flatMap((item) => typeof item.categoryId === 'string' && item.categoryId ? [item.categoryId] : [])].find((id) => !categories.some((category) => category.id === id));
    if (foreign !== undefined) return fail(`Категории с id «${foreign.slice(0, 60)}» нет. Найди её через search_catalog.`);

    const rule = (args.price && typeof args.price === 'object' ? args.price : null) as { mode?: unknown; value?: unknown; roundTo?: unknown } | null;
    const value = signed(rule?.value);
    if (rule && (value == null || !['percent', 'amount', 'set'].includes(String(rule.mode)))) return fail('Не указано, на сколько менять цены. Спроси у пользователя.');
    const roundTo = Math.max(0.01, num(rule?.roundTo, 1000) || 1);
    const priced = (price: number) => {
      const next = rule!.mode === 'percent' ? price * (1 + value! / 100) : rule!.mode === 'amount' ? price + value! : value!;
      return Math.max(0, Math.round(Math.round((next + Number.EPSILON) / roundTo) * roundTo * 100) / 100);
    };
    const wanted = new Set(ids(args.dishIds)), inside = new Set(ids(args.categoryIds)), except = new Set(ids(args.exceptDishIds));
    const common = !!rule || typeof args.inStopList === 'boolean' || typeof args.hidden === 'boolean' || (typeof args.categoryId === 'string' && !!args.categoryId);
    const scope = common ? dishes.filter((dish) => !except.has(dish.id) && (args.allMenu === true || wanted.has(dish.id) || inside.has(dish.categoryId))) : [];
    if (common && !scope.length && !items.length) return fail('Не выбрано ни одной позиции. Укажи dishIds, categoryIds или allMenu.');
    const rows = new Map<string, MenuBulkRow>();
    const rowFor = (dish: MenuDish) => {
      let row = rows.get(dish.id);
      if (!row) { row = { key: randomUUID(), dishId: dish.id, include: true, name: null, price: null, variants: [], description: null, categoryId: null, inStopList: null, hidden: null }; rows.set(dish.id, row); }
      return row;
    };
    for (const dish of scope) {
      const row = rowFor(dish);
      if (rule) {
        if (!dish.variants.length) row.price = priced(dish.price);
        // Одна цена на все размеры почти наверняка ошибка: такие позиции пользователь заполняет сам.
        else if (rule.mode === 'set') { row.variants = dish.variants.map(({ id, price }) => ({ id, price })); row.include = false; }
        else row.variants = dish.variants.map(({ id, price }) => ({ id, price: priced(price) }));
      }
      if (typeof args.inStopList === 'boolean') row.inStopList = args.inStopList;
      if (typeof args.hidden === 'boolean') row.hidden = args.hidden;
      if (typeof args.categoryId === 'string' && args.categoryId) row.categoryId = args.categoryId;
    }
    for (const item of items) {
      const dish = byId.get(String(item.dishId))!;
      const row = rowFor(dish);
      row.include = true;
      if (typeof item.name === 'string' && item.name.trim()) row.name = str(item.name, 120);
      if (typeof item.description === 'string') row.description = str(item.description, 300);
      if (typeof item.categoryId === 'string' && item.categoryId) row.categoryId = item.categoryId;
      const price = num(item.price);
      if (price != null) {
        if (dish.variants.length) { row.variants = dish.variants.map(({ id, price: own }) => ({ id, price: own })); row.price = null; }
        else row.price = price;
      }
    }
    if (rows.size > MAX_IMPORT_ROWS) return fail(`За один раз можно изменить до ${MAX_IMPORT_ROWS} позиций. Предложи пользователю разбить по категориям.`);
    const changed = [...rows.values()].filter((row) => this.bulkChanges(row, byId.get(row.dishId)!, categories).length > 0 || !row.include);
    if (!changed.length) return fail('Менять нечего: у этих позиций всё уже так.');
    return { summary: str(args.summary, 120) || 'Изменения в меню', rows: changed, estimated: args.estimated === true };
  }

  private cleanBulk(source: Record<string, unknown>, previous: MenuBulkPayload): MenuBulkPayload {
    const known = new Map(previous.rows.map((row) => [row.key, row]));
    return { ...previous, rows: (Array.isArray(source.rows) ? source.rows : previous.rows).slice(0, MAX_IMPORT_ROWS).flatMap((raw): MenuBulkRow[] => {
      const row = (raw ?? {}) as Partial<MenuBulkRow>;
      const before = typeof row.key === 'string' ? known.get(row.key) : undefined;
      if (!before) return [];
      return [{ ...before, include: row.include === undefined ? before.include : row.include === true,
        // Поля, которых не было в предложении, правкой не добавляются.
        name: before.name === null || row.name === undefined ? before.name : str(row.name, 120), price: before.price === null || row.price === undefined ? before.price : num(row.price) ?? 0,
        description: before.description === null || row.description === undefined ? before.description : str(row.description, 300),
        variants: before.variants.map((variant) => { const next = Array.isArray(row.variants) ? row.variants.find((item) => item?.id === variant.id) : undefined; return next ? { id: variant.id, price: num(next.price) } : variant; }),
        categoryId: before.categoryId === null || row.categoryId === undefined ? before.categoryId : str(row.categoryId, 160) || before.categoryId }];
    }) };
  }

  private bulkChanges(row: MenuBulkRow, dish: MenuDish, categories: { id: string }[]) {
    return [
      row.name !== null && row.name !== dish.name && 'name',
      ((row.price !== null && !dish.variants.length && row.price !== dish.price)
        || row.variants.some((variant) => { const own = dish.variants.find((item) => item.id === variant.id); return !!own && variant.price !== own.price; })) && 'price',
      row.description !== null && row.description !== dish.description && 'description',
      row.categoryId !== null && row.categoryId !== dish.categoryId && categories.some((category) => category.id === row.categoryId) && 'category',
      row.inStopList !== null && row.inStopList !== !dish.isAvailable && 'stopList',
      row.hidden !== null && row.hidden !== !dish.isActive && 'hidden',
    ].filter((change): change is 'name' => !!change) as ('name' | 'price' | 'description' | 'category' | 'stopList' | 'hidden')[];
  }

  private async buildBulk(actor: AiActor, payload: MenuBulkPayload): Promise<Built> {
    const cafeId = actor.cafeId!;
    const [dishes, categories] = await Promise.all([this.dishes(cafeId), this.categories(cafeId)]);
    const byId = new Map(dishes.map((dish) => [dish.id, dish]));
    const category = new Map(categories.map((item) => [item.id, item.name]));
    const names = new Map(dishes.map((dish) => [normName(dish.name), dish.id]));
    const taken = new Set<string>();
    const rows = payload.rows.map((row) => {
      const dish = byId.get(row.dishId);
      if (!dish) return { key: row.key, missing: true, name: 'Позиция удалена', category: '', price: null, description: '', inStopList: false, hidden: false, variants: [], changes: [] as string[], problem: 'Позиции уже нет в меню' };
      const changes = this.bulkChanges(row, dish, categories);
      let problem: string | null = null;
      if (changes.includes('price') && (dish.variants.length ? row.variants.some((variant) => !variant.price) : !row.price)) problem = 'Укажите цену больше нуля';
      if (row.name !== null && !row.name) problem = 'Укажите название';
      else if (changes.includes('name')) {
        const owner = names.get(normName(row.name!));
        if ((owner && owner !== dish.id) || taken.has(normName(row.name!))) problem = 'Такое название уже есть в меню';
        taken.add(normName(row.name!));
      }
      return { key: row.key, missing: false, name: dish.name, category: category.get(dish.categoryId) ?? '', price: dish.variants.length ? null : dish.price, description: dish.description,
        inStopList: !dish.isAvailable, hidden: !dish.isActive, variants: dish.variants, changes, problem };
    });
    const chosen = rows.filter((row, index) => payload.rows[index].include);
    const effective = chosen.filter((row) => row.changes.length || row.missing);
    const broken = effective.filter((row) => row.problem);
    const problems = broken.length ? [`Проверьте отмеченные строки: ${list(broken.map((row) => row.name))}.`] : !effective.length ? [chosen.length ? 'Изменений нет: всё уже так' : 'Отметьте хотя бы одну позицию'] : [];
    const manual = payload.rows.filter((row, index) => !row.include && row.variants.length > 0 && !rows[index].changes.length).map((row) => byId.get(row.dishId)?.name ?? '').filter(Boolean);
    return {
      title: `${payload.summary}: ${plural(effective.length, ...POSITIONS)}`,
      preview: { summary: payload.summary, rows, count: effective.length, problems, notes: manual.length ? [`Несколько размеров — впишите цены сами: ${list(manual)}.`] : [], creates: [], estimated: payload.estimated, options: { categories } },
      basis: { dishes: payload.rows.map((row) => { const dish = byId.get(row.dishId); return [row.dishId, dish ? [dish.name, dish.price, dish.categoryId, dish.description, dish.isAvailable, dish.isActive, dish.variants.map((variant) => [variant.id, variant.price])] : null]; }) },
    };
  }

  private async applyBulk(actor: AiActor, payload: MenuBulkPayload, alive: () => Promise<unknown>): Promise<Applied> {
    const cafeId = actor.cafeId!;
    const editor = { id: actor.id, name: actor.name, role: actor.role };
    const [dishes, categories] = await Promise.all([this.dishes(cafeId), this.categories(cafeId)]);
    const byId = new Map(dishes.map((dish) => [dish.id, dish]));
    let done = 0;
    for (const row of payload.rows) {
      const dish = row.include ? byId.get(row.dishId) : undefined;
      if (!dish) continue;
      const changes = this.bulkChanges(row, dish, categories);
      if (!changes.length) continue;
      const variants = dish.variants.map(({ id, name, price }) => ({ id, name, price: row.variants.find((variant) => variant.id === id)?.price ?? price }));
      await this.catalog.updateDish(dish.id, {
        ...(changes.includes('name') ? { name: row.name! } : {}), ...(changes.includes('description') ? { description: row.description! } : {}),
        ...(changes.includes('price') ? dish.variants.length ? { price: Math.min(...variants.map((variant) => variant.price)), variants } : { price: row.price! } : {}),
        ...(changes.includes('category') ? { categoryId: row.categoryId! } : {}), ...(changes.includes('stopList') ? { isAvailable: !row.inStopList } : {}), ...(changes.includes('hidden') ? { isActive: !row.hidden } : {}),
      } as Parameters<CatalogService['updateDish']>[1], editor);
      if (++done % 20 === 0) await alive();
    }
    return { entity: { type: 'menu', id: payload.rows.find((row) => row.include)?.dishId ?? '' }, message: `Готово: изменено ${plural(done, ...POSITIONS)}.`, links: [{ label: 'Открыть меню', href: '?section=menu&view=recipes' }] };
  }

  // ---------- Несколько финансовых операций ----------

  async prepareFinance(actor: AiActor, args: Record<string, unknown>, fileNames: string[] = []): Promise<FinanceBatchPayload> {
    const cafeId = actor.cafeId!;
    const raw = (Array.isArray(args.rows) ? args.rows : []).filter((row): row is Record<string, unknown> => !!row && typeof row === 'object');
    if (!raw.length) throw new AiActionInputError('Нет ни одной операции. Перечисли их в rows.');
    if (raw.length > MAX_FINANCE_ROWS) throw new AiActionInputError(`За один раз — до ${MAX_FINANCE_ROWS} операций. Подготовь первую часть и предложи продолжить.`);
    const [accounts, categories, habits] = await Promise.all([this.accounts(cafeId), this.financeCategories(cafeId), this.habits(cafeId)]);
    const best = <T extends { name: string }>(rows: T[], name: string) => name ? rows.map((row) => ({ row, score: nameScore(name, row.name) })).sort((a, b) => b.score - a.score).find(({ score }) => score >= 66)?.row : undefined;
    const account = best(accounts, str(args.accountName, 120)) ?? accounts.find((item) => item.isDefault) ?? accounts[0];
    const payload: FinanceBatchPayload = {
      accountId: account?.id ?? null, fileNames,
      rows: raw.map((row): FinanceBatchRow => {
        const kind = row.kind === 'income' ? 'income' : 'expense';
        const note = str(row.note, 500);
        const own = categories.filter((category) => category.kind === kind || category.kind === 'both');
        // Категорию, которую в прошлый раз поставил человек, помощник повторяет: она важнее догадки модели.
        const usual = own.find((category) => category.id === habits.get(`${kind}:${normName(note)}`));
        return { key: randomUUID(), include: true, kind, amount: num(row.amount, 9_999_999_999), date: day(row.date), categoryId: (usual ?? best(own, str(row.categoryName, 120)))?.id ?? null, note };
      }),
    };
    const repeated = await this.repeated(cafeId, payload);
    for (const row of payload.rows) if (repeated.has(row.key)) row.include = false;
    return payload;
  }

  private cleanFinance(source: Record<string, unknown>, previous: FinanceBatchPayload): FinanceBatchPayload {
    const known = new Map(previous.rows.map((row) => [row.key, row]));
    return { ...previous, accountId: source.accountId === undefined ? previous.accountId : str(source.accountId, 120) || null,
      rows: (Array.isArray(source.rows) ? source.rows : previous.rows).slice(0, MAX_FINANCE_ROWS).flatMap((raw): FinanceBatchRow[] => {
        const row = (raw ?? {}) as Partial<FinanceBatchRow>;
        const before = typeof row.key === 'string' ? known.get(row.key) : undefined;
        if (!before) return [];
        return [{ key: before.key, include: row.include === undefined ? before.include : row.include === true, kind: row.kind === 'income' || row.kind === 'expense' ? row.kind : before.kind,
          amount: row.amount === undefined ? before.amount : num(row.amount, 9_999_999_999), date: row.date === undefined ? before.date : day(row.date),
          categoryId: row.categoryId === undefined ? before.categoryId : str(row.categoryId, 120) || null, note: str(row.note ?? before.note, 500) }];
      }) };
  }

  private async buildFinance(actor: AiActor, payload: FinanceBatchPayload): Promise<Built> {
    const cafeId = actor.cafeId!;
    const [accounts, categories, repeated] = await Promise.all([this.accounts(cafeId), this.financeCategories(cafeId), this.repeated(cafeId, payload)]);
    const rows = payload.rows.map((row) => {
      const own = row.categoryId ? categories.find((category) => category.id === row.categoryId) : null;
      const problem = !row.amount ? 'Укажите сумму' : row.date && row.date > today() ? 'Дата ещё не наступила' : own === undefined || (own && own.kind !== 'both' && own.kind !== row.kind) ? 'Выберите категорию из списка' : null;
      return { key: row.key, problem, repeated: repeated.has(row.key) };
    });
    const chosen = payload.rows.filter((row) => row.include);
    const broken = chosen.filter((row) => rows.find((item) => item.key === row.key)!.problem);
    const problems: string[] = [];
    if (!accounts.length) problems.push('В разделе «Финансы» ещё нет счетов');
    else if (!accounts.some((account) => account.id === payload.accountId)) problems.push('Выберите счёт');
    if (!chosen.length) problems.push('Отметьте хотя бы одну операцию');
    if (broken.length) problems.push(`Проверьте отмеченные строки: ${broken.length}.`);
    const sum = (kind: string) => Math.round(chosen.filter((row) => row.kind === kind).reduce((total, row) => total + (row.amount ?? 0), 0) * 100) / 100;
    const again = payload.rows.filter((row) => repeated.has(row.key)).length;
    const blank = chosen.filter((row) => !row.categoryId).length;
    return {
      title: `Финансы: ${plural(chosen.length, 'операция', 'операции', 'операций')}`,
      preview: { rows, count: chosen.length, income: sum('income'), expense: sum('expense'), problems,
        notes: [...(again ? [`Похоже, уже записано: ${plural(again, 'операция', 'операции', 'операций')} — такая же сумма в тот же день. Отметка снята.`] : []), ...(blank ? [`Без категории: ${plural(blank, 'операция', 'операции', 'операций')}.`] : [])],
        creates: [], estimated: false, options: { accounts, categories } },
      basis: { accounts: accounts.map((account) => account.id).sort() },
    };
  }

  private async applyFinance(actor: AiActor, payload: FinanceBatchPayload, alive: () => Promise<unknown>): Promise<Applied> {
    const account = (await this.accounts(actor.cafeId!)).find((item) => item.id === payload.accountId)!;
    const chosen = payload.rows.filter((row) => row.include).sort((a, b) => (a.date ?? today()).localeCompare(b.date ?? today()));
    let first = '';
    for (const [index, row] of chosen.entries()) {
      const past = row.date && row.date < today() ? row.date : null;
      const entry = await this.finance.post(actor as unknown as AuthUser, {
        requestKey: row.key, kind: row.kind, accountId: account.id, amount: row.amount!, ...(row.categoryId ? { categoryId: row.categoryId } : {}), ...(row.note ? { note: row.note } : {}),
        // Безналичный счёт — днём из выписки. В кассе деньги движутся в текущую смену, прошлой датой там только учёт.
        ...(row.date ? { dealDate: row.date } : {}), ...(past && account.type !== 'cash' ? { occurredAt: past } : {}),
      } as Parameters<FinanceService['post']>[1]);
      first ||= entry.id;
      if (index % 20 === 19) await alive();
    }
    return { entity: { type: 'finance_entry', id: first }, message: `Записано: ${plural(chosen.length, 'операция', 'операции', 'операций')}, счёт «${account.name}».`, links: [{ label: 'Открыть финансы', href: '?section=finance' }] };
  }

  /** Операции, которые, похоже, уже есть: тот же счёт, день и сумма. Собственные записи этого предложения не считаются. */
  private async repeated(cafeId: string, payload: FinanceBatchPayload): Promise<Set<string>> {
    const dates = payload.rows.flatMap((row) => row.date ? [row.date] : []).sort();
    if (!payload.accountId || !dates.length) return new Set();
    const from = new Date(`${dates[0]}T00:00:00+06:00`), to = new Date(Date.parse(`${dates[dates.length - 1]}T00:00:00+06:00`) + 24 * 60 * 60 * 1000);
    const entries = await this.prisma.financeEntry.findMany({
      where: { cafeId, accountId: payload.accountId, OR: [{ occurredAt: { gte: from, lt: to } }, { dealDate: { gte: new Date(`${dates[0]}T00:00:00Z`), lte: new Date(`${dates[dates.length - 1]}T00:00:00Z`) } }] },
      select: { sourceKey: true, amount: true, occurredAt: true, dealDate: true }, take: 5000,
    });
    const own = new Set(payload.rows.map((row) => `manual:${row.key}`));
    const pool = entries.filter((entry) => !entry.sourceKey || !own.has(entry.sourceKey)).map((entry) => `${entry.dealDate ? entry.dealDate.toISOString().slice(0, 10) : new Date(entry.occurredAt.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10)}|${Number(entry.amount)}`);
    return new Set(payload.rows.filter((row) => {
      if (!row.date || !row.amount) return false;
      // Каждая записанная операция объясняет одну строку: два одинаковых платежа за день остаются двумя.
      const at = pool.indexOf(`${row.date}|${row.kind === 'income' ? row.amount : -row.amount}`);
      if (at >= 0) pool.splice(at, 1);
      return at >= 0;
    }).map((row) => row.key));
  }

  /** Какую категорию в этом заведении обычно ставят операции с таким комментарием. */
  private async habits(cafeId: string) {
    const entries = await this.prisma.financeEntry.findMany({ where: { cafeId, categoryId: { not: null }, note: { not: null }, kind: { in: ['income', 'expense'] } },
      select: { kind: true, note: true, categoryId: true }, orderBy: { occurredAt: 'desc' }, take: 1000 });
    const usual = new Map<string, string>();
    for (const entry of entries) { const note = normName(entry.note!); if (note && !usual.has(`${entry.kind}:${note}`)) usual.set(`${entry.kind}:${note}`, entry.categoryId!); }
    return usual;
  }

  // ---------- Данные заведения ----------

  private async dishes(cafeId: string) {
    const rows = await this.prisma.dish.findMany({ where: { cafeId, archivedAt: null }, orderBy: [{ category: { sortOrder: 'asc' } }, { category: { name: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, price: true, description: true, categoryId: true, isSet: true, isAvailable: true, isActive: true, variants: { select: { id: true, name: true, price: true }, orderBy: { sortOrder: 'asc' } } } });
    return rows.map((dish) => ({ ...dish, price: Number(dish.price), description: dish.description ?? '', variants: dish.variants.map((variant) => ({ ...variant, price: Number(variant.price) })) }));
  }
  private categories(cafeId: string) {
    return this.prisma.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }
  private async stations(cafeId: string) {
    const records = await this.prisma.preparationStation.findMany({ where: { cafeId }, select: { id: true, name: true, isActive: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    return stationCatalog(records, cafeId).filter((station) => station.isActive).map(({ id, name }) => ({ id, name }));
  }
  private accounts(cafeId: string) {
    return this.prisma.financeAccount.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true, type: true, isDefault: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  }
  private financeCategories(cafeId: string) {
    return this.prisma.financeCategory.findMany({ where: { cafeId }, select: { id: true, name: true, kind: true }, orderBy: { name: 'asc' } });
  }
}
