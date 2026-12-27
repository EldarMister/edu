/**
 * DTO-типы, совместимые с backend EDU POS (зеркало frontend/src/types).
 * Согласно ТЗ §22: временно держим типы в mobile, следим за совместимостью с backend.
 */
export type Role = 'WAITER' | 'KITCHEN' | 'BAR' | 'ADMIN' | 'OWNER';

/** Направление приготовления/выдачи позиции. `none` — без отправки (официант забирает сам). */
export type PrepStation = string;

export interface PrepStationEntry {
  id: PrepStation;
  name: string;
  isActive: boolean;
  isBuiltIn: boolean;
}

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
  | 'paymentReconciliation'
  | 'checks'
  | 'settings';

export type ActionKey =
  | 'editMenu'
  | 'refundChecks'
  | 'exportReports'
  | 'closeShift'
  | 'financeCashShifts'
  | 'acceptOrderPayments'
  | 'printReceipts'
  | 'requestReceiptPrints'
  | 'createDeliveryOrders'
  | 'viewAllOrders'
  | 'tillCancel'
  | 'tillEdit'
  | 'tillRefunds'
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

/** Parts of the administration panel a cashier may open from the register, each at its own level (mirror of the backend). */
export type OfficeKey = 'cashShifts' | 'transactions' | 'supplies' | 'warehouse' | 'menu' | 'tables' | 'staff' | 'shifts' | 'statistics' | 'journal';
export type OfficeLevel = 'view' | 'full';
export type OfficeAccess = Partial<Record<OfficeKey, OfficeLevel>>;

export interface EmployeePermissions {
  ownerOperations?: OwnerOperations;
  terminalAccess?: boolean;
  adminAccess?: boolean;
  workShiftRequired?: boolean;
  /** How the position starts a work shift; absent — as the cafe's common setting says (mirror of the backend). */
  workShiftStart?: 'self' | 'approval';
  /** What the position may open in the register's back office. */
  office?: OfficeAccess;
  /** A cashier's position: its employees open a locked register with a PIN. */
  cashier?: boolean;
  readOnlySections?: SectionKey[];
  sections: Record<SectionKey, boolean>;
  actions: Record<ActionKey, boolean>;
}

export interface AuthUser {
  access?: { terminal: boolean; admin: boolean; production: 'kitchen' | 'bar' | null; office?: boolean };
  positionId?: string | null;
  positionName?: string | null;
  prepStation?: string | null;
  id: string;
  cafeId?: string | null;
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
  /**
   * The table on the register's own, landscape plan (48 × 27 cells). The phone draws the hall by x/y above and
   * only carries this record through, so saving a plan from the phone does not lose the register's layout.
   */
  wide?: { x: number; y: number; width: number; height: number };
}

export interface Hall {
  id: string;
  name: string;
  useFloorPlan?: boolean | null;
  floorPlan?: FloorPlanTable[] | null;
  tables: TableItem[];
}

export interface Category {
  id: string;
  name: string;
  /** Вложенные категории меню: «Родитель / Дочерняя», фото и предки (PWA menu-category-scope). */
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
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
  discountType: DiscountType;
  discountValue: string;
  isAvailable: boolean;
  trackInventory?: boolean;
  stock?: number;
  minStock?: number;
  unit?: string;
  prepStation?: PrepStation | null;
  isSet?: boolean;
  isWeighted?: boolean;
  hasModifiers?: boolean;
  allowIngredientExclusions?: boolean;
  weightedMeasure?: 'weight' | 'volume';
  weightedPriceBase?: number;
  setComponents?: SetComponentDef[];
  variants: DishVariant[];
}

export interface SetComponentDef {
  id: string;
  quantity: number;
  removable: boolean;
  replaceable: boolean;
  dishVariantId?: string | null;
  dish: { id: string; name: string; price: string };
  dishVariant?: { id: string; name: string; price: string } | null;
}

export type SetComponentAction = 'default' | 'removed' | 'replaced';

export interface OrderSetComponent {
  id: string;
  action: SetComponentAction;
  status: OrderItemStatus;
  rejectReason?: string | null;
  originalDishId: string | null;
  originalNameSnapshot: string;
  originalVariantNameSnapshot?: string | null;
  finalDishId: string | null;
  finalVariantId?: string | null;
  finalNameSnapshot: string | null;
  finalVariantNameSnapshot?: string | null;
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

/** Тип печати: обычный (финальный) чек или счёт. */
export type ReceiptPrintType = 'receipt' | 'preliminary';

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

export interface DishModifierSelection {
  optionId: string;
  name: string;
  quantity: number;
  price: string | number;
  /** Модификатор-замена ингредиента: «Сыр → Моцарелла». */
  replacesIngredientName?: string;
}

export interface OrderItem {
  id: string;
  /** Only in the station feed: when the dish arrived and when its cooking started. */
  createdAt?: string | null;
  cookingStartedAt?: string | null;
  dishId: string | null;
  dishVariantId: string | null;
  dishNameSnapshot: string;
  dishVariantNameSnapshot: string | null;
  weightGrams?: number | null;
  priceSnapshot: string;
  quantity: number;
  discountAmount: string;
  finalPrice: string;
  refundedQuantity?: number;
  status: OrderItemStatus;
  prepStation: PrepStation;
  modifierSelections?: DishModifierSelection[];
  excludedIngredientIds?: string[];
  excludedIngredientNames?: string[];
  comment: string | null;
  takeaway?: boolean;
  /** «Упаковано» — гость забирает остаток блюда с собой. */
  packed?: boolean;
  /** Гостевая система: номер гостя стола (null — заказ без гостей). */
  guestNumber?: number | null;
  rejectReason: string | null;
  rejectionDecision?: RejectionDecision | null;
  replacementForItemId?: string | null;
  setComponents?: OrderSetComponent[];
}

export interface Order {
  id: string;
  cafeId?: string | null;
  orderNumber: string;
  splitFromOrderId?: string | null;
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
  /** PWA order details: rounding and taxes included in the check. */
  roundingAmount?: string;
  taxes?: ReceiptTax[];
  finalAmount: string;
  paymentMethod: PaymentMethod | null;
  paymentStatus?: PaymentStatus;
  refundedAmount?: string;
  comment: string | null;
  requiresWaiterDecision: boolean;
  createdAt: string;
  updatedAt?: string;
  /** Closing (payment) time; the admin register shows it on the paid tab. */
  closedAt?: string | null;
  stationHistoryAt?: string | null;
  table: {
    id: string;
    number: number;
    name?: string | null;
    seats: number;
    hallId: string;
    status: TableStatus;
    hall?: { name: string };
  };
  waiter: { id: string; name: string } | null;
  source?: 'pos' | 'qr' | 'delivery' | 'pickup';
  externalOrderId?: string | null;
  /** The order source's name when the order was taken (a newer server only). */
  orderSourceId?: string | null;
  orderSourceNameSnapshot?: string | null;
  /** Заказ оплачивается в Atlas: online — клиент уже заплатил, courier — платит курьеру. Касса его не оплачивает. */
  externalPayment?: 'online' | 'courier' | null;
  deliveryCustomerName?: string | null;
  deliveryCustomerPhone?: string | null;
  deliveryAddress?: string | null;
  pickupTime?: string | null;
  items: OrderItem[];
  payments?: { method: PaymentMethod; amount: string; source?: PaymentSource }[];
  fiscalReceiptNumber?: string | null;
  fiscalSign?: string | null;
  fiscalQrCode?: string | null;
  fiscalError?: string | null;
  fiscalizedAt?: string | null;
}

export type ReceiptLanguage = 'ru' | 'ky';

export interface ReceiptPrintSettings {
  receiptLanguage: ReceiptLanguage;
  receiptPrintCafeName: boolean;
  receiptPrintAddress: boolean;
  receiptPrintPhone: boolean;
  /** Absent on servers without the setting: nothing extra is printed. */
  receiptPrintComment?: boolean;
  receiptPrintTaxTotals?: boolean;
}

export type MenuTaxType = 'vat' | 'turnover';
export interface MenuTax {
  id: string;
  name: string;
  rate: string;
  type: MenuTaxType;
}
export interface ReceiptTax extends MenuTax {
  amount: string;
  /** Sales taxed at this rate; absent on servers without «Продажи по налогу». */
  salesAmount?: string;
}

export interface Receipt extends Partial<ReceiptPrintSettings> {
  receiptLogoData?: string | null;
  source?: string;
  roundingAmount?: string;
  taxTotal?: string;
  taxes?: ReceiptTax[];
  cafeName: string;
  address?: string | null;
  phone?: string | null;
  phone2?: string | null;
  instagram?: string | null;
  website?: string | null;
  orderNumber: string;
  tableNumber: number;
  waiter: string;
  date: string;
  items: {
    dishNameSnapshot: string;
    dishVariantNameSnapshot?: string | null;
    quantity: number;
    priceSnapshot: string;
    finalPrice: string;
    guestNumber?: number | null;
    /** Paid additions of one portion. */
    modifiers?: { name: string; quantity: number; amount: string }[];
  }[];
  comment?: string | null;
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
  finalAmount: string;
  paymentMethod: PaymentMethod | null;
  payments?: { method: PaymentMethod; amount: string; source?: PaymentSource }[];
  thanks: string;
}

export type ReceiptPrintStatus = 'pending' | 'approved' | 'rejected' | 'printed';

export interface ReceiptPrintRequest {
  id: string;
  source?: 'request' | 'order';
  orderSource?: Order['source'];
  priority?: boolean;
  orderId: string;
  orderNumber: string;
  tableNumber: number;
  type: ReceiptPrintType;
  waiterId: string;
  waiterName: string;
  amount: string;
  status: ReceiptPrintStatus | null;
  createdAt: string;
  decidedAt?: string | null;
  voice?: { text?: string | null } | null;
}

/** Вызов администратора при действии, недоступном официанту. */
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

/** Компонент сета в корзине (с применённым изменением). */
export interface CartSetComponent {
  componentId: string;
  originalDishId: string;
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

/** Локальная позиция корзины (до отправки на кухню). */
export interface CartLine {
  orderItemId?: string;
  editAllowed?: boolean;
  cancelAllowed?: boolean;
  restrictionReason?: string;
  dish: Dish;
  variant?: DishVariant;
  weightGrams?: number;
  quantity: number;
  modifierSelections?: DishModifierSelection[];
  excludedIngredientIds?: string[];
  excludedIngredientNames?: string[];
  comment?: string;
  takeaway?: boolean;
  lineId?: string;
  set?: { components: CartSetComponent[] };
  /** Гостевая система: номер гостя стола, которому записано блюдо. */
  guestNumber?: number;
  /** Order edit: what the ordered portions cost in the order; they keep it whatever the menu says today. */
  recordedPrice?: { quantity: number; baseUnit: number; finalAmount: number; discountAmount?: number; configuration: string };
  /** Order edit: an addition or exclusion of this line is gone from the menu, so no portions can be added as it is. */
  repeatUnavailable?: boolean;
}

/** Платная упаковка в чеке («Включать в цену»). */
export interface PackagingCharge { ingredientId?: string; name: string; quantity: string | number; price: string | number; amount: string | number }
