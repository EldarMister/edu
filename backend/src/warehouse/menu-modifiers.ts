import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Optional, NotFoundException, Param, Put, Query } from '@nestjs/common';
import { ModifierSelectionMode, Prisma, Role } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { visibleMenuDish } from '../categories/menu-visibility';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { hasPermission, resolvePermissions } from '../common/permissions';
import { lockRecipeGraph, recipeAmount, recipeRowsForVariant } from './recipe-resolution';
import { archiveDishRecipe, type RecipeRevisionEditor } from './recipe-revisions';
import { assertUnitMatchesType, fromBase, normalizeUnit, toBase, UnitCode } from './units';
import { createHash } from 'node:crypto';
import { normalizeDishImage } from '../dishes/dish-image';
import { availableModifierStockTargets, listModifierStockTargets, readModifierStockTarget, type ModifierStockTarget } from './modifier-stock-target';

const OPTION_IMAGE_REF = /^\/dishes\/modifier-options\/([0-9a-f-]{36})\/image(?:\?.*)?$/i;

/** A copied set brings the photo link of its source option; the stored image is copied from that option. */
async function modifierOptionImage(tx: Prisma.TransactionClient, input: string | null, cafeId: string | null) {
  const source = input?.match(OPTION_IMAGE_REF)?.[1];
  if (source) return (await tx.menuModifierOption.findFirst({ where: { id: source, cafeId }, select: { imageUrl: true } }))?.imageUrl ?? null;
  return await normalizeDishImage(input ?? '') ?? null;
}

/** A light link to the option photo for the waiter and the QR menu; the editor gets the stored image itself. */
export function modifierOptionImageRef(id: string, imageUrl: string | null) {
  if (!imageUrl) return null;
  if (/^https?:\/\//i.test(imageUrl)) return imageUrl;
  return `/dishes/modifier-options/${id}/image?v=${createHash('sha1').update(imageUrl).digest('hex').slice(0, 12)}`;
}

class ModifierOptionDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @MaxLength(120) name: string;
  @IsNumber() @Min(0) @Max(1000000) price: number;
  @IsOptional() @IsString() ingredientId?: string | null;
  @IsOptional() @IsString() targetDishId?: string | null;
  @IsOptional() @IsString() replacesIngredientId?: string | null;
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsString() unit?: string;
  @IsOptional() @IsBoolean() fromCommonWarehouse?: boolean;
  @IsOptional() @IsString() warehouseId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxQuantity?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @IsOptional() @IsString() @MaxLength(1500000) imageUrl?: string | null;
}
class ModifierGroupDto {
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsBoolean() attach?: boolean;
  @IsOptional() @IsInt() @Min(1) version?: number;
  @ValidateIf((group: ModifierGroupDto) => !group.attach || group.name !== undefined)
  @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsEnum(ModifierSelectionMode) selectionMode?: ModifierSelectionMode;
  @IsOptional() @IsInt() @Min(0) @Max(100) minSelections?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxSelections?: number | null;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @ValidateIf((group: ModifierGroupDto) => !group.attach || group.options !== undefined)
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ModifierOptionDto) options?: ModifierOptionDto[];
}
export class MenuModifiersDto {
  @IsBoolean() allowIngredientExclusions: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(250) @IsString({ each: true }) excludableIngredientIds?: string[] | null;
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => ModifierGroupDto) groups: ModifierGroupDto[];
}
type ExclusionDish = {
  allowIngredientExclusions: boolean;
  excludableIngredientIds: Prisma.JsonValue | null;
  stockIngredientId: string | null;
  variants: { id: string; stockIngredientId: string | null; recipeMetadata?: Prisma.JsonValue }[];
  recipeItems: { ingredientId: string; variantId?: string | null; amount: Prisma.Decimal; variantAmounts: Prisma.JsonValue | null;
    ingredient: { id: string; name: string } }[];
};

function exclusionAllowlist(value: Prisma.JsonValue | null): string[] | null {
  // Null keeps the original recipe-wide permission on existing dishes.
  return value === null ? null : Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string') : [];
}

function servingIngredients(dish: ExclusionDish, variantId?: string | null) {
  const variant = variantId ? dish.variants.find(({ id }) => id === variantId) : null;
  if (variantId && !variant) throw new BadRequestException('Вариант не относится к выбранному блюду');
  if (dish.stockIngredientId || variant?.stockIngredientId) return [];
  const servingRows = (value?: ExclusionDish['variants'][number] | null) => recipeRowsForVariant(dish.recipeItems, value)
    .filter((row) => recipeAmount(row, value?.recipeMetadata == null ? value?.id : undefined).gt(0));
  const rows = variantId ? servingRows(variant)
    : [...servingRows(), ...dish.variants.filter((entry) => !entry.stockIngredientId).flatMap(servingRows)];
  return [...new Map(rows.map(({ ingredient }) => [ingredient.id, ingredient])).values()];
}

function excludableIngredients(dish: ExclusionDish, ingredients: { id: string; name: string }[]) {
  if (!dish.allowIngredientExclusions) return [];
  const ids = exclusionAllowlist(dish.excludableIngredientIds);
  return ids === null ? ingredients : ingredients.filter(({ id }) => ids.includes(id));
}

function modifierOrderGroup<T extends { isActive: boolean; replacesIngredientId: string | null; maxQuantity: number }>(
  group: { minSelections: number; options: T[] }, recipeNames: ReadonlyMap<string, string>,
) {
  const active = group.options.filter(({ isActive }) => isActive);
  const options = active.filter(({ replacesIngredientId }) => !replacesIngredientId || recipeNames.has(replacesIngredientId));
  if (options.length === active.length) return { options, minSelections: group.minSelections };
  const replacementTargets = new Set(options.flatMap(({ replacesIngredientId }) => replacesIngredientId ? [replacesIngredientId] : []));
  const capacity = options.reduce((total, option) => total + (option.replacesIngredientId ? 0 : option.maxQuantity), replacementTargets.size);
  return { options, minSelections: Math.min(group.minSelections, capacity) };
}
/** The modifiers a guest paid for, for the receipt: they explain why the dish costs more than in the menu. */
export function paidModifiers(selections: Prisma.JsonValue | null) {
  return (Array.isArray(selections) ? selections as unknown as ModifierSelectionSnapshot[] : [])
    .filter(({ price }) => Number(price) > 0)
    .map(({ name, quantity, price }) => ({ name, quantity, amount: new Prisma.Decimal(price).mul(quantity) }));
}

export type ModifierSelectionSnapshot = {
  optionId: string; groupId: string; name: string; quantity: number; price: string;
  ingredientId: string | null; amount: string; amountUnit: string; fromCommonWarehouse: boolean; warehouseId: string | null;
  stockTarget?: ModifierStockTarget;
  replacesIngredientId?: string;
  replacesIngredientName?: string;
};
export function selectionIdentity(options: unknown, exclusions: unknown) {
  return JSON.stringify({ options: (Array.isArray(options) ? options : []).map((option) => ({ optionId: option.optionId, quantity: option.quantity })).sort((a, b) => a.optionId.localeCompare(b.optionId)),
    exclusions: (Array.isArray(exclusions) ? exclusions : []).slice().sort() });
}

/** Resolve only catalog ids; all prices, ingredient quantities and routes are server snapshots. */
export async function resolveMenuSelections(tx: Prisma.TransactionClient, dishId: string,
  selections: { optionId: string; quantity: number }[] = [], exclusions: string[] = [], existing?: { dishVariantId: string | null; modifierSelections: Prisma.JsonValue | null; excludedIngredientIds: Prisma.JsonValue | null; excludedIngredientNames: Prisma.JsonValue | null }, variantId?: string | null) {
  if (new Set(selections.map((item) => item.optionId)).size !== selections.length || new Set(exclusions).size !== exclusions.length) throw new BadRequestException('Добавка или исключение указаны дважды');
  if (existing && existing.dishVariantId === (variantId ?? null) && selectionIdentity(selections, exclusions) === selectionIdentity(existing.modifierSelections, existing.excludedIngredientIds)) {
    const options = (existing.modifierSelections ?? []) as ModifierSelectionSnapshot[];
    return { options, exclusions, exclusionNames: (existing.excludedIngredientNames ?? []) as string[], price: options.reduce((sum, option) => sum.add(new Prisma.Decimal(option.price).mul(option.quantity)), new Prisma.Decimal(0)) };
  }
  const dish = await tx.dish.findUnique({ where: { id: dishId }, include: { modifierGroups: { include: { group: { include: { options: true } } } },
    variants: { select: { id: true, stockIngredientId: true, recipeMetadata: true } }, recipeItems: { include: { ingredient: { select: { id: true, name: true } } } } } });
  if (!dish) throw new NotFoundException('Блюдо не найдено');
  const groups = dish.modifierGroups.map(({ group }) => group);
  const byId = new Map(groups.flatMap((group) => group.options.map((option) => [option.id, option] as const)));
  const ingredients = servingIngredients(dish, variantId);
  const recipeNames = new Map(ingredients.map(({ id, name }) => [id, name]));
  const replaced = new Set<string>();
  const options: ModifierSelectionSnapshot[] = [];
  for (const selected of selections) {
    const option = byId.get(selected.optionId);
    if (!option || !option.isActive || !Number.isInteger(selected.quantity) || selected.quantity < 1 || selected.quantity > option.maxQuantity) throw new BadRequestException('Выберите доступную добавку и допустимое количество');
    const target = option.replacesIngredientId;
    const replacesIngredientName = target ? recipeNames.get(target) : undefined;
    if (target && (!option.ingredientId || !replacesIngredientName || selected.quantity !== 1 || replaced.has(target))) {
      throw new BadRequestException('В этой порции каждый ингредиент можно заменить только один раз');
    }
    if (target) replaced.add(target);
    options.push({ optionId: option.id, groupId: option.groupId, name: option.name, quantity: selected.quantity, price: option.price.toString(),
      ingredientId: option.ingredientId, amount: option.amount.toString(), amountUnit: option.amountUnit, fromCommonWarehouse: option.fromCommonWarehouse, warehouseId: option.warehouseId,
      ...(option.targetDishId && { stockTarget: await readModifierStockTarget(tx, option.targetDishId, [dishId]) }),
      ...(target && replacesIngredientName && { replacesIngredientId: target, replacesIngredientName }) });
  }
  for (const group of groups) {
    const count = options.filter((option) => option.groupId === group.id).reduce((sum, option) => sum + option.quantity, 0);
    const { minSelections } = modifierOrderGroup(group, recipeNames);
    if (count < minSelections || (group.maxSelections != null && count > group.maxSelections)) throw new BadRequestException(`Проверьте количество добавок в группе «${group.name}»`);
  }
  const roots = new Map(excludableIngredients(dish, ingredients).map(({ id, name }) => [id, name]));
  if (exclusions.some((id) => !roots.has(id))) throw new BadRequestException('Нельзя исключить выбранный ингредиент из этого блюда');
  return { options, exclusions, exclusionNames: exclusions.map((id) => roots.get(id)!), price: options.reduce((sum, option) => sum.add(new Prisma.Decimal(option.price).mul(option.quantity)), new Prisma.Decimal(0)) };
}

const modifierGroupDetails = {
  dishes: { select: { dish: { select: { id: true, name: true, archivedAt: true } } }, orderBy: { dishId: 'asc' } },
  options: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.MenuModifierGroupInclude;
type ModifierGroupDetails = Prisma.MenuModifierGroupGetPayload<{ include: typeof modifierGroupDetails }>;
type StoredOption = ModifierGroupDetails['options'][number];
type OptionValues = Omit<StoredOption, 'id' | 'groupId' | 'cafeId'>;

function usedBy(group: ModifierGroupDetails) {
  return group.dishes.flatMap(({ dish }) => dish.archivedAt ? [] : [{ id: dish.id, name: dish.name }]);
}

function optionDetails(option: StoredOption, publicView: boolean, targetNames?: ReadonlyMap<string, string>, photoRef = publicView) {
  return {
    id: option.id, name: option.name, price: Number(option.price), maxQuantity: option.maxQuantity,
    isActive: option.isActive, isDefault: option.isDefault, sortOrder: option.sortOrder,
    imageUrl: photoRef ? modifierOptionImageRef(option.id, option.imageUrl) : option.imageUrl,
    ...(option.replacesIngredientId && {
      replacesIngredientId: option.replacesIngredientId, replacesIngredientName: targetNames?.get(option.replacesIngredientId),
    }),
    ...(!publicView && {
      ingredientId: option.ingredientId, targetDishId: option.targetDishId,
      amount: fromBase(Number(option.amount), option.amountUnit as UnitCode), unit: option.amountUnit,
      fromCommonWarehouse: option.fromCommonWarehouse, warehouseId: option.warehouseId,
    }),
  };
}

async function normalizeOption(tx: Prisma.TransactionClient, option: ModifierOptionDto, existing: StoredOption | undefined,
  cafeId: string | null, index: number): Promise<OptionValues> {
  const name = option.name.trim();
  if (!name) throw new BadRequestException('Укажите название добавки');
  const ingredientId = option.ingredientId ?? null;
  const targetDishId = option.targetDishId === undefined ? existing?.targetDishId ?? null : option.targetDishId;
  const replacesIngredientId = option.replacesIngredientId === undefined ? existing?.replacesIngredientId ?? null : option.replacesIngredientId;
  if (targetDishId && (ingredientId || replacesIngredientId) || replacesIngredientId && (!ingredientId || ingredientId === replacesIngredientId)) {
    throw new BadRequestException('Укажите один складской источник добавки или другой ингредиент для замены');
  }
  let amount = new Prisma.Decimal(0);
  let amountUnit: UnitCode = 'pcs';
  if (ingredientId) {
    const preservesLink = existing?.ingredientId === ingredientId && (existing.isActive || option.isActive === false);
    const ingredient = await tx.ingredient.findFirst({ where: { id: ingredientId, cafeId, ...(!preservesLink && { isActive: true }) } });
    if (!ingredient) throw new BadRequestException('Складская позиция добавки недоступна');
    amountUnit = normalizeUnit(option.unit ?? ingredient.displayUnit);
    assertUnitMatchesType(amountUnit, ingredient.unitType);
  }
  if (targetDishId && option.unit !== undefined && normalizeUnit(option.unit) !== 'pcs') {
    throw new BadRequestException('Укажите расход позиции меню в штуках');
  }
  if (targetDishId && targetDishId !== existing?.targetDishId && !await tx.dish.findFirst({
    where: { id: targetDishId, cafeId }, select: { id: true },
  })) throw new BadRequestException('Складская позиция добавки недоступна');
  if (ingredientId || targetDishId) {
    amount = new Prisma.Decimal(option.amount ?? 0).mul(toBase(1, amountUnit)).toDecimalPlaces(3);
    if (amount.lte(0) || amount.gte(100000000000)) throw new BadRequestException('Укажите расход продукта для добавки');
  }
  const warehouseId = option.warehouseId ?? null;
  if (warehouseId && (!cafeId || !await tx.warehouse.findFirst({ where: { id: warehouseId, cafeId } }))) {
    throw new BadRequestException('Склад добавки не найден');
  }
  const imageUrl = option.imageUrl === undefined || option.imageUrl === existing?.imageUrl
    ? existing?.imageUrl ?? null : await modifierOptionImage(tx, option.imageUrl, cafeId);
  return {
    name, price: new Prisma.Decimal(option.price).toDecimalPlaces(2), ingredientId, targetDishId, replacesIngredientId,
    amount, amountUnit, fromCommonWarehouse: option.fromCommonWarehouse ?? false, warehouseId,
    maxQuantity: replacesIngredientId ? 1 : option.maxQuantity ?? 1,
    isActive: option.isActive ?? true, isDefault: option.isDefault ?? existing?.isDefault ?? false,
    sortOrder: option.sortOrder ?? index, imageUrl,
  };
}

function sameOption(values: OptionValues, old: StoredOption) {
  return Object.entries(values).every(([key, value]) => {
    const previous = old[key as keyof OptionValues];
    return value instanceof Prisma.Decimal ? value.equals(previous as Prisma.Decimal) : value === previous;
  });
}

async function assertGroupFitsDishes(tx: Prisma.TransactionClient, options: readonly OptionValues[], dishIds: string[]) {
  const stockIds = new Set(options.flatMap(({ targetDishId, isActive }) => targetDishId && isActive ? [targetDishId] : []));
  for (const targetId of stockIds) await readModifierStockTarget(tx, targetId, dishIds);
  const replacementIds = new Set(options.flatMap(({ replacesIngredientId }) => replacesIngredientId ? [replacesIngredientId] : []));
  if (!replacementIds.size) return;
  const dishes = await tx.dish.findMany({ where: { id: { in: dishIds } }, select: {
    name: true, isSet: true, stockIngredientId: true, recipeItems: { select: { ingredientId: true } },
  } });
  for (const dish of dishes) {
    const recipeIds = new Set(dish.recipeItems.map(({ ingredientId }) => ingredientId));
    if (dish.isSet || dish.stockIngredientId || [...replacementIds].some((id) => !recipeIds.has(id))) {
      throw new BadRequestException(`Позиция для замены должна входить в состав техкарты «${dish.name}»`);
    }
  }
}

function assertGroupVersion(group: ModifierGroupDetails, input: ModifierGroupDto, requiresVersion = group.dishes.length > 1) {
  if (input.version !== group.version && (input.version !== undefined || requiresVersion)) {
    throw new ConflictException('Набор модификаторов уже изменён. Обновите страницу перед сохранением.');
  }
}

const dishWithModifiers = {
  modifierGroups: { orderBy: [{ sortOrder: 'asc' }, { groupId: 'asc' }], include: { group: { include: modifierGroupDetails } } },
  variants: { select: { id: true, stockIngredientId: true, recipeMetadata: true } },
  recipeItems: { include: { ingredient: { select: { id: true, name: true } } } },
} satisfies Prisma.DishInclude;
type DishWithModifiers = Prisma.DishGetPayload<{ include: typeof dishWithModifiers }>;

@Injectable()
export class MenuModifiersService {
  constructor(private prisma: PrismaService, @Optional() private events?: EventsGateway) {}
  async get(dishId: string, publicView = false, variantId?: string) {
    const where = { id: dishId, ...(publicView ? visibleMenuDish : { archivedAt: null }) };
    const dish = await this.prisma.dish.findUnique({ where, include: dishWithModifiers });
    if (!dish) throw new NotFoundException('Блюдо не найдено');
    return this.view(dish, publicView, variantId);
  }

  /** What the till asks for dish by dish, for the whole menu: it is needed when the internet is gone. The key is the dish and the size. */
  async all() {
    const dishes = await this.prisma.dish.findMany({
      where: { AND: [visibleMenuDish, { OR: [{ modifierGroups: { some: {} } }, { allowIngredientExclusions: true }] }] }, include: dishWithModifiers,
    });
    const known: Record<string, Awaited<ReturnType<MenuModifiersService['view']>>> = {};
    for (const dish of dishes) {
      for (const variantId of [undefined, ...dish.variants.map(({ id }) => id)]) known[dish.id + '|' + (variantId ?? '')] = await this.view(dish, true, variantId);
    }
    return known;
  }

  private async view(dish: DishWithModifiers, publicView: boolean, variantId?: string) {
    const dishId = dish.id;
    const ingredients = servingIngredients(dish, variantId);
    const targetNames = new Map(ingredients.map(({ id, name }) => [id, name]));
    const availableTargets = publicView ? await availableModifierStockTargets(this.prisma, dish.modifierGroups.flatMap(({ group }) =>
      group.options.flatMap(({ targetDishId, isActive }) => targetDishId && isActive ? [targetDishId] : []))) : null;
    return { dishId, allowIngredientExclusions: dish.allowIngredientExclusions,
      ...(!publicView && { excludableIngredientIds: exclusionAllowlist(dish.excludableIngredientIds) }),
      excludableIngredients: excludableIngredients(dish, ingredients),
      groups: dish.modifierGroups.map(({ group, sortOrder }) => {
        const { options, minSelections } = publicView ? modifierOrderGroup(group, targetNames) : group;
        return { id: group.id, name: group.name, selectionMode: group.selectionMode,
          minSelections, maxSelections: group.maxSelections, sortOrder,
          ...(!publicView && { version: group.version, usedBy: usedBy(group) }),
          options: options.filter(({ targetDishId }) => !targetDishId || !availableTargets || availableTargets.has(targetDishId))
            .map((option) => optionDetails(option, publicView, targetNames)) };
      }) };
  }
  async groups() {
    const groups = await this.prisma.menuModifierGroup.findMany({
      where: { dishes: { some: { dish: { archivedAt: null } } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 500,
      include: modifierGroupDetails,
    });
    return groups.map((group) => {
      const uses = usedBy(group);
      return { id: group.id, name: group.name, selectionMode: group.selectionMode, version: group.version,
        dishId: uses[0]?.id, dishName: uses[0]?.name, usedBy: uses,
        minSelections: group.minSelections, maxSelections: group.maxSelections,
        options: group.options.map((option) => optionDetails(option, false, undefined, true)) };
    });
  }
  stockTargets(costIds: string[]) {
    return listModifierStockTargets(this.prisma, costIds);
  }
  async save(dishId: string, dto: MenuModifiersDto, editor?: RecipeRevisionEditor) {
    await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await this.saveInTransaction(tx, dishId, dto, true, editor);
    });
    this.events?.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId });
    return this.get(dishId);
  }
  async saveInTransaction(tx: Prisma.TransactionClient, dishId: string, dto: MenuModifiersDto, archive = true, editor?: RecipeRevisionEditor) {
    const dish = await tx.dish.findUnique({ where: { id: dishId, archivedAt: null }, include: {
      recipeItems: { select: { ingredientId: true } },
      stockIngredient: { select: { isPrepared: true } },
      modifierGroups: { include: { group: { include: modifierGroupDetails } } },
    } });
    if (!dish) throw new NotFoundException('Блюдо не найдено');
    const exclusionIds = dto.excludableIngredientIds;
    if (Array.isArray(exclusionIds) && (new Set(exclusionIds).size !== exclusionIds.length
      || exclusionIds.some((id) => !dish.recipeItems.some((row) => row.ingredientId === id)))) {
      throw new BadRequestException('Выберите ингредиенты, которые входят в состав блюда');
    }
    const addsModifiers = !dish.modifierGroups.length && dto.groups.length > 0;
    const enablesExclusions = dto.allowIngredientExclusions && !dish.allowIngredientExclusions;
    if ((addsModifiers || enablesExclusions) && await tx.menuModifierOption.findFirst({
      where: { targetDishId: dishId, isActive: true, group: { dishes: { some: {} } } }, select: { id: true },
    })) throw new BadRequestException('Эта позиция уже используется как складской источник модификатора');
    if (archive) await archiveDishRecipe(tx, dishId, editor, 'full');

    const groups = new Map(dish.modifierGroups.map((attachment) => [attachment.groupId, attachment]));
    const keptGroups = new Set<string>();
    const changedOtherDishes = new Set<string>();
    for (const [index, input] of dto.groups.entries()) {
      if (input.id && keptGroups.has(input.id)) throw new BadRequestException('Набор модификаторов указан дважды');
      const attachment = input.id ? groups.get(input.id) : undefined;
      if (!attachment && (dish.isWeighted || dish.stockIngredient?.isPrepared)) {
        throw new BadRequestException(dish.isWeighted ? 'Новые модификаторы недоступны для весовой техкарты'
          : 'Новые модификаторы недоступны для техкарты с готовым блюдом');
      }
      const sortOrder = input.sortOrder ?? index;
      let groupId: string;
      if (input.attach) {
        const group = attachment?.group ?? (input.id && await tx.menuModifierGroup.findFirst({
          where: { id: input.id, cafeId: dish.cafeId, dishes: { some: { dish: { archivedAt: null } } } },
          include: modifierGroupDetails,
        }));
        if (!group) throw new BadRequestException('Набор модификаторов недоступен');
        assertGroupVersion(group, input, true);
        if (!attachment) await assertGroupFitsDishes(tx, group.options, [dishId]);
        groupId = group.id;
      } else {
        if (input.id && !attachment) throw new BadRequestException('Сначала привяжите набор модификаторов из каталога');
        groupId = await this.saveGroup(tx, dish, input, attachment?.group, changedOtherDishes, editor);
      }
      keptGroups.add(groupId);
      if (!attachment) {
        await tx.menuModifierGroupDish.create({ data: { dishId, groupId, cafeId: dish.cafeId, sortOrder } });
      } else if (attachment.sortOrder !== sortOrder) {
        await tx.menuModifierGroupDish.update({ where: { dishId_groupId: { dishId, groupId } }, data: { sortOrder } });
      }
    }
    const removed = [...groups.keys()].filter((id) => !keptGroups.has(id));
    if (removed.length) {
      await tx.menuModifierGroupDish.deleteMany({ where: { dishId, groupId: { in: removed } } });
      await removeUnusedModifierGroups(tx, removed);
    }
    await tx.dish.update({ where: { id: dishId }, data: { allowIngredientExclusions: dto.allowIngredientExclusions,
      ...(exclusionIds !== undefined && { excludableIngredientIds: exclusionIds ?? Prisma.DbNull }),
      ...(archive ? { recipeVersion: { increment: 1 } } : {}) } });
    if (changedOtherDishes.size) await tx.dish.updateMany({
      where: { id: { in: [...changedOtherDishes] } }, data: { recipeVersion: { increment: 1 } },
    });
  }

  private async saveGroup(tx: Prisma.TransactionClient, dish: { id: string; cafeId: string | null },
    input: ModifierGroupDto, group: ModifierGroupDetails | undefined, changedOtherDishes: Set<string>, editor?: RecipeRevisionEditor) {
    const name = input.name?.trim();
    if (!name || !input.options) throw new BadRequestException('Проверьте название и добавки набора модификаторов');
    const minSelections = input.minSelections ?? 0;
    const maxSelections = input.maxSelections ?? null;
    const selectionMode = input.selectionMode ?? (minSelections === 1 && maxSelections === 1 ? 'single' : 'multiple');
    if (maxSelections != null && maxSelections < minSelections) throw new BadRequestException('Максимум добавок меньше минимума');
    if (selectionMode === 'single' && (minSelections !== 1 || maxSelections !== 1)) {
      throw new BadRequestException('Для набора «Только один» укажите выбор одного модификатора');
    }
    const priorOptions = new Map(group?.options.map((option) => [option.id, option]));
    const options = [];
    const keptIds = new Set<string>();
    for (const [index, option] of input.options.entries()) {
      const previous = option.id ? priorOptions.get(option.id) : undefined;
      if (option.id && (!previous || keptIds.has(option.id))) throw new BadRequestException('Проверьте идентификатор добавки');
      if (option.id) keptIds.add(option.id);
      options.push({ previous, values: await normalizeOption(tx, option, previous, dish.cafeId, index) });
    }
    const active = options.map(({ values }) => values).filter(({ isActive }) => isActive);
    const replacementCount = new Set(active.flatMap(({ replacesIngredientId }) => replacesIngredientId ? [replacesIngredientId] : [])).size;
    const additiveCapacity = active.reduce((sum, option) => sum + (option.replacesIngredientId ? 0 : option.maxQuantity), 0);
    if (replacementCount + additiveCapacity < minSelections) throw new BadRequestException('Недостаточно доступных добавок для обязательного выбора');
    const chosen = active.filter(({ isDefault }) => isDefault);
    if (maxSelections != null && chosen.length > maxSelections) {
      throw new BadRequestException(`В наборе «${name}» отмечено «Выбран сразу» больше, чем можно выбрать`);
    }
    const chosenReplacements = chosen.flatMap(({ replacesIngredientId }) => replacesIngredientId ? [replacesIngredientId] : []);
    if (new Set(chosenReplacements).size !== chosenReplacements.length) {
      throw new BadRequestException(`В наборе «${name}» сразу выбраны две замены одного ингредиента`);
    }
    const data = { name, minSelections, maxSelections, selectionMode };
    const unchanged = group && group.name === name && group.selectionMode === selectionMode
      && group.minSelections === minSelections && group.maxSelections === maxSelections && group.options.length === options.length
      && options.every(({ previous, values }) => previous && sameOption(values, previous));
    if (unchanged) return group.id;
    if (group) assertGroupVersion(group, input);
    const otherDishIds = group?.dishes.map(({ dish }) => dish.id).filter((id) => id !== dish.id) ?? [];
    await assertGroupFitsDishes(tx, options.map(({ values }) => values), [dish.id, ...otherDishIds]);
    for (const id of otherDishIds) {
      if (changedOtherDishes.has(id)) continue;
      await archiveDishRecipe(tx, id, editor, 'full', true);
      changedOtherDishes.add(id);
    }
    const groupId = group
      ? (await tx.menuModifierGroup.update({ where: { id: group.id }, data: { ...data, version: { increment: 1 } } })).id
      : (await tx.menuModifierGroup.create({ data: { ...data, cafeId: dish.cafeId } })).id;
    const removedIds = group?.options.filter(({ id }) => !keptIds.has(id)).map(({ id }) => id) ?? [];
    if (removedIds.length) await tx.menuModifierOption.deleteMany({ where: { groupId, id: { in: removedIds } } });
    for (const { previous, values } of options) {
      if (!previous) await tx.menuModifierOption.create({ data: { ...values, cafeId: dish.cafeId, groupId } });
      else if (!sameOption(values, previous)) await tx.menuModifierOption.update({ where: { id: previous.id }, data: values });
    }
    return groupId;
  }
}

export async function removeUnusedModifierGroups(tx: Prisma.TransactionClient, ids: string[]) {
  if (ids.length) await tx.menuModifierGroup.deleteMany({ where: { id: { in: ids }, dishes: { none: {} } } });
}

@Controller('admin/warehouse/dishes')
@Roles(Role.OWNER, Role.ADMIN, Role.KITCHEN, Role.BAR)
@RequirePermission('sections.warehouse')
export class MenuModifiersController {
  constructor(private modifiers: MenuModifiersService) {}
  /** Shared sets used by tech cards in this cafe. */
  @Get('modifier-groups') groups() { return this.modifiers.groups(); }
  @Get('modifier-dishes') stockTargets(@CurrentUser() user: AuthUser, @Query('costIds') costIds?: string) {
    const showCosts = hasPermission(resolvePermissions(user.role as Role, user.permissions), 'actions.warehouseCosts');
    const ids = showCosts && typeof costIds === 'string'
      ? [...new Set(costIds.split(',').map((id) => id.trim()).filter((id) => id.length > 0 && id.length <= 100))].slice(0, 100) : [];
    return this.modifiers.stockTargets(ids);
  }
  @Get(':id/modifiers') get(@Param('id') id: string) { return this.modifiers.get(id); }
  @Put(':id/modifiers') @RequirePermission('actions.warehouseRecipes')
  save(@Param('id') id: string, @Body() dto: MenuModifiersDto, @CurrentUser() user: AuthUser) {
    return this.modifiers.save(id, dto, user);
  }
}
