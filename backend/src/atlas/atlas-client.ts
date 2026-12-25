import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getJwtAccessSecret } from '../auth/jwt.config';
import type { AtlasProfile } from './atlas-profile';

/**
 * Клиент сервера Atlas (доставка еды) для подключённого кафе.
 * Все запросы идут с ключом кафе, который владелец выпускает в кабинете кафе Atlas.
 */

const ATLAS_PRODUCTION_API = 'https://api-production-47be.up.railway.app/api';
const ATLAS_TEST_API = 'https://api-dev-dev-e83d845a.up.railway.app/api';
const REQUEST_TIMEOUT_MS = 12_000;
const MENU_TIMEOUT_MS = 45_000;

/**
 * Серверы Atlas, на которых может жить ключ кафе: боевой и тестовый. Ключ выпущен одним из них —
 * при подключении находим его сервер и запоминаем адрес в связи. ATLAS_API_URL задаёт адрес явно.
 */
export function atlasApiUrls() {
  const configured = process.env.ATLAS_API_URL?.trim();
  return configured ? [configured.replace(/\/+$/, '')] : [ATLAS_PRODUCTION_API, ATLAS_TEST_API];
}

/** Публичный адрес API этого сервера — по нему Atlas показывает фото блюд. Без него фото не передаются. */
export function publicApiUrl() {
  const configured = process.env.PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const domain = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  return domain ? `https://${domain}/api` : null;
}

// ---- Хранение ключа ----

function sealKey() {
  return createHash('sha256').update(`atlas-link:${process.env.ATLAS_LINK_SECRET ?? getJwtAccessSecret()}`).digest();
}

/** Ключ кафе Atlas хранится зашифрованным (AES-256-GCM): он нужен серверу в открытом виде для запросов. */
export function sealSecret(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sealKey(), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function openSecret(sealed: string) {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Неизвестный формат ключа');
  const decipher = createDecipheriv('aes-256-gcm', sealKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// ---- Формат обмена ----

export type AtlasStatus = 'PLACED' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'DELIVERING' | 'COMPLETED' | 'CANCELLED';
export type AtlasAction = 'ACCEPT' | 'READY' | 'COMPLETE' | 'CANCEL';

export interface AtlasRestaurant {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  /** Логотип. Прежние серверы Atlas поля не присылают и данные кафе не принимают. */
  logoUrl?: string | null;
  /** Кафе принимает заказы (переключатель «Открыто»). */
  isOpen: boolean;
  /** Кафе видно клиентам в каталоге Atlas — включает оператор Atlas. */
  published: boolean;
  courierDispatch: 'MANUAL' | 'ON_READY' | 'BEFORE_READY';
  prepMinutes: number;
  /** У кафе загружен QR для оплаты переводом. */
  paymentQr: boolean;
  /** Способы оплаты, которые кафе включило в кабинете Atlas. Прежние серверы Atlas поля не присылают. */
  payments?: { cash: boolean; qr: boolean };
  /**
   * Время работы кафе в Atlas (время Бишкека, дни 1–7 с понедельника). Вне его заказы не приходят,
   * даже когда приём включён. days = null — расписания нет. Прежние серверы Atlas поля не присылают.
   */
  hours?: {
    days: ({ day: number; closed: true } | { day: number; closed: false; open: string; close: string })[] | null;
    openNow: boolean;
    opensAt: string | null;
  };
}

export interface AtlasOrderLine {
  dishId: string;
  name: string;
  portion: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  options: { id: string; name: string; price: number }[];
  /** Соответствие позиции меню EDU POS; null — блюдо заведено в Atlas вручную. */
  pos: { dishId: string; variantId: string | null; modifierOptionIds: string[]; weightBase: number | null } | null;
}

export interface AtlasOrderPayload {
  id: string;
  number: string;
  status: AtlasStatus;
  fulfillment: 'DELIVERY' | 'PICKUP';
  paymentMethod: 'CASH' | 'CARD' | 'ONLINE';
  paymentClaimedAt: string | null;
  paymentConfirmedAt: string | null;
  subtotal: number;
  deliveryFee: number;
  total: number;
  address: string;
  comment: string;
  client: { name: string | null; phone: string | null };
  estimatedReadyAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  deliveryMethod: string | null;
  courier: { name: string | null; phone: string | null; status: string | null } | null;
  cancelReason: string | null;
  items: AtlasOrderLine[];
  history: { status: AtlasStatus; reason: string | null; createdAt: string }[];
}

export interface AtlasMenuResult {
  stats: { categories: number; dishes: number; variants: number; modifiers: number; photos: number; discounts: number; unavailable: number };
  warnings: string[];
  syncedAt: string;
}

/** Ответ Atlas с ошибкой: статус и текст для показа менеджеру. */
export class AtlasApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export class AtlasClient {
  constructor(private readonly apiUrl: string, private readonly key: string) {}

  connect(posName: string) {
    return this.call<{ restaurant: AtlasRestaurant }>('POST', '/pos/v1/connect', { posName });
  }

  disconnect() {
    return this.call<{ ok: true }>('POST', '/pos/v1/disconnect', {});
  }

  restaurant() {
    return this.call<{ restaurant: AtlasRestaurant }>('GET', '/pos/v1/restaurant');
  }

  setOpen(isOpen: boolean) {
    return this.call<{ restaurant: AtlasRestaurant }>('PATCH', '/pos/v1/restaurant', { isOpen });
  }

  /** Название, адрес, телефон и логотип из общих настроек. */
  setProfile(profile: Partial<Record<keyof AtlasProfile, string>>) {
    return this.call<{ restaurant: AtlasRestaurant }>('PATCH', '/pos/v1/restaurant', profile);
  }

  putMenu(menu: unknown) {
    return this.call<AtlasMenuResult>('PUT', '/pos/v1/menu', { menu }, MENU_TIMEOUT_MS);
  }

  orders() {
    return this.call<{ orders: AtlasOrderPayload[] }>('GET', '/pos/v1/orders');
  }

  action(orderId: string, body: { action: AtlasAction; prepMinutes?: number; reason?: string; paymentReceived?: boolean }) {
    return this.call<{ order: AtlasOrderPayload; courierError?: string | null }>('POST', `/pos/v1/orders/${orderId}/action`, body);
  }

  callCourier(orderId: string) {
    return this.call<{ order: AtlasOrderPayload }>('POST', `/pos/v1/orders/${orderId}/courier`, {});
  }

  /** Курьер назвал код выдачи: Atlas проверяет его и отдаёт заказ назначенному курьеру. */
  handover(code: string) {
    return this.call<{ order: AtlasOrderPayload }>('POST', '/pos/v1/orders/handover', { code });
  }

  private async call<T>(method: string, path: string, body?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(`${this.apiUrl}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.key}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new AtlasApiError(0, 'Сервер Atlas не отвечает. Проверьте интернет и попробуйте ещё раз');
    } finally {
      clearTimeout(timeout);
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const raw = (data as { message?: unknown } | null)?.message;
      const message = Array.isArray(raw) ? raw.join('. ') : typeof raw === 'string' ? raw : '';
      throw new AtlasApiError(response.status, message || `Atlas ответил ошибкой ${response.status}`);
    }
    return data as T;
  }
}
