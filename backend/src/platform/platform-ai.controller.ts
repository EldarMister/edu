import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { AiBillingService } from '../edu-ai/ai-billing.service';
import { AiRatesService } from '../edu-ai/ai-rates.service';
import { UpdateAiTariffDto } from '../edu-ai/edu-ai.dto';
import { PlatformAuthGuard } from './platform-auth.guard';

/** Тариф EDU AI: цены моделей OpenAI, курс, наша доля, лимиты расходов — и во что ответы обходятся на самом деле. */
@Public() // пропускаем глобальные guard'ы персонала
@UseGuards(PlatformAuthGuard)
@Controller('platform/ai')
export class PlatformAiController {
  constructor(private readonly ai: AiBillingService, private readonly rates: AiRatesService) {}

  @Get()
  overview() {
    return this.ai.platformOverview();
  }

  @Put('tariff')
  update(@Body() dto: UpdateAiTariffDto) {
    return this.ai.updateTariff(dto);
  }

  /** Сверить курс Нацбанка и цены моделей сейчас, не дожидаясь расписания. */
  @Post('rates/refresh')
  refresh() {
    return this.rates.refresh();
  }
}
