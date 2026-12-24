import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { copyDatabase } from './database-copy';
import { sendFile, sendText } from './telegram';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const BISHKEK = 6 * HOUR;
/** 03:10 по Бишкеку, пока кафе закрыты. */
const NIGHT = 3 * HOUR + 10 * MINUTE;
/** Дольше копия не делается: значит, сервер перезапустился на середине. */
const GIVE_UP = 30 * MINUTE;
/** Боту можно отправить файл до 50 МБ; копия больше уходит частями. */
const PART = 45_000_000;

/** Последние наступившие 03:10: копия нужна одна после каждых. */
export const lastNight = (now: Date) => new Date(Math.floor((now.getTime() + BISHKEK - NIGHT) / DAY) * DAY + NIGHT - BISHKEK);

const inBishkek = (at: Date) => new Date(at.getTime() + BISHKEK).toISOString();
const readable = (at: Date) => inBishkek(at).replace(/^(\d+)-(\d+)-(\d+)T(\d+:\d+).*$/, '$3.$2.$1 в $4');
const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;

/**
 * Каждую ночь снимает копию базы и отправляет её в Telegram, зашифрованную паролем (docs/production-db-backups.md).
 * Работает там, где заданы бот, чат и пароль, то есть только на рабочем сервере.
 */
@Injectable()
export class DatabaseBackupService {
  private readonly logger = new Logger(DatabaseBackupService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Чат для копий: первый из тех, кому доступна команда /backup. */
  private get chat() {
    return (process.env.TELEGRAM_ALLOWED_CHAT_ID ?? process.env.TELEGRAM_CHAT_ID ?? '').split(',')[0].trim();
  }

  /** Чего не хватает для работы, или null. */
  missing() {
    if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) return 'TELEGRAM_BOT_TOKEN';
    if (!this.chat) return 'TELEGRAM_ALLOWED_CHAT_ID';
    if (!process.env.BACKUP_ENCRYPTION_PASSWORD?.trim()) return 'BACKUP_ENCRYPTION_PASSWORD';
    return null;
  }

  /** Частая проверка вместо одного запуска ночью: перезапуск сервера в 03:10 не оставит день без копии. */
  @Cron('*/10 * * * *', { waitForCompletion: true })
  async scheduled(now = new Date()) {
    if (this.missing()) return;
    try {
      const night = lastNight(now);
      const { sentAt, failedAt } = await this.prisma.databaseBackupState.findUniqueOrThrow({ where: { id: 1 } });
      if (sentAt && sentAt >= night) return;
      if (failedAt && now.getTime() - failedAt.getTime() < HOUR - MINUTE) return;
      // О сбое пишем один раз за ночь, дальше молча пробуем каждый час.
      await this.make({ night, silent: !!failedAt && failedAt >= night });
    } catch (error) {
      this.logger.error(`Backup check failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  /** Делает копию сейчас. false — её уже делают или за эту ночь она есть. */
  async make({ night, silent = false }: { night?: Date; silent?: boolean } = {}) {
    const now = new Date();
    // Серверов на время выкладки бывает два: копию делает тот, кто первым занял строку.
    const { count } = await this.prisma.databaseBackupState.updateMany({
      where: {
        id: 1,
        AND: [
          { OR: [{ startedAt: null }, { startedAt: { lt: new Date(now.getTime() - GIVE_UP) } }] },
          night ? { OR: [{ sentAt: null }, { sentAt: { lt: night } }] } : {},
        ],
      },
      data: { startedAt: now },
    });
    if (!count) return false;

    try {
      await this.send(now);
      await this.prisma.databaseBackupState.update({ where: { id: 1 }, data: { startedAt: null, sentAt: new Date(), failedAt: null } });
      this.logger.log('Database copy sent to Telegram');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`Database copy failed: ${reason}`);
      const { sentAt } = await this.prisma.databaseBackupState.update({ where: { id: 1 }, data: { startedAt: null, failedAt: new Date() } });
      if (!silent) {
        const last = sentAt ? `Последняя копия: ${readable(sentAt)}.` : 'Готовых копий ещё не было.';
        await sendText(this.chat, `❌ Копия базы не сделана\n${reason}\n\n${last} ${night ? 'Пробую снова каждый час.' : 'Попробуйте ещё раз: /backup'}`)
          .catch((failure: Error) => this.logger.error(`Backup failure was not reported: ${failure.message}`));
      }
    }
    return true;
  }

  private async send(at: Date) {
    const { content, tables } = await copyDatabase(process.env.DATABASE_URL!, process.env.BACKUP_ENCRYPTION_PASSWORD!.trim());
    const name = `edu-pos-${inBishkek(at).slice(0, 16).replace(/[T:]/g, '-')}.dump.enc`;
    const parts = Math.ceil(content.length / PART);
    for (let part = 0; part < parts; part++) {
      const label = parts > 1 ? `\nЧасть ${part + 1} из ${parts}` : '';
      await sendFile(
        this.chat, parts > 1 ? `${name}.${part + 1}` : name, content.subarray(part * PART, (part + 1) * PART),
        `✅ Копия базы от ${readable(at)}\nТаблиц: ${tables}, ${megabytes(content.length)}, под паролем${label}`,
      );
    }
  }
}
