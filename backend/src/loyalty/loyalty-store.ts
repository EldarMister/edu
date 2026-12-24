import { ConflictException, NotFoundException } from '@nestjs/common';
import { LoyaltyEntryKind, LoyaltyGuest, Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;
export type LoyaltyActor = { name?: string | null };

export const guestName = (guest: Pick<LoyaltyGuest, 'firstName' | 'lastName' | 'cardNumber'>) =>
  `${guest.firstName} ${guest.lastName}`.trim() || `Гость ${guest.cardNumber}`;

/** The programme works only while the cafe keeps ordo + connected. */
export async function connectedLoyalty(db: Db, cafeId: string) {
  const settings = await db.loyaltySettings.findUnique({ where: { cafeId } });
  if (!settings?.connected) throw new ConflictException('Приложение ordo + не подключено');
  return settings;
}

export async function defaultGroup(db: Db, cafeId: string) {
  const group = await db.loyaltyGroup.findFirst({
    where: { cafeId, archivedAt: null }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  if (!group) throw new ConflictException('В кафе нет ни одной группы клиентов');
  return group;
}

/** Payments and refunds of one guest go one after another: a balance is never spent twice. */
export async function lockClient(db: Db, cafeId: string, id: string) {
  const rows = await db.$queryRaw<{ id: string }[]>`SELECT id FROM loyalty_clients WHERE id = ${id} AND cafe_id = ${cafeId} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException('Клиент не найден');
  return db.loyaltyClient.findUniqueOrThrow({ where: { id }, include: { group: true } });
}

/** Moves the balance and leaves a record of it. The client must be locked. */
export async function moveBonuses(db: Db, client: { id: string; cafeId: string; balance: Prisma.Decimal }, moves: {
  kind: LoyaltyEntryKind; amount: Prisma.Decimal; orderId?: string; comment?: string | null; actorName?: string | null;
}[]) {
  let balance = client.balance;
  for (const move of moves) {
    if (move.amount.isZero()) continue;
    balance = balance.add(move.amount);
    await db.loyaltyEntry.create({ data: { ...move, cafeId: client.cafeId, clientId: client.id, balance } });
  }
  return balance;
}

/**
 * The guest of ordo + as a client of this cafe. A card the cafe has already written down itself becomes theirs; a new
 * client goes to the group for newcomers and gets the welcome bonus. `joined` — the guest has chosen the cafe in the app.
 * `welcome` — the bonus given just now.
 */
export async function clientOfGuest(db: Prisma.TransactionClient, cafeId: string, guest: LoyaltyGuest, joined: boolean) {
  const settings = await connectedLoyalty(db, cafeId);
  const known = await db.loyaltyClient.findFirst({
    where: { cafeId, OR: [{ guestId: guest.id }, { guestId: null, cardNumber: guest.cardNumber }] },
    orderBy: { guestId: { sort: 'asc', nulls: 'last' } },
  });
  if (known) {
    // A guest the cafe has put in the bin comes back with the card in their hand.
    if (known.guestId && (known.joined || !joined) && !known.archivedAt) return { client: known, welcome: null };
    return { welcome: null, client: await db.loyaltyClient.update({ where: { id: known.id }, data: {
      guestId: guest.id, cardNumber: guest.cardNumber, name: guestName(guest), archivedAt: null, birthday: known.birthday ?? guest.birthday, ...(joined && { joined: true }),
    } }) };
  }
  const group = await defaultGroup(db, cafeId);
  const created = await db.loyaltyClient.createMany({ skipDuplicates: true, data: [{
    cafeId, guestId: guest.id, groupId: group.id, name: guestName(guest), cardNumber: guest.cardNumber, birthday: guest.birthday, joined,
  }] });
  const client = await db.loyaltyClient.findUniqueOrThrow({ where: { cafeId_guestId: { cafeId, guestId: guest.id } } });
  // Two requests at once: only the one that made the client gives the welcome bonus.
  if (!created.count || !settings.welcomeBonus.gt(0) || group.program !== 'bonus') return { client, welcome: null };
  const balance = await moveBonuses(db, client, [{ kind: 'welcome', amount: settings.welcomeBonus }]);
  return { client: await db.loyaltyClient.update({ where: { id: client.id }, data: { balance } }), welcome: settings.welcomeBonus };
}

/** Dishes of the check that the programme does not touch: «Исключения» with their subcategories and «Не участвует в скидках». */
export async function excludedDishes(db: Db, cafeId: string, dishIds: string[],
  settings: { excludedCategoryIds: string[]; excludedDishIds: string[] }) {
  const [dishes, categories] = await Promise.all([
    db.dish.findMany({ where: { cafeId, id: { in: dishIds } }, select: { id: true, categoryId: true, excludeFromDiscounts: true } }),
    settings.excludedCategoryIds.length
      ? db.category.findMany({ where: { cafeId }, select: { id: true, parentId: true } }) : [],
  ]);
  const parents = new Map(categories.map(({ id, parentId }) => [id, parentId]));
  const byCategory = (id: string) => {
    for (let current: string | null | undefined = id, depth = 0; current && depth < 20; current = parents.get(current), depth += 1) {
      if (settings.excludedCategoryIds.includes(current)) return true;
    }
    return false;
  };
  return new Set(dishes.filter((dish) => dish.excludeFromDiscounts || settings.excludedDishIds.includes(dish.id)
    || byCategory(dish.categoryId)).map(({ id }) => id));
}
