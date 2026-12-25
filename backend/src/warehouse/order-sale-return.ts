import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { getCafeId } from '../tenant/tenant-context';
import { MANUAL_RETURN_LINE, lockOrderStock } from './ingredient-stock.service';
import { PACKAGING_LINE } from './movement-cost';
import { warehouseKey } from './recipe-resolution';
import { lockIngredients } from './stock-lock';
import { postStockMovement } from './stock-posting';
import { normalizeUnit, unitDef, unitLabel } from './units';
import { assertWarehousePermission } from './warehouse-permissions';

type Actor = Pick<AuthUser, 'id' | 'role' | 'name' | 'cafeId'> & Partial<Pick<AuthUser, 'permissions'>>;

/**
 * Возврат на склад того, что заказ списал автоматически, а на деле не потратили
 * (контейнер не понадобился, ингредиент не ушёл). Движение привязано к исходной продаже
 * (saleLineId, saleCycle), поэтому отмена заказа и пересчёт упаковки потом не вернут его второй раз.
 */
@Injectable()
export class OrderSaleReturnService {
  constructor(private readonly prisma: PrismaService) {}

  async returnSale(actor: Actor, movementId: string, quantity: number, reason: string) {
    assertWarehousePermission(actor, 'warehouseApprove');
    const note = reason.trim();
    if (!note) throw new BadRequestException('Укажите причину возврата');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new BadRequestException('Укажите количество больше нуля');
    const cafeId = getCafeId();
    if (!cafeId || actor.cafeId !== cafeId) throw new ForbiddenException('Нет доступа к складу этого заведения');
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.stockMovement.findFirst({ where: { id: movementId, cafeId, type: 'sale', sourceType: 'order' },
        select: { sourceId: true, ingredientId: true } });
      if (!found?.sourceId) throw new NotFoundException('Автосписание не найдено');
      await lockOrderStock(tx, found.sourceId);
      await lockIngredients(tx, [found.ingredientId]);
      const sale = await tx.stockMovement.findFirst({ where: { id: movementId, cafeId, type: 'sale', sourceType: 'order' },
        include: { ingredient: true, warehouse: true } });
      if (!sale?.sourceId || !sale.orderItemId || sale.change.gte(0)) throw new NotFoundException('Автосписание не найдено');
      const lane = warehouseKey(sale.warehouse);
      const sold = sale.change.abs();
      let available: Prisma.Decimal;
      if (sale.orderItemId.startsWith(PACKAGING_LINE)) {
        // Упаковку пересчитывают целиком по строке: вернуть можно то, что по ней сейчас числится списанным.
        const rows = await tx.stockMovement.findMany({ where: { cafeId, sourceType: 'order', sourceId: sale.sourceId,
          ingredientId: sale.ingredientId, type: { in: ['sale', 'return'] },
          OR: [{ orderItemId: sale.orderItemId }, { orderItemId: { startsWith: MANUAL_RETURN_LINE }, saleLineId: sale.orderItemId }] } });
        const consumed = rows.filter((row) => row.warehouseKey === lane)
          .reduce((sum, row) => sum.sub(row.change), new Prisma.Decimal(0));
        available = Prisma.Decimal.min(sold, consumed);
      } else {
        const rows = await tx.stockMovement.findMany({ where: { cafeId, sourceType: 'order', sourceId: sale.sourceId,
          ingredientId: sale.ingredientId, type: 'return', saleCycle: sale.saleCycle,
          OR: [{ saleLineId: sale.orderItemId }, { saleLineId: null, orderItemId: sale.orderItemId }] } });
        const returned = rows.filter((row) => row.warehouseKey === lane)
          .reduce((sum, row) => sum.add(row.change), new Prisma.Decimal(0));
        available = sold.sub(returned);
      }
      const unit = normalizeUnit(sale.ingredient.displayUnit);
      const factor = unitDef(unit).factor;
      const shown = (amount: Prisma.Decimal) => `${Number(amount.div(factor).toDecimalPlaces(3)).toLocaleString('ru-RU')} ${unitLabel(unit)}`;
      if (available.lte(0)) throw new BadRequestException('Это списание уже полностью вернули на склад');
      let change = new Prisma.Decimal(quantity).mul(factor).toDecimalPlaces(3);
      // Ввод в единицах показа может округлиться: разница в последнем знаке — это «всё».
      if (change.gt(available) && change.sub(available).lte(new Prisma.Decimal(factor).mul('0.001'))) change = available;
      if (change.gt(available)) throw new BadRequestException(`Вернуть можно не больше ${shown(available)}`);
      if (change.lte(0)) throw new BadRequestException('Укажите количество больше нуля');
      const { movement } = await postStockMovement(tx, {
        ingredientId: sale.ingredientId, warehouse: sale.warehouse, change, cost: sale.costAtMoment, costKnown: sale.costKnown,
        valuation: 'average', allowNegative: true,
        movement: { type: 'return', sourceType: 'order', sourceId: sale.sourceId, orderItemId: MANUAL_RETURN_LINE + randomUUID(),
          saleLineId: sale.orderItemId, saleCycle: sale.saleCycle, saleQuantity: 0,
          comment: 'Возврат на склад: ' + note, reason: note, actorId: actor.id, actorName: actor.name,
          recipeSnapshot: { kind: 'manual_return', saleMovementId: sale.id, amount: change.toString() } },
      });
      await tx.auditLog.create({ data: { cafeId, userId: actor.id, userName: actor.name, userRole: actor.role,
        actionType: 'WAREHOUSE_SALE_RETURNED', entityType: 'STOCK_MOVEMENT', entityId: movement.id,
        description: `Возвращено на склад: ${sale.ingredient.name}, ${shown(change)}`,
        metadata: { saleMovementId: sale.id, orderId: sale.sourceId, reason: note } } });
      return { id: movement.id, returned: Number(change.div(factor)), available: Number(available.sub(change).div(factor)) };
    });
  }
}
