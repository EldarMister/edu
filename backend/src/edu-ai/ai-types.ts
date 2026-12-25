import type { UnitCode } from '../warehouse/units';

export type ProposalKind = 'menu_item' | 'recipe_change' | 'stock_item' | 'invoice' | 'action' | BatchKind | 'recipe_batch';
/** Предложения со многими строками: каждую можно поправить или снять с неё отметку. */
export type BatchKind = 'menu_import' | 'menu_bulk' | 'finance_batch';
/**
 * Карточки, которых не было в первой версии чата. Приложение прежней версии их не нарисует, поэтому сервер предлагает их,
 * только если приложение само сообщило, что умеет (поле cards в сообщении).
 */
export const NEW_CARDS = ['menu_import', 'menu_bulk', 'recipe_batch', 'finance_batch'] as const;
export type AiCard = typeof NEW_CARDS[number];
export type ProposalStatus = 'pending' | 'applying' | 'applied' | 'cancelled';

/** Ссылка на экран EDU POS: строка запроса админки (?section=…), интерфейс сам добавляет /owner или /admin. */
export interface AiLink { label: string; href: string }

/** Строка состава в предложении. Новая карточка ингредиента создаётся отдельным пунктом при подтверждении. */
export interface CompositionRow {
  key: string;
  ingredientId: string | null;
  name: string;
  isNew: boolean;
  /** Единица учёта новой карточки. */
  newUnit?: UnitCode;
  gross: number;
  /** null — нетто считает EDU POS по обработке ингредиента. */
  net: number | null;
  unit: UnitCode;
  /** Замена ингредиента: склад списания и нормы размеров переходят от прежней строки к новой. variantAmounts — в единице unit. */
  carry?: { unit: UnitCode; warehouseId: string | null; fromCommonWarehouse: boolean; variantAmounts: Record<string, number> };
}

export interface MenuItemPayload {
  kind: 'dish' | 'goods';
  name: string;
  categoryId: string | null;
  price: number | null;
  description: string;
  items: CompositionRow[];
  outputQuantity: number | null;
  outputUnit: UnitCode | null;
  instructions: string;
  /** Нормы и цены предложил помощник, а не пользователь. */
  estimated: boolean;
}

export interface RecipeChangePayload {
  dishId: string;
  /** Весь новый состав техкарты. */
  items: CompositionRow[];
  outputQuantity: number | null;
  outputUnit: UnitCode | null;
  /** null — технология не меняется. */
  instructions: string | null;
  estimated: boolean;
  /** Ключи строк, которые предложил или изменил помощник: в превью помечаются «проверьте». */
  touched: string[];
}

export interface StockItemPayload {
  /** package — фасовка (закупочная единица: мешок, ящик); packaging — упаковка для заказов (контейнер, пакет), учитывается в штуках. */
  kind: 'ingredient' | 'package' | 'packaging' | 'preparation';
  name: string;
  unit: UnitCode;
  category: string;
  packageQuantity: number | null;
  /** Только упаковка: сколько гость платит за штуку. null — бесплатная. */
  chargePrice?: number | null;
  items: CompositionRow[];
  outputQuantity: number | null;
  outputUnit: UnitCode | null;
  instructions: string;
  estimated: boolean;
}

/** Строка накладной в предложении. Числа — как в форме поставки; null — не прочитано, вводит пользователь. */
export interface InvoiceRow {
  key: string;
  /** Название так, как оно напечатано в накладной. */
  sourceName: string;
  ingredientId: string | null;
  /** Варианты карточек склада, если совпадение неоднозначное. */
  candidates: { id: string; name: string }[];
  /** auto — штатное сопоставление; ai — предложила модель (нужно проверить); user — выбрал пользователь. */
  matchSource: 'auto' | 'ai' | 'user' | null;
  quantity: number | null;
  /** g | kg | ml | l | pcs или package:<id фасовки>. */
  unit: string;
  price: number | null;
  total: number | null;
  taxRate: number | null;
  /** Откуда строка: страница документа и исходный текст для спорных строк. */
  page: number | null;
  sourceText: string;
  /** Чем прочитана строка: штатным распознаванием или резервной моделью. */
  readBy: 'ocr' | 'fallback';
  /** Поля, которые нужно проверить вручную, и почему. */
  review: { field: 'name' | 'quantity' | 'unit' | 'price' | 'total' | 'match'; reason: string }[];
}

export interface InvoicePayload {
  attachmentIds: string[];
  fileNames: string[];
  supplierName: string;
  supplierId: string | null;
  number: string;
  /** ГГГГ-ММ-ДД или пусто. */
  date: string;
  warehouseId: string | null;
  rows: InvoiceRow[];
  /** Итог, напечатанный в документе. */
  total: number | null;
  discount: number | null;
  /** Замечания распознавания ко всему документу. */
  issues: { code: string; severity: 'critical' | 'warning'; message: string }[];
  warnings: string[];
  method: string;
  /** Какие страницы читала резервная модель и почему. */
  fallback: { page: number; reason: string }[];
}

/** Действие с простой формой: изменить позицию меню, категория, поставщик, акция, доход или расход, списание, стол. */
export type ActionName = 'dish_update' | 'dish_delete' | 'category_save' | 'supplier_create' | 'promotion_create' | 'finance_entry' | 'stock_writeoff' | 'table_create';
export type ActionValue = string | number | boolean | null;
export interface ActionPayload { action: ActionName; values: Record<string, ActionValue> }
/** Поле формы действия. static — только текст; was — прежнее значение, если поле меняется. */
export interface ActionField {
  key: string; label: string; type: 'text' | 'textarea' | 'number' | 'select' | 'date' | 'toggle' | 'static';
  options?: { value: string; label: string }[]; unit?: string; hint?: string; text?: string; was?: string;
}

// ---------- Меню целиком: по фото, PDF, таблице или тексту ----------

export interface MenuImportVariant { key: string; name: string; price: number | null }
/** Позиция прочитанного меню. Что с ней будет — создать, обновить цену или ничего — решает сервер по текущему меню. */
export interface MenuImportRow {
  key: string;
  categoryKey: string;
  include: boolean;
  /** goods — готовый товар со своим складским остатком. По умолчанию dish: его можно продавать сразу. */
  type: 'dish' | 'goods';
  name: string;
  description: string;
  /** null вместе с пустыми variants — цену не прочитали. */
  price: number | null;
  variants: MenuImportVariant[];
  page: number | null;
  /** Прочитано неуверенно: поле нужно сверить с меню. */
  unclear: boolean;
}
/** categoryId = null — новая категория: будет создана при подтверждении. station — цех новой категории. */
export interface MenuImportCategory { key: string; name: string; categoryId: string | null; station: string | null }
export interface MenuImportPayload {
  source: 'file' | 'text';
  attachmentIds: string[];
  fileNames: string[];
  pages: number;
  unreadPages: number[];
  categories: MenuImportCategory[];
  rows: MenuImportRow[];
  warnings: string[];
}

// ---------- Массовое изменение меню ----------

/** null — поле не меняется. */
export interface MenuBulkRow {
  key: string;
  dishId: string;
  include: boolean;
  name: string | null;
  price: number | null;
  /** Новые цены размеров; размеров, которых тут нет, изменение не касается. */
  variants: { id: string; price: number | null }[];
  description: string | null;
  categoryId: string | null;
  inStopList: boolean | null;
  hidden: boolean | null;
}
export interface MenuBulkPayload { summary: string; rows: MenuBulkRow[]; estimated: boolean }

// ---------- Несколько техкарт сразу ----------

export interface RecipeBatchEntry {
  key: string;
  include: boolean;
  /** Уже записана: при повторном подтверждении пропускается. */
  saved: boolean;
  recipe: RecipeChangePayload;
}
export interface RecipeBatchPayload { mode: 'create' | 'swap'; summary: string; entries: RecipeBatchEntry[]; estimated: boolean; notes: string[] }

// ---------- Несколько финансовых операций ----------

export interface FinanceBatchRow {
  /** UUID: он же ключ операции, поэтому повторное подтверждение ничего не задвоит. */
  key: string;
  include: boolean;
  kind: 'income' | 'expense';
  amount: number | null;
  /** ГГГГ-ММ-ДД. */
  date: string | null;
  categoryId: string | null;
  note: string;
}
export interface FinanceBatchPayload { accountId: string | null; rows: FinanceBatchRow[]; fileNames: string[] }

export type BatchPayload = MenuImportPayload | MenuBulkPayload | FinanceBatchPayload;
export type ProposalPayload = MenuItemPayload | RecipeChangePayload | StockItemPayload | InvoicePayload | ActionPayload | BatchPayload | RecipeBatchPayload;

/** Блоки ответа помощника, которые интерфейс рисует под текстом. */
export type AiBlock =
  | { type: 'choices'; options: string[] }
  | { type: 'proposal'; proposalId: string }
  | { type: 'report'; report: AiReportView }
  | { type: 'attachments'; files: { id: string; name: string; size: number; mime: string }[] }
  /** Что помощник запомнил или забыл по просьбе пользователя. */
  | { type: 'memory'; action: 'saved' | 'removed'; text: string }
  /** Что модель нашла за этот ход (id и названия): возвращается ей в следующих ходах, пользователю не показывается. */
  | { type: 'context'; text: string }
  /** Чем приготовлен ответ: режим и модель. В интерфейс уходит полем meta, а не блоком. */
  | { type: 'meta'; mode: 'fast' | 'smart' | 'deep'; auto: boolean; model: string };

export interface AiReportColumn { key: string; label: string; kind: 'text' | 'money' | 'number' | 'percent' | 'date' }
export interface AiReportView {
  kind: string;
  title: string;
  /** Период в словах и точные границы по времени заведения. */
  period: string | null;
  filters: string[];
  currency: string;
  timezone: string;
  columns: AiReportColumn[];
  rows: Record<string, string | number | null>[];
  totals: { label: string; value: string | number | null; kind: AiReportColumn['kind'] }[];
  /** Сколько строк всего, если показана только часть. */
  totalRows: number;
  /** Данные, которых нет (это не ноль): например, блюда без известной себестоимости. */
  gaps: string[];
  link: AiLink;
  /** График над таблицей: подписи из колонки x, значения из колонки y. */
  chart?: { type: 'bar' | 'line'; x: string; y: string };
}
