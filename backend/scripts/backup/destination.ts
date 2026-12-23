import { errorText, withRetries, type Logger } from './log';
import { expiredCopies, type StoredCopy } from './retention';

/** A place that keeps the copies. Every place is on its own: one that fails does not cost us the others. */
export type Destination = {
  /** As the person reads it in Telegram. */
  name: string;
  /** Puts the file there and makes sure it is there whole. */
  save: (filePath: string, fileName: string) => Promise<void>;
  /** Only the copies made by this script. */
  list: () => Promise<StoredCopy[]>;
  remove: (copy: StoredCopy) => Promise<void>;
  /** Trying again will not help: a revoked key, no room. */
  permanent?: (error: unknown) => boolean;
  /** No room left: old copies may go before the new one is there. */
  isFull?: (error: unknown) => boolean;
  /** What a person has to do about the error. */
  hint?: (message: string) => string;
};

export type Outcome = { name: string; error?: string; hint?: string };

export async function saveToAll(
  destinations: Destination[], filePath: string, fileName: string, retentionDays: number, logger: Logger, waitMs?: number,
): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const place of destinations) {
    try {
      const save = () => withRetries(place.name, () => place.save(filePath, fileName), logger, { waitMs, permanent: place.permanent });
      try {
        await save();
      } catch (error) {
        if (!place.isFull?.(error) || (await cleanUp(place, retentionDays, logger)) === 0) throw error;
        await save();
      }
      logger.info(`${place.name}: saved ${fileName}`);
      outcomes.push({ name: place.name });
    } catch (error) {
      const message = errorText(error);
      logger.error(`${place.name}: ${message}`);
      outcomes.push({ name: place.name, error: message, hint: place.hint?.(message) });
      continue;
    }
    // The new copy is safe: a failed clean-up is no reason to call the backup failed.
    await cleanUp(place, retentionDays, logger).catch((error) => logger.warn(`${place.name}: clean-up failed: ${errorText(error)}`));
  }
  return outcomes;
}

async function cleanUp(place: Destination, retentionDays: number, logger: Logger) {
  const expired = expiredCopies(await place.list(), retentionDays);
  for (const copy of expired) {
    await place.remove(copy);
    logger.info(`${place.name}: deleted ${copy.name}, older than ${retentionDays} days`);
  }
  return expired.length;
}
