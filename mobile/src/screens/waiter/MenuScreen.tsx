import { FlatList, ScrollView, View, SafeAreaView } from '@/components/themed';
import { type terminalColumns } from '@/lib/layout';
import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { FastPressable } from '@/components/FastPressable';
import { Button, EmptyState, Loading, PillTabs } from '@/components/ui';
import { SplashHold } from '@/features/splash/SplashHold';
import { SlidingTabs } from '@/components/SlidingTabs';
import { SwipeSwitch } from '@/components/SwipeSwitch';
import { swipeTarget } from '@/lib/swipe';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FullscreenSheet } from '@/components/FullscreenSheet';
import { PwaIcon } from '@/components/PwaIcon';
import { NumberTicker } from '@/components/NumberTicker';
import { colors, fontSize, radius, spacing, waiterLayout } from '@/theme';
import { useActiveOrders, useAddItems, useCategories, useCreateOrder, useDishes, useEditOrder, useReplaceRejectedItem } from '@/services/api/waiter';
import { usePublicSettings } from '@/services/api/settings';
import { cartLineIdentity, cartLineName, cartTotals, cartUnitAmounts, currentTableGuest, isDeliveryCart, NEW_DELIVERY_CART, tableGuestNumbers, useCart, type CartModifiers } from '@/store/cart';
import { GuestStrip, lineGuestNumber, type PhoneGuests } from './GuestParts';
import { useRadioVisibility } from '@/features/ptt/radioVisibility';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useReplacement } from '@/store/replacement';
import { useTerminalUi } from '@/store/terminal';
import { buildSetLine, defaultSetComponents } from '@/utils/set';
import { dishUnitPrice, displayOrderNumber, makeIdempotencyKey, minDishUnitPrice, money, variantNamesLine } from '@/utils/format';
import { tableLabel } from '@/utils/floorPlan';
import { cartStations } from '@/utils/prepStation';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useConnectionStatus } from '@/services/socket';
import { CartSheet } from './CartSheet';
import { OrderDetailScreen } from './OrderDetailScreen';
import { OrderSourceControl, OrderTypeSelect } from './OrderFulfillmentFields';
import { isOffsite, orderSourceConflict, type TerminalOrderType } from './orderRules';
import { ModifierPickerSheet } from './ModifierPickerSheet';
import { TablePickerSheet, useReturnDraft } from './TablePickerSheet';
import { WeightPickerSheet } from './WeightPickerSheet';
import { orderLocation } from './orderRules';
import type { CartLine, CartSetComponent, Category, Dish, DishVariant } from '@/types';


function currentDishQuantity(dishId: string): number {
  return useCart.getState().lines.reduce((sum, line) => sum + (line.dish.id === dishId ? line.quantity : 0), 0);
}

function currentVariantQuantity(variantId: string): number {
  return useCart.getState().lines.reduce((sum, line) => sum + (line.variant?.id === variantId ? line.quantity : 0), 0);
}

/** The list of orders on the «Заказы» tab: an order card opened there before is closed. */
const ORDERS_LIST = { screen: 'OrdersList', pop: true };

type TabletMenu = { columns: ReturnType<typeof terminalColumns>; tables: React.ReactNode };

export function MenuScreen({ tablet }: { tablet?: TabletMenu } = {}) {
  const { width: windowWidth } = useWindowDimensions();
  const menuWidth = tablet ? tablet.columns.menu - 2 : windowWidth;
  // PWA DishMenu: grid-cols-2 below 1280px, then auto-fit minmax(240px) (260px from 1536px).
  const menuGrid = React.useMemo(() => {
    const available = Math.max(0, menuWidth - 24);
    const minimum = windowWidth >= 1536 ? 260 : 240;
    const columns = windowWidth < 1280 ? 2 : Math.max(1, Math.floor((available + 10) / (minimum + 10)));
    return { columns, itemWidth: Math.max(0, (available - 10 * (columns - 1)) / columns) };
  }, [menuWidth, windowWidth]);
  const navigation = useNavigation<any>();
  const t = useT();
  const connected = useConnectionStatus();
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const tableId = useCart((s) => s.tableId);
  const tableNumber = useCart((s) => s.tableNumber);
  const tableName = useCart((s) => s.tableName);
  const hallName = useCart((s) => s.hallName);
  const selectedTableLabel = tableLabel({ name: tableName, number: tableNumber ?? 0 }, t('Стол'));
  const activeOrderId = useCart((s) => s.activeOrderId);
  const clearTable = useCart((s) => s.clearTable);
  const editingOrderId = useCart((s) => s.editingOrderId);
  const editingOrderNumber = useCart((s) => s.editingOrderNumber);
  const cartLines = useCart((s) => s.lines);
  const tableSubmitting = useCart((s) => !!(s.tableId && s.pendingTables[s.tableId]));
  const addToCart = useCart((s) => s.add);
  const addLineToCart = useCart((s) => s.addLine);
  const setCartQuantity = useCart((s) => s.setQuantity);
  const beginSubmission = useCart((s) => s.beginSubmission);
  const endSubmission = useCart((s) => s.endSubmission);
  const completeSubmission = useCart((s) => s.completeSubmission);
  const cancelEditing = useCart((s) => s.cancelEditing);
  const cartCount = useCart((s) => s.lines.length);
  const canCreateDelivery = usePermissions().canAction('createDeliveryOrders');
  const push = useNotifications((s) => s.push);

  const replacementTarget = useReplacement((s) => s.target);
  const orders = useActiveOrders();
  const selectedOrder = orders.data?.find((order) => order.id === activeOrderId);
  // PWA menuSource: an open order keeps its own source, a new one takes the source picked above the menu.
  const draftSource = useCart((s) => s.orderSourceId);
  const menuOrder = replacementTarget ? orders.data?.find((order) => order.id === replacementTarget.orderId) : selectedOrder;
  const menuSource = menuOrder ? menuOrder.orderSourceId ?? null : draftSource;
  const categories = useCategories(menuSource, menuOrder?.id);
  const dishes = useDishes(menuSource, menuOrder?.id);
  const sourceConflict = orderSourceConflict(selectedOrder, cartCount, draftSource);
  const setOrderSource = useCart((s) => s.setOrderSource);
  React.useEffect(() => {
    if (selectedOrder && !cartCount && draftSource !== (selectedOrder.orderSourceId ?? null)) setOrderSource(selectedOrder.orderSourceId ?? null);
  }, [cartCount, draftSource, selectedOrder, setOrderSource]);
  const deliveryOrder = isDeliveryCart(tableId) || isOffsite(selectedOrder?.source);
  const newDelivery = tableId === NEW_DELIVERY_CART.id;
  const settings = usePublicSettings();
  const roundCart = activeOrderId ? !!editingOrderId && !!selectedOrder?.roundOrderTotal : !!settings.data?.roundOrderTotal;
  const { total: cartTotal } = cartTotals(cartLines, roundCart);
  // PWA «Гостевая система» на телефоне официанта: полоса гостей над меню и корзина по гостям.
  const guestSystem = !!settings.data?.guestSystem;
  React.useEffect(() => { useCart.getState().setGuestMode(guestSystem); }, [guestSystem]);
  const cartGuest = useCart((s) => s.guest);
  const cartGuests = useCart((s) => s.guests);
  const setCartGuest = useCart((s) => s.setGuest);
  const addCartGuest = useCart((s) => s.addGuest);
  const removeCartGuest = useCart((s) => s.removeGuest);
  const guestView = guestSystem && !!tableId && !deliveryOrder;
  const guestSentItems = guestView && !editingOrderId ? selectedOrder?.items : undefined;
  const guestList = useMemo(() => guestView ? tableGuestNumbers(guestSentItems ?? [], cartLines, cartGuests) : [],
    [cartGuests, cartLines, guestSentItems, guestView]);
  // Until a guest is picked the menu adds to the last one; the order may load after the table is opened, so the
  // guest is written down only when a dish is added (pickCurrentGuest), never guessed from a half-loaded order.
  const currentGuest = guestView ? currentTableGuest(guestList, cartGuest) : undefined;
  const pickCurrentGuest = useCallback(() => {
    const cart = useCart.getState();
    if (currentGuest !== undefined && cart.guest !== currentGuest) cart.setGuest(currentGuest);
  }, [currentGuest]);
  const phoneGuests = useMemo<PhoneGuests | undefined>(() => guestView && currentGuest !== undefined ? {
    list: guestList,
    current: currentGuest,
    sent: new Set((guestSentItems ?? []).filter((item) => item.status !== 'cancelled' && item.status !== 'rejected').map(lineGuestNumber)),
    select: setCartGuest,
    // The guests shown now are kept with the new one: «Гость 1» and the guests without dishes do not go away.
    add: () => addCartGuest(guestList),
    remove: removeCartGuest,
  } : undefined, [addCartGuest, currentGuest, guestList, guestSentItems, guestView, removeCartGuest, setCartGuest]);
  // The menu cards count and take away the dishes of the guest picked above them.
  const menuLines = useMemo(() => currentGuest === undefined ? cartLines
    : cartLines.filter((line) => lineGuestNumber(line) === currentGuest), [cartLines, currentGuest]);
  const createOrder = useCreateOrder();
  const addItems = useAddItems();
  const editOrder = useEditOrder();
  const replaceRejected = useReplaceRejectedItem();
  const clearReplacement = useReplacement((s) => s.clear);
  const pendingReplacement = React.useRef<object | null>(null);

  const [search, setSearch] = useState('');
  const searchInput = useRef<TextInput>(null);
  const [categoryId, setCategoryId] = useState<string>('all');
  const [cartOpen, setCartOpen] = useState(false);
  const [choosingDineInTable, setChoosingDineInTable] = useState(false);
  // The table a draft left for a delivery; «В зале» brings it back there (PWA returnTable).
  const returnTable = useRef<string | null>(null);
  const returnDraft = useReturnDraft();
  const cartRequested = useTerminalUi((s) => s.cartRequested);
  React.useEffect(() => {
    if (tablet || !cartRequested) return;
    useTerminalUi.setState({ cartRequested: false });
    setCartOpen(true);
  }, [cartRequested, tablet]);
  const [deliveryKey, setDeliveryKey] = useState(makeIdempotencyKey);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [variantDish, setVariantDish] = useState<Dish | null>(null);
  const [weightDish, setWeightDish] = useState<Dish | null>(null);
  const [setPickerOpen, setSetPickerOpen] = useState(false);
  const [configSet, setConfigSet] = useState<Dish | null>(null);
  const [pendingModifiers, setPendingModifiers] = useState<{
    line: CartLine;
    tableId: string;
    activeOrderId: string | null;
    editingOrderId: string | null;
    replacement: typeof replacementTarget;
  } | null>(null);
  React.useEffect(() => setPendingModifiers(null), [tableId, activeOrderId, editingOrderId, replacementTarget]);

  const sortedCategories = useMemo(
    () => (categories.data ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder),
    [categories.data],
  );
  const sets = useMemo(() => (dishes.data ?? []).filter((dish) => dish.isSet), [dishes.data]);
  const setsCategoryIds = useMemo(() => new Set(sets.map((set) => set.categoryId)), [sets]);
  const menuDishes = useMemo(() => (dishes.data ?? []).filter((dish) => !dish.isSet), [dishes.data]);
  // A long swipe across the dishes switches the category, as with the halls and the kitchen: left to right goes to
  // the next one, right to left to the previous one. Set categories open a picker on a tap, so a swipe skips them.
  const swipeCategories = useMemo(
    () => ['all', ...sortedCategories.filter(({ id }) => !setsCategoryIds.has(id)).map(({ id }) => id)],
    [setsCategoryIds, sortedCategories],
  );
  const swipeCategory = (direction: 1 | -1) => {
    const next = swipeTarget(swipeCategories, categoryId, direction);
    if (next) setCategoryId(next);
  };

  const cartQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of menuLines) {
      map[l.dish.id] = (map[l.dish.id] ?? 0) + l.quantity;
      if (l.variant) map[l.variant.id] = (map[l.variant.id] ?? 0) + l.quantity;
    }
    return map;
  }, [menuLines]);

  const cartLineCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of menuLines) map[line.dish.id] = (map[line.dish.id] ?? 0) + 1;
    return map;
  }, [menuLines]);

  const filteredDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    // PWA menuCategoryScope: родительская категория показывает блюда и всех вложенных.
    const scope = categoryId === 'all' ? null : new Set([categoryId, ...(categories.data ?? [])
      .filter((category) => category.ancestorIds?.includes(categoryId)).map(({ id }) => id)]);
    const list = menuDishes.filter((d) => {
      const byCat = !scope || scope.has(d.categoryId);
      const byQ = !q || d.name.toLowerCase().includes(q);
      return byCat && byQ;
    });
    return [...list.filter((d) => d.isAvailable), ...list.filter((d) => !d.isAvailable)];
  }, [menuDishes, categories.data, categoryId, search]);

  const replaceWithLine = useCallback((line: CartLine) => {
    const target = useReplacement.getState().target;
    if (!target || pendingReplacement.current) return;
    pendingReplacement.current = target;
    const userId = useAuth.getState().user?.id;
    const stillOwns = () => useAuth.getState().user?.id === userId && useReplacement.getState().target === target;
    void replaceRejected.mutateAsync({ orderId: target.orderId, itemId: target.item.id, line }).then(() => {
      if (!stillOwns()) return;
      clearReplacement();
      push({ message: `${orderItemName(target.item)} заменено`, type: 'success', at: new Date().toISOString() });
      if (!tablet && mounted.current && useCart.getState().tableId === target.table.id) {
        navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId: target.orderId } });
      }
    }).catch((error: unknown) => {
      if (stillOwns()) push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    }).finally(() => {
      if (pendingReplacement.current === target) pendingReplacement.current = null;
    });
  }, [clearReplacement, navigation, push, replaceRejected, tablet]);

  const addSelectedLine = useCallback((line: CartLine, modifiers?: CartModifiers) => {
    const draft = useCart.getState();
    if (!draft.tableId || draft.pendingTables[draft.tableId]) return;
    const { dish, variant, weightGrams } = line;
    const quantity = variant ? currentVariantQuantity(variant.id) : currentDishQuantity(dish.id);
    // A sized dish without a size yet gets one in the modifier picker; its stock is checked on confirm.
    const stock = variant ? variant.stock : dish.variants?.length ? undefined : dish.stock;
    if (!line.set && dish.trackInventory && typeof stock === 'number' && quantity >= stock) {
      push({ message: `Недостаточно на складе. Остаток: ${stock}`, type: 'error', at: new Date().toISOString() });
      return false;
    }
    const replacement = useReplacement.getState().target;
    if ((dish.hasModifiers || dish.allowIngredientExclusions) && !modifiers) {
      setPendingModifiers({
        line, tableId: draft.tableId, activeOrderId: draft.activeOrderId, editingOrderId: draft.editingOrderId, replacement,
      });
      return;
    }
    if (replacement) {
      replaceWithLine({ ...line, ...modifiers });
      return;
    }
    // PWA WaiterApp addToCart / addSetToCart: «Плов ×2 добавлено» counts the same cart line, a set is «… добавлен».
    const key = cartLineIdentity({ ...line, ...modifiers });
    const nextQuantity = (useCart.getState().lines.find((entry) => !entry.set && cartLineIdentity(entry) === key
      && (currentGuest === undefined || lineGuestNumber(entry) === currentGuest))?.quantity ?? 0) + 1;
    pickCurrentGuest();
    if (line.set) addLineToCart({ ...line, ...modifiers });
    else addToCart(dish, variant, weightGrams, modifiers);
    const message = line.set ? `${dish.name} добавлен` : `${cartLineName({ ...line, quantity: 1 })} ×${nextQuantity} добавлено`;
    push({ message, type: 'info', at: new Date().toISOString(), durationMs: 1800 });
  }, [addLineToCart, addToCart, currentGuest, pickCurrentGuest, push, replaceWithLine]);

  const onAddSet = useCallback((set: Dish, components: CartSetComponent[]) => {
    addSelectedLine(buildSetLine(set, components));
  }, [addSelectedLine]);

  const onAddDish = useCallback((dish: Dish) => {
    if (tableSubmitting) return;
    if (dish.isSet) {
      onAddSet(dish, defaultSetComponents(dish));
      return;
    }
    if (dish.isWeighted) {
      setWeightDish(dish);
      return;
    }
    // PWA DishMenu: a dish with additions or exclusions picks its size in the modifier picker instead.
    if (dish.variants && dish.variants.length > 0 && !dish.hasModifiers && !dish.allowIngredientExclusions) {
      setVariantDish(dish);
      return;
    }
    addSelectedLine({ dish, quantity: 1 });
  }, [addSelectedLine, onAddSet, tableSubmitting]);

  const onDecDish = useCallback((dish: Dish) => {
    const lines = useCart.getState().lines;
    const idx = lines.findIndex((l) => l.dish.id === dish.id && !l.set && (currentGuest === undefined || lineGuestNumber(l) === currentGuest));
    if (idx >= 0) setCartQuantity(idx, lines[idx].quantity - 1);
  }, [currentGuest, setCartQuantity]);

  const renderDish = useCallback(({ item }: { item: Dish }) => (
    <DishCard
      width={menuGrid.itemWidth}
      dish={item}
      qty={cartQuantities[item.id] ?? 0}
      lineCount={cartLineCounts[item.id] ?? 0}
      disabled={!item.isAvailable || !tableId || tableSubmitting}
      onAdd={onAddDish}
      onDec={onDecDish}
    />
  ), [cartLineCounts, cartQuantities, onAddDish, onDecDish, tableId, tableSubmitting, menuGrid.itemWidth]);

  const dishKey = useCallback((dish: Dish) => dish.id, []);

  if (!tableId && !tablet) {
    return (
      <SafeAreaView style={styles.safe} edges={[]}>
        <EmptyState text="Выберите стол на вкладке «Столы», чтобы открыть меню" />
      </SafeAreaView>
    );
  }

  const onSubmit = () => {
    const { tableId, tableNumber, activeOrderId, editingOrderId, lines: cartLines, comment: orderComment, commentOpen: orderCommentOpen } = useCart.getState();
    if (!tableId) return;
    const selectedOrder = orders.data?.find((order) => order.id === activeOrderId);
    const destinations = cartStations(cartLines, categories.data ?? []);
    const cartOnlyNone = !destinations.hasPrep;
    if (createOrder.isPending || addItems.isPending || editOrder.isPending || replaceRejected.isPending) return;
    if (!connected) {
      push({ message: 'Создание заказа недоступно без интернета.', type: 'error', at: new Date().toISOString() });
      return;
    }
    if (cartLines.length === 0) return;
    if (activeOrderId && orders.isFetched && !selectedOrder) {
      push({ message: 'Этот заказ уже закрыт. Выберите стол заново.', type: 'error', at: new Date().toISOString() });
      return;
    }
    const isNewDelivery = tableId === NEW_DELIVERY_CART.id;
    if (isNewDelivery) {
      if (!canCreateDelivery) {
        push({ message: 'У вас нет доступа к оформлению доставки', type: 'error', at: new Date().toISOString() });
        return;
      }
    } else if (!activeOrderId && (tableNumber === 0 || tableId.startsWith('delivery-table:'))) {
      push({ message: 'Служебный стол доставки недоступен для нового заказа. Выберите стол в зале.', type: 'error', at: new Date().toISOString() });
      return;
    }
    if (sourceConflict) {
      push({ message: 'Очистите черновик, чтобы добавить позиции в открытый заказ.', type: 'error', at: new Date().toISOString() });
      return;
    }
    // Items of an existing order are changed only through the edit; they are never sent as new lines.
    const sentLines = editingOrderId ? cartLines : cartLines.filter((line) => !line.orderItemId);
    if (!sentLines.length) return;
    if (!beginSubmission(tableId)) return;
    const owner = { tableId, userId: useAuth.getState().user?.id, lines: cartLines };
    const stillOwns = () => useAuth.getState().user?.id === owner.userId && useCart.getState().pendingTables[owner.tableId] === owner.lines;
    const settled = () => { if (stillOwns()) endSubmission(owner.tableId, owner.lines); };
    const idempotencyKey = makeIdempotencyKey();
    const done = (mode: 'create' | 'update', orderId?: string) => {
      if (!stillOwns() || !orderId) return;
      const stillOnTable = useCart.getState().tableId === owner.tableId;
      const cleared = completeSubmission(owner.tableId, owner.lines, orderId);
      if (!stillOnTable || !cleared || !mounted.current) return;
      setCartOpen(false);
      if (tablet && mode === 'update') return;
      // PWA: added dishes show their order; a new or an edited order goes back to the list, whatever card was open there.
      if (mode === 'update' && !editingOrderId) navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId } });
      else navigation.navigate('Orders', ORDERS_LIST);
    };
    const onError = (e: unknown) => {
      if (!stillOwns()) return;
      push({ message: apiError(e), type: 'error', at: new Date().toISOString() });
    };

    const createPayload = {
      orderSourceId: useCart.getState().orderSourceId ?? undefined,
      idempotencyKey: isNewDelivery ? deliveryKey : idempotencyKey,
      comment: isNewDelivery || orderCommentOpen ? orderComment : '',
      lines: sentLines,
    };
    const delivery = isNewDelivery ? { type: 'delivery' as const } : null;
    const request = editingOrderId
      ? editOrder.mutateAsync({ orderId: editingOrderId, reason: 'Изменение состава заказа', comment: orderCommentOpen ? orderComment : '', lines: sentLines })
      : activeOrderId
        ? addItems.mutateAsync({ orderId: activeOrderId, idempotencyKey, lines: sentLines })
        : createOrder.mutateAsync({ ...createPayload, ...(delivery ? { delivery } : { tableId: owner.tableId }) });
    void request.then((updated) => {
      if (!stillOwns()) return;
      push({
        message: isNewDelivery ? 'Заказ создан'
          : editingOrderId ? 'Изменения сохранены'
          : cartOnlyNone ? (activeOrderId ? 'Позиции добавлены в заказ' : 'Заказ создан')
          : destinations.kitchen ? 'Заказ отправлен на кухню'
          : destinations.multipleOrCustom ? 'Заказ отправлен на приготовление' : 'Заказ отправлен в бар',
        type: activeOrderId && !editingOrderId ? 'info' : 'success',
        at: new Date().toISOString(),
      });
      done(editingOrderId || activeOrderId ? 'update' : 'create', updated.id);
      if (isNewDelivery) {
        setDeliveryKey(makeIdempotencyKey());
      }
    }).catch(onError).finally(settled);
  };

  const count = cartCount;
  const submitting = tableSubmitting || createOrder.isPending || addItems.isPending || editOrder.isPending || replaceRejected.isPending;
  const stationInfo = cartStations(cartLines, categories.data ?? []);
  const cartOnlyNone = cartLines.length > 0 && !stationInfo.hasPrep;
  const cartSendLabel = cartOnlyNone
    ? 'Добавить в заказ'
    : stationInfo.kitchen ? 'Отправить на кухню'
    // Without the kitchen: the bar, or a workshop of the café's own.
    : stationInfo.multipleOrCustom ? 'Отправить на приготовление' : 'Отправить в бар';
  const submitLabel = editingOrderId
    ? 'Сохранить изменения'
    : activeOrderId
      ? 'Добавить к заказу'
      : newDelivery ? 'Отправить заказ' : cartSendLabel;
  const replacing = !!replacementTarget;

  function switchOrderType(type: TerminalOrderType) {
    if (submitting || activeOrderId || editingOrderId) return;
    if (type === 'dine_in') {
      if (!newDelivery) return;
      if (returnTable.current && returnDraft(returnTable.current)) return;
      setChoosingDineInTable(true);
      setCartOpen(false);
      setTablePickerOpen(true);
      return;
    }
    const cart = useCart.getState();
    const draft = cart.lines.length > 0 || !!cart.comment || !!cart.orderSourceId;
    if (!newDelivery && cart.carts[NEW_DELIVERY_CART.id]?.lines.length && draft) {
      push({ message: 'Сначала оформите текущий заказ вне зала', type: 'error', at: new Date().toISOString() });
      return;
    }
    if (!newDelivery) {
      returnTable.current = cart.tableId;
      if (draft) cart.moveDraftTo(NEW_DELIVERY_CART);
      else cart.selectTable(NEW_DELIVERY_CART);
      // PWA: a new delivery opens its menu and cart, where the tablet radio is hidden.
      useRadioVisibility.setState({ tabletMenuOpen: true });
    }
  }

  const cartSheet = (embedded: boolean) => (
    <CartSheet
      visible={(embedded || cartOpen) && !replacing}
      embedded={embedded}
      onClose={() => setCartOpen(false)}
      onSubmit={onSubmit}
      submitting={submitting}
      submitLabel={submitLabel}
      delivery={deliveryOrder}
      typeControl={canCreateDelivery && !activeOrderId && !editingOrderId ? <OrderTypeSelect value={newDelivery ? 'delivery' : 'dine_in'}
        disabled={submitting} onChange={switchOrderType} /> : undefined}
      roundTotal={roundCart}
      guests={phoneGuests}
    />
  );

  const menu = (
    <SafeAreaView style={styles.safe} edges={[]}>
      {tablet ? <View style={styles.tabletTitleRow}>
        <Text style={styles.tabletTitle} translate>Меню</Text>
        {deliveryOrder ? <Text style={styles.tabletDelivery} translate>Доставка</Text> : null}
      </View> : null}
      {editingOrderId ? (
        <View style={styles.editingBar}>
          <Text style={styles.editingLabel} translate>Редактирование {displayOrderNumber(editingOrderNumber ?? '')}</Text>
          <FastPressable disabled={tableSubmitting || editOrder.isPending} onPress={() => {
            cancelEditing();
            setCartOpen(false);
            if (!tablet) navigation.navigate('Orders', ORDERS_LIST);
          }} accessibilityRole="button" style={styles.editingCancelButton}><Text style={styles.editingCancel} translate>Отмена</Text></FastPressable>
        </View>
      ) : null}
      {tableId ? <OrderSourceControl order={menuOrder} conflict={sourceConflict} canChoose={!newDelivery || canCreateDelivery} disabled={submitting} /> : null}
      {/* Выбранный стол + поиск */}
      <View style={styles.searchRow}>
        {!tablet ? <FastPressable style={styles.tableChip}
          accessibilityRole="button" accessibilityLabel={deliveryOrder ? t('Доставка') : selectedOrder ? orderLocation(selectedOrder, t) : `${selectedTableLabel}${hallName ? ` · ${hallName}` : ''}`}
          disabled={tableSubmitting || deliveryOrder} onPress={() => setTablePickerOpen(true)}>
          {/* PWA CartPanel: tableLabel(table, t('Стол')) is a name, the dictionary never sees it. */}
          <Text style={styles.tableChipText} numberOfLines={1}>
            {deliveryOrder ? selectedOrder ? orderLocation(selectedOrder, t) : t('Доставка') : selectedTableLabel}
          </Text>
          {!deliveryOrder ? <PwaIcon name="chevronDown" size={14} color={colors.textMuted} strokeWidth={2} /> : null}
        </FastPressable> : null}
        <View style={styles.searchWrap}>
          <PwaIcon name="search" size={18} color={colors.textLight} strokeWidth={2} />
          <TextInput
            ref={searchInput}
            placeholder="Поиск блюда"
            placeholderTextColor={colors.textLight}
            value={search}
            onChangeText={setSearch}
            style={styles.searchInput}
          />
          <SearchClear value={search} onClear={() => setSearch('')} inputRef={searchInput} />
        </View>
      </View>

      {phoneGuests ? <GuestStrip guests={phoneGuests} lines={cartLines} disabled={tableSubmitting} /> : null}

      {/* Категории */}
      {/* The selected category slides like the radio channels (SlidingTabs), as in the PWA DishMenu. */}
      <SlidingTabs
        label={t('Категории')}
        translate={false}
        items={[{ key: 'all', label: t('Все') }, ...sortedCategories.map((category) => ({
          key: category.id,
          label: category.pathLabel || category.name,
        }))]}
        value={setsCategoryIds.has(categoryId) ? null : categoryId}
        onChange={(next) => {
          if (next !== 'all' && setsCategoryIds.has(next)) {
            if (tableId && !tableSubmitting) setSetPickerOpen(true);
            return;
          }
          setCategoryId(next);
        }}
        pressed
        draggable
        scroll={{ style: styles.categoryScroll, contentContainerStyle: styles.categoryRow }}
        pillStyle={styles.categoryPill}
        itemStyle={(active) => [styles.categoryChip, active && styles.categoryChipActive]}
        textStyle={(active) => [styles.categoryText, active && styles.categoryTextActive]}
      />

      {/* Блюда */}
      {dishes.isLoading ? (
        <><SplashHold /><Loading /></>
      ) : (
        <SwipeSwitch onSwipe={swipeCategory} enabled={swipeCategories.length > 1}>
        <FlatList
          data={filteredDishes}
          renderItem={renderDish}
          keyExtractor={dishKey}
          key={`menu-${menuGrid.columns}`}
          numColumns={menuGrid.columns}
          style={styles.menuList}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={styles.gridRow}
          removeClippedSubviews
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          windowSize={5}
          updateCellsBatchingPeriod={32}
          ListEmptyComponent={<Text style={styles.notFound} translate>Ничего не найдено</Text>}
        />
        </SwipeSwitch>
      )}

      {/* Бар корзины над нижней навигацией */}
      {replacing ? (
        <View style={styles.replacementBar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.replacementLabel} translate>Выберите блюдо на замену</Text>
            <Text style={styles.replacementName} numberOfLines={1}>
              {replacementTarget ? orderItemName(replacementTarget.item) : ''}
            </Text>
          </View>
          <FastPressable onPress={clearReplacement} style={styles.replacementCancel}>
            <Text style={styles.replacementCancelText} translate>Отмена</Text>
          </FastPressable>
        </View>
      ) : !tablet ? (
      <>
      <View style={styles.cartBar}>
        <FastPressable
          style={styles.cartInfo}
          disabled={count === 0 && !newDelivery}
          onPress={() => setCartOpen(true)}
        >
          <PwaIcon name="cart" size={22} color={colors.textSecondary} />
          <View>
            <Text style={styles.cartCount}>
              {count} {pozLabel(count)}
            </Text>
            <NumberTicker value={cartTotal} style={styles.cartTotal} digitHeight={17} />
          </View>
        </FastPressable>
        <Button
          title={submitLabel}
          onPress={() => onSubmit()}
          loading={submitting}
          disabled={count === 0}
          fontWeight="600"
          style={{ flex: 1, borderRadius: radius.sm, paddingHorizontal: 0 }}
        />
      </View>
      </>
      ) : null}

      {!tablet ? cartSheet(false) : null}

      <VariantSheet
        dish={variantDish}
        onClose={() => setVariantDish(null)}
        onAdd={(variant) => {
          if (variantDish) addSelectedLine({ dish: variantDish, variant, quantity: 1 });
          setVariantDish(null);
        }}
      />

      <WeightPickerSheet
        dish={weightDish}
        onClose={() => setWeightDish(null)}
        onAdd={(weightGrams) => {
          if (weightDish) addSelectedLine({ dish: weightDish, weightGrams, quantity: 1 });
          setWeightDish(null);
        }}
      />

      <SetPickerSheet
        visible={setPickerOpen}
        sets={sets}
        onClose={() => setSetPickerOpen(false)}
        onPick={(set) => {
          onAddSet(set, defaultSetComponents(set));
          setSetPickerOpen(false);
        }}
        onConfigure={setConfigSet}
      >
      <SetConfigSheet
        visible={!!configSet}
        set={configSet}
        menuDishes={menuDishes}
        categories={sortedCategories}
        onClose={() => setConfigSet(null)}
        onAdd={(set, components) => {
          onAddSet(set, components);
          setConfigSet(null);
          setSetPickerOpen(false);
        }}
      />
      </SetPickerSheet>

      {pendingModifiers && pendingModifiers.tableId === tableId && pendingModifiers.activeOrderId === activeOrderId &&
        pendingModifiers.editingOrderId === editingOrderId && pendingModifiers.replacement === replacementTarget ? (
        <ModifierPickerSheet line={pendingModifiers.line} onClose={() => setPendingModifiers(null)} onConfirm={(modifiers, variant) => {
          const current = useCart.getState();
          if (current.tableId === pendingModifiers.tableId && current.activeOrderId === pendingModifiers.activeOrderId &&
            current.editingOrderId === pendingModifiers.editingOrderId && useReplacement.getState().target === pendingModifiers.replacement) {
            // PWA WaiterApp: the size chosen in the picker goes to the cart with the additions.
            // No stock left for that size: keep the picker open so the chosen additions are not lost.
            if (addSelectedLine({ ...pendingModifiers.line, variant: variant ?? pendingModifiers.line.variant }, modifiers) === false) return;
          }
          setPendingModifiers(null);
        }} />
      ) : null}

      <TablePickerSheet visible={tablePickerOpen} newOrderOnly={choosingDineInTable} onClose={() => {
        setTablePickerOpen(false);
        if (choosingDineInTable) setCartOpen(true);
        setChoosingDineInTable(false);
      }} />
    </SafeAreaView>
  );

  if (!tablet) return menu;
  const { gap, tables, order } = tablet.columns;
  return (
    <View style={[styles.tabletWorkspace, { padding: gap, gap }]}>
      <View style={[styles.tabletPanel, { width: tables }]}>{tablet.tables}</View>
      <View style={[styles.tabletPanel, styles.tabletMenu]}>{menu}</View>
      <View style={[styles.tabletPanel, { width: order }]}>
        {activeOrderId && !cartLines.length && !editingOrderId ? (
          <OrderDetailScreen key={activeOrderId} inlineOrder={{
            orderId: activeOrderId,
            onClose: clearTable,
          }} />
        ) : !tableId && !canCreateDelivery ? (
          <EmptyState text="Выберите стол, чтобы открыть заказ" />
        ) : cartSheet(true)}
      </View>
    </View>
  );
}

/** «×» on the right of a waiter search field: shown only while there is text, clears it and keeps the focus. */
function SearchClear({ value, onClear, inputRef }: {
  value: string;
  onClear: () => void;
  inputRef: React.RefObject<TextInput | null>;
}) {
  const t = useT();
  if (!value) return null;
  return (
    <FastPressable
      accessibilityRole="button"
      accessibilityLabel={t('Очистить поиск')}
      hitSlop={8}
      onPress={() => {
        onClear();
        inputRef.current?.focus();
      }}
      style={styles.searchClear}
    >
      <PwaIcon name="close" size={18} color={colors.textLight} strokeWidth={2} />
    </FastPressable>
  );
}

function pozLabel(n: number): string {
  const a = Math.abs(n) % 100;
  const b = Math.abs(n) % 10;
  if (a > 10 && a < 20) return 'позиций';
  if (b === 1) return 'позиция';
  if (b >= 2 && b <= 4) return 'позиции';
  return 'позиций';
}

function orderItemName(item: { dishNameSnapshot: string; dishVariantNameSnapshot?: string | null }) {
  return item.dishVariantNameSnapshot
    ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}`
    : item.dishNameSnapshot;
}

const DishCard = memo(function DishCard({
  dish,
  width,
  qty,
  lineCount,
  disabled,
  onAdd,
  onDec,
}: {
  dish: Dish;
  width: number;
  qty: number;
  lineCount: number;
  disabled: boolean;
  onAdd: (dish: Dish) => void;
  onDec: (dish: Dish) => void;
}) {
  const hasVariants = dish.variants.length > 0;
  const active = qty > 0;
  const unit = minDishUnitPrice(dish);
  const originalUnit = hasVariants ? Math.min(...dish.variants.map((v) => Number(v.price))) : Number(dish.price);
  const hasDiscount = !hasVariants && unit !== originalUnit;
  const isOutOfStock = dish.trackInventory && (hasVariants
    ? dish.variants.every((variant) => typeof variant.stock === 'number' && variant.stock <= 0)
    : typeof dish.stock === 'number' && dish.stock <= 0);
  const isDisabled = disabled || isOutOfStock;
  const canDecrement = (!hasVariants && !dish.isWeighted && !dish.hasModifiers && !dish.allowIngredientExclusions) || lineCount === 1;

  return (
    <FastPressable
      disabled={isDisabled}
      onPress={() => onAdd(dish)}
      style={[styles.dish, { width }, active && styles.dishActive, isDisabled && styles.dishDisabled]}
    >
      {!dish.isAvailable ? (
        <View style={styles.unavailable}>
          <Text style={styles.unavailableText} translate>Недоступно</Text>
        </View>
      ) : isOutOfStock ? (
        <View style={[styles.unavailable, styles.stockUnavailable]}>
          <Text style={[styles.unavailableText, styles.stockUnavailableText]} translate>Нет в наличии</Text>
        </View>
      ) : null}
      <Text style={[styles.dishName, (!dish.isAvailable || isOutOfStock) && { paddingRight: 80 }]} numberOfLines={2}>
        {dish.name}
      </Text>
      {hasVariants ? (
        <Text style={styles.dishSub} numberOfLines={1}>
          {variantNamesLine(dish.variants)}
        </Text>
      ) : dish.isWeighted ? (
        <Text style={[styles.dishSub, styles.weightedSub]} numberOfLines={1} translate>Весовое</Text>
      ) : null}
      <View style={styles.dishBottom}>
        <Text style={styles.dishPrice} translate>
          {hasVariants ? `от ${money(unit)}` : money(unit)}
          {hasDiscount ? <Text style={styles.oldPrice}> {money(originalUnit)}</Text> : null}
        </Text>
        {active && canDecrement ? (
          <FastPressable
            style={styles.qtyBadge}
            hitSlop={QTY_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={`Убрать одну порцию: ${dish.name}`}
            onPress={(event) => {
              event.stopPropagation();
              onDec(dish);
            }}
          >
            <Text style={styles.qtyBadgeText}>{qty}</Text>
          </FastPressable>
        ) : active ? (
          <View style={styles.qtyCounter}>
            <Text style={styles.qtyCounterText}>{qty}</Text>
          </View>
        ) : null}
      </View>
    </FastPressable>
  );
}, (prev, next) =>
  prev.width === next.width &&
  prev.dish === next.dish &&
  prev.qty === next.qty &&
  prev.lineCount === next.lineCount &&
  prev.disabled === next.disabled &&
  prev.onAdd === next.onAdd &&
  prev.onDec === next.onDec
);

/** Лист выбора варианта/размера — радио-список как в PWA. */
function VariantSheet({
  dish,
  onClose,
  onAdd,
}: {
  dish: Dish | null;
  onClose: () => void;
  onAdd: (variant: DishVariant) => void;
}) {
  const t = useT();
  const md = useWindowDimensions().width >= 768;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const lastDishRef = React.useRef(dish);
  if (dish) lastDishRef.current = dish;
  const renderedDish = dish ?? lastDishRef.current;
  React.useEffect(() => setSelectedId(null), [dish]);
  if (!renderedDish) return null;
  const variants = renderedDish.variants.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const selected = variants.find((v) => v.id === selectedId) ?? null;

  return (
    <BottomSheet
      visible={!!dish}
      onClose={onClose}
      sheet
      animationPreset="variant"
      maxHeight={md ? undefined : '82%'}
      modal={448}
      dialogFrom={768}
      headerContent={<View style={[styles.variantHeader, md && styles.dialogHeader]}>
        <DialogTitleRow md={md} onClose={onClose}><Text style={styles.variantTitle}>{renderedDish.name}</Text></DialogTitleRow>
        <Text style={styles.variantHint} translate>Выберите размер</Text>
      </View>}
      bodyStyle={{ paddingVertical: 0 }}
      footerStyle={styles.variantFooter}
      footer={
        <Button title="Добавить" fontWeight="600" onPress={() => selected && onAdd(selected)} disabled={!selected} style={{ borderRadius: radius.sm }} />
      }
    >
      <SheetScrollView style={{ flexShrink: 1, minHeight: 0 }} showsVerticalScrollIndicator={false} contentContainerStyle={styles.variantList}
        accessibilityRole="radiogroup" accessibilityLabel={t('Выбор варианта')}>
        {variants.map((v) => {
          const isSel = v.id === selectedId;
          // Цена варианта с учётом скидки блюда (как в PWA VariantPickerSheet).
          const price = dishUnitPrice(v.price, renderedDish.discountType, renderedDish.discountValue);
          const isOutOfStock = renderedDish.trackInventory && typeof v.stock === 'number' && v.stock <= 0;
          return (
            <FastPressable
              key={v.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSel, disabled: !!isOutOfStock }}
              disabled={isOutOfStock}
              onPress={() => setSelectedId(v.id)}
              style={[styles.variant, isSel && styles.variantSel, isOutOfStock && styles.variantDisabled]}
            >
              <View style={[styles.radio, isSel && { borderColor: colors.primary }]}>
                {isSel ? <View style={styles.radioDot} /> : null}
              </View>
              <Text style={styles.variantName}>
                {v.name}
                {isOutOfStock ? <Text style={styles.variantOutOfStock} translate>  Нет в наличии</Text> : null}
              </Text>
              <Text style={styles.variantPrice}>{money(price)}</Text>
            </FastPressable>
          );
        })}
      </SheetScrollView>
    </BottomSheet>
  );
}

function SetPickerSheet({
  visible,
  sets,
  onClose,
  onPick,
  onConfigure,
  onDismiss,
  children,
}: {
  visible: boolean;
  sets: Dish[];
  onClose: () => void;
  onPick: (set: Dish) => void;
  onConfigure: (set: Dish) => void;
  onDismiss?: () => void;
  children?: React.ReactNode;
}) {
  const md = useWindowDimensions().width >= 768;
  const [selectedId, setSelectedId] = useState<string | null>(null);

  React.useEffect(() => {
    if (visible) setSelectedId(sets[0]?.id ?? null);
  }, [sets, visible]);

  const selected = sets.find((set) => set.id === selectedId) ?? null;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      sheet
      animationPreset="set"
      maxHeight={md ? undefined : '82%'}
      modal={md ? 576 : 448}
      dialogFrom={768}
      headerContent={<View style={[styles.setHeader, md && styles.dialogHeader]}>
        <DialogTitleRow md={md} onClose={onClose}><Text style={styles.setTitle} translate>Сеты</Text></DialogTitleRow>
        <Text style={styles.setHint} translate>Выберите сет</Text>
      </View>}
      bodyStyle={{ paddingVertical: 0 }}
      footerStyle={styles.variantFooter}
      footer={
        <View style={styles.setPickerFooter}>
          <Button
            title="Добавить"
            fontWeight="600"
            onPress={() => selected && onPick(selected)}
            disabled={!selected}
            style={styles.setPickerAddButton}
          />
        </View>
      }
    >
      {sets.length === 0 ? (
        <Text style={styles.notFound} translate>Сетов пока нет</Text>
      ) : (
        <SheetScrollView showsVerticalScrollIndicator={false} style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={styles.setList}>
          {sets.map((set) => {
            const selectedSet = set.id === selectedId;
            const count = (set.setComponents ?? []).reduce((sum, component) => sum + component.quantity, 0);
            return (
              <FastPressable
                key={set.id}
                onPress={() => setSelectedId(set.id)}
                style={[styles.setRow, selectedSet && styles.setRowSelected]}
              >
                <View style={[styles.radio, selectedSet && { borderColor: colors.primary }]}>
                  {selectedSet ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.setName} numberOfLines={1}>{set.name}</Text>
                  <Text style={styles.setSub} translate>{count} блюд</Text>
                </View>
                <Text style={styles.setPrice}>{money(cartUnitAmounts({ dish: set }).final)}</Text>
                <FastPressable
                  hitSlop={10}
                  onPress={(event) => {
                    event.stopPropagation();
                    onConfigure(set);
                  }}
                  style={styles.setEyeBtn}
                >
                  <PwaIcon name="eye" size={20} color={colors.textLight} strokeWidth={2} />
                </FastPressable>
              </FastPressable>
            );
          })}
        </SheetScrollView>
      )}
      {children}
    </BottomSheet>
  );
}

function SetConfigSheet({
  visible,
  set,
  menuDishes,
  categories,
  onClose,
  onAdd,
}: {
  visible: boolean;
  set: Dish | null;
  menuDishes: Dish[];
  categories: Category[];
  onClose: () => void;
  onAdd: (set: Dish, components: CartSetComponent[]) => void;
}) {
  const md = useWindowDimensions().width >= 768;
  const t = useT();
  const [components, setComponents] = useState<CartSetComponent[]>([]);
  const lastSetRef = React.useRef(set);
  if (set) lastSetRef.current = set;
  const renderedSet = set ?? lastSetRef.current;
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [variantDish, setVariantDish] = useState<Dish | null>(null);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('all');

  React.useEffect(() => {
    if (!set || !visible) return;
    setComponents(defaultSetComponents(set));
    setReplacingId(null);
    setVariantDish(null);
    setSearch('');
    setCategoryId('all');
  }, [set, visible]);

  // PWA: with the discount of the set's dish, like the cart will count it.
  const currentPrice = renderedSet ? cartUnitAmounts({ dish: renderedSet, set: { components } }).final : 0;
  const replacing = components.find((component) => component.componentId === replacingId) ?? null;
  const availableDishes = useMemo(() => menuDishes.filter((dish) => dish.isAvailable && !dish.isSet), [menuDishes]);
  const replacementCategories = useMemo(() => {
    const ids = new Set(availableDishes.map((dish) => dish.categoryId));
    return categories.filter((category) => ids.has(category.id));
  }, [availableDishes, categories]);
  const replacementOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return availableDishes.filter((dish) => {
      const byCat = categoryId === 'all' || dish.categoryId === categoryId;
      const bySearch = !q || dish.name.toLowerCase().includes(q);
      return byCat && bySearch;
    });
  }, [availableDishes, categoryId, search]);

  const patchComponent = (componentId: string, patch: Partial<CartSetComponent>) => {
    setComponents((current) => current.map((component) => (
      component.componentId === componentId ? { ...component, ...patch } : component
    )));
  };

  const toggleRemove = (component: CartSetComponent) => {
    patchComponent(
      component.componentId,
      component.action === 'removed'
        ? { action: 'default' }
        : { action: 'removed', finalDishId: undefined, finalVariantId: undefined, finalName: undefined, finalPrice: undefined },
    );
  };

  const resetComponent = (componentId: string) => {
    patchComponent(componentId, {
      action: 'default',
      finalDishId: undefined,
      finalVariantId: undefined,
      finalName: undefined,
      finalPrice: undefined,
    });
  };

  const applyReplacement = (dish: Dish, variant?: DishVariant) => {
    if (!replacingId) return;
    patchComponent(replacingId, {
      action: 'replaced',
      finalDishId: dish.id,
      finalVariantId: variant?.id,
      finalName: variant ? `${dish.name} ${variant.name}` : dish.name,
      finalPrice: variant?.price ?? dish.price,
    });
    setReplacingId(null);
    setVariantDish(null);
    setSearch('');
    setCategoryId('all');
  };

  // Выбор блюда на замену: если у блюда есть размеры — сначала показываем экран
  // выбора размера (как в PWA), иначе применяем сразу.
  const pickReplacementDish = (dish: Dish) => {
    if (dish.variants && dish.variants.length > 0) {
      setVariantDish(dish);
      return;
    }
    applyReplacement(dish);
  };

  if (!renderedSet) return null;
  const hasChanges = components.some((component) => component.action !== 'default');

  return (
    <>
      <BottomSheet
        visible={visible}
        onClose={onClose}
        sheet
        animationPreset="set"
        maxHeight={md ? undefined : '82%'}
        modal={md ? 576 : 448}
        dialogFrom={768}
        headerContent={<View style={[styles.setHeader, md && styles.dialogHeader]}>
          <DialogTitleRow md={md} onClose={onClose}><Text style={styles.setTitle} translate>Настроить сет</Text></DialogTitleRow>
        </View>}
        footerStyle={styles.variantFooter}
        bodyStyle={{ paddingTop: 0, paddingBottom: 0 }}
        footer={
            <Button
              title={hasChanges ? `${t('Добавить')} · ${money(currentPrice)}` : 'Добавить в заказ'}
              fontWeight="600"
              onPress={() => onAdd(renderedSet, components)}
              style={{ borderRadius: radius.sm }}
            />
        }
      >
        <View style={styles.setSummary}>
          <Text style={styles.setSummaryName} numberOfLines={1}>{renderedSet.name}</Text>
          <View style={styles.setSummaryPrices}>
            {hasChanges && Math.abs(Number(renderedSet.price) - currentPrice) > 0.01 ? (
              <Text style={styles.setSummaryOldPrice}>{money(renderedSet.price)}</Text>
            ) : null}
            <Text style={[styles.setSummaryPrice, !hasChanges && styles.setSummaryPricePlain]}>
              {money(currentPrice)}
            </Text>
          </View>
        </View>
        <Text style={styles.componentHint} translate>Состав сета ({components.length} позиций)</Text>
        <SheetScrollView showsVerticalScrollIndicator={false} style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={{ paddingTop: spacing.sm }}>
          <View style={styles.componentList}>
            {components.map((component) => {
              const removed = component.action === 'removed';
              const replaced = component.action === 'replaced';
              const delta = replaced
                ? (Number(component.finalPrice ?? 0) - Number(component.originalPrice)) * component.quantity
                : 0;
              return (
                <View
                  key={component.componentId}
                  style={[styles.componentRow, removed && styles.componentRowRemoved, replaced && styles.componentRowReplaced]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={[styles.componentName, removed && styles.componentRemovedText]}
                      numberOfLines={1}
                    >
                      {component.originalName}
                      {component.quantity > 1 ? ` ×${component.quantity}` : ''}
                    </Text>
                    {replaced ? (
                      <View style={styles.componentReplacementLine}>
                        <View style={styles.componentReplacementChip}>
                          <Text style={styles.componentReplacementChipText} numberOfLines={1}>→ {component.finalName}</Text>
                        </View>
                        {Math.abs(delta) > 0.01 ? (
                          <Text style={[styles.componentDelta, delta < 0 && { color: colors.success }]}>
                            {delta > 0 ? '+' : '−'}{money(Math.abs(delta))}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                  {removed || replaced ? (
                    <FastPressable onPress={() => resetComponent(component.componentId)} style={styles.componentTextButton}>
                      <Text style={styles.componentTextButtonPrimary} translate>{removed ? 'Вернуть' : 'Отменить'}</Text>
                    </FastPressable>
                  ) : (
                    <View style={styles.componentActions}>
                      {component.removable ? (
                        <FastPressable onPress={() => toggleRemove(component)} style={styles.componentTextButton}>
                          <Text style={styles.componentTextButtonDanger} translate>Убрать</Text>
                        </FastPressable>
                      ) : null}
                      {component.replaceable ? (
                        <FastPressable onPress={() => setReplacingId(component.componentId)} style={styles.componentTextButton}>
                          <Text style={styles.componentTextButtonPrimary} translate>Заменить</Text>
                        </FastPressable>
                      ) : null}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </SheetScrollView>
      <ReplacementPickerModal
        visible={!!replacingId}
        replacing={replacing}
        search={search}
        categoryId={categoryId}
        categories={replacementCategories}
        options={replacementOptions}
        variantDish={variantDish}
        onSearch={setSearch}
        onCategory={setCategoryId}
        onClose={() => {
          setReplacingId(null);
          setVariantDish(null);
        }}
        onPick={pickReplacementDish}
        onPickVariant={(variant) => variantDish && applyReplacement(variantDish, variant)}
        onBackFromVariant={() => setVariantDish(null)}
      />
      </BottomSheet>

    </>
  );
}

function ReplacementPickerModal({
  visible,
  replacing,
  search,
  categoryId,
  categories,
  options,
  variantDish,
  onSearch,
  onCategory,
  onClose,
  onPick,
  onPickVariant,
  onBackFromVariant,
}: {
  visible: boolean;
  replacing: CartSetComponent | null;
  search: string;
  categoryId: string;
  categories: Category[];
  options: Dish[];
  variantDish: Dish | null;
  onSearch: (value: string) => void;
  onCategory: (value: string) => void;
  onClose: () => void;
  onPick: (dish: Dish) => void;
  onPickVariant: (variant: DishVariant) => void;
  onBackFromVariant: () => void;
}) {
  const searchInput = useRef<TextInput>(null);
  return (
    <FullscreenSheet visible={visible} onClose={onClose} style={styles.replacementSafe}>
      <SafeAreaView style={styles.replacementSafe} edges={['top']}>
        <View style={styles.replacementHeader}>
          <FastPressable onPress={onClose} hitSlop={12} style={styles.replacementBack}>
            <PwaIcon name="chevronLeft" size={26} color={colors.textSecondary} strokeWidth={2.2} />
          </FastPressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.replacementTitle} translate>Выберите замену</Text>
            {replacing ? (
              <Text style={styles.replacementSubtitle} numberOfLines={1} translate>вместо: {replacing.originalName}</Text>
            ) : null}
          </View>
        </View>
        <View style={[styles.replacementContent, { flex: 1, minHeight: 0 }]}>
          <View style={styles.replacementSearch}>
            <PwaIcon name="search" size={17} color={colors.textLight} strokeWidth={2} />
            <TextInput
              ref={searchInput}
              placeholder="Поиск блюда"
              placeholderTextColor={colors.textLight}
              value={search}
              onChangeText={onSearch}
              style={styles.replacementSearchInput}
            />
            <SearchClear value={search} onClear={() => onSearch('')} inputRef={searchInput} />
          </View>
          <PillTabs
            items={[{ key: 'all', label: 'Все' }, ...categories.map((category) => ({ key: category.id, label: category.name , translate: false }))]}
            value={categoryId}
            onChange={onCategory}
            style={{ marginTop: spacing.sm, marginBottom: spacing.sm }}
          />
          <SheetScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <View style={styles.replacementGrid}>
              {options.map((dish) => {
                const hasVariants = dish.variants.length > 0;
                const hasDiscount = !hasVariants && dish.discountType !== 'none' && Number(dish.discountValue) > 0;
                const finalUnit = hasVariants
                  ? minDishUnitPrice(dish)
                  : dishUnitPrice(dish.price, dish.discountType, dish.discountValue);
                const isOutOfStock = dish.trackInventory && (hasVariants
                  ? dish.variants.every((v) => typeof v.stock === 'number' && v.stock <= 0)
                  : typeof dish.stock === 'number' && dish.stock <= 0);
                return (
                  <FastPressable
                    key={dish.id}
                    disabled={isOutOfStock}
                    onPress={() => onPick(dish)}
                    style={[styles.replacementDish, isOutOfStock && styles.dishDisabled]}
                  >
                    {isOutOfStock ? (
                      <View style={styles.unavailable}>
                        <Text style={styles.unavailableText} translate>Нет в наличии</Text>
                      </View>
                    ) : null}
                    <Text style={styles.replacementDishName} numberOfLines={2}>{dish.name}</Text>
                    {hasVariants ? (
                      <Text style={styles.replacementDishSub} numberOfLines={1}>{variantNamesLine(dish.variants)}</Text>
                    ) : null}
                    <Text style={styles.replacementDishPrice} translate>
                      {hasVariants ? `от ${money(finalUnit)}` : money(finalUnit)}
                      {hasDiscount ? <Text style={styles.oldPrice}> {money(dish.price)}</Text> : null}
                    </Text>
                  </FastPressable>
                );
              })}
            </View>
            {options.length === 0 ? <Text style={styles.notFound} translate>Ничего не найдено</Text> : null}
          </SheetScrollView>
        </View>
      </SafeAreaView>
      {/* Выбор размера блюда-замены — нижний лист с кнопкой «Заменить» (как в PWA). */}
      <InlineVariantSheet
        dish={variantDish}
        actionLabel="Заменить"
        onClose={onBackFromVariant}
        onAdd={onPickVariant}
      />
    </FullscreenSheet>
  );
}

/**
 * Нижний лист выбора размера, встроенный поверх полноэкранного листа замены.
 * Реализован как overlay (не отдельный RN Modal) — чтобы корректно рисоваться
 * над FullscreenSheet. Radio-список + кнопка действия, как VariantPickerSheet в PWA.
 */
/** PWA terminal-dialog title row: from md (768) the handle is hidden and an X closes the dialog. */
function DialogTitleRow({ md, onClose, children }: { md: boolean; onClose: () => void; children: React.ReactNode }) {
  return <View style={styles.dialogTitleRow}>
    <View style={styles.dialogTitle}>{children}</View>
    {md ? <FastPressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Закрыть" style={styles.dialogClose}>
      <PwaIcon name="close" size={20} color={colors.textMuted} />
    </FastPressable> : null}
  </View>;
}

function InlineVariantSheet({
  dish,
  actionLabel,
  onClose,
  onAdd,
}: {
  dish: Dish | null;
  actionLabel: string;
  onClose: () => void;
  onAdd: (variant: DishVariant) => void;
}) {
  const md = useWindowDimensions().width >= 768;
  const lastDish = React.useRef(dish);
  if (dish) lastDish.current = dish;
  const activeDish = dish ?? lastDish.current;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  React.useEffect(() => setSelectedId(null), [dish?.id]);
  const variants = activeDish?.variants.slice().sort((a, b) => a.sortOrder - b.sortOrder) ?? [];
  const selected = variants.find(v => v.id === selectedId) ?? null;
  return <BottomSheet visible={!!dish} onClose={onClose} modal={448} dialogFrom={768}
    headerContent={<View style={[styles.inlineHandleWrap, md && styles.dialogHeader]}>
      <DialogTitleRow md={md} onClose={onClose}><Text style={styles.inlineTitle}>{activeDish?.name}</Text></DialogTitleRow>
      <Text style={styles.inlineHint} translate>Выберите размер</Text>
    </View>}
    footer={<Button title={actionLabel} fontWeight="600" onPress={() => selected && onAdd(selected)} disabled={!selected} style={{ borderRadius: radius.sm }} />}>
          <SheetScrollView style={{ flexShrink: 1, minHeight: 0 }} showsVerticalScrollIndicator={false} contentContainerStyle={styles.inlineList}>
            {variants.map((v) => {
              const isSel = v.id === selectedId;
              const price = activeDish
                ? dishUnitPrice(v.price, activeDish.discountType, activeDish.discountValue)
                : v.price;
              const isOutOfStock = activeDish?.trackInventory && typeof v.stock === 'number' && v.stock <= 0;
              return (
                <FastPressable
                  key={v.id}
                  disabled={isOutOfStock}
                  onPress={() => setSelectedId(v.id)}
                  style={[styles.variant, isSel && styles.variantSel, isOutOfStock && styles.variantDisabled]}
                >
                  <View style={[styles.radio, isSel && { borderColor: colors.primary }]}>
                    {isSel ? <View style={styles.radioDot} /> : null}
                  </View>
                  <Text style={styles.variantName}>
                    {v.name}
                    {isOutOfStock ? <Text style={styles.variantOutOfStock} translate>  Нет в наличии</Text> : null}
                  </Text>
                  <Text style={styles.variantPrice}>{money(price)}</Text>
                </FastPressable>
              );
            })}
          </SheetScrollView>
  </BottomSheet>;
}


// The quantity button is drawn at 28 px (waiterLayout.roundButton) but reacts 12 px around it: the same 52 px area as before.
const QTY_HIT_SLOP = 12;

const styles = StyleSheet.create({
  categoryScroll: { flexGrow: 0, flexShrink: 0, marginBottom: spacing.md },
  categoryRow: { paddingHorizontal: spacing.md },
  categoryChip: { flexDirection: 'row', gap: 6, height: waiterLayout.pillHeight, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 14, borderRadius: waiterLayout.pillRadius, borderWidth: 1, borderColor: colors.border },
  categoryChipActive: { borderColor: 'transparent' },
  categoryPill: { borderRadius: waiterLayout.pillRadius, backgroundColor: colors.primary },
  categoryText: { fontSize: fontSize.tab, color: colors.textSecondary, fontWeight: '500' },
  categoryTextActive: { color: colors.white },
  tabletWorkspace: { flex: 1, flexDirection: 'row', backgroundColor: colors.background },
  tabletPanel: { minWidth: 0, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  tabletMenu: { flex: 1 },
  tabletTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  tabletTitle: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  tabletDelivery: { backgroundColor: colors.primarySoft, color: colors.primary, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: '500' },
  editingBar: { marginHorizontal: spacing.md, marginTop: spacing.sm, marginBottom: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.primaryFaint, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  editingLabel: { color: colors.primary, fontSize: fontSize.sm, flexShrink: 1 },
  // A full finger target inside the blue bar instead of a bare 14 px word.
  editingCancelButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, marginVertical: -6, marginRight: -6, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.white },
  editingCancel: { color: colors.primary, fontSize: fontSize.base, fontWeight: '600' },
  safe: { flex: 1, backgroundColor: colors.white },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    height: waiterLayout.inputHeight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  searchInput: { flex: 1, fontSize: fontSize.base, color: colors.textPrimary, padding: 0 },
  searchClear: { width: 28, height: 28, marginRight: -6, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  tableChip: {
    minWidth: 96,
    maxWidth: 112,
    flexShrink: 0,
    justifyContent: 'space-between',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: waiterLayout.inputHeight,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  tableChipText: { flexShrink: 1, minWidth: 0, fontSize: fontSize.tab, fontWeight: '500', color: colors.textPrimary },

  menuList: { flex: 1 },
  grid: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  gridRow: { gap: 10, marginBottom: 10 },
  dish: {
    width: '48.5%',
    height: waiterLayout.dishCardHeight,
    borderRadius: waiterLayout.dishCardRadius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  dishActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  dishDisabled: { opacity: 0.5 },
  dishName: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary, lineHeight: 20 },
  dishSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  weightedSub: { color: colors.primary, fontWeight: '500' },
  dishBottom: { marginTop: 'auto', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  dishPrice: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  oldPrice: { fontSize: 12, fontWeight: '400', color: colors.textLight, textDecorationLine: 'line-through' },
  // The count that takes one portion off: drawn at the old 28 px, but it is pressed many times in a row, so
  // hitSlop keeps the larger touch area of 0.3.18 (36 + 2 × 8 = 52 px).
  qtyBadge: {
    minWidth: waiterLayout.roundButton,
    height: waiterLayout.roundButton,
    borderRadius: waiterLayout.roundButton / 2,
    borderWidth: 1,
    borderColor: colors.red400,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  qtyBadgeText: { color: colors.red500, fontWeight: '600', fontSize: fontSize.tab },
  qtyCounter: {
    minWidth: waiterLayout.roundButton,
    height: waiterLayout.roundButton,
    borderRadius: waiterLayout.roundButton / 2,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  qtyCounterText: { color: colors.primary, fontWeight: '600', fontSize: 13 },
  unavailable: {
    position: 'absolute',
    right: 8,
    top: 8,
    backgroundColor: colors.slate100,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    zIndex: 1,
  },
  unavailableText: { fontSize: 11, color: colors.textMuted, fontWeight: '500' },
  stockUnavailable: { backgroundColor: colors.red100 },
  stockUnavailableText: { color: colors.red600 },
  notFound: { width: '100%', textAlign: 'center', color: colors.textMuted, fontSize: fontSize.sm, paddingVertical: spacing.xl },

  cartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    minHeight: waiterLayout.cartBarHeight,
  },
  cartInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    height: 48,
  },
  cartCount: { fontSize: 11, color: colors.textMuted, lineHeight: 14 },
  cartTotal: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  replacementBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  replacementLabel: { fontSize: fontSize.xs, color: colors.primary, fontWeight: '700' },
  replacementName: { marginTop: 2, fontSize: fontSize.sm, color: colors.textPrimary, fontWeight: '600' },
  replacementCancel: {
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  replacementCancelText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary },
  variantTitle: { fontSize: 20, fontWeight: '600', color: colors.textPrimary },
  // terminal-dialog header from md: md:pt-4, the title row «flex items-center justify-between gap-3», X rounded-lg p-1.
  dialogHeader: { paddingTop: spacing.lg },
  dialogTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  dialogTitle: { flex: 1, minWidth: 0 },
  dialogClose: { padding: 4, borderRadius: radius.sm },
  variantHeader: { paddingHorizontal: spacing.lg, paddingTop: 10, paddingBottom: spacing.sm },
  variantHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.slate300, marginBottom: spacing.lg },
  setHeader: { paddingHorizontal: spacing.lg, paddingTop: 10, paddingBottom: spacing.xs },
  setHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.slate300, marginBottom: spacing.md },
  setTitle: { fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  setHint: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  variantHint: { fontSize: fontSize.base, fontWeight: '500', color: colors.textSecondary, marginTop: spacing.md },
  variantList: { gap: spacing.sm, paddingTop: 4, paddingBottom: spacing.lg },
  variantFooter: { borderTopWidth: 0, paddingTop: spacing.sm, paddingBottom: spacing.lg },
  variant: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  variantSel: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  variantDisabled: { opacity: 0.5 },
  variantOutOfStock: { fontSize: fontSize.xs, fontWeight: '500', color: colors.red500 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.textLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  variantName: { flex: 1, fontSize: fontSize.md, fontWeight: '500', color: colors.textPrimary },
  variantPrice: { fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },
  setPickerFooter: {},
  setPickerAddButton: { width: '100%', borderRadius: radius.sm },
  setScroll: { maxHeight: 440 },
  setList: { gap: 6, paddingTop: 4, paddingBottom: spacing.md },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  setRowSelected: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  setName: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  setSub: { marginTop: 2, fontSize: fontSize.xs, color: colors.textMuted },
  setPrice: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  setEyeBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  setSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  setSummaryName: { flex: 1, fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  setSummaryPrices: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  setSummaryOldPrice: {
    fontSize: 13,
    fontWeight: '400',
    color: colors.textLight,
    textDecorationLine: 'line-through',
  },
  setSummaryPrice: { fontSize: fontSize.base, fontWeight: '600', color: colors.primary },
  setSummaryPricePlain: { color: colors.textPrimary },
  componentHint: { fontSize: 14, fontWeight: '500', color: colors.textSecondary, marginTop: spacing.md },
  componentList: { gap: spacing.xs, paddingBottom: spacing.md },
  componentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: spacing.sm,
  },
  componentRowRemoved: { backgroundColor: colors.background, opacity: 0.6 },
  componentRowReplaced: { borderColor: 'rgba(0,91,255,0.28)', backgroundColor: colors.primaryFaint },
  componentName: { fontSize: 14.5, color: colors.textPrimary, fontWeight: '400' },
  componentRemovedText: { color: colors.textLight, textDecorationLine: 'line-through' },
  componentReplacement: { marginTop: 2, fontSize: fontSize.xs, color: colors.primary, fontWeight: '600' },
  componentReplacementLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2, flexWrap: 'wrap' },
  componentReplacementChip: {
    maxWidth: 170,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  componentReplacementChipText: { fontSize: 12, color: colors.primary, fontWeight: '500' },
  componentDelta: { fontSize: 12, color: colors.danger, fontWeight: '500' },
  componentActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // «Отменить / Вернуть / Убрать / Заменить» in a set: 40 high, no longer a 26 px sliver of text.
  componentTextButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.sm },
  componentTextButtonPrimary: { fontSize: fontSize.sm, color: colors.primary, fontWeight: '500' },
  componentTextButtonDanger: { fontSize: fontSize.sm, color: colors.danger, fontWeight: '500' },
  sheetHint: { fontSize: fontSize.sm, color: colors.textMuted, marginBottom: spacing.sm },
  searchWrapInSheet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    height: waiterLayout.inputHeight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  replacementSafe: { flex: 1, backgroundColor: colors.white },
  replacementHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  replacementBack: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  replacementTitle: { fontSize: 15, color: colors.textPrimary, fontWeight: '600' },
  replacementSubtitle: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  replacementContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  replacementSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    height: waiterLayout.inputHeight,
    paddingHorizontal: spacing.md,
  },
  replacementSearchInput: { flex: 1, fontSize: fontSize.base, color: colors.textPrimary, padding: 0 },
  replacementGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 2, paddingBottom: spacing.md },
  replacementDish: {
    width: '48.5%',
    height: waiterLayout.dishCardHeight,
    borderRadius: waiterLayout.dishCardRadius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  replacementDishName: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary, lineHeight: 20 },
  replacementDishSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  replacementDishPrice: { marginTop: 'auto', fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },

  inlineBackdrop: { backgroundColor: 'rgba(0,0,0,0.4)' },
  inlineSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.card,
    borderTopLeftRadius: waiterLayout.sheetRadius,
    borderTopRightRadius: waiterLayout.sheetRadius,
    overflow: 'hidden',
  },
  inlineHandleWrap: { paddingTop: 10, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  inlineHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.slate300, marginBottom: spacing.lg },
  inlineTitle: { fontSize: fontSize.xl, fontWeight: '600', color: colors.textPrimary },
  inlineHint: { marginTop: spacing.md, fontSize: fontSize.base, fontWeight: '500', color: colors.textSecondary },
  inlineList: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: 4, paddingBottom: spacing.lg },
  inlineFooter: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg },
});
