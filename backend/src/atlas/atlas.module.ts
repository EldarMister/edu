import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { AtlasController } from './atlas.controller';
import { AtlasService } from './atlas.service';

/** Интеграция с Atlas (доставка еды): трансляция меню и остатков, заказы доставки на кухню. */
@Module({
  imports: [OrdersModule],
  controllers: [AtlasController],
  providers: [AtlasService],
})
export class AtlasModule {}
