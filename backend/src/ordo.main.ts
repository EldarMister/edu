import { Controller, Get, Logger, Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { assertSafeJwtSecrets } from './auth/jwt.config';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { createRateLimiter, securityHeaders } from './common/http-hardening';
import { GuestModule } from './loyalty/guest/guest.module';
import { assertDatabaseReady } from './loyalty/guest/guest-ready';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaService } from './prisma/prisma.service';

/**
 * Сервер ordo +: `/api/loyalty/*` и страницы политики, без единого адреса для сотрудников. База та же, что у EDU POS:
 * бонусы списываются в той же транзакции, что и оплата. Миграции применяет сервер EDU POS; пока база отстаёт, этот не запускается.
 * Развёртывание и переменные — infra/ordo-server/README.md.
 */
@Controller('health')
class HealthController {
  @Get()
  health() {
    return { status: 'ok', commit: process.env.RAILWAY_GIT_COMMIT_SHA };
  }
}

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, GuestModule], controllers: [HealthController] })
class OrdoModule {}

async function bootstrap() {
  assertSafeJwtSecrets();
  const app = await NestFactory.create<NestExpressApplication>(OrdoModule, { logger: ['error', 'warn', 'log'] });
  await assertDatabaseReady(app.get(PrismaService));
  app.useBodyParser('json', { limit: '64kb' });
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  // Телефоны гостей одного оператора выходят в сеть с общего адреса, поэтому запас больше, чем у входа сотрудников.
  app.use('/api/loyalty/auth', createRateLimiter(60_000, 30));
  app.enableCors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:8099').split(',').map((origin) => origin.trim()) });
  app.setGlobalPrefix('api');
  // В образе страницы лежат рядом с сервером, при разработке — в папке сайта.
  app.useStaticAssets(existsSync('pages') ? 'pages' : '../frontend/public/ordo', { index: 'privacy.html', extensions: ['html'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: true } }));
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = Number(process.env.PORT ?? 3010);
  await app.listen(port);
  Logger.log(`ordo + запущен на http://localhost:${port}/api/loyalty`, 'Bootstrap');
}
void bootstrap();
