import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma, Role } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { createHash, randomUUID } from 'node:crypto';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { hasPermission, resolvePermissions } from '../common/permissions';
import { sendWarehouseWorkbook, warehouseDateColumn, warehouseMoneyFormat, warehouseRegisterColumns, writeWarehouseRegister } from './warehouse-register-xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { getCafeId } from '../tenant/tenant-context';
import { lockIngredients, lockWarehouseCatalog } from './stock-lock';
import { assertUnitMatchesType, costFromBase, fromBase, normalizeUnit, toBase, unitLabel, unitType as unitTypeOf, type UnitCode } from './units';
import { getWarehouseBalance, resolveWarehouse, warehouseBalances } from './warehouse-location';
import { IngredientsService } from './ingredients.service';
import { warehouseBalanceForRecipe } from './recipe-price-at-zero-stock';
import { archivePreparation, lockRecipeGraph, RecipeResolver, recipeStockAmount, warehouseKey } from './recipe-resolution';
import { massProcessing, measuredNetWeight, nonMassProcessing, processingSnapshot, processingStageResults, readProcessingStages } from './recipe-processing';
import { ProcessingOptionsDto } from './recipe-processing.dto';
import { postStockMovement } from './stock-posting';
import { inventoryReversalBlockedReason } from './closed-inventory-period';
import { warehouseDateRange } from './report-range';
import { recipeExportProcessing, type RecipeExportCard } from './recipe-export-workbook';

class CreatePreparationDto {
  @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @IsString() @MaxLength(16) unit: string;
}
class PreparationInputDto extends ProcessingOptionsDto {
  @IsString() @IsNotEmpty() ingredientId: string;
  @IsNumber() @Min(0.000001) quantity: number;
  @IsString() @MaxLength(16) unit: string;
}
class PreparationRecipeDto {
  @IsNumber() @Min(0.000001) outputQuantity: number;
  @IsString() @MaxLength(16) outputUnit: string;
  @IsOptional() @IsString() @MaxLength(12000) instructions?: string;
  @IsOptional() @IsIn(['virtual', 'stocked']) mode?: 'virtual' | 'stocked';
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PreparationInputDto) items: PreparationInputDto[];
}
class PreparationCardDto extends PreparationRecipeDto {
  @IsOptional() @IsString() @MaxLength(40) expectedUpdatedAt?: string;
  @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @IsString() @MaxLength(16) unit: string;
  @IsOptional() @IsString() @MaxLength(120) category?: string | null;
  @IsOptional() @IsString() @MaxLength(100) requestKey?: string;
  @IsOptional() @IsIn(['preparation', 'prepared_dish']) kind?: 'preparation' | 'prepared_dish';
}
class ProducePreparationDto {
  @IsNumber() @Min(0.000001) quantity: number;
  @IsString() @MaxLength(16) unit: string;
  @IsOptional() @IsString() warehouseId?: string;
  @IsOptional() @IsNumber() @Min(0.000001) plannedQuantity?: number;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PreparationInputDto) items?: PreparationInputDto[];
  @IsOptional() @IsString() @MaxLength(100) requestKey?: string;
  @IsOptional() @IsString() @MaxLength(100) batchNumber?: string;
  @IsOptional() @IsString() @MaxLength(40) expiresAt?: string;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}
class ProductionJournalQuery {
  @IsOptional() @IsString() @MaxLength(160) warehouseId?: string;
  @IsOptional() @IsString() @MaxLength(160) search?: string;
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
  @IsOptional() @IsIn(['posted', 'reversed']) status?: 'posted' | 'reversed';
  @IsOptional() @IsIn(['asc', 'desc']) sort?: 'asc' | 'desc';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
const productionColumns = {
  date: warehouseDateColumn, warehouse: { label: 'Склад', width: 28 },
  products: { label: 'Тех. карты и полуфабрикаты', width: 40 },
  quantity: { label: 'Кол-во', width: 18 },
  amount: { label: 'Сумма', width: 18, format: warehouseMoneyFormat },
  employee: { label: 'Сотрудник', width: 26 },
  comment: { label: 'Комментарий', width: 36 }, status: { label: 'Статус', width: 18 },
};
class ProductionExportDto extends ProductionJournalQuery {
  @Transform(({ value }) => typeof value === 'string' ? value.split(',') : value)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(8) @ArrayUnique()
  @IsString({ each: true }) @MaxLength(24, { each: true }) columns: string[];
}
class ReversePreparationDto {
  @IsString() @IsNotEmpty() @MaxLength(1000) reason: string;
}

@Injectable()
export class PreparationProductionService {
  constructor(private readonly prisma: PrismaService) {}

  async list(warehouseId?: string) {
    const cafeId = this.cafeId();
    const ingredients = await this.prisma.ingredient.findMany({ where: { cafeId, isPrepared: true, isActive: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    const warehouse = warehouseId === undefined ? null : await resolveWarehouse(this.prisma, warehouseId);
    const balances = await warehouseBalances(this.prisma, warehouse, ingredients);
    return ingredients.map((ingredient) => {
      const unit = ingredient.displayUnit as UnitCode, balance = balances.get(ingredient.id)!;
      return { id: ingredient.id, name: ingredient.name, displayUnit: unit, unitType: ingredient.unitType, mode: ingredient.preparationMode,
        unit: unitLabel(unit), stock: fromBase(Number(balance.stock), unit), costKnown: balance.valuationKnown,
        avgCost: balance.valuationKnown ? costFromBase(Number(balance.avgCost), unit) : null };
    });
  }

  async create(dto: CreatePreparationDto) {
    // Compatibility endpoint uses the same catalog creation logic as the common item card.
    return new IngredientsService(this.prisma).create({ name: dto.name, unit: dto.unit, kind: 'preparation' });
  }

  async getRecipe(id: string, warehouseId?: string) {
    const ingredient = await this.prepared(this.prisma, id);
    const recipe = await this.prisma.preparationRecipe.findUnique({
      where: { ingredientId: id }, include: { items: { include: { ingredient: true }, orderBy: { ingredientId: 'asc' } } },
    });
    const outputUnit = (recipe?.outputUnit ?? ingredient.displayUnit) as UnitCode;
    const warehouse = warehouseId ? await resolveWarehouse(this.prisma, warehouseId) : null;
    let totalCost = new Prisma.Decimal(0);
    const itemCosts = new Map<string, { cost: Prisma.Decimal; known: boolean }>();
    const missingCosts = new Set<string>(), resolver = new RecipeResolver(this.prisma, { allowInactive: true });
    for (const item of recipe?.items ?? []) {
      let rowCost = new Prisma.Decimal(0), rowKnown = true;
      for (const part of await resolver.expand(item.ingredientId, item.amount, warehouse, { roundPieces: false })) {
        const balance = await warehouseBalanceForRecipe(this.prisma, warehouse, part.ingredient);
        if (!balance.valuationKnown) { missingCosts.add(part.ingredient.name); rowKnown = false; }
        else rowCost = rowCost.add(part.amount.mul(balance.avgCost));
      }
      totalCost = totalCost.add(rowCost); itemCosts.set(item.ingredientId, { cost: rowCost, known: rowKnown });
    }
    return { id, updatedAt: ingredient.updatedAt.toISOString(), name: ingredient.name, category: ingredient.category, displayUnit: ingredient.displayUnit,
      unitType: ingredient.unitType, mode: ingredient.preparationMode, kind: ingredient.kind === 'prepared_dish' ? 'prepared_dish' as const : 'preparation' as const,
      instructions: recipe?.instructions ?? '', outputQuantity: recipe ? fromBase(Number(recipe.outputAmount), outputUnit) : 1, outputUnit, knownTotalCost: Number(totalCost.toDecimalPlaces(2)), totalCost: missingCosts.size || !recipe?.items.length ? null : Number(totalCost.toDecimalPlaces(2)), costKnown: !missingCosts.size && !!recipe?.items.length, missingCosts: [...missingCosts],
      items: recipe?.items.map((item) => {
        const unit = item.unit as UnitCode;
        const stages = readProcessingStages(item.processingStages);
        const cost = itemCosts.get(item.ingredientId);
        const measuredNetWeightGrams = item.measuredNetWeightGrams == null ? null : Number(item.measuredNetWeightGrams);
        const pieceWeight = item.ingredient.unitType === 'count' ? item.ingredient.pieceWeightGrams : null;
        const netAmount = item.netAmount ?? item.amount.mul(new Prisma.Decimal(100).sub(item.lossPercent)).div(100);
        const netWeightGrams = measuredNetWeightGrams ?? (pieceWeight ? Number(pieceWeight.mul(netAmount).toDecimalPlaces(3)) : null);
        return { ingredientId: item.ingredientId, name: item.ingredient.name, lineCost: cost?.known ? Number(cost.cost.toDecimalPlaces(2)) : null,
          costKnown: cost?.known ?? false, knownLineCost: Number(cost?.cost.toDecimalPlaces(2) ?? 0), quantity: fromBase(Number(item.amount), unit),
          netAmount: item.netAmount == null ? null : fromBase(Number(item.netAmount), unit), lossPercent: Number(item.lossPercent),
          measuredNetWeightGrams, netWeightGrams, roundPieceWriteoff: item.ingredient.roundPieceWriteoff,
          stockWriteoffAmount: fromBase(Number(recipeStockAmount(item.amount, item.ingredient.roundPieceWriteoff)), unit),
          processingMethod: item.processingMethod, processingStages: stages, processingBasis: item.processingBasis,
          processingStageResults: processingStageResults(stages, item.amount, unit), unit: item.unit };
      }) ?? [] };
  }

  async exportCards(ids: string[], includeComposition: boolean): Promise<RecipeExportCard[]> {
    return this.prisma.$transaction(async (tx) => {
      const orderedIds = [...new Set(ids)];
      const existing = await tx.ingredient.findMany({ where: { cafeId: this.cafeId(), id: { in: orderedIds }, isPrepared: true, isActive: true },
        select: { id: true } });
      const visible = new Set(existing.map(({ id }) => id));
      const service = new PreparationProductionService(tx as PrismaService);
      const cards: RecipeExportCard[] = [];
      for (const id of orderedIds) {
        if (!visible.has(id)) continue;
        const card = await service.getRecipe(id);
        cards.push({ name: card.name, category: card.category, type: card.kind === 'prepared_dish' ? 'Готовое блюдо' : 'Полуфабрикат',
          output: card.items.length ? { amount: card.outputQuantity, unit: unitLabel(card.outputUnit) } : null, cost: card.totalCost,
          items: includeComposition ? card.items.map((item) => ({ name: item.name, gross: item.quantity, unit: unitLabel(normalizeUnit(item.unit)),
            net: item.netAmount, netGrams: item.netWeightGrams, cost: item.lineCost,
            processing: recipeExportProcessing(item.processingStages, item.processingMethod),
          })) : [] });
      }
      return cards;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
  }

  async saveRecipe(id: string, dto: PreparationRecipeDto) {
    await this.prisma.$transaction(async (tx) => {
      await lockRecipeGraph(tx);
      await lockIngredients(tx, [id]);
      await this.writeRecipe(tx, id, dto);
    });
    return this.getRecipe(id);
  }

  async saveCard(dto: PreparationCardDto, id?: string) {
    const cafeId = this.cafeId();
    if (!dto.name?.trim()) throw new BadRequestException('Укажите название полуфабриката');
    if (dto.kind === 'prepared_dish' && dto.mode !== 'stocked') throw new BadRequestException('Для готового блюда включите складской выпуск');
    const unit = normalizeUnit(dto.unit);
    const targetId = id ?? (dto.requestKey
      ? 'preparation:' + createHash('sha256').update(cafeId + ':' + dto.requestKey).digest('hex')
      : randomUUID());
    await this.prisma.$transaction(async (tx) => {
      await lockWarehouseCatalog(tx);
      await lockRecipeGraph(tx);
      await lockIngredients(tx, [targetId]);
      const existing = await tx.ingredient.findFirst({ where: { id: targetId, cafeId } });
      if (id) {
        if (!existing?.isPrepared || !existing.isActive) throw new NotFoundException('Полуфабрикат не найден');
        if (dto.expectedUpdatedAt !== existing.updatedAt.toISOString()) throw new ConflictException('Полуфабрикат уже изменён. Обновите страницу перед сохранением.');
        if (existing.displayUnit !== unit) throw new BadRequestException('Единица измерения существующего полуфабриката не меняется');
        if (dto.kind !== undefined && existing.kind !== dto.kind) throw new BadRequestException('Тип существующей складской позиции не меняется в техкарте');
        await tx.ingredient.update({ where: { id, cafeId }, data: { name: dto.name.trim(), category: dto.category?.trim() || null } });
      } else if (existing) {
        // The same create request may arrive after a response was lost. It must
        // return its original record rather than create another preparation.
        await this.assertSameCard(tx, targetId, dto);
        return;
      } else {
        await tx.ingredient.create({ data: { id: targetId, cafeId, name: dto.name.trim(), category: dto.category?.trim() || null,
          unitType: unitTypeOf(unit), displayUnit: unit, kind: dto.kind ?? 'preparation', isPrepared: true, preparationMode: dto.mode ?? 'virtual' } });
      }
      await this.writeRecipe(tx, targetId, dto);
    });
    return this.getRecipe(targetId);
  }

  private async assertSameCard(tx: Prisma.TransactionClient, id: string, dto: PreparationCardDto) {
    const ingredient = await this.prepared(tx, id);
    const recipe = await tx.preparationRecipe.findUnique({ where: { ingredientId: id }, include: { items: { include: { ingredient: true } } } });
    const amount = (quantity: number, unit: string) => new Prisma.Decimal(quantity).mul(toBase(1, normalizeUnit(unit))).toDecimalPlaces(3);
    let matches = ingredient.name === dto.name.trim() && ingredient.category === (dto.category?.trim() || null) && ingredient.kind === (dto.kind ?? 'preparation') &&
      ingredient.displayUnit === normalizeUnit(dto.unit) && ingredient.preparationMode === (dto.mode ?? 'virtual') &&
      recipe?.outputUnit === normalizeUnit(dto.outputUnit) && recipe.outputAmount.eq(amount(dto.outputQuantity, dto.outputUnit)) &&
      (recipe.instructions ?? '') === (dto.instructions ?? '') && recipe.items.length === dto.items.length;
    for (const input of dto.items) {
      const saved = recipe?.items.find((item) => item.ingredientId === input.ingredientId);
      if (!saved) { matches = false; break; }
      const gross = this.amount(input.quantity, input.unit, saved.ingredient.unitType);
      const processing = this.inputProcessing(input, gross, saved.ingredient, saved);
      matches = matches && saved.unit === gross.unit && saved.amount.eq(processing.amount) &&
        (processing.netAmount == null ? saved.netAmount == null : saved.netAmount?.eq(processing.netAmount) === true) &&
        (processing.measuredNetWeightGrams == null ? saved.measuredNetWeightGrams == null : saved.measuredNetWeightGrams?.eq(processing.measuredNetWeightGrams) === true) &&
        saved.processingMethod === processing.processingMethod && saved.processingBasis === processing.processingBasis &&
        JSON.stringify(readProcessingStages(saved.processingStages)) === JSON.stringify(processing.processingStages);
    }
    if (!matches) throw new BadRequestException('Ключ создания уже использован с другим названием или составом полуфабриката');
  }

  private inputProcessing(input: PreparationInputDto, gross: { amount: Prisma.Decimal; unit: UnitCode },
    ingredient: Prisma.IngredientGetPayload<{}>, previous?: Prisma.PreparationRecipeItemGetPayload<{}>) {
    const processing = ingredient.unitType === 'mass' ? massProcessing(gross.amount, gross.unit, input, previous, ingredient.processingLosses)
      : { amount: gross.amount, ...nonMassProcessing(gross.amount, gross.unit, input, previous), processingStages: [], processingBasis: null };
    return { ...processing, measuredNetWeightGrams: measuredNetWeight(ingredient.unitType, gross.amount,
      input.measuredNetWeightGrams, previous?.measuredNetWeightGrams) };
  }

  private async writeRecipe(tx: Prisma.TransactionClient, id: string, dto: PreparationRecipeDto) {
    const cafeId = this.cafeId();
    const ids = dto.items.map((item) => item.ingredientId);
    if (!ids.length || ids.includes(id) || new Set(ids).size !== ids.length) throw new BadRequestException('Укажите разные ингредиенты, исключив сам полуфабрикат');
    const output = await this.prepared(tx, id);
    const { unit: outputUnit, amount: outputAmount } = this.amount(dto.outputQuantity, dto.outputUnit, output.unitType);
    const mode = dto.mode ?? output.preparationMode;
    if (!['virtual', 'stocked'].includes(mode)) throw new BadRequestException('Неизвестный режим заготовки');
    if (output.kind === 'prepared_dish' && mode === 'virtual' && output.preparationMode !== 'virtual')
      throw new BadRequestException('Для готового блюда включите складской выпуск');
    if (mode === 'virtual' && output.preparationMode !== mode) {
      const balances = await tx.warehouseStock.findMany({ where: { ingredientId: id } });
      if (!output.stock.isZero() || balances.some((balance) => !balance.stock.isZero())) throw new BadRequestException('Сначала израсходуйте или спишите остаток заготовки перед переходом в режим без остатка');
      if (await tx.dish.count({ where: { stockIngredientId: id } }) || await tx.dishVariant.count({ where: { stockIngredientId: id } })) throw new BadRequestException('Сначала отключите прямую продажу этой заготовки');
    }
    const [ingredients, previousRows] = await Promise.all([
      tx.ingredient.findMany({ where: { cafeId, id: { in: ids } } }),
      tx.preparationRecipeItem.findMany({ where: { cafeId, recipeId: id } }),
    ]);
    const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
    const previous = new Map(previousRows.map((row) => [row.ingredientId, row]));
    const items = dto.items.map((item) => {
      const ingredient = byId.get(item.ingredientId);
      if (!ingredient || !ingredient.isActive && !previous.has(item.ingredientId)) throw new NotFoundException('Ингредиент техкарты не найден');
      const gross = this.amount(item.quantity, item.unit, ingredient.unitType);
      const processing = this.inputProcessing(item, gross, ingredient, previous.get(item.ingredientId));
      if (!processing.amount.gt(0)) throw new BadRequestException('Брутто ингредиента должно быть больше нуля');
      return { cafeId, recipeId: id, ingredientId: item.ingredientId, unit: gross.unit, ...processing,
        processingStages: processing.processingStages.length ? processing.processingStages : Prisma.DbNull };
    });
    const edges = await tx.preparationRecipeItem.findMany({ where: { cafeId }, select: { recipeId: true, ingredientId: true } });
    const graph = new Map<string, string[]>();
    for (const edge of edges) if (edge.recipeId !== id) graph.set(edge.recipeId, [...(graph.get(edge.recipeId) ?? []), edge.ingredientId]);
    graph.set(id, ids);
    const visit = (node: string, path: Set<string>) => {
      if (path.has(node)) throw new BadRequestException('Рецептура создаёт циклическую зависимость заготовок');
      if (path.size > 32) throw new BadRequestException('Слишком много уровней рецептуры');
      const next = new Set([...path, node]);
      for (const child of graph.get(node) ?? []) visit(child, next);
    };
    visit(id, new Set());
    await archivePreparation(tx, output);
    await tx.ingredient.update({ where: { id }, data: { preparationMode: mode } });
    await tx.preparationRecipe.upsert({ where: { ingredientId: id }, create: { cafeId, ingredientId: id, outputUnit, outputAmount, instructions: dto.instructions }, update: { outputUnit, outputAmount, instructions: dto.instructions } });
    await tx.preparationRecipeItem.deleteMany({ where: { recipeId: id } });
    await tx.preparationRecipeItem.createMany({ data: items });
  }

  async produce(id: string, dto: ProducePreparationDto, actor?: Pick<AuthUser, 'id' | 'name'>) {
    const cafeId = this.cafeId();
    return this.prisma.$transaction(async (tx) => {
      const requestKey = dto.requestKey?.trim() || randomUUID();
      const key = 'production:' + cafeId + ':' + requestKey;
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS production_lock`;
      const requestFingerprint = this.productionFingerprint(id, dto);
      const previous = await tx.preparationBatch.findUnique({ where: { cafeId_requestKey: { cafeId, requestKey } } });
      if (previous) {
        if (previous.ingredientId !== id) throw new BadRequestException('Ключ повторной операции принадлежит другой заготовке');
        const previousFingerprint = (previous.items as { requestFingerprint?: string } | null)?.requestFingerprint;
        if (previousFingerprint && previousFingerprint !== requestFingerprint) throw new BadRequestException('Ключ повторной операции уже использован с другим составом или реквизитами партии');
        if (!previousFingerprint) throw new BadRequestException('Для старой партии используйте её документ; повторный запрос без сохранённого состава не допускается');
        const ingredient = await this.prepared(tx, id);
        const requestedAmount = this.amount(dto.quantity, dto.unit, ingredient.unitType).amount;
        if (!previous.actualQuantity.eq(requestedAmount) || (dto.warehouseId && dto.warehouseId !== previous.warehouseId)) throw new BadRequestException('Ключ повторной операции уже использован с другим количеством или складом');
        return this.serializeBatch(previous, ingredient);
      }
      await lockRecipeGraph(tx);
      const warehouse = await resolveWarehouse(tx, dto.warehouseId);
      if (!warehouse) throw new BadRequestException('Выберите склад производства');
      const output = await this.prepared(tx, id);
      if (output.preparationMode === 'virtual') throw new BadRequestException('Эта заготовка раскрывается в сырьё при продаже. Для производства включите отдельный остаток');
      const recipe = await tx.preparationRecipe.findUnique({ where: { ingredientId: id }, include: { items: true } });
      if (!recipe?.items.length) throw new BadRequestException('Сначала сохраните техкарту полуфабриката');
      const { unit, amount } = this.amount(dto.quantity, dto.unit, output.unitType);
      const planned = this.amount(dto.plannedQuantity ?? dto.quantity, dto.unit, output.unitType).amount;
      const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
      if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) throw new BadRequestException('Срок годности должен быть действительной будущей датой');
      const inputIds = dto.items?.map((item) => item.ingredientId);
      if (inputIds && new Set(inputIds).size !== inputIds.length) throw new BadRequestException('Не повторяйте сырьё в фактическом расходе');
      const raw = dto.items ? await tx.ingredient.findMany({ where: { id: { in: inputIds }, isActive: true } }) : [];
      const rawById = new Map(raw.map((ingredient) => [ingredient.id, ingredient]));
      const inputs = dto.items ? dto.items.map((item) => {
        const ingredient = rawById.get(item.ingredientId);
        if (!ingredient) throw new NotFoundException('Фактическое сырьё не найдено');
        return { ingredientId: item.ingredientId, ...this.amount(item.quantity, item.unit, ingredient.unitType) };
      }) : recipe.items.map((item) => ({ ingredientId: item.ingredientId, amount: item.amount.mul(planned).div(recipe.outputAmount), unit: item.unit }));
      const resolver = new RecipeResolver(tx), parts: Awaited<ReturnType<RecipeResolver['expand']>> = [];
      for (const input of inputs) parts.push(...await resolver.expand(input.ingredientId, input.amount, warehouse,
        { path: [id], exactStockQuantity: !!dto.items }));
      await lockIngredients(tx, [id, ...parts.map((part) => part.ingredient.id)]);
      const grouped = new Map<string, { ingredient: typeof output; amount: Prisma.Decimal }>();
      for (const part of parts) {
        const prior = grouped.get(part.ingredient.id);
        grouped.set(part.ingredient.id, { ingredient: part.ingredient, amount: (prior?.amount ?? new Prisma.Decimal(0)).add(part.amount) });
      }
      let totalCost = new Prisma.Decimal(0);
      let costKnown = true;
      const batchId = randomUUID(), actualItems: Prisma.InputJsonValue[] = [];
      const producedAt = new Date();
      for (const { ingredient, amount: unrounded } of grouped.values()) {
        const consumed = unrounded.toDecimalPlaces(3);
        if (consumed.lte(0)) throw new BadRequestException('Увеличьте объём партии: расход меньше точности учёта');
        const fresh = await tx.ingredient.findUniqueOrThrow({ where: { id: ingredient.id } });
        const balance = await getWarehouseBalance(tx, warehouse, fresh);
        if (balance.stock.lt(consumed)) throw new BadRequestException('Недостаточно сырья «' + ingredient.name + '» на выбранном складе');
        const cost = consumed.mul(balance.avgCost);
        costKnown = costKnown && balance.valuationKnown;
        totalCost = totalCost.add(cost);
        actualItems.push({ ingredientId: ingredient.id, name: ingredient.name, amount: consumed.toString(), unit: ingredient.displayUnit,
          quantity: fromBase(Number(consumed), ingredient.displayUnit as UnitCode), cost: cost.toString(), costAtMoment: balance.avgCost.toString(), costKnown: balance.valuationKnown });
        await postStockMovement(tx, { ingredientId: ingredient.id, warehouse, change: consumed.negated(),
          movement: { type: 'production', sourceType: 'production', sourceId: batchId, actorId: actor?.id, actorName: actor?.name, createdAt: producedAt,
            comment: 'Производство ' + (dto.batchNumber ?? batchId) + ': сырьё для «' + output.name + '»' } });
      }
      await postStockMovement(tx, { ingredientId: id, warehouse, change: amount, cost: totalCost.div(amount), costKnown, valuation: 'average',
        movement: { type: 'production', sourceType: 'production', sourceId: batchId, actorId: actor?.id, actorName: actor?.name, createdAt: producedAt,
          comment: 'Производство ' + (dto.batchNumber ?? batchId) + ': выпуск «' + output.name + '»' } });
      const batch = await tx.preparationBatch.create({ data: { id: batchId, cafeId, warehouseId: warehouse.id, ingredientId: id, requestKey,
        plannedQuantity: planned, actualQuantity: amount, totalCost: totalCost.toDecimalPlaces(2), costKnown, items: { requestFingerprint, actual: actualItems,
          recipe: recipe.items.map((item) => ({ ingredientId: item.ingredientId, amount: item.amount.toString(), unit: item.unit,
            netAmount: item.netAmount?.toString() ?? null, lossPercent: item.lossPercent.toString(), processingMethod: item.processingMethod, ...processingSnapshot(item) })),
          recipeInstructions: recipe.instructions, recipeOutputAmount: recipe.outputAmount.toString(), preparationRecipes: [...new Map(parts.flatMap((part) => part.preparations).map((snapshot) => [snapshot.signature, snapshot])).values()],
          actorId: actor?.id ?? null, actorName: actor?.name ?? null, ingredientName: output.name, warehouseName: warehouse.name },
        producedAt, expiresAt, batchNumber: dto.batchNumber?.trim() || null, comment: dto.comment?.trim() || null } });
      return this.serializeBatch(batch, output, unit, warehouse.name);
    });
  }

  async journal(warehouseId?: string) {
    return (await this.readJournal({ warehouseId }, 200)).rows;
  }

  async journalPage(query: ProductionJournalQuery) {
    return this.readJournal(query, query.pageSize ?? 50);
  }

  async journalWorkbook(dto: ProductionExportDto, showCosts: boolean) {
    const columns = warehouseRegisterColumns<keyof typeof productionColumns>(dto.columns, productionColumns, showCosts ? undefined : 'amount');
    const { rows } = await this.readJournal(dto, null);
    return writeWarehouseRegister('Производства', columns.map((key) => productionColumns[key]), rows.map((row) => {
      const cells = {
        date: row.producedAt, warehouse: row.warehouseName,
        products: row.batchNumber ? `${row.ingredientName} № ${row.batchNumber}` : row.ingredientName,
        quantity: `${row.actualQuantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${unitLabel(row.unit)}`,
        amount: row.totalCost, employee: row.actorName, comment: row.comment,
        status: row.reversedAt ? 'Сторнирована' : 'Проведена',
      };
      return columns.map((key) => cells[key]);
    }));
  }

  private async readJournal(query: ProductionJournalQuery, pageSize: number | null) {
    const cafeId = this.cafeId();
    return this.prisma.$transaction(async (tx) => {
      const warehouse = query.warehouseId === undefined ? null : await resolveWarehouse(tx, query.warehouseId);
      const search = query.search?.trim();
      const names = search ? await tx.ingredient.findMany({ where: { cafeId, name: { contains: search, mode: 'insensitive' } }, select: { id: true } }) : [];
      const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
      const where: Prisma.PreparationBatchWhereInput = {
        cafeId, ...(warehouse ? { warehouseId: warehouse.id } : {}),
        producedAt: warehouseDateRange(query.from, query.to),
        reversedAt: query.status === 'reversed' ? { not: null } : query.status === 'posted' ? null : undefined,
        ...(contains ? { OR: [{ ingredientId: { in: names.map(({ id }) => id) } }, { batchNumber: contains }, { comment: contains }] } : {}),
      };
      const totalRows = await tx.preparationBatch.count({ where });
      const page = pageSize === null ? 1 : Math.min(query.page ?? 1, Math.max(1, Math.ceil(totalRows / pageSize)));
      const sort = query.sort ?? 'desc';
      const batches = await tx.preparationBatch.findMany({
        where, orderBy: [{ producedAt: sort }, { id: sort }],
        ...(pageSize === null ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
      });
      const [ingredients, warehouses] = await Promise.all([
        tx.ingredient.findMany({ where: { cafeId, id: { in: [...new Set(batches.map((batch) => batch.ingredientId))] } } }),
        tx.warehouse.findMany({ where: { cafeId, id: { in: [...new Set(batches.map((batch) => batch.warehouseId))] } } }),
      ]);
      const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
      const warehouseNames = new Map(warehouses.map(({ id, name }) => [id, name]));
      const rows = batches.map((batch) => {
        const ingredient = byId.get(batch.ingredientId);
        if (!ingredient) throw new NotFoundException('Складская позиция производственной партии не найдена');
        return this.serializeBatch(batch, ingredient, undefined, warehouseNames.get(batch.warehouseId));
      });
      return { rows, totalRows, page, pageSize };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async batches(id: string) {
    const ingredient = await this.prepared(this.prisma, id);
    return (await this.prisma.preparationBatch.findMany({ where: { ingredientId: id, cafeId: this.cafeId() }, orderBy: { producedAt: 'desc' }, take: 100 }))
      .map((batch) => this.serializeBatch(batch, ingredient));
  }
  async batch(id: string) {
    const batch = await this.prisma.preparationBatch.findFirst({ where: { id, cafeId: this.cafeId() } });
    if (!batch) throw new NotFoundException('Производственная партия не найдена');
    const ingredient = await this.prisma.ingredient.findUniqueOrThrow({ where: { id: batch.ingredientId } });
    const movements = batch.reversedAt ? [] : await this.prisma.stockMovement.findMany({
      where: { cafeId: batch.cafeId, sourceType: 'production', sourceId: id, type: { in: ['production', 'correction'] } },
      select: { ingredientId: true, warehouseId: true },
    });
    const reversalBlockedReason = await this.reversalBlockedReason(this.prisma, batch, movements);
    const warehouse = await this.prisma.warehouse.findFirst({ where: { id: batch.warehouseId, cafeId: batch.cafeId } });
    return { ...this.serializeBatch(batch, ingredient, undefined, warehouse?.name), ...(reversalBlockedReason ? { reversalBlockedReason } : {}) };
  }

  async reverse(id: string, reason: string, actor: Pick<AuthUser, 'id' | 'name'>) {
    if (!reason?.trim()) throw new BadRequestException('Укажите причину сторнирования производства');
    const cafeId = this.cafeId();
    return this.prisma.$transaction(async (tx) => {
      const key = 'production-batch:' + cafeId + ':' + id;
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS batch_reverse_lock`;
      const batch = await tx.preparationBatch.findFirst({ where: { id, cafeId } });
      if (!batch) throw new NotFoundException('Производственная партия не найдена');
      const ingredient = await tx.ingredient.findUniqueOrThrow({ where: { id: batch.ingredientId } });
      if (batch.reversedAt) return this.serializeBatch(batch, ingredient);
      const history = { cafeId, sourceType: 'production', sourceId: id, type: { in: ['production', 'correction'] } } satisfies Prisma.StockMovementWhereInput;
      const ingredients = await tx.stockMovement.findMany({ where: history, select: { ingredientId: true } });
      if (!ingredients.length) throw new BadRequestException('Исходные движения производства не найдены');
      await lockIngredients(tx, ingredients.map(({ ingredientId }) => ingredientId));
      // A replay may have revalued the batch while this reversal waited for the stock locks.
      const movements = await tx.stockMovement.findMany({ where: history, include: { warehouse: true } });
      const blocked = await this.reversalBlockedReason(tx, batch, movements);
      if (blocked) throw new ConflictException(blocked);
      // Remove the produced output first; consumed/transferred output cannot be silently restored.
      for (const movement of movements.sort((a, b) => Number(b.change) - Number(a.change))) await postStockMovement(tx, {
        ingredientId: movement.ingredientId, warehouse: movement.warehouse, change: movement.change.negated(), cost: movement.costAtMoment, costKnown: movement.costKnown, valuation: 'value', allowNegative: false,
        movement: { type: 'cancel', sourceType: 'production', sourceId: id, actorId: actor.id, actorName: actor.name,
          comment: 'Сторно производства: ' + reason.trim(), recipeSnapshot: { productionReversal: true, originalMovementId: movement.id, reason: reason.trim() } },
      });
      const updated = await tx.preparationBatch.update({ where: { id }, data: { reversedAt: new Date(), reverseReason: reason.trim(), reversedById: actor.id } });
      return this.serializeBatch(updated, ingredient);
    });
  }
  private async reversalBlockedReason(tx: Prisma.TransactionClient, batch: Prisma.PreparationBatchGetPayload<{}>, movements: { ingredientId: string; warehouseId: string | null }[]) {
    if (batch.reversedAt || !movements.length) return null;
    const defaultWarehouse = movements.some((movement) => !movement.warehouseId) ? await resolveWarehouse(tx) : null;
    const scopes = movements.flatMap(({ ingredientId, warehouseId }) => {
      const resolvedId = warehouseId ?? defaultWarehouse?.id;
      return resolvedId ? [{ ingredientId, warehouseId: resolvedId }] : [];
    });
    return inventoryReversalBlockedReason(tx, batch.cafeId, batch.producedAt, scopes);
  }
  private productionFingerprint(id: string, dto: ProducePreparationDto) {
    const base = (quantity: number, unit: string) => new Prisma.Decimal(quantity).mul(toBase(1, normalizeUnit(unit))).toDecimalPlaces(3).toString();
    const date = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (date && !Number.isFinite(date.getTime())) throw new BadRequestException('Укажите действительную дату срока годности');
    return createHash('sha256').update(JSON.stringify({ id, quantity: base(dto.quantity, dto.unit), planned: base(dto.plannedQuantity ?? dto.quantity, dto.unit), warehouseId: dto.warehouseId ?? null,
      items: dto.items?.map((item) => ({ ingredientId: item.ingredientId, amount: base(item.quantity, item.unit) })).sort((a, b) => a.ingredientId.localeCompare(b.ingredientId)) ?? null,
      batchNumber: dto.batchNumber?.trim() ?? '', expiresAt: date?.toISOString() ?? null,
      ...(dto.comment?.trim() ? { comment: dto.comment.trim() } : {}) })).digest('hex');
  }
  private serializeBatch(batch: Prisma.PreparationBatchGetPayload<{}>, ingredient: Prisma.IngredientGetPayload<{}>,
    unit = ingredient.displayUnit as UnitCode, warehouseName?: string) {
    const savedItems = batch.items as { actual?: Record<string, unknown>[]; actorName?: string | null; ingredientName?: string; warehouseName?: string } | null;
    const items = savedItems && { ...savedItems, actual: savedItems.actual?.map((item) => {
      const known = typeof item.costKnown === 'boolean' ? item.costKnown : batch.costKnown;
      return { ...item, costKnown: known, cost: known ? item.cost : null, costAtMoment: known ? item.costAtMoment : null };
    }) };
    return { ...batch, items, batchId: batch.id, ingredientName: savedItems?.ingredientName ?? ingredient.name, kind: ingredient.kind,
      warehouseName: savedItems?.warehouseName ?? warehouseName ?? null, actorName: savedItems?.actorName ?? null,
      quantity: fromBase(Number(batch.actualQuantity), unit), unit,
      plannedQuantity: fromBase(Number(batch.plannedQuantity), unit), actualQuantity: fromBase(Number(batch.actualQuantity), unit),
      yieldDifference: fromBase(Number(batch.actualQuantity.sub(batch.plannedQuantity)), unit), totalCost: batch.costKnown ? Number(batch.totalCost) : null,
      unitCost: batch.costKnown ? Number(batch.totalCost.div(batch.actualQuantity).mul(toBase(1, unit)).toDecimalPlaces(2)) : null };
  }
  private cafeId() { const cafeId = getCafeId(); if (!cafeId) throw new BadRequestException('Заведение не назначено'); return cafeId; }
  private async prepared(tx: Prisma.TransactionClient, id: string) {
    const ingredient = await tx.ingredient.findFirst({ where: { id, cafeId: this.cafeId(), isPrepared: true, isActive: true } });
    if (!ingredient) throw new NotFoundException('Полуфабрикат не найден');
    return ingredient;
  }
  private amount(quantity: number, unitInput: string, unitType: 'mass' | 'volume' | 'count') {
    const unit = normalizeUnit(unitInput);
    assertUnitMatchesType(unit, unitType);
    if (!Number.isFinite(quantity)) throw new BadRequestException('Укажите количество');
    const amount = new Prisma.Decimal(quantity).mul(toBase(1, unit)).toDecimalPlaces(3);
    if (amount.lte(0) || amount.gte(100_000_000_000)) throw new BadRequestException('Количество вне допустимого диапазона');
    return { unit, amount };
  }
}

@Controller('admin/warehouse/preparation')
@Roles(Role.OWNER, Role.ADMIN, Role.KITCHEN, Role.BAR)
@RequirePermission('sections.warehouse')
class PreparationProductionController {
  constructor(private readonly preparation: PreparationProductionService) {}
  @Get() list(@Query('warehouseId') warehouseId?: string) { return this.preparation.list(warehouseId); }
  @Post() @RequirePermission('actions.warehouseRecipes')
  create(@Body() dto: CreatePreparationDto) { return this.preparation.create(dto); }
  @Post('card') @RequirePermission('actions.warehouseRecipes')
  createCard(@Body() dto: PreparationCardDto) { return this.preparation.saveCard(dto); }
  @Put(':id/card') @RequirePermission('actions.warehouseRecipes')
  updateCard(@Param('id') id: string, @Body() dto: PreparationCardDto) { return this.preparation.saveCard(dto, id); }
  @Get('batches')
  journal(@Query('warehouseId') warehouseId?: string) { return this.preparation.journal(warehouseId); }
  @Get('journal')
  journalPage(@Query() query: ProductionJournalQuery) { return this.preparation.journalPage(query); }
  @Get('journal/export.xlsx') @RequirePermission('actions.exportReports')
  async exportJournal(@Query() dto: ProductionExportDto, @CurrentUser() user: AuthUser, @Res() response: Response) {
    const showCosts = hasPermission(resolvePermissions(user.role as Role, user.permissions), 'actions.warehouseCosts');
    sendWarehouseWorkbook(response, await this.preparation.journalWorkbook(dto, showCosts), 'manufactures.xlsx');
  }
  @Get('batches/:batchId') batch(@Param('batchId') id: string) { return this.preparation.batch(id); }
  @Post('batches/:batchId/reverse') @Roles(Role.OWNER, Role.ADMIN) @RequirePermission('actions.warehouseApprove')
  reverse(@Param('batchId') id: string, @Body() dto: ReversePreparationDto, @CurrentUser() actor: AuthUser) { return this.preparation.reverse(id, dto.reason, actor); }
  @Get(':id/batches') batches(@Param('id') id: string) { return this.preparation.batches(id); }
  @Get(':id/recipe') recipe(@Param('id') id: string, @Query('warehouseId') warehouseId?: string) { return this.preparation.getRecipe(id, warehouseId); }
  @Put(':id/recipe') @RequirePermission('actions.warehouseRecipes')
  saveRecipe(@Param('id') id: string, @Body() dto: PreparationRecipeDto) { return this.preparation.saveRecipe(id, dto); }
  @Post(':id/batches') @RequirePermission('actions.warehouseProduce')
  produce(@Param('id') id: string, @Body() dto: ProducePreparationDto, @CurrentUser() actor: AuthUser) { return this.preparation.produce(id, dto, actor); }
}
@Module({ controllers: [PreparationProductionController], providers: [PreparationProductionService], exports: [PreparationProductionService] })
export class PreparationProductionModule {}
