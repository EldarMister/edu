import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PaymentMethod, Prisma, Role, Settings } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { UpdateSettingsDto } from './dto';
import { normalizeWaiterOrderPermissions, validateWaiterOrderPermissions } from '../orders/order-policy';
import { getCafeId } from '../tenant/tenant-context';
import { lockFinance } from '../finance/finance-ledger';
import { assertMayTakePayment, type PaymentActor } from '../payments/payment-taker';

/** Человекочитаемые названия полей настроек для описаний аудита. */
const SETTINGS_FIELD_LABELS: Record<string, string> = {
  taxesEnabled: 'учёт налогов',
  receiptPrintRequestsOnly: 'режим списка печати',
  paymentTaker: 'кто принимает оплату',
  receiptPrintRegisterId: 'касса автопечати заявок',
  waiterOrderPermissions: 'права официантов на изменение заказов',
  cafeName: 'название кафе',
  address: 'адрес',
  phone: 'телефон',
  phone2: 'второй телефон',
  instagram: 'instagram',
  website: 'сайт',
  receiptText: 'текст чека',
  receiptLanguage: 'язык чека',
  receiptPrintCafeName: 'название заведения в чеке',
  receiptPrintAddress: 'адрес в чеке',
  receiptPrintPhone: 'телефон в чеке',
  receiptAutoPrint: 'автопечать товарного чека',
  receiptPrintComment: 'комментарий к чеку',
  receiptPrintTaxTotals: 'итоговые суммы по налогам в чеке',
  receiptLogoData: 'логотип чека',
  roundOrderTotal: 'округление суммы заказа',
  workShiftApprovalRequired: 'подтверждение начала рабочих смен',
  telegramStockAlertsEnabled: 'оповещения о складских остатках',
  telegramStockChatId: 'чат оповещений об остатках',
  serviceChargeAmount: 'обслуживание',
  language: 'язык',
  payQr: 'оплата QR',
  payCash: 'оплата наличными',
  payCard: 'оплата картой',
  cardProcessingFeeRate: 'комиссия за оплату картой',
  qrProcessingFeeRate: 'комиссия за оплату по QR',
  cardSettlementAccountId: 'счёт для оплаты картой',
  qrSettlementAccountId: 'счёт для оплаты по QR',
  cashCollectionAccountId: 'счёт для инкассации',
  allowNegativeIngredientStock: 'минусовой остаток сырья',
  warehouseProductionEnabled: 'производство полуфабрикатов',
  warehouseProcessingEnabled: 'переработки',
  expenseWriteoffReasons: 'учёт причин складских списаний в P&L',
  deliveryEnabled: 'интеграция доставки',
  queueDisplayEnabled: 'экран очереди заказов',
  queueDisplayMode: 'режим экрана очереди',
  qrGeoEnabled: 'гео-проверка QR',
  qrGeoLat: 'широта кафе',
  qrGeoLng: 'долгота кафе',
  qrGeoRadius: 'радиус гео-проверки',
  qrImageUrl: 'QR-код',
  printerConnected: 'принтер',
  fiscalProvider: 'провайдер ККМ',
  fiscalEkassaApiKey: 'API-ключ eKassa',
  fiscalEkassaUrl: 'URL eKassa',
  fiscalEkassaInn: 'ИНН (eKassa)',
  fiscalYakassaApiKey: 'API-ключ YaKassa',
  fiscalYakassaUrl: 'URL YaKassa',
};

/** Разрешённые форматы загружаемого QR-кода. */
const QR_DATA_URL_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

/** Алфавит кода табло без похожих символов (без 0/O, 1/I/L). */
const QUEUE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const processingFeeFields = ['cardProcessingFeeRate', 'qrProcessingFeeRate'] as const;
const settlementAccountFields = ['cardSettlementAccountId', 'qrSettlementAccountId'] as const;

function isProcessingFeeField(key: keyof UpdateSettingsDto): key is (typeof processingFeeFields)[number] {
  return key === 'cardProcessingFeeRate' || key === 'qrProcessingFeeRate';
}

function genQueueCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += QUEUE_CODE_ALPHABET[Math.floor(Math.random() * QUEUE_CODE_ALPHABET.length)];
  }
  return code;
}

@Injectable()
export class SettingsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private events: EventsGateway,
  ) {}

  /** Настройки текущего кафе, создавая их при первом обращении.
   *  findFirst/create скоупятся по cafeId middleware'ом (контекст тенанта).
   *  Без контекста (фоновые/публичные) — вернётся единственная строка. */
  async ensure(): Promise<Settings> {
    const cafeId = getCafeId();
    if (cafeId) return this.prisma.settings.upsert({ where: { cafeId }, create: { cafeId }, update: {} });
    const existing = await this.prisma.settings.findFirst();
    if (existing) return existing;
    return this.prisma.settings.create({ data: {} });
  }

  /** Полные настройки (для страницы владельца). */
  async get(): Promise<Settings> {
    return this.ensureQueueCode(await this.ensure());
  }

  /** Настройки для административного интерфейса без хеша внешнего API-ключа. */
  async getForAdmin() {
    return this.forAdmin(await this.get());
  }

  paymentAccounts(cafeId?: string | null) {
    if (!cafeId) throw new ForbiddenException('Кафе не выбрано');
    return this.prisma.financeAccount.findMany({
      where: { cafeId, type: 'noncash', archivedAt: null },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, isDefault: true },
    });
  }

  collectionAccounts(cafeId?: string | null) {
    if (!cafeId) throw new ForbiddenException('Кафе не выбрано');
    return this.prisma.financeAccount.findMany({
      where: { cafeId, type: 'cash', archivedAt: null, isDefault: false },
      orderBy: [{ isCollection: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, isCollection: true },
    });
  }

  /** Никогда не отдаём хеш ключа через обычный API настроек. */
  private forAdmin(s: Settings) {
    const {
      deliveryApiKeyHash: _secretHash,
      deliveryTableId: _internalDeliveryTableId,
      telegramStockAlertState: _stockAlertState,
      ...safe
    } = s;
    return {
      ...safe,
      serviceChargeAmount: '0',
      cardProcessingFeeRate: Number(s.cardProcessingFeeRate ?? 0),
      qrProcessingFeeRate: Number(s.qrProcessingFeeRate ?? 0),
      waiterOrderPermissions: normalizeWaiterOrderPermissions(s.waiterOrderPermissions),
      deliveryApiKeyConfigured: !!_secretHash,
      telegramStockBotConfigured: !!process.env.TELEGRAM_STOCK_BOT_TOKEN?.trim(),
    };
  }

  /** Генерирует короткий код табло, если оно включено, а кода ещё нет. */
  private async ensureQueueCode(s: Settings): Promise<Settings> {
    if (!s.queueDisplayEnabled || s.queueDisplayCode) return s;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.settings.update({
          where: { id: s.id },
          data: { queueDisplayCode: genQueueCode() },
        });
      } catch {
        // Коллизия уникального кода — пробуем ещё раз.
      }
    }
    return s;
  }

  /** Публичная часть: реквизиты кафе, включённые способы оплаты, язык, статус принтера.
   *  Доступна всем ролям (нужна официанту на экране оплаты и в чеке). */
  async getPublic() {
    const s = await this.ensure();
    // Колонки «с НДС / без НДС» нужны только кафе, которое работает с НДС: налог заведён
    // или по живым позициям склада проведены закупки с НДС (удалённое сырьё не в счёт).
    // Иначе там дублируется одна и та же себестоимость.
    const cafeId = s.cafeId ?? null;
    const vatEnabled = (s.taxesEnabled && !!await this.prisma.menuTax.findFirst({ where: { cafeId, type: 'vat' }, select: { id: true } }))
      || !!await this.prisma.purchaseItem.findFirst({
        where: { cafeId, taxAmount: { gt: 0 }, purchase: { status: 'completed' }, ingredient: { isActive: true } }, select: { id: true } });
    // The computer signed in as this till prints waiters' requests by itself.
    const receiptPrintRegister = s.receiptPrintRegisterId
      ? await this.prisma.cashRegister.findFirst({
        where: { cafeId: cafeId ?? undefined, id: s.receiptPrintRegisterId, archivedAt: null },
        select: { id: true, number: true, name: true },
      })
      : null;
    return {
      vatEnabled,
      cafeName: s.cafeName,
      address: s.address,
      phone: s.phone,
      phone2: s.phone2,
      instagram: s.instagram,
      website: s.website,
      receiptText: s.receiptText,
      serviceChargeAmount: '0',
      roundOrderTotal: s.roundOrderTotal,
      language: s.language,
      paymentMethods: this.enabledMethodsOf(s),
      // Лёгкая версионированная ссылка вместо тяжёлого base64 — кэшируется браузером.
      qrImageUrl: s.qrImageUrl ? `/settings/qr?ref=${encodeURIComponent(s.id)}&v=${s.updatedAt.getTime()}` : null,
      printerConnected: s.printerConnected,
      receiptAutoPrint: s.receiptAutoPrint,
      receiptPrintRequestsOnly: s.receiptPrintRequestsOnly,
      paymentTaker: s.paymentTaker,
      receiptPrintRegister,
      useFloorPlan: s.useFloorPlan,
      // Включена ли ККМ — без раскрытия ключей (нужно фронтенду для подсказок/гейтинга).
      fiscalEnabled: !!s.fiscalProvider,
      deliveryEnabled: s.deliveryEnabled,
      waiterOrderPermissions: normalizeWaiterOrderPermissions(s.waiterOrderPermissions),
    };
  }

  /** Конфиг гео-проверки QR-меню. enabled=true только если включена И заданы координаты. */
  async getQrGeoConfig() {
    const s = await this.ensure();
    const hasCoords = s.qrGeoLat != null && s.qrGeoLng != null;
    return {
      enabled: s.qrGeoEnabled && hasCoords,
      lat: s.qrGeoLat,
      lng: s.qrGeoLng,
      radius: s.qrGeoRadius,
    };
  }

  /** Публичное изображение по непрозрачному ID настроек конкретного кафе.
   *  Image не отправляет JWT, поэтому tenant-контекст здесь отсутствует.
   *  Без ref нельзя выбирать первую строку настроек или создавать новую. */
  async getQrImage(ref?: string): Promise<{ buffer: Buffer; mime: string } | null> {
    if (typeof ref !== 'string' || !ref.trim()) return null;
    const s = await this.prisma.settings.findUnique({
      where: { id: ref },
      select: { qrImageUrl: true },
    });
    if (!s?.qrImageUrl) return null;
    const m = s.qrImageUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
    if (!m) return null;
    return { mime: m[1], buffer: Buffer.from(m[2], 'base64') };
  }

  async update(dto: UpdateSettingsDto, actor: AuditActor) {
    if ((dto.receiptPrintRequestsOnly !== undefined || dto.receiptPrintRegisterId !== undefined) && actor.role !== Role.OWNER) {
      throw new ForbiddenException('Режим печати меняет только владелец');
    }
    if (dto.paymentTaker !== undefined && actor.role !== Role.OWNER) {
      throw new ForbiddenException('Кто принимает оплату, выбирает владелец');
    }
    const updatesSettlementSettings = dto.cashCollectionAccountId !== undefined
      || [...settlementAccountFields, ...processingFeeFields].some((key) => dto[key] !== undefined);
    if (updatesSettlementSettings && actor.role !== Role.OWNER) {
      throw new ForbiddenException('Счета для оплат, инкассацию и комиссии настраивает владелец');
    }
    const current = await this.ensure();

    // Проверка: хотя бы один способ оплаты должен остаться включённым.
    const payQr = dto.payQr ?? current.payQr;
    const payCash = dto.payCash ?? current.payCash;
    const payCard = dto.payCard ?? current.payCard;
    if (!payQr && !payCash && !payCard) {
      throw new BadRequestException('Должен быть включён хотя бы один способ оплаты');
    }

    const data: Prisma.SettingsUpdateInput = { ...dto };
    for (const key of processingFeeFields) {
      const rate = dto[key];
      if (rate === undefined) continue;
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100
        || new Prisma.Decimal(rate).decimalPlaces() > 4) {
        throw new BadRequestException('Укажите комиссию от 0 до 100% с точностью до четырёх знаков');
      }
    }
    if (dto.receiptLogoData !== undefined) {
      if (dto.receiptLogoData && !QR_DATA_URL_RE.test(dto.receiptLogoData)) {
        throw new BadRequestException('Логотип должен быть файлом PNG, JPG или WEBP');
      }
      data.receiptLogoData = dto.receiptLogoData || null;
    }
    if (dto.telegramStockChatId !== undefined) {
      if (dto.telegramStockChatId && !Number.isSafeInteger(Number(dto.telegramStockChatId))) {
        throw new BadRequestException('Укажите корректный ID чата Telegram');
      }
      data.telegramStockChatId = dto.telegramStockChatId || null;
    }
    if ((dto.telegramStockAlertsEnabled ?? current.telegramStockAlertsEnabled)
      && !(dto.telegramStockChatId ?? current.telegramStockChatId)) {
      throw new BadRequestException('Укажите ID чата Telegram для оповещений об остатках');
    }
    if ((dto.telegramStockChatId !== undefined && data.telegramStockChatId !== current.telegramStockChatId)
      || (dto.telegramStockAlertsEnabled !== undefined && dto.telegramStockAlertsEnabled !== current.telegramStockAlertsEnabled)) {
      data.telegramStockAlertState = Prisma.DbNull;
    }
    if (dto.receiptPrintRegisterId) {
      if (!current.cafeId || !await this.prisma.cashRegister.findFirst({
        where: { cafeId: current.cafeId, id: dto.receiptPrintRegisterId, archivedAt: null }, select: { id: true },
      })) {
        throw new BadRequestException('Выберите действующую кассу этого заведения');
      }
    }
    if (dto.waiterOrderPermissions !== undefined) {
      data.waiterOrderPermissions = validateWaiterOrderPermissions(dto.waiterOrderPermissions);
    }
    if (dto.serviceChargeAmount !== undefined) {
      data.serviceChargeAmount = new Prisma.Decimal(0);
    }

    // ККМ: пустой провайдер = выключить (храним null, чтобы isEnabled() был false).
    if (dto.fiscalProvider !== undefined) {
      if (['ekassa', 'yakassa'].includes(dto.fiscalProvider) && dto.fiscalProvider !== current.fiscalProvider) {
        throw new BadRequestException('Для подключения ККМ нужен подтверждённый протокол поставщика');
      }
      data.fiscalProvider = dto.fiscalProvider.trim() === '' ? null : dto.fiscalProvider;
    }

    // QR-код: пустая строка = удалить; иначе проверяем формат data URL.
    if (dto.qrImageUrl !== undefined) {
      const trimmed = dto.qrImageUrl.trim();
      if (trimmed === '') {
        data.qrImageUrl = null;
      } else if (!QR_DATA_URL_RE.test(trimmed)) {
        throw new BadRequestException('Поддерживаются только изображения PNG, JPG или WEBP');
      } else {
        data.qrImageUrl = trimmed;
      }
    }

    const update = { where: { id: current.id }, data };
    const updated = updatesSettlementSettings ? await this.prisma.$transaction(async (db) => {
      if (!current.cafeId) throw new ForbiddenException('Кафе не выбрано');
      const cafeId = current.cafeId;
      await lockFinance(db, cafeId);
      const ids = [...new Set(settlementAccountFields.flatMap((key) => {
        const id = dto[key];
        return id == null ? [] : [id];
      }))];
      if (ids.length && await db.financeAccount.count({
        where: { cafeId, id: { in: ids }, type: 'noncash', archivedAt: null },
      }) !== ids.length) {
        throw new BadRequestException('Выберите действующий безналичный счёт этого кафе');
      }
      if (dto.cashCollectionAccountId != null && !await db.financeAccount.findFirst({
        where: { cafeId, id: dto.cashCollectionAccountId, type: 'cash', isDefault: false, archivedAt: null },
        select: { id: true },
      })) {
        throw new BadRequestException('Для инкассации выберите отдельный действующий счёт наличных этого кафе');
      }
      return db.settings.update(update);
    }) : await this.prisma.settings.update(update);

    // Считаем, какие именно поля реально изменились.
    const changed: string[] = [];
    const oldValue: Record<string, Prisma.InputJsonValue> = {};
    const newValue: Record<string, Prisma.InputJsonValue> = {};
    for (const key of Object.keys(dto) as (keyof UpdateSettingsDto)[]) {
      const before = isProcessingFeeField(key) ? Number(current[key] ?? 0) : (current as Record<string, unknown>)[key];
      const after = isProcessingFeeField(key) ? Number(updated[key] ?? 0) : (updated as Record<string, unknown>)[key];
      if (before === after) continue;
      changed.push(SETTINGS_FIELD_LABELS[key] ?? key);
      // QR-код — это огромный data URL, в журнал пишем только факт изменения.
      if (key === 'qrImageUrl' || key === 'receiptLogoData') {
        oldValue[key] = before ? 'загружен' : 'нет';
        newValue[key] = after ? 'загружен' : 'удалён';
      } else if (key === 'fiscalEkassaApiKey' || key === 'fiscalYakassaApiKey') {
        // Секретные ключи ККМ не пишем в журнал — только факт изменения.
        oldValue[key] = before ? 'задан' : 'нет';
        newValue[key] = after ? 'задан' : 'удалён';
      } else {
        oldValue[key] = before as Prisma.InputJsonValue;
        newValue[key] = after as Prisma.InputJsonValue;
      }
    }

    if (changed.length > 0) {
      await this.audit.log({
        actor,
        actionType: AuditAction.SETTINGS_UPDATED,
        entityType: AuditEntity.SETTINGS,
        entityId: current.id,
        description: `${actor.name ?? 'Владелец'} изменил настройки: ${changed.join(', ')}`,
        oldValue,
        newValue,
      });
      this.events.emitBroadcast(SERVER_EVENTS.SETTINGS_UPDATED, {
        changed: Object.keys(newValue),
        updatedAt: updated.updatedAt,
      });
    }

    return this.forAdmin(await this.ensureQueueCode(updated));
  }

  /**
   * Выпускает новый ключ внешнего API. Полный ключ возвращается только один раз,
   * в базе хранится SHA-256, поэтому его нельзя восстановить из настроек.
   */
  async regenerateDeliveryApiKey(actor: AuditActor) {
    const current = await this.ensure();
    if (!current.deliveryEnabled) {
      throw new BadRequestException('Сначала включите интеграцию доставки и сохраните настройки');
    }

    const apiKey = `edu_live_${randomBytes(32).toString('base64url')}`;
    const prefix = `${apiKey.slice(0, 17)}…`;
    const hash = createHash('sha256').update(apiKey).digest('hex');
    await this.prisma.settings.update({
      where: { id: current.id },
      data: { deliveryApiKeyHash: hash, deliveryApiKeyPrefix: prefix },
    });

    await this.audit.log({
      actor,
      actionType: AuditAction.SETTINGS_UPDATED,
      entityType: AuditEntity.SETTINGS,
      entityId: current.id,
      description: `${actor.name ?? 'Владелец'} выпустил новый API-ключ доставки`,
      oldValue: { deliveryApiKey: current.deliveryApiKeyHash ? 'задан' : 'нет' },
      newValue: { deliveryApiKey: 'обновлён' },
    });

    return { apiKey, prefix };
  }

  /** «Кто принимает оплату»: with the till chosen, a waiter cannot take payment, even through the API. */
  async assertMayTakePayment(actor: PaymentActor) {
    assertMayTakePayment(actor, (await this.ensure()).paymentTaker);
  }

  /** Список включённых способов оплаты. */
  async enabledMethods(): Promise<PaymentMethod[]> {
    return this.enabledMethodsOf(await this.ensure());
  }

  /** Бросает ошибку, если способ оплаты отключён в настройках. */
  async assertMethodEnabled(method: PaymentMethod) {
    const settings = await this.ensure();
    const enabled = this.enabledMethodsOf(settings);
    if (!enabled.includes(method)) {
      throw new BadRequestException('Этот способ оплаты отключён в настройках');
    }
    if (method === PaymentMethod.qr && !settings.qrImageUrl) {
      throw new BadRequestException('QR-оплата недоступна: QR-код не загружен в настройках');
    }
  }

  private enabledMethodsOf(s: Settings): PaymentMethod[] {
    const list: PaymentMethod[] = [];
    if (s.payQr) list.push(PaymentMethod.qr);
    if (s.payCash) list.push(PaymentMethod.cash);
    if (s.payCard) list.push(PaymentMethod.card);
    return list;
  }
}
