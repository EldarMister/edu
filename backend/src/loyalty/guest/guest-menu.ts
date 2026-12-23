import { DiscountType, Prisma } from '@prisma/client';
import { visibleMenuCategory, visibleMenuDish } from '../../categories/menu-visibility';
import { round2, unitPricing } from '../../orders/order.helpers';
import { cafeProfile, cafeProfileSelect } from '../../settings/cafe-profile';
import { runWithTenant } from '../../tenant/tenant-context';
import { projectDishStock } from '../../warehouse/dish-stock-projection';
import { warehouseDay } from '../../warehouse/report-range';

type Db = Prisma.TransactionClient;

type Channel = 'online' | 'qr';

/** ordo + shows the menu the cafe has made for its guests: the online one, or without it the one of the tables. */
export async function guestChannel(db: Db, cafeId: string): Promise<Channel> {
  const online = await db.qrMenuSettings.findUnique({ where: { cafeId_channel: { cafeId, channel: 'online' } }, select: { enabled: true } });
  return online?.enabled ? 'online' : 'qr';
}

const SOCIALS = ['instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube'] as const;

/** What stands around the menu: the banners and how to reach the cafe. What its page does not say, the general settings do. */
export async function guestMenuPage(db: Db, cafeId: string, channel: Channel, slideOf: (id: string) => string) {
  const [page, general, slides] = await Promise.all([
    db.qrMenuSettings.findUnique({
      where: { cafeId_channel: { cafeId, channel } },
      select: { phone: true, email: true, instagram: true, facebook: true, tiktok: true, telegram: true, twitter: true, youtube: true },
    }),
    db.settings.findUnique({ where: { cafeId }, select: cafeProfileSelect }),
    db.qrMenuSlide.findMany({ where: { cafeId, channel }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true } }),
  ]);
  const profile = cafeProfile(general);
  return {
    phone: page?.phone || profile.phone, email: page?.email || null,
    socials: SOCIALS.flatMap((kind) => {
      const account = page?.[kind] || (kind === 'instagram' ? profile.instagram : null);
      return account ? [{ kind, account }] : [];
    }),
    slides: slides.map(({ id }) => slideOf(id)),
  };
}

/**
 * The menu of a cafe for a guest who only looks. What the owner has hidden on that page is hidden here too, and the order is
 * the same; as there, sets and what cannot be ordered now are left out. `photoOf` — the address of a dish's picture.
 */
export async function guestMenu(db: Db, cafeId: string, channel: Channel, photoOf: (id: string, version: number) => string) {
  const [visible, place] = channel === 'online' ? ['onlineVisible', 'onlineSortOrder'] as const : ['qrVisible', 'qrSortOrder'] as const;
  const order = [{ [place]: { sort: 'asc', nulls: 'last' } }, { sortOrder: 'asc' }, { name: 'asc' }] as Prisma.CategoryOrderByWithRelationInput[]
    & Prisma.DishOrderByWithRelationInput[];
  const [categories, dishes] = await Promise.all([
    db.category.findMany({ where: { cafeId, ...visibleMenuCategory, [visible]: true }, orderBy: order, select: { id: true, name: true } }),
    db.dish.findMany({
      where: { cafeId, ...visibleMenuDish, [visible]: true, isSet: false, isAvailable: true }, orderBy: order,
      select: {
        id: true, categoryId: true, name: true, description: true, price: true, updatedAt: true, discountType: true, discountValue: true,
        isAvailable: true, isWeighted: true, weightedMeasure: true, weightedPriceBase: true, prepStation: true,
        stockIngredientId: true, stockAmount: true, category: { select: { prepStation: true } },
        variants: { orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, price: true, stockIngredientId: true, stockAmount: true } },
      },
    }),
  ]);
  const [stock, photos] = await Promise.all([
    runWithTenant({ cafeId }, () => projectDishStock(db, dishes)),
    // Only whether there is a picture: the pictures themselves lie in the same column. An old dish may have a link in it.
    dishes.length ? db.$queryRaw<{ id: string; link: string | null }[]>`
      SELECT id, CASE WHEN substr(image_url, 1, 8) = 'https://' THEN image_url END AS link FROM dishes
      WHERE cafe_id = ${cafeId} AND id IN (${Prisma.join(dishes.map(({ id }) => id))}) AND substr(image_url, 1, 8) IN ('https://', 'data:ima')` : [],
  ]);
  const photoById = new Map(photos.map(({ id, link }) => [id, link]));

  const shown = dishes.flatMap((dish) => {
    const { stock: left, variantStocks } = stock.get(dish.id)!;
    const inStock = (portions: number | null | undefined) => portions == null || portions > 0;
    const priced = (price: Prisma.Decimal) => {
      const { unit, unitFinal } = unitPricing(price, dish.discountType, dish.discountValue);
      return { price: round2(unitFinal), oldPrice: unitFinal < unit ? round2(unit) : null };
    };
    const kinds = dish.isWeighted ? [] : dish.variants;
    const variants = kinds.filter((variant) => inStock(variantStocks.get(variant.id))).map(({ name, price }) => ({ name, ...priced(price) }));
    if (kinds.length ? !variants.length : !inStock(left)) return [];
    const cheapest = [...variants].sort((a, b) => a.price - b.price)[0];
    return [{
      categoryId: dish.categoryId,
      id: dish.id, name: dish.name, description: dish.description?.trim() || null,
      photo: photoById.has(dish.id) ? photoById.get(dish.id) ?? photoOf(dish.id, dish.updatedAt.getTime()) : null,
      ...(cheapest ? { price: cheapest.price, oldPrice: cheapest.oldPrice } : priced(dish.price)),
      /** Sold by weight or volume: the price is for this much. */
      per: dish.isWeighted ? { amount: dish.weightedPriceBase, unit: dish.weightedMeasure === 'volume' ? 'ml' as const : 'g' as const } : null,
      variants,
    }];
  });
  return categories.map(({ id, name }) => ({
    id, name, dishes: shown.filter((dish) => dish.categoryId === id).map(({ categoryId: _, ...dish }) => dish),
  })).filter(({ dishes: list }) => list.length > 0);
}

const EVERY_DAY = 7;

/** The promotions that work these days and that guests may know of: see `guestVisible` in schema.prisma. */
export async function guestPromotions(db: Db, cafeId: string, now = new Date()) {
  const today = warehouseDay(now);
  const rules = await db.promotion.findMany({
    where: {
      cafeId, enabled: true, type: { not: DiscountType.none }, startDate: { lte: today },
      AND: [
        { OR: [{ endDate: null }, { endDate: { gte: today } }] },
        { OR: [{ guestVisible: true }, { guestVisible: null, OR: [{ automatic: true }, { birthday: true }] }] },
      ],
    },
    orderBy: [{ birthday: 'asc' }, { name: 'asc' }],
  });
  const idsOf = (key: 'categoryIds' | 'dishIds', but: 'excludedCategoryIds' | 'excludedDishIds') => ({ in: rules.flatMap((rule) => [...rule[key], ...rule[but]]) });
  const [categories, dishes] = await Promise.all([
    db.category.findMany({ where: { cafeId, ...visibleMenuCategory, id: idsOf('categoryIds', 'excludedCategoryIds') }, select: { id: true, name: true } }),
    db.dish.findMany({ where: { cafeId, ...visibleMenuDish, id: idsOf('dishIds', 'excludedDishIds') }, select: { id: true, name: true } }),
  ]);
  const names = new Map([...categories, ...dishes].map(({ id, name }) => [id, name]));
  const named = (ids: string[]) => ids.flatMap((id) => names.get(id) ?? []);
  return rules.map((rule) => ({
    id: rule.id, name: rule.name, birthday: rule.birthday,
    percent: rule.type === DiscountType.percent ? Number(rule.value) : null,
    amount: rule.type === DiscountType.fixed ? Number(rule.value) : null,
    until: rule.endDate,
    /** 1 — Monday; empty — every day. */
    weekdays: rule.weekdays.length < EVERY_DAY ? [...rule.weekdays].sort((a, b) => a - b) : [],
    hours: rule.startTime === '00:00' && rule.endTime === '23:59' ? null : { from: rule.startTime, to: rule.endTime },
    minAmount: Number(rule.minAmount), minQuantity: rule.minQuantity,
    /** Categories and dishes by name; both empty — the whole menu. */
    only: named([...rule.categoryIds, ...rule.dishIds]), except: named([...rule.excludedCategoryIds, ...rule.excludedDishIds]),
  }))
    // Everything it was for has left the menu.
    .filter((rule, i) => rule.only.length > 0 || !(rules[i].categoryIds.length + rules[i].dishIds.length));
}
