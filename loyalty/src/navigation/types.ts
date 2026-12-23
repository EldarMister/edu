import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import type { CustomerName, Purchase, PurchaseDetails } from '@/api';

export type TabParams = {
  Home: undefined;
  History: undefined;
  /** `id` — the restaurant to show on the map. */
  Restaurants: { view?: 'list' | 'map'; id?: string } | undefined;
};

export type StackParams = {
  SignIn: undefined;
  /** Asks a new guest for their name. */
  Name: undefined;
  /** Explains what the notifications are for and asks for them. */
  Notify: undefined;
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Profile: undefined;
  /** `field` — the one to start with. */
  EditName: { field: keyof CustomerName };
  Purchase: { purchase: Purchase };
  /** The menu and the promotions of a restaurant. */
  Restaurant: { id: string };
  /** The cashier has just closed the check. */
  Paid: { purchase: PurchaseDetails };
  /** The account has been deleted. */
  Deleted: undefined;
};

export type TabScreenProps<Name extends keyof TabParams> =
  CompositeScreenProps<BottomTabScreenProps<TabParams, Name>, StackScreenProps<StackParams>>;
