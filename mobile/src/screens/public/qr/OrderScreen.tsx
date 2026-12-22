// Port of PWA features/qr/OrderScreen.tsx: the cart, one for the whole table.
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastPressable } from '@/components/FastPressable';
import { NumberTicker } from '@/components/NumberTicker';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import {
  dishUnitPrice, getGuestPosition, orderableDishes, useRemoveItem, useSubmitOrder, useUpdateItem,
  type QrMenu, type QrSession, type QrSessionItem, type QrSubmitResult,
} from '@/services/api/qr';
import { DishStrip } from './DishCard';
import { IconBack, IconBasket, IconChevronCircle, IconTrash } from './icons';
import { floatShadow, useQr } from './theme';
import { AccentButton, CommentRow, CommentSheet, ConfirmModal, DiscountBadge, DishPhoto, Display, IconButton, Stepper, press, useFrameWidth } from './ui';

const SUGGESTIONS = 12;

/** Корзина — общий заказ стола: позиции всех гостей, комментарий и отправка. */
export function OrderScreen({ token, menu, session, guestId, comment, onCommentChange, onBack, onSubmitted }: {
  token: string;
  menu: QrMenu;
  session: QrSession;
  guestId: string | null;
  comment: string;
  onCommentChange: (value: string) => void;
  onBack: () => void;
  onSubmitted: (result: QrSubmitResult) => void;
}) {
  const { t, items: countItems, guests: countGuests, money, c } = useQr();
  const insets = useSafeAreaInsets();
  const width = useFrameWidth();
  const updateItem = useUpdateItem(token);
  const removeItem = useRemoveItem(token);
  const submit = useSubmitOrder(token);
  const [confirm, setConfirm] = React.useState<'submit' | 'clear' | null>(null);
  const [editingComment, setEditingComment] = React.useState(false);
  const [clearing, setClearing] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [footerHeight, setFooterHeight] = React.useState(110);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const dishById = React.useMemo(() => new Map(menu.dishes.map((dish) => [dish.id, dish])), [menu.dishes]);

  /** Сумма строки без скидки блюда — чтобы показать зачёркнутую цену, как в меню. */
  const fullLine = (item: QrSessionItem) => {
    const dish = item.dishId ? dishById.get(item.dishId) : undefined;
    if (!dish) return null;
    const base = item.variantId ? dish.variants.find((variant) => variant.id === item.variantId)?.price : dish.price;
    if (base == null) return null;
    const price = dishUnitPrice(dish, base);
    return price.percent > 0 ? { percent: price.percent, total: price.unit * item.quantity } : null;
  };

  // Группируем только гостей, у которых есть позиции: старые гости могут оставаться в сессии. Свои позиции — первыми.
  const groups = React.useMemo(() => session.guests
    .map((guest) => ({ guest, items: session.items.filter((item) => item.guestId === guest.id) }))
    .filter((group) => group.items.length > 0)
    .sort((a, b) => Number(b.guest.id === guestId) - Number(a.guest.id === guestId)), [session, guestId]);
  const shared = groups.length > 1 || groups.some((group) => group.guest.id !== guestId);
  const mine = session.items.filter((item) => item.guestId === guestId);
  const suggestions = React.useMemo(() => {
    const inCart = new Set(session.items.map((item) => item.dishId));
    return orderableDishes(menu.dishes).filter((dish) => !inCart.has(dish.id)).slice(0, SUGGESTIONS);
  }, [menu.dishes, session.items]);

  const fail = (cause: unknown) => { if (mounted.current) setError(apiError(cause)); };

  const send = async () => {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      // Если владелец включил гео-проверку — берём координаты гостя (отказ → мягкий пропуск).
      const coords = menu.geo.required ? await getGuestPosition() : null;
      if (!mounted.current) return;
      const result = await submit.mutateAsync({ coords, comment });
      if (mounted.current) onSubmitted(result);
    } catch (cause) {
      fail(cause);
    } finally {
      if (mounted.current) { setSending(false); setConfirm(null); }
    }
  };

  const clearMine = async () => {
    setClearing(true);
    setError(null);
    try {
      for (const item of mine) await removeItem.mutateAsync(item.id);
    } catch (cause) {
      fail(cause);
    } finally {
      if (mounted.current) { setClearing(false); setConfirm(null); }
    }
  };

  const row = (item: QrSessionItem) => {
    const full = fullLine(item);
    const note = [item.variantName, item.comment].filter(Boolean).join(' · ');
    return <View key={item.id} style={styles.row}>
      <View>
        <DishPhoto src={item.dishId ? dishById.get(item.dishId)?.imageUrl ?? null : null} name={item.name} style={styles.thumb} />
        {full ? <DiscountBadge percent={full.percent} size="thumb" style={styles.thumbBadge} /> : null}
      </View>
      <View style={styles.rowBody}>
        <Text numberOfLines={2} style={[styles.rowName, { color: c.ink }]}>{item.name}</Text>
        {note ? <Text numberOfLines={2} style={[styles.rowNote, { color: c.muted }]}>{note}</Text> : null}
        <View style={styles.rowPrices}>
          <Text style={[styles.rowPrice, { color: full ? c.sale : c.ink }]}>{money(item.lineTotal)}</Text>
          {full ? <Text style={[styles.rowOld, { color: c.dim }]}>{money(full.total)}</Text> : null}
        </View>
      </View>
      {item.guestId === guestId ? <Stepper value={item.quantity} name={item.name}
        onChange={(quantity) => updateItem.mutate({ itemId: item.id, quantity }, { onError: fail })}
        onRemove={() => removeItem.mutate(item.id, { onError: fail })} />
        : <Text style={[styles.otherCount, { color: c.muted }]}>× {item.quantity}</Text>}
    </View>;
  };

  const empty = session.itemCount === 0;
  const total = Number(session.totalAmount);
  const fullTotal = session.items.reduce((sum, item) => sum + (fullLine(item)?.total ?? Number(item.lineTotal)), 0);
  const discounted = fullTotal > total + 0.004 + (session.rounding?.amount ?? 0);
  const place = `${t('Стол')} ${menu.table?.number ?? ''} · ${countItems(session.itemCount)}`;

  return <View style={[styles.screen, { backgroundColor: c.bg }]}>
    <ScreenHeader backLabel={t('Назад')} onBack={onBack} title={t(shared ? 'Общий заказ' : 'Корзина')}
      subtitle={empty ? undefined : `${place}${shared ? ` · ${countGuests(groups.length)}` : ''}`}
      action={mine.length > 0 ? <IconButton label={t('Очистить мои позиции')} onPress={() => setConfirm('clear')}><IconTrash size={24} color={c.ink} /></IconButton> : null} />

    {empty ? <View style={[styles.empty, { backgroundColor: c.surface, paddingBottom: 28 + insets.bottom }]}>
      <View style={[styles.emptyIcon, { backgroundColor: c.pill }]}><IconBasket size={52} strokeWidth={1.6} color={c.muted} /></View>
      <Text style={[styles.emptyTitle, { color: c.ink }]}>{t('Корзина пуста')}</Text>
      <Text style={[styles.emptyText, { color: c.muted }]}>{t('Добавьте блюда из меню.')}</Text>
      <AccentButton title={t('Выбрать блюда')} onPress={onBack} style={styles.full} />
    </View> : <>
      <ScrollView style={styles.fill} contentContainerStyle={styles.grow} showsVerticalScrollIndicator={false}>
        <View style={[styles.items, { backgroundColor: c.surface }]}>
          {groups.map(({ guest, items }, index) => <View key={guest.id}>
            {shared ? <View style={[styles.guest, index > 0 && { marginTop: 4, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 12 }]}>
              <View style={[styles.online, { backgroundColor: guest.isOnline ? '#22a35a' : c.muted }]} />
              <Text style={[styles.guestText, { color: c.muted }]}>{guest.id === guestId ? t('Вы') : `${t('Гость')} ${index + 1}`}</Text>
            </View> : null}
            {items.map(row)}
          </View>)}
        </View>
        <View style={[styles.comment, { backgroundColor: c.surface }]}>
          <CommentRow value={comment} label={t('Комментарий к заказу')} onPress={() => setEditingComment(true)} />
        </View>
        <View style={[styles.more, { backgroundColor: c.surface, paddingBottom: footerHeight + 80 }]}>
          {suggestions.length > 0 ? <>
            <Display size={25} line={31} spacing={-0.5} style={styles.moreTitle}>{t('Что-то ещё?')}</Display>
            <DishStrip dishes={suggestions} width={width - 32} gap={{ x: 8, y: 22 }} />
          </> : null}
        </View>
      </ScrollView>

      <View pointerEvents="box-none" style={styles.bottom}>
        <View pointerEvents="box-none" style={styles.sendRow}>
          <FastPressable accessibilityRole="button" accessibilityState={{ disabled: sending }} disabled={sending} onPress={() => setConfirm('submit')}
            style={press([styles.send, floatShadow(c), { backgroundColor: c.accent }], sending)}>
            <Text style={[styles.sendText, { color: c.accentInk }]}>{t(sending ? 'Отправляем…' : 'Отправить')}</Text>
            <IconChevronCircle size={24} color={c.accentInk} arrow={c.accent} />
          </FastPressable>
        </View>
        <View onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={[styles.footer, footerShadow, { backgroundColor: c.surface, paddingBottom: Math.max(16, insets.bottom) }]}>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <View style={styles.totalRow}>
            <Display size={25} line={32} spacing={-0.4}>{t('Итого')}</Display>
            <View style={styles.totalPrices}>
              {discounted ? <Text style={[styles.totalOld, { color: c.dim }]}>{money(fullTotal)}</Text> : null}
              <NumberTicker value={total} format={money} style={{ fontSize: 21, fontWeight: '700', color: discounted ? c.sale : c.ink }} />
            </View>
          </View>
          <Text style={[styles.place, { color: c.muted }]}>
            {place}{session.rounding && session.rounding.amount > 0 ? ` · ${t('Округление')} −${money(session.rounding.amount)}` : ''}
          </Text>
        </View>
      </View>
    </>}

    <CommentSheet open={editingComment} label={t('Комментарий к заказу')} value={comment} maxLength={300} onSave={onCommentChange} onClose={() => setEditingComment(false)} />
    <ConfirmModal open={confirm === 'submit'} title={t('Отправить заказ?')} text={t('Все позиции общего заказа будут отправлены официанту и на кухню.')}
      busy={sending} onCancel={() => setConfirm(null)} onConfirm={() => void send()} />
    <ConfirmModal open={confirm === 'clear'} title={t('Убрать ваши позиции?')} text={t('Позиции других гостей останутся в заказе.')} confirmLabel={t('Убрать')}
      busy={clearing} onCancel={() => setConfirm(null)} onConfirm={() => void clearMine()} />
  </View>;
}

/** Шапка «Корзины» и «Моих заказов»: назад, название по центру, действие справа. */
export function ScreenHeader({ backLabel, onBack, title, subtitle, action }: { backLabel: string; onBack: () => void; title: string; subtitle?: string; action?: React.ReactNode }) {
  const { c } = useQr();
  return <View style={[styles.header, { backgroundColor: c.surface }]}>
    <View pointerEvents="none" style={styles.headerText}>
      <Text accessibilityRole="header" numberOfLines={1} style={[styles.headerTitle, { color: c.ink }]}>{title}</Text>
      {subtitle ? <Text numberOfLines={1} style={[styles.headerNote, { color: c.muted }]}>{subtitle}</Text> : null}
    </View>
    <IconButton label={backLabel} onPress={onBack}><IconBack size={24} color={c.ink} /></IconButton>
    {action}
  </View>;
}

/** Тень подвала вверх, на содержимое экрана. */
export const footerShadow = { shadowColor: '#000', shadowOffset: { width: 0, height: -6 }, shadowOpacity: 0.12, shadowRadius: 9, elevation: 12 } as const;

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  full: { width: '100%' },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  headerText: { position: 'absolute', left: 60, right: 60, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 16, lineHeight: 21, textAlign: 'center' },
  headerNote: { fontSize: 11, lineHeight: 16, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, padding: 28 },
  emptyIcon: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', borderRadius: 60 },
  emptyTitle: { fontSize: 23, lineHeight: 28, fontWeight: '700', textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  items: { borderBottomLeftRadius: 24, borderBottomRightRadius: 24, paddingHorizontal: 16, paddingTop: 3, paddingBottom: 10 },
  guest: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8 },
  guestText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  online: { width: 8, height: 8, borderRadius: 4 },
  row: { minHeight: 82, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  thumb: { width: 66, height: 66, borderRadius: 15 },
  thumbBadge: { position: 'absolute', left: 4, bottom: 4 },
  rowBody: { flex: 1, minWidth: 0, gap: 4 },
  rowName: { fontSize: 13, lineHeight: 17 },
  rowNote: { fontSize: 11, lineHeight: 16 },
  rowPrices: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
  rowPrice: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
  rowOld: { fontSize: 11, lineHeight: 17, textDecorationLine: 'line-through' },
  otherCount: { paddingHorizontal: 8, fontSize: 13, fontWeight: '600' },
  comment: { marginTop: 4, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 15 },
  more: { flexGrow: 1, marginTop: 4, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 12 },
  moreTitle: { marginBottom: 14 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 10 },
  sendRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 12, paddingBottom: 8 },
  send: { minHeight: 54, minWidth: 130, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 30, paddingHorizontal: 22 },
  sendText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  footer: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 12, paddingTop: 9 },
  error: { marginBottom: 4, paddingHorizontal: 4, fontSize: 13, lineHeight: 19, textAlign: 'center', color: '#c74747' },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  totalPrices: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  totalOld: { fontSize: 13, lineHeight: 20, textDecorationLine: 'line-through' },
  place: { paddingHorizontal: 4, fontSize: 12, lineHeight: 17 },
});
