import type { NavigatorScreenParams } from '@react-navigation/native';
import type { AdminSection, FinanceView, MarketingView, RequestView, SettingsView, StaffView, MenuView, StatisticsView, WarehouseView } from './adminWorkspaceNavigation';
import type { AppKey, AppsView } from '@/services/api/qrMenu';

export type OrdersStackParamList = {
  OrdersList: undefined;
  OrderDetail: { orderId: string; fromSplitFamily?: boolean };
};
export type WaiterTabParamList = {
  Tables: undefined;
  Menu: undefined;
  Orders: NavigatorScreenParams<OrdersStackParamList> | undefined;
  Profile: undefined;
};

export type KitchenTabParamList = {
  Board: undefined;
  Profile: undefined;
};

/** PWA warehouse links: ?section=warehouse&editor=preparation&action=recipe|produce&id=… and editor=purchase&action=import. */
export type WarehouseEditorTarget = { editor: 'preparation'; action: 'recipe' | 'produce'; id: string } | { editor: 'purchase'; action: 'import'; id?: undefined };

/** PWA «Добавить расход»: ?section=finance&view=transactions&editor=financeTransaction opens the form of a new transaction. */
export type FinanceEditorTarget = { editor: 'financeTransaction'; action?: undefined; id?: undefined };

/** Statistics links into the orders register (PWA ordersTab/ordersDateField/ordersFrom/ordersTo/ordersPaymentMethod). */
export type AdminOrdersFilter = { tab?: string; dateField?: 'closed'; from?: string; to?: string; paymentMethod?: string };

export type RootStackParamList = {
  Login: undefined;
  Waiter: NavigatorScreenParams<WaiterTabParamList> | undefined;
  Kitchen: NavigatorScreenParams<KitchenTabParamList> | undefined;
  Bar: NavigatorScreenParams<KitchenTabParamList> | undefined;
  Admin: { section?: AdminSection; view?: MenuView | StatisticsView | WarehouseView | FinanceView | RequestView | SettingsView | StaffView | MarketingView | 'waiter-report' | AppsView; orderId?: string; ordersFilter?: AdminOrdersFilter;
    /** «Приложения» → «Все приложения»: the app whose page «О приложении» opens (PWA ?view=all&app=…). */
    app?: AppKey } & Partial<WarehouseEditorTarget | FinanceEditorTarget> | undefined;
  Staff: undefined;
  PublicHome: undefined;
  /** `preview`: the owner looks at the menu from the cabinet, not a guest. */
  QrMenu: { tableToken: string; preview?: string };
  OnlineMenu: { slug: string; preview?: string };
  Queue: { code?: string; cafe?: string } | undefined;
  Platform: undefined;
};
