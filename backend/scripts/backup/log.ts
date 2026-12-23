export type Logger = {
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
};

/** Everything here is public: the repository and the logs of its workflow are open, so no addresses, links or keys. */
export function makeLogger(): Logger {
  const write = (level: 'info' | 'warn' | 'error', message: string) => {
    // eslint-disable-next-line no-console
    console[level === 'error' ? 'error' : 'log'](`${new Date().toISOString()} ${level.toUpperCase()} ${message}`);
  };
  return {
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message),
  };
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message || error.name : String(error));

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Repeats what failed for a passing reason: a network blink must not cost the copy of the whole day. */
export async function withRetries<T>(
  what: string,
  run: () => Promise<T>,
  logger: Logger,
  { attempts = 3, waitMs = 30_000, permanent = () => false }: {
    attempts?: number; waitMs?: number; permanent?: (error: unknown) => boolean;
  } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= attempts || permanent(error)) throw error;
      logger.warn(`${what}: ${errorText(error)}. Attempt ${attempt} of ${attempts}, trying again`);
      await pause(waitMs);
    }
  }
}
