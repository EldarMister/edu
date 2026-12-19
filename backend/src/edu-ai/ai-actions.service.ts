import { ForbiddenException, Injectable } from '@nestjs/common';
import { CatalogService } from '../admin/catalog.service';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { FinanceService } from '../finance/finance.service';
import { PrismaService } from '../prisma/prisma.service';
import { WarehouseDocumentsService } from '../warehouse/documents.service';
import { WarehouseSuppliersService } from '../warehouse/suppliers';
import { unitLabel, type UnitCode } from '../warehouse/units';
import { aiCan, type AiActor, type AiCapability } from './ai-access';
import { nameScore, normName } from './ai-text';
import type { ActionField, ActionName, ActionPayload, ActionValue, AiLink } from './ai-types';

/** Модель передала данные, с которыми действие подготовить нельзя. Текст возвращается модели, чтобы она исправилась. */
export class AiActionInputError extends Error {}

type Values = Record<string, ActionValue>;
type Built = { title: string; preview: Record<string, unknown>; basis: Record<string, unknown> };
type Applied = { entity: { type: string; id: string }; message: string; links: AiLink[] };
/** Как чистится поле при правке превью: fixed — задаётся при подготовке и пользователем не меняется. */
type Shape = Record<string, 'text' | 'long' | 'number' | 'bool' | 'id' | 'date' | 'fixed'>;

const SHAPES: Record<ActionName, Shape> = {
  dish_update: { dishId: 'fixed', name: 'text', price: 'number', categoryId: 'id', description: 'long', inStopList: 'bool', hidden: 'bool' },
  dish_delete: { dishId: 'fixed' },
  category_save: { categoryId: 'fixed', name: 'text' },
  supplier_create: { name: 'text', phone: 'text', address: 'long', note: 'long' },
  promotion_create: { name: 'text', type: 'id', value: 'number', startDate: 'date', endDate: 'date', birthday: 'bool', automatic: 'bool', roundTotal: 'bool', minAmount: 'number' },
  finance_entry: { kind: 'fixed', amount: 'number', accountId: 'id', categoryId: 'id', note: 'long', date: 'date' },
  stock_writeoff: { ingredientId: 'fixed', quantity: 'number', reason: 'id', note: 'long', warehouseId: 'id' },
  table_create: { hallId: 'id', number: 'number', seats: 'number', name: 'text' },
};
const NEEDS: Record<ActionName, AiCapability> = {
  dish_update: 'menuWrite', dish_delete: 'menuWrite', category_save: 'menuWrite', supplier_create: 'supplierCreate', promotion_create: 'promotionWrite',
  finance_entry: 'financeWrite', stock_writeoff: 'writeoffCreate', table_create: 'tablesWrite',
};
const DENIED: Record<ActionName, string> = {
  dish_update: 'У вас нет права изменять меню', dish_delete: 'У вас нет права изменять меню', category_save: 'У вас нет права изменять меню',
  supplier_create: 'У вас нет права изменять справочники склада', promotion_create: 'У вас нет права изменять акции',
  finance_entry: 'У вас нет права изменять финансы', stock_writeoff: 'У вас нет права списывать со склада', table_create: 'У вас нет права изменять столы',
};
const ACTION_LABEL: Record<ActionName, string> = {
  dish_update: 'Изменение позиции меню', dish_delete: 'Удаление позиции меню', category_save: 'Категория меню', supplier_create: 'Новый поставщик',
  promotion_create: 'Новая акция', finance_entry: 'Финансовая операция', stock_writeoff: 'Списание со склада', table_create: 'Новый стол',
};
export const ACTION_NAMES = Object.keys(SHAPES) as ActionName[];
export const isActionName = (value: unknown): value is ActionName => typeof value === 'string' && (ACTION_NAMES as string[]).includes(value);

const WRITEOFF_REASONS: { value: string; label: string }[] = [
  { value: 'spoilage', label: 'Порча' }, { value: 'expired', label: 'Истёк срок годности' }, { value: 'damage', label: 'Повреждение' },
  { value: 'staff_meal', label: 'Питание персонала' }, { value: 'tasting', label: 'Дегустация' }, { value: 'household', label: 'Хозяйственные нужды' },
  { value: 'other', label: 'Другое' },
];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const num = (value: unknown, max = 99_999_999): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
const day = (value: unknown): string | null => typeof value === 'string' && DAY.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) ? value : null;
const money = (value: number) => `${Math.round(value * 100) / 100}`.replace('.', ',');
const today = () => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10); // Бишкек, UTC+6
const yesNo = (value: boolean) => value ? 'Да' : 'Нет';

/**
 * Действия EDU AI с простой формой: изменить или удалить позицию меню, категория, поставщик, акция,
 * доход или расход, списание со склада, стол. Модель только заполняет форму; запись делает штатный
 * сервис EDU POS после «Подтвердить», с теми же правами, что и на экране админки.
 */
@Injectable()
export class AiActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly suppliers: WarehouseSuppliersService,
    private readonly finance: FinanceService,
    private readonly documents: WarehouseDocumentsService,
    private readonly audit: AuditService,
  ) {}

  assert(actor: AiActor, payload: ActionPayload) {
    if (!isActionName(payload.action)) throw new ForbiddenException('Неизвестное действие');
    if (!aiCan(actor, NEEDS[payload.action])) throw new ForbiddenException(DENIED[payload.action]);
  }

  // ---------- Подготовка из вызова модели ----------

  async prepare(actor: AiActor, action: ActionName, args: Record<string, unknown>): Promise<ActionPayload> {
    const cafeId = actor.cafeId!;
    const fail = (message: string): never => { throw new AiActionInputError(message); };
    let values: Values;
    if (action === 'dish_update' || action === 'dish_delete') {
      const dish = await this.dish(cafeId, str(args.dishId, 160));
      if (!dish) return fail('Позиция меню с таким dishId не найдена. Найди её через search_catalog и не придумывай id.');
      if (action === 'dish_delete') values = { dishId: dish.id };
      else {
        const categoryId = str(args.categoryId, 160);
        if (categoryId && !await this.prisma.category.findFirst({ where: { id: categoryId, cafeId, archivedAt: null }, select: { id: true } })) {
          return fail('Категория с таким categoryId не найдена. Найди её через search_catalog.');
        }
        values = {
          dishId: dish.id, name: str(args.name, 120) || dish.name, price: num(args.price) ?? Number(dish.price), categoryId: categoryId || dish.categoryId,
          description: typeof args.description === 'string' ? str(args.description, 300) : dish.description ?? '',
          inStopList: typeof args.inStopList === 'boolean' ? args.inStopList : !dish.isAvailable,
          hidden: typeof args.hidden === 'boolean' ? args.hidden : !dish.isActive,
        };
      }
    } else if (action === 'category_save') {
      const categoryId = str(args.categoryId, 160) || null;
      if (categoryId && !await this.prisma.category.findFirst({ where: { id: categoryId, cafeId, archivedAt: null }, select: { id: true } })) {
        return fail('Категория с таким categoryId не найдена. Найди её через search_catalog.');
      }
      values = { categoryId, name: str(args.name, 60) };
      if (!values.name) return fail('Не указано название категории. Спроси его у пользователя.');
    } else if (action === 'supplier_create') {
      values = { name: str(args.name, 160), phone: str(args.phone, 80), address: str(args.address, 500), note: str(args.note, 2000) };
      if (!values.name) return fail('Не указано название поставщика. Спроси его у пользователя.');
    } else if (action === 'promotion_create') {
      values = {
        name: str(args.name, 100), type: args.type === 'fixed' ? 'fixed' : 'percent', value: num(args.value), startDate: day(args.startDate) ?? today(), endDate: day(args.endDate),
        birthday: args.birthday === true, automatic: args.automatic === true && args.birthday !== true, roundTotal: args.roundTotal === true, minAmount: num(args.minAmount) ?? 0,
      };
      if (!values.name) return fail('Не указано название акции. Спроси его у пользователя.');
    } else if (action === 'finance_entry') {
      const kind = args.kind === 'income' ? 'income' : 'expense';
      const [accounts, categories] = await Promise.all([this.accounts(cafeId), this.financeCategories(cafeId, kind)]);
      const pick = <T extends { id: string; name: string }>(rows: T[], name: string) => {
        const best = rows.map((row) => ({ row, score: nameScore(name, row.name) })).sort((a, b) => b.score - a.score)[0];
        return name && best && best.score >= 66 ? best.row.id : null;
      };
      values = {
        kind, amount: num(args.amount, 9_999_999_999), accountId: pick(accounts, str(args.accountName, 120)) ?? accounts.find((account) => account.isDefault)?.id ?? (accounts.length === 1 ? accounts[0].id : null),
        categoryId: pick(categories, str(args.categoryName, 120)), note: str(args.note, 500), date: day(args.date),
      };
    } else if (action === 'stock_writeoff') {
      const ingredient = await this.ingredient(cafeId, str(args.ingredientId, 160));
      if (!ingredient) return fail('Товар склада с таким ingredientId не найден. Найди его через search_catalog и не придумывай id.');
      const warehouses = await this.warehouses(cafeId);
      values = {
        ingredientId: ingredient.id, quantity: num(args.quantity), reason: WRITEOFF_REASONS.some((reason) => reason.value === args.reason) ? String(args.reason) : null,
        note: str(args.note, 1000), warehouseId: warehouses.find((warehouse) => warehouse.isDefault)?.id ?? warehouses[0]?.id ?? null,
      };
    } else {
      const halls = await this.halls(cafeId);
      const wanted = str(args.hallName, 60);
      const best = halls.map((hall) => ({ hall, score: nameScore(wanted, hall.name) })).sort((a, b) => b.score - a.score)[0];
      const seats = num(args.seats, 1000);
      values = { hallId: wanted && best && best.score >= 66 ? best.hall.id : halls.length === 1 ? halls[0].id : null, number: num(args.number, 2_000_000_000),
        seats: seats && seats >= 1 ? Math.round(seats) : 4, name: str(args.name, 40) };
    }
    return { action, values };
  }

  // ---------- Правка превью пользователем ----------

  clean(input: unknown, previous: ActionPayload): ActionPayload {
    const source = (input && typeof input === 'object' ? (input as { values?: unknown }).values : null) as Record<string, unknown> | null;
    const values: Values = { ...previous.values };
    for (const [key, kind] of Object.entries(SHAPES[previous.action])) {
      if (kind === 'fixed' || !source || !(key in source)) continue;
      const value = source[key];
      values[key] = kind === 'text' ? str(value, 160) : kind === 'long' ? str(value, 2000) : kind === 'number' ? num(value, 9_999_999_999)
        : kind === 'bool' ? value === true : kind === 'date' ? day(value) : str(value, 160) || null;
    }
    return { action: previous.action, values };
  }

  // ---------- Превью ----------

  async build(actor: AiActor, payload: ActionPayload): Promise<Built> {
    const cafeId = actor.cafeId!;
    const { action, values } = payload;
    const fields: ActionField[] = [];
    const problems: string[] = [];
    const notes: string[] = [];
    let title = ACTION_LABEL[action];
    let basis: Record<string, unknown> = {};
    let danger = false;
    let confirmLabel = 'Подтвердить';

    if (action === 'dish_update' || action === 'dish_delete') {
      const dish = await this.dish(cafeId, String(values.dishId ?? ''));
      if (!dish) {
        return { title, basis: { missing: true }, preview: { action, actionLabel: ACTION_LABEL[action], fields, problems: ['Позиция меню не найдена: возможно, её уже удалили'], notes, danger, confirmLabel } };
      }
      const goods = dish.catalogKind === 'goods';
      basis = { name: dish.name, price: Number(dish.price), categoryId: dish.categoryId, description: dish.description ?? '', isAvailable: dish.isAvailable, isActive: dish.isActive };
      if (action === 'dish_delete') {
        title = `Удалить: ${dish.name}`;
        danger = true;
        confirmLabel = 'Удалить';
        fields.push({ key: 'dishId', label: 'Позиция', type: 'static', text: dish.name }, { key: '_category', label: 'Категория', type: 'static', text: dish.category?.name ?? '—' },
          { key: '_price', label: 'Цена продажи', type: 'static', text: `${money(Number(dish.price))} сом` });
        notes.push(!dish.isSet && !goods ? 'Блюдо уйдёт в корзину техкарт: его можно восстановить в разделе «Меню».'
          : 'Позиция удаляется без возможности восстановления. История продаж сохранится.');
      } else {
        title = `Изменить: ${dish.name}`;
        const categories = await this.prisma.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
        const was = (changed: boolean, text: string) => changed ? { was: text } : {};
        const name = String(values.name ?? ''), price = values.price as number | null, categoryId = String(values.categoryId ?? '');
        fields.push(
          { key: 'name', label: 'Название', type: 'text', ...was(name !== dish.name, dish.name) },
          { key: 'price', label: 'Цена продажи', type: 'number', unit: 'сом', ...was(price !== Number(dish.price), `${money(Number(dish.price))} сом`) },
          { key: 'categoryId', label: 'Категория', type: 'select', options: categories.map((category) => ({ value: category.id, label: category.name })),
            ...was(categoryId !== dish.categoryId, dish.category?.name ?? '—') },
          { key: 'description', label: 'Описание', type: 'textarea', ...was(String(values.description ?? '') !== (dish.description ?? ''), dish.description || '—') },
          { key: 'inStopList', label: 'В стоп-листе', type: 'toggle', hint: 'Официант не сможет добавить позицию в заказ', ...was(values.inStopList !== !dish.isAvailable, yesNo(!dish.isAvailable)) },
          { key: 'hidden', label: 'Скрыта из меню', type: 'toggle', ...was(values.hidden !== !dish.isActive, yesNo(!dish.isActive)) },
        );
        if (!name) problems.push('Укажите название');
        if (price == null) problems.push('Укажите цену продажи');
        if (!categories.some((category) => category.id === categoryId)) problems.push('Выберите категорию');
        if (price != null && price !== Number(dish.price) && dish._count.variants > 0) problems.push('У позиции несколько вариантов: цена каждого меняется в карточке блюда');
        if (!fields.some((field) => field.was !== undefined)) problems.push('Изменений нет: поля совпадают с карточкой');
      }
    } else if (action === 'category_save') {
      const name = String(values.name ?? '');
      const current = values.categoryId ? await this.prisma.category.findFirst({ where: { id: String(values.categoryId), cafeId, archivedAt: null }, select: { id: true, name: true } }) : null;
      if (values.categoryId && !current) problems.push('Категория не найдена: возможно, её уже удалили');
      title = current ? `Переименовать категорию: ${current.name}` : `Новая категория: ${name || 'без названия'}`;
      basis = { name: current?.name ?? null };
      fields.push({ key: 'name', label: 'Название', type: 'text', ...(current && current.name !== name ? { was: current.name } : {}) });
      if (!name) problems.push('Укажите название');
      const twins = await this.prisma.category.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true } });
      const twin = twins.find((category) => category.id !== current?.id && normName(category.name) === normName(name));
      if (twin) problems.push(`Категория «${twin.name}» уже есть`);
      if (current && current.name === name) problems.push('Изменений нет: название то же');
    } else if (action === 'supplier_create') {
      const name = String(values.name ?? '');
      title = `Новый поставщик: ${name || 'без названия'}`;
      fields.push({ key: 'name', label: 'Название', type: 'text' }, { key: 'phone', label: 'Телефон', type: 'text' }, { key: 'address', label: 'Адрес', type: 'text' },
        { key: 'note', label: 'Комментарий', type: 'textarea' });
      if (!name) problems.push('Укажите название');
      const twins = await this.prisma.warehouseSupplier.findMany({ where: { cafeId }, select: { name: true } });
      const twin = twins.find((supplier) => normName(supplier.name) === normName(name));
      if (twin) problems.push(`Поставщик «${twin.name}» уже есть`);
    } else if (action === 'promotion_create') {
      const name = String(values.name ?? ''), percent = values.type !== 'fixed', value = values.value as number | null;
      title = `Новая акция: ${name || 'без названия'}`;
      fields.push(
        { key: 'name', label: 'Название', type: 'text' },
        { key: 'type', label: 'Тип скидки', type: 'select', options: [{ value: 'percent', label: 'Процент' }, { value: 'fixed', label: 'Сумма' }] },
        { key: 'value', label: 'Размер скидки', type: 'number', unit: percent ? '%' : 'сом' },
        { key: 'startDate', label: 'Действует с', type: 'date' }, { key: 'endDate', label: 'Действует по', type: 'date', hint: 'Пусто — без срока' },
        { key: 'minAmount', label: 'Сумма заказа от', type: 'number', unit: 'сом' },
        { key: 'birthday', label: 'Для именинников', type: 'toggle', hint: 'Сотрудник подтверждает день рождения при оплате' },
        { key: 'automatic', label: 'Применять автоматически', type: 'toggle' },
        { key: 'roundTotal', label: 'Округлять до целых сом', type: 'toggle' },
      );
      if (!name) problems.push('Укажите название');
      if (value == null || value < 0.01) problems.push('Укажите размер скидки');
      else if (percent && value > 100) problems.push('Скидка не может превышать 100%');
      if (!values.startDate) problems.push('Укажите дату начала');
      if (values.endDate && values.startDate && String(values.endDate) < String(values.startDate)) problems.push('Проверьте даты акции');
      if (values.birthday && values.automatic) problems.push('День рождения подтверждает сотрудник при оплате: автоматическое применение для такой акции недоступно');
      const twin = await this.prisma.promotion.findFirst({ where: { cafeId, name: { equals: name, mode: 'insensitive' } }, select: { name: true } });
      if (twin) problems.push(`Акция «${twin.name}» уже есть`);
      notes.push('Акция будет действовать на всё меню, каждый день, весь день. Блюда, дни недели и время настраиваются в карточке акции.');
    } else if (action === 'finance_entry') {
      const income = values.kind === 'income', amount = values.amount as number | null;
      const [accounts, categories] = await Promise.all([this.accounts(cafeId), this.financeCategories(cafeId, income ? 'income' : 'expense')]);
      title = `${income ? 'Доход' : 'Расход'}${amount ? `: ${money(amount)} сом` : ''}`;
      fields.push(
        { key: 'kind', label: 'Тип', type: 'static', text: income ? 'Доход' : 'Расход' },
        { key: 'amount', label: 'Сумма', type: 'number', unit: 'сом' },
        { key: 'accountId', label: 'Счёт', type: 'select', options: accounts.map((account) => ({ value: account.id, label: account.name })) },
        { key: 'categoryId', label: 'Категория', type: 'select', options: categories.map((category) => ({ value: category.id, label: category.name })), hint: 'Можно не выбирать' },
        { key: 'date', label: 'Дата', type: 'date', hint: 'Пусто — сегодня' },
        { key: 'note', label: 'Комментарий', type: 'textarea' },
      );
      if (amount == null || amount < 0.01) problems.push('Укажите сумму');
      if (!accounts.some((account) => account.id === values.accountId)) problems.push('Выберите счёт');
      if (values.categoryId && !categories.some((category) => category.id === values.categoryId)) problems.push('Выберите категорию из списка');
      if (!accounts.length) problems.push('В разделе «Финансы» ещё нет счетов');
      basis = { accounts: accounts.map((account) => account.id).sort() };
    } else if (action === 'stock_writeoff') {
      const ingredient = await this.ingredient(cafeId, String(values.ingredientId ?? ''));
      const warehouses = await this.warehouses(cafeId);
      const unit = ingredient ? unitLabel(ingredient.displayUnit as UnitCode) : '';
      const quantity = values.quantity as number | null;
      title = `Списание: ${ingredient?.name ?? 'товар не найден'}${quantity ? ` — ${money(quantity)} ${unit}` : ''}`;
      fields.push(
        { key: 'ingredientId', label: 'Товар', type: 'static', text: ingredient?.name ?? '—' },
        { key: 'quantity', label: 'Количество', type: 'number', unit },
        { key: 'reason', label: 'Причина', type: 'select', options: WRITEOFF_REASONS },
        ...(warehouses.length > 1 ? [{ key: 'warehouseId', label: 'Склад', type: 'select' as const, options: warehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name })) }] : []),
        { key: 'note', label: 'Комментарий', type: 'textarea' },
      );
      if (!ingredient) problems.push('Товар склада не найден: возможно, его уже удалили');
      if (quantity == null || quantity <= 0) problems.push('Укажите количество');
      if (!WRITEOFF_REASONS.some((reason) => reason.value === values.reason)) problems.push('Выберите причину списания');
      if (!warehouses.some((warehouse) => warehouse.id === values.warehouseId)) problems.push('Выберите склад');
      notes.push(aiCan(actor, 'writeoffApprove') ? 'После подтверждения списание будет проведено: остаток уменьшится сразу.'
        : 'После подтверждения списание уйдёт на проверку: остаток уменьшится, когда его проведёт сотрудник с правом подтверждать документы.');
      basis = { ingredient: ingredient ? [ingredient.id, ingredient.displayUnit] : null };
    } else {
      const halls = await this.halls(cafeId);
      const hall = halls.find((item) => item.id === values.hallId);
      const number = values.number as number | null, seats = values.seats as number | null;
      title = `Новый стол${number ? ` № ${number}` : ''}${hall ? ` · ${hall.name}` : ''}`;
      fields.push(
        { key: 'hallId', label: 'Зал', type: 'select', options: halls.map((item) => ({ value: item.id, label: item.name })) },
        { key: 'number', label: 'Номер', type: 'number', hint: 'Пусто — следующий свободный' },
        { key: 'seats', label: 'Мест', type: 'number' },
        { key: 'name', label: 'Название', type: 'text', hint: 'Необязательно' },
      );
      if (!halls.length) problems.push('Сначала создайте зал в разделе «Столы»');
      else if (!hall) problems.push('Выберите зал');
      if (seats == null || seats < 1 || !Number.isInteger(seats)) problems.push('Укажите количество мест');
      if (number != null && (number < 1 || !Number.isInteger(number))) problems.push('Номер стола — целое число от 1');
      if (hall && number != null && Number.isInteger(number) && await this.prisma.table.findFirst({ where: { hallId: hall.id, number, isActive: true }, select: { id: true } })) {
        problems.push(`Стол № ${number} уже есть в этом зале`);
      }
    }
    return { title, basis, preview: { action, actionLabel: ACTION_LABEL[action], fields, problems, notes, danger, confirmLabel } };
  }

  // ---------- Подтверждение ----------

  async apply(actor: AiActor, proposalId: string, payload: ActionPayload): Promise<Applied> {
    const cafeId = actor.cafeId!;
    const editor = { id: actor.id, name: actor.name, role: actor.role };
    const { action, values } = payload;
    if (action === 'dish_update' || action === 'dish_delete') {
      const dish = (await this.dish(cafeId, String(values.dishId)))!;
      const view = dish.catalogKind === 'goods' ? 'goods' : 'recipes';
      if (action === 'dish_delete') {
        await this.catalog.deleteDish(dish.id, editor);
        return { entity: { type: 'dish', id: dish.id }, message: `Позиция «${dish.name}» удалена.`, links: [{ label: 'Открыть меню', href: `?section=menu&view=${view}` }] };
      }
      const changes: Record<string, unknown> = {};
      if (values.name !== dish.name) changes.name = String(values.name).trim();
      if (values.price !== Number(dish.price)) changes.price = Math.round(Number(values.price) * 100) / 100;
      if (values.categoryId !== dish.categoryId) changes.categoryId = String(values.categoryId);
      if (String(values.description ?? '') !== (dish.description ?? '')) changes.description = String(values.description ?? '');
      if (values.inStopList !== !dish.isAvailable) changes.isAvailable = !values.inStopList;
      if (values.hidden !== !dish.isActive) changes.isActive = !values.hidden;
      await this.catalog.updateDish(dish.id, changes as Parameters<CatalogService['updateDish']>[1], editor);
      const said = [
        'name' in changes && `название — «${changes.name}»`, 'price' in changes && `цена — ${money(changes.price as number)} сом`, 'categoryId' in changes && 'категория изменена',
        'description' in changes && 'описание обновлено', 'isAvailable' in changes && (changes.isAvailable ? 'убрана из стоп-листа' : 'добавлена в стоп-лист'),
        'isActive' in changes && (changes.isActive ? 'снова показывается в меню' : 'скрыта из меню'),
      ].filter(Boolean).join(', ');
      return { entity: { type: 'dish', id: dish.id }, message: `«${dish.name}»: ${said}.`,
        links: [{ label: view === 'goods' ? 'Открыть карточку товара' : 'Открыть техкарту', href: `?section=menu&view=${view}&editor=entry&id=${dish.id}` }] };
    }
    if (action === 'category_save') {
      const name = String(values.name).trim();
      const saved = values.categoryId ? await this.catalog.updateCategory(String(values.categoryId), { name }, editor) : await this.catalog.createCategory({ name }, editor);
      return { entity: { type: 'category', id: (saved as { id: string }).id }, message: values.categoryId ? `Категория переименована в «${name}».` : `Категория «${name}» создана.`,
        links: [{ label: 'Открыть меню', href: '?section=menu' }] };
    }
    if (action === 'supplier_create') {
      const name = String(values.name).trim();
      const saved = await this.suppliers.save({ name, ...(values.phone ? { phone: String(values.phone) } : {}), ...(values.address ? { address: String(values.address) } : {}),
        ...(values.note ? { note: String(values.note) } : {}) } as Parameters<WarehouseSuppliersService['save']>[0]);
      return { entity: { type: 'supplier', id: (saved as { id: string }).id }, message: `Поставщик «${name}» создан.`, links: [{ label: 'Открыть склад', href: '?section=warehouse&view=suppliers' }] };
    }
    if (action === 'promotion_create') {
      const name = String(values.name).trim();
      const data = {
        name, enabled: true, automatic: values.automatic === true, birthday: values.birthday === true, roundTotal: values.roundTotal === true,
        type: values.type === 'fixed' ? 'fixed' as const : 'percent' as const, value: Math.round(Number(values.value) * 100) / 100,
        startDate: String(values.startDate), endDate: values.endDate ? String(values.endDate) : null, startTime: '00:00', endTime: '23:59', weekdays: [1, 2, 3, 4, 5, 6, 7],
        minAmount: Math.round(Number(values.minAmount ?? 0) * 100) / 100, minQuantity: 1, categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [], access: 'both' as const,
      };
      const promotion = await this.prisma.promotion.create({ data: { ...data, cafeId } });
      await this.audit.log({ actor: editor, actionType: AuditAction.PROMOTION_UPDATED, entityType: AuditEntity.PROMOTION, entityId: promotion.id,
        description: `Создана акция «${name}»`, newValue: { ...data }, metadata: { source: 'edu-ai', proposalId } });
      return { entity: { type: 'promotion', id: promotion.id }, message: `Акция «${name}» создана и включена.`, links: [{ label: 'Открыть акции', href: '?section=marketing' }] };
    }
    if (action === 'finance_entry') {
      const income = values.kind === 'income';
      const entry = await this.finance.post(actor as unknown as AuthUser, {
        requestKey: proposalId, kind: income ? 'income' : 'expense', accountId: String(values.accountId), ...(values.categoryId ? { categoryId: String(values.categoryId) } : {}),
        amount: Math.round(Number(values.amount) * 100) / 100, ...(values.note ? { note: String(values.note) } : {}), ...(values.date ? { dealDate: String(values.date) } : {}),
      } as Parameters<FinanceService['post']>[1]);
      return { entity: { type: 'finance_entry', id: entry.id }, message: `${income ? 'Доход' : 'Расход'} ${money(Number(values.amount))} сом записан.`,
        links: [{ label: 'Открыть финансы', href: '?section=finance' }] };
    }
    if (action === 'stock_writeoff') {
      const post = aiCan(actor, 'writeoffApprove');
      const document = await this.documents.create(actor as Parameters<WarehouseDocumentsService['create']>[0], {
        warehouseId: String(values.warehouseId), kind: 'writeoff', reason: String(values.reason), ...(values.note ? { note: String(values.note) } : {}),
        items: [{ ingredientId: String(values.ingredientId), quantity: Number(values.quantity) }], requestKey: `ai-${proposalId}`, finalize: post ? 'post' : 'submit',
      } as Parameters<WarehouseDocumentsService['create']>[1]);
      return { entity: { type: 'warehouse_document', id: (document as { id: string }).id }, message: post ? 'Списание проведено: остаток уменьшен.' : 'Списание отправлено на проверку.',
        links: [{ label: 'Открыть списания', href: '?section=warehouse&view=writeoffs' }] };
    }
    const number = values.number as number | null;
    const table = await this.catalog.createTable({ hallId: String(values.hallId), seats: Number(values.seats), ...(number ? { number } : {}), ...(values.name ? { name: String(values.name) } : {}) }, editor);
    return { entity: { type: 'table', id: table.id }, message: `Стол № ${table.number} добавлен.`, links: [{ label: 'Открыть столы', href: '?section=tables' }] };
  }

  // ---------- Данные заведения ----------

  private dish(cafeId: string, id: string) {
    if (!id) return null;
    return this.prisma.dish.findFirst({ where: { id, cafeId, archivedAt: null }, select: { id: true, name: true, price: true, categoryId: true, description: true, isAvailable: true,
      isActive: true, catalogKind: true, isSet: true, category: { select: { name: true } }, _count: { select: { variants: true } } } });
  }
  private ingredient(cafeId: string, id: string) {
    if (!id) return null;
    return this.prisma.ingredient.findFirst({ where: { id, cafeId, isActive: true }, select: { id: true, name: true, displayUnit: true } });
  }
  private accounts(cafeId: string) {
    return this.prisma.financeAccount.findMany({ where: { cafeId, archivedAt: null }, select: { id: true, name: true, isDefault: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  }
  private financeCategories(cafeId: string, kind: 'income' | 'expense') {
    return this.prisma.financeCategory.findMany({ where: { cafeId, kind: { in: [kind, 'both'] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }
  private warehouses(cafeId: string) {
    return this.prisma.warehouse.findMany({ where: { cafeId }, select: { id: true, name: true, isDefault: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  }
  private halls(cafeId: string) {
    return this.prisma.hall.findMany({ where: { cafeId, isActive: true, NOT: { id: { startsWith: 'delivery-hall:' } } }, select: { id: true, name: true }, orderBy: { sortOrder: 'asc' } });
  }
}
