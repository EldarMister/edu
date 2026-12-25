import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { decodeDishImage, dishImageRef } from './dish-image';
import { MenuModifiersService } from '../warehouse/menu-modifiers';
import { projectDishStock } from '../warehouse/dish-stock-projection';
import { visibleMenuDish } from '../categories/menu-visibility';
import { requirePosOrderSource, sourceCatalog } from '../orders/source-catalog';

@Injectable()
export class DishesService {
  constructor(private prisma: PrismaService) {}

  modifiers(id: string, variantId?: string) { return new MenuModifiersService(this.prisma).get(id, true, variantId); }
  allModifiers() { return new MenuModifiersService(this.prisma).all(); }

  /** Активные блюда для меню официанта. Можно фильтровать по категории и поиску. */
  async findAll(params: { categoryId?: string; search?: string; orderSourceId?: string; orderId?: string }) {
    const source = params.orderSourceId && await requirePosOrderSource(this.prisma, params.orderSourceId, params.orderId);
    const catalog = source ? await sourceCatalog(this.prisma, source.id) : null;
    const where: Prisma.DishWhereInput = {
      ...visibleMenuDish,
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.search
        ? { name: { contains: params.search, mode: 'insensitive' } }
        : {}),
    };

    const rows = await this.prisma.dish.findMany({
      where,
      // Популярность — главный ключ: в «Все» самые заказываемые блюда поднимаются
      // наверх по всему меню. Раньше первичной была сортировка по categoryId, из-за
      // чего «Все» показывал просто первую по uuid категорию, игнорируя популярность.
      orderBy: [{ popularityScore: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        categoryId: true,
        name: true,
        description: true,
        price: true,
        imageUrl: true,
        updatedAt: true,
        discountType: true,
        discountValue: true,
        isAvailable: true,
        isSet: true,
        isWeighted: true,
        allowIngredientExclusions: true,
        excludableIngredientIds: true,
        _count: { select: { modifierGroups: true } },
        weightedMeasure: true,
        weightedPriceBase: true,
        prepStation: true,
        category: { select: { prepStation: true } },
        stockIngredientId: true,
        stockAmount: true,
        variants: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            name: true,
            price: true,
            sortOrder: true,
            stockIngredientId: true,
            stockAmount: true,
          },
        },
        setComponents: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            quantity: true,
            removable: true,
            replaceable: true,
            dishVariantId: true,
            dish: { select: { id: true, name: true, price: true } },
            dishVariant: { select: { id: true, name: true, price: true } },
          },
        },
      },
    });

    // Вместо тяжёлого base64 отдаём лёгкую ссылку на картинку блюда.
    const dishes = catalog ? rows.filter(catalog.visible) : rows;
    const stock = await projectDishStock(this.prisma, dishes);
    return dishes.map(({ updatedAt, stockIngredientId, stockAmount, category, _count, variants, excludableIngredientIds, ...d }) => {
      const allowIngredientExclusions = d.allowIngredientExclusions
        && (!Array.isArray(excludableIngredientIds) || excludableIngredientIds.length > 0);
      return {
        ...d,
        price: catalog ? catalog.dishPrice(d) : d.price,
        setComponents: catalog ? d.setComponents.map(component => ({
          ...component,
          dish: { ...component.dish, price: catalog.dishPrice(component.dish) },
          dishVariant: component.dishVariant && { ...component.dishVariant, price: catalog.variantPrice(component.dishVariant) },
        })) : d.setComponents,
        trackInventory: stock.get(d.id)!.trackInventory,
        stock: stock.get(d.id)!.stock,
        variants: variants.map(({ stockIngredientId, stockAmount, ...variant }) => ({
          ...variant, price: catalog ? catalog.variantPrice(variant) : variant.price, stock: stock.get(d.id)!.variantStocks.get(variant.id) ?? null,
        })),
        allowIngredientExclusions,
        hasModifiers: _count.modifierGroups > 0 || allowIngredientExclusions,
        imageUrl: dishImageRef(d.id, updatedAt, d.imageUrl),
      };
    });
  }

  /** Фото блюда как бинарь (для эндпоинта-картинки). */
  async getModifierOptionImage(id: string): Promise<{ buffer: Buffer; mime: string } | null> {
    const option = await this.prisma.menuModifierOption.findUnique({ where: { id }, select: { imageUrl: true } });
    return decodeDishImage(option?.imageUrl ?? null);
  }

  async getDishImage(id: string): Promise<{ buffer: Buffer; mime: string } | null> {
    const dish = await this.prisma.dish.findUnique({ where: { id }, select: { imageUrl: true } });
    return decodeDishImage(dish?.imageUrl ?? null);
  }
}
