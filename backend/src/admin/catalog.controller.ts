import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { GoodsExportQuery, goodsExportColumns, includesGoodsCosts } from './goods-xlsx';
import { hasPermission, resolvePermissions } from '../common/permissions';
import { MenuEntryService } from './menu-entry.service';
import { MenuEntryDto } from './menu-entry.dto';
import type { MenuImportFile } from './menu-import';
import { Role } from '@prisma/client';
import { assertWarehousePermission } from '../warehouse/warehouse-permissions';
import { CatalogService } from './catalog.service';
import { SaveFloorPlanDto, SetFloorPlanModeDto } from './floor-plan.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import {
  CreateCategoryDto,
  CreateDishDto,
  CreateSetDto,
  CreateHallDto,
  CreateTableDto,
  DeleteCategoryDto,
  MoveCategoryDishesDto,
  ReorderCategoriesDto,
  SetPreviewDto,
  UpdateCategoryDto,
  UpdateDishDto,
  UpdateSetDto,
  UpdateHallDto,
  UpdateTableDto,
} from './dto';

@Controller('admin')
@Roles(Role.ADMIN, Role.OWNER)
export class CatalogController {
  constructor(private readonly catalog: CatalogService, private readonly entries: MenuEntryService) {}

  @Get('menu/entries/:id') @RequirePermission('sections.menu')
  menuEntry(@Param('id') id: string) { return this.entries.get(id); }

  @Post('menu/entries') @RequirePermission('sections.menu', 'actions.editMenu')
  createMenuEntry(@Body() dto: MenuEntryDto, @CurrentUser() user: AuthUser) { this.assertRecipePermission(dto, user); return this.entries.save(null, dto, user); }

  @Put('menu/entries/:id') @RequirePermission('sections.menu', 'actions.editMenu')
  updateMenuEntry(@Param('id') id: string, @Body() dto: MenuEntryDto, @CurrentUser() user: AuthUser) { this.assertRecipePermission(dto, user); return this.entries.save(id, dto, user); }

  @Post('menu/import/:kind') @RequirePermission('sections.menu', 'actions.editMenu')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 } }))
  importMenu(@Param('kind') kind: string, @Query('apply') apply: string | undefined, @CurrentUser() user: AuthUser, @UploadedFile() file?: MenuImportFile) {
    if (kind !== 'goods' && kind !== 'recipe') throw new BadRequestException('Выберите товары или техкарты.');
    if (!file) throw new BadRequestException('Выберите файл для импорта.');
    const canEditRecipe = user.role === Role.OWNER ||
      hasPermission(user.permissions ?? resolvePermissions(user.role as Role, null), 'actions.warehouseRecipes');
    return this.entries.importCatalogue(kind, file, apply === 'true', canEditRecipe, user);
  }

  private assertRecipePermission(dto: MenuEntryDto, user: AuthUser) {
    if ((dto.recipe || dto.modifiers || dto.dish.variants?.some(({ ownRecipe }) => ownRecipe !== undefined))
      && user.role !== Role.OWNER && !hasPermission(user.permissions ?? resolvePermissions(user.role as Role, null), 'actions.warehouseRecipes')) {
      throw new ForbiddenException('Нет права изменять состав техкарты');
    }
  }

  // ---- Залы и столы (раздел «Столы») ----
  @Get('tables/overview')
  @RequirePermission('sections.tables')
  tablesOverview() {
    return this.catalog.tablesOverview();
  }

  @Get('halls')
  @RequirePermission('sections.tables')
  halls() {
    return this.catalog.hallsWithTables();
  }

  @Put('halls/:id/floor-plan')
  @RequirePermission('sections.tables')
  saveFloorPlan(@Param('id') id: string, @Body() dto: SaveFloorPlanDto) {
    return this.catalog.saveFloorPlan(id, dto);
  }

  @Put('tables/floor-plan-mode')
  @RequirePermission('sections.tables')
  setFloorPlanMode(@Body() dto: SetFloorPlanModeDto) {
    return this.catalog.setFloorPlanMode(dto.useFloorPlan);
  }

  @Post('halls')
  @RequirePermission('sections.tables')
  createHall(@Body() dto: CreateHallDto) {
    return this.catalog.createHall(dto);
  }

  @Patch('halls/:id')
  @RequirePermission('sections.tables')
  updateHall(@Param('id') id: string, @Body() dto: UpdateHallDto) {
    return this.catalog.updateHall(id, dto);
  }

  @Delete('halls/:id')
  @RequirePermission('sections.tables')
  deleteHall(@Param('id') id: string) {
    return this.catalog.deleteHall(id);
  }

  @Post('tables')
  @RequirePermission('sections.tables')
  createTable(@Body() dto: CreateTableDto, @CurrentUser() user: AuthUser) {
    return this.catalog.createTable(dto, user);
  }

  @Get('tables/:id/changes')
  @RequirePermission('sections.tables')
  tableChanges(@Param('id') id: string) {
    return this.catalog.tableChanges(id);
  }

  @Patch('tables/:id')
  @RequirePermission('sections.tables')
  updateTable(@Param('id') id: string, @Body() dto: UpdateTableDto, @CurrentUser() user: AuthUser) {
    return this.catalog.updateTable(id, dto, user);
  }

  @Delete('tables/:id')
  @RequirePermission('sections.tables')
  deleteTable(@Param('id') id: string) {
    return this.catalog.deleteTable(id);
  }

  // ---- Категории и блюда (раздел «Меню») ----
  @Get('menu/overview')
  @RequirePermission('sections.menu')
  menuOverview() {
    return this.catalog.menuOverview();
  }

  @Get('categories')
  @RequirePermission('sections.menu')
  categories() {
    return this.catalog.categoriesAll();
  }

  @Get('categories/trash')
  @RequirePermission('sections.menu', 'actions.editMenu')
  trashedCategories() {
    return this.catalog.trashedCategories();
  }

  @Post('categories/:id/restore')
  @RequirePermission('sections.menu', 'actions.editMenu')
  restoreCategory(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.catalog.restoreCategory(id, user);
  }

  @Post('categories')
  @RequirePermission('sections.menu', 'actions.editMenu')
  createCategory(@Body() dto: CreateCategoryDto, @CurrentUser() user: AuthUser) {
    return this.catalog.createCategory(dto, user);
  }

  @Patch('categories/reorder')
  @RequirePermission('sections.menu', 'actions.editMenu')
  reorderCategories(@Body() dto: ReorderCategoriesDto, @CurrentUser() user: AuthUser) {
    return this.catalog.reorderCategories(dto.ids, user);
  }

  @Post('categories/move-dishes')
  @RequirePermission('sections.menu', 'actions.editMenu')
  moveCategoryDishes(@Body() dto: MoveCategoryDishesDto, @CurrentUser() user: AuthUser) {
    return this.catalog.moveCategoryDishes(dto.fromCategoryId, dto.toCategoryId, user);
  }

  @Patch('categories/:id')
  @RequirePermission('sections.menu', 'actions.editMenu')
  updateCategory(@Param('id') id: string, @Body() dto: UpdateCategoryDto, @CurrentUser() user: AuthUser) {
    return this.catalog.updateCategory(id, dto, user);
  }

  @Delete('categories/:id')
  @RequirePermission('sections.menu', 'actions.editMenu')
  deleteCategory(@Param('id') id: string, @Body() dto: DeleteCategoryDto, @CurrentUser() user: AuthUser) {
    return this.catalog.deleteCategory(id, dto ?? {}, user);
  }

  @Get('dishes')
  @RequirePermission('sections.menu')
  dishes(@Query('categoryId') categoryId?: string, @Query('search') search?: string) {
    return this.catalog.dishesAll({ categoryId, search });
  }

  @Get('menu/goods')
  @RequirePermission('sections.menu')
  goods(@Query('costs') costs: string | undefined, @CurrentUser() user: AuthUser) {
    if (costs === 'true') assertWarehousePermission(user, 'warehouseCosts');
    return this.catalog.goodsAll(costs === 'true');
  }

  @Get('menu/recipes/trash')
  @RequirePermission('sections.menu', 'actions.editMenu')
  trashedRecipes() { return this.catalog.trashedRecipes(); }

  @Post('menu/recipes/:id/restore')
  @RequirePermission('sections.menu', 'actions.editMenu')
  restoreRecipe(@Param('id') id: string, @CurrentUser() user: AuthUser) { return this.catalog.restoreRecipe(id, user); }

  @Get('menu/goods/export.xlsx')
  @RequirePermission('sections.menu', 'actions.exportReports')
  async exportGoods(@Query() query: GoodsExportQuery, @Res() response: Response, @CurrentUser() user: AuthUser) {
    if (includesGoodsCosts(goodsExportColumns(query.columns))) assertWarehousePermission(user, 'warehouseCosts');
    const workbook = await this.catalog.exportGoods(query);
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    response.setHeader('Content-Disposition', 'attachment; filename="menu-goods.xlsx"');
    response.send(workbook);
  }

  @Post('dishes')
  @RequirePermission('sections.menu', 'actions.editMenu')
  createDish(@Body() dto: CreateDishDto, @CurrentUser() user: AuthUser) {
    return this.catalog.createDish(dto, user);
  }

  @Patch('dishes/:id')
  @RequirePermission('sections.menu', 'actions.editMenu')
  updateDish(@Param('id') id: string, @Body() dto: UpdateDishDto, @CurrentUser() user: AuthUser) {
    return this.catalog.updateDish(id, dto, user);
  }

  @Delete('dishes/:id')
  @RequirePermission('sections.menu', 'actions.editMenu')
  deleteDish(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.catalog.deleteDish(id, user);
  }

  // ---- Сеты (раздел «Меню») ----
  @Get('sets')
  @RequirePermission('sections.menu')
  sets() {
    return this.catalog.setsAll();
  }

  @Post('sets/preview')
  @HttpCode(200)
  previewSet(@Body() dto: SetPreviewDto, @CurrentUser() user: AuthUser) {
    // Preview is available to readers with cost permissions as well as to editors.
    if (user.role !== Role.OWNER && !hasPermission(resolvePermissions(user.role as Role, user.permissions), 'sections.menu')) {
      throw new ForbiddenException();
    }
    assertWarehousePermission(user, 'warehouseCosts');
    return this.catalog.previewSet(dto);
  }

  @Post('sets')
  @RequirePermission('sections.menu', 'actions.editMenu')
  createSet(@Body() dto: CreateSetDto, @CurrentUser() user: AuthUser) {
    return this.catalog.createSet(dto, user);
  }

  @Patch('sets/:id')
  @RequirePermission('sections.menu', 'actions.editMenu')
  updateSet(@Param('id') id: string, @Body() dto: UpdateSetDto, @CurrentUser() user: AuthUser) {
    return this.catalog.updateSet(id, dto, user);
  }

  @Delete('sets/:id')
  @RequirePermission('sections.menu', 'actions.editMenu')
  deleteSet(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.catalog.deleteDish(id, user);
  }
}
