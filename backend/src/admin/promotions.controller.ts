import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, Post, Put } from '@nestjs/common';
import { DiscountAccess, Role } from '@prisma/client';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt,
  IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';

const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const day = /^\d{4}-\d{2}-\d{2}$/;

class AccessDto {
  @IsEnum(DiscountAccess) access: DiscountAccess;
}

export class PromotionDto extends AccessDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 100) name: string;
  @Type(() => Object) @IsBoolean() enabled: boolean;
  @Type(() => Object) @IsBoolean() automatic: boolean;
  @Type(() => Object) @IsBoolean() birthday: boolean;
  /** Older clients do not send it: such a promotion is not rounded. */
  @IsOptional() @Type(() => Object) @IsBoolean() roundTotal?: boolean;
  /** Whether guests see it in ordo +. Older clients do not send it: see `guestVisible` in schema.prisma. */
  @IsOptional() @Type(() => Object) @IsBoolean() guestVisible?: boolean | null;
  @IsIn(['percent', 'fixed']) type: 'percent' | 'fixed';
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(99999999.99) value: number;
  @Matches(day) @IsDateString({ strict: true }) startDate: string;
  @ValidateIf((_, value) => value !== null)
  @Matches(day) @IsDateString({ strict: true }) endDate: string | null;
  @Matches(time) startTime: string;
  @Matches(time) endTime: string;
  @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true })
  weekdays: number[];
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99999999.99) minAmount: number;
  @IsInt() @Min(1) @Max(99999) minQuantity: number;
  @IsArray() @ArrayUnique() @ArrayMaxSize(1000) @IsString({ each: true }) categoryIds: string[];
  @IsArray() @ArrayUnique() @ArrayMaxSize(1000) @IsString({ each: true }) dishIds: string[];
  @IsArray() @ArrayUnique() @ArrayMaxSize(1000) @IsString({ each: true }) excludedCategoryIds: string[];
  @IsArray() @ArrayUnique() @ArrayMaxSize(1000) @IsString({ each: true }) excludedDishIds: string[];
}

function cafe(user: AuthUser) {
  if (!user.cafeId) throw new ForbiddenException('Не выбрано заведение');
  return user.cafeId;
}

@Controller('admin/promotions')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.marketing')
export class PromotionsController {
  constructor(private db: PrismaService, private audit: AuditService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const cafeId = cafe(user);
    const [promotions, categories, dishes, settings] = await Promise.all([
      this.db.promotion.findMany({ where: { cafeId }, orderBy: [{ enabled: 'desc' }, { name: 'asc' }] }),
      // Archived categories and dishes cannot be sold, so they are not offered for a new condition.
      this.db.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.db.dish.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true, categoryId: true,
        discountType: true, discountValue: true, excludeFromDiscounts: true }, orderBy: { name: 'asc' } }),
      this.db.settings.findUnique({ where: { cafeId }, select: { menuDiscountAccess: true, paymentTaker: true } }),
    ]);
    return { promotions, categories, dishes, menuDiscountAccess: settings?.menuDiscountAccess ?? 'both',
      paymentTaker: settings?.paymentTaker === 'register' ? 'register' : 'waiter' };
  }

  @Put('menu-access')
  async menuAccess(@CurrentUser() actor: AuthUser, @Body() { access }: AccessDto) {
    const cafeId = cafe(actor);
    const settings = await this.db.settings.upsert({ where: { cafeId }, create: { cafeId, menuDiscountAccess: access },
      update: { menuDiscountAccess: access }, select: { id: true, menuDiscountAccess: true } });
    await this.audit.log({ actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS,
      entityId: settings.id, description: 'Изменены права на оплату блюд со скидкой', newValue: { menuDiscountAccess: access } });
    return settings;
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: PromotionDto) {
    return this.save(user, dto);
  }

  @Put(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PromotionDto) {
    return this.save(user, dto, id);
  }

  private async save(actor: AuthUser, dto: PromotionDto, id?: string) {
    const cafeId = cafe(actor);
    if (dto.type === 'percent' && dto.value > 100) throw new BadRequestException('Скидка не может превышать 100%');
    if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('Проверьте даты акции');
    if (dto.birthday && dto.automatic) throw new BadRequestException('День рождения подтверждает сотрудник при оплате');
    const categoryIds = [...new Set([...dto.categoryIds, ...dto.excludedCategoryIds])];
    const dishIds = [...new Set([...dto.dishIds, ...dto.excludedDishIds])];
    if (categoryIds.length !== dto.categoryIds.length + dto.excludedCategoryIds.length
      || dishIds.length !== dto.dishIds.length + dto.excludedDishIds.length) {
      throw new BadRequestException('Одна и та же позиция выбрана и исключена');
    }
    const [categories, dishes] = await Promise.all([
      this.db.category.count({ where: { cafeId, id: { in: categoryIds } } }),
      this.db.dish.count({ where: { cafeId, id: { in: dishIds } } }),
    ]);
    if (categories !== categoryIds.length || dishes !== dishIds.length) {
      throw new BadRequestException('Категория или блюдо не найдены в меню заведения');
    }
    const promotion = id
      ? await this.db.promotion.update({ where: { id, cafeId }, data: { ...dto } })
      : await this.db.promotion.create({ data: { ...dto, cafeId } });
    await this.audit.log({ actor, actionType: AuditAction.PROMOTION_UPDATED, entityType: AuditEntity.PROMOTION,
      entityId: promotion.id, description: `${id ? 'Изменена' : 'Создана'} акция «${dto.name}»`, newValue: { ...dto } });
    return promotion;
  }

  @Delete(':id')
  async remove(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    const removed = await this.db.promotion.delete({ where: { id, cafeId: cafe(actor) } });
    await this.audit.log({ actor, actionType: AuditAction.PROMOTION_UPDATED, entityType: AuditEntity.PROMOTION,
      entityId: id, description: `Удалена акция «${removed.name}»` });
    return { id };
  }
}
