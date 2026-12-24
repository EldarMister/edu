// PWA features/admin/components/MenuNavCategories.tsx: under «Товары» and «Техкарты» the side menu lists their own categories.
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { menuCategoryTree, type MenuCategoryRow } from '@/screens/admin/menuRecipeDraft';
import { useAdminCategories, useAdminDishes } from '@/services/api/admin';
import { colors } from '@/theme';

export type MenuListView = 'goods' | 'recipes';
export const isMenuListView = (view: string): view is MenuListView => view === 'goods' || view === 'recipes';

/** Categories of the goods and of the tech cards: each list has only the ones its own entries are in. */
export function useMenuNavCategories(enabled: boolean): Record<MenuListView, MenuCategoryRow[]> {
  const categories = useAdminCategories(enabled).data;
  const dishes = useAdminDishes('', '', enabled).data;
  return React.useMemo(() => {
    const of = (goods: boolean) => menuCategoryTree(categories ?? [], (dishes ?? [])
      .filter((dish) => ((dish.catalogKind ?? (dish.hasDirectStock ? 'goods' : 'recipe')) === 'goods') === goods)
      .map((dish) => dish.categoryId));
    return { goods: of(true), recipes: of(false) };
  }, [categories, dishes]);
}

/** Opens and closes the list under a menu row; lies over the row's right end. */
export function MenuNavFold({ expanded, label, onPrimary, onPressIn, onPress }: {
  expanded: boolean; label: string; onPrimary: boolean; onPressIn?: () => void; onPress: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const turn = useSharedValue(expanded ? 180 : 0);
  React.useEffect(() => { turn.value = withTiming(expanded ? 180 : 0, { duration: reduceMotion ? 0 : 200 }); }, [expanded, reduceMotion, turn]);
  const arrow = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}
    onPressIn={onPressIn} onPress={onPress} style={styles.fold}>
    <Animated.View style={arrow}><PwaIcon name="chevronDown" size={14} color={onPrimary ? colors.white : colors.textMuted} /></Animated.View>
  </FastPressable>;
}

const styles = StyleSheet.create({
  // PWA: absolute inset-y-0 right-0 w-9.
  fold: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 36, alignItems: 'center', justifyContent: 'center' },
});
