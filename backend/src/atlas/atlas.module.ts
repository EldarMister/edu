import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { AtlasController } from './atlas.controller';
import { AtlasTillController } from './atlas-till.controller';
import { AtlasService } from './atlas.service';

/** Интеграция с Atlas (доставка еды): трансляция меню и остатков, заказы доставки на кухню. */
@Module({
  imports: [OrdersModule],
  controllers: [AtlasController, AtlasTillController],
  providers: [AtlasService],
})
export class AtlasModule {}
