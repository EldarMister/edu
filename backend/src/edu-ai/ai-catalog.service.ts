import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RecipesService } from '../warehouse/recipes.service';
import { unitLabel, type UnitCode } from '../warehouse/units';
import { aiCan, aiSeesCosts, type AiActor } from './ai-access';
import { nameScore } from './ai-text';

export type CatalogType = 'dish' | 'ingredient' | 'preparation' | 'packaging' | 'package' | 'category' | 'supplier';
export interface CatalogHit { id: string; type: CatalogType; name: string; score: number; details?: Record<string, unknown> }

const top = <T extends { score: number; name: string }>(rows: T[], limit: number) =>
  rows.filter((row) => row.score > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru')).slice(0, limit);

/**
 * Поиск по карточкам текущего заведения для модели. Каждый запрос ограничен cafeId пользователя
 * и теми разделами, которые ему открыты в админке.
 */
@Injectable()
export class AiCatalogService {
  constructor(private readonly prisma: PrismaService, private readonly recipes: RecipesService) {}

  /** Ингредиенты заведения для выбора в редактируемом превью (состав техкарты, строки накладной). */
  async ingredientOptions(actor: AiActor) {
    if (!aiCan(actor, 'stockRead')) return [];
    const rows = await this.prisma.ingredient.findMany({
      where: { cafeId: actor.cafeId!, isActive: true }, orderBy: { name: 'asc' }, take: 5000,
      select: { id: true, name: true, displayUnit: true, unitType: true, isPrepared: true, preparationMode: true },
    });
    return rows.map((row) => ({ id: row.id, name: row.name, unit: row.displayUnit, unitLabel: unitLabel(row.displayUnit as UnitCode), unitType: row.unitType,
      prepared: row.isPrepared, virtual: row.preparationMode === 'virtual' }));
  }

  async search(actor: AiActor, query: string, types: CatalogType[], limit = 8): Promise<CatalogHit[]> {
    const cafeId = actor.cafeId!;
    const wanted = new Set(types.length ? types : ['dish', 'ingredient', 'preparation'] as CatalogType[]);
    const stock = aiCan(actor, 'stockRead');
    const hits: CatalogHit[] = [];
    if (wanted.has('dish') || wanted.has('category')) {
      if (wanted.has('dish')) {
        const dishes = await this.prisma.dish.findMany({
          where: { cafeId, archivedAt: null },
          select: { id: true, name: true, price: true, catalogKind: true, isSet: true, isActive: true, category: { select: { name: true } },
            _count: { select: { recipeItems: true } } },
        });
        hits.push(...top(dishes.map((dish) => ({
          id: dish.id, type: 'dish' as const, name: dish.name, score: nameScore(query, dish.name),
          details: { category: dish.category?.name ?? null, price: Number(dish.price), kind: dish.isSet ? 'set' : dish.catalogKind === 'goods' ? 'goods' : 'dish',
            hasRecipe: dish._count.recipeItems > 0, ...(dish.isActive ? {} : { hidden: true }) },
        })), limit));
      }
      if (wanted.has('category')) {
        const categories = await this.prisma.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true }, orderBy: { sortOrder: 'asc' } });
        hits.push(...top(categories.map((category) => ({ id: category.id, type: 'category' as const, name: category.name, score: nameScore(query, category.name) })), 30));
      }
    }
    if (stock && (wanted.has('ingredient') || wanted.has('preparation') || wanted.has('packaging'))) {
      const ingredients = await this.prisma.ingredient.findMany({
        where: { cafeId, isActive: true },
        select: { id: true, name: true, displayUnit: true, kind: true, isPrepared: true, category: true, chargePrice: true },
      });
      // Упаковка для заказов — отдельный список «Упаковки», а не ингредиенты.
      const typeOf = (row: { kind: string; isPrepared: boolean }) => row.kind === 'packaging' ? 'packaging' : row.isPrepared ? 'preparation' : 'ingredient';
      for (const type of ['ingredient', 'preparation', 'packaging'] as const) {
        if (!wanted.has(type)) continue;
        hits.push(...top(ingredients.filter((row) => typeOf(row) === type).map((row) => ({
          id: row.id, type, name: row.name, score: nameScore(query, row.name),
          details: { unit: row.displayUnit, kind: row.kind, category: row.category ?? null,
            ...(type === 'packaging' ? { chargePrice: row.chargePrice == null ? null : Number(row.chargePrice) } : {}) },
        })), limit));
      }
    }
    if (stock && wanted.has('package')) {
      const packages = await this.prisma.warehousePackage.findMany({ where: { cafeId, isActive: true }, select: { id: true, name: true, unit: true, quantity: true } });
      hits.push(...top(packages.map((row) => ({ id: row.id, type: 'package' as const, name: row.name, score: nameScore(query, row.name),
        details: { unit: row.unit, quantity: Number(row.quantity) } })), limit));
    }
    if (stock && wanted.has('supplier')) {
      const suppliers = await this.prisma.warehouseSupplier.findMany({ where: { cafeId, isActive: true }, select: { id: true, name: true } });
      hits.push(...top(suppliers.map((row) => ({ id: row.id, type: 'supplier' as const, name: row.name, score: nameScore(query, row.name) })), limit));
    }
    return hits;
  }

  /** Текущая техкарта блюда в виде, удобном модели. Себестоимость — только тем, кому она открыта. */
  async recipe(actor: AiActor, dishId: string) {
    const dish = await this.prisma.dish.findFirst({
      where: { id: dishId, cafeId: actor.cafeId!, archivedAt: null },
      select: { id: true, name: true, price: true, catalogKind: true, isSet: true, recipeVersion: true, stockIngredientId: true,
        category: { select: { id: true, name: true } }, variants: { select: { id: true, name: true, price: true }, orderBy: { sortOrder: 'asc' } } },
    });
    if (!dish) throw new NotFoundException('Блюдо не найдено');
    const recipe = await this.recipes.getMenuRecipe(dish.id);
    const costs = aiSeesCosts(actor);
    const metadata = (recipe.metadata ?? {}) as { instructions?: string };
    return {
      dish,
      editable: dish.catalogKind !== 'goods' && !dish.isSet && !dish.stockIngredientId,
      items: recipe.items.map((item) => ({
        ingredientId: item.ingredientId, name: item.name, gross: item.amount, net: item.netAmount, unit: item.amountUnit as UnitCode,
        unitLabel: unitLabel(item.amountUnit as UnitCode), isPrepared: item.isPrepared, isActive: item.isActive,
        lineCost: costs ? item.lineCost : null,
      })),
      output: recipe.output ?? null,
      instructions: typeof metadata.instructions === 'string' ? metadata.instructions : '',
      price: recipe.price,
      foodCost: costs ? recipe.foodCost : null,
      foodCostPercent: costs ? recipe.foodCostPercent : null,
      missingCosts: costs ? recipe.missingCosts : [],
    };
  }
}
