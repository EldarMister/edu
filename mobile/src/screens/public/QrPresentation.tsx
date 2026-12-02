import { RefreshControl, ScrollView, View, SafeAreaView } from '@/components/themed';
import React from 'react';
import { Animated, Easing, Image, StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, G, Mask, Path, Rect } from 'react-native-svg';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button, Loading } from '@/components/ui';
import { NumberTicker } from '@/components/NumberTicker';
import { ScreenTransition } from '@/components/ScreenTransition';
import { API_URL } from '@/config/env';
import { cardShadow, colors, softShadow } from '@/theme';
import { displayOrderNumber, money } from '@/utils/format';
import { menuCategoryScope, type QrDish, type QrMenu as QrMenuData, type QrSession, type QrSessionItem, type QrSubmittedOrderItem } from '@/services/api/qr';

export const qrImageSource = (url: string) => ({ uri: /^(?:https?:\/\/|data:)/i.test(url) ? url : `${API_URL}${url.startsWith('/api/') ? '' : '/api'}${url.startsWith('/') ? '' : '/'}${url}` });
const plural = (value: number, forms: string[]) => {
  const count = Math.abs(value) % 100, last = count % 10;
  return forms[count > 10 && count < 20 ? 2 : last === 1 ? 0 : last > 1 && last < 5 ? 1 : 2];
};
const itemsLabel = (value: number) => `${value} ${plural(value, ['позиция', 'позиции', 'позиций'])}`;
const guestsLabel = (value: number) => `${value} ${plural(value, ['гость', 'гостя', 'гостей'])}`;

/** Inline SVGs of features/qr/* (the shared PwaIcon set draws other shapes and stroke widths). */
type QrIconName = 'search' | 'cart' | 'orders' | 'back' | 'users' | 'check';
function QrIcon({ name, size, color, strokeWidth = 2 }: { name: QrIconName; size: number; color: string; strokeWidth?: number }) {
  const line = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {name === 'search' ? <><Circle cx="11" cy="11" r="7" stroke={color} strokeWidth={strokeWidth} fill="none" /><Path d="m21 21-4.3-4.3" {...line} /></> : null}
    {name === 'cart' ? <Path d="M16 11V7a4 4 0 0 0-8 0v4M5 9h14l-1 11H6L5 9z" {...line} /> : null}
    {name === 'orders' ? <><Path d="M16 10V7a4 4 0 0 0-8 0v3" {...line} /><Path d="M5.5 9.5h13l-.8 10.5H6.3L5.5 9.5Z" {...line} /></> : null}
    {name === 'back' ? <Path d="m15 18-6-6 6-6" {...line} /> : null}
    {name === 'users' ? <Path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 .01M23 21v-2a4 4 0 0 0-3-3.87" {...line} /> : null}
    {name === 'check' ? <Path d="M20 6 9 17l-5-5" {...line} /> : null}
  </Svg>;
}

export function QrLogo() {
  return <Image source={require('../../../assets/qr-menu-logo.png')} style={{ width: 100, height: 20 }} resizeMode="contain" accessibilityLabel="EDU MENU" />;
}

/** Public guest screens share the same 448px frame and EDU MENU header as PWA; `bare` is the header-less loading/error state. */
export function QrFrame({ tableNumber, children, page, bare = false }: { tableNumber?: number; children: React.ReactNode; page?: string; bare?: boolean }) {
  return <SafeAreaView style={styles.safe} edges={['top']}><View style={styles.frame}>
    {bare ? null : <View style={styles.header}>
      <QrLogo />
      {tableNumber != null ? <View style={styles.tableBadge}><Text style={styles.tableLabel} translate>Стол {tableNumber}</Text></View> : null}
    </View>}
    <ScreenTransition style={styles.flex} transitionKey={page}>{children}</ScreenTransition>
  </View></SafeAreaView>;
}

export function QrPhoto({ url, name, style }: { url: string | null | undefined; name: string; style: StyleProp<ViewStyle> }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [url]);
  return <View style={[styles.photo, style]}>{url && !failed
    ? <Image source={qrImageSource(url)} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={name} onError={() => setFailed(true)} />
    : <Svg width="40%" height="40%" viewBox="0 0 24 24" fill="none"><Path d="M3 7h18v12H3zM3 7l2-3h14l2 3M8 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0" stroke={colors.textLight} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /></Svg>}
  </View>;
}

/** PWA `btn-primary btn-lg w-full rounded-lg font-bold`, with the live NumberTicker after «·». */
export function QrActionButton({ label, amount, busy = false, busyLabel, disabled = false, onPress }: {
  label: string; amount?: number; busy?: boolean; busyLabel?: string; disabled?: boolean; onPress: () => void;
}) {
  const off = disabled || busy;
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled: off, busy }}
    accessibilityLabel={busy && busyLabel ? busyLabel : amount != null ? `${label} · ${money(amount)}` : label}
    disabled={off} onPress={onPress} style={[styles.action, off && styles.actionDisabled]}>
    {busy && busyLabel ? <Text style={styles.actionText} translate>{busyLabel}</Text> : <>
      <Text style={styles.actionText}><Text translate>{label}</Text>{amount != null ? ' · ' : ''}</Text>
      {amount != null ? <NumberTicker value={amount} style={styles.actionText} /> : null}
    </>}
  </FastPressable>;
}

/** PWA ConfirmModal: centred max-w-sm card, p-5, no title bar, two btn-md buttons. */
export function QrConfirmModal({ visible, title, text, busy, onCancel, onConfirm }: {
  visible: boolean; title: string; text: string; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const { width } = useWindowDimensions();
  return <BottomSheet visible={visible} onClose={onCancel} presentation="dialog" centerInViewport hideHeader hideHandle draggable={false}
    paddingBottomInset={0} panelStyle={{ width: Math.min(width - 48, 384), borderRadius: 16 }}
    bodyStyle={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 10 }}>
    <Text style={styles.confirmTitle} translate>{title}</Text>
    <Text style={styles.confirmText} translate>{text}</Text>
    <View style={styles.confirmActions}>
      <Button title="Отмена" variant="secondary" size="md" onPress={onCancel} style={styles.confirmButton} />
      <Button title="Отправить" size="md" disabled={busy} onPress={onConfirm} style={styles.confirmButton} />
    </View>
  </BottomSheet>;
}

export function QrClosed({ reopening, onReopen }: { reopening: boolean; onReopen: () => void }) {
  return <View style={styles.closed}>
    <View style={styles.checkCircle}><QrIcon name="check" size={32} color={colors.success} /></View>
    <View>
      <Text style={[styles.closedTitle, styles.center]} translate>Заказ завершён</Text>
      <Text style={[styles.secondary, styles.center, { marginTop: 6 }]} translate>Спасибо, что были у нас! Этот заказ закрыт.</Text>
      <Text style={[styles.muted, styles.center, { marginTop: 4 }]} translate>Чтобы заказать снова, начните новый заказ.</Text>
    </View>
    <Button size="md" title="Сделать новый заказ" disabled={reopening} onPress={onReopen} style={{ width: '100%', maxWidth: 320 }} />
  </View>;
}

export function QrMenuPresentation({ menu, session, category, search, hasSubmitted, refreshing, onRefresh, onCategory, onSearch, onDish, onOrder, onSubmitted }: {
  menu: QrMenuData; session?: QrSession; category: string; search: string; hasSubmitted: boolean; refreshing: boolean;
  onRefresh: () => void; onCategory: (id: string) => void; onSearch: (text: string) => void; onDish: (dish: QrDish) => void; onOrder: () => void; onSubmitted: () => void;
}) {
  const query = search.trim().toLocaleLowerCase();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const cardWidth = (Math.min(width, 448) - 44) / 2;
  const scope = category === 'all' ? null : menuCategoryScope(menu.categories, category);
  const dishes = menu.dishes.filter(item => !item.isSet && item.isAvailable && (!scope || scope.has(item.categoryId)) && (!query || item.name.toLocaleLowerCase().includes(query)));
  const count = session?.itemCount ?? 0;
  return <View style={styles.flex}>
    <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={width >= 768} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View style={styles.searchWrap}><QrIcon name="search" size={17} color={colors.textLight} /><TextInput value={search} onChangeText={onSearch} placeholder="Поиск по меню" accessibilityLabel="Поиск по меню" style={styles.search} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categories} keyboardShouldPersistTaps="handled">
        {[{ id: 'all', name: 'Все', pathLabel: undefined, imageUrl: null }, ...menu.categories].map(item => <FastPressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: category === item.id }} onPress={() => onCategory(item.id)} style={[styles.category, category === item.id && styles.categoryActive]}>{item.imageUrl ? <Image source={qrImageSource(item.imageUrl)} style={styles.categoryImage} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}<Text style={[styles.categoryLabel, category === item.id && styles.white]} translate={item.id === 'all'}>{item.pathLabel || item.name}</Text></FastPressable>)}
      </ScrollView>
      {dishes.length ? <View style={styles.dishes}>{dishes.map(item => <FastPressable key={item.id} accessibilityRole="button" onPress={() => onDish(item)} style={[styles.dishCard, { width: cardWidth }]}>
        <QrPhoto url={item.imageUrl} name={item.name} style={{ width: '100%', aspectRatio: 4 / 3 }} />
        <View style={styles.dishBody}><Text style={styles.dishName} numberOfLines={2}>{item.name}</Text>{item.description ? <Text style={styles.description} numberOfLines={2}>{item.description}</Text> : null}<Text style={styles.dishPrice} translate>{item.variants.length ? 'от ' : ''}{money(item.variants.length ? Math.min(...item.variants.map(variant => Number(variant.price))) : item.price)}</Text></View>
      </FastPressable>)}</View> : <Text style={styles.nothing} translate>Ничего не найдено</Text>}
      {/* PWA: one <p> with <br />, px-4 pb-3 pt-1. */}
      <View style={styles.disclaimer}>
        <Text style={styles.disclaimerText} translate>Фото блюд могут незначительно отличаться от реального вида.</Text>
        <Text style={styles.disclaimerText}>Тамак-аштардын сүрөттөрү чыныгы көрүнүштөн бир аз айырмаланышы мүмкүн.</Text>
      </View>
      <View style={{ height: 96 }} />
    </ScrollView>
    {count || hasSubmitted ? <View style={[styles.menuFooter, !count && [styles.historyOnly, { paddingBottom: Math.max(8, insets.bottom) }]]} pointerEvents="box-none">
      {count ? <View style={[styles.cartPanel, { paddingBottom: Math.max(10, insets.bottom) }, hasSubmitted ? styles.cartNotched : styles.cartShadow]}>
        {hasSubmitted ? <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none"><Defs><Mask id="qr-cart-notch"><Rect width="100%" height="100%" fill="white" /><Circle cx="50%" cy={12} r={32} fill="black" /></Mask></Defs><G mask="url(#qr-cart-notch)"><Rect width="100%" height="100%" rx={16} fill={colors.primary} /><Rect y={16} width="100%" height="100%" fill={colors.primary} /></G></Svg> : null}
        <FastPressable onPress={onOrder} style={styles.cartLeft} accessibilityRole="button"><QrIcon name="cart" size={24} color={colors.white} /><View style={styles.cartText}><Text numberOfLines={1} style={styles.cartTitle} translate>{(session?.activeGuestCount ?? 0) > 1 ? 'Общий заказ' : 'Корзина'}</Text><View style={styles.inline}><Text style={styles.cartSubtitle} translate>{itemsLabel(count)} ·</Text><NumberTicker value={Number(session?.totalAmount ?? 0)} style={styles.cartSubtitle} /></View></View></FastPressable>
        {hasSubmitted ? <View style={{ width: 76 }} /> : null}<FastPressable onPress={onOrder} style={styles.cartOpen} accessibilityRole="button"><Text style={styles.cartTitle} translate>Открыть</Text></FastPressable>
      </View> : null}
      {hasSubmitted ? <View style={[styles.historyWrap, !!count && styles.historyRaised]} pointerEvents="box-none"><FastPressable onPress={onSubmitted} style={({ pressed }) => [styles.historyButton, pressed && styles.pressedScale]} accessibilityRole="button" accessibilityLabel="Мои заказы"><QrIcon name="orders" size={17} color="#1E40AF" /><Text style={styles.historyLabel} translate>Мои заказы</Text></FastPressable></View> : null}
    </View> : null}
  </View>;
}

/** PWA QtyStepper: «−» stops at 1, «+» is always active. */
export function QrQuantity({ value, onChange, small = false }: { value: number; onChange: (value: number) => void; small?: boolean }) {
  const size = small ? 32 : 40;
  const atMin = value <= 1;
  return <View style={styles.stepper}>
    <FastPressable accessibilityRole="button" accessibilityLabel="Меньше" accessibilityState={{ disabled: atMin }} disabled={atMin} onPress={() => onChange(Math.max(1, value - 1))} style={[styles.stepperButton, { width: size, height: size }, atMin && { opacity: 0.4 }]}><Text style={[styles.stepperText, small && styles.stepperTextSmall]}>−</Text></FastPressable>
    <Text style={[styles.quantity, small && styles.quantitySmall]}>{value}</Text>
    <FastPressable accessibilityRole="button" accessibilityLabel="Больше" onPress={() => onChange(value + 1)} style={[styles.stepperButton, { width: size, height: size }]}><Text style={[styles.stepperText, small && styles.stepperTextSmall]}>+</Text></FastPressable>
  </View>;
}

export function QrOrderPresentation({ menu, session, guestId, refreshing, sending, error, onRefresh, onQuantity, onBack, onSend }: {
  menu: QrMenuData; session?: QrSession; guestId?: string; refreshing: boolean; sending: boolean; error?: string; onRefresh: () => void; onQuantity: (id: string, value: number) => void; onBack: () => void; onSend: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const groups = (session?.guests ?? []).map(guest => ({ guest, items: session?.items.filter(item => item.guestId === guest.id) ?? [] })).filter(group => group.items.length);
  const shared = (session?.activeGuestCount ?? 0) > 1;
  const count = session?.itemCount ?? 0;
  // PWA rows: border-b … last:border-0, so the guest header keeps a single divider.
  const renderItem = (item: QrSessionItem, index: number, list: QrSessionItem[]) => {
    const own = item.guestId === guestId;
    return <View key={item.id} style={[styles.orderItem, index < list.length - 1 && styles.rowBottom]}>
      <QrPhoto url={menu.dishes.find(dish => dish.id === item.dishId)?.imageUrl} name={item.name} style={styles.itemPhoto} />
      <View style={styles.itemText}><Text style={styles.itemName}>{item.name}</Text>{item.variantName ? <Text style={styles.variant}><Text translate>Размер: </Text>{item.variantName}</Text> : null}<Text style={styles.itemQuantity}>{item.quantity} × {money(item.price)}</Text></View>
      {own ? <View style={styles.ownItem}><QrQuantity value={item.quantity} small onChange={value => onQuantity(item.id, value)} /><NumberTicker value={Number(item.lineTotal)} style={styles.itemAmount} /><FastPressable accessibilityRole="button" onPress={() => onQuantity(item.id, 0)}><Text style={styles.remove} translate>Удалить</Text></FastPressable></View>
        : <NumberTicker value={Number(item.lineTotal)} style={styles.otherAmount} />}
    </View>;
  };
  return <View style={styles.flex}>
    <ScrollView style={styles.flex} contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={width >= 768} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View style={styles.pageTitle}><FastPressable accessibilityRole="button" accessibilityLabel="Назад в меню" onPress={onBack} style={styles.back}><QrIcon name="back" size={20} color={colors.textSecondary} strokeWidth={2.2} /></FastPressable><Text style={styles.heading} translate>{shared ? 'Заказ' : 'Корзина'}</Text></View>
      {shared ? <View style={styles.guestsBadge}><QrIcon name="users" size={15} color={colors.textSecondary} /><Text style={styles.guestsText} translate>За столом: {guestsLabel(groups.length)}</Text></View> : null}
      <View style={styles.groups}>{shared ? groups.map((group, index) => <View style={styles.group} key={group.guest.id}><View style={styles.groupHeader}><View style={styles.guestTitle}><Text style={styles.guestName} translate>Гость {index + 1}</Text>{group.guest.id === guestId ? <View style={styles.youBadge}><Text style={styles.youLabel} translate>вы</Text></View> : null}</View><View style={[styles.online, !group.guest.isOnline && { backgroundColor: colors.textLight }]} /></View>{group.items.map(renderItem)}</View>)
        : <View style={styles.group}>{(session?.items ?? []).map(renderItem)}</View>}</View>
    </ScrollView>
    <View style={[styles.footer, { paddingBottom: Math.max(12, insets.bottom) }]}>
      {error ? <Text accessibilityRole="alert" style={styles.footerError}>{error}</Text> : null}
      <OrderTotal total={session?.totalAmount ?? '0'} count={count} ticker />
      {session?.rounding && session.rounding.amount > 0 ? <Text style={styles.rounding}><Text translate>Округление</Text> −{money(session.rounding.amount)}</Text> : null}
      <QrActionButton label={shared ? 'Отправить заказ' : 'Отправить'} amount={Number(session?.totalAmount ?? 0)}
        busy={sending} busyLabel="Отправляем…" disabled={!count || !guestId} onPress={onSend} />
    </View>
  </View>;
}

export type SubmittedDisplayItem = QrSessionItem | QrSubmittedOrderItem;
export function QrSubmittedPresentation({ menu, orderNumber, status, items, total, count, loading, refreshing, error, onRefresh, onBack }: {
  menu: QrMenuData; orderNumber: string; status: string; items: SubmittedDisplayItem[]; total: string; count: number; loading: boolean; refreshing: boolean; error?: string; onRefresh: () => void; onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const current = status === 'cooking' ? 1 : status === 'ready' ? 2 : ['served', 'picked_up', 'paid'].includes(status) ? 3 : 0;
  return <View style={styles.flex}>
    <ScrollView style={styles.flex} contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={width >= 768} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <Text style={[styles.heading, styles.submittedTitle]} translate>Мои заказы</Text>
      <View style={styles.confirmation}>
        <ScreenTransition><View style={styles.checkCircle}><QrIcon name="check" size={32} color={colors.success} strokeWidth={2.4} /></View></ScreenTransition>
        <Text style={styles.sentHeading} translate>Заказ отправлен</Text><Text style={styles.secondary} translate>Ваш общий заказ принят</Text>
        <Text style={[styles.muted, { marginTop: 12 }]} translate>Номер заказа</Text><Text style={styles.orderNumber}>{displayOrderNumber(orderNumber)}</Text>
      </View>
      <View style={styles.statusCard}><Text style={styles.sectionLabel} translate>Статус заказа</Text>{['Принят', 'Готовится', 'Готов', 'Подан'].map((label, index) => <View key={label} style={styles.statusRow}><View style={[styles.statusCircle, index < current ? styles.done : index === current ? styles.active : styles.future]}>{index < current ? <QrIcon name="check" size={15} color={colors.white} strokeWidth={3} /> : <Text style={[styles.statusIndex, index <= current && styles.white]}>{index + 1}</Text>}</View><Text style={[styles.statusText, index === current ? styles.statusCurrent : index < current ? styles.statusDone : null]} translate>{label}</Text>{index === current ? <PulseDot /> : null}</View>)}</View>
      {loading && !items.length ? <Loading /> : null}{error ? <View style={styles.errorBox}><Text style={styles.error}>{error}</Text><Button title="Повторить" variant="secondary" size="md" onPress={onRefresh} /></View> : null}
      {items.length ? <View style={styles.itemsCard}><Text style={styles.itemsLabel} translate>Состав заказа</Text><View style={styles.itemsList}>{items.map((item, index) => {
        const badge = 'status' in item ? itemStatusBadge(item.status) : null;
        return <View key={item.id} style={[styles.orderItem, index > 0 && styles.rowTop]}><QrPhoto url={menu.dishes.find(dish => dish.id === item.dishId)?.imageUrl} name={item.name} style={styles.itemPhoto} /><View style={styles.itemText}><View style={styles.nameRow}><Text style={styles.itemName}>{item.name}</Text>{badge ? <View style={[styles.itemBadge, { backgroundColor: badge.background }]}><Text style={[styles.itemBadgeText, { color: badge.color }]} translate>{badge.label}</Text></View> : null}</View>{item.variantName ? <Text style={[styles.variant, styles.gapTop]}><Text translate>Размер: </Text>{item.variantName}</Text> : null}<Text style={styles.itemQuantity}>{item.quantity} × {money(item.price)}</Text></View><Text style={styles.submittedAmount}>{money(item.lineTotal)}</Text></View>;
      })}</View></View> : null}
    </ScrollView>
    <View style={[styles.footer, { paddingBottom: Math.max(12, insets.bottom) }]}>{items.length ? <OrderTotal total={total} count={count} /> : null}<QrActionButton label="Вернуться в меню" onPress={onBack} /></View>
  </View>;
}

/** PWA SubmittedScreen itemStatusBadge: statuses without a label show no badge. */
function itemStatusBadge(status: string) {
  switch (status) {
    case 'new': return { label: 'Отправлен на кухню', background: colors.primarySoft, color: colors.primary };
    case 'accepted': case 'cooking': return { label: 'Готовится', background: colors.warningSoft, color: colors.warning };
    case 'ready': return { label: 'Готов', background: colors.successSoft, color: colors.success };
    case 'served': return { label: 'Подан', background: colors.background, color: colors.textMuted };
    case 'rejected': return { label: 'Отказано', background: colors.dangerSoft, color: colors.danger };
    case 'cancelled': return { label: 'Отменено', background: colors.dangerSoft, color: colors.danger };
    default: return null;
  }
}
/** Order footer counts with NumberTicker; the submitted footer prints a static money(). */
function OrderTotal({ total, count, ticker = false }: { total: string; count: number; ticker?: boolean }) {
  return <View style={styles.total}>
    <View><Text style={styles.totalLabel} translate>Итого к оплате</Text>{ticker
      ? <View style={styles.totalLine}><NumberTicker value={Number(total)} style={styles.totalAmount} /></View>
      : <Text style={styles.totalAmount}>{money(total)}</Text>}</View>
    <Text style={styles.totalCount} translate>{itemsLabel(count)}</Text>
  </View>;
}
/** Tailwind animate-pulse: opacity 1 → 0.5 → 1 every 2s. */
function PulseDot() {
  const opacity = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    const easing = Easing.bezier(0.4, 0, 0.6, 1);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.5, duration: 1000, easing, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 1000, easing, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[styles.activeDot, { opacity }]} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, frame: { flex: 1, width: '100%', maxWidth: 448, alignSelf: 'center' }, flex: { flex: 1 },
  header: { minHeight: 49, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.border }, tableBadge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.background }, tableLabel: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  photo: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, overflow: 'hidden' },
  action: { height: 48, paddingHorizontal: 20, borderRadius: 8, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }, actionDisabled: { opacity: 0.5 }, actionText: { fontSize: 15, fontWeight: '700', color: colors.white },
  confirmTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary }, confirmText: { marginTop: 6, fontSize: 14, lineHeight: 20, color: colors.textSecondary }, confirmActions: { marginTop: 20, flexDirection: 'row', gap: 12 }, confirmButton: { flex: 1 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 16, marginTop: 16, paddingHorizontal: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 12 }, search: { flex: 1, height: 42, fontSize: 15, color: colors.textPrimary, padding: 0 },
  categories: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 }, category: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.white }, categoryActive: { backgroundColor: colors.primary, borderWidth: 0 }, categoryImage: { width: 24, height: 24, borderRadius: 4, marginVertical: -4 }, categoryLabel: { fontSize: 14, fontWeight: '500', color: colors.textSecondary }, white: { color: colors.white },
  dishes: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }, dishCard: { borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, overflow: 'hidden', ...cardShadow }, dishBody: { flex: 1, padding: 12 }, dishName: { fontSize: 14, fontWeight: '600', lineHeight: 18, color: colors.textPrimary }, description: { fontSize: 12, lineHeight: 15, color: colors.textMuted, marginTop: 4 }, dishPrice: { marginTop: 8, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  disclaimer: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 }, disclaimerText: { fontSize: 11, lineHeight: 16, color: colors.textLight, textAlign: 'center' }, nothing: { paddingHorizontal: 16, paddingVertical: 64, textAlign: 'center', color: colors.textMuted, fontSize: 14 },
  menuFooter: { position: 'relative' }, historyOnly: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  cartPanel: { marginHorizontal: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16, backgroundColor: colors.primary, paddingHorizontal: 16, paddingTop: 12, flexDirection: 'row', alignItems: 'center' }, cartNotched: { backgroundColor: 'transparent' }, cartShadow: softShadow,
  cartLeft: { flex: 1, minWidth: 0, flexDirection: 'row', gap: 10, alignItems: 'center' }, cartText: { flexShrink: 1, minWidth: 0 }, cartTitle: { fontSize: 15, fontWeight: '700', color: colors.white, lineHeight: 19 }, cartSubtitle: { fontSize: 12, color: 'rgba(255,255,255,0.85)', lineHeight: 17 }, cartOpen: { flex: 1, alignItems: 'flex-end' },
  historyWrap: { alignItems: 'center' }, historyRaised: { position: 'absolute', top: -20, left: 0, right: 0 }, historyButton: { height: 64, width: 64, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.8)', ...softShadow }, historyLabel: { fontSize: 10, lineHeight: 12, fontWeight: '600', color: colors.textPrimary }, pressedScale: { transform: [{ scale: 0.95 }] },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 }, heading: { fontSize: 19, fontWeight: '700', color: colors.textPrimary }, secondary: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 }, muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 }, center: { textAlign: 'center' },
  pageContent: { paddingHorizontal: 16, paddingBottom: 16 }, pageTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 16 }, back: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  guestsBadge: { marginTop: 12, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.background, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }, guestsText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  groups: { marginTop: 16, gap: 16 }, group: { borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, overflow: 'hidden', ...cardShadow }, groupHeader: { paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, guestTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 }, guestName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary }, youBadge: { borderRadius: 999, backgroundColor: colors.primarySoft, paddingHorizontal: 8, paddingVertical: 2 }, youLabel: { fontSize: 11, fontWeight: '500', color: colors.primary }, online: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  orderItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }, rowBottom: { borderBottomWidth: 1, borderBottomColor: colors.border }, rowTop: { borderTopWidth: 1, borderTopColor: colors.border },
  itemPhoto: { width: 48, height: 48, borderRadius: 8 }, itemText: { flex: 1, minWidth: 0 }, itemName: { maxWidth: '100%', fontSize: 14, fontWeight: '700', color: colors.textPrimary, lineHeight: 18 }, variant: { fontSize: 12, color: colors.textMuted, lineHeight: 17 }, gapTop: { marginTop: 2 }, itemQuantity: { marginTop: 2, fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  ownItem: { alignItems: 'flex-end', gap: 6 }, itemAmount: { fontSize: 13, fontWeight: '700', color: colors.textPrimary }, otherAmount: { fontSize: 14, fontWeight: '700', color: colors.textPrimary }, submittedAmount: { fontSize: 15, fontWeight: '700', color: colors.textPrimary }, remove: { fontSize: 12, fontWeight: '500', color: colors.danger },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 }, stepperButton: { borderRadius: 999, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }, stepperText: { fontSize: 18, fontWeight: '600', color: colors.primary }, stepperTextSmall: { fontSize: 16 }, quantity: { minWidth: 24, textAlign: 'center', fontSize: 15, fontWeight: '600', color: colors.textPrimary }, quantitySmall: { fontSize: 14 },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 12 }, footerError: { marginBottom: 8, textAlign: 'center', color: colors.danger, fontSize: 13 },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 }, totalLine: { minHeight: 31, justifyContent: 'center' }, totalCount: { paddingBottom: 4, fontSize: 13, lineHeight: 18, color: colors.textMuted }, rounding: { marginBottom: 8, fontSize: 14, color: colors.textMuted }, totalLabel: { fontSize: 12, color: colors.textMuted }, totalAmount: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  closed: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 32 }, closedTitle: { fontSize: 19, fontWeight: '600', color: colors.textPrimary }, checkCircle: { height: 64, width: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.successSoft },
  submittedTitle: { paddingTop: 16 }, confirmation: { alignItems: 'center', marginTop: 12 }, sentHeading: { marginTop: 12, fontSize: 18, lineHeight: 25, fontWeight: '700', color: colors.textPrimary }, orderNumber: { fontSize: 26, fontWeight: '700', color: colors.primary },
  statusCard: { marginTop: 20, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, backgroundColor: colors.white, gap: 12 }, sectionLabel: { fontSize: 13, fontWeight: '600', color: colors.textMuted }, statusRow: { flexDirection: 'row', gap: 12, alignItems: 'center' }, statusCircle: { height: 28, width: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, done: { backgroundColor: colors.success }, active: { backgroundColor: colors.primary }, future: { backgroundColor: colors.background }, statusIndex: { fontSize: 12, fontWeight: '600', color: colors.textLight }, statusText: { fontSize: 15, color: colors.textMuted }, statusDone: { color: colors.textSecondary }, statusCurrent: { fontWeight: '600', color: colors.textPrimary }, activeDot: { height: 8, width: 8, borderRadius: 4, marginLeft: 'auto', backgroundColor: colors.primary },
  itemsCard: { marginTop: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, overflow: 'hidden' }, itemsLabel: { paddingHorizontal: 16, paddingTop: 16, fontSize: 13, fontWeight: '600', color: colors.textMuted }, itemsList: { marginTop: 8 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }, itemBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }, itemBadgeText: { fontSize: 10, fontWeight: '600' },
  errorBox: { marginTop: 16, gap: 8 }, error: { color: colors.danger, fontSize: 13 },
});
