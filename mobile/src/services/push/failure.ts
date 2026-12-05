import type { PushFailure } from './registration';

/**
 * Why push registration failed, as a short code that is safe to show and to log: a whitelisted SDK code,
 * an HTTP status or a network error kind. Never a token, a message from the SDK or a response body.
 */
export function describePushError(error: unknown): string {
  const record = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const diagnostic = record.diagnostic as { stage?: unknown; code?: unknown; reason?: unknown } | undefined;
  if (diagnostic && typeof diagnostic.code === 'string') {
    return [diagnostic.stage, diagnostic.code, diagnostic.reason].filter((part) => typeof part === 'string').join(':');
  }
  const response = record.response as { status?: unknown; data?: { message?: unknown } } | undefined;
  if (response && typeof response.status === 'number') {
    const message = typeof response.data?.message === 'string' ? response.data.message : '';
    if (response.status === 400 && /не настроены/i.test(message)) return 'HTTP_400_NOT_CONFIGURED';
    if (response.status === 400 && /push token/i.test(message)) return 'HTTP_400_INVALID_TOKEN';
    return `HTTP_${response.status}`;
  }
  if (record.message === 'Push session changed') return 'SESSION_CHANGED';
  if (typeof record.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(record.code)) return record.code;
  return 'UNKNOWN';
}

/** The failure in words for the profile, with the code for support. */
export function pushFailureText(failure: PushFailure | null): string {
  if (!failure) return 'Не удалось включить. Повторим автоматически.';
  const { step, code } = failure;
  let reason: string;
  if (step === 'token') {
    if (code.startsWith('native:')) {
      reason = /SERVICE_NOT_AVAILABLE|TIMEOUT|UnknownHost|SocketTimeout|Connect|SSL/.test(code)
        ? 'телефон не получил ключ уведомлений от сервисов Google (нет связи с ними)'
        : 'телефон не выдал ключ уведомлений (сервисы Google Play)';
    } else {
      reason = 'не удалось получить адрес у сервиса доставки уведомлений (проверьте интернет)';
    }
  } else if (step === 'server') {
    if (code === 'HTTP_401' || code === 'SESSION_CHANGED') reason = 'сервер не принял вход, перезайдите в аккаунт';
    else if (code === 'HTTP_403') reason = 'сервер не разрешил подписку для этой роли';
    else if (code === 'HTTP_404') reason = 'сервер ещё не умеет принимать подписку приложения (нужно обновить сервер)';
    else if (code === 'HTTP_400_NOT_CONFIGURED') reason = 'push не настроены на сервере';
    else if (code === 'HTTP_400_INVALID_TOKEN') reason = 'сервер не принял ключ уведомлений';
    else if (/^HTTP_5/.test(code)) reason = 'сервер временно не ответил';
    else if (/^HTTP_/.test(code)) reason = 'сервер отклонил подписку';
    else reason = 'нет связи с сервером';
  } else if (step === 'permission') {
    reason = 'не удалось проверить разрешение на уведомления';
  } else {
    reason = 'не удалось сохранить подписку на телефоне';
  }
  const granted = step === 'token' || step === 'server' || step === 'storage';
  return `${granted ? 'Разрешение на телефоне есть, но подписка не оформлена' : 'Не удалось включить'}: ${reason}. `
    + `Пока её нет, в фоне уведомления могут не приходить. Повторим автоматически. Код: ${code}.`;
}
