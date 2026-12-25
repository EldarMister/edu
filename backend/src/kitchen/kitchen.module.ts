import { Module } from '@nestjs/common';
import { KitchenService } from './kitchen.service';
import { KitchenController } from './kitchen.controller';
import { OrdersModule } from '../orders/orders.module';
import { PreparationStationsController } from './preparation-stations.controller';
import { KitchenTicketsController } from './kitchen-tickets.controller';
import { KitchenTicketsService } from './kitchen-tickets.service';

@Module({
  imports: [OrdersModule],
  controllers: [KitchenController, PreparationStationsController, KitchenTicketsController],
  providers: [KitchenService, KitchenTicketsService],
})
export class KitchenModule {}
