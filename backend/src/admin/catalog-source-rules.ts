import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CategorySourceRuleDto, DishSourceRuleDto, SourcePriceDto } from './catalog-source-rules.dto';

export const activeDishRules = {
  where: { source: { archivedAt: null } },
  select: { sourceId: true, visible: true, price: true },
} as const;

export const activeVariantPrices = {
  where: { source: { archivedAt: null } },
  select: { sourceId: true, price: true },
} as const;

export const activeCategoryRules = {
  where: { source: { archivedAt: null } },
  select: { sourceId: true, visible: true },
} as const;

export async function assertCatalogSources(tx: Prisma.TransactionClient, cafeId: string | null, groups: (ReadonlyArray<{ sourceId: string }> | undefined)[]) {
  const sourceIds = new Set<string>();
  for (const group of groups) {
    if (!group?.length) continue;
    const ids = group.map(({ sourceId }) => sourceId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Источник заказа указан дважды.');
    for (const id of ids) sourceIds.add(id);
  }
  if (!sourceIds.size) return;
  if (!cafeId) throw new BadRequestException('Заведение не назначено.');
  // Keep an archive from racing the catalog write. Always lock in the same order.
  const active = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM order_sources
    WHERE cafe_id = ${cafeId} AND archived_at IS NULL AND id IN (${Prisma.join([...sourceIds])})
    ORDER BY id FOR SHARE`;
  if (active.length !== sourceIds.size) throw new BadRequestException('Источник заказа недоступен. Обновите каталог.');
}

export async function saveDishSourceRules(tx: Prisma.TransactionClient, cafeId: string, dishId: string, rules: DishSourceRuleDto[]) {
  for (const { sourceId, visible, price } of rules) {
    if (visible && price === null) {
      await tx.dishSourceRule.deleteMany({ where: { cafeId, dishId, sourceId } });
    } else {
      await tx.dishSourceRule.upsert({ where: { dishId_sourceId: { dishId, sourceId } },
        create: { cafeId, dishId, sourceId, visible, price }, update: { visible, price } });
    }
  }
}

export async function saveVariantSourcePrices(tx: Prisma.TransactionClient, cafeId: string, variantId: string, prices: SourcePriceDto[]) {
  for (const { sourceId, price } of prices) {
    if (price === null) {
      await tx.dishVariantSourcePrice.deleteMany({ where: { cafeId, variantId, sourceId } });
    } else {
      await tx.dishVariantSourcePrice.upsert({ where: { variantId_sourceId: { variantId, sourceId } },
        create: { cafeId, variantId, sourceId, price }, update: { price } });
    }
  }
}

export async function saveCategorySourceRules(tx: Prisma.TransactionClient, cafeId: string | null, categoryId: string, rules: CategorySourceRuleDto[]) {
  await assertCatalogSources(tx, cafeId, [rules]);
  for (const { sourceId, visible } of rules) {
    if (visible) {
      await tx.categorySourceRule.deleteMany({ where: { cafeId: cafeId!, categoryId, sourceId } });
    } else {
      await tx.categorySourceRule.upsert({ where: { categoryId_sourceId: { categoryId, sourceId } },
        create: { cafeId: cafeId!, categoryId, sourceId, visible }, update: { visible } });
    }
  }
}
