import { Prisma } from '@prisma/client';
import type { AiCapability } from './ai-access';
import type { AiLink, AiReportColumn } from './ai-types';

/**
 * Данные заведения, которые помощник может читать сам: чеки, позиции, оплаты, транзакции, смены, склад, журнал.
 *
 * Модель не пишет SQL. Она выбирает раздел, поля, фильтры и группировку из этого описания, а запрос собирает сервер:
 * названия полей берутся только отсюда, значения уходят параметрами, условие по заведению добавляется всегда.
 * Телефоны, адреса и имена гостей сюда не входят — модели они не нужны.
 */
export type FieldKind = 'text' | 'number' | 'money' | 'percent' | 'datetime' | 'bool';
interface Field {
  /** Выражение SQL. Пишется только здесь, от модели сюда ничего не попадает. */
  sql: string;
  kind: FieldKind;
  label: string;
  note?: string;
  /** Себестоимость и цены закупки: видны только с правом на них. */
  cost?: boolean;
}
export interface Dataset {
  title: string;
  about: string;
  needs: AiCapability[];
  from: string;
  /** Колонка заведения и постоянные условия раздела. */
  cafe: string;
  where?: string;
  /** Момент, по которому работает period (в базе — UTC). Без него раздел показывает текущее состояние. */
  time?: string;
  fields: Record<string, Field>;
  link: AiLink;
}

const f = (kind: FieldKind, label: string, sql: string, note?: string): Field => ({ kind, label, sql, ...(note ? { note } : {}) });
const cost = (field: Field): Field => ({ ...field, cost: true });
/** Время заведения: Бишкек, UTC+6 без перехода на летнее. */
const local = (column: string) => `(${column} + interval '6 hours')`;
const at = (label: string, column: string, note?: string) => f('datetime', label, `to_char(${local(column)}, 'YYYY-MM-DD HH24:MI')`, note);
const minutes = (from: string, to: string) => `round((extract(epoch FROM (${to} - ${from})) / 60)::numeric, 1)`;
/** Количество в единице карточки: в базе — граммы, миллилитры и штуки. */
const shown = (column: string) => `(${column} / CASE WHEN i.display_unit IN ('kg', 'l') THEN 1000 ELSE 1 END)`;
const perShown = (column: string) => `(${column} * CASE WHEN i.display_unit IN ('kg', 'l') THEN 1000 ELSE 1 END)`;
const UNIT = `CASE i.display_unit WHEN 'kg' THEN 'кг' WHEN 'g' THEN 'г' WHEN 'l' THEN 'л' WHEN 'ml' THEN 'мл' ELSE 'шт' END`;
const SOURCE = `COALESCE(o.order_source_name_snapshot, CASE o.source WHEN 'pos' THEN 'В зале' WHEN 'qr' THEN 'QR-меню' WHEN 'delivery' THEN 'Доставка' WHEN 'pickup' THEN 'Самовывоз' ELSE o.source END)`;
const ORDER_JOINS = 'LEFT JOIN tables tb ON tb.id = o.table_id LEFT JOIN halls h ON h.id = tb.hall_id LEFT JOIN users w ON w.id = o.waiter_id';
const ORDER_TIME = 'COALESCE(o.closed_at, o.created_at)';
const KIND = `CASE i.kind::text WHEN 'raw' THEN 'Сырьё' WHEN 'beverage' THEN 'Напиток' WHEN 'goods' THEN 'Товар' WHEN 'preparation' THEN 'Полуфабрикат' WHEN 'prepared_dish' THEN 'Готовое блюдо' WHEN 'packaging' THEN 'Упаковка' ELSE 'Расходник' END`;

export const DATASETS = {
  orders: {
    title: 'Чеки и заказы', needs: ['reportOrders'],
    about: 'Каждый заказ (чек) отдельной строкой. Выручка на экранах = сумма net_amount при status = paid. Дата периода — закрытие чека, у незакрытых — создание.',
    from: `orders o ${ORDER_JOINS}`, cafe: 'o.cafe_id', time: ORDER_TIME, link: { label: 'Открыть заказы', href: '?section=orders' },
    fields: {
      number: f('text', '№ чека', 'o.order_number', 'нумерация каждый день начинается заново'),
      created_at: at('Открыт', 'o.created_at'), closed_at: at('Закрыт', 'o.closed_at'),
      status: f('text', 'Статус', 'o.status::text', 'draft, sent_to_kitchen, accepted_by_kitchen, cooking, ready, picked_up, served, waiting_payment, paid, rejected, partially_rejected, cancelled'),
      payment_method: f('text', 'Оплата', 'o.payment_method::text', 'cash, card, qr, mixed; точные суммы по способам — раздел payments'),
      source: f('text', 'Источник', SOURCE), table_number: f('number', 'Стол', 'tb.number'), hall: f('text', 'Зал', 'h.name'), waiter: f('text', 'Официант', 'w.name'),
      subtotal: f('money', 'До скидок', 'o.total_amount'), discount: f('money', 'Скидка', 'o.discount_amount'), promotion: f('text', 'Акция', 'o.promotion_name'),
      service_charge: f('money', 'Обслуживание', 'o.service_charge_amount'), packaging_fee: f('money', 'Упаковка', 'o.packaging_fee'), delivery_fee: f('money', 'Доставка', 'o.delivery_fee'),
      amount: f('money', 'Сумма чека', 'o.final_amount'), refunded: f('money', 'Возвращено', 'o.refunded_amount'), net_amount: f('money', 'Выручка', '(o.final_amount - o.refunded_amount)'),
      items_count: f('number', 'Позиций', `(SELECT COALESCE(sum(x.quantity), 0) FROM order_items x WHERE x.order_id = o.id AND x.status::text NOT IN ('cancelled', 'rejected'))`),
      minutes_open: f('number', 'Минут открыт', minutes('o.created_at', `COALESCE(o.closed_at, (now() AT TIME ZONE 'UTC'))`)),
      comment: f('text', 'Комментарий', 'o.comment'),
    },
  },
  order_items: {
    title: 'Позиции чеков', needs: ['reportOrders'],
    about: 'Каждое блюдо каждого заказа. Продажи — order_status = paid и item_status не cancelled и не rejected. Скидка на весь чек здесь не разнесена: '
      + 'точные выручка, себестоимость и прибыль по блюдам — run_report dish_sales.',
    from: `order_items t JOIN orders o ON o.id = t.order_id ${ORDER_JOINS} LEFT JOIN dishes d ON d.id = t.dish_id LEFT JOIN categories c ON c.id = d.category_id`,
    cafe: 'o.cafe_id', time: ORDER_TIME, link: { label: 'Открыть заказы', href: '?section=orders' },
    fields: {
      order_number: f('text', '№ чека', 'o.order_number'), added_at: at('Добавлено', 't.created_at'),
      dish: f('text', 'Блюдо', 't.dish_name_snapshot'), variant: f('text', 'Вариант', 't.dish_variant_name_snapshot'), category: f('text', 'Категория', 'c.name'),
      price: f('money', 'Цена', 't.price_snapshot'), quantity: f('number', 'Заказано', 't.quantity'), refunded_quantity: f('number', 'Возвращено', 't.refunded_quantity'),
      net_quantity: f('number', 'Продано', '(t.quantity - t.refunded_quantity)'), discount: f('money', 'Скидка', 't.discount_amount'),
      net_amount: f('money', 'Сумма', '(t.final_price * (t.quantity - t.refunded_quantity) / GREATEST(t.quantity, 1))'),
      item_status: f('text', 'Статус блюда', 't.status::text', 'new, accepted, cooking, ready, rejected, served, cancelled'), order_status: f('text', 'Статус чека', 'o.status::text'),
      station: f('text', 'Цех', 't.prep_station', 'kitchen — кухня, bar — бар или название станции'), takeaway: f('bool', 'С собой', 't.takeaway'), guest_number: f('number', 'Гость', 't.guest_number'),
      reject_reason: f('text', 'Причина отказа', 't.reject_reason'), comment: f('text', 'Комментарий', 't.comment'),
      waiter: f('text', 'Официант', 'w.name'), table_number: f('number', 'Стол', 'tb.number'), hall: f('text', 'Зал', 'h.name'), source: f('text', 'Источник', SOURCE),
    },
  },
  payments: {
    title: 'Оплаты', needs: ['reportOrders'],
    about: 'Каждая оплата чека: сколько, каким способом и кто принял. При смешанной оплате у чека несколько строк. Полученные деньги — status = paid.',
    from: `payments t JOIN orders o ON o.id = t.order_id ${ORDER_JOINS} LEFT JOIN users u ON u.id = t.cashier_id`, cafe: 'o.cafe_id', time: 't.paid_at',
    link: { label: 'Открыть заказы', href: '?section=orders' },
    fields: {
      paid_at: at('Оплачено', 't.paid_at'), order_number: f('text', '№ чека', 'o.order_number'), method: f('text', 'Способ', 't.method::text', 'cash — наличные, card — карта, qr — QR'),
      amount: f('money', 'Сумма', 't.amount'), refunded: f('money', 'Возвращено', 't.refunded_amount'), net_amount: f('money', 'Получено', '(t.amount - t.refunded_amount)'),
      status: f('text', 'Статус', 't.status::text', 'pending, paid, refunded, cancelled'), cashier: f('text', 'Кто принял', 'u.name'), waiter: f('text', 'Официант', 'w.name'),
      table_number: f('number', 'Стол', 'tb.number'), source: f('text', 'Источник', SOURCE),
    },
  },
  refunds: {
    title: 'Возвраты', needs: ['reportOrders'], about: 'Возвраты по чекам: сумма, причина, кто попросил и кто решил. Выполненные — status = approved.',
    from: 'order_refunds t JOIN orders o ON o.id = t.order_id', cafe: 'o.cafe_id', time: 'COALESCE(t.decided_at, t.created_at)', link: { label: 'Открыть заказы', href: '?section=orders' },
    fields: {
      requested_at: at('Запрошен', 't.created_at'), decided_at: at('Решён', 't.decided_at'), order_number: f('text', '№ чека', 'o.order_number'), amount: f('money', 'Сумма', 't.amount'),
      reason: f('text', 'Причина', 't.reason'), status: f('text', 'Статус', 't.status::text', 'pending, approved, rejected'),
      requested_by: f('text', 'Кто попросил', 't.requested_by_name'), decided_by: f('text', 'Кто решил', 't.decided_by_name'), restocked: f('bool', 'Товар вернули на склад', 't.restocked_goods'),
    },
  },
  kitchen_events: {
    title: 'События кухни', needs: ['reportOrders'], about: 'Что делала кухня и бар: принятие, готовность, отмены и отказы блюд с причиной и временем от создания заказа.',
    from: 'kitchen_events t JOIN orders o ON o.id = t.order_id LEFT JOIN order_items oi ON oi.id = t.order_item_id LEFT JOIN users u ON u.id = t.created_by', cafe: 'o.cafe_id', time: 't.created_at',
    link: { label: 'Открыть заказы', href: '?section=orders' },
    fields: {
      happened_at: at('Время', 't.created_at'), type: f('text', 'Событие', 't.type::text', 'accept — приняли, ready_item и ready_order — готово, cancel — отмена, change — изменение, reject_item и reject_order — отказ кухни'),
      dish: f('text', 'Блюдо', 'oi.dish_name_snapshot'), quantity: f('number', 'Кол-во', 'oi.quantity'), station: f('text', 'Цех', 't.prep_station'), reason: f('text', 'Причина', 't.reason'), comment: f('text', 'Комментарий', 't.comment'),
      employee: f('text', 'Сотрудник', 'u.name'), order_number: f('text', '№ чека', 'o.order_number'), minutes_from_order: f('number', 'Минут от заказа', minutes('o.created_at', 't.created_at')),
    },
  },
  finance_transactions: {
    title: 'Транзакции', needs: ['financeRead'],
    about: 'Все транзакции из раздела «Финансы»: продажи, возвраты, доходы, расходы, переводы, зарплаты, корректировки по счетам и кассам. Приход положительный, расход отрицательный. '
      + 'Отменённые (cancelled = true) в суммы не бери; перевод (transfer) — две строки между своими счетами, это не доход и не расход.',
    from: 'finance_entries t JOIN finance_accounts a ON a.id = t.account_id LEFT JOIN finance_accounts ca ON ca.id = t.counterparty_account_id LEFT JOIN finance_categories c ON c.id = t.category_id '
      + 'LEFT JOIN finance_categories pc ON pc.id = c.parent_id LEFT JOIN users u ON u.id = t.actor_id LEFT JOIN purchases p ON p.id = t.purchase_id LEFT JOIN salary_accruals s ON s.id = t.salary_accrual_id',
    cafe: 't.cafe_id', time: 't.occurred_at', where: 't.pending_cash_shift = false AND t.cash_custodian_id IS NULL AND a.archived_at IS NULL',
    link: { label: 'Открыть транзакции', href: '?section=finance' },
    fields: {
      occurred_at: at('Дата', 't.occurred_at'), kind: f('text', 'Вид', 't.kind::text', 'income — доход, expense — расход, transfer — перевод, sale — продажа, refund — возврат, salary — зарплата, adjustment — корректировка'),
      amount: f('money', 'Сумма', 't.amount', 'со знаком'), account: f('text', 'Счёт', 'a.name'), account_type: f('text', 'Тип счёта', `CASE a.type::text WHEN 'cash' THEN 'Наличные' ELSE 'Безналичный' END`),
      counter_account: f('text', 'Второй счёт', 'ca.name'), category: f('text', 'Категория', `COALESCE(c.name, CASE WHEN t.kind::text = 'salary' THEN 'Зарплата' WHEN t.purchase_id IS NOT NULL THEN 'Поставки' END)`),
      parent_category: f('text', 'Раздел категории', 'pc.name'), payment_method: f('text', 'Способ', 't.payment_method::text'), note: f('text', 'Комментарий', 't.note'), employee: f('text', 'Кто провёл', 'u.name'),
      supplier: f('text', 'Поставщик', 'p.supplier'), salary_employee: f('text', 'Кому зарплата', 's.employee_name'), in_cash_shift: f('bool', 'В кассовой смене', 't.cash_shift_id IS NOT NULL'),
      cancelled: f('bool', 'Отменена', `(COALESCE(t.source_key, '') LIKE 'void:%' OR EXISTS (SELECT 1 FROM finance_entries v WHERE v.cafe_id = t.cafe_id AND v.source_key = 'void:' || t.id))`),
    },
  },
  finance_accounts: {
    title: 'Счета', needs: ['financeRead'], about: 'Счета и кассы с текущим остатком денег.',
    from: 'finance_accounts t', cafe: 't.cafe_id', where: 't.archived_at IS NULL', link: { label: 'Открыть финансы', href: '?section=finance' },
    fields: {
      name: f('text', 'Счёт', 't.name'), type: f('text', 'Тип', `CASE t.type::text WHEN 'cash' THEN 'Наличные' ELSE 'Безналичный' END`), opening_balance: f('money', 'Начальный остаток', 't.opening_balance'),
      balance: f('money', 'Остаток', `(t.opening_balance + COALESCE((SELECT sum(e.amount) FROM finance_entries e WHERE e.cafe_id = t.cafe_id AND e.account_id = t.id AND e.pending_cash_shift = false AND e.cash_custodian_id IS NULL), 0))`),
    },
  },
  cash_shifts: {
    title: 'Кассовые смены', needs: ['cashShiftsRead'], about: 'Открытия и закрытия кассы: сколько было, сколько должно быть, сколько насчитали и расхождение (минус — недостача).',
    from: 'cash_shifts t LEFT JOIN cash_registers r ON r.id = t.register_id LEFT JOIN users uo ON uo.id = t.opened_by_id LEFT JOIN users uc ON uc.id = t.closed_by_id', cafe: 't.cafe_id', time: 't.opened_at',
    link: { label: 'Открыть финансы', href: '?section=finance' },
    fields: {
      register: f('text', 'Касса', 'r.name'), opened_at: at('Открыта', 't.opened_at'), closed_at: at('Закрыта', 't.closed_at'), is_open: f('bool', 'Открыта сейчас', 't.closed_at IS NULL'),
      opened_by: f('text', 'Кто открыл', 'uo.name'), closed_by: f('text', 'Кто закрыл', 'uc.name'), opening_amount: f('money', 'На начало', 't.opening_amount'), expected_amount: f('money', 'Должно быть', 't.expected_amount'),
      actual_amount: f('money', 'По факту', 't.actual_amount'), difference: f('money', 'Расхождение', 't.difference'), hours: f('number', 'Часов', `round((extract(epoch FROM (COALESCE(t.closed_at, (now() AT TIME ZONE 'UTC')) - t.opened_at)) / 3600)::numeric, 1)`),
      comment: f('text', 'Комментарий', 't.closing_comment'),
    },
  },
  work_shifts: {
    title: 'Рабочие смены', needs: ['staffRead'], about: 'Смены сотрудников: начало, конец, часы и продажи за смену (оплаченные чеки).',
    from: 'waiter_shifts t JOIN users u ON u.id = t.waiter_id LEFT JOIN staff_positions sp ON sp.id = u.position_id', cafe: 't.cafe_id', time: 't.started_at', link: { label: 'Открыть персонал', href: '?section=staff' },
    fields: {
      employee: f('text', 'Сотрудник', 'u.name'), position: f('text', 'Должность', 'sp.name'), started_at: at('Начало', 't.started_at'), ended_at: at('Конец', 't.ended_at'), is_open: f('bool', 'Идёт сейчас', 't.ended_at IS NULL'),
      hours: f('number', 'Часов', `round((extract(epoch FROM (COALESCE(t.ended_at, (now() AT TIME ZONE 'UTC')) - t.started_at)) / 3600)::numeric, 1)`),
      checks: f('number', 'Чеков', `(SELECT count(*) FROM orders o WHERE o.waiter_shift_id = t.id AND o.status::text = 'paid')`),
      revenue: f('money', 'Выручка', `(SELECT COALESCE(sum(o.final_amount - o.refunded_amount), 0) FROM orders o WHERE o.waiter_shift_id = t.id AND o.status::text = 'paid')`),
    },
  },
  staff: {
    title: 'Сотрудники', needs: ['staffRead'], about: 'Список сотрудников: должность, работает ли, когда добавлен и когда последний раз входил.',
    from: 'users t LEFT JOIN staff_positions sp ON sp.id = t.position_id', cafe: 't.cafe_id', where: 't.deleted_at IS NULL', link: { label: 'Открыть персонал', href: '?section=staff' },
    fields: {
      name: f('text', 'Сотрудник', 't.name'), position: f('text', 'Должность', 'sp.name'), role: f('text', 'Роль', 't.role::text', 'WAITER, KITCHEN, BAR, ADMIN, OWNER'), is_active: f('bool', 'Работает', 't.is_active'),
      added_at: at('Добавлен', 't.created_at'), last_login_at: at('Последний вход', 't.last_login_at'),
    },
  },
  salaries: {
    title: 'Зарплаты', needs: ['financeRead'], about: 'Начисления зарплаты по месяцам и сколько по ним выплачено.',
    from: 'salary_accruals t', cafe: 't.cafe_id', time: 't.created_at', where: 't.voided_at IS NULL', link: { label: 'Открыть финансы', href: '?section=finance' },
    fields: {
      employee: f('text', 'Сотрудник', 't.employee_name'), month: f('text', 'За месяц', 't.month', 'ГГГГ-ММ'), amount: f('money', 'Начислено', 't.amount'),
      paid: f('money', 'Выплачено', '(SELECT COALESCE(-sum(e.amount), 0) FROM finance_entries e WHERE e.cafe_id = t.cafe_id AND e.salary_accrual_id = t.id)'), note: f('text', 'Комментарий', 't.note'), created_at: at('Дата начисления', 't.created_at'),
    },
  },
  penalties_rewards: {
    title: 'Штрафы и премии', needs: ['staffRead'], about: 'Штрафы (penalty) и премии (reward) сотрудников.',
    from: 'staff_penalties_rewards t JOIN users u ON u.id = t.user_id LEFT JOIN users b ON b.id = t.created_by', cafe: 't.cafe_id', time: 't.created_at', link: { label: 'Открыть персонал', href: '?section=staff' },
    fields: {
      created_at: at('Дата', 't.created_at'), employee: f('text', 'Сотрудник', 'u.name'), type: f('text', 'Вид', 't.type::text', 'penalty — штраф, reward — премия'), amount: f('money', 'Сумма', 't.amount'),
      reason: f('text', 'Причина', 't.reason'), created_by: f('text', 'Кто назначил', 'b.name'),
    },
  },
  journal: {
    title: 'Журнал действий', needs: ['journalRead'], about: 'Кто, что и когда сделал в системе: отмены, изменения цен, возвраты, входы, правки склада.',
    from: 'audit_logs t', cafe: 't.cafe_id', time: 't.created_at', link: { label: 'Открыть журнал', href: '?section=journal' },
    fields: {
      created_at: at('Время', 't.created_at'), employee: f('text', 'Сотрудник', 't.user_name'), role: f('text', 'Роль', 't.user_role'), action: f('text', 'Код действия', 't.action_type', 'например ORDER_CANCELLED, ORDER_REFUND, MENU_ITEM_PRICE_CHANGED'),
      entity: f('text', 'Объект', 't.entity_type'), description: f('text', 'Что сделано', 't.description'),
    },
  },
  stock_movements: {
    title: 'Движения склада', needs: ['stockRead'],
    about: 'Каждый приход и расход товара: продажи по техкартам, поставки, списания, инвентаризации, перемещения. Количество — в единице unit, приход положительный, расход отрицательный. '
      + 'Расход сырья на продажи — type = sale; dish — блюдо, на которое он ушёл.',
    from: 'stock_movements t JOIN ingredients i ON i.id = t.ingredient_id LEFT JOIN warehouses wh ON wh.id = t.warehouse_id LEFT JOIN order_items oi ON oi.id = t.order_item_id', cafe: 't.cafe_id', time: 't.created_at',
    link: { label: 'Открыть склад', href: '?section=warehouse' },
    fields: {
      created_at: at('Дата', 't.created_at'), ingredient: f('text', 'Товар', 'i.name'), kind: f('text', 'Вид товара', KIND), category: f('text', 'Категория', 'i.category'),
      type: f('text', 'Операция', 't.type::text', 'purchase — поставка, sale — продажа, return — возврат, correction — правка, cancel — отмена, inventory — инвентаризация, writeoff — списание, transfer — перемещение, supplier_return, production, processing'),
      quantity: f('number', 'Изменение', shown('t.change')), unit: f('text', 'Ед.', UNIT), stock_before: f('number', 'Было', shown('t.before_stock')), stock_after: f('number', 'Стало', shown('t.after_stock')),
      unit_cost: cost(f('money', 'Себестоимость за ед.', perShown('t.cost_at_moment'))), value: cost(f('money', 'На сумму', '(t.change * t.cost_at_moment)')),
      dish: f('text', 'Блюдо', 'oi.dish_name_snapshot'), warehouse: f('text', 'Склад', 'wh.name'), employee: f('text', 'Сотрудник', 't.actor_name'), reason: f('text', 'Причина', 't.reason'), comment: f('text', 'Комментарий', 't.comment'),
    },
  },
  ingredients: {
    title: 'Товары на складе', needs: ['stockRead'], about: 'Карточки склада с текущим остатком и порогом «заканчивается». Количества — в единице unit.',
    from: 'ingredients i LEFT JOIN warehouse_suppliers ws ON ws.id = i.supplier_id', cafe: 'i.cafe_id', where: 'i.is_active', link: { label: 'Открыть остатки', href: '?section=warehouse&view=balances' },
    fields: {
      id: f('text', 'id', 'i.id', 'ingredientId для действий с товаром; пользователю не показывай'),
      name: f('text', 'Товар', 'i.name'), kind: f('text', 'Вид', KIND), category: f('text', 'Категория', 'i.category'), stock: f('number', 'Остаток', shown('i.stock')), unit: f('text', 'Ед.', UNIT),
      low_threshold: f('number', 'Порог', shown('i.low_stock_threshold')), is_low: f('bool', 'Заканчивается', '(i.low_stock_threshold > 0 AND i.stock <= i.low_stock_threshold)'),
      unit_cost: cost(f('money', 'Себестоимость за ед.', `CASE WHEN i.valuation_known THEN ${perShown('i.avg_cost')} END`)), stock_value: cost(f('money', 'Сумма остатка', 'CASE WHEN i.valuation_known THEN i.stock * i.avg_cost END')),
      supplier: f('text', 'Поставщик', 'COALESCE(ws.name, i.supplier)'), used_in_dishes: f('number', 'Блюд с ним', '(SELECT count(DISTINCT ri.dish_id) FROM recipe_items ri WHERE ri.ingredient_id = i.id)'),
    },
  },
  purchases: {
    title: 'Поставки', needs: ['reportPurchases'], about: 'Поставки целиком: поставщик, сумма, сколько оплачено. Проведённые — status = completed. Долг поставщику = amount − returned − paid.',
    from: 'purchases t LEFT JOIN warehouses wh ON wh.id = t.warehouse_id', cafe: 't.cafe_id', time: 'COALESCE(t.effective_at, t.stock_posted_at, t.date)', link: { label: 'Открыть поставки', href: '?section=warehouse&view=supplies' },
    fields: {
      number: f('number', '№', 't.number'), date: at('Дата', 'COALESCE(t.effective_at, t.stock_posted_at, t.date)'), supplier: f('text', 'Поставщик', 't.supplier'), status: f('text', 'Статус', 't.status::text', 'draft, completed, cancelled'),
      amount: f('money', 'Сумма', 't.total_amount'), discount: f('money', 'Скидка', 't.discount'),
      paid: f('money', 'Оплачено', '(COALESCE(t.settlement_opening_paid, 0) + (SELECT COALESCE(-sum(e.amount), 0) FROM finance_entries e WHERE e.cafe_id = t.cafe_id AND e.purchase_id = t.id))'),
      returned: f('money', 'Возвращено поставщику', `(SELECT COALESCE(sum(round(b.amount * LEAST(r.quantity, b.quantity) / NULLIF(b.quantity, 0), 2)), 0)
        FROM (SELECT x.ingredient_id, sum(x.quantity) quantity FROM warehouse_documents d JOIN warehouse_document_items x ON x.cafe_id = d.cafe_id AND x.document_id = d.id
          WHERE d.cafe_id = t.cafe_id AND d.source_purchase_id = t.id AND d.kind = 'supplier_return' AND d.status = 'posted' GROUP BY 1) r
        JOIN (SELECT ingredient_id, sum(quantity_base) quantity, sum(total + tax_amount) amount FROM purchase_items WHERE purchase_id = t.id GROUP BY 1) b USING (ingredient_id))`),
      items: f('number', 'Позиций', '(SELECT count(*) FROM purchase_items x WHERE x.purchase_id = t.id)'), warehouse: f('text', 'Склад', 'wh.name'), note: f('text', 'Комментарий', 't.note'),
    },
  },
  purchase_items: {
    title: 'Строки поставок', needs: ['reportPurchases'], about: 'Что именно закупали, по какой цене и у кого. Подходит для истории закупочных цен. Проведённые — status = completed.',
    from: 'purchase_items t JOIN purchases p ON p.id = t.purchase_id JOIN ingredients i ON i.id = t.ingredient_id', cafe: 'p.cafe_id', time: 'COALESCE(p.effective_at, p.stock_posted_at, p.date)',
    link: { label: 'Открыть поставки', href: '?section=warehouse&view=supplies' },
    fields: {
      date: at('Дата', 'COALESCE(p.effective_at, p.stock_posted_at, p.date)'), purchase_number: f('number', '№ поставки', 'p.number'), supplier: f('text', 'Поставщик', 'p.supplier'), status: f('text', 'Статус', 'p.status::text'),
      ingredient: f('text', 'Товар', 'i.name'), category: f('text', 'Категория', 'i.category'), quantity: f('number', 'Кол-во', shown('t.quantity_base')), unit: f('text', 'Ед.', UNIT),
      unit_price: f('money', 'Цена за ед.', perShown('t.unit_price_base')), total: f('money', 'Сумма', 't.total'), tax: f('money', 'НДС', 't.tax_amount'),
    },
  },
  warehouse_documents: {
    title: 'Списания и инвентаризации', needs: ['stockRead'], about: 'Строки складских документов: списания, инвентаризации, перемещения, возвраты поставщику. Проведённые — status = posted.',
    from: 'warehouse_document_items t JOIN warehouse_documents wd ON wd.id = t.document_id AND wd.cafe_id = t.cafe_id JOIN ingredients i ON i.id = t.ingredient_id LEFT JOIN writeoff_reasons wr ON wr.id = wd.writeoff_reason_id LEFT JOIN warehouses wh ON wh.id = wd.warehouse_id',
    cafe: 't.cafe_id', time: 'COALESCE(wd.effective_at, wd.posted_at, wd.created_at)', where: 'wd.deleted_at IS NULL', link: { label: 'Открыть склад', href: '?section=warehouse' },
    fields: {
      date: at('Дата', 'COALESCE(wd.effective_at, wd.posted_at, wd.created_at)'), kind: f('text', 'Документ', 'wd.kind::text', 'inventory — инвентаризация, writeoff — списание, transfer — перемещение, supplier_return — возврат поставщику'),
      status: f('text', 'Статус', 'wd.status::text', 'draft, submitted, posted, reversed'), reason: f('text', 'Причина', `COALESCE(wr.name, CASE wd.reason::text WHEN 'spoilage' THEN 'Порча' WHEN 'expired' THEN 'Истёк срок' WHEN 'damage' THEN 'Повреждение' WHEN 'staff_meal' THEN 'Питание персонала' WHEN 'tasting' THEN 'Дегустация' WHEN 'household' THEN 'Хознужды' WHEN 'other' THEN 'Другое' END)`),
      ingredient: f('text', 'Товар', 'i.name'), expected: f('number', 'По учёту', shown('t.expected')), quantity: f('number', 'Кол-во', shown('t.quantity')), difference: f('number', 'Разница', shown('t.difference')), unit: f('text', 'Ед.', UNIT),
      value: cost(f('money', 'На сумму', `CASE WHEN t.cost_known THEN CASE WHEN wd.kind::text = 'inventory' THEN t.difference ELSE t.quantity END * t.unit_cost END`)),
      warehouse: f('text', 'Склад', 'wh.name'), employee: f('text', 'Кто создал', 'wd.created_by_name'), note: f('text', 'Комментарий', 'wd.note'),
    },
  },
  menu: {
    title: 'Меню', needs: ['catalogRead'], about: 'Все позиции меню: цена, категория, стоп-лист, время готовки.',
    from: 'dishes t LEFT JOIN categories c ON c.id = t.category_id', cafe: 't.cafe_id', where: 't.archived_at IS NULL', link: { label: 'Открыть меню', href: '?section=menu' },
    fields: {
      id: f('text', 'id', 't.id', 'dishId для действий с позицией; пользователю не показывай'),
      name: f('text', 'Название', 't.name'), category: f('text', 'Категория', 'c.name'), price: f('money', 'Цена', 't.price'),
      variants: f('number', 'Размеров', '(SELECT count(*) FROM dish_variants v WHERE v.dish_id = t.id)', 'у размеров свои цены'),
      kind: f('text', 'Тип', `CASE WHEN t.is_set THEN 'сет' WHEN t.catalog_kind = 'goods' THEN 'товар' ELSE 'блюдо' END`), in_stop_list: f('bool', 'В стоп-листе', 'NOT t.is_available'), is_active: f('bool', 'Показывается в меню', 't.is_active'),
      cooking_minutes: f('number', 'Готовка, мин', '(t.cooking_time + t.cooking_time_seconds / 60.0)'), station: f('text', 'Цех', 'COALESCE(t.prep_station, c.prep_station)'),
      has_recipe: f('bool', 'Есть техкарта', 'EXISTS (SELECT 1 FROM recipe_items ri WHERE ri.dish_id = t.id)'), description: f('text', 'Описание', 't.description'), created_at: at('Добавлено', 't.created_at'),
    },
  },
  recipes: {
    title: 'Составы блюд', needs: ['recipeContent'], about: 'Техкарты построчно: какое сырьё и сколько уходит на одну порцию. Количества — в единице unit. Подходит для расчёта потребности в сырье.',
    from: 'recipe_items t JOIN dishes d ON d.id = t.dish_id JOIN ingredients i ON i.id = t.ingredient_id LEFT JOIN dish_variants dv ON dv.id = t.variant_id LEFT JOIN categories c ON c.id = d.category_id', cafe: 'd.cafe_id', where: 'd.archived_at IS NULL',
    link: { label: 'Открыть техкарты', href: '?section=menu&view=recipes' },
    fields: {
      dish: f('text', 'Блюдо', 'd.name'), variant: f('text', 'Вариант', 'dv.name'), category: f('text', 'Категория', 'c.name'), dish_price: f('money', 'Цена блюда', 'd.price'), ingredient: f('text', 'Сырьё', 'i.name'),
      gross: f('number', 'Брутто', shown('t.amount')), net: f('number', 'Нетто', shown('t.net_amount')), unit: f('text', 'Ед.', UNIT), stock: f('number', 'Остаток сырья', shown('i.stock')),
      line_cost: cost(f('money', 'Себестоимость строки', 'CASE WHEN i.valuation_known THEN t.amount * i.avg_cost END')),
    },
  },
  tables: {
    title: 'Столы', needs: ['tablesRead'], about: 'Столы и залы: места и состояние сейчас.',
    from: 'tables t JOIN halls h ON h.id = t.hall_id', cafe: 't.cafe_id', where: 't.is_active AND h.is_active', link: { label: 'Открыть столы', href: '?section=tables' },
    fields: {
      number: f('number', 'Стол', 't.number'), name: f('text', 'Название', 't.name'), hall: f('text', 'Зал', 'h.name'), seats: f('number', 'Мест', 't.seats'), status: f('text', 'Состояние', 't.status::text', 'free — свободен, остальное — занят'),
    },
  },
  reviews: {
    title: 'Отзывы гостей', needs: ['menuRead'], about: 'Отзывы из QR-меню и онлайн-меню с оценкой 1–5.',
    from: 'qr_reviews t', cafe: 't.cafe_id', time: 't.created_at', link: { label: 'Открыть меню', href: '?section=menu' },
    fields: { created_at: at('Дата', 't.created_at'), rating: f('number', 'Оценка', 't.rating'), text: f('text', 'Отзыв', 't.text'), table_number: f('number', 'Стол', 't.table_number'), is_public: f('bool', 'Виден гостям', 't.is_public') },
  },
  delivery_orders: {
    title: 'Доставка Atlas', needs: ['reportOrders'], about: 'Заказы службы доставки Atlas: статус, суммы и сколько минут заняли приём и готовка.',
    from: 'atlas_orders t', cafe: 't.cafe_id', time: 't.placed_at', link: { label: 'Открыть заказы', href: '?section=orders' },
    fields: {
      number: f('text', '№', 't.number'), placed_at: at('Оформлен', 't.placed_at'), status: f('text', 'Статус', 't.status', 'PLACED, CONFIRMED, PREPARING, READY, DELIVERING, COMPLETED, CANCELLED'), fulfillment: f('text', 'Получение', 't.fulfillment', 'DELIVERY, PICKUP'),
      payment_method: f('text', 'Оплата', 't.payment_method', 'CASH, CARD, ONLINE'), subtotal: f('money', 'Блюда', 't.subtotal'), delivery_fee: f('money', 'Доставка', 't.delivery_fee'), total: f('money', 'Итого', 't.total'),
      accept_minutes: f('number', 'Приём, мин', minutes('t.placed_at', 't.accepted_at')), cook_minutes: f('number', 'Готовка, мин', minutes('t.accepted_at', 't.ready_at')), cancel_reason: f('text', 'Причина отмены', 't.cancel_reason'),
    },
  },
} satisfies Record<string, Dataset>;

export type DatasetName = keyof typeof DATASETS;
export const DATASET_NAMES = Object.keys(DATASETS) as DatasetName[];

/** Части времени для группировки: есть у каждого раздела с period. */
const TIME_PARTS: Record<string, { label: string; kind: FieldKind; sql: (local: string) => string }> = {
  day: { label: 'День', kind: 'text', sql: (value) => `to_char(${value}, 'YYYY-MM-DD')` },
  week: { label: 'Неделя с', kind: 'text', sql: (value) => `to_char(date_trunc('week', ${value}), 'YYYY-MM-DD')` },
  month: { label: 'Месяц', kind: 'text', sql: (value) => `to_char(${value}, 'YYYY-MM')` },
  hour: { label: 'Час', kind: 'number', sql: (value) => `extract(hour FROM ${value})` },
  weekday: { label: 'День недели', kind: 'number', sql: (value) => `extract(isodow FROM ${value})` },
};
export const TIME_PART_NAMES = Object.keys(TIME_PARTS);

export const METRIC_OPS = ['count', 'count_distinct', 'sum', 'avg', 'min', 'max', 'median'] as const;
export const FILTER_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'in', 'not_in', 'is_empty', 'not_empty'] as const;

export interface DataQuery {
  dataset: string;
  fields: string[] | null;
  groupBy: string[] | null;
  metrics: { op: string; field: string | null; as: string | null }[] | null;
  filters: { field: string; op: string; values: string[] }[] | null;
  orderBy: { by: string; desc: boolean }[] | null;
  limit: number | null;
}

/** Модель попросила то, чего в описании нет. Текст возвращается модели — она исправляет запрос сама. */
export class DataQueryError extends Error {}

export interface CompiledQuery { sql: Prisma.Sql; columns: AiReportColumn[]; dataset: Dataset; limit: number }

export const MAX_ROWS = 5000;
const NUMERIC: FieldKind[] = ['number', 'money', 'percent'];
const raw = Prisma.raw;
const UPPER = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯҢӨҮё';
const LOWER = 'абвгдеежзийклмнопрстуфхцчшщъыьэюяңөүе';
/** Без учёта регистра и «ё»: «пёпперони» и «Пепперони» — одно и то же. Буквы перечислены: lower() зависит от локали базы. */
const folded = (sql: string) => `translate(lower(${sql}), '${UPPER}', '${LOWER}')`;
const fold = (value: string) => value.toLowerCase().replace(/ё/g, 'е');

export function datasetFor(name: string, can: Record<AiCapability, boolean>): Dataset {
  const dataset = Object.prototype.hasOwnProperty.call(DATASETS, name) ? DATASETS[name as DatasetName] as Dataset : null;
  if (!dataset) throw new DataQueryError(`Раздела «${name}» нет. Есть: ${DATASET_NAMES.join(', ')}.`);
  if (!dataset.needs.every((need) => can[need])) throw new DataQueryError(`Раздел «${dataset.title}» этому пользователю не открыт. Скажи об этом прямо.`);
  return dataset;
}

/** Собирает запрос из описания раздела. range — границы period по времени заведения, [from, to). */
export function compileQuery(query: DataQuery, can: Record<AiCapability, boolean>, cafeId: string, range: { from: string; toExclusive: string } | null): CompiledQuery {
  const dataset = datasetFor(query.dataset, can);
  const field = (name: string): { sql: string; kind: FieldKind; label: string } => {
    const known = Object.prototype.hasOwnProperty.call(dataset.fields, name) ? dataset.fields[name] : null;
    if (known) {
      if (known.cost && !can.costsRead) throw new DataQueryError(`Поле «${known.label}» этому пользователю не открыто: нет права видеть себестоимость.`);
      return known;
    }
    const part = Object.prototype.hasOwnProperty.call(TIME_PARTS, name) ? TIME_PARTS[name] : null;
    if (part && dataset.time) return { sql: part.sql(local(dataset.time)), kind: part.kind, label: part.label };
    throw new DataQueryError(`В разделе ${query.dataset} нет поля «${name}». Поля: ${Object.keys(dataset.fields).join(', ')}${dataset.time ? `, ${TIME_PART_NAMES.join(', ')}` : ''}.`);
  };
  const output = (sql: string, kind: FieldKind) => NUMERIC.includes(kind) ? `round((${sql})::numeric, ${kind === 'money' ? 2 : 3})::float8` : kind === 'bool' ? `(${sql})::bool` : `(${sql})::text`;

  const select: { key: string; sql: string; kind: FieldKind; label: string }[] = [];
  const add = (key: string, sql: string, kind: FieldKind, label: string) => {
    if (select.some((item) => item.key === key)) throw new DataQueryError(`Колонка «${key}» указана дважды.`);
    select.push({ key, sql, kind, label });
  };
  const groupBy = query.groupBy ?? [];
  const metrics = query.metrics ?? [];
  const grouped = groupBy.length > 0 || metrics.length > 0;
  if (groupBy.length > 5 || metrics.length > 12) throw new DataQueryError('Слишком много колонок: до 5 группировок и 12 показателей.');
  if (grouped) {
    for (const name of groupBy) { const item = field(name); add(name, output(item.sql, item.kind), item.kind, item.label); }
    for (const metric of metrics.length ? metrics : [{ op: 'count', field: null, as: 'count' }]) {
      if (!(METRIC_OPS as readonly string[]).includes(metric.op)) throw new DataQueryError(`Показателя «${metric.op}» нет.`);
      const key = metric.as && /^[a-z][a-z0-9_]{0,30}$/.test(metric.as) ? metric.as : metric.field ? `${metric.op}_${metric.field}` : metric.op;
      if (metric.op === 'count') { add(key, 'count(*)::float8', 'number', 'Количество'); continue; }
      if (!metric.field) throw new DataQueryError(`Для ${metric.op} укажи field.`);
      const item = field(metric.field);
      if (metric.op === 'count_distinct') { add(key, `count(DISTINCT ${item.sql})::float8`, 'number', `${item.label}: разных`); continue; }
      const numeric = NUMERIC.includes(item.kind);
      if (!numeric && (metric.op !== 'min' && metric.op !== 'max' || item.kind === 'bool')) throw new DataQueryError(`${metric.op} считается только по числам, а «${metric.field}» — не число.`);
      const sql = metric.op === 'median' ? `percentile_cont(0.5) WITHIN GROUP (ORDER BY (${item.sql})::float8)` : `${metric.op}(${item.sql})`;
      const prefix = { sum: '', avg: 'Среднее: ', min: 'Минимум: ', max: 'Максимум: ', median: 'Медиана: ' }[metric.op as 'sum'];
      add(key, output(sql, item.kind), item.kind, `${prefix}${item.label}`);
    }
  } else {
    const names = query.fields?.length ? query.fields : Object.keys(dataset.fields).filter((name) => can.costsRead || !dataset.fields[name].cost).slice(0, 12);
    if (names.length > 20) throw new DataQueryError('Не больше 20 полей за один запрос.');
    for (const name of names) { const item = field(name); add(name, output(item.sql, item.kind), item.kind, item.label); }
  }

  const conditions: Prisma.Sql[] = [Prisma.sql`${raw(dataset.cafe)} = ${cafeId}`];
  if (dataset.where) conditions.push(raw(`(${dataset.where})`));
  if (range && dataset.time) {
    conditions.push(Prisma.sql`${raw(local(dataset.time))} >= ${range.from}::timestamp AND ${raw(local(dataset.time))} < ${range.toExclusive}::timestamp`);
  }
  for (const filter of (query.filters ?? []).slice(0, 12)) {
    const item = field(filter.field);
    if (!(FILTER_OPS as readonly string[]).includes(filter.op)) throw new DataQueryError(`Условия «${filter.op}» нет.`);
    if (filter.op === 'is_empty') { conditions.push(raw(`((${item.sql}) IS NULL${NUMERIC.includes(item.kind) || item.kind === 'bool' ? '' : ` OR (${item.sql})::text = ''`})`)); continue; }
    if (filter.op === 'not_empty') { conditions.push(raw(`((${item.sql}) IS NOT NULL${NUMERIC.includes(item.kind) || item.kind === 'bool' ? '' : ` AND (${item.sql})::text <> ''`})`)); continue; }
    const values = (filter.values ?? []).map((value) => String(value)).slice(0, 100);
    if (!values.length) throw new DataQueryError(`Для условия по «${filter.field}» нужно значение.`);
    if (item.kind === 'bool') {
      const wanted = /^(true|1|да)$/i.test(values[0]);
      conditions.push(raw(`COALESCE((${item.sql})::bool, false) = ${wanted === (filter.op !== 'ne') ? 'true' : 'false'}`));
      continue;
    }
    const numeric = NUMERIC.includes(item.kind);
    const left = raw(numeric ? `(${item.sql})::float8` : item.kind === 'datetime' ? `left(${item.sql}, ${Math.min(16, values[0].length)})` : folded(`(${item.sql})::text`));
    const params = numeric ? values.map((value) => { const number = Number(value.replace(',', '.')); if (!Number.isFinite(number)) throw new DataQueryError(`«${value}» — не число, а поле «${filter.field}» числовое.`); return number; })
      : item.kind === 'datetime' ? values : values.map(fold);
    const cast = raw(numeric ? '::float8' : '::text');
    if (filter.op === 'in' || filter.op === 'eq' && params.length > 1) conditions.push(Prisma.sql`${left} IN (${Prisma.join(params.map((value) => Prisma.sql`${value}${cast}`))})`);
    else if (filter.op === 'not_in' || filter.op === 'ne') conditions.push(Prisma.sql`(${left} IS NULL OR ${left} NOT IN (${Prisma.join(params.map((value) => Prisma.sql`${value}${cast}`))}))`);
    else if (filter.op === 'contains') {
      if (numeric) throw new DataQueryError('contains работает только с текстом.');
      conditions.push(Prisma.sql`(${Prisma.join(params.map((value) => Prisma.sql`position(${value}::text in ${left}) > 0`), ' OR ')})`);
    } else {
      const sign = raw({ eq: '=', gt: '>', gte: '>=', lt: '<', lte: '<=' }[filter.op as 'eq']);
      conditions.push(Prisma.sql`${left} ${sign} ${params[0]}${cast}`);
    }
  }

  const limit = Math.min(MAX_ROWS, Math.max(1, Math.round(query.limit ?? MAX_ROWS)));
  const sort = (query.orderBy ?? []).slice(0, 4).map(({ by, desc }) => {
    if (!select.some((item) => item.key === by)) throw new DataQueryError(`Сортировать можно только по колонке результата: ${select.map((item) => item.key).join(', ')}.`);
    return `"${by}" ${desc ? 'DESC' : 'ASC'} NULLS LAST`;
  });
  // Без сортировки строки идут от новых к старым: предел строк иначе отрезал бы случайные.
  if (!sort.length && !grouped && dataset.time) sort.push('"__at" DESC');
  if (!sort.length && grouped) sort.push(`"${select[0].key}" ASC NULLS LAST`);
  const columns = select.map((item) => `${item.sql} AS "${item.key}"`).join(', ');
  const hidden = !grouped && dataset.time ? `, ${dataset.time} AS "__at"` : '';
  const group = grouped && groupBy.length ? ` GROUP BY ${groupBy.map((_, index) => index + 1).join(', ')}` : '';
  const sql = Prisma.sql`SELECT *, (count(*) OVER ())::float8 AS "__total" FROM (SELECT ${raw(columns + hidden)} FROM ${raw(dataset.from)} WHERE ${Prisma.join(conditions, ' AND ')}${raw(group)}) q${raw(sort.length ? ` ORDER BY ${sort.join(', ')}` : '')} LIMIT ${limit}`;
  return {
    sql, dataset, limit,
    columns: select.map(({ key, kind, label }) => ({ key, label, kind: kind === 'money' || kind === 'number' || kind === 'percent' ? kind : 'text' })),
  };
}

/** Описание разделов для модели — только тех, что открыты пользователю. */
export function describeDatasets(can: Record<AiCapability, boolean>): string {
  return DATASET_NAMES.flatMap((name) => {
    const dataset = DATASETS[name] as Dataset;
    if (!dataset.needs.every((need) => can[need])) return [];
    const fields = Object.entries(dataset.fields).filter(([, item]) => can.costsRead || !item.cost)
      .map(([key, item]) => `${key} (${item.label}${item.kind === 'text' ? '' : `, ${item.kind}`}${item.note ? `: ${item.note}` : ''})`);
    return [`${name} — ${dataset.title}. ${dataset.about}${dataset.time ? '' : ' Текущее состояние: period = null.'} Поля: ${fields.join('; ')}.`];
  }).join('\n');
}

export const openDatasets = (can: Record<AiCapability, boolean>) => DATASET_NAMES.filter((name) => (DATASETS[name] as Dataset).needs.every((need) => can[need]));
