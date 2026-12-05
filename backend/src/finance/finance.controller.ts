import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { assertWarehousePermission } from '../warehouse/warehouse-permissions';
import { financeTenant } from './finance-access';
import { sendWarehouseWorkbook } from '../warehouse/warehouse-register-xlsx';
import { profitLossWorkbook } from './profit-loss';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import {
  FinanceAccountCreateDto, FinanceAccountUpdateDto, FinanceCategoryCreateDto, FinanceCategoryDeleteDto, FinanceCategoryUpdateDto,
  FinanceQueryDto, FinanceTransactionDto, SalaryAccrualDto, SalaryPaymentDto,
  CashHandoverQueryDto, CashHandoverSaveDto, CashHandoverSettingsDto,
  FinanceTransactionEditDto, FinanceTransactionMetadataDto, FinanceTransactionReverseDto, SalaryAccrualEditDto, SalaryCorrectionDto,
} from './finance.dto';
import { FinanceService } from './finance.service';
import { PayrollReportDto } from './finance.dto';
import { CashHandoverService } from './cash-handover.service';

@Roles(Role.OWNER, Role.ADMIN)
@Controller('admin/finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService, private readonly handover: CashHandoverService) {}

  @Get('cash-handover')
  cashHandover(@CurrentUser() actor: AuthUser, @Query() query: CashHandoverQueryDto) {
    return this.handover.report(actor, query);
  }

  @Post('cash-handover')
  receiveCash(@CurrentUser() actor: AuthUser, @Body() input: CashHandoverSaveDto) {
    return this.handover.receive(actor, input);
  }

  @Patch('cash-handover/settings')
  cashHandoverSettings(@CurrentUser() actor: AuthUser, @Body() input: CashHandoverSettingsDto) {
    return this.handover.setEnabled(actor, input.enabled);
  }

  @Get('access')
  access(@CurrentUser() actor: AuthUser) {
    return this.finance.access(actor);
  }

  @Get()
  overview(@CurrentUser() actor: AuthUser, @Query() query: FinanceQueryDto) {
    return this.finance.overview(actor, query);
  }

  @Get('profit-loss')
  profitLoss(@CurrentUser() actor: AuthUser, @Query() query: FinanceQueryDto) {
    assertWarehousePermission(actor, 'warehouseCosts');
    return this.finance.profitLoss(actor, query);
  }

  @Get('cash-flow/export')
  @RequirePermission('sections.finance', 'actions.exportReports')
  async exportCashFlow(@CurrentUser() actor: AuthUser, @Query() query: FinanceQueryDto) {
    financeTenant(actor, false);
    const { flow, accounts, categories, entries } = await this.finance.overview(actor, query);
    return { flow, accounts, categories, entries };
  }

  @Get('profit-loss.xlsx')
  async exportProfitLoss(@CurrentUser() actor: AuthUser, @Query() query: FinanceQueryDto, @Res() response: Response) {
    assertWarehousePermission(actor, 'warehouseCosts');
    assertWarehousePermission(actor, 'exportReports');
    const report = await this.finance.profitLoss(actor, query);
    sendWarehouseWorkbook(response, profitLossWorkbook(report, report.from, report.to), 'profit-loss.xlsx');
  }

  @Post('accounts')
  createAccount(@CurrentUser() actor: AuthUser, @Body() input: FinanceAccountCreateDto) {
    return this.finance.createAccount(actor, input);
  }

  @Patch('accounts/:id')
  updateAccount(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: FinanceAccountUpdateDto) {
    return this.finance.updateAccount(actor, id, input);
  }

  @Get('transactions/export')
  @RequirePermission('actions.exportReports')
  async exportTransactions(@CurrentUser() actor: AuthUser, @Query() query: FinanceQueryDto) {
    const { canViewAll, accounts, categories, entries } = await this.finance.overview(actor, query);
    return { canViewAll, accounts, categories, entries };
  }

  @Get('accounts/trash')
  trashedAccounts(@CurrentUser() actor: AuthUser) {
    return this.finance.trashedAccounts(actor);
  }

  @Delete('accounts/:id')
  archiveAccount(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.finance.archiveAccount(actor, id);
  }

  @Post('accounts/:id/restore')
  restoreAccount(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.finance.restoreAccount(actor, id);
  }

  @Post('categories')
  createCategory(@CurrentUser() actor: AuthUser, @Body() input: FinanceCategoryCreateDto) {
    return this.finance.createCategory(actor, input);
  }

  @Patch('categories/:id')
  updateCategory(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: FinanceCategoryUpdateDto) {
    return this.finance.updateCategory(actor, id, input);
  }

  @Get('categories/:id/removal')
  categoryRemoval(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.finance.categoryRemoval(actor, id);
  }

  @Delete('categories/:id')
  deleteCategory(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: FinanceCategoryDeleteDto) {
    return this.finance.deleteCategory(actor, id, input?.replacementId);
  }

  @Post('transactions')
  post(@CurrentUser() actor: AuthUser, @Body() input: FinanceTransactionDto) {
    return this.finance.post(actor, input);
  }

  @Patch('transactions/:id')
  updateTransaction(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: FinanceTransactionMetadataDto) {
    return this.finance.updateTransaction(actor, id, input);
  }

  @Patch('transactions/:id/details')
  editTransaction(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: FinanceTransactionEditDto) {
    return this.finance.editTransaction(actor, id, input);
  }

  @Post('transactions/:id/reverse')
  reverseTransaction(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: FinanceTransactionReverseDto) {
    return this.finance.reverseTransaction(actor, id, input.reason);
  }

  @Get('payroll')
  payrollReport(@CurrentUser() actor: AuthUser, @Query() query: PayrollReportDto) {
    return this.finance.payroll(actor, query);
  }

  @Get('payroll/employees/:userId')
  payrollEmployee(@CurrentUser() actor: AuthUser, @Param('userId') userId: string, @Query() query: PayrollReportDto) {
    return this.finance.payroll(actor, query, userId);
  }

  @Post('payroll/calculated')
  accrueCalculated(@CurrentUser() actor: AuthUser, @Body() input: SalaryAccrualDto) {
    return this.finance.accrueCalculated(actor, input);
  }

  @Post('payroll')
  accrue(@CurrentUser() actor: AuthUser, @Body() input: SalaryAccrualDto) {
    return this.finance.accrue(actor, input);
  }

  @Post('payroll/:id/pay')
  pay(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: SalaryPaymentDto) {
    return this.finance.paySalary(actor, id, input);
  }

  @Get('payroll/:id')
  salaryDetails(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.finance.salaryDetails(actor, id);
  }

  @Patch('payroll/:id')
  editSalary(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: SalaryAccrualEditDto) {
    return this.finance.editSalary(actor, id, input);
  }

  @Post('payroll/:id/cancel')
  cancelSalary(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: SalaryCorrectionDto) {
    return this.finance.editSalary(actor, id, input, true);
  }

  @Post('payroll/:id/payments/:paymentId/reverse')
  reverseSalary(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Param('paymentId') paymentId: string,
    @Body() input: FinanceTransactionReverseDto) {
    return this.finance.reverseSalary(actor, id, paymentId, input.reason);
  }
}
