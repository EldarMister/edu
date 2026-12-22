import { Module } from '@nestjs/common';
import { GuestAuthController, GuestController } from './guest.controller';
import { GuestIdentity } from './guest-identity';
import { GuestGuard } from './guest-token';
import { GuestService } from './guest.service';

/** ordo + для телефона гостя: `/api/loyalty/*`. Работает в сервере EDU POS и отдельным процессом (src/ordo.main.ts). */
@Module({
  controllers: [GuestAuthController, GuestController],
  providers: [GuestService, GuestIdentity, GuestGuard],
})
export class GuestModule {}
