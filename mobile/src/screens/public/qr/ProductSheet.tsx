// Port of PWA features/qr/ProductSheet.tsx.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { FastPressable } from '@/components/FastPressable';
import { NumberTicker } from '@/components/NumberTicker';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import { dishUnitPrice, getGuestPosition, orderableDishes, useAddItem, type QrDish, type QrMenu } from '@/services/api/qr';
import { DishStrip } from './DishCard';
import { IconClose } from './icons';
import { useQr } from './theme';
import { CommentRow, CommentSheet, DiscountBadge, DishPhoto, Display, QrSheet, RadioMark, Stepper, press, useFrameWidth } from './ui';

const RECOMMENDATIONS = 12;

interface Draft { dishId: string; variantId: string | null; quantity: number; comment: string; expanded: boolean; error: string | null }
const emptyDraft = (dish: QrDish): Draft => ({ dishId: dish.id, variantId: dish.variants[0]?.id ?? null, quantity: 1, comment: '', expanded: false, error: null });

/** Шторка блюда: фото, описание, выбор варианта, подборка и добавление в общий заказ. */
export function ProductSheet({ token, dish, menu, onClose, viewOnly = false }: {
  token: string;
  dish: QrDish | null;
  menu: QrMenu;
  onClose: () => void;
  /** Онлайн-меню: блюдо только смотрят — цены вариантов списком, без комментария и «Добавить». */
  viewOnly?: boolean;
}) {
  // Пока шторка уезжает вниз, в ней остаётся последнее открытое блюдо.
  const [shown, setShown] = React.useState(dish);
  React.useEffect(() => { if (dish) setShown(dish); }, [dish]);
  const current = dish ?? shown;
  return current ? <OpenProduct token={token} open={!!dish} dish={current} menu={menu} onClose={onClose} viewOnly={viewOnly} /> : null;
}

function OpenProduct({ token, open, dish, menu, onClose, viewOnly }: {
  token: string; open: boolean; dish: QrDish; menu: QrMenu; onClose: () => void; viewOnly: boolean;
}) {
  const { t, money, from, c } = useQr();
  const width = useFrameWidth();
  const add = useAddItem(token);
  const [saved, setSaved] = React.useState(() => emptyDraft(dish));
  // Each dish starts clean: another dish at once, the same one when it is opened again.
  const draft = saved.dishId === dish.id ? saved : emptyDraft(dish);
  const [commentOpen, setCommentOpen] = React.useState(false);
  const [lines, setLines] = React.useState(0);
  const [preparing, setPreparing] = React.useState(false);
  const attempt = React.useRef(0);
  React.useEffect(() => {
    attempt.current += 1;
    setPreparing(false);
    setCommentOpen(false);
    if (open) setSaved(emptyDraft(dish));
  }, [dish, open]);
  React.useEffect(() => () => { attempt.current += 1; }, []);
  const set = (change: Partial<Draft>) => setSaved({ ...draft, ...change });

  const hasVariants = dish.variants.length > 0;
  const variant = hasVariants ? dish.variants.find((item) => item.id === draft.variantId) ?? dish.variants[0] : null;
  const price = dishUnitPrice(dish, variant?.price ?? dish.price);
  const sale = price.percent > 0;
  const description = dish.description?.trim() ?? '';
  // Варианты показываем как доплату к самому дешёвому: «+0 сом», «+100 сом».
  const variantPrices = dish.variants.map((item) => dishUnitPrice(dish, item.price).final);
  const cheapest = variantPrices.length > 0 ? Math.min(...variantPrices) : 0;
  const clamped = lines > 3;
  const busy = preparing || add.isPending;

  const recommendations = React.useMemo(() => {
    const others = orderableDishes(menu.dishes).filter((item) => item.id !== dish.id);
    const sameCategory = others.filter((item) => item.categoryId === dish.categoryId);
    const rest = others.filter((item) => item.categoryId !== dish.categoryId);
    return [...sameCategory, ...rest].slice(0, RECOMMENDATIONS);
  }, [menu.dishes, dish.id, dish.categoryId]);

  const submit = async () => {
    if (busy) return;
    const own = attempt.current;
    set({ error: null });
    setPreparing(true);
    try {
      const coords = menu.geo.required ? await getGuestPosition() : null;
      // The guest closed the sheet while the phone was finding its position.
      if (attempt.current !== own) return;
      await add.mutateAsync({
        dishId: dish.id,
        variantId: variant?.id,
        quantity: draft.quantity,
        ...(draft.comment ? { comment: draft.comment } : {}),
        ...(coords ?? {}),
      });
      if (attempt.current === own) onClose();
    } catch (cause) {
      if (attempt.current === own) setSaved((value) => ({ ...value, error: apiError(cause) }));
    } finally {
      if (attempt.current === own) setPreparing(false);
    }
  };

  const top = <FastPressable accessibilityRole="button" accessibilityLabel={t('Закрыть')} onPress={onClose} style={press([styles.close, { backgroundColor: c.knob }])}>
    <IconClose size={24} color={c.ink} />
  </FastPressable>;

  const footer = <View style={[styles.footer, { backgroundColor: c.surface }]}>
    {draft.error ? <Text accessibilityRole="alert" style={styles.error}>{draft.error}</Text> : null}
    <View style={styles.summary}>
      <Text numberOfLines={2} style={[viewOnly ? styles.summaryNameView : styles.summaryName, { color: c.ink }]}>
        {dish.name}{variant && !viewOnly ? <Text style={styles.summaryVariant}> {variant.name}</Text> : null}
      </Text>
      <View style={styles.summaryPrice}>
        {sale && !(viewOnly && hasVariants) ? <Text style={[styles.old, { color: c.dim }]}>{money(price.unit * (viewOnly ? 1 : draft.quantity))}</Text> : null}
        {viewOnly ? <Text style={[styles.viewPrice, { color: sale ? c.sale : c.ink }]}>{hasVariants ? from(money(cheapest)) : money(price.final)}</Text>
          : <View style={styles.ticker}><NumberTicker value={price.final * draft.quantity} format={money} style={{ fontSize: 15, fontWeight: '600', color: sale ? c.sale : c.ink }} /></View>}
      </View>
    </View>
    {!viewOnly ? <View style={styles.actions}>
      <Stepper variant="footer" value={draft.quantity} onChange={(quantity) => set({ quantity })} disabled={busy} name={dish.name}
        style={{ width: Math.min(126, Math.max(108, Math.round((width - 16) * 0.29))) }} />
      <FastPressable accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void submit()}
        style={press([styles.add, { backgroundColor: c.accent }], busy)}>
        <Text style={[styles.addText, { color: c.accentInk }]}>{t(busy ? 'Добавляем…' : 'Добавить')}</Text>
      </FastPressable>
    </View> : null}
    {/* Inside the sheet: iOS shows a second window only above the one it belongs to. */}
    <CommentSheet open={commentOpen && open} label={t('Комментарий к блюду')} value={draft.comment} onSave={(comment) => set({ comment })} onClose={() => setCommentOpen(false)} />
  </View>;

  return <QrSheet open={open} onClose={onClose} tall overPhoto={!!dish.imageUrl} scrollKey={dish.id} top={top} footer={footer}>
    <View style={[styles.head, { backgroundColor: c.surface }]}>
      <DishPhoto src={dish.imageUrl} name={dish.name} style={{ width: '100%', height: Math.round(width * (!dish.imageUrl ? 0.46 : hasVariants ? 0.64 : 0.78)) }} />
      {sale || description ? <View style={styles.about}>
        <DiscountBadge percent={price.percent} size="tag" />
        {description ? <View style={styles.full}>
          {/* The whole text, unseen, tells whether three lines are enough. */}
          <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.description, styles.measure]}
            onTextLayout={(event) => setLines(event.nativeEvent.lines.length)}>{description}</Text>
          <Text numberOfLines={draft.expanded ? undefined : 3} style={[styles.description, { color: c.ink }]}>{description}</Text>
          {clamped && !draft.expanded ? <FastPressable accessibilityRole="button" hitSlop={8} onPress={() => set({ expanded: true })} style={styles.more}>
            <Svg width={40} height={20}>
              <Defs><LinearGradient id="qr-more" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={c.surface} stopOpacity="0" /><Stop offset="1" stopColor={c.surface} stopOpacity="1" />
              </LinearGradient></Defs>
              <Rect width={40} height={20} fill="url(#qr-more)" />
            </Svg>
            <Text style={[styles.moreText, { color: c.dim, backgroundColor: c.surface }]}>{t('Всё описание')}</Text>
          </FastPressable> : null}
          {draft.expanded ? <FastPressable accessibilityRole="button" hitSlop={8} onPress={() => set({ expanded: false })} style={styles.less}>
            <Text style={[styles.lessText, { color: c.dim }]}>{t('Свернуть')}</Text>
          </FastPressable> : null}
        </View> : null}
      </View> : null}
    </View>

    {hasVariants ? <View style={[styles.card, styles.variants, { backgroundColor: c.surface }]}>
      <Text style={[styles.label, { color: c.dim }]}>{t(viewOnly ? 'Варианты' : 'Выберите вариант')}</Text>
      {viewOnly ? dish.variants.map((item, index) => <View key={item.id} style={[styles.viewVariant, index > 0 && { borderTopWidth: 1, borderTopColor: c.line }]}>
        <Text style={[styles.variantName, styles.shrink, { color: c.ink }]}>{item.name}</Text>
        <Text style={[styles.variantName, { fontWeight: '600', color: sale ? c.sale : c.ink }]}>{money(variantPrices[index])}</Text>
      </View>) : <View accessibilityRole="radiogroup">
        {dish.variants.map((item, index) => {
          const checked = item.id === variant?.id;
          return <FastPressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked }} onPress={() => set({ variantId: item.id })} style={styles.variant}>
            <RadioMark checked={checked} />
            <View style={[styles.variantBody, index > 0 && { borderTopWidth: 1, borderTopColor: c.line }]}>
              <Text style={[styles.variantName, { color: c.ink }]}>{item.name}</Text>
              <Text style={[styles.variantName, { color: c.dim }]}>+{money(variantPrices[index] - cheapest)}</Text>
            </View>
          </FastPressable>;
        })}
      </View>}
    </View> : null}

    {!viewOnly ? <View style={[styles.card, styles.comment, { backgroundColor: c.surface }]}>
      <CommentRow value={draft.comment} label={t('Комментарий к блюду')} onPress={() => setCommentOpen(true)} />
    </View> : null}

    {recommendations.length > 0 ? <View style={[styles.card, styles.recommended, { backgroundColor: c.surface }]}>
      <Display size={25} line={32} spacing={-0.4} style={styles.recommendedTitle}>{t('Вам может понравиться')}</Display>
      <DishStrip dishes={recommendations} width={width - 32} columns={width < 360 ? 2 : 3} gap={{ x: 10, y: 12 }} />
    </View> : null}
    <View style={styles.tail} />
  </QrSheet>;
}

const styles = StyleSheet.create({
  close: { position: 'absolute', right: 12, top: 12, zIndex: 10, width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, elevation: 2 },
  head: { overflow: 'hidden', borderBottomLeftRadius: 26, borderBottomRightRadius: 26 },
  about: { alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18 },
  full: { width: '100%' },
  description: { fontSize: 15, lineHeight: 20 },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  more: { position: 'absolute', right: 0, bottom: 0, flexDirection: 'row' },
  moreText: { fontSize: 14, lineHeight: 20, paddingLeft: 8 },
  less: { alignSelf: 'flex-end', paddingTop: 2, paddingBottom: 4 },
  lessText: { fontSize: 14, lineHeight: 20 },
  card: { marginTop: 6, borderRadius: 26, paddingHorizontal: 16 },
  variants: { paddingTop: 20, paddingBottom: 10 },
  label: { marginBottom: 4, fontSize: 13, lineHeight: 20 },
  variant: { minHeight: 59, flexDirection: 'row', alignItems: 'center', gap: 14 },
  variantBody: { flex: 1, minWidth: 0, minHeight: 59, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, paddingVertical: 12 },
  variantName: { fontSize: 14, lineHeight: 20 },
  shrink: { flex: 1, minWidth: 0 },
  viewVariant: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 12 },
  comment: { borderRadius: 24, paddingVertical: 15 },
  recommended: { paddingTop: 16, paddingBottom: 18 },
  recommendedTitle: { marginBottom: 16 },
  tail: { height: 16 },
  footer: { paddingHorizontal: 8, paddingTop: 10 },
  error: { marginBottom: 8, paddingHorizontal: 8, fontSize: 13, lineHeight: 19, textAlign: 'center', color: '#c74747' },
  summary: { minHeight: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 8 },
  summaryName: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20 },
  summaryNameView: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 20, fontWeight: '500' },
  summaryVariant: { fontSize: 12, color: '#b2b2b2' },
  summaryPrice: { maxWidth: '48%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'flex-end', columnGap: 4 },
  old: { fontSize: 11, lineHeight: 18, textDecorationLine: 'line-through' },
  ticker: { height: 22, justifyContent: 'center' },
  viewPrice: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  actions: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  add: { flex: 1, minWidth: 0, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 17, paddingHorizontal: 10 },
  addText: { fontSize: 16, lineHeight: 20, fontWeight: '500' },
});
