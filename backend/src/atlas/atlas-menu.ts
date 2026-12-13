import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { visibleMenuCategory, visibleMenuDish } from '../categories/menu-visibility';
import { sourceCatalog } from '../orders/source-catalog';
import { projectDishStock } from '../warehouse/dish-stock-projection';
import { MenuModifiersService } from '../warehouse/menu-modifiers';

/**
 * Выгрузка меню EDU POS для Atlas. Формат — тот же, что принимает импорт меню в кабинете
 * кафе Atlas: категории и блюда с вариантами, добавками, временем готовки и скидкой.
 * Наличие считается как на кассе: стоп-лист блюда и остаток по складу (0 — блюда нет).
 */

export interface AtlasMenuGroup {
  id: string;
  name: string;
  minSelections: number;
  maxSelections: number;
  options: { id: string; name: string; price: number; isActive: boolean }[];
}

export interface AtlasMenuDish {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string | null;
  cookingTime: number | null;
  isAvailable: boolean;
  sortOrder: number;
  discountType: string;
  discountValue: number;
  isWeighted: boolean;
  weightedMeasure: string;
  weightedPriceBase: number;
  unit: string;
  variants: { id: string; name: string; price: number; sortOrder: number; isAvailable: boolean }[];
  modifierGroups: AtlasMenuGroup[];
}

export interface AtlasMenu {
  source: 'edu-pos';
  categories: { id: string; name: string; sortOrder: number }[];
  dishes: AtlasMenuDish[];
}

/** Добавки блюд читаются по одному блюду — между изменениями меню берутся из памяти. */
export type ModifierCache = Map<string, AtlasMenuGroup[]>;

const MODIFIER_READS_IN_PARALLEL = 8;

export async function buildAtlasMenu(
  prisma: PrismaService,
  cafeId: string,
  options: { orderSourceId: string | null; imageBase: string | null; modifiers: ModifierCache },
): Promise<{ menu: AtlasMenu; hash: string }> {
  const [categories, rows, catalog] = await Promise.all([
    prisma.category.findMany({
      where: { cafeId, ...visibleMenuCategory },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true },
    }),
    prisma.dish.findMany({
      where: { cafeId, ...visibleMenuDish },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      // Без imageUrl: фото хранится в базе целиком, сюда нужен только признак «есть фото».
      select: {
        id: true, categoryId: true, name: true, description: true, price: true, updatedAt: true,
        discountType: true, discountValue: true, cookingTime: true, cookingTimeSeconds: true,
        isAvailable: true, isWeighted: true, weightedMeasure: true, weightedPriceBase: true, unit: true,
        prepStation: true, stockIngredientId: true, stockAmount: true,
        category: { select: { prepStation: true } },
        variants: {
          orderBy: { sortOrder: 'asc' },
          select: { id: true, name: true, price: true, sortOrder: true, stockIngredientId: true, stockAmount: true },
        },
        _count: { select: { modifierGroups: true } },
      },
    }),
    options.orderSourceId ? sourceCatalog(prisma, options.orderSourceId) : null,
  ]);
  const dishes = catalog ? rows.filter(catalog.visible) : rows;
  const [stock, photos] = await Promise.all([
    projectDishStock(prisma, dishes),
    // Начало и размер строки с фото читаются без распаковки самого изображения.
    options.imageBase && dishes.length
      ? prisma.$queryRaw<{ id: string; head: string; size: number }[]>`
          SELECT id, substr(image_url, 1, 8) AS head, octet_length(image_url)::int AS size
          FROM dishes WHERE cafe_id = ${cafeId} AND image_url IS NOT NULL AND id IN (${Prisma.join(dishes.map((dish) => dish.id))})`
      : ([] as { id: string; head: string; size: number }[]),
  ]);
  // Старые блюда могли хранить внешнюю ссылку вместо загруженного фото — она передаётся как есть.
  const linked = photos.filter((row) => row.head === 'https://').map((row) => row.id);
  const links = linked.length
    ? await prisma.dish.findMany({ where: { cafeId, id: { in: linked } }, select: { id: true, imageUrl: true } })
    : [];
  const linkById = new Map(links.map((row) => [row.id, row.imageUrl]));
  const photoById = new Map(photos.map((row) => [row.id, row]));

  // Добавки: только для блюд, у которых они есть и которых ещё нет в памяти.
  const missing = dishes.filter((dish) => dish._count.modifierGroups > 0 && !options.modifiers.has(dish.id));
  const reader = new MenuModifiersService(prisma);
  for (let index = 0; index < missing.length; index += MODIFIER_READS_IN_PARALLEL) {
    await Promise.all(missing.slice(index, index + MODIFIER_READS_IN_PARALLEL).map(async (dish) => {
      const { groups } = await reader.get(dish.id, true);
      options.modifiers.set(dish.id, groups
        .map((group) => {
          const active = group.options.filter((option) => option.isActive);
          const max = group.selectionMode === 'single' ? 1 : Math.min(group.maxSelections ?? active.length, active.length);
          return {
            id: group.id,
            name: group.name,
            minSelections: Math.min(group.minSelections, Math.max(max, 0)),
            maxSelections: Math.max(max, 1),
            options: active.map((option) => ({ id: option.id, name: option.name, price: Number(option.price), isActive: true })),
          };
        })
        .filter((group) => group.options.length > 0));
    }));
  }

  const categoryOrder = new Map(categories.map((category, index) => [category.id, index]));
  const ordered = dishes
    .filter((dish) => categoryOrder.has(dish.categoryId))
    .map((dish, index) => ({ dish, index }))
    .sort((a, b) => categoryOrder.get(a.dish.categoryId)! - categoryOrder.get(b.dish.categoryId)! || a.index - b.index);

  const menu: AtlasMenu = {
    source: 'edu-pos',
    categories: categories.map((category, index) => ({ id: category.id, name: category.name, sortOrder: index })),
    dishes: ordered.map(({ dish }, index): AtlasMenuDish => {
      const projected = stock.get(dish.id)!;
      const inStock = (value: number | null | undefined) => value === null || value === undefined || value > 0;
      const variants = dish.isWeighted ? [] : dish.variants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        price: Number(catalog ? catalog.variantPrice(variant) : variant.price),
        sortOrder: variant.sortOrder,
        isAvailable: inStock(projected.variantStocks.get(variant.id)),
      }));
      const available = dish.isAvailable && (variants.length ? variants.some((variant) => variant.isAvailable) : inStock(projected.stock));
      return {
        id: dish.id,
        categoryId: dish.categoryId,
        name: dish.name,
        description: dish.description ?? '',
        price: Number(catalog ? catalog.dishPrice(dish) : dish.price),
        imageUrl: !photoById.has(dish.id) ? null
          : linkById.get(dish.id) ?? `${options.imageBase}/dishes/${dish.id}/image?v=${dish.updatedAt.getTime()}`,
        cookingTime: dish.cookingTime === null && !dish.cookingTimeSeconds ? null : (dish.cookingTime ?? 0) + (dish.cookingTimeSeconds > 0 ? 1 : 0),
        isAvailable: available,
        sortOrder: index,
        discountType: dish.discountType,
        discountValue: Number(dish.discountValue),
        isWeighted: dish.isWeighted,
        weightedMeasure: dish.weightedMeasure,
        weightedPriceBase: dish.weightedPriceBase,
        unit: dish.unit,
        variants,
        modifierGroups: dish._count.modifierGroups > 0 ? options.modifiers.get(dish.id) ?? [] : [],
      };
    }),
  };

  // Отпечаток выгрузки: меню отправляется в Atlas, только когда он изменился. Ссылка на фото
  // содержит время правки блюда (оно меняется при любой правке), поэтому в отпечаток вместо
  // ссылки входит размер фото: новое фото меняет отпечаток, правка названия — тоже, а
  // холостая запись блюда — нет.
  const stable = {
    ...menu,
    dishes: menu.dishes.map((dish) => ({ ...dish, imageUrl: linkById.get(dish.id) ?? photoById.get(dish.id)?.size ?? null })),
  };
  return { menu, hash: createHash('sha256').update(JSON.stringify(stable)).digest('hex') };
}

