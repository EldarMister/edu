import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Внутренняя ошибка сервера';
    let prismaError: Prisma.PrismaClientKnownRequestError | null = null;
    // A machine-readable reason the client acts on (for example, asking for the device's location and retrying).
    let code: string | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      message = typeof res === 'string' ? res : (res as any).message ?? message;
      if (typeof res === 'object' && typeof (res as { code?: unknown }).code === 'string') code = (res as { code: string }).code;
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      prismaError = exception;
      // Уникальность / не найдено и т.п.
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        message = 'Запись с такими данными уже существует';
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        message = 'Запись не найдена';
      } else {
        // Остальные Prisma-коды означают проблему схемы/целостности на сервере,
        // а не некорректный запрос клиента. 500 позволяет интеграциям повторить
        // запрос и не превращает внутреннюю ошибку БД в постоянный client error.
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        message = 'Ошибка базы данных';
      }
    }

    if (prismaError) {
      this.logger.error(
        `${request.method} ${request.url} Prisma ${prismaError.code}: ${prismaError.message}`,
        prismaError.stack,
      );
    } else if (status >= 500) {
      this.logger.error(`${request.method} ${request.url}`, (exception as Error)?.stack);
    }

    response.status(status).json({
      statusCode: status,
      message,
      ...(code ? { code } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
