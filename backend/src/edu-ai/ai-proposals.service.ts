import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { MAIN_SCREEN } from '../admin/main-menu-category';
import { MenuEntryService } from '../admin/menu-entry.service';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { IngredientsService } from '../warehouse/ingredients.service';
import { WarehousePackagesService } from '../warehouse/packages';
import { PreparationProductionService } from '../warehouse/preparation-production';
import { RecipesService } from '../warehouse/recipes.service';
import { baseUnitForType, fromBase, normalizeUnit, toBase, unitLabel, unitType, type UnitCode } from '../warehouse/units';
import { aiCan, aiSeesCosts, type AiActor } from './ai-access';
import { AiActionInputError, AiActionsService } from './ai-actions.service';
import { AiBatchService, plural } from './ai-batch.service';
import { AiInvoiceService } from './ai-invoice.service';
import { normName } from './ai-text';
import type {
  ActionName, ActionPayload, AiLink, BatchKind, BatchPayload, CompositionRow, InvoicePayload, MenuItemPayload, ProposalKind, ProposalPayload,
  RecipeBatchEntry, RecipeBatchPayload, RecipeChangePayload, StockItemPayload,
} from './ai-types';

const UNITS: UnitCode[] = ['g', 'kg', 'ml', 'l', 'pcs'];
const isUnit = (value: unknown): value is UnitCode => typeof value === 'string' && (UNITS as string[]).includes(value);
const num = (value: unknown, max = 1e9): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
/** До тысячной грамма: 12,5 г в килограммах — это 0,0125, и терять знаки нельзя. */
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const BATCH_KINDS: ProposalKind[] = ['menu_import', 'menu_bulk', 'finance_batch'];
const isBatch = (kind: ProposalKind): kind is BatchKind => BATCH_KINDS.includes(kind);
const MAX_NEW_RECIPES = 20;
const MAX_SWAPS = 40;
/** Расчёт нескольких техкарт: по четыре одновременно, чтобы не занять все соединения с базой. */
async function inParallel<T, R>(items: T[], work: (item: T) => Promise<R>, width = 4): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) { const at = next++; results[at] = await work(items[at]); }
  }));
  return results;
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
/** JSONB не хранит порядок ключей, поэтому версии исходных карточек сравниваются в каноничном виде. */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
/** Единица учёта новой карточки по единице строки: граммы учитываем в кг, миллилитры — в литрах. */
const stockUnit = (unit: UnitCode): UnitCode => unitType(unit) === 'mass' ? 'kg' : unitType(unit) === 'volume' ? 'l' : 'pcs';
/** Блокировка «сохраняется» старше этого срока считается оборванной: подтверждение можно повторить. */
const APPLY_TIMEOUT_MS = 2 * 60 * 1000;

/** Модель передала данные, с которыми предложение собрать нельзя. Текст возвращается модели, чтобы она исправилась. */
export class AiToolInputError extends Error {}

export interface ProposalView {
  id: string; conversationId: string; kind: ProposalKind; status: string; title: string;
  payload: unknown; preview: unknown; result: unknown; error: string | null; createdAt: Date; appliedAt: Date | null;
}
type PreviewRow = {
  key: string; ingredientId: string | null; name: string; isNew: boolean; unit: UnitCode; unitLabel: string; gross: number; net: number | null;
  lineCost: number | null; problem: string | null; estimated: boolean;
  change?: 'added' | 'changed' | 'removed' | 'same'; before?: { gross: number; net: number | null; unit: UnitCode; unitLabel: string } | null;
};
type Built = { title: string; preview: Record<string, unknown>; basis: Record<string, unknown> };
type RawItem = { ingredientId?: unknown; newIngredientName?: unknown; gross?: unknown; net?: unknown; unit?: unknown };

/**
 * Предложения EDU AI: всё, что меняет данные заведения, сначала сохраняется здесь как черновик изменения.
 * В карточки и документы оно попадает только после «Подтвердить» — через штатные сервисы EDU POS,
 * с проверкой владельца, прав и актуальности исходных данных.
 */
@Injectable()
export class AiProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recipes: RecipesService,
    private readonly menu: MenuEntryService,
    private readonly ingredients: IngredientsService,
    private readonly packages: WarehousePackagesService,
    private readonly preparations: PreparationProductionService,
    private readonly invoices: AiInvoiceService,
    private readonly actions: AiActionsService,
    private readonly batch: AiBatchService,
    private readonly audit: AuditService,
  ) {}

  private view(row: { id: string; conversationId: string; kind: string; status: string; title: string; payload: unknown; preview: unknown; result: unknown;
    error: string | null; createdAt: Date; appliedAt: Date | null }): ProposalView {
    return { id: row.id, conversationId: row.conversationId, kind: row.kind as ProposalKind, status: row.status, title: row.title, payload: row.payload,
      preview: row.preview, result: row.result, error: row.error, createdAt: row.createdAt, appliedAt: row.appliedAt };
  }

  /** Предложение видит только его автор и только в своём заведении. */
  private async own(actor: AiActor, id: string) {
    const row = await this.prisma.aiProposal.findFirst({ where: { id, cafeId: actor.cafeId!, userId: actor.id } });
    if (!row) throw new NotFoundException('Предложение не найдено');
    return row;
  }

  async get(actor: AiActor, id: string) { return this.view(await this.own(actor, id)); }

  async listForConversation(actor: AiActor, conversationId: string) {
    const rows = await this.prisma.aiProposal.findMany({ where: { conversationId, cafeId: actor.cafeId!, userId: actor.id }, orderBy: { createdAt: 'asc' } });
    return rows.map((row) => this.view(row));
  }

  // ---------- Подготовка из вызова модели ----------

  async proposeMenuItem(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    this.assert(actor, 'menu_item', { hasItems: Array.isArray(args.items) && args.items.length > 0 });
    const kind = args.kind === 'goods' ? 'goods' : 'dish';
    const payload: MenuItemPayload = {
      kind, name: text(args.name, 120), categoryId: typeof args.categoryId === 'string' && args.categoryId ? args.categoryId : null,
      price: num(args.price, 99_999_999), description: text(args.description, 300),
      items: kind === 'goods' ? [] : await this.rowsFromModel(actor, args.items),
      outputQuantity: num(args.outputQuantity), outputUnit: isUnit(args.outputUnit) ? args.outputUnit : null,
      instructions: text(args.instructions, 12000), estimated: args.estimated === true,
    };
    if (!payload.name) throw new AiToolInputError('Не указано название позиции. Спроси его у пользователя.');
    return this.create(actor, where, 'menu_item', payload);
  }

  async proposeRecipeChange(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    this.assert(actor, 'recipe_change', {});
    const dishId = text(args.dishId, 160);
    const current = await this.currentRecipe(actor, dishId).catch(() => null);
    if (!current) throw new AiToolInputError('Блюдо с таким dishId не найдено. Найди его через search_catalog.');
    if (!current.editable) throw new AiToolInputError('У этой позиции нет редактируемой техкарты: это товар, сет или позиция со складским выпуском.');
    const items = current.rows.map((row) => ({ ...row }));
    const touched: string[] = [];
    const changes = Array.isArray(args.changes) ? args.changes as Record<string, unknown>[] : [];
    if (!changes.length && args.outputQuantity == null && args.instructions == null) throw new AiToolInputError('Не указано ни одного изменения.');
    for (const change of changes) {
      const [row] = await this.rowsFromModel(actor, [change], change.action === 'remove');
      const at = items.findIndex((item) => row.ingredientId ? item.ingredientId === row.ingredientId : normName(item.name) === normName(row.name));
      if (change.action === 'remove') {
        if (at < 0) throw new AiToolInputError(`В техкарте нет ингредиента «${row.name}».`);
        items.splice(at, 1);
      } else if (at >= 0) {
        items[at] = { ...items[at], gross: row.gross, net: row.net, unit: row.unit };
        touched.push(items[at].key);
      } else {
        items.push(row);
        touched.push(row.key);
      }
    }
    const payload: RecipeChangePayload = {
      dishId, items, outputQuantity: num(args.outputQuantity), outputUnit: isUnit(args.outputUnit) ? args.outputUnit : null,
      instructions: typeof args.instructions === 'string' ? text(args.instructions, 12000) : null, estimated: args.estimated === true, touched,
    };
    return this.create(actor, where, 'recipe_change', payload);
  }

  async proposeStockItem(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    const kind = args.kind === 'package' ? 'package' : args.kind === 'packaging' ? 'packaging' : args.kind === 'preparation' ? 'preparation' : 'ingredient';
    this.assert(actor, 'stock_item', { stockKind: kind });
    if (kind === 'packaging') args = { ...args, unit: 'pcs' };
    if (!isUnit(args.unit)) throw new AiToolInputError('Укажи единицу: g, kg, ml, l или pcs.');
    const payload: StockItemPayload = {
      kind, name: text(args.name, kind === 'package' ? 80 : 120), unit: args.unit, category: text(args.category, 120),
      packageQuantity: kind === 'package' ? num(args.packageQuantity) : null,
      ...(kind === 'packaging' ? { chargePrice: num(args.chargePrice, 99_999_999) || null } : {}),
      items: kind === 'preparation' ? await this.rowsFromModel(actor, args.items) : [],
      outputQuantity: kind === 'preparation' ? num(args.outputQuantity) : null,
      outputUnit: kind === 'preparation' && isUnit(args.outputUnit) ? args.outputUnit : null,
      instructions: kind === 'preparation' ? text(args.instructions, 12000) : '', estimated: args.estimated === true,
    };
    if (!payload.name) throw new AiToolInputError('Не указано название карточки.');
    return this.create(actor, where, 'stock_item', payload);
  }

  /** Действие с формой: изменить позицию меню, категория, поставщик, акция, доход или расход, списание, стол. */
  async proposeAction(actor: AiActor, where: { conversationId: string; messageId: string }, action: ActionName, args: Record<string, unknown>) {
    this.actions.assert(actor, { action, values: {} });
    let payload: ActionPayload;
    try { payload = await this.actions.prepare(actor, action, args); } catch (error) {
      if (error instanceof AiActionInputError) throw new AiToolInputError(error.message);
      throw error;
    }
    return this.create(actor, where, 'action', payload);
  }

  async proposeInvoice(actor: AiActor, where: { conversationId: string; messageId: string }, payload: InvoicePayload) {
    this.assert(actor, 'invoice', {});
    return this.create(actor, where, 'invoice', payload);
  }

  /** Поставка со слов: «пришло 20 кг муки по 45 и ящик масла за 3200». Дальше — та же карточка, что у накладной. */
  async proposePurchase(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    this.assert(actor, 'invoice', {});
    const payload = await this.invoices.fromWords(actor, args);
    if (!payload.rows.length) throw new AiToolInputError('Не указано ни одного товара. Спроси у пользователя, что пришло.');
    return this.create(actor, where, 'invoice', payload);
  }

  // ---------- Предложения со многими строками ----------

  async proposeMenuImport(actor: AiActor, where: { conversationId: string; messageId: string }, source: Parameters<AiBatchService['prepareImport']>[1]) {
    this.batch.assert(actor, 'menu_import');
    return this.create(actor, where, 'menu_import', await this.input(() => this.batch.prepareImport(actor, source)));
  }

  async proposeMenuChanges(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    this.batch.assert(actor, 'menu_bulk');
    return this.create(actor, where, 'menu_bulk', await this.input(() => this.batch.prepareBulk(actor, args)));
  }

  async proposeFinanceBatch(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>, fileNames: string[]) {
    this.batch.assert(actor, 'finance_batch');
    return this.create(actor, where, 'finance_batch', await this.input(() => this.batch.prepareFinance(actor, args, fileNames)));
  }

  private async input<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (error) {
      if (error instanceof AiActionInputError) throw new AiToolInputError(error.message);
      throw error;
    }
  }

  /** Техкарты сразу для нескольких блюд, у которых их ещё нет. */
  async proposeRecipes(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    this.assert(actor, 'recipe_change', {});
    const raw = (Array.isArray(args.recipes) ? args.recipes : []).filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
    if (!raw.length) throw new AiToolInputError('Не указано ни одной техкарты.');
    if (raw.length > MAX_NEW_RECIPES) throw new AiToolInputError(`За один раз — до ${MAX_NEW_RECIPES} техкарт. Подготовь первую часть и предложи продолжить.`);
    const notes: string[] = [];
    const ready: string[] = [];
    const entries: RecipeBatchEntry[] = [];
    const units = new Map<string, UnitCode>();
    for (const item of raw) {
      const dishId = text(item.dishId, 160);
      if (entries.some((entry) => entry.recipe.dishId === dishId)) continue;
      const current = await this.currentRecipe(actor, dishId).catch(() => null);
      if (!current) throw new AiToolInputError(`Блюдо с dishId «${dishId.slice(0, 60)}» не найдено. Возьми id из search_catalog или query_data (menu).`);
      if (!current.editable) { notes.push(`«${current.dish.name}» — товар или сет, техкарта ему не нужна.`); continue; }
      if (current.rows.length) { ready.push(current.dish.name); continue; }
      let items: CompositionRow[];
      try { items = await this.rowsFromModel(actor, item.items); } catch (error) {
        throw error instanceof AiToolInputError ? new AiToolInputError(`${current.dish.name}: ${error.message}`) : error;
      }
      if (!items.length) throw new AiToolInputError(`${current.dish.name}: состав пустой.`);
      // Одна новая карточка на все блюда: единица учёта у неё тоже одна.
      for (const row of items) if (row.isNew) { const name = normName(row.name); row.newUnit = units.get(name) ?? row.newUnit; units.set(name, row.newUnit!); }
      entries.push({ key: randomUUID(), include: true, saved: false, recipe: {
        dishId, items, outputQuantity: num(item.outputQuantity), outputUnit: isUnit(item.outputUnit) ? item.outputUnit : null,
        instructions: typeof item.instructions === 'string' && item.instructions.trim() ? text(item.instructions, 12000) : null, estimated: args.estimated === true, touched: items.map((row) => row.key),
      } });
    }
    if (ready.length) notes.push(`Техкарта уже есть, поэтому не изменена: ${ready.join(', ')}.`);
    if (!entries.length) throw new AiToolInputError(`Составлять нечего. ${notes.join(' ')} Чтобы изменить готовую техкарту, вызови propose_recipe_change.`);
    return this.create(actor, where, 'recipe_batch', { mode: 'create', summary: '', entries, estimated: args.estimated === true, notes } satisfies RecipeBatchPayload);
  }

  /** Замена одного ингредиента другим во всех техкартах, где он есть (или только в названных блюдах). */
  async proposeIngredientSwap(actor: AiActor, where: { conversationId: string; messageId: string }, args: Record<string, unknown>) {
    this.assert(actor, 'recipe_change', {});
    const cafeId = actor.cafeId!;
    const fromId = text(args.fromIngredientId, 160), toId = text(args.toIngredientId, 160);
    const cards = await this.prisma.ingredient.findMany({ where: { cafeId, id: { in: [fromId, toId] } }, select: { id: true, name: true, unitType: true, displayUnit: true, isActive: true } });
    const from = cards.find((card) => card.id === fromId), to = cards.find((card) => card.id === toId);
    if (!from || !to || from.id === to.id) throw new AiToolInputError('Нужны две разные карточки: что заменить и чем. Найди их через search_catalog.');
    if (!to.isActive) throw new AiToolInputError(`Карточка «${to.name}» в архиве. Выбери другую.`);
    const asked = num(args.ratio, 1e6) || null;
    const [oldBase, newBase] = [from, to].map((card) => unitLabel(baseUnitForType(card.unitType)));
    if (from.unitType !== to.unitType && !asked) throw new AiToolInputError(`«${from.name}» учитывается в ${oldBase}, а «${to.name}» — в ${newBase}. Спроси, сколько ${newBase} брать вместо 1 ${oldBase}, и передай это число в ratio.`);
    const ratio = asked ?? 1;
    const only = (Array.isArray(args.dishIds) ? args.dishIds : []).filter((id): id is string => typeof id === 'string' && !!id);
    const [uses, preparations, modifiers] = await Promise.all([
      this.prisma.recipeItem.findMany({ where: { ingredientId: from.id, dish: { cafeId, archivedAt: null, ...(only.length ? { id: { in: only } } : {}) } },
        select: { variantId: true, dish: { select: { id: true, name: true, catalogKind: true, isSet: true, stockIngredientId: true } } }, orderBy: { dish: { name: 'asc' } } }),
      only.length ? [] : this.prisma.preparationRecipeItem.findMany({ where: { cafeId, ingredientId: from.id }, select: { recipe: { select: { ingredient: { select: { name: true } } } } } }),
      only.length ? [] : this.prisma.menuModifierOption.findMany({ where: { cafeId, ingredientId: from.id, isActive: true }, select: { name: true } }),
    ]);
    const manual = new Set<string>();
    const dishes = new Map<string, string>();
    for (const { variantId, dish } of uses) {
      if (variantId || dish.catalogKind === 'goods' || dish.isSet || dish.stockIngredientId) manual.add(dish.name); else dishes.set(dish.id, dish.name);
    }
    const ids = [...dishes.keys()];
    const entries = (await inParallel(ids.slice(0, MAX_SWAPS), async (dishId): Promise<RecipeBatchEntry | null> => {
      const current = await this.currentRecipe(actor, dishId);
      const items = current.rows.map((row) => ({ ...row }));
      const at = items.findIndex((row) => row.ingredientId === from.id);
      if (at < 0) return null;
      const old = items[at], twin = items.find((row) => row.ingredientId === to.id);
      const settings = current.settings.get(from.id)!;
      const sizes = Object.keys(settings.variantAmounts).length > 0;
      if (sizes && (twin || from.unitType !== to.unitType) || twin && Object.keys(current.settings.get(to.id)!.variantAmounts).length) { manual.add(current.dish.name); return null; }
      const amount = toBase(old.gross, old.unit) * ratio;
      let touched: string;
      if (twin) {
        // Новый ингредиент в техкарте уже есть: количества складываются в одну строку.
        Object.assign(twin, { gross: round6(fromBase(toBase(twin.gross, twin.unit) + amount, twin.unit)), net: null });
        touched = twin.key;
        items.splice(at, 1);
      } else {
        const unit = from.unitType === to.unitType ? old.unit : baseUnitForType(to.unitType);
        const row: CompositionRow = { key: randomUUID(), ingredientId: to.id, name: to.name, isNew: false, gross: round6(fromBase(amount, unit)), net: null, unit,
          carry: { unit, warehouseId: settings.warehouseId, fromCommonWarehouse: settings.fromCommonWarehouse, variantAmounts: Object.fromEntries(Object.entries(settings.variantAmounts).map(([id, value]) => [id, round6(value * ratio)])) } };
        items[at] = row;
        touched = row.key;
      }
      return { key: randomUUID(), include: true, saved: false, recipe: { dishId, items, outputQuantity: null, outputUnit: null, instructions: null, estimated: false, touched: [touched] } };
    })).filter((entry): entry is RecipeBatchEntry => !!entry);
    const notes: string[] = [];
    if (ids.length > MAX_SWAPS) notes.push(`За один раз — до ${MAX_SWAPS} блюд. Осталось ещё ${ids.length - MAX_SWAPS}: повторите замену после сохранения.`);
    if (manual.size) notes.push(`Замените вручную — у размеров своя техкарта или нормы: ${[...manual].join(', ')}.`);
    if (preparations.length) notes.push(`«${from.name}» входит и в полуфабрикаты — там замените отдельно: ${preparations.map((item) => item.recipe.ingredient.name).join(', ')}.`);
    if (modifiers.length) notes.push(`«${from.name}» указан и в модификаторах: ${modifiers.map((item) => item.name).join(', ')}.`);
    if (!entries.length) throw new AiToolInputError(`Замены не нашлось: в обычных техкартах «${from.name}» нет. ${notes.join(' ')}`);
    return this.create(actor, where, 'recipe_batch', { mode: 'swap', summary: `${from.name} → ${to.name}`, entries, estimated: false, notes } satisfies RecipeBatchPayload);
  }

  /** Строки состава из аргументов модели: id проверяются по каталогу заведения, выдуманные отклоняются. */
  private async rowsFromModel(actor: AiActor, raw: unknown, removing = false): Promise<CompositionRow[]> {
    const items = Array.isArray(raw) ? raw as RawItem[] : [];
    if (items.length > 100) throw new AiToolInputError('Слишком много строк состава.');
    const ids = items.flatMap((item) => typeof item.ingredientId === 'string' && item.ingredientId ? [item.ingredientId] : []);
    const known = ids.length ? await this.prisma.ingredient.findMany({ where: { cafeId: actor.cafeId!, id: { in: ids } },
      select: { id: true, name: true, displayUnit: true, unitType: true, isActive: true } }) : [];
    const byId = new Map(known.map((item) => [item.id, item]));
    const names = items.some((item) => !item.ingredientId) ? await this.prisma.ingredient.findMany({ where: { cafeId: actor.cafeId!, isActive: true },
      select: { id: true, name: true, displayUnit: true, unitType: true, isActive: true } }) : [];
    return items.map((item): CompositionRow => {
      const id = typeof item.ingredientId === 'string' && item.ingredientId ? item.ingredientId : null;
      const existing = id ? byId.get(id) : names.find((entry) => normName(entry.name) === normName(text(item.newIngredientName, 120)));
      if (id && !existing) throw new AiToolInputError(`Ингредиент с id «${id}» не найден в этом заведении. Найди его через search_catalog и не придумывай id.`);
      const name = existing?.name ?? text(item.newIngredientName, 120);
      if (!name) throw new AiToolInputError('У строки состава нет ни ingredientId, ни названия новой карточки.');
      const gross = num(item.gross);
      if (!removing && (gross == null || gross <= 0)) throw new AiToolInputError(`Не указано количество для «${name}». Спроси его у пользователя.`);
      const unit = isUnit(item.unit) ? item.unit : existing ? normalizeUnit(existing.displayUnit) : 'g';
      return { key: randomUUID(), ingredientId: existing?.id ?? null, name, isNew: !existing, ...(existing ? {} : { newUnit: stockUnit(unit) }),
        gross: gross ?? 0, net: num(item.net), unit };
    });
  }

  private async create(actor: AiActor, where: { conversationId: string; messageId: string }, kind: ProposalKind, payload: ProposalPayload) {
    const built = await this.build(actor, kind, payload);
    const row = await this.prisma.aiProposal.create({ data: {
      cafeId: actor.cafeId!, userId: actor.id, conversationId: where.conversationId, messageId: where.messageId, kind,
      title: built.title, payload: json(payload), preview: json(built.preview), basis: json(built.basis),
    } });
    return this.view(row);
  }

  // ---------- Права ----------

  /** Те же права, что нужны для этого действия в админке. Проверяются и при подготовке, и при подтверждении. */
  private assert(actor: AiActor, kind: ProposalKind, detail: { hasItems?: boolean; hasNew?: boolean; stockKind?: StockItemPayload['kind'] }) {
    const deny = (message: string): never => { throw new ForbiddenException(message); };
    if (kind === 'menu_item') {
      if (!aiCan(actor, 'menuWrite')) deny('У вас нет права изменять меню');
      if (detail.hasItems && !aiCan(actor, 'recipeContent')) deny('У вас нет права изменять техкарты');
    } else if (kind === 'recipe_change') {
      if (!aiCan(actor, 'recipeWrite')) deny('У вас нет права изменять техкарты');
    } else if (kind === 'invoice') {
      if (!aiCan(actor, 'invoiceImport')) deny('У вас нет права принимать поставки');
    } else if (detail.stockKind === 'package') {
      if (!aiCan(actor, 'packageCreate')) deny('У вас нет права изменять фасовки');
    } else if (detail.stockKind === 'preparation') {
      if (!aiCan(actor, 'preparationWrite')) deny('У вас нет права изменять полуфабрикаты');
    } else if (!aiCan(actor, 'ingredientCreate')) deny('У вас нет права создавать складские карточки');
    if (detail.hasNew && !aiCan(actor, 'ingredientCreate')) deny('У вас нет права создавать складские карточки: выберите существующие ингредиенты');
  }

  private assertFor(actor: AiActor, kind: ProposalKind, payload: ProposalPayload) {
    if (kind === 'action') return this.actions.assert(actor, payload as ActionPayload);
    if (isBatch(kind)) return this.batch.assert(actor, kind);
    if (kind === 'recipe_batch') {
      return this.assert(actor, 'recipe_change', { hasNew: (payload as RecipeBatchPayload).entries.some((entry) => entry.include && entry.recipe.items.some((row) => row.isNew)) });
    }
    const items = 'items' in payload ? payload.items : [];
    this.assert(actor, kind, { hasItems: items.length > 0, hasNew: items.some((row) => row.isNew),
      stockKind: kind === 'stock_item' ? (payload as StockItemPayload).kind : undefined });
  }

  // ---------- Превью ----------

  private async build(actor: AiActor, kind: ProposalKind, payload: ProposalPayload, proposalId?: string): Promise<Built> {
    if (kind === 'menu_item') return this.buildMenuItem(actor, payload as MenuItemPayload);
    if (kind === 'recipe_change') return this.buildRecipeChange(actor, payload as RecipeChangePayload);
    if (kind === 'stock_item') return this.buildStockItem(actor, payload as StockItemPayload);
    if (kind === 'action') return this.actions.build(actor, payload as ActionPayload);
    if (isBatch(kind)) return this.batch.build(actor, kind, payload as BatchPayload);
    if (kind === 'recipe_batch') return this.buildRecipeBatch(actor, payload as RecipeBatchPayload);
    const invoice = payload as InvoicePayload;
    const built = await this.invoices.preview(actor, invoice, proposalId);
    return { title: `${invoice.attachmentIds.length ? 'Накладная' : 'Поставка'}${invoice.number ? ` № ${invoice.number}` : ''}${invoice.supplierName ? ` · ${invoice.supplierName}` : ''}`, ...built };
  }

  /** Состав с расчётом EDU POS: нетто, стоимость строк, себестоимость и выход считает штатный сервис техкарт. */
  private async composition(actor: AiActor, rows: CompositionRow[], context: { dishId?: string; categoryId?: string | null; price?: number | null;
    outputQuantity?: number | null; outputUnit?: UnitCode | null; estimated?: boolean; touched?: string[] }) {
    const cafeId = actor.cafeId!;
    const costs = aiSeesCosts(actor);
    const ids = rows.flatMap((row) => row.ingredientId ? [row.ingredientId] : []);
    const found = ids.length ? await this.prisma.ingredient.findMany({ where: { cafeId, id: { in: ids } },
      select: { id: true, name: true, displayUnit: true, unitType: true, isActive: true } }) : [];
    const byId = new Map(found.map((item) => [item.id, item]));
    const problems: string[] = [];
    const seen = new Set<string>();
    const view: PreviewRow[] = rows.map((row) => {
      const item = row.ingredientId ? byId.get(row.ingredientId) : undefined;
      let problem: string | null = null;
      if (!row.isNew && !item) problem = 'Ингредиент не найден — выберите другой';
      else if (item && !item.isActive && !context.dishId) problem = 'Ингредиент в архиве — выберите другой';
      else if (item && unitType(row.unit) !== item.unitType) problem = `Единица не подходит: «${item.name}» учитывается в ${unitLabel(baseUnitForType(item.unitType))}`;
      else if (row.isNew && !row.name.trim()) problem = 'Укажите название новой карточки';
      else if (row.isNew && row.newUnit && unitType(row.newUnit) !== unitType(row.unit)) problem = 'Единица учёта новой карточки не подходит к количеству';
      else if (!(row.gross > 0)) problem = 'Укажите количество';
      const id = row.ingredientId ?? `new:${normName(row.name)}`;
      if (!problem && seen.has(id)) problem = 'Ингредиент указан дважды';
      seen.add(id);
      return { key: row.key, ingredientId: row.ingredientId, name: item?.name ?? row.name, isNew: row.isNew, unit: row.unit, unitLabel: unitLabel(row.unit),
        gross: row.gross, net: row.net, lineCost: null, problem,
        estimated: !!context.estimated && (context.touched ? context.touched.includes(row.key) : true) };
    });
    for (const row of view) if (row.problem) problems.push(`${row.name}: ${row.problem}`);
    const priced = rows.filter((row, index) => row.ingredientId && !view[index].problem);
    let metrics: { foodCost: number | null; foodCostPercent: number | null; missingCosts: string[]; output: { amount: number; unit: string } | null } =
      { foodCost: null, foodCostPercent: null, missingCosts: [], output: null };
    if (priced.length) {
      try {
        const result = await this.recipes.preview({
          ...(context.dishId ? { dishId: context.dishId } : { categoryId: context.categoryId ?? MAIN_SCREEN }),
          ...(context.price == null ? {} : { price: Math.round(context.price * 100) / 100 }),
          ...(context.outputQuantity && context.outputUnit ? { metadata: { outputQuantity: context.outputQuantity, outputUnit: context.outputUnit } } : {}),
          items: priced.map((row) => ({ ingredientId: row.ingredientId!, amount: row.gross, unit: row.unit, ...(row.net == null ? {} : { netAmount: row.net }) })),
        });
        const lines = new Map(result.items.map((item) => [item.ingredientId, item]));
        for (const row of view) {
          const line = row.ingredientId ? lines.get(row.ingredientId) : undefined;
          if (!line) continue;
          row.net = line.netAmount ?? row.net;
          row.lineCost = costs ? line.lineCost : null;
        }
        const complete = priced.length === rows.length;
        metrics = {
          foodCost: costs && complete ? result.foodCost : null,
          foodCostPercent: costs && complete ? result.foodCostPercent : null,
          missingCosts: costs ? result.missingCosts : [],
          output: result.output ? { amount: result.output.amount, unit: unitLabel(result.output.unit as UnitCode) } : null,
        };
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        problems.push(error.message);
      }
    }
    return { rows: view, problems, ...metrics, costsVisible: costs,
      basis: found.map((item) => [item.id, item.name, item.displayUnit, item.isActive]).sort() };
  }

  private async buildMenuItem(actor: AiActor, payload: MenuItemPayload): Promise<Built> {
    const cafeId = actor.cafeId!;
    const problems: string[] = [];
    const notes: string[] = [];
    const [category, categories, namesake] = await Promise.all([
      payload.categoryId ? this.prisma.category.findFirst({ where: { id: payload.categoryId, cafeId, archivedAt: null }, select: { id: true, name: true } }) : null,
      this.prisma.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.dish.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true, catalogKind: true } }),
    ]);
    if (!payload.name.trim()) problems.push('Укажите название');
    if (!category) problems.push('Выберите категорию меню');
    if (payload.price == null) problems.push('Укажите цену продажи');
    const twin = namesake.find((dish) => normName(dish.name) === normName(payload.name));
    if (twin) problems.push(`В меню уже есть позиция «${twin.name}»`);
    const composition = await this.composition(actor, payload.items, { categoryId: category?.id, price: payload.price,
      outputQuantity: payload.outputQuantity, outputUnit: payload.outputUnit, estimated: payload.estimated });
    problems.push(...composition.problems);
    const created = payload.items.filter((row) => row.isNew);
    if (created.length) notes.push('Себестоимость посчитана не полностью: у новых ингредиентов ещё нет цены закупки.');
    if (payload.kind === 'dish' && !payload.items.length) notes.push('Техкарта пустая: состав можно добавить позже в карточке блюда.');
    if (composition.missingCosts.length) notes.push(`Нет цены закупки: ${composition.missingCosts.join(', ')}.`);
    return {
      title: `${payload.kind === 'goods' ? 'Новый товар' : 'Новое блюдо'}: ${payload.name || 'без названия'}`,
      preview: {
        categoryName: category?.name ?? null, rows: composition.rows, foodCost: composition.foodCost, foodCostPercent: composition.foodCostPercent,
        output: composition.output, costsVisible: composition.costsVisible, problems, notes, estimated: payload.estimated,
        creates: created.map((row) => ({ key: row.key, name: row.name, unit: unitLabel(row.newUnit ?? stockUnit(row.unit)) })),
        options: { categories },
      },
      basis: { category: category ? [category.id, category.name] : null, ingredients: composition.basis, twin: twin?.id ?? null },
    };
  }

  /** Текущий состав техкарты в виде строк предложения. */
  private async currentRecipe(actor: AiActor, dishId: string) {
    const dish = await this.prisma.dish.findFirst({ where: { id: dishId, cafeId: actor.cafeId!, archivedAt: null },
      select: { id: true, name: true, price: true, recipeVersion: true, catalogKind: true, isSet: true, stockIngredientId: true, recipeMetadata: true } });
    if (!dish) throw new NotFoundException('Блюдо не найдено');
    const recipe = await this.recipes.getMenuRecipe(dish.id);
    const rows: CompositionRow[] = recipe.items.map((item) => ({ key: `row:${item.ingredientId}`, ingredientId: item.ingredientId, name: item.name, isNew: false,
      gross: item.amount, net: item.netAmount, unit: item.amountUnit as UnitCode }));
    const settings = new Map(recipe.items.map((item) => [item.ingredientId, { warehouseId: item.warehouseId ?? null, fromCommonWarehouse: item.fromCommonWarehouse, variantAmounts: item.variantAmounts }]));
    return { dish, rows, settings, editable: dish.catalogKind !== 'goods' && !dish.isSet && !dish.stockIngredientId,
      metadata: (dish.recipeMetadata ?? {}) as { instructions?: string; outputQuantity?: number; outputUnit?: string } };
  }

  private async buildRecipeChange(actor: AiActor, payload: RecipeChangePayload): Promise<Built> {
    const current = await this.currentRecipe(actor, payload.dishId);
    const problems: string[] = [];
    if (!current.editable) problems.push('У этой позиции нет редактируемой техкарты');
    const before = new Map(current.rows.map((row) => [row.ingredientId!, row]));
    // Нетто неизменённых строк не отправляем: EDU POS сохранит их обработку как есть.
    const sent = payload.items.map((row) => {
      const old = row.ingredientId ? before.get(row.ingredientId) : undefined;
      return old && old.gross === row.gross && old.unit === row.unit && old.net === row.net ? { ...row, net: null } : row;
    });
    const composition = await this.composition(actor, sent, { dishId: current.dish.id, price: Number(current.dish.price),
      outputQuantity: payload.outputQuantity, outputUnit: payload.outputUnit, estimated: payload.estimated, touched: payload.touched });
    problems.push(...composition.problems);
    const rows: PreviewRow[] = composition.rows.map((row, index) => {
      const old = row.ingredientId ? before.get(row.ingredientId) : undefined;
      const source = payload.items[index];
      if (!old) return { ...row, change: 'added', before: null };
      const changed = old.gross !== source.gross || old.unit !== source.unit || (source.net != null && old.net !== source.net);
      return { ...row, change: changed ? 'changed' : 'same', before: changed ? { gross: old.gross, net: old.net, unit: old.unit, unitLabel: unitLabel(old.unit) } : null };
    });
    const kept = new Set(payload.items.flatMap((row) => row.ingredientId ? [row.ingredientId] : []));
    for (const old of current.rows) {
      if (kept.has(old.ingredientId!)) continue;
      rows.push({ key: old.key, ingredientId: old.ingredientId, name: old.name, isNew: false, unit: old.unit, unitLabel: unitLabel(old.unit), gross: old.gross, net: old.net,
        lineCost: null, problem: null, estimated: false, change: 'removed', before: { gross: old.gross, net: old.net, unit: old.unit, unitLabel: unitLabel(old.unit) } });
    }
    const outputChanged = payload.outputQuantity != null && payload.outputUnit != null
      && (payload.outputQuantity !== current.metadata.outputQuantity || payload.outputUnit !== current.metadata.outputUnit);
    const instructionsChanged = payload.instructions != null && payload.instructions !== (current.metadata.instructions ?? '');
    if (!rows.some((row) => row.change !== 'same') && !outputChanged && !instructionsChanged) problems.push('Изменений нет: состав совпадает с текущей техкартой');
    const notes: string[] = [];
    const created = payload.items.filter((row) => row.isNew);
    if (created.length) notes.push('Себестоимость посчитана не полностью: у новых ингредиентов ещё нет цены закупки.');
    if (composition.missingCosts.length) notes.push(`Нет цены закупки: ${composition.missingCosts.join(', ')}.`);
    let currentCost: { foodCost: number | null; foodCostPercent: number | null } = { foodCost: null, foodCostPercent: null };
    if (composition.costsVisible) {
      const saved = await this.recipes.getByDish(current.dish.id).catch(() => null);
      if (saved) currentCost = { foodCost: saved.foodCost, foodCostPercent: saved.foodCostPercent };
    }
    return {
      title: `Изменение техкарты: ${current.dish.name}`,
      preview: {
        dishName: current.dish.name, price: Number(current.dish.price), rows, foodCost: composition.foodCost, foodCostPercent: composition.foodCostPercent,
        before: currentCost, output: composition.output, costsVisible: composition.costsVisible, problems, notes, estimated: payload.estimated,
        outputChange: outputChanged ? { quantity: payload.outputQuantity, unit: unitLabel(payload.outputUnit!) } : null,
        instructionsChange: instructionsChanged ? payload.instructions : null,
        creates: created.map((row) => ({ key: row.key, name: row.name, unit: unitLabel(row.newUnit ?? stockUnit(row.unit)) })),
      },
      basis: { dish: [current.dish.id, current.dish.name, current.dish.recipeVersion], ingredients: composition.basis,
        // Состав, от которого считалось предложение: по нему правка переносится на изменившуюся техкарту.
        before: current.rows.map((row) => ({ ingredientId: row.ingredientId, gross: row.gross, net: row.net, unit: row.unit })) },
    };
  }

  /** Несколько техкарт: каждая считается так же, как одиночная, и показывается отдельной строкой. */
  private async buildRecipeBatch(actor: AiActor, payload: RecipeBatchPayload): Promise<Built> {
    const built = await inParallel(payload.entries, async (entry) => {
      try { return await this.buildRecipeChange(actor, entry.recipe); } catch (error) {
        if (error instanceof NotFoundException) return null;
        throw error;
      }
    });
    const units = new Map<string, string>();
    const creates = new Map<string, { key: string; name: string; unit: string }>();
    const problems: string[] = [];
    const entries = payload.entries.map((entry, index) => {
      const preview = built[index]?.preview;
      if (!preview) return { key: entry.key, saved: entry.saved, dishName: 'Блюдо удалено', price: null, rows: [], foodCost: null, foodCostPercent: null, before: { foodCost: null, foodCostPercent: null }, output: null, problems: ['Блюда уже нет в меню'], notes: [] };
      const own = entry.saved ? [] : [...preview.problems as string[]];
      if (entry.include && !entry.saved) {
        for (const row of entry.recipe.items) {
          if (!row.isNew || !row.name.trim()) continue;
          const name = normName(row.name), unit = row.newUnit ?? stockUnit(row.unit);
          if (!creates.has(name)) { creates.set(name, { key: row.key, name: row.name, unit: unitLabel(unit) }); units.set(name, unitType(unit)); }
          else if (units.get(name) !== unitType(unit)) own.push(`${row.name}: в разных блюдах разные единицы`);
        }
        if (own.length) problems.push(`${preview.dishName}: ${own[0]}`);
      }
      return { key: entry.key, saved: entry.saved, dishName: preview.dishName as string, price: preview.price as number, rows: preview.rows as PreviewRow[], foodCost: preview.foodCost as number | null,
        foodCostPercent: preview.foodCostPercent as number | null, before: preview.before as { foodCost: number | null; foodCostPercent: number | null }, output: preview.output, problems: own,
        notes: (preview.notes as string[]).filter((note) => note.startsWith('Нет цены закупки')) };
    });
    const chosen = payload.entries.filter((entry) => entry.include && !entry.saved).length;
    if (!chosen) problems.push('Отметьте хотя бы одно блюдо');
    const notes = [...payload.notes];
    if (creates.size) notes.push('Себестоимость посчитана не полностью: у новых ингредиентов ещё нет цены закупки.');
    const dishes = plural(chosen, 'блюдо', 'блюда', 'блюд');
    return {
      title: payload.mode === 'swap' ? `Замена: ${payload.summary} · ${dishes}` : `Новые техкарты: ${dishes}`,
      preview: { mode: payload.mode, summary: payload.summary, entries, count: chosen, problems, notes, creates: [...creates.values()], estimated: payload.estimated, costsVisible: aiSeesCosts(actor) },
      basis: { entries: Object.fromEntries(payload.entries.flatMap((entry, index) => entry.saved || !built[index] ? [] : [[entry.key, built[index]!.basis]])) },
    };
  }

  private async buildStockItem(actor: AiActor, payload: StockItemPayload): Promise<Built> {
    const cafeId = actor.cafeId!;
    const problems: string[] = [];
    const notes: string[] = [];
    if (!payload.name.trim()) problems.push('Укажите название');
    let composition: Awaited<ReturnType<AiProposalsService['composition']>> | null = null;
    if (payload.kind === 'package') {
      if (!(payload.packageQuantity && payload.packageQuantity > 0)) problems.push('Укажите, сколько в одной фасовке');
      const twin = await this.prisma.warehousePackage.findFirst({ where: { cafeId, name: { equals: payload.name.trim(), mode: 'insensitive' } }, select: { name: true } });
      if (twin) problems.push(`Фасовка «${twin.name}» уже есть`);
    } else {
      const twins = await this.prisma.ingredient.findMany({ where: { cafeId, isActive: true }, select: { name: true } });
      const twin = twins.find((item) => normName(item.name) === normName(payload.name));
      if (twin) problems.push(`Карточка «${twin.name}» уже есть на складе`);
    }
    if (payload.kind === 'preparation') {
      if (!payload.items.length) problems.push('Добавьте состав полуфабриката');
      if (!(payload.outputQuantity && payload.outputQuantity > 0) || !payload.outputUnit) problems.push('Укажите выход полуфабриката');
      else if (unitType(payload.outputUnit) !== unitType(payload.unit)) problems.push('Единица выхода не подходит к единице учёта');
      if (payload.items.some((row) => row.isNew)) notes.push('Себестоимость посчитана не полностью: у новых ингредиентов ещё нет цены закупки.');
      composition = await this.composition(actor, payload.items, { estimated: payload.estimated });
      problems.push(...composition.problems);
      if (composition.missingCosts.length) notes.push(`Нет цены закупки: ${composition.missingCosts.join(', ')}.`);
    }
    if (payload.kind === 'packaging' && payload.unit !== 'pcs') problems.push('Упаковка учитывается только в штуках');
    const label = payload.kind === 'package' ? 'Новая фасовка' : payload.kind === 'packaging' ? 'Новая упаковка' : payload.kind === 'preparation' ? 'Новый полуфабрикат' : 'Новый ингредиент';
    return {
      title: `${label}: ${payload.name || 'без названия'}`,
      preview: {
        unitLabel: unitLabel(payload.unit), rows: composition?.rows ?? [], foodCost: composition?.foodCost ?? null, costsVisible: composition?.costsVisible ?? false,
        output: payload.outputQuantity && payload.outputUnit ? { amount: payload.outputQuantity, unit: unitLabel(payload.outputUnit) } : null,
        problems, notes, estimated: payload.estimated,
        creates: payload.kind === 'preparation' ? payload.items.filter((row) => row.isNew).map((row) => ({ key: row.key, name: row.name, unit: unitLabel(row.newUnit ?? stockUnit(row.unit)) })) : [],
      },
      basis: { ingredients: composition?.basis ?? [] },
    };
  }

  // ---------- Правка превью пользователем ----------

  private cleanRows(input: unknown, previous: CompositionRow[]): CompositionRow[] {
    const known = new Map(previous.map((row) => [row.key, row]));
    return (Array.isArray(input) ? input : previous).slice(0, 200).flatMap((raw): CompositionRow[] => {
      if (!raw || typeof raw !== 'object') return [];
      const row = raw as Partial<CompositionRow>;
      const before = typeof row.key === 'string' ? known.get(row.key) : undefined;
      const ingredientId = typeof row.ingredientId === 'string' && row.ingredientId ? row.ingredientId.slice(0, 160) : null;
      const unit = isUnit(row.unit) ? row.unit : before?.unit ?? 'g';
      const isNew = !ingredientId;
      return [{ key: before?.key ?? randomUUID(), ingredientId, name: text(row.name, 120) || before?.name || '', isNew,
        ...(isNew ? { newUnit: isUnit(row.newUnit) ? row.newUnit : before?.newUnit ?? stockUnit(unit) } : {}),
        gross: round6(num(row.gross) ?? 0), net: row.net == null ? null : round6(num(row.net) ?? 0), unit,
        ...(before?.carry && ingredientId === before.ingredientId ? { carry: before.carry } : {}) }];
    });
  }

  private clean(kind: ProposalKind, input: unknown, previous: ProposalPayload): ProposalPayload {
    const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    if (kind === 'invoice') return this.invoices.clean(input, previous as InvoicePayload);
    if (kind === 'action') return this.actions.clean(input, previous as ActionPayload);
    if (isBatch(kind)) return this.batch.clean(kind, input, previous as BatchPayload);
    if (kind === 'recipe_batch') {
      const old = previous as RecipeBatchPayload;
      const sent = new Map((Array.isArray(source.entries) ? source.entries as Partial<RecipeBatchEntry>[] : []).flatMap((entry) => typeof entry?.key === 'string' ? [[entry.key, entry] as const] : []));
      return { ...old, entries: old.entries.map((entry) => {
        const next = sent.get(entry.key);
        return !next || entry.saved ? entry : { ...entry, include: next.include === undefined ? entry.include : next.include === true,
          recipe: this.clean('recipe_change', next.recipe, entry.recipe) as RecipeChangePayload };
      }) };
    }
    if (kind === 'menu_item') {
      const old = previous as MenuItemPayload;
      return { ...old, name: text(source.name ?? old.name, 120), categoryId: source.categoryId === undefined ? old.categoryId : text(source.categoryId, 160) || null,
        price: source.price === undefined ? old.price : num(source.price, 99_999_999), description: text(source.description ?? old.description, 300),
        items: old.kind === 'goods' ? [] : this.cleanRows(source.items, old.items),
        outputQuantity: source.outputQuantity === undefined ? old.outputQuantity : num(source.outputQuantity),
        outputUnit: source.outputUnit === undefined ? old.outputUnit : isUnit(source.outputUnit) ? source.outputUnit : null,
        instructions: text(source.instructions ?? old.instructions, 12000) };
    }
    if (kind === 'recipe_change') {
      const old = previous as RecipeChangePayload;
      return { ...old, items: this.cleanRows(source.items, old.items),
        outputQuantity: source.outputQuantity === undefined ? old.outputQuantity : num(source.outputQuantity),
        outputUnit: source.outputUnit === undefined ? old.outputUnit : isUnit(source.outputUnit) ? source.outputUnit : null,
        instructions: source.instructions === undefined ? old.instructions : source.instructions === null ? null : text(source.instructions, 12000) };
    }
    const old = previous as StockItemPayload;
    return { ...old, name: text(source.name ?? old.name, old.kind === 'package' ? 80 : 120), unit: isUnit(source.unit) ? source.unit : old.unit,
      category: text(source.category ?? old.category, 120),
      packageQuantity: old.kind !== 'package' ? null : source.packageQuantity === undefined ? old.packageQuantity : num(source.packageQuantity),
      ...(old.kind === 'packaging' ? { unit: 'pcs' as UnitCode, chargePrice: source.chargePrice === undefined ? old.chargePrice ?? null : num(source.chargePrice, 99_999_999) || null } : {}),
      items: old.kind === 'preparation' ? this.cleanRows(source.items, old.items) : [],
      outputQuantity: old.kind !== 'preparation' ? null : source.outputQuantity === undefined ? old.outputQuantity : num(source.outputQuantity),
      outputUnit: old.kind !== 'preparation' ? null : source.outputUnit === undefined ? old.outputUnit : isUnit(source.outputUnit) ? source.outputUnit : null,
      instructions: old.kind === 'preparation' ? text(source.instructions ?? old.instructions, 12000) : '' };
  }

  /** Пользователь поправил превью: сервер заново считает себестоимость и проверки. */
  async update(actor: AiActor, id: string, input: unknown) {
    const row = await this.own(actor, id);
    if (row.status !== 'pending') throw new ConflictException(row.status === 'applied' ? 'Предложение уже сохранено' : 'Предложение уже закрыто');
    const kind = row.kind as ProposalKind;
    const payload = this.clean(kind, input, row.payload as unknown as ProposalPayload);
    this.assertFor(actor, kind, payload);
    const built = await this.build(actor, kind, payload, row.id);
    const saved = await this.prisma.aiProposal.updateMany({ where: { id: row.id, status: 'pending', updatedAt: row.updatedAt },
      data: { payload: json(payload), preview: json(built.preview), basis: json(built.basis), title: built.title, error: null } });
    if (!saved.count) throw new ConflictException('Предложение изменилось в другой вкладке. Обновите страницу.');
    return this.get(actor, id);
  }

  async cancel(actor: AiActor, id: string) {
    const row = await this.own(actor, id);
    if (row.status === 'cancelled') return this.view(row);
    const saved = await this.prisma.aiProposal.updateMany({ where: { id: row.id, status: 'pending' }, data: { status: 'cancelled' } });
    if (!saved.count) throw new ConflictException(row.status === 'applied' ? 'Предложение уже сохранено' : 'Предложение сейчас сохраняется');
    return this.get(actor, id);
  }

  // ---------- Подтверждение ----------

  /**
   * «Подтвердить». Возвращает outcome: applied — записано (в том числе повторный вызов уже сохранённого);
   * stale — исходные карточки изменились, превью пересчитано и ждёт нового подтверждения;
   * invalid — в превью остались незаполненные поля.
   */
  async confirm(actor: AiActor, id: string): Promise<{ outcome: 'applied' | 'stale' | 'invalid'; message: string; proposal: ProposalView }> {
    let row = await this.own(actor, id);
    if (row.status === 'applied') return { outcome: 'applied', message: 'Уже сохранено', proposal: this.view(row) };
    if (row.status === 'cancelled') throw new ConflictException('Предложение отменено');
    const kind = row.kind as ProposalKind;
    let payload = row.payload as unknown as ProposalPayload;
    this.assertFor(actor, kind, payload);

    // Одновременно подтвердить предложение может только один запрос.
    const locked = await this.prisma.aiProposal.updateMany({
      where: { id: row.id, OR: [{ status: 'pending' }, { status: 'applying', updatedAt: { lt: new Date(Date.now() - APPLY_TIMEOUT_MS) } }] },
      data: { status: 'applying', error: null },
    });
    if (!locked.count) {
      row = await this.own(actor, id);
      if (row.status === 'applied') return { outcome: 'applied', message: 'Уже сохранено', proposal: this.view(row) };
      throw new ConflictException('Предложение уже сохраняется. Подождите несколько секунд.');
    }
    const release = (data: Prisma.AiProposalUpdateManyMutationInput) => this.prisma.aiProposal.updateMany({ where: { id: row.id, status: 'applying' }, data: { status: 'pending', ...data } });
    try {
      // Исходные карточки могли измениться, пока превью было открыто.
      let built = await this.build(actor, kind, payload, row.id);
      const stale = canonical(json(built.basis)) !== canonical(row.basis);
      if (stale) {
        const moved = await this.rebased(actor, kind, payload, row.basis);
        if (moved) {
          payload = moved;
          built = await this.build(actor, kind, payload, row.id);
        }
        await release({ payload: json(payload), preview: json(built.preview), basis: json(built.basis), title: built.title });
        return { outcome: 'stale', message: 'Исходные данные изменились. Превью обновлено — проверьте его и подтвердите ещё раз.', proposal: await this.get(actor, id) };
      }
      const problems = (built.preview.problems as string[] | undefined) ?? [];
      if (problems.length) {
        await release({ preview: json(built.preview) });
        return { outcome: 'invalid', message: problems[0], proposal: await this.get(actor, id) };
      }
      const result = await this.apply(actor, row.id, kind, payload, row.basis as Record<string, unknown>, (row.result ?? {}) as { createdIngredients?: Record<string, string> });
      const saved = await this.prisma.aiProposal.update({ where: { id: row.id }, data: { status: 'applied', appliedAt: new Date(), result: json(result), error: null } });
      await this.audit.log({
        actor: { id: actor.id, name: actor.name, role: actor.role }, actionType: AuditAction.AI_PROPOSAL_APPLIED, entityType: AuditEntity.AI_PROPOSAL,
        entityId: row.id, description: `EDU AI: ${built.title}`, newValue: json({ kind, entity: result.entity, links: result.links }),
        metadata: { conversationId: row.conversationId },
      });
      return { outcome: 'applied', message: result.message, proposal: this.view(saved) };
    } catch (error) {
      const message = error instanceof HttpException ? error.message : 'Не удалось сохранить. Попробуйте ещё раз.';
      if (error instanceof ConflictException) {
        // Штатный сервис отклонил запись из-за чужого изменения: пересчитываем превью, как при устаревших данных.
        payload = await this.rebased(actor, kind, payload, row.basis).catch(() => null) ?? payload;
        const built = await this.build(actor, kind, payload, row.id).catch(() => null);
        await release(built ? { payload: json(payload), preview: json(built.preview), basis: json(built.basis), title: built.title, error: message } : { error: message });
        return { outcome: 'stale', message, proposal: await this.get(actor, id) };
      }
      await release({ error: message });
      if (error instanceof HttpException && error.getStatus() < 500) return { outcome: 'invalid', message, proposal: await this.get(actor, id) };
      throw error;
    }
  }

  /** Правка техкарт, перенесённая на их нынешний состав. null — у этого вида предложений переносить нечего. */
  private async rebased(actor: AiActor, kind: ProposalKind, payload: ProposalPayload, basis: unknown): Promise<ProposalPayload | null> {
    if (kind === 'recipe_change') return this.rebase(actor, payload as RecipeChangePayload, basis as { before?: BasisRow[] } | null);
    if (kind !== 'recipe_batch') return null;
    const batch = payload as RecipeBatchPayload;
    const before = ((basis ?? {}) as { entries?: Record<string, { before?: BasisRow[] }> }).entries ?? {};
    return { ...batch, entries: await inParallel(batch.entries, async (entry) => entry.saved || !before[entry.key] ? entry
      : { ...entry, recipe: await this.rebase(actor, entry.recipe, before[entry.key]).catch(() => entry.recipe) }) };
  }

  /** Переносит правку пользователя на техкарту, которую за это время изменили: добавленное, изменённое и убранное применяются к новому составу. */
  private async rebase(actor: AiActor, payload: RecipeChangePayload, basis: { before?: BasisRow[] } | null): Promise<RecipeChangePayload> {
    const before = new Map((basis?.before ?? []).map((row) => [row.ingredientId, row]));
    const current = await this.currentRecipe(actor, payload.dishId);
    const items = current.rows.map((row) => ({ ...row }));
    const wanted = new Map(payload.items.flatMap((row) => row.ingredientId ? [[row.ingredientId, row] as const] : []));
    for (const [id] of before) {
      if (id && wanted.has(id)) continue;
      const at = items.findIndex((row) => row.ingredientId === id);
      if (at >= 0) items.splice(at, 1);
    }
    const touched: string[] = [];
    for (const row of payload.items) {
      const old = row.ingredientId ? before.get(row.ingredientId) : undefined;
      const changed = !old || old.gross !== row.gross || old.unit !== row.unit || (row.net != null && old.net !== row.net);
      if (!changed) continue;
      const at = row.ingredientId ? items.findIndex((item) => item.ingredientId === row.ingredientId) : -1;
      if (at >= 0) { items[at] = { ...items[at], gross: row.gross, net: row.net, unit: row.unit }; touched.push(items[at].key); }
      else { items.push(row); touched.push(row.key); }
    }
    return { ...payload, items, touched };
  }

  /** Новые карточки ингредиентов создаются первыми; их id запоминаются, чтобы повтор не создал дубли. */
  private async ensureIngredients(actor: AiActor, proposalId: string, rows: CompositionRow[], created: Record<string, string>) {
    const ids = new Map<string, string>();
    const names: string[] = [];
    for (const row of rows) {
      if (!row.isNew) { ids.set(row.key, row.ingredientId!); continue; }
      let id: string | undefined = created[row.key];
      if (!id) {
        const twins = await this.prisma.ingredient.findMany({ where: { cafeId: actor.cafeId!, isActive: true }, select: { id: true, name: true } });
        id = twins.find((item) => normName(item.name) === normName(row.name))?.id;
        if (!id) {
          const item = await this.ingredients.create({ name: row.name.trim(), unit: row.newUnit ?? stockUnit(row.unit), kind: 'raw' }, { id: actor.id, name: actor.name, role: actor.role });
          id = (item as { id: string }).id;
          names.push(row.name.trim());
        }
        created[row.key] = id;
        await this.prisma.aiProposal.update({ where: { id: proposalId }, data: { result: json({ createdIngredients: created }) } });
      }
      ids.set(row.key, id);
    }
    return { ids, names };
  }

  private async apply(actor: AiActor, proposalId: string, kind: ProposalKind, payload: ProposalPayload, basis: Record<string, unknown>,
    progress: { createdIngredients?: Record<string, string> }): Promise<{ entity: { type: string; id: string }; message: string; links: AiLink[]; [key: string]: unknown }> {
    const editor = { id: actor.id, name: actor.name, role: actor.role };
    const created = { ...(progress.createdIngredients ?? {}) };
    if (kind === 'invoice') return this.invoices.apply(actor, proposalId, payload as InvoicePayload);
    if (kind === 'action') return this.actions.apply(actor, proposalId, payload as ActionPayload);
    if (isBatch(kind)) {
      return this.batch.apply(actor, proposalId, kind, payload as BatchPayload, () => this.prisma.aiProposal.updateMany({ where: { id: proposalId, status: 'applying' }, data: { updatedAt: new Date() } }));
    }
    if (kind === 'recipe_batch') return this.applyRecipeBatch(actor, proposalId, payload as RecipeBatchPayload, basis, created);
    if (kind === 'menu_item') {
      const data = payload as MenuItemPayload;
      const { ids, names } = await this.ensureIngredients(actor, proposalId, data.items, created);
      const metadata = { ...(data.instructions ? { instructions: data.instructions } : {}),
        ...(data.outputQuantity && data.outputUnit ? { outputQuantity: data.outputQuantity, outputUnit: data.outputUnit } : {}) };
      const entry = await this.menu.save(null, {
        catalogKind: data.kind === 'goods' ? 'goods' : 'recipe',
        dish: { name: data.name.trim(), categoryId: data.categoryId!, price: Math.round(data.price! * 100) / 100, ...(data.description ? { description: data.description } : {}) },
        ...(data.kind === 'dish' ? { recipe: { items: data.items.map((row) => ({ ingredientId: ids.get(row.key)!, amount: row.gross, unit: row.unit,
          ...(row.net == null ? {} : { netAmount: row.net }) })), ...(Object.keys(metadata).length ? { metadata } : {}) } } : {}),
        requestKey: `ai-${proposalId}`,
      }, editor);
      const id = (entry.dish as { id: string }).id;
      return {
        entity: { type: 'dish', id }, createdIngredients: created,
        message: `${data.kind === 'goods' ? 'Товар' : 'Блюдо'} «${data.name.trim()}» ${data.kind === 'goods' ? 'создан' : 'создано'}.${names.length ? ` Новые ингредиенты: ${names.join(', ')}.` : ''}`,
        links: [{ label: data.kind === 'goods' ? 'Открыть карточку товара' : 'Открыть техкарту', href: `?section=menu&view=${data.kind === 'goods' ? 'goods' : 'recipes'}&editor=entry&id=${id}` },
          ...this.ingredientLinks(created)],
      };
    }
    if (kind === 'recipe_change') {
      const data = payload as RecipeChangePayload;
      const { name, names } = await this.saveRecipe(actor, proposalId, data, (basis.dish as [string, string, number])[2], created);
      return {
        entity: { type: 'dish', id: data.dishId }, createdIngredients: created,
        message: `Техкарта «${name}» обновлена.${names.length ? ` Новые ингредиенты: ${names.join(', ')}.` : ''}`,
        links: [{ label: 'Открыть техкарту', href: `?section=menu&view=recipes&editor=entry&id=${data.dishId}` }, ...this.ingredientLinks(created)],
      };
    }
    const data = payload as StockItemPayload;
    if (data.kind === 'package') {
      const pack = await this.packages.save({ name: data.name.trim(), unit: data.unit, quantity: data.packageQuantity! });
      return { entity: { type: 'package', id: pack.id }, message: `Фасовка «${data.name.trim()}» создана.`,
        links: [{ label: 'Открыть фасовки', href: '?section=warehouse&view=packages' }] };
    }
    if (data.kind === 'preparation') {
      // Ингредиенты без карточки создаются вместе с полуфабрикатом — как у блюда.
      const { ids, names } = await this.ensureIngredients(actor, proposalId, data.items, created);
      const card = await this.preparations.saveCard({
        name: data.name.trim(), unit: data.unit, category: data.category || null, outputQuantity: data.outputQuantity!, outputUnit: data.outputUnit!,
        ...(data.instructions ? { instructions: data.instructions } : {}), requestKey: `ai-${proposalId}`,
        items: data.items.map((row) => ({ ingredientId: ids.get(row.key)!, quantity: row.gross, unit: row.unit, ...(row.net == null ? {} : { netAmount: row.net }) })),
      } as Parameters<PreparationProductionService['saveCard']>[0]);
      const id = (card as { id: string }).id;
      return { entity: { type: 'preparation', id }, createdIngredients: created,
        message: `Полуфабрикат «${data.name.trim()}» создан.${names.length ? ` Новые ингредиенты: ${names.join(', ')}.` : ''}`,
        links: [{ label: 'Открыть полуфабрикат', href: `?section=menu&view=preparations&editor=preparation&id=${id}` }, ...this.ingredientLinks(created)] };
    }
    if (data.kind === 'packaging') {
      const item = await this.ingredients.create({ name: data.name.trim(), unit: 'pcs', kind: 'packaging', chargePrice: data.chargePrice ?? null,
        ...(data.category ? { category: data.category } : {}) }, editor);
      const id = (item as { id: string }).id;
      return { entity: { type: 'ingredient', id }, message: `Упаковка «${data.name.trim()}» создана${data.chargePrice ? ` — ${data.chargePrice} сом за штуку` : ', бесплатная'}.`,
        links: [{ label: 'Открыть упаковки', href: '?section=menu&view=packaging' }] };
    }
    const item = await this.ingredients.create({ name: data.name.trim(), unit: data.unit, kind: 'raw', ...(data.category ? { category: data.category } : {}) }, editor);
    const id = (item as { id: string }).id;
    return { entity: { type: 'ingredient', id }, message: `Ингредиент «${data.name.trim()}» создан.`,
      links: [{ label: 'Открыть карточку ингредиента', href: `?section=menu&view=ingredients&editor=item&id=${id}` }] };
  }

  /** Записывает состав техкарты штатным сервисом: вместе с новыми карточками ингредиентов. */
  private async saveRecipe(actor: AiActor, proposalId: string, data: RecipeChangePayload, expectedVersion: number, created: Record<string, string>) {
    const editor = { id: actor.id, name: actor.name, role: actor.role };
    const current = await this.currentRecipe(actor, data.dishId);
    const before = new Map(current.rows.map((row) => [row.ingredientId!, row]));
    const { ids, names } = await this.ensureIngredients(actor, proposalId, data.items, created);
    const metadata = data.instructions != null || (data.outputQuantity && data.outputUnit) ? {
      ...current.metadata, ...(data.instructions != null ? { instructions: data.instructions } : {}),
      ...(data.outputQuantity && data.outputUnit ? { outputQuantity: data.outputQuantity, outputUnit: data.outputUnit } : {}),
    } : undefined;
    await this.recipes.saveDraft(data.dishId, {
      expectedVersion,
      items: data.items.map((row) => {
        const old = row.ingredientId ? before.get(row.ingredientId) : undefined;
        const same = old && old.gross === row.gross && old.unit === row.unit && old.net === row.net;
        const { carry } = row;
        const sizes = carry && !old && unitType(carry.unit) === unitType(row.unit) ? Object.entries(carry.variantAmounts) : [];
        return { ingredientId: ids.get(row.key)!, amount: row.gross, unit: row.unit, ...(same || row.net == null ? {} : { netAmount: row.net }),
          ...(carry && !old ? { warehouseId: carry.warehouseId, fromCommonWarehouse: carry.fromCommonWarehouse } : {}),
          ...(sizes.length ? { variantAmounts: Object.fromEntries(sizes.map(([id, value]) => [id, round6(fromBase(toBase(value, carry!.unit), row.unit))])) } : {}) };
      }),
      ...(metadata ? { metadata } : {}),
    }, editor);
    return { name: current.dish.name, names };
  }

  /** Техкарты записываются по одной; сохранённая отмечается сразу, поэтому повтор после сбоя продолжит с места остановки. */
  private async applyRecipeBatch(actor: AiActor, proposalId: string, payload: RecipeBatchPayload, basis: Record<string, unknown>, created: Record<string, string>) {
    const versions = basis.entries as Record<string, { dish: [string, string, number] }>;
    const fresh: string[] = [];
    let last = '';
    for (const entry of payload.entries) {
      if (!entry.include || entry.saved) continue;
      const { names } = await this.saveRecipe(actor, proposalId, entry.recipe, versions[entry.key].dish[2], created);
      fresh.push(...names);
      last = entry.recipe.dishId;
      entry.saved = true;
      await this.prisma.aiProposal.updateMany({ where: { id: proposalId, status: 'applying' }, data: { payload: json(payload) } });
    }
    const saved = payload.entries.filter((entry) => entry.saved).length;
    return {
      entity: { type: 'dish', id: last }, createdIngredients: created,
      message: `${payload.mode === 'swap' ? `Замена выполнена: ${payload.summary}, ${plural(saved, 'блюдо', 'блюда', 'блюд')}.` : `Сохранено: ${plural(saved, 'техкарта', 'техкарты', 'техкарт')}.`}${fresh.length ? ` Новые ингредиенты: ${fresh.join(', ')}.` : ''}`,
      links: [{ label: 'Открыть техкарты', href: '?section=menu&view=recipes' }, ...this.ingredientLinks(created)],
      ...(payload.mode === 'create' && aiCan(actor, 'reportFoodCost') ? { next: ['Покажи фудкост блюд'] } : {}),
    };
  }

  private ingredientLinks(created: Record<string, string>): AiLink[] {
    // An ingredient shared by several dishes is listed once per dish.
    const ids = [...new Set(Object.values(created))];
    if (ids.length > 1) return [{ label: 'Новые ингредиенты', href: '?section=menu&view=ingredients' }];
    return ids.map((id) => ({ label: 'Новый ингредиент', href: `?section=menu&view=ingredients&editor=item&id=${id}` }));
  }
}

type BasisRow = { ingredientId: string | null; gross: number; net: number | null; unit: UnitCode };
