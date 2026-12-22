import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { waiterOrderPermission } from '@/lib/order-permissions';
import { currentModifiersForRepeat, dishModifiersQuery } from '@/services/api/dishModifiers';
import { usePublicSettings } from '@/services/api/settings';
import { posDishesQuery } from '@/services/api/waiter';
import { orderCartDestination, useCart } from '@/store/cart';
import { useNotifications } from '@/store/notifications';
import type { Dish, Order } from '@/types';
import { displayOrderNumber } from '@/utils/format';
import { orderToCartLines, type RepeatModifiers } from '@/utils/orderCart';

/**
 * PWA WaiterApp.startEditOrder: loads the menu of the order's own source and the current additions of its dishes,
 * then puts the order into the cart of its table. True once the cart holds the order; every refusal is told in a toast.
 */
export function useStartOrderEdit() {
  const queryClient = useQueryClient();
  const policies = usePublicSettings().data?.waiterOrderPermissions;
  const push = useNotifications((s) => s.push);
  const startEditing = useCart((s) => s.startEditing);
  const t = useT();

  return useCallback(async (order: Order): Promise<boolean> => {
    const refuse = (message: string) => {
      push({ message, type: 'error', at: new Date().toISOString() });
      return false;
    };
    const permission = waiterOrderPermission(order, 'edit', policies);
    if (!permission.allowed) return refuse(permission.reason);
    const { tableId } = useCart.getState();
    const repeat: RepeatModifiers = new Map();
    let dishes: Dish[];
    try {
      dishes = await queryClient.fetchQuery({ ...posDishesQuery(order.orderSourceId, order.id), staleTime: 0 });
      const configurable = new Set(dishes.filter((dish) => dish.hasModifiers || dish.allowIngredientExclusions).map((dish) => dish.id));
      await Promise.all(order.items.map(async (item) => {
        if (item.status === 'rejected' || item.status === 'cancelled' || !item.dishId) return;
        if (!configurable.has(item.dishId) && !item.modifierSelections?.length && !item.excludedIngredientIds?.length) return;
        const config = await queryClient.fetchQuery(dishModifiersQuery(item.dishId, item.dishVariantId ?? undefined));
        repeat.set(item.id, currentModifiersForRepeat(config, item.modifierSelections ?? [], item.excludedIngredientIds ?? []));
      }));
    } catch (error) {
      return refuse(apiError(error));
    }
    // Another table was opened while the menu was loading: the edit must not take its place.
    if (useCart.getState().tableId !== tableId) return false;
    const lines = orderToCartLines(order, dishes, policies, repeat);
    if (!lines.length) {
      return refuse('В заказе есть удалённое из меню блюдо. Используйте отмену отдельной позиции или обратитесь к администратору.');
    }
    startEditing(
      orderCartDestination(order),
      { id: order.id, orderNumber: order.orderNumber, comment: order.comment, orderSourceId: order.orderSourceId },
      lines,
    );
    push({ message: `${t('Редактирование')} ${displayOrderNumber(order.orderNumber)}`, type: 'info', at: new Date().toISOString() });
    return true;
  }, [policies, push, queryClient, startEditing, t]);
}
