import React from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { canIncreaseCartLine, cartLineKey, cartLineName, cartTotals, linePrice, tableGuestNumbers, useCart, type CartModifiers } from '@/store/cart';
import { POS_DISH_TONES, posLayout, usePos } from '@/theme/pos';
import type { CartLine, Dish, DishVariant, Order, OrderItem, OrderItemStatus } from '@/types';
import { displayOrderNumber, dishUnitPrice, minDishUnitPrice, money, orderItemDisplayName } from '@/utils/format';
import { setChanged } from '@/utils/set';
import { canRemoveGuest, lineGuestNumber } from '../GuestParts';
import type { MenuApi } from '../MenuScreen';
import { ModifierPickerSheet } from '../ModifierPickerSheet';
import type { DetailApi } from '../OrderDetailScreen';
import { PosOrderDetails } from './PosOrderDetails';
import { useBackButton } from './useBackButton';
import { PosKeyboard } from './PosKeyboard';
import { Chevron, IconBell, IconClose, IconGuestAdd, IconPencil, IconSearch, IconTrash } from './PosIcons';
import {
  dishOutOfStock, inactiveItem, menuCategoryScope, menuDishes, orderSide, orderTotal, paddedCells, shownActions, stepCheck, toggleSentItem,
  type PosAction, type PosSide,
} from './posModel';
import {
  ConfirmButton, DialogList, dialogListTile, Joined, PagedGrid, PosConfirm, PosDialog, PosEmpty, PosField, PosHead, PosInfo,
  PosNumberPad, PosPanel, PosRow, PosScreen, Tile, TileBlock, tileText, type GridCell,
} from './PosParts';

type Entry = 'search' | 'comment' | 'line-comment' | null;

/** Every dish of the order says where it is, in the words of the waiter's phone. */
const ITEM_STATUS: Record<OrderItemStatus, string> = {
  new: 'Ожидает', accepted: 'Готовится', cooking: 'Готовится', ready: 'Готово', served: 'Подано', rejected: 'Отказано', cancelled: 'Отменено',
};
const guestOf = (item: { guestNumber?: number | null }) => item.guestNumber ?? 1;

/** The order screen of the till (PWA PosOrder): the order on the left, categories and dishes as tiles on the right. */
export function PosOrder({
  menu, detail, order, ownsDraft, title, facts, time, editing, replacing, onBack, attentionCount, onAttention, typeLabel, onType,
  delivery, menuEnabled, actions, canSave, onBlockedSave, payable, onHandover, paidOutside, notice, guestMode,
}: {
  menu: MenuApi;
  /** Everything that can be done with the sent order. */
  detail?: DetailApi;
  /** The sent order of this table or check, if there is one. */
  order?: Order;
  /** false — an order that only is looked at (the last closed one): the draft of the table is not its own. */
  ownsDraft: boolean;
  title: string;
  /** Short facts under the title: the table, the hall, the waiter. */
  facts: string[];
  time?: string;
  editing: boolean;
  /** A rejected dish is being replaced: the next dish picked takes its place. */
  replacing: boolean;
  onBack: () => void;
  attentionCount: number;
  onAttention: () => void;
  typeLabel: string;
  /** Switches a new order between the hall and delivery. */
  onType?: () => void;
  delivery: boolean;
  menuEnabled: boolean;
  actions: PosAction[];
  canSave: boolean;
  onBlockedSave: () => void;
  payable: boolean;
  /** Заказ Atlas ждёт курьера: кассир вводит код выдачи, который называет курьер. */
  onHandover?: () => void;
  /** The order is paid in the delivery app (Atlas): how, in place of the payment tile. */
  paidOutside?: string;
  notice?: React.ReactNode;
  /** «Гостевая система»: the dishes of the table guest by guest. */
  guestMode: boolean;
}) {
  const t = useT();
  const c = usePos();
  const cart = useCart();
  const lines = React.useMemo(() => ownsDraft ? cart.lines : [], [cart.lines, ownsDraft]);
  const comment = ownsDraft && cart.commentOpen ? cart.comment : '';
  const [deletingGuest, setDeletingGuest] = React.useState<number | null>(null);
  // The menu is the working side; the details take its place only where nothing can be added.
  const [chosenSide, setSide] = React.useState<PosSide>('menu');
  const [itemIds, setItemIds] = React.useState<string[]>([]);
  const [entry, setEntry] = React.useState<Entry>(null);
  const [category, setCategory] = React.useState('all');
  const [lineKey, setLineKey] = React.useState<string | null>(null);
  const [portions, setPortions] = React.useState('');
  const [text, setText] = React.useState('');
  const [modifierLine, setModifierLine] = React.useState<CartLine | null>(null);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const list = React.useRef<ScrollViewInstance>(null);
  const viewport = React.useRef({ height: 0, offset: 0 });
  useBackButton(() => setEntry(null), !!entry);

  const lineIndex = lineKey ? lines.findIndex((candidate) => cartLineKey(candidate) === lineKey) : -1;
  const line = lines[lineIndex] as CartLine | undefined;
  const showOrder = !!order && !editing;
  const hasDetails = showOrder && !!detail && !replacing;
  const side = orderSide(chosenSide, { line: !!line, hasDetails, menuEnabled });

  const tones = React.useMemo(() => new Map(menu.categories.map(({ id }, index) => [id, POS_DISH_TONES[index % POS_DISH_TONES.length]])), [menu.categories]);
  const activeCategory = menu.categories.find(({ id }) => id === category);
  const shownDishes = React.useMemo(() => entry === 'search' ? menuDishes(menu.dishes, null, text)
    : menuDishes(menu.dishes, category === 'all' ? null : menuCategoryScope(menu.categories, category), ''),
  [category, entry, menu.categories, menu.dishes, text]);

  // A dish added from the menu lands at the end of the list: keep it in sight.
  const scrollDown = React.useRef(true);
  React.useEffect(() => { scrollDown.current = true; }, [lines.length]);
  // Prices, additions and sizes belong to one source: another one closes what was being set up.
  React.useEffect(() => setModifierLine(null), [menu.source, order?.id]);

  const guestView = guestMode && !delivery;
  const sentItems = showOrder ? order.items : undefined;
  const guestList = !guestView ? [] : menu.guests?.list ?? tableGuestNumbers(sentItems ?? [], lines);

  const draftFinal = cartTotals(lines, menu.roundTotal).total;
  const draftCount = lines.reduce((sum, item) => sum + item.quantity, 0);
  const total = orderTotal(showOrder ? order : undefined, { count: lines.length, final: draftFinal });
  const checks = detail?.checks ?? [];
  const checkIndex = order ? checks.findIndex(({ id }) => id === order.id) : -1;
  const splitChecks = checks.length > 1 && checkIndex >= 0;

  const openDetails = (ids: string[]) => { setItemIds(ids); setSide('details'); };
  const closeLine = () => { setLineKey(null); setSide('menu'); };
  const scrollBy = (direction: 1 | -1) => {
    const { height, offset } = viewport.current;
    list.current?.scrollTo({ y: Math.max(0, offset + direction * (height - posLayout.bar)), animated: true });
  };

  function openEntry(next: Exclude<Entry, null>) {
    setText(next === 'line-comment' ? line?.comment ?? '' : next === 'comment' ? comment : '');
    setEntry(next);
  }

  function saveComment() {
    if (entry === 'line-comment') {
      // The comment belongs to this dish only and goes to its kitchen ticket.
      if (lineIndex >= 0) cart.setComment(lineIndex, text.trim());
    } else {
      cart.setOrderComment(text.trim());
      cart.setCommentOpen(text.trim().length > 0);
    }
    setEntry(null);
  }

  const dishCell = (dish: Dish): GridCell => {
    const hasVariants = dish.variants.length > 0;
    const price = hasVariants ? minDishUnitPrice(dish) : dishUnitPrice(dish.price, dish.discountType, dish.discountValue);
    const outOfStock = dishOutOfStock(dish);
    const off = !menuEnabled || !dish.isAvailable || outOfStock;
    const count = ownsDraft ? menu.quantities[dish.id] ?? 0 : 0;
    return { key: dish.id, render: () => (
      <Tile square minHeight={0} fill={tones.get(dish.categoryId) ?? POS_DISH_TONES[0]} disabled={off} onPress={() => menu.addDish(dish)}
        style={[styles.cell, off && styles.cellOff]}>
        {(ink) => <>
          {count > 0 ? <View pointerEvents="none" style={[styles.countCorner, { borderTopColor: c.inkFill }]} /> : null}
          {count > 0 ? <Text style={[styles.count, { color: c.inkOn }]}>{count}</Text> : null}
          <Text numberOfLines={3} style={[tileText(ink), styles.cellName]}>{dish.name}</Text>
          <Text numberOfLines={1} style={styles.cellSub}>
            {!dish.isAvailable ? t('Недоступно') : outOfStock ? t('Нет в наличии') : hasVariants ? `${t('от')} ${money(price)}` : money(price)}
          </Text>
        </>}
      </Tile>
    ) };
  };

  const categoryCell = (id: string, name: string, translate = false): GridCell => {
    // A category of sets opens their own list; there is nothing to look at while the menu is closed.
    const sets = menu.setCategoryIds.has(id);
    return { key: id, render: () => <Tile square minHeight={0} lines={3} translate={translate} kind={category === id ? 'accent' : 'plain'} pressed={category === id}
      disabled={sets && !menuEnabled} onPress={() => sets ? menu.openSets() : setCategory(id)} style={styles.cell} textStyle={styles.cellName}>{name}</Tile> };
  };

  const modifiers = <ModifierPickerSheet editing line={modifierLine} onClose={() => setModifierLine(null)}
    onConfirm={(value: CartModifiers, variant?: DishVariant) => {
      if (modifierLine) cart.setLineModifiers(cartLineKey(modifierLine), value, variant);
      setModifierLine(null);
    }} />;

  if (entry) {
    const searching = entry === 'search';
    const forLine = entry === 'line-comment';
    return (
      <PosScreen keyboard>
        <PosRow>
          <Tile fixed onPress={() => setEntry(null)}>Назад</Tile>
          <PosInfo style={styles.entryInfo} title={searching ? title : forLine && line ? cartLineName(line) : t('Комментарий к заказу')} />
          <PosField key={entry} value={text} onChangeText={setText} maxLength={searching ? 60 : 300}
            placeholder={searching ? 'Поиск блюда' : forLine ? 'Например: без лука, поострее' : 'Например: без лука, гость торопится'}
            accessibilityLabel={t(searching ? 'Поиск блюда' : forLine ? 'Комментарий к блюду' : 'Комментарий к заказу')}
            returnKeyType={searching ? 'search' : 'done'} onSubmitEditing={searching ? undefined : saveComment} />
          <Tile fixed onPress={() => setText('')}>Очистить</Tile>
          {searching ? <Tile fixed label="Закрыть поиск" onPress={() => setEntry(null)}>{(ink) => <IconClose color={ink} />}</Tile>
            : <Tile fixed kind="green" onPress={saveComment}>Готово</Tile>}
        </PosRow>
        {!searching ? <PosPanel><View style={styles.entryHint}><Text style={[styles.entryText, { color: c.muted }]}>
          {text || t(forLine ? 'Комментарий увидят на кухне или в баре рядом с этим блюдом.' : 'Комментарий увидят кухня и бар вместе с заказом.')}</Text></View></PosPanel>
          : shownDishes.length ? <PagedGrid cells={shownDishes.map(dishCell)} columns={5} resetKey={text} label={t('Найденные блюда')} />
          : <PosEmpty>Ничего не найдено</PosEmpty>}
        <PosKeyboard onKey={(key) => setText((value) => (value + key).slice(0, searching ? 60 : 300))} onBackspace={() => setText((value) => value.slice(0, -1))} />
      </PosScreen>
    );
  }

  const { shown, more } = shownActions(actions);
  const locked = !!line && (line.editAllowed === false || line.cancelAllowed === false);
  const configurable = !!line && (line.dish.hasModifiers || line.dish.allowIngredientExclusions
    || !!line.modifierSelections?.length || !!line.excludedIngredientIds?.length);
  const lineTile = (label: string, onPress: (() => void) | undefined, options: { kind?: 'accent' | 'red'; disabled?: boolean; pressed?: boolean } = {}) =>
    <Tile key={label} grow square minHeight={0} onPress={onPress} {...options}>{label}</Tile>;
  const lineTiles = line ? [
    lineTile('Кол-во', undefined, { kind: 'accent' }),
    lineTile('Удалить', () => { cart.remove(lineIndex); closeLine(); }, { kind: 'red', disabled: locked }),
    ...(delivery ? [] : [lineTile('С собой', () => cart.setTakeaway(lineIndex, !line.takeaway), { kind: line.takeaway ? 'accent' : undefined, pressed: !!line.takeaway })]),
    lineTile('Комментарий', () => openEntry('line-comment'), { kind: line.comment ? 'accent' : undefined, disabled: line.editAllowed === false }),
    ...(configurable ? [lineTile('Добавки и состав', () => setModifierLine(line), { disabled: locked })] : []),
  ] : [];

  return (
    <PosScreen>
      <PosRow>
        <Tile fixed onPress={onBack}>{editing ? 'Отмена' : 'Назад'}</Tile>
        <PosInfo title={title} aside={time} facts={facts} />
        <Tile style={styles.type} disabled={!onType} translate={false} onPress={onType ?? noop}>{typeLabel}</Tile>
        <Tile fixed label={`${t('Требуют внимания')}: ${attentionCount}`} onPress={onAttention}>
          {(ink) => <><IconBell color={ink} /><Text style={tileText(ink)}>{attentionCount}</Text></>}
        </Tile>
        <Tile fixed label="Поиск блюда" disabled={!menuEnabled} onPress={() => openEntry('search')}>{(ink) => <IconSearch color={ink} />}</Tile>
      </PosRow>
      {notice}

      <View style={styles.body}>
        <View style={styles.orderColumn}>
          <Joined style={styles.checks}>
            {/* The arrows step through the bills of a split order: with one bill there is nothing to step through. */}
            {splitChecks ? <Tile fixed square label="Предыдущий чек" disabled={detail!.busy} onPress={() => detail!.openCheck(stepCheck(checks, checkIndex, -1))}>
              {(ink) => <Chevron direction="left" color={ink} />}</Tile> : null}
            <Tile grow square lines={1} translate={!splitChecks}>
              {splitChecks ? `${t('Чек')} ${checkIndex + 1} ${t('из')} ${checks.length}` : order ? 'Весь заказ' : 'Новый заказ'}
            </Tile>
            {splitChecks ? <Tile fixed square label="Следующий чек" disabled={detail!.busy} onPress={() => detail!.openCheck(stepCheck(checks, checkIndex, 1))}>
              {(ink) => <Chevron direction="right" color={ink} />}</Tile> : null}
          </Joined>

          <ScrollView ref={list} style={styles.list} contentContainerStyle={styles.listBody} showsVerticalScrollIndicator={false} scrollEventThrottle={32}
            onLayout={(event) => { viewport.current.height = event.nativeEvent.layout.height; }}
            onScroll={(event) => { viewport.current.offset = event.nativeEvent.contentOffset.y; }}
            onContentSizeChange={() => {
              if (!scrollDown.current) return;
              scrollDown.current = false;
              list.current?.scrollToEnd({ animated: false });
            }}>
            {showOrder ? <GroupLine label={`${t('Заказ')} ${displayOrderNumber(order.orderNumber)}`} sum={money(order.finalAmount)}
              count={order.items.reduce((sum, item) => sum + (inactiveItem(item) ? 0 : item.quantity), 0)}
              onPress={hasDetails ? () => openDetails([]) : undefined} /> : null}
            {guestView ? <>
              {guestList.map((number) => {
                const sent = (sentItems ?? []).filter((item) => guestOf(item) === number);
                const picked = lines.filter((item) => lineGuestNumber(item) === number);
                const sum = sent.reduce((value, item) => value + (inactiveItem(item) ? 0 : Number(item.finalPrice)), 0)
                  + picked.reduce((value, item) => value + linePrice(item), 0);
                const current = number === menu.guests?.current;
                const ink = current ? c.onColor : c.ink;
                return (
                  <View key={number} style={[styles.guest, { borderColor: current ? c.accent : 'transparent' }]}>
                    <View style={[styles.guestHead, { backgroundColor: current ? c.accent : c.tile }]}>
                      <FastPressable accessibilityRole="button" accessibilityState={{ selected: current }} disabled={!menuEnabled || !menu.guests}
                        onPress={() => menu.guests?.select(number)} style={styles.guestName}>
                        <Text style={[styles.guestText, { color: ink }]}>{t('Гость')} {number}</Text>
                        <Text style={[styles.guestSum, { color: ink }]}>{money(sum)}</Text>
                      </FastPressable>
                      {/* A guest with dishes sent stays until those dishes are cancelled: no bin, as on the waiter's phone. */}
                      {menuEnabled && menu.guests && canRemoveGuest(menu.guests, number) ? <FastPressable accessibilityRole="button"
                        accessibilityLabel={`${t('Удалить гостя')} ${number}`} onPress={() => setDeletingGuest(number)} style={styles.guestRemove}>
                        <IconTrash color={ink} />
                      </FastPressable> : null}
                    </View>
                    {sent.map(sentLine)}
                    {picked.map(pickedLine)}
                    {!sent.length && !picked.length ? <Text translate style={[styles.guestEmpty, { color: c.muted }]}>
                      {current && menuEnabled ? 'Выберите блюда из меню' : 'Пока без блюд'}</Text> : null}
                  </View>
                );
              })}
              {menuEnabled && menu.guests ? <FastPressable accessibilityRole="button" onPress={menu.guests.add} style={styles.addGuest}>
                <IconGuestAdd color={c.link} /><Text translate style={[styles.guestText, { color: c.link }]}>Добавить гостя</Text>
              </FastPressable> : null}
              {comment && !showOrder ? <SubLine text={`${t('Комментарий')}: ${comment}`} /> : null}
            </> : <>
              {showOrder ? order.items.map(sentLine) : null}
              {showOrder && order.comment ? <SubLine text={`${t('Комментарий')}: ${order.comment}`} /> : null}
              {lines.length > 0 || !showOrder ? <GroupLine draft count={draftCount} sum={money(draftFinal)}
                label={t(editing ? 'Изменение заказа' : showOrder ? 'Новые позиции' : 'Новый заказ')} /> : null}
              {lines.map(pickedLine)}
              {comment && !showOrder ? <SubLine text={`${t('Комментарий')}: ${comment}`} /> : null}
              {!lines.length && !showOrder ? <PosEmpty>{menuEnabled ? 'Выберите блюда из меню' : 'Заказ пуст'}</PosEmpty> : null}
            </>}
          </ScrollView>

          <PosRow>
            <Joined style={styles.scroller}>
              <Tile grow square label="Прокрутить вверх" onPress={() => scrollBy(-1)}>{(ink) => <Chevron direction="up" color={ink} />}</Tile>
              <Tile grow square label="Прокрутить вниз" onPress={() => scrollBy(1)}>{(ink) => <Chevron direction="down" color={ink} />}</Tile>
            </Joined>
            {showOrder ? <Tile grow disabled={!hasDetails || !menuEnabled} onPress={() => side === 'details' ? setSide('menu') : openDetails([])}>
              {side === 'details' ? 'Меню' : 'Действия'}</Tile>
              : <Tile grow disabled={!menuEnabled} onPress={() => openEntry('comment')}>
                {(ink) => <>{comment ? <IconPencil color={ink} /> : null}<Text translate style={tileText(ink)}>Комментарий</Text></>}</Tile>}
          </PosRow>

          {onHandover && showOrder
            // Зелёная плитка с суммой — только когда курьер отдаёт деньги; оплаченный онлайн заказ просто выдают.
            ? <PayTile label="Выдать по коду" sum={order?.externalPayment === 'courier' ? total : undefined} onPress={onHandover} />
            : detail?.courierPaid && showOrder && ownsDraft ? <PayTile label="Курьер оплатил" sum={total} onPress={detail.courierPaid} />
            : payable && showOrder && !lines.length ? <PayTile label="Оплата" sum={total} onPress={detail?.pay} disabled={detail?.busy} />
            : <PayTile label={paidOutside && showOrder ? paidOutside : 'Итого'} sum={total} outside={!!paidOutside && showOrder} />}
        </View>

        <View style={styles.wideColumn}>
          {side === 'details' ? <PosOrderDetails detail={detail!} itemIds={itemIds} onSelectItems={setItemIds} actions={actions} /> : <>
            <View style={styles.body}>
              <View style={styles.sideColumn}>
                <PosHead>{side === 'line' ? cartLineName(line!) : t('Меню')}</PosHead>
                {side === 'line' ? <TileBlock columns={2}>
                  {lineTiles}
                  {Array.from({ length: paddedCells(lineTiles.length, 8, 2) }, (_, index) => <Tile key={`empty-${index}`} grow square minHeight={0} />)}
                </TileBlock> : <PagedGrid columns={2} label={t('Категории')} cells={[
                  categoryCell('all', 'Все блюда', true),
                  ...menu.categories.map(({ id, name, pathLabel }) => categoryCell(id, pathLabel || name)),
                ]} />}
              </View>
              <View style={styles.mainColumn}>
                <PosHead dark>{side === 'line' ? t('Кол-во порций') : activeCategory ? activeCategory.pathLabel || activeCategory.name : t('Все блюда')}</PosHead>
                {side === 'line' ? <PosNumberPad key={lineKey} value={portions} onChange={setPortions} maxLength={3} />
                  : shownDishes.length ? <PagedGrid columns={3} cells={shownDishes.map(dishCell)} resetKey={category} label={t('Блюда')} />
                  : <PosEmpty>{menu.loading ? 'Загрузка…' : 'В этой категории пока нет блюд'}</PosEmpty>}
              </View>
            </View>
            {side === 'line' ? <PosRow>
              <Tile grow kind="red" onPress={closeLine}>Отмена</Tile>
              <Tile grow kind="green" onPress={() => { cart.setQuantity(lineIndex, Number(portions) || 0); closeLine(); }}>Готово</Tile>
            </PosRow> : shown.length > 0 || menuEnabled ? <PosRow>
              {shown.map(({ key, label, onPress, disabled, active }) =>
                <Tile key={key} action kind={active ? 'accent' : 'plain'} pressed={active} disabled={disabled} onPress={onPress}>{label}</Tile>)}
              {more.length ? <Tile action onPress={() => setMoreOpen(true)}>Ещё</Tile> : null}
              {menuEnabled ? <Tile grow kind="save" busy={menu.submitting} disabled={!lines.length}
                onPress={() => canSave ? menu.submit() : onBlockedSave()}>{menu.submitLabel}</Tile> : <Tile grow />}
            </PosRow> : null}
          </>}
        </View>
      </View>

      {moreOpen ? <PosDialog title="Действия с заказом" onClose={() => setMoreOpen(false)}>
        <DialogList>{more.map(({ key, label, onPress, disabled, active }) => <Tile key={key} square kind={active ? 'accent' : 'plain'}
          disabled={disabled} style={dialogListTile} onPress={() => { setMoreOpen(false); onPress(); }}>{label}</Tile>)}</DialogList>
      </PosDialog> : null}
      {deletingGuest !== null ? deleteGuestDialog(deletingGuest) : null}
      {modifiers}
    </PosScreen>
  );

  function deleteGuestDialog(guest: number) {
    const sent = (sentItems ?? []).filter((item) => guestOf(item) === guest && !inactiveItem(item));
    const close = () => setDeletingGuest(null);
    return <PosConfirm title="Удаление гостя" onClose={close} actions={<>
      {sent.length ? <ConfirmButton kind="accent" disabled={!hasDetails} onPress={() => { openDetails(sent.map(({ id }) => id)); close(); }}>Выбрать блюда гостя</ConfirmButton>
        : <ConfirmButton kind="red" onPress={() => { menu.guests?.remove(guest); close(); }}>Удалить</ConfirmButton>}
      <ConfirmButton onPress={close}>Отменить</ConfirmButton>
    </>}>
      {sent.length ? `${t('У гостя')} ${guest} ${t('есть отправленные блюда. Сначала отмените их в действиях с заказом — потом гостя можно будет удалить.')}`
        : `${t('Уверены, что хотите удалить гостя')} ${guest} ${t('вместе с блюдами, которые он заказал?')}`}
    </PosConfirm>;
  }

  /** A dish already sent: picked here to act on it, with where it is now under its name. */
  function sentLine(item: OrderItem) {
    const open = side === 'details';
    const selected = open && itemIds.includes(item.id);
    const struck = inactiveItem(item);
    const ink = selected ? c.inkOn : c.ink;
    const status = selected ? c.selectedNote : itemStatusColor(item.status);
    return (
      <View key={item.id}>
        <FastPressable accessibilityRole="button" accessibilityState={{ selected, disabled: !hasDetails }} disabled={!hasDetails}
          onPress={() => openDetails(toggleSentItem(itemIds, item.id, open))}
          style={[styles.line, selected && { backgroundColor: c.inkFill }]}>
          <View style={styles.lineMain}>
            <Text numberOfLines={1} style={[styles.lineText, { color: struck && !selected ? c.muted : ink }, struck && styles.struck]}>{orderItemDisplayName(item)}</Text>
            <View style={styles.itemStatus}>
              <View style={[styles.dot, { backgroundColor: status }]} />
              <Text translate numberOfLines={1} style={[styles.note, { color: status }]}>{ITEM_STATUS[item.status]}</Text>
            </View>
          </View>
          <Text style={[styles.lineCount, { color: ink }]}>{item.quantity}</Text>
          <Text numberOfLines={1} style={[styles.lineSum, { color: ink }]}>{money(item.finalPrice)}</Text>
        </FastPressable>
        <LineNotes item={item} takeaway={!!item.takeaway} />
      </View>
    );
  }

  /** A dish picked but not sent yet: a touch opens its tiles; «−» and «+» stand beside the quantity of the open one. */
  function pickedLine(item: CartLine) {
    const key = cartLineKey(item);
    const index = lines.indexOf(item);
    const name = cartLineName(item);
    const open = side === 'line' && key === lineKey;
    const ink = open ? c.inkOn : c.ink;
    const step = (label: string, sign: string, disabled: boolean, next: number) => (
      <FastPressable accessibilityRole="button" accessibilityLabel={`${t(label)}: ${name}`} disabled={disabled} hitSlop={6}
        onPress={() => { cart.setQuantity(index, next); setPortions(String(next)); }} style={[styles.step, { backgroundColor: c.tile }]}>
        <Text style={[styles.stepText, { color: disabled ? c.off : c.ink }]}>{sign}</Text>
      </FastPressable>
    );
    return (
      <View key={key}>
        <FastPressable accessibilityRole="button" accessibilityState={{ selected: open }} style={[styles.line, open && { backgroundColor: c.inkFill }]}
          onPress={() => { setLineKey(key); setPortions(String(item.quantity)); setSide('line'); }}>
          <Text numberOfLines={1} style={[styles.lineMain, styles.lineText, { color: ink }]}>{name}</Text>
          <View style={styles.quantity}>
            {open ? step('Убрать порцию', '−', item.editAllowed === false || item.cancelAllowed === false, item.quantity - 1) : null}
            <Text style={[styles.quantityText, { color: ink }]}>{item.quantity}</Text>
            {open ? step('Добавить порцию', '+', !canIncreaseCartLine(item), item.quantity + 1) : null}
          </View>
          <Text numberOfLines={1} style={[styles.lineSum, { color: ink }]}>{money(linePrice(item))}</Text>
        </FastPressable>
        {item.set && setChanged(item) ? <SubLine text={t('Состав изменён')} /> : null}
        <LineNotes item={item} takeaway={!!item.takeaway && !delivery} />
        {item.repeatUnavailable ? <SubLine text={t('Для новых порций выберите доступные добавки и состав.')} /> : null}
        {item.restrictionReason ? <SubLine text={item.restrictionReason} /> : null}
      </View>
    );
  }

  function itemStatusColor(status: OrderItemStatus) {
    return status === 'new' ? c.itemNew : status === 'accepted' || status === 'cooking' ? c.itemCooking : status === 'ready' ? c.green
      : status === 'served' ? c.itemServed : status === 'rejected' ? c.itemRejected : c.muted;
  }
}

const noop = () => undefined;

/** «Заказ №…», «Новый заказ»: the line above the dishes, with their count and sum. */
function GroupLine({ label, count, sum, draft = false, onPress }: { label: string; count: number; sum: string; draft?: boolean; onPress?: () => void }) {
  const c = usePos();
  const ink = { color: c.ink };
  return <FastPressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress}
    style={[styles.line, { backgroundColor: draft ? c.greenDark : c.tile }]}>
    <Text numberOfLines={1} style={[styles.lineMain, styles.lineText, styles.strong, ink]}>{label}</Text>
    <Text style={[styles.lineCount, styles.strong, ink]}>{count}</Text>
    <Text numberOfLines={1} style={[styles.lineSum, styles.strong, ink]}>{sum}</Text>
  </FastPressable>;
}

function LineNotes({ item, takeaway }: { item: Pick<OrderItem | CartLine, 'modifierSelections' | 'excludedIngredientNames' | 'comment'>; takeaway: boolean }) {
  const t = useT();
  return <>
    {item.modifierSelections?.map((option) => <SubLine key={option.optionId}
      text={option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : `+ ${option.name} ×${option.quantity}`} />)}
    {item.excludedIngredientNames?.map((name) => <SubLine key={name} text={`${t('Без')} ${name}`} />)}
    {takeaway ? <SubLine text={t('С собой')} /> : null}
    {item.comment ? <SubLine text={item.comment} /> : null}
  </>;
}

function SubLine({ text }: { text: string }) {
  const c = usePos();
  return <View style={styles.sub}>
    <View style={[styles.subName, { borderLeftColor: c.ink }]}><Text numberOfLines={1} style={[styles.note, { color: c.muted }]}>{text}</Text></View>
  </View>;
}

function PayTile({ label, sum, outside = false, disabled, onPress }: { label: string; /** Without a sum the tile is a step, not a payment. */ sum?: number; outside?: boolean; disabled?: boolean; onPress?: () => void }) {
  const c = usePos();
  return <Tile kind={outside ? 'dark' : sum === undefined ? 'accent' : 'green'} disabled={disabled} onPress={onPress} style={[styles.pay, outside && { borderWidth: 2, borderColor: c.green }]}>
    {(tileInk) => {
      const ink = { color: outside ? c.green : tileInk };
      return <><Text translate style={[styles.payText, ink]}>{label}</Text>{sum === undefined ? null : <Text style={[styles.payText, ink]}>{money(sum)}</Text>}</>;
    }}
  </Tile>;
}

const styles = StyleSheet.create({
  type: { flexBasis: 190, flexShrink: 1, flexGrow: 0 },
  body: { flex: 1, flexDirection: 'row', gap: posLayout.gap, minHeight: 0 },
  orderColumn: { flex: 37, gap: posLayout.gap, minWidth: 0, minHeight: 0 },
  wideColumn: { flex: 62.5, gap: posLayout.gap, minWidth: 0, minHeight: 0 },
  sideColumn: { flex: 24.5, gap: posLayout.joined, minWidth: 0, minHeight: 0 },
  mainColumn: { flex: 37, gap: posLayout.joined, minWidth: 0, minHeight: 0 },
  checks: { flexShrink: 0 },
  scroller: { flex: 2 },
  list: { flex: 1, minHeight: 0 },
  listBody: { flexGrow: 1, gap: posLayout.joined },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: posLayout.bar, paddingVertical: 6, paddingHorizontal: 10 },
  lineMain: { flex: 1, minWidth: 0 },
  lineText: { fontSize: 15 },
  strong: { fontWeight: '500' },
  struck: { textDecorationLine: 'line-through' },
  lineCount: { width: 44, textAlign: 'center', fontSize: 15 },
  lineSum: { width: 92, textAlign: 'right', fontSize: 15 },
  itemStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  note: { flexShrink: 1, fontSize: 13 },
  sub: { minHeight: 26, justifyContent: 'center', paddingVertical: 2, paddingRight: 10, paddingLeft: 22 },
  subName: { paddingLeft: 10, borderLeftWidth: 1 },
  quantity: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 44 },
  quantityText: { minWidth: 20, textAlign: 'center', fontSize: 15 },
  step: { width: 34, height: 34, borderRadius: posLayout.radius, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 20, lineHeight: 24, fontWeight: '600' },
  guest: { gap: posLayout.joined, borderWidth: 2, borderRadius: 8, overflow: 'hidden' },
  guestHead: { flexDirection: 'row', alignItems: 'stretch' },
  guestName: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 10 },
  guestText: { fontSize: 15, fontWeight: '600', letterSpacing: 0.3, textTransform: 'uppercase' },
  guestSum: { fontSize: 15, fontWeight: '500' },
  guestRemove: { width: 48, alignItems: 'center', justifyContent: 'center', opacity: 0.85 },
  guestEmpty: { paddingVertical: 12, paddingHorizontal: 10, fontSize: 14 },
  addGuest: { minHeight: posLayout.bar, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 },
  pay: { flexShrink: 0, justifyContent: 'space-between', paddingHorizontal: 14 },
  payText: { flexShrink: 1, fontSize: 18, fontWeight: '500' },
  cell: { flex: 1, flexDirection: 'column', gap: 4, paddingVertical: 6, paddingHorizontal: 8, overflow: 'hidden' },
  cellOff: { opacity: 0.45 },
  cellName: { flexShrink: 1, lineHeight: 18 },
  cellSub: { fontSize: 14, color: 'rgba(255, 255, 255, 0.72)' },
  countCorner: { position: 'absolute', top: 0, right: 0, width: 0, height: 0, borderTopWidth: 26, borderLeftWidth: 26, borderLeftColor: 'transparent' },
  count: { position: 'absolute', top: 0, right: 2, fontSize: 11, lineHeight: 14, fontWeight: '700' },
  entryInfo: { flex: 0, width: 240, flexShrink: 1 },
  entryHint: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  entryText: { fontSize: 15, textAlign: 'center' },
});
