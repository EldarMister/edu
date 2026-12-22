// Port of PWA features/qr/SubmittedScreen.tsx.
import React from 'react';
import { Animated, Easing, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/typography';
import { useQrSubmittedOrder, type QrMenu, type QrOrderItemStatus, type QrSessionItem, type QrSubmittedOrderItem } from '@/services/api/qr';
import { displayOrderNumber } from '@/utils/format';
import { IconCheck } from './icons';
import { ORDER_STEPS, itemBadge, orderStep, type BadgeTone } from './order-status';
import { ScreenHeader, footerShadow } from './OrderScreen';
import { useQr } from './theme';
import { AccentButton, Display, DishPhoto, DoneMark, SoftButton } from './ui';

/** Заказ, снятый с корзины в момент отправки: виден, пока сервер не отдал свежий. */
export interface SubmittedOrder {
  orderId: string;
  orderNumber: string;
  status: string;
  items: QrSessionItem[];
  totalAmount: string;
  itemCount: number;
}

/** «Мои заказы»: отправленный заказ стола, его статус и состав. */
export function SubmittedScreen({ token, order, menu, onBackToMenu, onReview }: {
  token: string; order: SubmittedOrder; menu: QrMenu; onBackToMenu: () => void; onReview?: () => void;
}) {
  const { t, items: countItems, money, c } = useQr();
  const insets = useSafeAreaInsets();
  const live = useQrSubmittedOrder(token, order.orderId).data;
  const items: ((QrSessionItem | QrSubmittedOrderItem) & { status?: QrOrderItemStatus })[] = live?.items ?? order.items;
  const current = orderStep(live?.status ?? order.status);
  const paid = current === ORDER_STEPS.length;
  const imageByDish = React.useMemo(() => new Map(menu.dishes.map((dish) => [dish.id, dish.imageUrl])), [menu.dishes]);
  const tones: Record<BadgeTone, { backgroundColor: string; color: string }> = {
    plain: { backgroundColor: c.pill, color: c.ink },
    cooking: { backgroundColor: 'rgba(245,165,36,0.15)', color: '#b46b00' },
    ready: { backgroundColor: c.offerSoft, color: c.offer },
    muted: { backgroundColor: c.pill, color: c.muted },
    danger: { backgroundColor: 'rgba(229,72,77,0.15)', color: '#e5484d' },
  };

  return <View style={[styles.screen, { backgroundColor: c.bg }]}>
    <ScreenHeader backLabel={t('Вернуться в меню')} onBack={onBackToMenu} title={t('Мои заказы')}
      subtitle={`${t('Стол')} ${menu.table?.number ?? ''} · ${countItems(live?.itemCount ?? order.itemCount)}`} />
    <ScrollView style={styles.fill} contentContainerStyle={styles.grow} showsVerticalScrollIndicator={false}>
      <View style={[styles.hero, { backgroundColor: c.surface }]}>
        <DoneMark />
        <Display size={31} line={40} spacing={-0.6} style={styles.heroTitle}>{t(paid ? 'Заказ оплачен' : 'Заказ отправлен')}</Display>
        <Text style={[styles.heroText, { color: c.muted }]}>{t(paid ? 'Спасибо! Ждём вас снова' : 'Ваш общий заказ принят')}</Text>
        <Text style={[styles.numberLabel, { color: c.muted }]}>{t('Номер заказа')}</Text>
        <Text style={[styles.number, { color: c.ink }]}>{displayOrderNumber(live?.orderNumber ?? order.orderNumber)}</Text>
      </View>

      <View style={[styles.card, { backgroundColor: c.surface }]}>
        <Display size={25} line={31} spacing={-0.5}>{t('Статус заказа')}</Display>
        <View style={styles.steps}>
          {ORDER_STEPS.map((label, index) => {
            const done = index < current;
            const active = index === current;
            return <View key={label} style={styles.step} accessible accessibilityState={{ selected: active, checked: done }} accessibilityLabel={t(label)}>
              <View style={[styles.stepMark, { backgroundColor: done ? '#009b59' : active ? c.accent : c.soft }]}>
                {done ? <IconCheck size={14} strokeWidth={3} color="#ffffff" /> : <Text style={[styles.stepNumber, { color: active ? c.accentInk : c.muted }]}>{index + 1}</Text>}
              </View>
              <Text style={[styles.stepText, { fontWeight: active ? '600' : '400', color: active || done ? c.ink : c.muted }]}>{t(label)}</Text>
              {active ? <Pulse color={c.accent} /> : null}
            </View>;
          })}
        </View>
      </View>

      <View style={[styles.contents, { backgroundColor: c.surface }]}>
        {items.length > 0 ? <>
          <Display size={25} line={31} spacing={-0.5}>{t('Состав заказа')}</Display>
          <View style={{ marginTop: 4 }}>
            {items.map((item) => {
              const badge = itemBadge(item.status);
              return <View key={item.id} style={styles.item}>
                <DishPhoto src={item.dishId ? imageByDish.get(item.dishId) ?? null : null} name={item.name} style={styles.thumb} />
                <View style={styles.itemBody}>
                  <Text numberOfLines={2} style={[styles.itemName, { color: c.ink }]}>{item.name}</Text>
                  <Text numberOfLines={1} style={[styles.itemNote, { color: c.muted }]}>{[item.variantName, `${item.quantity} × ${money(item.price)}`].filter(Boolean).join(' · ')}</Text>
                  {badge ? <View style={[styles.badge, { backgroundColor: tones[badge.tone].backgroundColor }]}>
                    <Text style={[styles.badgeText, { color: tones[badge.tone].color }]}>{t(badge.label)}</Text>
                  </View> : null}
                </View>
                <Text style={[styles.itemTotal, { color: c.ink }]}>{money(item.lineTotal)}</Text>
              </View>;
            })}
          </View>
        </> : null}
      </View>
    </ScrollView>

    <View style={[styles.footer, footerShadow, { backgroundColor: c.surface, paddingBottom: Math.max(14, insets.bottom) }]}>
      {items.length > 0 ? <View style={styles.totalRow}>
        <Display size={25} line={32} spacing={-0.4}>{t('Итого')}</Display>
        <Text style={[styles.total, { color: c.ink }]}>{money(live?.totalAmount ?? order.totalAmount)}</Text>
      </View> : null}
      <View style={styles.buttons}>
        {onReview ? <SoftButton title={t('Оставить отзыв')} onPress={onReview} style={styles.button} /> : null}
        <AccentButton title={t(onReview ? 'В меню' : 'Вернуться в меню')} onPress={onBackToMenu} style={styles.button} />
      </View>
    </View>
  </View>;
}

/** Tailwind animate-pulse: the dot of the step in progress. */
function Pulse({ color }: { color: string }) {
  const reduceMotion = useReducedMotion();
  const [opacity] = React.useState(() => new Animated.Value(1));
  React.useEffect(() => {
    if (reduceMotion) return;
    const half = (toValue: number) => Animated.timing(opacity, { toValue, duration: 1000, easing: Easing.bezier(0.4, 0, 0.6, 1), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(0.5), half(1)]));
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceMotion]);
  return <Animated.View style={[styles.pulse, { backgroundColor: color, opacity }]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  hero: { alignItems: 'center', borderBottomLeftRadius: 24, borderBottomRightRadius: 24, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24 },
  heroTitle: { marginTop: 12, textAlign: 'center' },
  heroText: { marginTop: 4, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  numberLabel: { marginTop: 16, fontSize: 12, lineHeight: 17 },
  number: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
  card: { marginTop: 4, borderRadius: 24, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16 },
  steps: { marginTop: 12, gap: 12 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepMark: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
  stepNumber: { fontSize: 12, fontWeight: '600' },
  stepText: { flex: 1, fontSize: 14, lineHeight: 20 },
  pulse: { width: 8, height: 8, borderRadius: 4 },
  contents: { flexGrow: 1, marginTop: 4, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24 },
  item: { minHeight: 82, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  thumb: { width: 66, height: 66, borderRadius: 15 },
  itemBody: { flex: 1, minWidth: 0, gap: 4 },
  itemName: { fontSize: 13, lineHeight: 17 },
  itemNote: { fontSize: 11, lineHeight: 16 },
  badge: { alignSelf: 'flex-start', borderRadius: 5, paddingHorizontal: 5, paddingVertical: 2 },
  badgeText: { fontSize: 10, lineHeight: 14, fontWeight: '600' },
  itemTotal: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
  footer: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 12, paddingTop: 9 },
  totalRow: { marginBottom: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  total: { fontSize: 21, fontWeight: '700', letterSpacing: -0.6 },
  buttons: { flexDirection: 'row', gap: 5 },
  button: { flex: 1 },
});
