import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CartLine, CartSetComponent, Category, Dish, DishVariant, Order } from '@/types';
import { dishUnitPrice, displayOrderNumber, minDishUnitPrice, money, orderItemDisplayName, roundOrderAmount } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { menuCategoryScope } from '@/lib/menu-category-scope';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { canIncreaseCartLine, cartLineAmounts, cartLineKey, cartLineName, cartSetChanged, cartTotals, currentTableGuest, tableGuestNumbers, useCart } from '../cart';
import { ModifierPicker } from '../ModifierPicker';
import type { OrderPanelPos } from '../OrderPanel';
import { SetConfigSheet, SetPickerSheet, defaultSetComponents } from '../SetSheets';
import { WeightPickerSheet } from '../WeightPickerSheet';
import { PosKeyboard, PosNumberPad } from './PosKeyboard';
import { Chevron, IconBell, IconClose, IconGuestAdd, IconPencil, IconSearch, IconTrash, PagedGrid } from './PosParts';

export type PosAction = { key: string; label: string; onClick: () => void; disabled?: boolean; active?: boolean };
type Side = 'menu' | 'details' | 'line';
type Entry = 'search' | 'comment' | 'line-comment' | null;

const TONES = ['blue', 'green', 'orange', 'navy', 'plum', 'teal'] as const;
/** Every dish of the order says where it is, in the words of the waiter's phone; pos.css colours it by status. */
const ITEM_STATUS: Record<Order['items'][number]['status'], string> = {
  new: 'Ожидает', accepted: 'Готовится', cooking: 'Готовится', ready: 'Готово', served: 'Подано', rejected: 'Отказано', cancelled: 'Отменено',
};
const inactive = (item: Order['items'][number]) => item.status === 'cancelled' || item.status === 'rejected';

/** The order screen of the terminal: the order on the left, categories and dishes as tiles on the right. */
export function PosOrder({
  title, facts, time, backLabel = 'Назад', onBack, attentionCount, onAttention, typeLabel, onType, order, details, editing, replacing,
  roundTotal, delivery, menuEnabled, categories, dishes, quantities, onAdd, onAddSet, actions, saveLabel, saving, canSave,
  onSave, onBlockedSave, onPay, onCourierPaid, onHandover, paidOutside, checks, onSelectCheck, notice, guestMode = false,
}: {
  title: string;
  /** Short facts under the title: the table, the hall, the waiter. */
  facts: string[];
  time?: string;
  backLabel?: string;
  onBack: () => void;
  attentionCount: number;
  onAttention: () => void;
  typeLabel: string;
  /** Switches a new order between the hall and delivery. */
  onType?: () => void;
  /** The sent order of this table or check, if there is one. */
  order?: Order;
  /** Everything that can be done with a sent order, as tiles; the dishes it acts on are picked in the list here. */
  details?: (pos: OrderPanelPos) => ReactNode;
  editing: boolean;
  /** A rejected dish is being replaced: the next dish picked takes its place. */
  replacing: boolean;
  roundTotal?: boolean;
  delivery: boolean;
  menuEnabled: boolean;
  categories: Category[];
  dishes: Dish[];
  quantities: Record<string, number>;
  onAdd: (dish: Dish, variant?: DishVariant, weightGrams?: number) => void;
  onAddSet: (set: Dish, components: CartSetComponent[]) => void;
  actions: PosAction[];
  saveLabel: string;
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  onBlockedSave: () => void;
  onPay?: () => void;
  /** The order is paid in the delivery app (Atlas): how, in place of the payment button. */
  paidOutside?: string;
  /** Заказ Atlas с оплатой курьеру: курьер отдаёт кассиру наличные, забирая заказ. */
  onCourierPaid?: () => void;
  /** Заказ Atlas ждёт курьера: кассир вводит код выдачи, который называет курьер. */
  onHandover?: () => void;
  /** Checks the order was split into; the arrows above the list walk through them. */
  checks: Order[];
  onSelectCheck: (id: string) => void;
  notice?: ReactNode;
  /** «Гостевая система»: блюда стола по гостям, кнопка «Добавить гостя». */
  guestMode?: boolean;
  /** Печать счёта (или чека оплаченного заказа) прямо с кассы. */
}) {
  const t = useT();
  const { lines, comment, commentOpen, setQuantity, remove, setLineTakeaway, setLineModifiers, setLineComment, setComment, setCommentOpen,
    inc, dec, guest, guests, setGuest, addGuest, removeGuest } = useCart();
  const [deletingGuest, setDeletingGuest] = useState<number | null>(null);
  // The menu is the working side; the details take its place only where nothing can be added.
  const [chosenSide, setSide] = useState<Side>('menu');
  const [orderItemIds, setOrderItemIds] = useState<string[]>([]);
  const [entry, setEntry] = useState<Entry>(null);
  const [category, setCategory] = useState('all');
  const [lineKey, setLineKey] = useState<string | null>(null);
  const [portions, setPortions] = useState('');
  const [text, setText] = useState('');
  const [variantDish, setVariantDish] = useState<Dish | null>(null);
  const [weightDish, setWeightDish] = useState<Dish | null>(null);
  const [setPickerOpen, setSetPickerOpen] = useState(false);
  const [configSet, setConfigSet] = useState<Dish | null>(null);
  const [modifierLine, setModifierLine] = useState<CartLine | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const line = lineKey ? lines.find((candidate) => cartLineKey(candidate) === lineKey) : undefined;
  const showOrder = !!order && !editing;
  const hasDetails = showOrder && !!details && !replacing;
  const side: Side = chosenSide === 'line' ? (line ? 'line' : 'menu')
    : chosenSide === 'details' ? (hasDetails ? 'details' : 'menu') : menuEnabled || !hasDetails ? 'menu' : 'details';

  const sets = useMemo(() => dishes.filter((dish) => dish.isSet), [dishes]);
  const setCategoryIds = useMemo(() => new Set(sets.map((set) => set.categoryId)), [sets]);
  const menuDishes = useMemo(() => dishes.filter((dish) => !dish.isSet), [dishes]);
  const tones = useMemo(() => new Map(categories.map(({ id }, index) => [id, TONES[index % TONES.length]])), [categories]);
  const activeCategory = categories.find(({ id }) => id === category);
  const shownDishes = useMemo(() => {
    const query = entry === 'search' ? text.trim().toLowerCase() : '';
    const scope = entry === 'search' || category === 'all' ? null : menuCategoryScope(categories, category);
    const matching = menuDishes.filter((dish) => (!scope || scope.has(dish.categoryId)) && (!query || dish.name.toLowerCase().includes(query)));
    return [...matching.filter((dish) => dish.isAvailable), ...matching.filter((dish) => !dish.isAvailable)];
  }, [menuDishes, categories, category, entry, text]);

  // A dish added from the menu lands at the end of the list: keep it in sight.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lines.length]);

  // Guests of the table: the first always, those with dishes sent or picked, and those just added.
  const guestView = guestMode && !delivery;
  const sentItems = showOrder ? order!.items : undefined;
  const guestList = useMemo(() => guestView ? tableGuestNumbers(sentItems ?? [], lines, guests) : [], [guestView, sentItems, lines, guests]);
  const currentGuest = guestView ? currentTableGuest(guestList, guest) : undefined;
  useEffect(() => {
    if (currentGuest !== undefined && currentGuest !== guest) setGuest(currentGuest);
  }, [currentGuest, guest, setGuest]);

  const draft = cartTotals(lines, roundTotal);
  const orderAmount = order ? Number(order.finalAmount) : 0;
  const total = !showOrder ? draft.final : !lines.length ? orderAmount
    : order!.roundOrderTotal ? roundOrderAmount(orderAmount + Number(order!.roundingAmount ?? 0) + draft.final) : orderAmount + draft.final;
  const payable = !!onPay && showOrder && !lines.length;
  const checkIndex = order ? checks.findIndex(({ id }) => id === order.id) : -1;
  const stepCheck = (direction: 1 | -1) => onSelectCheck(checks[(checkIndex + direction + checks.length) % checks.length].id);

  function pickDish(dish: Dish) {
    if (dish.isWeighted) setWeightDish(dish);
    else if (dish.variants.length > 0 && !dish.hasModifiers && !dish.allowIngredientExclusions) setVariantDish(dish);
    else onAdd(dish);
  }

  function dishCell(dish: Dish) {
    const hasVariants = dish.variants.length > 0;
    const price = hasVariants ? minDishUnitPrice(dish) : dishUnitPrice(dish.price, dish.discountType, dish.discountValue);
    const outOfStock = dish.trackInventory && (hasVariants
      ? dish.variants.every((variant) => typeof variant.stock === 'number' && variant.stock <= 0)
      : typeof dish.stock === 'number' && dish.stock <= 0);
    const count = quantities[dish.id] ?? 0;
    return (
      <button key={dish.id} type="button" className="pos-tile pos-cell" data-tone={tones.get(dish.categoryId)}
        data-marked={count > 0 ? '' : undefined} disabled={!menuEnabled || !dish.isAvailable || outOfStock} onClick={() => pickDish(dish)}>
        {count > 0 && <span className="pos-cell-count">{count}</span>}
        <span className="pos-cell-name">{dish.name}</span>
        <span className="pos-cell-sub">
          {!dish.isAvailable ? t('Недоступно') : outOfStock ? t('Нет в наличии') : hasVariants ? `${t('от')} ${money(price)}` : money(price)}
        </span>
      </button>
    );
  }

  function openLine(target: CartLine) {
    setLineKey(cartLineKey(target));
    setPortions(String(target.quantity));
    setSide('line');
  }

  function closeLine() {
    setLineKey(null);
    setSide('menu');
  }

  function applyPortions() {
    if (line) setQuantity(cartLineKey(line), Number(portions) || 0);
    closeLine();
  }

  function openEntry(next: Exclude<Entry, null>) {
    setText(next === 'line-comment' ? line?.comment ?? '' : next === 'comment' && commentOpen ? comment : '');
    setEntry(next);
  }

  function saveComment() {
    if (entry === 'line-comment') {
      // The comment belongs to this dish only and goes to its kitchen ticket.
      if (line) setLineComment(cartLineKey(line), text.trim());
    } else {
      setComment(text.trim());
      setCommentOpen(text.trim().length > 0);
    }
    setEntry(null);
  }

  const sheets = <>
    {/* One touch on a variant adds it, like a dish tile. */}
    <Modal open={!!variantDish} title={variantDish?.name ?? ''} onClose={() => setVariantDish(null)} panelClassName="max-w-2xl">
      {variantDish && <div className="space-y-2 py-2">
        <h4 className="pos-menu-group">{t('Выберите размер')}</h4>
        <div className="pos-menu-grid">
          {variantDish.variants.map((variant) => {
            const outOfStock = variantDish.trackInventory && typeof variant.stock === 'number' && variant.stock <= 0;
            return <button key={variant.id} type="button" className="pos-tile" disabled={outOfStock}
              onClick={() => { onAdd(variantDish, variant); setVariantDish(null); }}>
              <span className="pos-cell-name">{variant.name}</span>
              <span className="pos-cell-sub">{outOfStock ? t('Нет в наличии')
                : money(dishUnitPrice(variant.price, variantDish.discountType, variantDish.discountValue))}</span>
            </button>;
          })}
        </div>
      </div>}
    </Modal>
    <WeightPickerSheet dish={weightDish} onClose={() => setWeightDish(null)} onAdd={(weightGrams) => {
      if (weightDish) onAdd(weightDish, undefined, weightGrams);
      setWeightDish(null);
    }} />
    <SetPickerSheet open={setPickerOpen} sets={sets} onClose={() => setSetPickerOpen(false)}
      onPick={(set) => { onAddSet(set, defaultSetComponents(set)); setSetPickerOpen(false); }}
      onConfigure={(set) => { setSetPickerOpen(false); setConfigSet(set); }} />
    <SetConfigSheet open={!!configSet} set={configSet} menuDishes={menuDishes} categories={categories} onClose={() => setConfigSet(null)}
      onAdd={(components) => {
        if (configSet) onAddSet(configSet, components);
        setConfigSet(null);
      }} />
    {modifierLine && <ModifierPicker editing line={modifierLine} onClose={() => setModifierLine(null)} onConfirm={(modifiers, variant) => {
      setLineModifiers(cartLineKey(modifierLine), modifiers, variant);
      setModifierLine(null);
    }} />}
  </>;

  if (entry) {
    const searching = entry === 'search';
    return (
      <div className="pos">
        <div className="pos-row">
          <button type="button" className="pos-tile pos-tile--fixed" onClick={() => setEntry(null)}>{t('Назад')}</button>
          <div className="pos-info" style={{ flex: '0 1 240px' }}>
            <span className="pos-info-title">{searching ? title : entry === 'line-comment' && line ? cartLineName(line) : t('Комментарий к заказу')}</span>
          </div>
          <input className="pos-search" autoFocus value={text} maxLength={searching ? 60 : 300}
            placeholder={t(searching ? 'Поиск блюда' : entry === 'line-comment' ? 'Например: без лука, поострее' : 'Например: без лука, гость торопится')}
            aria-label={t(searching ? 'Поиск блюда' : entry === 'line-comment' ? 'Комментарий к блюду' : 'Комментарий к заказу')}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !searching) saveComment(); }} />
          <button type="button" className="pos-tile pos-tile--fixed" onClick={() => setText('')}>{t('Очистить')}</button>
          {searching
            ? <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Закрыть поиск')} onClick={() => setEntry(null)}><IconClose /></button>
            : <button type="button" className="pos-tile pos-tile--fixed pos-tile--green" onClick={saveComment}>{t('Готово')}</button>}
        </div>
        {!searching ? <div className="pos-panel"><p className="pos-empty">{text || t(entry === 'line-comment' ? 'Комментарий увидят на кухне или в баре рядом с этим блюдом.'
          : 'Комментарий увидят кухня и бар вместе с заказом.')}</p></div>
          : shownDishes.length ? <PagedGrid cells={shownDishes.map(dishCell)} columns={5} resetKey={text} label={t('Найденные блюда')} />
            : <p className="pos-empty">{t('Ничего не найдено')}</p>}
        <PosKeyboard onKey={(key) => setText((value) => value + key)} onBackspace={() => setText((value) => value.slice(0, -1))} />
        {sheets}
      </div>
    );
  }

  const configurable = !!line && (line.dish.hasModifiers || line.dish.allowIngredientExclusions
    || !!line.modifierSelections?.length || !!line.excludedIngredientIds?.length);
  const locked = !!line && (line.editAllowed === false || line.cancelAllowed === false);
  const lineTiles = line ? [
    <span key="quantity" className="pos-tile pos-tile--accent">{t('Кол-во')}</span>,
    <button key="remove" type="button" className="pos-tile pos-tile--red" disabled={locked}
      onClick={() => { remove(cartLineKey(line)); closeLine(); }}>{t('Удалить')}</button>,
    ...(delivery ? [] : [<button key="takeaway" type="button" aria-pressed={!!line.takeaway}
      className={`pos-tile${line.takeaway ? ' pos-tile--accent' : ''}`}
      onClick={() => setLineTakeaway(cartLineKey(line), !line.takeaway)}>{t('С собой')}</button>]),
    <button key="comment" type="button" className={`pos-tile${line.comment ? ' pos-tile--accent' : ''}`} disabled={line.editAllowed === false}
      onClick={() => openEntry('line-comment')}>{t('Комментарий')}</button>,
    ...(configurable ? [<button key="modifiers" type="button" className="pos-tile" disabled={locked}
      onClick={() => setModifierLine(line)}>{t('Добавки и состав')}</button>] : []),
  ] : [];
  while (line && lineTiles.length < 8) lineTiles.push(<span key={`empty-${lineTiles.length}`} className="pos-tile" />);

  const shownActions = actions.length > 2 ? actions.slice(0, 1) : actions;
  const moreActions = actions.length > 2 ? actions.slice(1) : [];
  const actionTile = ({ key, label, onClick, disabled, active }: PosAction) => (
    <button key={key} type="button" disabled={disabled} aria-pressed={active}
      className={`pos-tile pos-tile--action${active ? ' pos-tile--accent' : ''}`} onClick={onClick}>{t(label)}</button>
  );

  return (
    <div className="pos">
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--fixed" onClick={onBack}>{t(backLabel)}</button>
        <div className="pos-info">
          <div className="pos-info-line">
            <span className="pos-info-title">{title}</span>
            {time && <span className="pos-info-sub">{time}</span>}
          </div>
          {facts.length > 0 && <div className="pos-info-sub">{facts.map((fact) => <span key={fact}>{fact}</span>)}</div>}
        </div>
        <button type="button" className="pos-tile pos-tile--type" disabled={!onType} onClick={onType}>{typeLabel}</button>
        <button type="button" className="pos-tile pos-tile--fixed" aria-label={`${t('Требуют внимания')}: ${attentionCount}`} onClick={onAttention}>
          <IconBell />{attentionCount}
        </button>
        <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Поиск блюда')} disabled={!menuEnabled}
          onClick={() => openEntry('search')}><IconSearch /></button>
      </div>
      {notice}

      <div className="pos-body">
        <div className="pos-col pos-col--order">
          <div className="pos-joined pos-row">
            {/* The arrows step through the bills of a split order: with one bill there is nothing to step through. */}
            {checks.length > 1 && <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Предыдущий чек')}
              onClick={() => stepCheck(-1)}><Chevron direction="left" /></button>}
            <span className="pos-tile pos-tile--grow" aria-live="polite">
              {checks.length > 1 && checkIndex >= 0 ? `${t('Чек')} ${checkIndex + 1} ${t('из')} ${checks.length}` : t(order ? 'Весь заказ' : 'Новый заказ')}
            </span>
            {checks.length > 1 && <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Следующий чек')}
              onClick={() => stepCheck(1)}><Chevron direction="right" /></button>}
          </div>

          <div ref={list} className="pos-list">
            {guestView ? <>
              {showOrder && <button type="button" className="pos-line pos-line--group" disabled={!hasDetails}
                onClick={() => { setOrderItemIds([]); setSide('details'); }}>
                <span className="pos-line-name">{t('Заказ')} {displayOrderNumber(order!.orderNumber)}</span>
                <span>{order!.items.reduce((sum, item) => sum + (inactive(item) ? 0 : item.quantity), 0)}</span>
                <span>{money(order!.finalAmount)}</span>
              </button>}
              {guestList.map((number) => {
                const sent = (sentItems ?? []).filter((item) => (item.guestNumber ?? 1) === number);
                const picked = lines.filter((item) => (item.guestNumber ?? 1) === number);
                const sum = sent.reduce((total, item) => total + (inactive(item) ? 0 : Number(item.finalPrice)), 0)
                  + picked.reduce((total, item) => total + cartLineAmounts(item).final, 0);
                const current = number === currentGuest;
                return (
                  <section key={number} className="pos-guest" data-current={current || undefined} aria-label={`${t('Гость')} ${number}`}>
                    <div className="pos-guest-head">
                      <button type="button" className="pos-guest-name" aria-pressed={current} disabled={!menuEnabled}
                        onClick={() => setGuest(number)}>
                        <span>{t('Гость')} {number}</span>
                        <span>{money(sum)}</span>
                      </button>
                      {/* A guest with dishes sent stays until those dishes are cancelled: no bin, as on the waiter's phone. */}
                      {menuEnabled && guestList.length > 1 && !sent.some((item) => !inactive(item)) && <button type="button" className="pos-guest-remove" title={t('Удалить гостя')}
                        aria-label={`${t('Удалить гостя')} ${number}`} onClick={() => setDeletingGuest(number)}><IconTrash /></button>}
                    </div>
                    {sent.map(sentLine)}
                    {picked.map(pickedLine)}
                    {!sent.length && !picked.length && <p className="pos-guest-empty">
                      {t(current && menuEnabled ? 'Выберите блюда из меню' : 'Пока без блюд')}</p>}
                  </section>
                );
              })}
              {menuEnabled && <button type="button" className="pos-add-guest" onClick={() => addGuest(Math.max(...guestList) + 1, guestList)}>
                <IconGuestAdd />{t('Добавить гостя')}
              </button>}
              {commentOpen && comment && !showOrder && <SubLine text={`${t('Комментарий')}: ${comment}`} />}
            </> : <>
            {showOrder && <>
              <button type="button" className="pos-line pos-line--group" disabled={!hasDetails}
                onClick={() => { setOrderItemIds([]); setSide('details'); }}>
                <span className="pos-line-name">{t('Заказ')} {displayOrderNumber(order!.orderNumber)}</span>
                <span>{order!.items.reduce((sum, item) => sum + (inactive(item) ? 0 : item.quantity), 0)}</span>
                <span>{money(order!.finalAmount)}</span>
              </button>
              {order!.items.map(sentLine)}
              {order!.comment && <SubLine text={`${t('Комментарий')}: ${order!.comment}`} />}
            </>}

            {(lines.length > 0 || !showOrder) && (
              <div className="pos-line pos-line--group pos-line--draft">
                <span className="pos-line-name">{t(editing ? 'Изменение заказа' : showOrder ? 'Новые позиции' : 'Новый заказ')}</span>
                <span>{draft.count}</span>
                <span>{money(draft.final)}</span>
              </div>
            )}
            {lines.map(pickedLine)}
            {commentOpen && comment && !showOrder && <SubLine text={`${t('Комментарий')}: ${comment}`} />}
            {!lines.length && !showOrder && <p className="pos-empty">{t(menuEnabled ? 'Выберите блюда из меню' : 'Заказ пуст')}</p>}
            </>}
          </div>

          <div className="pos-row">
            <div className="pos-joined" style={{ flex: '2 1 0' }}>
              <button type="button" className="pos-tile pos-tile--grow" aria-label={t('Прокрутить вверх')}
                onClick={() => list.current?.scrollBy({ top: -(list.current.clientHeight - 52), behavior: 'smooth' })}><Chevron direction="up" /></button>
              <button type="button" className="pos-tile pos-tile--grow" aria-label={t('Прокрутить вниз')}
                onClick={() => list.current?.scrollBy({ top: list.current.clientHeight - 52, behavior: 'smooth' })}><Chevron direction="down" /></button>
            </div>
            {showOrder
              ? <button type="button" className="pos-tile pos-tile--grow" disabled={!hasDetails || !menuEnabled}
                onClick={() => { setOrderItemIds([]); setSide(side === 'details' ? 'menu' : 'details'); }}>{t(side === 'details' ? 'Меню' : 'Действия')}</button>
              : <button type="button" className="pos-tile pos-tile--grow" disabled={!menuEnabled} onClick={() => openEntry('comment')}>
                {commentOpen && comment ? <IconPencil /> : null}{t('Комментарий')}
              </button>}
          </div>

          <div className="pos-pay-row">
          {onHandover && showOrder
            // Зелёная плитка с суммой — только когда курьер отдаёт деньги; оплаченный онлайн заказ просто выдают.
            ? <button type="button" className={`pos-tile pos-pay ${order?.externalPayment === 'courier' ? 'pos-tile--green' : 'pos-tile--accent'}`} onClick={onHandover}>
              <span>{t('Выдать по коду')}</span>{order?.externalPayment === 'courier' && <span>{money(total)}</span>}
            </button>
            : onCourierPaid && showOrder
            ? <button type="button" className="pos-tile pos-tile--green pos-pay" onClick={onCourierPaid}>
              <span>{t('Курьер оплатил')}</span><span>{money(total)}</span>
            </button>
            : payable
            ? <button type="button" className="pos-tile pos-tile--green pos-pay" onClick={onPay}>
              <span>{t('Оплата')}</span><span>{money(total)}</span>
            </button>
            : <div className={`pos-tile pos-pay ${paidOutside && showOrder ? 'pos-tile--paid-outside' : 'pos-tile--green'}`} role="status">
              <span>{t(paidOutside && showOrder ? paidOutside : 'Итого')}</span><span>{money(total)}</span>
            </div>}
          </div>
        </div>

        <div className="pos-col pos-col--wide">
          {side === 'details' ? details!({ itemIds: orderItemIds, onSelectItems: setOrderItemIds, actions }) : (
            <div className="pos-body">
              <div className="pos-col pos-col--side">
                <div className="pos-head"><span>{side === 'line' ? cartLineName(line!) : t('Меню')}</span></div>
                {side === 'line'
                  ? <div className="pos-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gridAutoRows: 'minmax(0, 1fr)' }}>{lineTiles}</div>
                  : <PagedGrid columns={2} label={t('Категории')} cells={[
                    <button key="all" type="button" aria-pressed={category === 'all'}
                      className={`pos-tile pos-cell${category === 'all' ? ' pos-tile--accent' : ''}`} onClick={() => setCategory('all')}>
                      <span className="pos-cell-name">{t('Все блюда')}</span>
                    </button>,
                    ...categories.map(({ id, name, pathLabel }) => (
                      <button key={id} type="button" aria-pressed={category === id}
                        className={`pos-tile pos-cell${category === id ? ' pos-tile--accent' : ''}`}
                        disabled={setCategoryIds.has(id) && !menuEnabled}
                        onClick={() => setCategoryIds.has(id) ? setSetPickerOpen(true) : setCategory(id)}>
                        <span className="pos-cell-name">{pathLabel || name}</span>
                      </button>
                    )),
                  ]} />}
              </div>
              <div className="pos-col pos-col--main">
                <div className="pos-head pos-head--dark">
                  <span>{side === 'line' ? t('Кол-во порций') : activeCategory ? activeCategory.pathLabel || activeCategory.name : t('Все блюда')}</span>
                </div>
                {side === 'line' ? <PosNumberPad key={lineKey} value={portions} onChange={setPortions} maxLength={3} />
                  : shownDishes.length ? <PagedGrid columns={3} cells={shownDishes.map(dishCell)} resetKey={category} label={t('Блюда')} />
                    : <p className="pos-empty">{t('В этой категории пока нет блюд')}</p>}
              </div>
            </div>
          )}

          {side === 'line' ? (
            <div className="pos-row">
              <button type="button" className="pos-tile pos-tile--grow pos-tile--red" onClick={closeLine}>{t('Отмена')}</button>
              <button type="button" className="pos-tile pos-tile--grow pos-tile--green" onClick={applyPortions}>{t('Готово')}</button>
            </div>
          ) : side !== 'details' && (shownActions.length > 0 || menuEnabled) && (
            <div className="pos-row">
              {shownActions.map(actionTile)}
              {moreActions.length > 0 && <button type="button" className="pos-tile pos-tile--action" aria-haspopup="dialog"
                onClick={() => setMoreOpen(true)}>{t('Ещё')}</button>}
              {menuEnabled
                ? <button type="button" className="pos-tile pos-tile--grow pos-tile--save" disabled={!lines.length || saving}
                  aria-disabled={!canSave} onClick={() => canSave ? onSave() : onBlockedSave()}>
                  {saving ? <Spinner /> : saveLabel}
                </button>
                : <span className="pos-tile pos-tile--grow" />}
            </div>
          )}
        </div>
      </div>

      {moreOpen && (
        <Modal open title={t('Действия с заказом')} onClose={() => setMoreOpen(false)}>
          <div className="pos-dialog-list">
            {moreActions.map(({ key, label, onClick, disabled, active }) => (
              <button key={key} type="button" disabled={disabled} className={`pos-tile${active ? ' pos-tile--accent' : ''}`}
                onClick={() => { setMoreOpen(false); onClick(); }}>{t(label)}</button>
            ))}
          </div>
        </Modal>
      )}
      {deletingGuest !== null && (() => {
        const sent = (sentItems ?? []).filter((item) => (item.guestNumber ?? 1) === deletingGuest && !inactive(item));
        const close = () => setDeletingGuest(null);
        return (
          <Modal open title={t('Удаление гостя')} onClose={close} panelClassName="max-w-md pos-confirm">
            <p className="pos-confirm-text">{sent.length
              ? `${t('У гостя')} ${deletingGuest} ${t('есть отправленные блюда. Сначала отмените их в действиях с заказом — потом гостя можно будет удалить.')}`
              : `${t('Уверены, что хотите удалить гостя')} ${deletingGuest} ${t('вместе с блюдами, которые он заказал?')}`}</p>
            <div className="pos-confirm-actions">
              {sent.length
                ? <button type="button" className="pos-tile pos-tile--accent" disabled={!hasDetails} onClick={() => {
                  setOrderItemIds(sent.map(({ id }) => id));
                  setSide('details');
                  close();
                }}>{t('Выбрать блюда гостя')}</button>
                : <button type="button" className="pos-tile pos-tile--red" data-dialog-initial-focus onClick={() => {
                  removeGuest(deletingGuest);
                  close();
                }}>{t('Удалить')}</button>}
              <button type="button" className="pos-tile" onClick={close}>{t('Отменить')}</button>
            </div>
          </Modal>
        );
      })()}
      {sheets}
    </div>
  );

  /** A dish already sent: picked here to act on it, with where it is now under its name. */
  function sentLine(item: Order['items'][number]) {
    return (
      <div key={item.id}>
        <button type="button" className={`pos-line${inactive(item) ? ' pos-line--struck' : ''}`} disabled={!hasDetails}
          aria-pressed={side === 'details' && orderItemIds.includes(item.id)}
          onClick={() => {
            setOrderItemIds((ids) => side !== 'details' ? [item.id] : ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id]);
            setSide('details');
          }}>
          <span className="pos-line-main">
            <span className="pos-line-name">{orderItemDisplayName(item)}</span>
            <span className="pos-item-status" data-status={item.status}><span className="pos-dot" />{t(ITEM_STATUS[item.status])}</span>
          </span>
          <span>{item.quantity}</span>
          <span>{money(item.finalPrice)}</span>
        </button>
        {item.modifierSelections?.map((option) => <SubLine key={option.optionId}
          text={option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : `+ ${option.name} ×${option.quantity}`} />)}
        {item.excludedIngredientNames?.map((name) => <SubLine key={name} text={`${t('Без')} ${name}`} />)}
        {item.takeaway && <SubLine text={t('С собой')} />}
        {item.comment && <SubLine text={item.comment} />}
      </div>
    );
  }

  /** A dish picked but not sent yet: a touch opens its tiles; «−» and «+» beside the quantity show on hover and on the open line. */
  function pickedLine(item: CartLine) {
    const key = cartLineKey(item);
    const name = cartLineName(item);
    const open = side === 'line' && key === lineKey;
    return (
      <div key={key}>
        <div className="pos-line pos-line--picked" data-selected={open || undefined}>
          <button type="button" className="pos-line-hit" aria-pressed={open} onClick={() => openLine(item)}>
            <span className="pos-line-name">{name}</span>
          </button>
          <span className="pos-qty">
            <button type="button" className="pos-qty-step" aria-label={`${t('Убрать порцию')}: ${name}`}
              disabled={item.editAllowed === false || item.cancelAllowed === false} onClick={() => dec(key)}>−</button>
            <span>{item.quantity}</span>
            <button type="button" className="pos-qty-step" aria-label={`${t('Добавить порцию')}: ${name}`}
              disabled={!canIncreaseCartLine(item)} onClick={() => inc(key)}>+</button>
          </span>
          <span>{money(cartLineAmounts(item).final)}</span>
        </div>
        {item.set && cartSetChanged(item) && <SubLine text={t('Состав изменён')} />}
        {item.modifierSelections?.map((option) => <SubLine key={option.optionId}
          text={option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : `+ ${option.name} ×${option.quantity}`} />)}
        {item.excludedIngredientNames?.map((name) => <SubLine key={name} text={`${t('Без')} ${name}`} />)}
        {item.takeaway && !delivery && <SubLine text={t('С собой')} />}
        {item.comment && <SubLine text={item.comment} />}
        {item.restrictionReason && <SubLine text={item.restrictionReason} />}
      </div>
    );
  }
}

function SubLine({ text }: { text: string }) {
  return (
    <div className="pos-line pos-line--sub">
      <span className="pos-line-name pos-line-note">{text}</span><span /><span />
    </div>
  );
}
