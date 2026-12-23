import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { saveToAll, type Destination, type Outcome } from './backup/destination';
import { dumpDatabase, run } from './backup/dump';
import { googleDriveDestination } from './backup/google-drive';
import { errorText, makeLogger, type Logger } from './backup/log';
import { failureReport, notify, reportOf, type Report } from './backup/report';
import { s3Destination } from './backup/s3';

/**
 * The daily copy of the production database (.github/workflows/backup-prod-db.yml, docs/production-db-backups.md).
 * It goes to every place that is set up, and the backup has failed only when no place has it.
 */
async function backup(tempDir: string, logger: Logger): Promise<Report> {
  const prefix = process.env.BACKUP_PREFIX || 'edu-pos-prod';
  const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || '30');
  if (!(retentionDays >= 1)) throw new Error('BACKUP_RETENTION_DAYS must be a number of days');
  if (!process.env.BACKUP_DATABASE_URL) throw new Error('BACKUP_DATABASE_URL is required');
  const waitMs = Number(process.env.BACKUP_RETRY_WAIT_MS || '30000');

  const places: Destination[] = [];
  const outcomes: Outcome[] = [];
  for (const [name, open] of [['Хранилище Railway', s3Destination], ['Google Диск', googleDriveDestination]] as const) {
    try {
      const place = open(process.env, prefix);
      if (place) places.push(place);
    } catch (error) {
      logger.error(`${name}: ${errorText(error)}`);
      outcomes.push({ name, error: errorText(error) });
    }
  }
  if (places.length === 0 && outcomes.length === 0) throw new Error('No place for the copies is set up');

  const dump = path.join(tempDir, `${prefix}-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
  logger.info('Copying the database');
  const tables = await dumpDatabase(process.env.BACKUP_DATABASE_URL, dump, logger, waitMs);
  const file = await encrypted(dump);
  const { size } = await fs.stat(file);
  logger.info(`The copy is ready: ${tables} tables, ${size} bytes${file === dump ? '' : ', encrypted'}`);

  outcomes.push(...await saveToAll(places, file, path.basename(file), retentionDays, logger, waitMs));
  return reportOf(outcomes, path.basename(file), size);
}

async function encrypted(dump: string) {
  if (!process.env.BACKUP_ENCRYPTION_PASSWORD) return dump;
  const file = `${dump}.enc`;
  await run(process.env.OPENSSL_BIN ?? 'openssl', [
    'enc', '-aes-256-cbc', '-salt', '-pbkdf2', '-iter', '200000', '-in', dump, '-out', file, '-pass', 'env:BACKUP_ENCRYPTION_PASSWORD',
  ]);
  return file;
}

async function main() {
  const logger = makeLogger();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-pos-db-backup-'));
  try {
    const report = await backup(tempDir, logger).catch((error) => {
      logger.error(errorText(error));
      return failureReport(error);
    });
    logger.info(`Result: ${report.status}`);
    await notify(report, logger);
    if (report.status === 'failed') process.exitCode = 1;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

void main();
