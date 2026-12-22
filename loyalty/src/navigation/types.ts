import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';

export type TabParams = {
  Home: undefined;
  History: undefined;
  /** `id` — the restaurant to show on the map. */
  Restaurants: { view?: 'list' | 'map'; id?: string } | undefined;
};

export type StackParams = {
  Tabs: undefined;
  Profile: undefined;
  /** The account has been deleted. */
  Deleted: undefined;
};

export type TabScreenProps<Name extends keyof TabParams> =
  CompositeScreenProps<BottomTabScreenProps<TabParams, Name>, StackScreenProps<StackParams>>;
