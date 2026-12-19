import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformAuthController } from './platform-auth.controller';
import { PlatformService } from './platform.service';
import { PlatformController } from './platform.controller';
import { PlatformSubscriptionCron } from './platform-subscription.cron';
import { AppReleaseService } from './app-release.service';
import { AppVersionController, PlatformAppReleaseController } from './app-release.controller';
import { BillingModule } from '../billing/billing.module';
import { PlatformBillingController } from './platform-billing.controller';
import { EduAiModule } from '../edu-ai/edu-ai.module';
import { PlatformAiController } from './platform-ai.controller';

// Платформенный слой (супер-админ) — управление кафе поверх мультитенантности.
// Секреты JWT передаём явно при sign/verify, поэтому JwtModule регистрируем пустым.
@Module({
  imports: [JwtModule.register({}), BillingModule, EduAiModule],
  controllers: [PlatformAuthController, PlatformController, PlatformBillingController, PlatformAiController, AppVersionController, PlatformAppReleaseController],
  providers: [PlatformAuthService, PlatformAuthGuard, PlatformService, PlatformSubscriptionCron, AppReleaseService],
})
export class PlatformModule {}
