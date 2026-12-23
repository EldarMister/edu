import type { Outcome } from './destination';
import { errorText, type Logger } from './log';

export type Report = { status: 'ok' | 'partial' | 'failed'; message: string };

/** What the person reads in Telegram: whether there is a copy, where it is, and what to do if something is wrong. */
export function reportOf(outcomes: Outcome[], fileName: string, bytes: number): Report {
  const saved = outcomes.filter((place) => !place.error);
  const failed = outcomes.filter((place) => place.error);
  const file = `${fileName}, ${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;
  const problems = failed.map(({ name, error, hint }) => [`❌ ${name}: ${error}`, hint].filter(Boolean).join('\n'));
  if (failed.length === 0) {
    return { status: 'ok', message: ['✅ Копия базы сохранена', file, saved.map((place) => place.name).join(', ')].join('\n') };
  }
  if (saved.length > 0) {
    return {
      status: 'partial',
      message: ['⚠️ Копия базы сохранена, но не везде', file, ...saved.map((place) => `✅ ${place.name}`), ...problems].join('\n'),
    };
  }
  return { status: 'failed', message: ['❌ Копия базы не сохранена', ...problems].join('\n') };
}

export const failureReport = (error: unknown): Report => ({ status: 'failed', message: `❌ Копия базы не сделана\n${errorText(error)}` });

export async function notify({ status, message }: Report, logger: Logger) {
  const { BACKUP_FAILURE_WEBHOOK_URL: webhook, TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (status === 'ok' && process.env.BACKUP_NOTIFY_ON_SUCCESS !== '1') return;

  const send = (url: string, body: object) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const requests: Promise<Response>[] = [];
  if (webhook) requests.push(send(webhook, { status, project: 'edu-pos', message, timestamp: new Date().toISOString() }));
  if (token && chat) {
    requests.push(send(`https://api.telegram.org/bot${token}/sendMessage`, { chat_id: chat, text: message, disable_web_page_preview: true }));
  }
  if (requests.length === 0) logger.warn('No notification channel is set up');
  for (const result of await Promise.allSettled(requests)) {
    if (result.status === 'rejected') logger.warn(`Notification was not sent: ${errorText(result.reason)}`);
    else if (!result.value.ok) logger.warn(`Notification was refused: HTTP ${result.value.status}`);
  }
}
