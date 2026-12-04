import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { IsBoolean, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { sourceCafeId } from '../orders/source-catalog';

export class SaveOrderSourceDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(120)
  name: string;

  @IsBoolean()
  visibleOnPos: boolean;
}
const fields = { id: true, name: true, visibleOnPos: true } as const;
class UpdateOrderSourceDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(120)
  name?: string;

  @ValidateIf((_object, value) => value !== undefined) @IsBoolean()
  visibleOnPos?: boolean;
}

@Controller()
export class OrderSourcesController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private list(visibleOnly = false) {
    return this.prisma.orderSource.findMany({
      where: { cafeId: sourceCafeId(), archivedAt: null, visibleOnPos: visibleOnly ? true : undefined },
      select: fields, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  @Get('order-sources/pos')
  pos() { return this.list(true); }

  @Get('order-sources/catalog') @Roles(Role.ADMIN, Role.OWNER) @RequirePermission('sections.menu')
  catalog() { return this.list(); }

  @Get('admin/settings/order-sources') @Roles(Role.ADMIN, Role.OWNER) @RequirePermission('sections.settings')
  settings() { return this.list(); }

  @Post('admin/settings/order-sources') @Roles(Role.ADMIN, Role.OWNER) @RequirePermission('sections.settings')
  async create(@Body() dto: SaveOrderSourceDto, @CurrentUser() actor: AuthUser) {
    const row = await this.prisma.orderSource.create({ data: { cafeId: sourceCafeId(), name: dto.name, visibleOnPos: dto.visibleOnPos }, select: fields });
    await this.log(actor, row.id, row.name, 'добавил', null, row);
    return row;
  }

  @Patch('admin/settings/order-sources/:id') @Roles(Role.ADMIN, Role.OWNER) @RequirePermission('sections.settings')
  async update(@Param('id') id: string, @Body() dto: UpdateOrderSourceDto, @CurrentUser() actor: AuthUser) {
    if (dto.name === undefined && dto.visibleOnPos === undefined) throw new BadRequestException('Укажите свойства источника');
    const before = await this.active(id);
    const row = await this.prisma.orderSource.update({
      where: { cafeId: sourceCafeId(), id, archivedAt: null },
      data: { name: dto.name, visibleOnPos: dto.visibleOnPos }, select: fields,
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw new NotFoundException('Источник заказа не найден');
      throw error;
    });
    await this.log(actor, id, row.name, 'изменил', before, row);
    return row;
  }

  @Delete('admin/settings/order-sources/:id') @Roles(Role.ADMIN, Role.OWNER) @RequirePermission('sections.settings')
  async archive(@Param('id') id: string, @CurrentUser() actor: AuthUser) {
    const before = await this.active(id);
    const changed = await this.prisma.orderSource.updateMany({ where: { cafeId: sourceCafeId(), id, archivedAt: null },
      data: { archivedAt: new Date(), visibleOnPos: false } });
    if (!changed.count) throw new NotFoundException('Источник заказа не найден');
    await this.log(actor, id, before.name, 'удалил', before, null);
    return { ok: true };
  }

  private async active(id: string) {
    const row = await this.prisma.orderSource.findFirst({ where: { cafeId: sourceCafeId(), id, archivedAt: null }, select: fields });
    if (!row) throw new NotFoundException('Источник заказа не найден');
    return row;
  }

  private log(actor: AuthUser, id: string, name: string, action: string,
    oldValue: { name: string; visibleOnPos: boolean } | null, newValue: { name: string; visibleOnPos: boolean } | null) {
    return this.audit.log({ actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS, entityId: id,
      description: `${actor.name} ${action} источник заказов «${name}»`, oldValue, newValue });
  }
}
