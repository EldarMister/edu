import { Module } from '@nestjs/common';
import { LoyaltyAdminService } from './loyalty-admin.service';
import { LoyaltyAppController, LoyaltyController } from './loyalty.controller';
import { LoyaltyTillController } from './loyalty-till.controller';

/** ordo + внутри EDU POS: разделы «Маркетинга», карточка приложения и гость на кассе. Для телефона гостя — GuestModule. */
@Module({
  controllers: [LoyaltyAppController, LoyaltyController, LoyaltyTillController],
  providers: [LoyaltyAdminService],
})
export class LoyaltyModule {}
