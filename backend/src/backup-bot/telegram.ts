import { setTimeout as pause } from 'timers/promises';

type Answer = { ok: boolean; description?: string; parameters?: { retry_after?: number }; result?: any };

/** Повторять имеет смысл обрыв связи, перегрузку и сбой самого Telegram; отказ по сути запроса — нет. */
const ATTEMPTS = 3;

async function call(method: string, form: () => FormData, waitMs = 10_000): Promise<any> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN не задан');
  for (let attempt = 1; ; attempt++) {
    let reason: string;
    let wait = waitMs;
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', body: form(), signal: AbortSignal.timeout(5 * 60_000),
      });
      const answer = await response.json().catch(() => ({ ok: false })) as Answer;
      if (answer.ok) return answer.result;
      reason = answer.description ?? `HTTP ${response.status}`;
      if (response.status !== 429 && response.status < 500) attempt = ATTEMPTS;
      if (answer.parameters?.retry_after) wait = Math.min(answer.parameters.retry_after, 60) * 1000;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    if (attempt >= ATTEMPTS) throw new Error(`Telegram: ${reason}`);
    await pause(wait);
  }
}

export async function sendText(chatId: string | number, text: string) {
  await call('sendMessage', () => {
    const form = new FormData();
    form.set('chat_id', String(chatId));
    form.set('text', text);
    form.set('link_preview_options', '{"is_disabled":true}');
    return form;
  });
}

export async function sendFile(chatId: string | number, name: string, content: Buffer, caption: string, waitMs?: number) {
  const message = await call('sendDocument', () => {
    const form = new FormData();
    form.set('chat_id', String(chatId));
    form.set('caption', caption);
    form.set('document', new Blob([new Uint8Array(content)]), name);
    return form;
  }, waitMs);
  if (message?.document?.file_size !== content.length) throw new Error('Telegram: файл дошёл не целиком');
}
