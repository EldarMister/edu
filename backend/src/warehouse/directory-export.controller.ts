import { BadRequestException, Body, Controller, Post, Res } from '@nestjs/common';
import { Role } from '@prisma/client';
import { ArrayMaxSize, ArrayUnique, IsArray, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ReadOnlyExport, RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { hasPermission, resolvePermissions } from '../common/permissions';
import { WarehouseLocationsService } from './locations.service';
import { WarehousePackagesService } from './packages';
import { WarehouseSuppliersService } from './suppliers';
import { sendWarehouseWorkbook, warehouseMoneyFormat, warehouseRegisterRows, writeWarehouseRegister } from './warehouse-register-xlsx';

class DirectoryExportDto {
  @IsArray() @ArrayUnique() @IsString({ each: true }) @IsNotEmpty({ each: true }) @MaxLength(160, { each: true }) ids: string[];
  @IsArray() @ArrayMaxSize(11) @ArrayUnique() @IsString({ each: true }) @MaxLength(32, { each: true }) columns: string[];
}
type Cell = string | number | null;
type Fields = Record<string, { label: string; width: number; format?: string }>;
const number = { label: '#', width: 12 };
const name = { label: 'Название', width: 36 };
const address = { label: 'Адрес', width: 40 };
const money = (label: string) => ({ label, width: 23, format: warehouseMoneyFormat });
const layouts = {
  suppliers: {number, name: { ...name, label: 'Имя' }, phone: {label: 'Телефон', width: 23}, address,
    registration: {label: 'ЕГРПОУ', width: 18}, taxId: {label: 'Номер налогоплательщика', width: 28},
    comment: {label: 'Комментарий', width: 40}, count: {label: 'Количество поставок', width: 24},
    gross: money('Сумма поставок'), net: money('Сумма поставок без НДС'), debt: money('Сумма задолженности')},
  locations: {number, name, address, gross: money('Сумма'), net: money('Сумма без НДС')},
  packages: {number, name, unit: {label: 'Ед. измерения', width: 18}, quantity: {label: 'Количество', width: 18, format: '0.000###'}},
};
function workbook(title: string, fields: Fields, selected: string[], showCosts: boolean, rows: Record<string, Cell>[]) {
  if (selected.some(key => !Object.prototype.hasOwnProperty.call(fields, key))) throw new BadRequestException('Неизвестный столбец справочника');
  const keys = selected.filter(key => showCosts || !['gross', 'net', 'debt'].includes(key));
  return writeWarehouseRegister(title, keys.map(key => fields[key]), rows.map(row => keys.map(key => row[key])));
}
function hasCosts(user: AuthUser) {
  return hasPermission(resolvePermissions(user.role as Role, user.permissions), 'actions.warehouseCosts');
}

@Controller('admin/warehouse/directories')
@RequirePermission('sections.warehouse', 'actions.exportReports')
@Roles(Role.OWNER, Role.ADMIN)
export class DirectoryExportController {
  constructor(private readonly suppliers: WarehouseSuppliersService, private readonly packages: WarehousePackagesService,
    private readonly locations: WarehouseLocationsService) {}

  @Post('suppliers/export.xlsx') @ReadOnlyExport()
  async exportSuppliers(@Body() dto: DirectoryExportDto, @CurrentUser() user: AuthUser, @Res() response: Response) {
    const costs = hasCosts(user);
    const [suppliers, amounts] = await Promise.all([this.suppliers.list(true), costs ? this.suppliers.settlements() : []]);
    const byId = new Map(amounts.map(row => [row.supplierId, row]));
    const rows = warehouseRegisterRows(dto.ids, suppliers).map(row => {
      const settlement = byId.get(row.id);
      return {number: row.number, name: row.name, phone: row.phone, address: row.address, registration: row.registrationCode,
        taxId: row.taxId, comment: row.note, count: row.purchaseCount, gross: settlement?.purchaseTotal ?? null,
        net: settlement?.purchaseTotalWithoutTax ?? null, debt: settlement?.missingSettlementCount ? null : settlement?.knownDebt ?? null};
    });
    sendWarehouseWorkbook(response, workbook('Поставщики', layouts.suppliers, dto.columns, costs, rows), 'suppliers.xlsx');
  }

  @Post('locations/export.xlsx') @ReadOnlyExport() @Roles(Role.OWNER, Role.ADMIN, Role.KITCHEN, Role.BAR)
  async exportLocations(@Body() dto: DirectoryExportDto, @CurrentUser() user: AuthUser, @Res() response: Response) {
    const costs = hasCosts(user);
    const [{locations}, amounts] = await Promise.all([this.locations.list(user.cafeId), costs ? this.locations.valuation(user.cafeId) : []]);
    const byId = new Map(amounts.map(row => [row.warehouseId, row]));
    const numbered = locations.map((row, index) => ({...row, number: 'number' in row && typeof row.number === 'number' ? row.number : index + 1}));
    const rows = warehouseRegisterRows(dto.ids, numbered).map(row => {
      const value = byId.get(row.id);
      const base = value && !value.unknownCount ? value.stockValue : null;
      const gross = value && 'stockValueWithVat' in value ? typeof value.stockValueWithVat === 'number' ? value.stockValueWithVat : null : base;
      const net = value && 'stockValueWithoutVat' in value ? typeof value.stockValueWithoutVat === 'number' ? value.stockValueWithoutVat : null : base;
      return {number: row.number, name: row.name, address: row.address, gross, net};
    });
    sendWarehouseWorkbook(response, workbook('Склады', layouts.locations, dto.columns, costs, rows), 'warehouses.xlsx');
  }

  @Post('packages/export.xlsx') @ReadOnlyExport()
  async exportPackages(@Body() dto: DirectoryExportDto, @Res() response: Response) {
    const rows = warehouseRegisterRows(dto.ids, await this.packages.list(undefined, true)).map(row =>
      ({number: row.number, name: row.name, unit: row.unitLabel, quantity: row.quantity}));
    sendWarehouseWorkbook(response, workbook('Фасовки', layouts.packages, dto.columns, false, rows), 'packages.xlsx');
  }
}
