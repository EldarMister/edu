import { Injectable, Logger } from '@nestjs/common';
import type { TelegramMessage } from './backup-bot.types';
import { DatabaseBackupService } from './database-backup.service';
import { sendText } from './telegram';

@Injectable()
export class BackupBotService {
  private readonly logger = new Logger(BackupBotService.name);

  constructor(private readonly backup: DatabaseBackupService) {}

  isAllowedChat(chatId: number) {
    const allowed = process.env.TELEGRAM_ALLOWED_CHAT_ID ?? process.env.TELEGRAM_CHAT_ID;
    if (!allowed) return false;
    return allowed
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
      .includes(String(chatId));
  }

  isBackupCommand(text: string) {
    const command = text.trim().split(/\s+/)[0]?.toLowerCase();
    return command === '/backup' || command.startsWith('/backup@');
  }

  async handleBackupCommand({ chat }: TelegramMessage) {
    if (!this.isAllowedChat(chat.id)) {
      this.logger.warn(`Rejected backup command from unauthorized chat ${chat.id}`);
      await sendText(chat.id, 'Нет доступа к копиям базы.');
      return;
    }
    const missing = this.backup.missing();
    if (missing) {
      await sendText(chat.id, `Копии выключены: в Railway у сервера не задана переменная ${missing}.`);
      return;
    }
    await sendText(chat.id, 'Делаю копию базы, пришлю её сюда через минуту.');
    if (!(await this.backup.make())) await sendText(chat.id, 'Копия уже делается, подождите её.');
  }
}
