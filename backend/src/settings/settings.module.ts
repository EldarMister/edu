import { Global, Module } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';
import { OrderSourcesController } from './order-sources.controller';
import { TaxesController } from './taxes.controller';
import { TaxesService } from './taxes.service';

@Global()
@Module({
  controllers: [SettingsController, TaxesController, OrderSourcesController],
  providers: [SettingsService, TaxesService],
  exports: [SettingsService],
})
export class SettingsModule {}
