import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Post, Query } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { getCafeId } from '../tenant/tenant-context';
import { lockIngredients } from './stock-lock';
import { documentedInputVat } from './input-vat-evidence';
import { loadInputVatLedger, taxLane } from './input-vat-ledger';
import { normalizeUnit, toBase, type UnitCode } from './units';

class VatReconciliationQuery {
  @IsOptional() @IsString() @MaxLength(120) category?: string;
  @IsOptional() @IsString() @MaxLength(160) ingredientId?: string;
}

class ConfirmInputVatDto {
  @IsString() @IsNotEmpty() @MaxLength(160) ingredientId: string;
  @IsString() @IsNotEmpty() @MaxLength(160) warehouseKey: string;
  @IsString() @IsNotEmpty() @MaxLength(180) sourceKey: string;
  @IsString() @MaxLength(240) documentRef: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) expectedQuantity: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) expectedBookAmount: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999999999999) netAmount: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999999999999) vatAmount: number;
  @IsInt() @Min(0) expectedRevision: number;
}

function cafeScope() {
  const id = getCafeId();
  if (!id) throw new BadRequestException('Заведение не назначено');
  return id;
}

@Controller('admin/warehouse/input-vat')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.warehouse', 'actions.warehouseCosts', 'actions.warehouseReports')
export class InputVatController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  report(@Query() query: VatReconciliationQuery) {
    const cafeId = cafeScope();
    return this.db.$transaction(async (tx) => {
      const items = await tx.ingredient.findMany({ where: { cafeId, id: query.ingredientId, category: query.category },
        select: { id: true, name: true, displayUnit: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
      const [ledger, warehouses] = await Promise.all([loadInputVatLedger(tx, cafeId, items.map((item) => item.id), true),
        tx.warehouse.findMany({ where: { cafeId }, select: { id: true, name: true, isDefault: true } })]);
      const names = new Map(warehouses.map((warehouse) => [warehouse.isDefault ? 'default' : warehouse.id, warehouse.name]));
      const byId = new Map(items.map((item) => [item.id, item]));
      const balances = items.flatMap((item) => [...new Set(['default', ...names.keys()])].flatMap((key) => {
        const lane = ledger.lanes.get(taxLane(item.id, key));
        if (!lane || lane.stock.isZero()) return [];
        const unit = normalizeUnit(item.displayUnit) as UnitCode;
        const factor = toBase(1, unit);
        const known = lane.stock.gt(0) && lane.stock.sub(lane.value.quantity).abs().lt('0.0000001');
        return [{ ingredientId: item.id, name: item.name, warehouse: names.get(key) ?? 'Основной склад', warehouseKey: key,
          unit, quantity: lane.stock.div(factor).toNumber(), unconfirmedQuantity: lane.stock.sub(lane.value.quantity).abs().div(factor).toNumber(),
          knownNet: lane.value.net.toDecimalPlaces(2).toNumber(), knownVat: lane.value.vat.toDecimalPlaces(2).toNumber(),
          gross: known ? lane.value.net.add(lane.value.vat).toDecimalPlaces(2).toNumber() : null }];
      }));
      const origins = ledger.origins.filter((row) => byId.has(row.ingredientId)).map((row) => {
        const item = byId.get(row.ingredientId)!;
        return { ingredientId: row.ingredientId, name: item.name, warehouseKey: row.warehouseKey,
          warehouse: names.get(row.warehouseKey) ?? 'Основной склад', sourceKey: row.sourceKey, sourceId: row.sourceId,
          kind: row.kind, date: row.date, baseQuantity: row.quantity.toNumber(), unit: normalizeUnit(item.displayUnit),
          quantity: row.quantity.div(toBase(1, normalizeUnit(item.displayUnit))).toNumber(),
          bookKnown: row.bookKnown, bookAmount: row.bookAmount?.toDecimalPlaces(2).toNumber() ?? null, confirmed: row.valid,
          revision: row.proof?.revision ?? 0, documentRef: row.proof?.documentRef ?? '', netAmount: row.proof?.netAmount.toNumber() ?? null,
          vatAmount: row.proof?.vatAmount.toNumber() ?? null, confirmedBy: row.proof?.actorName ?? null, confirmedAt: row.proof?.updatedAt ?? null };
      });
      const movements = ledger.journal.filter(({ row }) => byId.has(row.ingredientId)).reverse().map(({ row, delta, closing, complete }) => {
        const item = byId.get(row.ingredientId)!;
        const factor = toBase(1, normalizeUnit(item.displayUnit));
        return { id: row.id, name: item.name, date: row.createdAt, kind: row.type, sourceType: row.sourceType, sourceId: row.sourceId,
          warehouse: names.get(row.warehouseKey) ?? 'Основной склад', unit: normalizeUnit(item.displayUnit), quantity: row.change.div(factor).toNumber(),
          invoiceTax: documentedInputVat(row.inputVatEvidence)?.toDecimalPlaces(2).toNumber() ?? null,
          knownNet: delta.net.toDecimalPlaces(2).toNumber(), knownVat: delta.vat.toDecimalPlaces(2).toNumber(),
          gross: complete ? closing.net.add(closing.vat).toDecimalPlaces(2).toNumber() : null };
      });
      return { balances, origins, movements };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  @Post('confirm')
  @RequirePermission('sections.warehouse', 'actions.warehouseReports', 'actions.warehouseCosts', 'actions.warehouseApprove')
  confirm(@Body() dto: ConfirmInputVatDto, @CurrentUser() actor: AuthUser) {
    const cafeId = cafeScope();
    if (!dto.documentRef.trim()) throw new BadRequestException('Укажите номер и дату документа.');
    return this.db.$transaction(async (tx) => {
      await lockIngredients(tx, [dto.ingredientId]);
      const { origins } = await loadInputVatLedger(tx, cafeId, [dto.ingredientId]);
      const source = origins.find((row) => row.ingredientId === dto.ingredientId && row.warehouseKey === dto.warehouseKey && row.sourceKey === dto.sourceKey);
      if (!source || source.bookAmount == null) throw new NotFoundException('Исходный приход для сверки недоступен.');
      const book = source.bookAmount.toDecimalPlaces(2);
      const net = new Prisma.Decimal(dto.netAmount), vat = new Prisma.Decimal(dto.vatAmount);
      if (!book.eq(dto.expectedBookAmount) || !source.quantity.eq(dto.expectedQuantity)) throw new ConflictException('Приход изменился. Повторите сверку.');
      if (source.bookKnown && !book.eq(net) && !book.eq(net.add(vat))) throw new BadRequestException('Учётная стоимость должна совпадать с суммой документа до НДС или с суммой с НДС.');
      if (source.valid && source.proof?.documentRef === dto.documentRef.trim() && source.proof.netAmount.eq(net) && source.proof.vatAmount.eq(vat)) return { revision: source.proof.revision };
      if ((source.proof?.revision ?? 0) !== dto.expectedRevision) throw new ConflictException('Сверка уже изменена. Обновите отчёт.');
      const identity = { cafeId, ingredientId: dto.ingredientId, warehouseKey: dto.warehouseKey, sourceKey: dto.sourceKey };
      const data = { quantity: source.quantity, bookAmount: book, netAmount: net, vatAmount: vat, documentRef: dto.documentRef.trim(), actorId: actor.id, actorName: actor.name };
      const saved = await tx.stockInputVatConfirmation.upsert({ where: { cafeId_ingredientId_warehouseKey_sourceKey: identity },
        create: { ...identity, ...data }, update: { ...data, revision: { increment: 1 } } });
      await tx.auditLog.create({ data: { cafeId, userId: actor.id, userName: actor.name, userRole: actor.role,
        actionType: 'STOCK_INPUT_VAT_CONFIRMED', entityType: 'STOCK_MOVEMENT', entityId: dto.sourceKey,
        description: 'Сверена база входного НДС по документу ' + saved.documentRef,
        oldValue: source.proof ? JSON.parse(JSON.stringify(source.proof)) : Prisma.DbNull, newValue: JSON.parse(JSON.stringify(saved)) } });
      return { revision: saved.revision };
    });
  }
}
