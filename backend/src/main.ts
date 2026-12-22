import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { assertSafeJwtSecrets } from './auth/jwt.config';
import { createRateLimiter, securityHeaders } from './common/http-hardening';

async function bootstrap() {
  assertSafeJwtSecrets();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  // QR-код заведения загружается как data URL → увеличиваем лимит тела запроса.
  app.useBodyParser('json', { limit: '6mb' });
  app.useBodyParser('urlencoded', { limit: '6mb', extended: true });
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use('/api/auth/login', createRateLimiter(60_000, 10));
  app.use('/api/auth/refresh', createRateLimiter(60_000, 20));
  // ordo +: телефоны гостей одного оператора выходят в сеть с общего адреса, поэтому запас больше.
  app.use('/api/loyalty/auth', createRateLimiter(60_000, 30));

  const corsOrigin = (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim());

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
  });

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  Logger.log(`🚀 API запущен на http://localhost:${port}/api`, 'Bootstrap');
}
bootstrap();
