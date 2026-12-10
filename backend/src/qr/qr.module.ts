import { Module } from '@nestjs/common';
import { QrService } from './qr.service';
import { QrController } from './qr.controller';
import { QrMenuService } from './qr-menu.service';
import { QrMenuController } from './qr-menu.controller';
import { DishesModule } from '../dishes/dishes.module';
import { CategoriesModule } from '../categories/categories.module';
import { OrdersModule } from '../orders/orders.module';

// Prisma, Settings, Realtime — глобальные модули.
@Module({
  imports: [DishesModule, CategoriesModule, OrdersModule],
  controllers: [QrController, QrMenuController],
  providers: [QrService, QrMenuService],
})
export class QrModule {}
