import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { AiBillingService } from '../edu-ai/ai-billing.service';
import { UpdateAiTariffDto } from '../edu-ai/edu-ai.dto';
import { PlatformAuthGuard } from './platform-auth.guard';

/** Тариф EDU AI: цены моделей OpenAI, курс, наша доля, лимиты действий — и фактические расходы по кафе. */
@Public() // пропускаем глобальные guard'ы персонала
@UseGuards(PlatformAuthGuard)
@Controller('platform/ai')
export class PlatformAiController {
  constructor(private readonly ai: AiBillingService) {}

  @Get()
  overview() {
    return this.ai.platformOverview();
  }

  @Put('tariff')
  update(@Body() dto: UpdateAiTariffDto) {
    return this.ai.updateTariff(dto);
  }
}
