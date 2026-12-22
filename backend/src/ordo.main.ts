import { Controller, Get, Logger, Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { assertSafeJwtSecrets } from './auth/jwt.config';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createRateLimiter, securityHeaders } from './common/http-hardening';
import { GuestModule } from './loyalty/guest/guest.module';
import { PrismaModule } from './prisma/prisma.module';

/**
 * ordo + отдельным сервером: только `/api/loyalty/*`, без единого адреса для сотрудников. База та же, что у EDU POS:
 * бонусы списываются в той же транзакции, что и оплата. Миграции применяет сервер EDU POS.
 * JWT_ACCESS_SECRET (или ORDO_JWT_SECRET) должен совпадать с сервером EDU POS, иначе гостям придётся войти заново.
 */
@Controller('health')
class HealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, GuestModule], controllers: [HealthController] })
class OrdoModule {}

async function bootstrap() {
  assertSafeJwtSecrets();
  const app = await NestFactory.create<NestExpressApplication>(OrdoModule, { logger: ['error', 'warn', 'log'] });
  app.useBodyParser('json', { limit: '64kb' });
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use('/api/loyalty/auth', createRateLimiter(60_000, 30));
  app.enableCors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:8099').split(',').map((origin) => origin.trim()) });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: true } }));
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = Number(process.env.PORT ?? 3010);
  await app.listen(port);
  Logger.log(`ordo + запущен на http://localhost:${port}/api/loyalty`, 'Bootstrap');
}
void bootstrap();
