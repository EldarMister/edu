export type Role = 'WAITER' | 'KITCHEN' | 'BAR' | 'ADMIN' | 'OWNER';

/** Направление приготовления/выдачи позиции. `none` — без отправки (официант забирает сам). */
export type PrepStation = string;

export type SectionKey =
  | 'statistics'
  | 'finance'
  | 'orders'
  | 'tables'
  | 'menu'
  | 'marketing'
  | 'warehouse'
  | 'staff'
  | 'journal'
  | 'checks'
  | 'settings';

export type ActionKey =
  | 'editMenu'
  | 'refundChecks'
  | 'exportReports'
  | 'closeShift'
  | 'financeCashShifts'
  | 'createDeliveryOrders'
  | 'viewAllOrders'
  | 'tillCancel'
  | 'tillEdit'
  | 'tillRefunds'
  | 'acceptOrderPayments'
  | 'printReceipts'
  | 'requestReceiptPrints'
  | 'manageStaff'
  | 'editPermissions'
  | 'warehouseReceive'
  | 'warehouseTransfer'
  | 'warehouseWriteoff'
  | 'warehouseCount'
  | 'warehouseApprove'
  | 'warehouseRecipes'
  | 'warehouseProduce'
  | 'warehouseCosts'
  | 'warehouseReports'
  | 'warehouseSettings';

export type OwnerOperations = Record<'refunds' | 'cancelOrders' | 'cancelItems' | 'printRequests', boolean>;

/** Parts of the administration panel a cashier may open from the terminal, each at its own level (mirror of the backend). */
export type OfficeKey = 'cashShifts' | 'transactions' | 'supplies' | 'warehouse' | 'menu' | 'tables' | 'staff' | 'shifts' | 'statistics' | 'journal';
export type OfficeLevel = 'view' | 'full';
export type OfficeAccess = Partial<Record<OfficeKey, OfficeLevel>>;

export interface EmployeePermissions {
  office?: OfficeAccess;
  terminalAccess?: boolean;
  adminAccess?: boolean;
  /** A cashier's position: its employees open a locked register with a PIN. */
  cashier?: boolean;
  workShiftRequired?: boolean;
  /** How the position starts a work shift; absent — as the cafe's common setting says (mirror of the backend). */
  workShiftStart?: 'self' | 'approval';
  sections: Record<SectionKey, boolean>;
  actions: Record<ActionKey, boolean>;
  readOnlySections?: SectionKey[];
  ownerOperations?: OwnerOperations;
}

export interface AuthUser {
  access?: { terminal: boolean; admin: boolean; production: 'kitchen' | 'bar' | null; office?: boolean };
  prepStation?: string | null;
  positionId?: string | null;
  positionName?: string | null;
  id: string;
  name: string;
  phone: string;
  role: Role;
  /** Итоговые права доступа (приходят с бэкенда). Может отсутствовать у старых сессий. */
  permissions?: EmployeePermissions;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export type TableStatus =
  | 'free'
  | 'occupied'
  | 'sent_to_kitchen'
  | 'accepted'
  | 'cooking'
  | 'ready'
  | 'served'
  | 'waiting_payment'
  | 'paid';

export interface TableItem {
  id: string;
  number: number;
  name?: string | null;
  seats: number;
  status: TableStatus;
  hallId: string;
  /** Официант, занимающий стол (активный заказ), либо null — для блокировки чужого стола. */
  occupiedBy?: { id: string; name: string } | null;
}

export interface FloorPlanTable {
  tableId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: 'rectangle' | 'round';
  label?: string;
  /** The table on the register's own, landscape plan (48 × 27 cells). Without it the phone plan is stretched. */
  wide?: { x: number; y: number; width: number; height: number };
}

export interface Hall {
  id: string;
  name: string;
  tables: TableItem[];
  floorPlan?: FloorPlanTable[] | null;
  useFloorPlan?: boolean | null;
}

export interface Category {
  id: string;
  name: string;
  pathLabel?: string;
  imageUrl?: string | null;
  ancestorIds?: string[];
  sortOrder: number;
  prepStation?: PrepStation;
}

export type DiscountType = 'none' | 'percent' | 'fixed';

export interface DishVariant {
  id: string;
  name: string;
  price: string;
  sortOrder: number;
  stock?: number;
  minStock?: number;
  unit?: string;
}

export interface Dish {
  hasModifiers?: boolean;
  allowIngredientExclusions?: boolean;
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string; // Decimal приходит строкой
  imageUrl: string | null;
  discountType: DiscountType;
  discountValue: string;
  isAvailable: boolean;
  trackInventory?: boolean;
  stock?: number;
  minStock?: number;
  unit?: string;
  /** null/undefined = брать направление из категории. */
  prepStation?: PrepStation | null;
  /** true — это сет (состав в setComponents). */
  isSet?: boolean;
  /** Открывать визуальный выбор веса в граммах. */
  isWeighted?: boolean;
  /** Система автопересчёта: граммы/килограммы либо миллилитры/литры. */
  weightedMeasure?: 'weight' | 'volume';
  /** За сколько граммов/миллилитров указана базовая цена. */
  weightedPriceBase?: number;
  setComponents?: SetComponentDef[];
  variants: DishVariant[];
}

/** Блюдо в составе сета (из меню). */
export interface SetComponentDef {
  id: string;
  quantity: number;
  removable: boolean;
  replaceable: boolean;
  /** Вариант блюда состава (например, «1 л»), если выбран. */
  dishVariantId?: string | null;
  dish: { id: string; name: string; price: string };
  dishVariant?: { id: string; name: string; price: string } | null;
}

export type SetComponentAction = 'default' | 'removed' | 'replaced';

/** Состав сета в позиции заказа (для корзины/кухни). */
export interface OrderSetComponent {
  id: string;
  action: SetComponentAction;
  /** Кухня отмечает каждое блюдо состава сета отдельно. */
  status: OrderItemStatus;
  rejectReason?: string | null;
  originalDishId: string | null;
  originalNameSnapshot: string;
  /** Снимок названия варианта блюда состава (например, «1 л»). */
  originalVariantNameSnapshot?: string | null;
  finalDishId: string | null;
  finalVariantId?: string | null;
  finalVariantNameSnapshot?: string | null;
  finalNameSnapshot: string | null;
  quantity: number;
}

export type OrderStatus =
  | 'draft'
  | 'sent_to_kitchen'
  | 'accepted_by_kitchen'
  | 'cooking'
  | 'ready'
  | 'picked_up'
  | 'served'
  | 'waiting_payment'
  | 'paid'
  | 'rejected'
  | 'partially_rejected'
  | 'cancelled';

export type OrderItemStatus =
  | 'new'
  | 'accepted'
  | 'cooking'
  | 'ready'
  | 'rejected'
  | 'served'
  | 'cancelled';

export type PaymentMethod = 'qr' | 'cash' | 'card' | 'mixed';
export type PaymentStatus = 'pending' | 'paid' | 'refunded' | 'cancelled';
export type PaymentSource = 'normal' | 'split';
export type RejectionDecision = 'pending' | 'removed' | 'replaced';

export type WaiterShiftStatus = 'active' | 'closed';

export interface WaiterShift {
  id: string;
  waiterId: string;
  startedAt: string;
  endedAt: string | null;
  status: WaiterShiftStatus;
  createdAt: string;
  updatedAt: string;
  stats?: {
    ordersCount: number;
    totalAmount: string;
    activeOrdersCount: number;
    /** Only in the reply to closing a shift: what it earned at the employee's rates, without the monthly salary; null without rates. */
    earnings?: string | null;
  };
}

export interface OrderItem {
  /** Only in the station feed: when the dish arrived and when its cooking started. */
  createdAt?: string | null;
  cookingStartedAt?: string | null;
  modifierSelections?: MenuModifierSelection[];
  excludedIngredientIds?: string[];
  excludedIngredientNames?: string[];
  id: string;
  /** null — блюдо удалено из меню; позиция остаётся в истории по снимкам. */
  dishId: string | null;
  dishVariantId: string | null;
  dishNameSnapshot: string;
  dishVariantNameSnapshot: string | null;
  weightGrams?: number | null;
  priceSnapshot: string;
  quantity: number;
  refundedQuantity?: number;
  discountAmount: string;
  finalPrice: string;
  status: OrderItemStatus;
  prepStation: PrepStation;
  comment: string | null;
  /** «С собой» (навынос) — кухне нужно упаковать позицию. */
  takeaway?: boolean;
  /** «Упаковано» — гость забирает остаток блюда с собой. */
  packed?: boolean;
  /** Гостевая система: номер гостя стола; null — без гостей. */
  guestNumber?: number | null;
  rejectReason: string | null;
  rejectionDecision?: RejectionDecision | null;
  replacementForItemId?: string | null;
  setComponents?: OrderSetComponent[];
}

export interface Order {
  taxes?: ReceiptTax[];
  stationHistoryAt?: string;
  id: string;
  splitFromOrderId?: string | null;
  orderNumber: string;
  status: OrderStatus;
  totalAmount: string;
  discountAmount: string;
  /** The promotion applied at payment, as it was then; its amount is part of discountAmount. */
  promotionName?: string | null;
  promotionAmount?: string;
  /** ordo +: the guest's discount and the bonuses the check was paid with; both are part of discountAmount. */
  loyaltyDiscount?: string;
  loyaltySpent?: string;
  serviceChargeAmount: string;
  deliveryFee?: string;
  packagingFee?: string;
  packagingCharges?: PackagingCharge[] | null;
  roundOrderTotal?: boolean;
  roundingAmount?: string;
  finalAmount: string;
  refundedAmount?: string;
  paymentStatus?: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  comment: string | null;
  requiresWaiterDecision: boolean;
  createdAt: string;
  updatedAt?: string;
  closedAt?: string | null;
  table: TableItem & { hall?: { name: string } };
  waiter: { id: string; name: string } | null;
  source?: 'pos' | 'qr' | 'delivery' | 'pickup';
  orderSourceId?: string | null;
  orderSourceNameSnapshot?: string | null;
  externalOrderId?: string | null;
  /** Заказ оплачивается в Atlas: online — клиент уже заплатил, courier — платит курьеру. Касса его не оплачивает. */
  externalPayment?: 'online' | 'courier' | null;
  deliveryCustomerName?: string | null;
  deliveryCustomerPhone?: string | null;
  deliveryAddress?: string | null;
  pickupTime?: string | null;
  items: OrderItem[];
  /** Разбивка по способам оплаты. Имя кассира доступно в деталях заказа. */
  payments?: { method: PaymentMethod; amount: string; source?: PaymentSource; cashier?: { name: string } }[];
  // ККМ / фискализация (null = ККМ выключена или чек ещё не пробит).
  fiscalReceiptNumber?: string | null;
  fiscalSign?: string | null;
  fiscalQrCode?: string | null;
  fiscalError?: string | null;
  fiscalizedAt?: string | null;
}

export type MenuTaxType = 'vat' | 'turnover';

export interface MenuTax {
  id: string;
  name: string;
  rate: string | number;
  type: MenuTaxType;
}

export interface ReceiptTax extends MenuTax {
  salesAmount: string;
  amount: string;
}

export type ReceiptLanguage = 'ru' | 'ky';

export interface ReceiptPrintSettings {
  receiptLanguage: ReceiptLanguage;
  receiptPrintCafeName: boolean;
  receiptPrintAddress: boolean;
  receiptPrintPhone: boolean;
}

export interface Receipt extends Partial<ReceiptPrintSettings> {
  receiptPrintComment?: boolean;
  receiptPrintTaxTotals?: boolean;
  comment?: string | null;
  taxes?: ReceiptTax[];
  receiptLogoData?: string | null;
  cafeName: string;
  address?: string;
  phone?: string;
  phone2?: string;
  instagram?: string | null;
  website?: string | null;
  orderNumber: string;
  tableNumber: number;
  source?: Order['source'];
  waiter: string;
  date: string;
  items: {
    dishNameSnapshot: string;
    dishVariantNameSnapshot?: string | null;
    quantity: number;
    priceSnapshot: string;
    finalPrice: string;
    /** Гостевая система: гость стола; блюда в чеке идут по гостям. */
    guestNumber?: number | null;
    /** Платные модификаторы одной порции: из них сложилась цена блюда. */
    modifiers?: { name: string; quantity: number; amount: string }[];
  }[];
  totalAmount: string;
  discountAmount: string;
  promotionName?: string | null;
  promotionAmount?: string;
  loyaltyDiscount?: string;
  loyaltySpent?: string;
  /** ordo +: the guest of the check; null — paid without one. */
  loyalty?: { client: string; earned: string } | null;
  serviceChargeAmount: string;
  deliveryFee?: string;
  packagingFee?: string;
  packagingCharges?: PackagingCharge[] | null;
  roundingAmount?: string;
  finalAmount: string;
  paymentMethod: PaymentMethod | null;
  /** Разбивка по способам оплаты. */
  payments?: { method: PaymentMethod; amount: string; source?: PaymentSource }[];
  thanks: string;
}

export type ReceiptPrintStatus = 'pending' | 'approved' | 'rejected' | 'printed';

/** Тип печати: обычный (финальный) чек или счёт. */
export type ReceiptPrintType = 'receipt' | 'preliminary';

/** Запрос официанта на печать чека: его печатает касса, сама или руками кассира. */
export interface ReceiptPrintRequest {
  id: string;
  source?: 'request' | 'order';
  priority?: boolean;
  orderId: string;
  orderNumber: string;
  tableNumber: number;
  orderSource?: Order['source'];
  type: ReceiptPrintType;
  waiterId: string;
  waiterName: string;
  amount: string;
  status: ReceiptPrintStatus | null;
  /** The employee who took the request. */
  decidedById?: string | null;
  createdAt: string;
  decidedAt?: string | null;
  voice?: { text?: string | null } | null;
}

export interface AdministratorCall {
  orderId: string;
  orderNumber: string;
  hallName: string;
  tableNumber: number;
  waiterId: string;
  waiterName: string;
  createdAt: string;
  message: string;
  voice?: { text?: string | null } | null;
}

/** Локальная позиция корзины (до отправки на кухню). */
/** Компонент сета в корзине (с применённым изменением). */
export interface CartSetComponent {
  componentId: string;
  originalDishId: string;
  /** Вариант оригинального блюда состава (например, «1 л»), если задан. */
  originalVariantId?: string;
  originalName: string;
  originalPrice: string;
  quantity: number;
  removable: boolean;
  replaceable: boolean;
  action: SetComponentAction;
  finalDishId?: string;
  finalVariantId?: string;
  finalName?: string;
  finalPrice?: string;
}

export interface CartLine {
  repeatUnavailable?: boolean;
  recordedPrice?: { quantity: number; baseUnit: number; finalAmount: number; discountAmount?: number; configuration: string };
  modifierSelections?: MenuModifierSelection[];
  excludedIngredientIds?: string[];
  excludedIngredientNames?: string[];
  orderItemId?: string;
  editAllowed?: boolean;
  cancelAllowed?: boolean;
  restrictionReason?: string;
  dish: Dish;
  variant?: DishVariant;
  /** Выбранный вес весового блюда; цена линии остаётся ценой блюда. */
  weightGrams?: number;
  quantity: number;
  comment?: string;
  /** «С собой» (навынос) для этой позиции. */
  takeaway?: boolean;
  /** Гостевая система на кассе: гость стола, которому принадлежит блюдо. */
  guestNumber?: number;
  /** Для сетов: уникальный id линии (сеты не сливаются) и изменённый состав. */
  lineId?: string;
  set?: { components: CartSetComponent[] };
}

export type NotificationType = 'info' | 'success' | 'error' | 'danger';

export interface AppNotification {
  id: string;
  message: string;
  type?: NotificationType;
  orderId?: string;
  orderNumber?: string;
  at: string;
  /** Сколько мс держать тост на экране (по умолчанию — по типу). */
  durationMs?: number;
  /** Кнопка в тосте: «Вернуть» для действия, которое только что выполнено и ещё обратимо. */
  action?: { label: string; run: () => void };
}

export interface MenuModifierSelection { optionId: string; quantity: number; name: string; price: string | number; replacesIngredientName?: string; }

/** Платная упаковка в чеке («Включать в цену»). */
export interface PackagingCharge { ingredientId?: string; name: string; quantity: string | number; price: string | number; amount: string | number }
