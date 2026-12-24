import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { canSeeCosts } from '../admin/statistics.controller';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { LoyaltyAdminService } from './loyalty-admin.service';
import { clientReport } from './loyalty-report';
import { LoyaltyArchiveDto, LoyaltyBonusDto, LoyaltyCafeDto, LoyaltyClientDto, LoyaltyExclusionsDto, LoyaltyGroupDto, LoyaltyImportDto,
  LoyaltyPeriodDto, LoyaltyProgramsDto } from './loyalty.dto';

function cafeOf(user: AuthUser) {
  if (!user.cafeId) throw new ForbiddenException('Не выбрано заведение');
  return user.cafeId;
}

/** Приложение «ordo +» в разделе «Приложения»: подключение и карточка кафе у гостя. Право то же, что у остальных приложений. */
@Controller('admin/loyalty/app')
@Roles(Role.ADMIN, Role.OWNER)
export class LoyaltyAppController {
  constructor(private readonly loyalty: LoyaltyAdminService) {}

  /** Подключено ли: по нему появляются разделы в «Маркетинге», поэтому открыто и тем, у кого нет «Меню». */
  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.loyalty.status(cafeOf(user));
  }

  @Post('connect')
  @RequirePermission('sections.menu')
  connect(@CurrentUser() user: AuthUser) {
    return this.loyalty.connect(cafeOf(user), user);
  }

  @Post('disconnect')
  @RequirePermission('sections.menu')
  disconnect(@CurrentUser() user: AuthUser) {
    return this.loyalty.disconnect(cafeOf(user), user);
  }

  @Get()
  @RequirePermission('sections.menu')
  cabinet(@CurrentUser() user: AuthUser) {
    return this.loyalty.cabinet(cafeOf(user));
  }

  @Put('cafe')
  @RequirePermission('sections.menu')
  updateCafe(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyCafeDto) {
    return this.loyalty.updateCafe(cafeOf(user), dto, user);
  }
}

/** «Маркетинг»: клиенты, группы, программы лояльности и исключения. */
@Controller('admin/loyalty')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.marketing')
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyAdminService, private readonly db: PrismaService) {}

  @Get('groups')
  groups(@CurrentUser() user: AuthUser) {
    return this.loyalty.groups(cafeOf(user));
  }

  @Post('groups')
  createGroup(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyGroupDto) {
    return this.loyalty.saveGroup(cafeOf(user), dto, user);
  }

  @Put('groups/:id')
  updateGroup(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LoyaltyGroupDto) {
    return this.loyalty.saveGroup(cafeOf(user), dto, user, id);
  }

  @Delete('groups/:id')
  removeGroup(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.loyalty.removeGroup(cafeOf(user), id, user);
  }

  @Get('programs')
  programs(@CurrentUser() user: AuthUser) {
    return this.loyalty.programs(cafeOf(user));
  }

  @Put('programs')
  updatePrograms(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyProgramsDto) {
    return this.loyalty.updatePrograms(cafeOf(user), dto, user);
  }

  @Get('exclusions')
  exclusions(@CurrentUser() user: AuthUser) {
    return this.loyalty.exclusions(cafeOf(user));
  }

  @Put('exclusions')
  updateExclusions(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyExclusionsDto) {
    return this.loyalty.updateExclusions(cafeOf(user), dto, user);
  }

  @Get('clients')
  clients(@CurrentUser() user: AuthUser) {
    return this.loyalty.clients(cafeOf(user));
  }

  @Post('clients')
  createClient(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyClientDto) {
    return this.loyalty.createClient(cafeOf(user), dto, user);
  }

  // Статический путь объявлен раньше параметрического.
  @Post('clients/import')
  importClients(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyImportDto) {
    return this.loyalty.importClients(cafeOf(user), dto, user);
  }

  @Put('clients/:id')
  updateClient(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LoyaltyClientDto) {
    return this.loyalty.updateClient(cafeOf(user), id, dto, user);
  }

  @Patch('clients/:id/archive')
  archiveClient(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LoyaltyArchiveDto) {
    return this.loyalty.archiveClient(cafeOf(user), id, dto.archived, user);
  }

  @Post('clients/:id/bonuses')
  changeBonuses(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LoyaltyBonusDto) {
    return this.loyalty.changeBonuses(cafeOf(user), id, dto.amount, dto.comment, user);
  }

  /** Прибыль видит тот, кому открыта себестоимость, как в статистике продаж. */
  @Get('clients/:id/report')
  report(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: LoyaltyPeriodDto) {
    return this.db.$transaction((db) => clientReport(db, cafeOf(user), id, query, canSeeCosts(user)),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
  }
}
