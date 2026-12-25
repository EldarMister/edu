import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { BillingModule } from '../billing/billing.module';
import { FinanceModule } from '../finance/finance.module';
import { WarehouseSuppliersModule } from '../warehouse/suppliers';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { AiActionsService } from './ai-actions.service';
import { AiBatchService } from './ai-batch.service';
import { AiBillingService } from './ai-billing.service';
import { AiCatalogService } from './ai-catalog.service';
import { AiChatService } from './ai-chat.service';
import { AiDataService } from './ai-data.service';
import { AiInsightsService } from './ai-insights.service';
import { AiInvoiceService } from './ai-invoice.service';
import { AiMemoryService } from './ai-memory.service';
import { AiMenuService } from './ai-menu.service';
import { AiProposalsService } from './ai-proposals.service';
import { EDU_AI_PROVIDER, OpenAiProvider } from './ai-provider';
import { AiRatesService } from './ai-rates.service';
import { AiReportsService } from './ai-reports.service';
import { AiSpeechService } from './ai-speech.service';
import { EDU_AI_CONFIG, readEduAiConfig } from './edu-ai.config';
import { EduAiController } from './edu-ai.controller';

/**
 * EDU AI — помощник в админке: данные заведения и расчёты, меню и техкарты, накладные, отчёты, голос.
 * Модель вызывает только функции EDU POS; всё, что меняет данные, проходит через предложение и подтверждение.
 */
@Module({
  imports: [AdminModule, WarehouseModule, WarehouseSuppliersModule, FinanceModule, BillingModule],
  controllers: [EduAiController],
  providers: [
    { provide: EDU_AI_CONFIG, useFactory: () => readEduAiConfig() },
    OpenAiProvider,
    { provide: EDU_AI_PROVIDER, useExisting: OpenAiProvider },
    AiActionsService, AiBillingService, AiCatalogService, AiInvoiceService, AiProposalsService, AiReportsService, AiDataService, AiSpeechService, AiChatService, AiRatesService,
    AiBatchService, AiMenuService, AiMemoryService, AiInsightsService,
  ],
  exports: [AiBillingService, AiRatesService],
})
export class EduAiModule {}
