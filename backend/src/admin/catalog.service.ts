import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TableStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../realtime/events.gateway';
import { getCafeId } from '../tenant/tenant-context';
import { assertCategoryName, categoriesMatchingNames, categoryNameConflict } from './category-name';
import { mainMenuCategoryId } from './main-menu-category';
import { archiveRecipes, assertModifierTargetsCanBeRemoved, earliestRestorableDate } from './recipe-trash';
import { archiveCategory, listTrashedCategories, restoreCategoryGroup } from './category-trash';
import { SERVER_EVENTS } from '../realtime/events';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { normalizeDishImage, storedDishImage, withDishImageRef } from '../dishes/dish-image';
import { normalizeUnit, unitLabel } from '../warehouse/units';
import { projectDishStock } from '../warehouse/dish-stock-projection';
import { lockRecipeGraph } from '../warehouse/recipe-resolution';
import { reserveRecipeName } from './recipe-name';
import { archiveDishRecipe } from '../warehouse/recipe-revisions';
import { removeUnusedModifierGroups } from '../warehouse/menu-modifiers';
import { assertAssignableStation, BUILTIN_STATIONS, defaultCategoryStation, lockStationRouting, stationCatalog } from '../kitchen/preparation-stations';
import { goodsExportColumns, includesGoodsCosts, writeGoodsWorkbook, type GoodsExportQuery } from './goods-xlsx';
import { dishTaxFields } from '../settings/order-taxes';
import { activeCategoryRules, saveCategorySourceRules } from './catalog-source-rules';
import { categorySettings, categoryTaxMode, updateInheritedTaxes } from './menu-category-tax';
import { categoryImageRef, categoryPhoto } from '../categories/category-image';
import { type SaveFloorPlanDto, type TablePlanEditDto, withinFloorPlan } from './floor-plan.dto';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { RecipesService } from '../warehouse/recipes.service';
import { goodsVariantSalePrice } from './menu-prices';
import {
  dishCookingTimeFields,
  CreateCategoryDto,
  CreateDishDto,
  CreateSetDto,
  DeleteCategoryDto,
  DishVariantDto,
  CreateHallDto,
  CreateTableDto,
  SetComponentDto,
  SetPreviewDto,
  UpdateCategoryDto,
  UpdateDishDto,
  UpdateSetDto,
  UpdateHallDto,
  UpdateTableDto,
} from './dto';

type NormalizedDishVariant = {
  id?: string;
  name: string;
  price: number;
  sortOrder: number;
  stock?: number;
  initialStock?: number;
  unit?: string;
};

const categoryOrder: Prisma.CategoryOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }];
const categorySelect = { id: true, name: true, parentId: true, sortOrder: true, isActive: true, prepStation: true, taxId: true,
  sourceRules: activeCategoryRules, inheritTax: true, imageKey: true, _count: { select: { dishes: { where: { archivedAt: null } } } } } as const;
function adminCategory({ imageKey, inheritTax, ...category }: Prisma.CategoryGetPayload<{ select: typeof categorySelect }>) {
  return { ...category, taxMode: categoryTaxMode({ inheritTax, taxId: category.taxId }), imageUrl: categoryImageRef(category.id, imageKey) };
}

/** Управление каталогом (залы, столы, категории, блюда) для админа/владельца. */
@Injectable()
export class CatalogService {
  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private audit: AuditService,
  ) {}

  // ===================== ЗАЛЫ И СТОЛЫ =====================

  async tablesOverview() {
    const physicalTables = { NOT: { hallId: { startsWith: 'delivery-hall:' } } };
    const [hallsCount, tablesCount, activeTables, occupied] = await Promise.all([
      this.prisma.hall.count({ where: { isActive: true } }),
      this.prisma.table.count({ where: physicalTables }),
      this.prisma.table.count({ where: { ...physicalTables, isActive: true } }),
      this.prisma.table.count({ where: { ...physicalTables, status: { not: TableStatus.free } } }),
    ]);
    return {
      hallsCount,
      tablesCount,
      activeTablesCount: activeTables,
      occupiedCount: occupied,
    };
  }

  /** Залы с действующими столами для управления. Архивные столы в интерфейс не попадают. */
  hallsWithTables() {
    return this.prisma.hall.findMany({
      where: { NOT: { id: { startsWith: 'delivery-hall:' } } },
      orderBy: { sortOrder: 'asc' },
      include: {
        tables: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { number: 'asc' }],
          select: {
            id: true,
            number: true,
            name: true,
            seats: true,
            status: true,
            isActive: true,
            hallId: true,
            qrToken: true, // для QR-меню стола (владелец печатает QR)
          },
        },
      },
    });
  }

  async saveFloorPlan(hallId: string, dto: SaveFloorPlanDto) {
    if (hallId.startsWith('delivery-hall:')) throw new NotFoundException('Зал не найден');
    const cafeId = getCafeId();
    if (!cafeId) throw new BadRequestException('Не выбрано заведение');
    if (dto.tables.some((table) => !withinFloorPlan(table))) {
      throw new BadRequestException('Столы должны находиться в границах карты');
    }
    const tables = dto.tables.map(({ tableId, x, y, width, height, shape, label, wide }) => ({
      tableId, x, y, width, height, shape, ...(label?.trim() ? { label: label.trim() } : {}),
      ...(wide ? { wide: { x: wide.x, y: wide.y, width: wide.width, height: wide.height } } : {}),
    }));
    const result = await this.prisma.$transaction(async (tx) => {
      const hall = await tx.hall.findFirst({ where: { id: hallId, cafeId }, select: { id: true } });
      if (!hall) throw new NotFoundException('Зал не найден');
      const count = await tx.table.count({
        where: { cafeId, hallId, isActive: true, id: { in: tables.map(({ tableId }) => tableId) } },
      });
      if (count !== tables.length) throw new ConflictException('Список столов изменился. Обновите карту зала');
      const saved = await tx.hall.updateMany({
        where: { id: hallId, cafeId, floorPlanVersion: dto.version },
        data: { floorPlan: tables, floorPlanVersion: { increment: 1 } },
      });
      if (!saved.count) throw new ConflictException('Карта зала изменилась. Отмените правки и откройте актуальную версию');
      return { floorPlan: tables, floorPlanVersion: dto.version + 1 };
    });
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { hallId, action: 'floor-plan' });
    return result;
  }

  async setFloorPlanMode(useFloorPlan: boolean) {
    const cafeId = getCafeId();
    if (!cafeId) throw new BadRequestException('Не выбрано заведение');
    await this.prisma.settings.upsert({ where: { cafeId }, update: { useFloorPlan }, create: { cafeId, useFloorPlan } });
    this.events.emitBroadcast(SERVER_EVENTS.SETTINGS_UPDATED, { fields: ['useFloorPlan'] });
    return { useFloorPlan };
  }

  async createHall(dto: CreateHallDto) {
    const hall = await this.prisma.hall.create({
      data: { name: dto.name, sortOrder: dto.sortOrder ?? 0, useFloorPlan: dto.useFloorPlan },
    });
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { hallId: hall.id, action: 'create-hall' });
    return hall;
  }

  async updateHall(id: string, dto: UpdateHallDto) {
    await this.ensureHall(id);
    const hall = await this.prisma.hall.update({ where: { id }, data: dto });
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { hallId: id, action: 'update-hall' });
    return hall;
  }

  async deleteHall(id: string) {
    await this.ensureHall(id);
    const tables = await this.prisma.table.count({ where: { hallId: id } });
    if (tables > 0) {
      throw new BadRequestException('Нельзя удалить зал со столами. Сначала удалите столы.');
    }
    await this.prisma.hall.delete({ where: { id } });
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { hallId: id, action: 'delete-hall' });
    return { ok: true };
  }

  async createTable(dto: CreateTableDto, actor?: AuditActor) {
    const { hallId, seats, number: requestedNumber } = dto;
    const name = dto.name === undefined ? undefined : dto.name?.trim() || null;
    if (hallId.startsWith('delivery-hall:')) throw new NotFoundException('Зал не найден');
    const table = await this.prisma.$transaction(async (tx) => {
      const cafeId = getCafeId();
      // Serialize table creation per hall and verify access before reading its numbers.
      const halls = cafeId
        ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM halls WHERE id = ${hallId} AND cafe_id = ${cafeId} FOR UPDATE`
        : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM halls WHERE id = ${hallId} FOR UPDATE`;
      if (!halls.length) throw new NotFoundException('Зал не найден');

      let number = requestedNumber;
      if (number == null) {
        const activeTables = await tx.table.findMany({
          where: { hallId, isActive: true, number: { gte: 1 } },
          select: { number: true },
          orderBy: { number: 'asc' },
        });
        number = 1;
        for (const activeTable of activeTables) {
          if (activeTable.number !== number) break;
          number++;
        }
        if (number > 2147483647) throw new BadRequestException('Достигнут максимальный номер стола');
      } else {
        const existing = await tx.table.findFirst({
          where: { hallId, number, isActive: true },
          select: { id: true },
        });
        if (existing) {
          throw new BadRequestException(`Стол №${number} уже есть в этом зале`);
        }
      }

      const created = await tx.table.create({ data: { hallId, number, name, seats, sortOrder: number } });
      if (dto.placement) await this.saveTablePlacement(tx, created.hallId, created.id, dto.placement);
      return created;
    });
    if (actor) await this.audit.log({
      actor, tableId: table.id, entityId: table.id, entityType: AuditEntity.TABLE, actionType: AuditAction.TABLE_CREATED,
      description: 'Стол добавлен',
      newValue: { name: table.name, number: table.number, seats: table.seats, ...(dto.placement ? { shape: dto.placement.shape } : {}) },
    });
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { tableId: table.id, hallId: table.hallId, action: 'create-table' });
    return table;
  }

  async updateTable(id: string, dto: UpdateTableDto, actor?: AuditActor) {
    const { placement, ...fields } = dto;
    const name = dto.name === undefined ? undefined : dto.name?.trim() || null;
    const { table, updated } = await this.prisma.$transaction(async (tx) => {
      const table = await tx.table.findUnique({ where: { id } });
      if (!table) throw new NotFoundException('Стол не найден');
      const updated = await tx.table.update({ where: { id }, data: { ...fields, name } });
      if (placement) await this.saveTablePlacement(tx, updated.hallId, id, placement);
      return { table, updated };
    });
    if (actor) {
      const keys = ['name', 'number', 'seats', 'isActive'] as const;
      const changes = keys.filter((key) => table[key] !== updated[key]);
      if (changes.length || placement) await this.audit.log({
        actor, tableId: id, entityId: id, entityType: AuditEntity.TABLE, actionType: AuditAction.TABLE_UPDATED,
        description: 'Настройки стола изменены',
        oldValue: Object.fromEntries(changes.map((key) => [key, table[key]])),
        newValue: {
          ...Object.fromEntries(changes.map((key) => [key, updated[key]])),
          ...(placement ? { shape: placement.shape, label: placement.label?.trim() || null } : {}),
        },
      });
    }
    if (dto.status && dto.status !== table.status) {
      this.events.emitBroadcast(SERVER_EVENTS.TABLE_STATUS_CHANGED, {
        id: updated.id,
        number: updated.number,
        status: updated.status,
        hallId: updated.hallId,
      });
    }
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { tableId: updated.id, hallId: updated.hallId, action: 'update-table' });
    return updated;
  }

  private async saveTablePlacement(tx: Prisma.TransactionClient, hallId: string, tableId: string, placement: TablePlanEditDto) {
    if (!withinFloorPlan(placement)) throw new BadRequestException('Стол должен находиться в границах карты');
    const hall = await tx.hall.findUnique({ where: { id: hallId }, select: { floorPlan: true } });
    if (!hall) throw new NotFoundException('Зал не найден');
    const saved = Array.isArray(hall.floorPlan) ? hall.floorPlan : [];
    const isTable = (entry: Prisma.JsonValue) => !!entry && typeof entry === 'object' && 'tableId' in entry && entry.tableId === tableId;
    const otherTables = saved.filter((entry) => !isTable(entry));
    // The table editor changes the shape and the label only: the table keeps its place on the register's plan.
    const before = saved.find(isTable);
    const wide = before && typeof before === 'object' && 'wide' in before ? before.wide : undefined;
    const { version, x, y, width, height, shape, label } = placement;
    const floorPlan = [...otherTables, { tableId, x, y, width, height, shape, ...(label?.trim() ? { label: label.trim() } : {}),
      ...(wide ? { wide } : {}) }];
    const updated = await tx.hall.updateMany({
      where: { id: hallId, floorPlanVersion: version },
      data: { floorPlan: floorPlan as Prisma.InputJsonValue, floorPlanVersion: { increment: 1 } },
    });
    if (!updated.count) throw new ConflictException('Карта зала изменилась. Откройте стол заново');
  }

  async tableChanges(id: string) {
    const table = await this.prisma.table.findUnique({ where: { id }, select: { id: true } });
    if (!table) throw new NotFoundException('Стол не найден');
    return this.prisma.auditLog.findMany({
      where: {
        entityType: AuditEntity.TABLE, entityId: id,
        actionType: { in: [AuditAction.TABLE_CREATED, AuditAction.TABLE_UPDATED] },
        createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: { id: true, userName: true, description: true, oldValue: true, newValue: true, createdAt: true },
    });
  }

  async deleteTable(id: string) {
    const table = await this.prisma.table.findUnique({ where: { id } });
    if (!table) throw new NotFoundException('Стол не найден');
    const orders = await this.prisma.order.count({ where: { tableId: id } });
    if (orders > 0) {
      // У стола есть история заказов — деактивируем вместо удаления.
      const updated = await this.prisma.table.update({ where: { id }, data: { isActive: false } });
      this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { tableId: id, hallId: updated.hallId, action: 'deactivate-table' });
      return updated;
    }
    await this.prisma.table.delete({ where: { id } });
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, { tableId: id, hallId: table.hallId, action: 'delete-table' });
    return { ok: true };
  }

  private async ensureHall(id: string) {
    if (id.startsWith('delivery-hall:')) throw new NotFoundException('Зал не найден');
    const hall = await this.prisma.hall.findUnique({ where: { id } });
    if (!hall) throw new NotFoundException('Зал не найден');
    return hall;
  }

  // ===================== КАТЕГОРИИ И БЛЮДА =====================

  async menuOverview() {
    const [dishesCount, categoriesCount, activeDishes, agg] = await Promise.all([
      this.prisma.dish.count(),
      this.prisma.category.count({ where: { isActive: true } }),
      this.prisma.dish.count({ where: { isActive: true } }),
      this.prisma.dish.aggregate({ _avg: { price: true }, where: { isActive: true } }),
    ]);
    return {
      dishesCount,
      categoriesCount,
      activeDishesCount: activeDishes,
      avgPrice: agg._avg.price ? Number(agg._avg.price) : 0,
    };
  }

  async categoriesAll() {
    const categories = await this.prisma.category.findMany({
      where: { archivedAt: null },
      orderBy: categoryOrder,
      select: { ...categorySelect, coverColor: true },
    });
    return categories.map(category => ({ ...adminCategory(category), coverColor: category.coverColor }));
  }

  async createCategory(input: CreateCategoryDto, actor: AuditActor) {
    const dto = { ...input, name: input.name.trim() };
    const photo = { ...await categoryPhoto(dto.imageUrl), coverColor: dto.coverColor };
    const category = await this.prisma.$transaction(async (tx) => {
      await lockStationRouting(tx);
      await assertCategoryName(tx, dto.name);
      const prepStation = dto.prepStation ?? await defaultCategoryStation(tx);
      await assertAssignableStation(tx, prepStation);
      const settings = await categorySettings(tx, dto);
      const created = await tx.category.create({
        data: { name: dto.name, sortOrder: dto.sortOrder ?? 0, prepStation, ...settings, ...photo },
        select: categorySelect,
      });
      if (!dto.sourceRules?.length) return created;
      await saveCategorySourceRules(tx, getCafeId() ?? null, created.id, dto.sourceRules);
      return tx.category.findUniqueOrThrow({ where: { id: created.id }, select: categorySelect });
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.CATEGORY_CREATED,
      entityType: AuditEntity.CATEGORY,
      entityId: category.id,
      description: `${actor.name ?? 'Сотрудник'} добавил категорию «${category.name}»`,
      newValue: { name: category.name, taxId: category.taxId },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { categoryId: category.id, action: 'create-category' });
    return { ...adminCategory(category), coverColor: dto.coverColor ?? null };
  }

  async updateCategory(id: string, dto: UpdateCategoryDto, actor: AuditActor) {
    if (id === mainMenuCategoryId()) throw new BadRequestException('Главный экран — корневой раздел меню');
    const { position, parentId, taxId, taxMode, imageUrl, sourceRules, ...fields } = dto;
    const photo = await categoryPhoto(imageUrl);
    const { before, updated } = await this.prisma.$transaction(async (tx) => {
      if (fields.isActive !== undefined) await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      const before = await tx.category.findUnique({ where: { id, archivedAt: null }, select: { ...categorySelect, coverColor: true } });
      if (!before) throw new NotFoundException('Категория не найдена');
      if (fields.name !== undefined) {
        fields.name = fields.name.trim();
        await assertCategoryName(tx, fields.name, before.name);
      }
      await assertAssignableStation(tx, fields.prepStation);
      const settings = await categorySettings(tx, { parentId, taxId, taxMode }, before);
      const data = { ...fields, prepStation: fields.prepStation ?? undefined, ...photo, ...settings };
      if (position != null) {
        const categories = await tx.category.findMany({ where: { id: { not: mainMenuCategoryId() }, archivedAt: null }, orderBy: categoryOrder, select: { id: true, sortOrder: true } });
        const index = categories.findIndex((category) => category.id === id);
        if (index < 0) throw new NotFoundException('Категория не найдена');
        if (position < 1 || position > categories.length) {
          throw new BadRequestException('Позиция категории вне диапазона. Обновите список категорий.');
        }
        const [category] = categories.splice(index, 1);
        categories.splice(position - 1, 0, category);
        for (const [sortOrder, entry] of categories.entries()) {
          if (entry.id !== id && entry.sortOrder !== sortOrder) {
            await tx.category.update({ where: { id: entry.id }, data: { sortOrder } });
          }
        }
        data.sortOrder = position - 1;
      }
      if (sourceRules?.length) await saveCategorySourceRules(tx, getCafeId() ?? null, id, sourceRules);
      const updated = await tx.category.update({ where: { id }, data, select: categorySelect });
      if (updated.taxId !== before.taxId) await updateInheritedTaxes(tx, id, updated.taxId);
      return { before, updated };
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.CATEGORY_UPDATED,
      entityType: AuditEntity.CATEGORY,
      entityId: id,
      description: before.isActive !== updated.isActive
        ? `${actor.name ?? 'Сотрудник'} ${updated.isActive ? 'показал на кассе' : 'скрыл с кассы'} категорию «${updated.name}»`
        : `${actor.name ?? 'Сотрудник'} изменил категорию «${before.name}»`,
      oldValue: { name: before.name, isActive: before.isActive, taxId: before.taxId, sortOrder: before.sortOrder },
      newValue: { name: updated.name, isActive: updated.isActive, taxId: updated.taxId, sortOrder: updated.sortOrder },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { categoryId: id, action: 'update-category' });
    return { ...adminCategory(updated), coverColor: dto.coverColor === undefined ? before.coverColor : dto.coverColor };
  }

  async deleteCategory(id: string, dto: DeleteCategoryDto, actor: AuditActor) {
    if (id === mainMenuCategoryId()) throw new BadRequestException('Главный экран — корневой раздел меню');
    const { before, dishes } = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      const before = await tx.category.findUnique({ where: { id, cafeId: getCafeId() ?? null, archivedAt: null },
        select: { id: true, name: true, parentId: true, taxId: true } });
      if (!before) throw new NotFoundException('Категория не найдена');
      if (dto.strategy === 'move' && !dto.targetCategoryId) {
        throw new BadRequestException('Выберите категорию, в которую перенести позиции');
      }
      const dishes = await archiveCategory(tx, before, dto.strategy === 'move' ? dto.targetCategoryId : undefined);
      return { before, dishes };
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.CATEGORY_DELETED,
      entityType: AuditEntity.CATEGORY,
      entityId: id,
      description:
        `${actor.name ?? 'Сотрудник'} удалил категорию «${before.name}»` +
        (dishes > 0 ? (dto.strategy === 'move' ? ' (блюда перенесены)' : ' (вместе с блюдами)') : ''),
      oldValue: { name: before.name },
      metadata: { dishes, strategy: dto.strategy ?? 'delete' },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { categoryId: id });
    return { ok: true };
  }

  trashedCategories() {
    return this.prisma.$transaction(listTrashedCategories, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async restoreCategory(id: string, actor: AuditActor) {
    const category = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      return restoreCategoryGroup(tx, id);
    });
    await this.audit.log({
      actor, actionType: AuditAction.CATEGORY_RESTORED, entityType: AuditEntity.CATEGORY, entityId: id,
      description: `${actor.name ?? 'Сотрудник'} восстановил категорию «${category.name}» из корзины`,
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { categoryId: id, action: 'restore-category' });
    return category;
  }

  /** Меняет порядок категорий по переданному списку id. */
  async reorderCategories(ids: string[], actor: AuditActor) {
    await this.prisma.$transaction(async (tx) => {
      await lockStationRouting(tx);
      const categories = await tx.category.findMany({ where: { id: { in: ids }, archivedAt: null }, select: { id: true } });
      if (categories.length !== ids.length) throw new BadRequestException('Категория не найдена');
      for (const [sortOrder, id] of ids.entries()) {
        await tx.category.update({ where: { id }, data: { sortOrder } });
      }
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.CATEGORY_UPDATED,
      entityType: AuditEntity.CATEGORY,
      entityId: ids[0] ?? '',
      description: `${actor.name ?? 'Сотрудник'} изменил порядок категорий`,
      newValue: { order: ids },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { reorder: true });
    return this.categoriesAll();
  }

  /** Массовый перенос всех блюд из одной категории в другую. */
  async moveCategoryDishes(fromCategoryId: string, toCategoryId: string, actor: AuditActor) {
    if (fromCategoryId === toCategoryId) throw new BadRequestException('Категории совпадают');
    const { from, to, res } = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      const from = await this.ensureCategory(fromCategoryId, tx);
      const to = await this.ensureCategory(toCategoryId, tx);
      const res = await tx.dish.updateMany({ where: { categoryId: fromCategoryId, archivedAt: null }, data: { categoryId: toCategoryId } });
      return { from, to, res };
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.CATEGORY_UPDATED,
      entityType: AuditEntity.CATEGORY,
      entityId: fromCategoryId,
      description: `${actor.name ?? 'Сотрудник'} перенёс блюда (${res.count}) из «${from.name}» в «${to.name}»`,
      newValue: { from: from.name, to: to.name, count: res.count },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { moved: res.count });
    return { ok: true, moved: res.count };
  }

  /** Все блюда (включая неактивные) с категорией — для управления меню. */
  async dishesAll(params: { categoryId?: string; search?: string; goodsOnly?: boolean }, db: Prisma.TransactionClient = this.prisma) {
    const where: Prisma.DishWhereInput = {
      archivedAt: null,
      ...(params.goodsOnly ? { catalogKind: 'goods' } : {}),
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.search ? { name: { contains: params.search, mode: 'insensitive' } } : {}),
    };
    const dishes = await db.dish.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: this.dishInclude(),
    });
    const recipeDishIds = new Set((await db.recipeItem.findMany({ where: { dishId: { in: dishes.map((dish) => dish.id) } }, select: { dishId: true }, distinct: ['dishId'] })).map((row) => row.dishId));
    const stock = await projectDishStock(db, dishes);
    return dishes.map((dish) => withDishImageRef({ ...dish, trackInventory: stock.get(dish.id)!.trackInventory, stock: stock.get(dish.id)!.stock,
      variants: dish.variants.map((variant) => ({ ...variant, stock: stock.get(dish.id)!.variantStocks.get(variant.id) ?? null })),
      hasRecipe: recipeDishIds.has(dish.id),
      hasDirectStock: !!dish.stockIngredientId || dish.variants.some((variant) => !!variant.stockIngredientId) }));
  }

  goodsAll(includeCosts = false) {
    if (!includeCosts) return this.readGoods(this.prisma, false);
    return this.prisma.$transaction((tx) => this.readGoods(tx, true),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
  }

  private async readGoods(db: Prisma.TransactionClient, includeCosts: boolean) {
    const goods = await this.dishesAll({ goodsOnly: true }, db);
    const costs = includeCosts && goods.length
      ? await new RecipesService(db as PrismaService).goodsCostColumns() : undefined;
    return goods.map((dish) => {
      const variants = dish.variants;
      const units = dish.isWeighted
        ? [`${dish.weightedPriceBase} ${dish.weightedMeasure === 'volume' ? 'мл' : 'г'}`]
        : variants.length ? [...new Set(variants.map((variant) => variant.unit || dish.unit))] : [dish.unit];
      const price = variants.length ? Math.min(...variants.map((variant) =>
        goodsVariantSalePrice(variant.price, dish.discountType, dish.discountValue).toNumber())) : Number(dish.price);
      return { ...dish, goodsStation: dish.prepStation ?? dish.category.prepStation ?? 'none', goodsUnits: units, goodsPrice: price,
        ...(costs && { goodsCosts: costs.get(dish.id) }) };
    });
  }

  async exportGoods(query: GoodsExportQuery) {
    const columns = goodsExportColumns(query.columns);
    const cafeId = getCafeId();
    const [goods, stations, taxes] = await Promise.all([
      this.goodsAll(includesGoodsCosts(columns)),
      cafeId ? this.prisma.preparationStation.findMany({ where: { cafeId }, select: { id: true, name: true, isActive: true } }) : [],
      columns.includes('tax') || query.taxSort
        ? this.prisma.menuTax.findMany({ where: { cafeId: cafeId ?? null }, select: { id: true, name: true, rate: true } }) : [],
    ]);
    const names = new Map((cafeId ? stationCatalog(stations, cafeId) : BUILTIN_STATIONS).map((station) => [station.id, station.name]));
    return writeGoodsWorkbook(goods, query, columns, names,
      new Map(taxes.map((tax) => [tax.id, `${tax.name} · ${tax.rate.toNumber().toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`])));
  }

  private normalizeVariants(variants?: DishVariantDto[]): NormalizedDishVariant[] {
    return (variants ?? []).map((variant, index) => {
      const name = variant.name?.trim();
      const price = Number(variant.price);
      if (!name) {
        throw new BadRequestException('Укажите название варианта');
      }
      if (!Number.isFinite(price) || price <= 0) {
        throw new BadRequestException('Цена варианта должна быть больше 0');
      }
      return {
        id: variant.id?.trim() || undefined,
        name,
        price,
        sortOrder: index,
        stock: variant.stock,
        initialStock: variant.initialStock,
        unit: this.normalizeInventoryUnit(variant.unit),
      };
    });
  }

  private normalizeInventoryUnit(unit: string | undefined): string | undefined {
    if (unit === undefined) return undefined;
    return unitLabel(normalizeUnit(unit));
  }

  private resolveDishPrice(
    price: number | undefined,
    variants: NormalizedDishVariant[],
    currentPrice?: Prisma.Decimal,
  ): number {
    if (price !== undefined) {
      if (variants.length === 0 && price <= 0) {
        throw new BadRequestException('Цена блюда должна быть больше 0');
      }
      return price;
    }
    if (variants.length > 0) return Math.min(...variants.map((v) => v.price));
    if (currentPrice !== undefined && Number(currentPrice) > 0) return Number(currentPrice);
    throw new BadRequestException('Укажите цену блюда или добавьте варианты с ценами');
  }

  private dishInclude() {
    return {
      category: { select: { id: true, name: true, prepStation: true, taxId: true } },
      variants: { orderBy: { sortOrder: 'asc' as const } },
      setComponents: {
        orderBy: { sortOrder: 'asc' as const },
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
    };
  }

  async createDish(dto: CreateDishDto, actor: AuditActor) {
    if (dto.trackInventory || Number(dto.stock ?? 0) !== 0 || dto.variants?.some((variant) => Number(variant.stock ?? 0) !== 0)) {
      throw new BadRequestException('Складской учёт настраивается в «Состав и себестоимость». Остатки вносятся приходом или инвентаризацией');
    }
    const variants = this.normalizeVariants(dto.variants);
    const price = this.resolveDishPrice(dto.price, variants);
    const imageUrl = await normalizeDishImage(dto.imageUrl, storedDishImage(this.prisma));
    const dish = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      await reserveRecipeName(tx, dto.name);
      await this.ensureCategory(dto.categoryId, tx);
      await assertAssignableStation(tx, dto.prepStation);
      return tx.dish.create({
        data: {
          name: dto.name.trim(),
          categoryId: dto.categoryId,
          price: new Prisma.Decimal(price),
          description: dto.description,
          imageUrl,
          discountType: dto.discountType ?? 'none',
          discountValue: new Prisma.Decimal(dto.discountValue ?? 0),
          ...dishCookingTimeFields(dto),
          isAvailable: dto.isAvailable ?? true,
          isWeighted: dto.isWeighted ?? false,
          weightedMeasure: dto.weightedMeasure ?? 'weight',
          weightedPriceBase: dto.weightedPriceBase ?? 100,
          excludeFromDiscounts: dto.excludeFromDiscounts ?? false,
          trackInventory: false,
          unit: this.normalizeInventoryUnit(dto.unit),
          prepStation: dto.prepStation ?? null,
          ...await dishTaxFields(tx, dto),
          voiceName: dto.voiceName?.trim() || null,
          variants: variants.length
            ? {
                create: variants.map((variant) => ({
                  name: variant.name,
                  price: new Prisma.Decimal(variant.price),
                  sortOrder: variant.sortOrder,
                  unit: variant.unit,
                })),
              }
            : undefined,
        },
        include: this.dishInclude(),
      });
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.MENU_ITEM_CREATED,
      entityType: AuditEntity.MENU_ITEM,
      entityId: dish.id,
      description: `${actor.name ?? 'Сотрудник'} добавил блюдо «${dish.name}» (${Number(dish.price)} с)`,
      newValue: {
        name: dish.name,
        price: Number(dish.price),
        categoryId: dish.categoryId,
        variants: dish.variants.map((variant) => ({ name: variant.name, price: Number(variant.price) })),
      },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId: dish.id });
    return withDishImageRef(dish);
  }

  async updateDish(id: string, dto: UpdateDishDto, actor: AuditActor) {
    const dish = await this.prisma.dish.findUnique({
      where: { id, archivedAt: null },
      include: { _count: { select: { variants: true } }, variants: true },
    });
    if (!dish) throw new NotFoundException('Блюдо не найдено');
    const legacyError = 'Остатки изменяются в складе документом прихода или инвентаризации. Способ учёта — в «Состав и себестоимость»';
    if ((dto.trackInventory !== undefined && dto.trackInventory !== dish.trackInventory)
      || (dto.stock !== undefined && dto.stock !== dish.stock)
      || (dto.initialStock !== undefined && dto.initialStock !== dish.initialStock)) throw new BadRequestException(legacyError);
    for (const variant of dto.variants ?? []) {
      const previous = dish.variants.find((entry) => entry.id === variant.id);
      if ((variant.stock !== undefined && variant.stock !== (previous?.stock ?? 0))
        || (variant.initialStock !== undefined && variant.initialStock !== (previous?.initialStock ?? 0))) throw new BadRequestException(legacyError);
    }
    const { variants: variantsDto, stock: _stock, initialStock: _initialStock, trackInventory: _trackInventory,
      taxId: _taxId, taxExempt: _taxExempt, ...dishDto } = dto;
    const variants = variantsDto !== undefined ? this.normalizeVariants(variantsDto) : undefined;
    const data: Prisma.DishUpdateInput = { ...dishDto } as Prisma.DishUpdateInput;
    Object.assign(data, dishCookingTimeFields(dto));
    if (variants !== undefined || dto.price !== undefined) {
      data.price = new Prisma.Decimal(this.resolveDishPrice(dto.price, variants ?? [], dish.price));
    }
    if (dto.discountValue !== undefined) data.discountValue = new Prisma.Decimal(dto.discountValue);
    if (dto.voiceName !== undefined) data.voiceName = dto.voiceName?.trim() || null;
    if (dto.imageUrl !== undefined) data.imageUrl = await normalizeDishImage(dto.imageUrl, storedDishImage(this.prisma));
    if (dto.unit !== undefined) data.unit = this.normalizeInventoryUnit(dto.unit);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      if (dto.categoryId) await this.ensureCategory(dto.categoryId, tx);
      const current = await tx.dish.findUnique({ where: { id, archivedAt: null }, select: { name: true, catalogKind: true, isSet: true } });
      if (!current) throw new NotFoundException('Блюдо не найдено');
      if (dto.name !== undefined && !current.isSet && current.catalogKind === 'recipe') {
        await reserveRecipeName(tx, dto.name, current.name);
        data.name = dto.name.trim();
      }
      await assertAssignableStation(tx, dto.prepStation);
      Object.assign(data, await dishTaxFields(tx, dto));
      if (variants !== undefined) {
        const incomingIds = variants.map((variant) => variant.id).filter((variantId): variantId is string => !!variantId);
        if (incomingIds.length > 0) {
          const owned = await tx.dishVariant.count({ where: { dishId: id, id: { in: incomingIds } } });
          if (owned !== incomingIds.length) {
            throw new BadRequestException('Вариант блюда не найден');
          }
        }
        await tx.dishVariant.deleteMany({
          where: {
            dishId: id,
            ...(incomingIds.length > 0 ? { id: { notIn: incomingIds } } : {}),
          },
        });
        for (const variant of variants) {
          if (variant.id) {
            await tx.dishVariant.update({
              where: { id: variant.id },
              data: {
                name: variant.name,
                price: new Prisma.Decimal(variant.price),
                sortOrder: variant.sortOrder,
                unit: variant.unit,
              },
            });
          } else {
            await tx.dishVariant.create({
              data: {
                dishId: id,
                name: variant.name,
                price: new Prisma.Decimal(variant.price),
                sortOrder: variant.sortOrder,
                unit: variant.unit,
              },
            });
          }
        }
      }
      return tx.dish.update({
        where: { id },
        data,
        include: this.dishInclude(),
      });
    });
    // Меню изменилось — оповестим клиентов (официанты обновят список).
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId: id });

    const oldPrice = Number(dish.price);
    const newPrice = Number(updated.price);
    // Отдельная запись об изменении цены — самое спорное действие (ТЗ §3.4).
    if (dto.price !== undefined && oldPrice !== newPrice) {
      await this.audit.log({
        actor,
        actionType: AuditAction.MENU_ITEM_PRICE_CHANGED,
        entityType: AuditEntity.MENU_ITEM,
        entityId: id,
        description: `${actor.name ?? 'Сотрудник'} изменил цену блюда «${dish.name}» с ${oldPrice} с на ${newPrice} с`,
        oldValue: { price: oldPrice },
        newValue: { price: newPrice },
        metadata: { dishName: dish.name },
      });
    }
    // Общая запись об изменении блюда (имя/категория/доступность/скидка и т.п.).
    await this.audit.log({
      actor,
      actionType: AuditAction.MENU_ITEM_UPDATED,
      entityType: AuditEntity.MENU_ITEM,
      entityId: id,
      description: `${actor.name ?? 'Сотрудник'} изменил блюдо «${dish.name}»`,
      oldValue: {
        name: dish.name,
        price: oldPrice,
        categoryId: dish.categoryId,
        isAvailable: dish.isAvailable,
        isActive: dish.isActive,
      },
      newValue: {
        name: updated.name,
        price: newPrice,
        categoryId: updated.categoryId,
        isAvailable: updated.isAvailable,
        isActive: updated.isActive,
        isWeighted: updated.isWeighted,
        variants: updated.variants.map((variant) => ({ name: variant.name, price: Number(variant.price) })),
      },
    });
    return withDishImageRef(updated);
  }

  async deleteDish(id: string, actor: AuditActor) {
    const { dish, used } = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      const dish = await tx.dish.findUnique({ where: { id, archivedAt: null } });
      if (!dish) throw new NotFoundException('Блюдо не найдено');
      const used = await tx.orderItem.count({ where: { dishId: id } });
      if (!dish.isSet && dish.catalogKind === 'recipe') {
        await archiveRecipes(tx, [dish]);
      } else {
        await assertModifierTargetsCanBeRemoved(tx, [id], true);
        const attachments = await tx.menuModifierGroupDish.findMany({ where: { dishId: id }, select: { groupId: true } });
        await tx.dish.delete({ where: { id } });
        await removeUnusedModifierGroups(tx, attachments.map(({ groupId }) => groupId));
      }
      return { dish, used };
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.MENU_ITEM_DELETED,
      entityType: AuditEntity.MENU_ITEM,
      entityId: id,
      description: `${actor.name ?? 'Сотрудник'} удалил блюдо «${dish.name}»`,
      oldValue: { name: dish.name, price: Number(dish.price) },
      metadata: { hadOrderHistory: used > 0 },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId: id });
    return { ok: true };
  }

  async trashedRecipes() {
    const recipes = await this.prisma.dish.findMany({ where: { isSet: false, catalogKind: 'recipe', archivedAt: { gt: earliestRestorableDate() },
      archivedWithCategoryId: null, category: { archivedAt: null } },
      orderBy: [{ archivedAt: 'desc' }, { id: 'asc' }],
      select: { id: true, name: true, archivedAt: true, prepStation: true, category: { select: { id: true, name: true, prepStation: true } } } });
    return recipes.map(({ prepStation, category: { prepStation: categoryStation, ...category }, ...recipe }) => ({
      ...recipe, category, prepStation: prepStation ?? categoryStation,
    }));
  }

  async restoreRecipe(id: string, actor: AuditActor) {
    const recipe = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      const dish = await tx.dish.findFirst({ where: { id, isSet: false, catalogKind: 'recipe', archivedAt: { gt: earliestRestorableDate() },
        archivedWithCategoryId: null, category: { archivedAt: null } } });
      if (!dish) throw new NotFoundException('Техкарта отсутствует в корзине или срок восстановления истёк');
      await reserveRecipeName(tx, dish.name);
      return tx.dish.update({ where: { id }, data: { archivedAt: null, activeBeforeArchive: null, isActive: dish.activeBeforeArchive ?? true },
        select: { id: true, name: true } });
    });
    await this.audit.log({ actor, actionType: AuditAction.MENU_ITEM_UPDATED, entityType: AuditEntity.MENU_ITEM, entityId: id,
      description: `${actor.name ?? 'Сотрудник'} восстановил техкарту «${recipe.name}» из корзины` });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId: id });
    return recipe;
  }

  // ===================== СЕТЫ =====================

  /** Все сеты (включая неактивные) с составом — для управления. */
  setsAll() {
    return this.prisma.dish.findMany({
      where: { isSet: true, archivedAt: null },
      orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: this.dishInclude(),
    });
  }

  async previewSet(dto: SetPreviewDto) {
    return this.prisma.$transaction(async (tx) => {
      const cafeId = getCafeId() ?? null;
      const set = dto.dishId ? await tx.dish.findFirst({
        where: { id: dto.dishId, cafeId, isSet: true, archivedAt: null },
        select: { id: true, price: true, tax: true, taxExempt: true, category: { select: { tax: true } } },
      }) : null;
      if (dto.dishId && !set) throw new NotFoundException('Сет не найден');
      await assertAssignableStation(tx, dto.prepStation);
      if (dto.components.length) await this.validateSetComponents(dto.components, tx);

      const draftTax = await dishTaxFields(tx, dto);
      const exempt = draftTax.taxExempt ?? set?.taxExempt;
      const categoryTax = set ? set.category.tax : await this.setsCategoryTax(tx);
      const dishTax = draftTax.taxId === undefined ? set?.tax : draftTax.taxId ? await tx.menuTax.findFirst({
        where: { id: draftTax.taxId, cafeId },
      }) : null;
      const price = dto.price === undefined ? set?.price ?? null
        : dto.price === null ? null : new Prisma.Decimal(dto.price).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      return new RecipesService(tx as PrismaService).previewSet(
        this.mapSetComponents(dto.components), price, exempt ? null : dishTax ?? categoryTax, set?.id, dto.prepStation,
      );
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async createSet(dto: CreateSetDto, actor: AuditActor) {
    const set = await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      await this.validateSetComponents(dto.components, tx);
      await assertAssignableStation(tx, dto.prepStation);
      const categoryId = await this.ensureSetsCategory(tx);
      return tx.dish.create({
        data: {
          name: dto.name,
          categoryId,
          price: new Prisma.Decimal(dto.price),
          isSet: true,
          prepStation: dto.prepStation,
          ...await dishTaxFields(tx, dto),
          trackInventory: false,
          setComponents: { create: this.mapSetComponents(dto.components) },
        },
        include: this.dishInclude(),
      });
    });
    await this.audit.log({
      actor,
      actionType: AuditAction.MENU_ITEM_CREATED,
      entityType: AuditEntity.MENU_ITEM,
      entityId: set.id,
      description: `${actor.name ?? 'Сотрудник'} создал сет «${set.name}» (${Number(set.price)} с, ${dto.components.length} поз.)`,
      newValue: { name: set.name, price: Number(set.price), isSet: true },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId: set.id });
    return set;
  }

  async updateSet(id: string, dto: UpdateSetDto, actor: AuditActor) {
    const { set, updated } = await this.prisma.$transaction(async (tx) => {
      if (dto.components) await lockRecipeGraph(tx);
      await lockStationRouting(tx);
      const set = await tx.dish.findUnique({ where: { id, isSet: true, archivedAt: null }, select: { name: true, price: true } });
      if (!set) throw new NotFoundException('Сет не найден');
      await assertAssignableStation(tx, dto.prepStation);
      let compositionChanged = false;
      if (dto.components) {
        await this.validateSetComponents(dto.components, tx);
        const components = this.mapSetComponents(dto.components);
        const saved = await tx.setComponent.findMany({
          where: { setId: id },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        });
        compositionChanged = saved.length !== components.length || components.some((component, index) => {
          const previous = saved[index];
          return previous.dishId !== component.dishId || previous.dishVariantId !== component.dishVariantId
            || previous.quantity !== component.quantity || previous.removable !== component.removable
            || previous.replaceable !== component.replaceable;
        });
        if (compositionChanged) {
          await archiveDishRecipe(tx, id, actor);
          await tx.setComponent.deleteMany({ where: { setId: id } });
          await tx.setComponent.createMany({ data: components.map((component) => ({ ...component, setId: id })) });
        }
      }
      const updated = await tx.dish.update({
        where: { id, archivedAt: null },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.price !== undefined ? { price: new Prisma.Decimal(dto.price) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(compositionChanged ? { recipeVersion: { increment: 1 } } : {}),
          prepStation: dto.prepStation,
          ...await dishTaxFields(tx, dto),
        },
        include: this.dishInclude(),
      });
      return { set, updated };
    });

    await this.audit.log({
      actor,
      actionType: AuditAction.MENU_ITEM_UPDATED,
      entityType: AuditEntity.MENU_ITEM,
      entityId: id,
      description: `${actor.name ?? 'Сотрудник'} изменил сет «${updated.name}»`,
      oldValue: { name: set.name, price: Number(set.price) },
      newValue: { name: updated.name, price: Number(updated.price) },
    });
    this.events.emitBroadcast(SERVER_EVENTS.MENU_UPDATED, { dishId: id });
    return updated;
  }

  private mapSetComponents(components: SetComponentDto[]) {
    return components.map((c, idx) => ({
      dishId: c.dishId,
      dishVariantId: c.dishVariantId ?? null,
      quantity: c.quantity ?? 1,
      sortOrder: idx,
      removable: c.removable ?? true,
      replaceable: c.replaceable ?? true,
    }));
  }

  /**
   * Компоненты сета должны быть существующими активными обычными блюдами (не сетами).
   * Вариант (если указан) должен принадлежать своему блюду.
   */
  private async validateSetComponents(components: SetComponentDto[], db: Prisma.TransactionClient = this.prisma) {
    const ids = [...new Set(components.map((c) => c.dishId))];
    if (ids.length === 0) throw new BadRequestException('Добавьте блюда в состав сета');
    const dishes = await db.dish.findMany({
      where: { id: { in: ids } },
      select: { id: true, isSet: true, isActive: true, variants: { select: { id: true } } },
    });
    if (dishes.length !== ids.length) throw new BadRequestException('Блюдо состава не найдено');
    if (dishes.some((d) => d.isSet)) throw new BadRequestException('Нельзя добавить сет внутрь сета');
    if (dishes.some((d) => !d.isActive)) throw new BadRequestException('Блюдо состава отключено');
    const byId = new Map(dishes.map((d) => [d.id, d]));
    for (const c of components) {
      const dish = byId.get(c.dishId)!;
      if (c.dishVariantId) {
        if (!dish.variants.some((v) => v.id === c.dishVariantId)) {
          throw new BadRequestException('Вариант блюда состава не найден');
        }
      } else if (dish.variants.length > 0) {
        throw new BadRequestException('Выберите вариант блюда состава');
      }
    }
  }

  /** Категория «Сеты» (создаётся при необходимости). */
  private async ensureSetsCategory(tx: Prisma.TransactionClient): Promise<string> {
    const existing = await this.existingSetsCategory(tx);
    if (existing) return existing.id;
    const agg = await tx.category.aggregate({ where: { archivedAt: null }, _max: { sortOrder: true } });
    const cat = await tx.category.create({
      data: { name: 'Сеты', sortOrder: (agg._max.sortOrder ?? 0) + 1, prepStation: await defaultCategoryStation(tx) },
    });
    return cat.id;
  }

  private async setsCategoryTax(tx: Prisma.TransactionClient) {
    const category = await this.existingSetsCategory(tx);
    if (!category) return null;
    return (await tx.category.findUnique({ where: { id: category.id }, select: { tax: true } }))?.tax ?? null;
  }

  private async existingSetsCategory(tx: Prisma.TransactionClient) {
    const [category, duplicate] = await categoriesMatchingNames(tx, ['Сеты']);
    if (duplicate) throw new ConflictException(categoryNameConflict);
    return category;
  }

  private async ensureCategory(id: string, tx: Prisma.TransactionClient) {
    const cat = await tx.category.findUnique({ where: { id, archivedAt: null } });
    if (!cat) throw new NotFoundException('Категория не найдена');
    return cat;
  }
}
