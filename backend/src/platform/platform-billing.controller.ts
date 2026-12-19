import { Body, Controller, Delete, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import {
  CreateBillingInvoiceDto, CreateBillingProductDto, PayBillingInvoiceDto, UpdateBillingProductDto,
  UpdateBillingSettingsDto, UpdateCafePlanDto, UpdateCafeProductDto,
} from '../billing/billing.dto';
import { BillingService } from '../billing/billing.service';
import { CurrentPlatformAdmin } from './current-platform-admin.decorator';
import { PlatformAuthGuard } from './platform-auth.guard';
import type { PlatformAdminInfo } from './platform-auth.service';

/** Оплата подписки со стороны платформы: тарифы кафе, каталог доп. продуктов, счета и реквизиты. */
@Public() // пропускаем глобальные guard'ы персонала
@UseGuards(PlatformAuthGuard)
@Controller('platform')
export class PlatformBillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('billing/settings')
  settings() {
    return this.billing.paymentSettings();
  }

  @Put('billing/settings')
  updateSettings(@Body() dto: UpdateBillingSettingsDto) {
    return this.billing.updatePaymentSettings(dto);
  }

  @Get('billing/products')
  products() {
    return this.billing.catalog();
  }

  @Post('billing/products')
  createProduct(@Body() dto: CreateBillingProductDto) {
    return this.billing.createProduct(dto);
  }

  @Patch('billing/products/:id')
  updateProduct(@Param('id') id: string, @Body() dto: UpdateBillingProductDto) {
    return this.billing.updateProduct(id, dto);
  }

  @Post('billing/invoices/:invoiceId/pay')
  pay(@Param('invoiceId') invoiceId: string, @Body() dto: PayBillingInvoiceDto) {
    return this.billing.payInvoice(invoiceId, dto);
  }

  @Post('billing/invoices/:invoiceId/cancel')
  cancel(@Param('invoiceId') invoiceId: string) {
    return this.billing.cancelInvoice(invoiceId);
  }

  @Get('cafes/:id/billing')
  cafe(@Param('id') id: string) {
    return this.billing.platformCafe(id);
  }

  @Patch('cafes/:id/billing/plan')
  updatePlan(@Param('id') id: string, @Body() dto: UpdateCafePlanDto) {
    return this.billing.updatePlan(id, dto);
  }

  @Put('cafes/:id/billing/products/:productId')
  updateCafeProduct(@Param('id') id: string, @Param('productId') productId: string, @Body() dto: UpdateCafeProductDto) {
    return this.billing.updateCafeProduct(id, productId, dto);
  }

  @Delete('cafes/:id/billing/products/:productId')
  resetCafeProduct(@Param('id') id: string, @Param('productId') productId: string) {
    return this.billing.resetCafeProduct(id, productId);
  }

  @Post('cafes/:id/billing/invoices')
  createInvoice(@Param('id') id: string, @Body() dto: CreateBillingInvoiceDto, @CurrentPlatformAdmin() admin: PlatformAdminInfo) {
    return this.billing.createInvoice(id, dto, admin?.name);
  }
}
