import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { LoyaltyClient, Prisma } from '@prisma/client';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditActor, AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { cardDigits, isOrdoCard } from './card-number';
import type { LoyaltyCafeDto, LoyaltyClientDto, LoyaltyExclusionsDto, LoyaltyGroupDto, LoyaltyImportDto, LoyaltyProgramsDto } from './loyalty.dto';
import { loadCafeProfile } from '../settings/cafe-profile';
import { guestPromotions } from './guest/guest-menu';
import { commonLogo } from './loyalty-cafe';
import { tellGuest } from './guest-push';
import { connectedLoyalty, defaultGroup, guestName, lockClient, moveBonuses } from './loyalty-store';

/** With these a cafe can start at once; it changes them in «Группы клиентов». */
const STARTER_GROUP = { name: 'Гости', program: 'bonus' as const, percent: 5, isDefault: true };
/** What the cabinet of ordo + takes from the menu the cafe already has for its guests. */
const CONTACTS = ['phone', 'email', 'instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube'] as const;
const n = (value: Prisma.Decimal | null) => (value === null ? null : Number(value));

@Injectable()
export class LoyaltyAdminService {
  constructor(private db: PrismaService, private audit: AuditService) {}

  private log(actor: AuditActor, description: string, entityId?: string, newValue?: Prisma.InputJsonValue) {
    return this.audit.log({ actor, actionType: AuditAction.LOYALTY_UPDATED, entityType: AuditEntity.LOYALTY, entityId, description, newValue });
  }

  // ---- Приложение ----

  async status(cafeId: string) {
    const settings = await this.db.loyaltySettings.findUnique({ where: { cafeId }, select: { connected: true, connectedAt: true } });
    return { connected: settings?.connected ?? false, connectedAt: settings?.connectedAt ?? null };
  }

  async connect(cafeId: string, actor: AuditActor) {
    await this.db.$transaction(async (tx) => {
      const known = await tx.loyaltySettings.count({ where: { cafeId } });
      await tx.loyaltySettings.upsert({ where: { cafeId }, create: { cafeId }, update: { connected: true, connectedAt: new Date() } });
      if (!known) await this.copyGuestMenu(tx, cafeId);
      if (!await tx.loyaltyGroup.count({ where: { cafeId, archivedAt: null } })) {
        await tx.loyaltyGroup.create({ data: { cafeId, ...STARTER_GROUP } });
      }
    });
    await this.log(actor, 'Подключено приложение ordo +');
    return this.status(cafeId);
  }

  /**
   * В первый раз видимость и порядок блюд и контакты берутся из онлайн-меню, а без него — из QR-меню, чтобы не настраивать
   * всё заново. То же для уже подключённых сделала миграция ordo_cabinet.
   */
  private async copyGuestMenu(tx: Prisma.TransactionClient, cafeId: string) {
    const pages = await tx.qrMenuSettings.findMany({ where: { cafeId } });
    const online = pages.find((page) => page.channel === 'online' && page.enabled);
    const page = online ?? pages.find(({ channel }) => channel === 'qr');
    if (page) await tx.loyaltySettings.update({ where: { cafeId }, data: Object.fromEntries(CONTACTS.map((field) => [field, page[field]])) });
    const [visible, place] = (online ? ['online_visible', 'online_sort_order'] : ['qr_visible', 'qr_sort_order']).map((column) => Prisma.raw(column));
    await tx.$executeRaw`UPDATE categories SET ordo_visible = ${visible}, ordo_sort_order = ${place} WHERE cafe_id = ${cafeId}`;
    await tx.$executeRaw`UPDATE dishes SET ordo_visible = ${visible}, ordo_sort_order = ${place} WHERE cafe_id = ${cafeId}`;
  }

  /** Гости, бонусы и настройки остаются: после повторного подключения всё на месте. */
  async disconnect(cafeId: string, actor: AuditActor) {
    await this.db.loyaltySettings.updateMany({ where: { cafeId }, data: { connected: false } });
    await this.log(actor, 'Отключено приложение ordo +');
    return this.status(cafeId);
  }

  /** Кабинет приложения: карточка кафе у гостя и главное за всё время. */
  async cabinet(cafeId: string) {
    const settings = await connectedLoyalty(this.db, cafeId);
    const [clients, fromApp, balances, moves, group, logo, profile, general, promotions] = await Promise.all([
      this.db.loyaltyClient.count({ where: { cafeId, archivedAt: null } }),
      this.db.loyaltyClient.count({ where: { cafeId, archivedAt: null, guestId: { not: null } } }),
      this.db.loyaltyClient.aggregate({ where: { cafeId, archivedAt: null }, _sum: { balance: true } }),
      this.db.loyaltyEntry.groupBy({ by: ['kind'], where: { cafeId }, _sum: { amount: true } }),
      defaultGroup(this.db, cafeId),
      commonLogo(this.db, cafeId),
      loadCafeProfile(this.db, cafeId),
      this.db.settings.findUnique({ where: { cafeId }, select: { cafeName: true, qrGeoLat: true, qrGeoLng: true } }),
      guestPromotions(this.db, cafeId),
    ]);
    const sum = (...kinds: string[]) => moves.filter(({ kind }) => kinds.includes(kind)).reduce((total, row) => total + Number(row._sum.amount ?? 0), 0);
    const { displayName, address, lat, lng, logoData, coverData } = settings;
    return {
      /** What the cafe has filled in for the app. The pictures themselves: their addresses are on the server of the app, not on this one. */
      cafe: { displayName, address, lat, lng, logo: logoData, cover: coverData,
        ...Object.fromEntries(CONTACTS.map((field) => [field, settings[field]])) as Record<(typeof CONTACTS)[number], string | null> },
      /** What the guest sees where that is empty, as in `guestCafes`. */
      defaults: { name: general?.cafeName || 'Кафе', address: profile.address, phone: profile.phone, instagram: profile.instagram,
        lat: general?.qrGeoLat ?? null, lng: general?.qrGeoLng ?? null, logo },
      /** Those the guests know of now. */
      promotions,
      group: { name: group.name, program: group.program, percent: Number(group.percent) },
      totals: { clients, fromApp, balance: Number(balances._sum.balance ?? 0), earned: sum('earn', 'refund_earn', 'welcome'),
        spent: -sum('spend', 'refund_spend') },
    };
  }

  async updateCafe(cafeId: string, dto: LoyaltyCafeDto, actor: AuditActor) {
    await connectedLoyalty(this.db, cafeId);
    if (typeof dto.lat !== typeof dto.lng) throw new BadRequestException('Укажите и широту, и долготу');
    await this.db.loyaltySettings.update({ where: { cafeId },
      data: Object.fromEntries(Object.entries(dto).map(([field, value]) => [field, value === '' ? null : value])) });
    await this.log(actor, 'Изменена карточка кафе в ordo +');
    return this.cabinet(cafeId);
  }

  // ---- Группы клиентов ----

  async groups(cafeId: string) {
    const [groups, counts] = await Promise.all([
      this.db.loyaltyGroup.findMany({ where: { cafeId, archivedAt: null }, orderBy: [{ program: 'asc' }, { percent: 'asc' }, { name: 'asc' }] }),
      this.db.loyaltyClient.groupBy({ by: ['groupId'], where: { cafeId, archivedAt: null }, _count: true }),
    ]);
    const clients = new Map(counts.map((row) => [row.groupId, row._count]));
    return groups.map((group) => ({ id: group.id, name: group.name, program: group.program, percent: Number(group.percent),
      isDefault: group.isDefault, threshold: n(group.threshold), clients: clients.get(group.id) ?? 0 }));
  }

  async saveGroup(cafeId: string, dto: LoyaltyGroupDto, actor: AuditActor, id?: string) {
    await connectedLoyalty(this.db, cafeId);
    const same = await this.db.loyaltyGroup.findFirst({ where: { cafeId, archivedAt: null, id: { not: id },
      name: { equals: dto.name, mode: 'insensitive' } } });
    if (same) throw new ConflictException('Группа с таким названием уже есть');
    const group = await this.db.$transaction(async (tx) => {
      const current = id ? await tx.loyaltyGroup.findFirst({ where: { id, cafeId, archivedAt: null } }) : null;
      if (id && !current) throw new NotFoundException('Группа не найдена');
      if (current?.isDefault && dto.isDefault === false) throw new BadRequestException('Выберите другую группу для новых клиентов, а не снимайте эту');
      if (dto.isDefault) await tx.loyaltyGroup.updateMany({ where: { cafeId, isDefault: true }, data: { isDefault: false } });
      const data = { name: dto.name, program: dto.program, percent: dto.percent, ...(dto.isDefault && { isDefault: true }),
        // The level belongs to the programme it was set in.
        ...(current && current.program !== dto.program && { threshold: null }) };
      return current ? tx.loyaltyGroup.update({ where: { id: current.id }, data }) : tx.loyaltyGroup.create({ data: { ...data, cafeId } });
    });
    await this.log(actor, `${id ? 'Изменена' : 'Создана'} группа клиентов «${dto.name}»`, group.id, { ...dto });
    return this.groups(cafeId);
  }

  async removeGroup(cafeId: string, id: string, actor: AuditActor) {
    const group = await this.db.loyaltyGroup.findFirst({ where: { id, cafeId, archivedAt: null } });
    if (!group) throw new NotFoundException('Группа не найдена');
    if (group.isDefault) throw new BadRequestException('В эту группу попадают новые клиенты. Сначала выберите для них другую');
    if (await this.db.loyaltyClient.count({ where: { cafeId, groupId: id, archivedAt: null } })) {
      throw new BadRequestException('В группе есть клиенты. Сначала перенесите их в другую');
    }
    await this.db.loyaltyGroup.update({ where: { id }, data: { archivedAt: new Date(), threshold: null } });
    await this.log(actor, `Удалена группа клиентов «${group.name}»`, id);
    return this.groups(cafeId);
  }

  // ---- Программы лояльности и исключения ----

  async programs(cafeId: string) {
    const [settings, groups] = await Promise.all([connectedLoyalty(this.db, cafeId), this.groups(cafeId)]);
    return { maxBonusPercent: settings.maxBonusPercent, welcomeBonus: Number(settings.welcomeBonus),
      bonusLevels: settings.bonusLevels, discountLevels: settings.discountLevels, groups };
  }

  async updatePrograms(cafeId: string, dto: LoyaltyProgramsDto, actor: AuditActor) {
    await connectedLoyalty(this.db, cafeId);
    const groups = await this.db.loyaltyGroup.findMany({ where: { cafeId, archivedAt: null } });
    const byId = new Map(groups.map((group) => [group.id, group]));
    if (new Set(dto.levels.map(({ groupId }) => groupId)).size !== dto.levels.length) throw new BadRequestException('Группа выбрана дважды');
    for (const program of ['bonus', 'discount'] as const) {
      const levels = dto.levels.filter(({ groupId }) => byId.get(groupId)?.program === program).sort((a, b) => a.threshold - b.threshold);
      // Otherwise the guest would buy more and get less, or the level would never be reached.
      if (levels.some((level, i) => i && (level.threshold === levels[i - 1].threshold
        || byId.get(level.groupId)!.percent.lte(byId.get(levels[i - 1].groupId)!.percent)))) {
        throw new BadRequestException('Чем больше сумма покупок, тем выше должен быть процент группы');
      }
    }
    if (dto.levels.some(({ groupId }) => !byId.has(groupId))) throw new BadRequestException('Группа не найдена. Обновите страницу');
    const thresholds = new Map(dto.levels.map(({ groupId, threshold }) => [groupId, threshold]));
    await this.db.$transaction([
      this.db.loyaltySettings.update({ where: { cafeId }, data: { maxBonusPercent: dto.maxBonusPercent, welcomeBonus: dto.welcomeBonus,
        bonusLevels: dto.bonusLevels, discountLevels: dto.discountLevels } }),
      ...groups.map(({ id }) => this.db.loyaltyGroup.update({ where: { id }, data: { threshold: thresholds.get(id) ?? null } })),
    ]);
    await this.log(actor, 'Изменены программы лояльности', undefined, JSON.parse(JSON.stringify(dto)));
    return this.programs(cafeId);
  }

  async exclusions(cafeId: string) {
    const settings = await connectedLoyalty(this.db, cafeId);
    const [categories, dishes] = await Promise.all([
      this.db.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true, parentId: true }, orderBy: { name: 'asc' } }),
      this.db.dish.findMany({ where: { cafeId, archivedAt: null }, orderBy: { name: 'asc' },
        select: { id: true, name: true, categoryId: true, price: true, excludeFromDiscounts: true } }),
    ]);
    const categoryIds = new Set(categories.map(({ id }) => id)), dishIds = new Set(dishes.map(({ id }) => id));
    return {
      categories, dishes: dishes.map((dish) => ({ ...dish, price: Number(dish.price) })),
      categoryIds: settings.excludedCategoryIds.filter((id) => categoryIds.has(id)),
      dishIds: settings.excludedDishIds.filter((id) => dishIds.has(id)),
    };
  }

  async updateExclusions(cafeId: string, dto: LoyaltyExclusionsDto, actor: AuditActor) {
    await connectedLoyalty(this.db, cafeId);
    const [categories, dishes] = await Promise.all([
      this.db.category.count({ where: { cafeId, id: { in: dto.categoryIds } } }),
      this.db.dish.count({ where: { cafeId, id: { in: dto.dishIds } } }),
    ]);
    if (categories !== dto.categoryIds.length || dishes !== dto.dishIds.length) {
      throw new BadRequestException('Категория или блюдо не найдены в меню заведения');
    }
    await this.db.loyaltySettings.update({ where: { cafeId }, data: { excludedCategoryIds: dto.categoryIds, excludedDishIds: dto.dishIds } });
    await this.log(actor, 'Изменены исключения программы лояльности', undefined, { categories, dishes });
    return this.exclusions(cafeId);
  }

  // ---- Клиенты ----

  private view(client: LoyaltyClient) {
    return { id: client.id, name: client.name, cardNumber: client.cardNumber, birthday: client.birthday,
      comment: client.comment, groupId: client.groupId, fromApp: !!client.guestId, joined: client.joined, balance: Number(client.balance),
      totalPaid: Number(client.totalPaid), checks: client.checks, lastVisitAt: client.lastVisitAt, createdAt: client.createdAt,
      archived: !!client.archivedAt };
  }

  async clients(cafeId: string) {
    await connectedLoyalty(this.db, cafeId);
    const [clients, groups] = await Promise.all([
      this.db.loyaltyClient.findMany({ where: { cafeId }, orderBy: [{ name: 'asc' }, { createdAt: 'asc' }] }),
      this.groups(cafeId),
    ]);
    return { groups, clients: clients.map((client) => this.view(client)) };
  }

  /**
   * The card typed in for a client. A card of ordo + ties the client to the guest's phone: from then on the name comes
   * from the app. Any other number is the cafe's own plastic card.
   */
  private async card(db: Prisma.TransactionClient, cafeId: string, value: string | null | undefined, clientId?: string) {
    const cardNumber = cardDigits(value ?? '') || null;
    if (!cardNumber) return { cardNumber: null, guest: null };
    const taken = await db.loyaltyClient.findFirst({ where: { cafeId, cardNumber, id: { not: clientId } } });
    if (taken) throw new ConflictException(`Эта карта уже у клиента «${taken.name}»${taken.archivedAt ? ' (в корзине)' : ''}`);
    const guest = isOrdoCard(cardNumber) ? await db.loyaltyGuest.findUnique({ where: { cardNumber } }) : null;
    return { cardNumber, guest };
  }

  async createClient(cafeId: string, dto: LoyaltyClientDto, actor: AuditActor) {
    const settings = await connectedLoyalty(this.db, cafeId);
    const client = await this.db.$transaction(async (tx) => {
      const group = await tx.loyaltyGroup.findFirst({ where: { id: dto.groupId, cafeId, archivedAt: null } });
      if (!group) throw new BadRequestException('Выберите группу');
      const { cardNumber, guest } = await this.card(tx, cafeId, dto.cardNumber);
      const created = await tx.loyaltyClient.create({ data: {
        cafeId, groupId: group.id, cardNumber, guestId: guest?.id, name: guest ? guestName(guest) : dto.name,
        birthday: dto.birthday ?? guest?.birthday ?? null, comment: dto.comment || null,
      } });
      if (group.program !== 'bonus') return created;
      const balance = await moveBonuses(tx, created, [{ kind: 'welcome', amount: settings.welcomeBonus, actorName: actor.name }]);
      return tx.loyaltyClient.update({ where: { id: created.id }, data: { balance } });
    });
    await this.log(actor, `Добавлен клиент «${client.name}»`, client.id);
    return this.view(client);
  }

  async updateClient(cafeId: string, id: string, dto: LoyaltyClientDto, actor: AuditActor) {
    const client = await this.db.$transaction(async (tx) => {
      const current = await lockClient(tx, cafeId, id);
      if (dto.groupId !== current.groupId && !await tx.loyaltyGroup.count({ where: { id: dto.groupId, cafeId, archivedAt: null } })) {
        throw new BadRequestException('Выберите группу');
      }
      // The name and the card of a guest of ordo + are their own: they change them in the app.
      const own = current.guestId ? {} : await this.card(tx, cafeId, dto.cardNumber, id).then(({ cardNumber, guest }) =>
        ({ cardNumber, guestId: guest?.id ?? null, name: guest ? guestName(guest) : dto.name }));
      return tx.loyaltyClient.update({ where: { id }, data: {
        ...own, groupId: dto.groupId, birthday: dto.birthday ?? null, comment: dto.comment || null,
      } });
    });
    await this.log(actor, `Изменён клиент «${client.name}»`, id);
    return this.view(client);
  }

  async archiveClient(cafeId: string, id: string, archived: boolean, actor: AuditActor) {
    const { count } = await this.db.loyaltyClient.updateMany({ where: { id, cafeId }, data: { archivedAt: archived ? new Date() : null } });
    if (!count) throw new NotFoundException('Клиент не найден');
    const client = await this.db.loyaltyClient.findUniqueOrThrow({ where: { id } });
    await this.log(actor, archived ? `Клиент «${client.name}» удалён в корзину` : `Клиент «${client.name}» восстановлен`, id);
    return this.view(client);
  }

  /** Начислить или списать вручную, с причиной: попадает в движения клиента и в журнал. */
  async changeBonuses(cafeId: string, id: string, amount: number, comment: string, actor: AuditActor) {
    if (!amount) throw new BadRequestException('Укажите сумму');
    const client = await this.db.$transaction(async (tx) => {
      const current = await lockClient(tx, cafeId, id);
      const change = new Prisma.Decimal(amount);
      if (change.lt(0) && current.balance.add(change).lt(0)) throw new BadRequestException('У клиента нет столько бонусов');
      const balance = await moveBonuses(tx, current, [{ kind: 'manual', amount: change, comment, actorName: actor.name }]);
      return tx.loyaltyClient.update({ where: { id }, data: { balance } });
    });
    void tellGuest(this.db, { kind: 'bonuses', clientId: id, amount });
    await this.log(actor, `${amount > 0 ? 'Начислены' : 'Списаны'} бонусы клиенту «${client.name}»: ${Math.abs(amount)} с`, id, { amount, comment });
    return this.view(client);
  }

  /** Список из таблицы. Клиент с уже известной картой пропускается: повторная загрузка ничего не удвоит. */
  async importClients(cafeId: string, { rows }: LoyaltyImportDto, actor: AuditActor) {
    await connectedLoyalty(this.db, cafeId);
    const result = await this.db.$transaction(async (tx) => {
      const groups = await tx.loyaltyGroup.findMany({ where: { cafeId, archivedAt: null } });
      const byName = new Map(groups.map((group) => [group.name.toLowerCase(), group]));
      const newcomers = await defaultGroup(tx, cafeId);
      const existing = await tx.loyaltyClient.findMany({ where: { cafeId }, select: { cardNumber: true, name: true } });
      const cards = new Set(existing.flatMap(({ cardNumber }) => cardNumber ?? []));
      // A row without a card is known by the name: the same list loaded again adds nobody. Namesakes within one list are different people.
      const nameless = new Set(existing.flatMap(({ cardNumber, name }) => cardNumber ? [] : [name.toLowerCase()]));
      let added = 0, skipped = 0;
      for (const [index, row] of rows.entries()) {
        const group = row.group ? byName.get(row.group.toLowerCase()) : newcomers;
        if (!group) throw new BadRequestException(`Строка ${index + 2}: группы «${row.group}» нет. Создайте её в «Группах клиентов»`);
        const cardNumber = cardDigits(row.cardNumber ?? '') || null;
        if (cardNumber ? cards.has(cardNumber) : nameless.has(row.name.toLowerCase())) { skipped += 1; continue; }
        if (cardNumber) cards.add(cardNumber);
        const guest = cardNumber && isOrdoCard(cardNumber) ? await tx.loyaltyGuest.findUnique({ where: { cardNumber } }) : null;
        const client = await tx.loyaltyClient.create({ data: { cafeId, groupId: group.id, cardNumber, guestId: guest?.id,
          name: guest ? guestName(guest) : row.name, birthday: guest?.birthday } });
        if (row.balance) {
          const balance = await moveBonuses(tx, client, [{ kind: 'manual', amount: new Prisma.Decimal(row.balance), comment: 'Перенос из таблицы', actorName: actor.name }]);
          await tx.loyaltyClient.update({ where: { id: client.id }, data: { balance } });
        }
        added += 1;
      }
      return { added, skipped };
    }, { timeout: 60_000 });
    await this.log(actor, `Загружен список клиентов: добавлено ${result.added}, пропущено ${result.skipped}`);
    return result;
  }
}
