import { Module } from '@nestjs/common';
import { BackupBotController } from './backup-bot.controller';
import { BackupBotService } from './backup-bot.service';
import { DatabaseBackupService } from './database-backup.service';

@Module({
  controllers: [BackupBotController],
  providers: [BackupBotService, DatabaseBackupService],
})
export class BackupBotModule {}
