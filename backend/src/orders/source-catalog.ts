import { BadRequestException, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';

export function sourceCafeId() {
  const cafeId = getCafeId();
  if (!cafeId) throw new BadRequestException('Заведение не назначено');
  return cafeId;
}

export async function requirePosOrderSource(client: Prisma.TransactionClient, id: string, orderId?: string) {
  const cafeId = sourceCafeId();
  const source = await client.orderSource.findFirst({
    where: { id, cafeId, OR: [
      { visibleOnPos: true, archivedAt: null },
      ...(orderId ? [{ orders: { some: { id: orderId, cafeId, status: { notIn: [OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] } } } }] : []),
    ] },
    select: { id: true, name: true },
  });
  if (!source) throw new NotFoundException('Источник заказа недоступен на кассе');
  return source;
}

export async function hiddenSourceCategories(client: Prisma.TransactionClient, sourceId: string) {
  const cafeId = sourceCafeId();
  const categories = await client.categorySourceRule.findMany({ where: { cafeId, sourceId, visible: false }, select: { categoryId: true } });
  const hiddenCategories = new Set(categories.map(row => row.categoryId));
  if (hiddenCategories.size) {
    const tree = await client.category.findMany({ where: { cafeId }, select: { id: true, parentId: true } });
    const children = new Map<string, string[]>();
    for (const category of tree) {
      if (!category.parentId) continue;
      const siblings = children.get(category.parentId) ?? [];
      siblings.push(category.id);
      children.set(category.parentId, siblings);
    }
    const pending = [...hiddenCategories];
    while (pending.length) {
      for (const id of children.get(pending.pop()!) ?? []) {
        if (hiddenCategories.has(id)) continue;
        hiddenCategories.add(id);
        pending.push(id);
      }
    }
  }
  return hiddenCategories;
}

export async function sourceCatalog(client: Prisma.TransactionClient, sourceId: string, dishIds?: string[]) {
  const where = { cafeId: sourceCafeId(), sourceId };
  const [rules, variants, hiddenCategories] = await Promise.all([
    client.dishSourceRule.findMany({ where: { ...where, dishId: dishIds && { in: dishIds } }, select: { dishId: true, price: true, visible: true } }),
    client.dishVariantSourcePrice.findMany({ where: { ...where, variant: dishIds && { dishId: { in: dishIds } } }, select: { variantId: true, price: true } }),
    hiddenSourceCategories(client, sourceId),
  ]);
  const dishes = new Map(rules.map(rule => [rule.dishId, rule]));
  const prices = new Map(variants.map(rule => [rule.variantId, rule.price]));
  return {
    visible: (dish: { id: string; categoryId: string }) => dishes.get(dish.id)?.visible !== false && !hiddenCategories.has(dish.categoryId),
    dishPrice: (dish: { id: string; price: Prisma.Decimal }) => dishes.get(dish.id)?.price ?? dish.price,
    variantPrice: (variant: { id: string; price: Prisma.Decimal }) => prices.get(variant.id) ?? variant.price,
  };
}

export function sourceUnitPrice(catalog: Awaited<ReturnType<typeof sourceCatalog>> | null,
  dish: { id: string; price: Prisma.Decimal }, variant?: { id: string; price: Prisma.Decimal } | null) {
  if (variant) return catalog ? catalog.variantPrice(variant) : variant.price;
  return catalog ? catalog.dishPrice(dish) : dish.price;
}
