import type { UnitCode } from '../warehouse/units';

export type ProposalKind = 'menu_item' | 'recipe_change' | 'stock_item' | 'invoice' | 'action';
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

export type ProposalPayload = MenuItemPayload | RecipeChangePayload | StockItemPayload | InvoicePayload | ActionPayload;

/** Блоки ответа помощника, которые интерфейс рисует под текстом. */
export type AiBlock =
  | { type: 'choices'; options: string[] }
  | { type: 'proposal'; proposalId: string }
  | { type: 'report'; report: AiReportView }
  | { type: 'attachments'; files: { id: string; name: string; size: number; mime: string }[] }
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
