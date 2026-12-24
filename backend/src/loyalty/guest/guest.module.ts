import { Module } from '@nestjs/common';
import { BirthdayGreetings } from './birthday';
import { GuestAuthController, GuestController } from './guest.controller';
import { GuestIdentity } from './guest-identity';
import { GuestGuard } from './guest-token';
import { GuestService } from './guest.service';

/** ordo + для телефона гостя: `/api/loyalty/*`. Работает отдельным сервером (src/ordo.main.ts). */
@Module({
  controllers: [GuestAuthController, GuestController],
  providers: [GuestService, GuestIdentity, GuestGuard, BirthdayGreetings],
})
export class GuestModule {}
