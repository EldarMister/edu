import { Module } from '@nestjs/common';
import { QrService } from './qr.service';
import { QrController } from './qr.controller';
import { QrMenuService } from './qr-menu.service';
import { QrMenuController } from './qr-menu.controller';
import { OnlineMenuService } from './online-menu.service';
import { OnlineMenuController, OnlineMenuPublicController } from './online-menu.controller';
import { OrdoMenuController } from './ordo-menu.controller';
import { DishesModule } from '../dishes/dishes.module';
import { CategoriesModule } from '../categories/categories.module';
import { OrdersModule } from '../orders/orders.module';

// Prisma, Settings, Realtime — глобальные модули.
@Module({
  imports: [DishesModule, CategoriesModule, OrdersModule],
  controllers: [QrController, QrMenuController, OnlineMenuController, OnlineMenuPublicController, OrdoMenuController],
  providers: [QrService, QrMenuService, OnlineMenuService],
})
export class QrModule {}
