import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/typography';
import { useRoute, type RouteProp } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button, Loading } from '@/components/ui';
import { API_URL } from '@/config/env';
import { apiError } from '@/lib/api';
import type { RootStackParamList } from '@/navigation/types';
import { getGuestKey } from '@/services/api/guest';
import { getGuestPosition, joinSession, qrSessionKey, useAddItem, useQrMenu, useQrSession, useQrSubmittedOrder, useRemoveItem, useSubmitOrder, useUpdateItem, type QrDish, type QrJoinResult, type QrSubmitResult, type QrSession, type QrSessionItem } from '@/services/api/qr';
import { colors } from '@/theme';
import { money } from '@/utils/format';
import { QrActionButton, QrClosed, QrConfirmModal, QrFrame, QrLogo, QrMenuPresentation, QrOrderPresentation, QrPhoto, QrQuantity, QrSubmittedPresentation } from './QrPresentation';

type StoredSubmitted = QrSubmitResult & { items?: QrSessionItem[]; totalAmount?: string; itemCount?: number };
const storageKey = (token: string) => `edu_qr_submitted_order_${token}`;

export function QrMenuScreen() {
  const { params: { tableToken } } = useRoute<RouteProp<RootStackParamList, 'QrMenu'>>();
  const qc = useQueryClient();
  const menuQ = useQrMenu(tableToken);
  const [join, setJoin] = React.useState<QrJoinResult | null>(null);
  const [joinError, setJoinError] = React.useState('');
  const [closed, setClosed] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);
  const [confirmToken, setConfirmToken] = React.useState<string>();
  const [page, setPage] = React.useState<'menu' | 'order' | 'submitted'>('menu');
  const [submitted, setSubmitted] = React.useState<StoredSubmitted | null>(null);
  const submittedRef = React.useRef(submitted);
  submittedRef.current = submitted;
  const [category, setCategory] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const [dish, setDish] = React.useState<QrDish | null>(null);
  const sessionQ = useQrSession(tableToken, !!join);
  const orderQ = useQrSubmittedOrder(tableToken, submitted?.orderId ?? null, !!submitted);
  const update = useUpdateItem(tableToken);
  const remove = useRemoveItem(tableToken);
  const submit = useSubmitOrder(tableToken);
  const [error, setError] = React.useState('');
  const activeToken = React.useRef(tableToken);
  activeToken.current = tableToken;
  const sending = React.useRef(false);
  const [preparing, setPreparing] = React.useState(false);
  const session = sessionQ.data;

  React.useEffect(() => {
    let cancelled = false;
    setJoin(null); setSubmitted(null); setPage('menu'); setClosed(false); setJoinError('');
    setCategory('all'); setSearch(''); setDish(null); setError(''); setPreparing(false); sending.current = false;
    void joinSession(tableToken).then(value => { if (!cancelled) setJoin(value); }).catch(e => { if (!cancelled) setJoinError(apiError(e)); });
    void AsyncStorage.getItem(storageKey(tableToken)).then(raw => { if (!cancelled && raw) { try { const value = JSON.parse(raw); if (typeof value.orderId === 'string') setSubmitted(value); } catch {} } });
    return () => { cancelled = true; };
  }, [tableToken]);

  const onSubmitted = React.useCallback((result: QrSubmitResult) => {
    if (activeToken.current !== tableToken) return;
    const cached = qc.getQueryData<QrSession>(qrSessionKey(tableToken));
    const previous = submittedRef.current;
    const saved: StoredSubmitted = previous?.orderId === result.orderId && previous.items?.length
      ? { ...previous, ...result }
      : { ...result, items: cached?.items ?? [], totalAmount: cached?.totalAmount ?? '0', itemCount: cached?.itemCount ?? 0 };
    submittedRef.current = saved;
    setSubmitted(saved); setPage('submitted');
    void AsyncStorage.setItem(storageKey(tableToken), JSON.stringify(saved));
    void qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
    void qc.invalidateQueries({ queryKey: ['qr', 'submitted-order', tableToken] });
  }, [qc, tableToken]);

  React.useEffect(() => {
    if (!menuQ.data?.table.id || !join) return;
    const tableId = menuQ.data.table.id;
    const socket = io(API_URL, { transports: ['websocket', 'polling'], reconnection: true });
    const enter = async () => socket.emit('qr:join', { tableId, tableToken, guestKey: await getGuestKey() });
    const refresh = () => { void qc.invalidateQueries({ queryKey: ['qr', 'session', tableToken] }); void qc.invalidateQueries({ queryKey: ['qr', 'submitted-order', tableToken] }); };
    socket.on('connect', () => void enter());
    socket.on('qr:cart_updated', (payload?: QrSession) => {
      if (payload && Array.isArray(payload.items)) qc.setQueryData(qrSessionKey(tableToken), payload); else refresh();
    });
    socket.on('qr:guest_joined', refresh); socket.on('qr:guest_left', refresh);
    socket.on('qr:order_submitted', onSubmitted);
    socket.on('qr:order_status_changed', (payload?: { orderId: string; status: string }) => {
      const previous = submittedRef.current;
      if (payload && previous?.orderId === payload.orderId) {
        const next = { ...previous, status: payload.status };
        submittedRef.current = next; setSubmitted(next);
        void AsyncStorage.setItem(storageKey(tableToken), JSON.stringify(next));
      }
      refresh();
    });
    socket.on('qr:session_closed', () => { setClosed(true); setDish(null); void AsyncStorage.removeItem(storageKey(tableToken)); refresh(); });
    const heartbeat = setInterval(() => void enter(), 30_000);
    return () => { clearInterval(heartbeat); socket.emit('qr:leave', { tableId }); socket.disconnect(); };
  }, [join?.guestId, menuQ.data?.table.id, onSubmitted, qc, tableToken]);

  /** «Сделать новый заказ» opens a new visit; PWA ClosedScreen only disables its button meanwhile. */
  const reopen = async () => {
    setReopening(true); setError('');
    try {
      const next = await joinSession(tableToken, true);
      if (activeToken.current !== tableToken) return;
      setJoin(next); setClosed(next.status === 'closed'); setPage('menu');
      setSubmitted(null); await AsyncStorage.removeItem(storageKey(tableToken));
      await qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
    } catch (e) { if (activeToken.current === tableToken) setError(apiError(e)); } finally { if (activeToken.current === tableToken) setReopening(false); }
  };
  /** PWA backToMenu: show the menu at once, then re-join for a fresh guest in the new draft session. */
  const backToMenu = () => {
    setPage('menu'); setError('');
    void joinSession(tableToken).then(next => {
      if (activeToken.current !== tableToken) return;
      setJoin(next); setClosed(next.status === 'closed');
      void qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
    }).catch(() => { if (activeToken.current === tableToken) void sessionQ.refetch(); });
  };
  const changeQuantity = async (itemId: string, quantity: number) => {
    setError('');
    try { if (quantity < 1) await remove.mutateAsync(itemId); else await update.mutateAsync({ itemId, quantity }); } catch (e) { setError(apiError(e)); }
  };
  /** PWA ConfirmModal stays open with «Отправить» disabled until the submit settles. */
  const send = async () => {
    if (sending.current) return;
    sending.current = true; setPreparing(true);
    setError('');
    try {
      const coords = menuQ.data?.geo.required ? await getGuestPosition() : null;
      if (activeToken.current !== tableToken) return;
      const result = await submit.mutateAsync(coords);
      if (activeToken.current !== tableToken) return;
      setConfirmToken(undefined); onSubmitted(result);
    } catch (e) { if (activeToken.current === tableToken) { setError(apiError(e)); setConfirmToken(undefined); } }
    finally { if (activeToken.current === tableToken) { sending.current = false; setPreparing(false); } }
  };

  if (menuQ.isLoading) return <QrFrame bare><Loading /></QrFrame>;
  // PWA: logo + two lines, no header. «Повторить» is native-only: the app has no page reload.
  if (!menuQ.data) return <QrFrame bare><View style={styles.notFound}>
    <QrLogo />
    <Text style={styles.notFoundText} translate>Стол не найден или ссылка устарела.</Text>
    <Text style={styles.notFoundHint} translate>Отсканируйте QR-код на столе ещё раз.</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={() => void menuQ.refetch()} />
  </View></QrFrame>;
  const menu = menuQ.data;
  const isClosed = closed || join?.status === 'closed' || session?.status === 'closed';
  // PWA hasSubmittedOrder: a stored order without items shows no «Мои заказы».
  const hasSubmitted = !!submitted?.orderId && (submitted.itemCount ?? 0) > 0;

  return <QrFrame tableNumber={menu.table.number} page={isClosed ? 'closed' : page}>
    {isClosed ? <QrClosed reopening={reopening} onReopen={() => void reopen()} />
      : page === 'submitted' && submitted ? <QrSubmittedPresentation menu={menu}
        orderNumber={orderQ.data?.orderNumber ?? submitted.orderNumber} status={orderQ.data?.status ?? submitted.status}
        items={orderQ.data?.items ?? submitted.items ?? []} total={orderQ.data?.totalAmount ?? submitted.totalAmount ?? '0'}
        count={orderQ.data?.itemCount ?? submitted.itemCount ?? 0} loading={orderQ.isLoading}
        refreshing={orderQ.isRefetching} error={orderQ.isError ? apiError(orderQ.error) : undefined}
        onRefresh={() => void orderQ.refetch()} onBack={backToMenu} />
      : page === 'order' && session ? <QrOrderPresentation menu={menu} session={session} guestId={join?.guestId}
        refreshing={sessionQ.isRefetching} sending={preparing || submit.isPending}
        onRefresh={() => void sessionQ.refetch()} onQuantity={(id, quantity) => void changeQuantity(id, quantity)}
        error={error} onBack={() => setPage('menu')} onSend={() => setConfirmToken(tableToken)} />
      : <QrMenuPresentation menu={menu} session={session} category={category} search={search}
        hasSubmitted={hasSubmitted} refreshing={menuQ.isRefetching}
        onRefresh={() => void menuQ.refetch()} onCategory={setCategory} onSearch={setSearch} onDish={setDish}
        onOrder={() => setPage('order')} onSubmitted={() => { if (hasSubmitted) setPage('submitted'); }} />}
    {joinError || (error && page !== 'order') ? <View><Text accessibilityRole="alert" style={styles.error}>{joinError || error}</Text>{joinError ? <Button title="Повторить вход в меню" variant="secondary" onPress={() => { setJoinError(''); void joinSession(tableToken).then(value => { if (activeToken.current === tableToken) setJoin(value); }).catch(e => { if (activeToken.current === tableToken) setJoinError(apiError(e)); }); }} /> : null}</View> : null}
    <QrConfirmModal visible={confirmToken === tableToken && page === 'order' && !isClosed}
      title={(session?.activeGuestCount ?? 0) > 1 ? 'Отправить заказ?' : 'Отправить корзину?'}
      text="Все позиции общего заказа будут отправлены официанту и на кухню."
      busy={preparing || submit.isPending} onCancel={() => setConfirmToken(undefined)} onConfirm={() => void send()} />
    <ProductSheet token={tableToken} dish={dish} geoRequired={menu.geo.required} onClose={() => setDish(null)} />
  </QrFrame>;
}

function ProductSheet({ token, dish, geoRequired, onClose }: { token: string; dish: QrDish | null; geoRequired: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [variantId, setVariantId] = React.useState(dish?.variants[0]?.id ?? '');
  const [quantity, setQuantity] = React.useState(1);
  const [error, setError] = React.useState('');
  const add = useAddItem(token);
  const activeToken = React.useRef(token);
  activeToken.current = token;
  const saving = React.useRef(false);
  const attempt = React.useRef(0);
  const [preparing, setPreparing] = React.useState(false);
  React.useLayoutEffect(() => {
    attempt.current += 1;
    saving.current = false; setPreparing(false);
    if (dish) { setVariantId(dish.variants[0]?.id ?? ''); setQuantity(1); setError(''); }
  }, [dish?.id, token]);
  React.useEffect(() => () => { attempt.current += 1; }, []);
  const variant = dish?.variants.find(item => item.id === variantId) ?? dish?.variants[0];
  const onAdd = async () => {
    if (!dish || saving.current) return;
    const currentAttempt = attempt.current;
    saving.current = true; setPreparing(true);
    try {
      setError('');
      const coords = geoRequired ? await getGuestPosition() : null;
      if (activeToken.current !== token || attempt.current !== currentAttempt) return;
      await add.mutateAsync({ dishId: dish.id, variantId: variant?.id, quantity, ...(coords ?? {}) });
      if (activeToken.current === token && attempt.current === currentAttempt) onClose();
    } catch (e) { if (activeToken.current === token && attempt.current === currentAttempt) setError(apiError(e)); }
    finally { if (attempt.current === currentAttempt) { saving.current = false; setPreparing(false); } }
  };
  const busy = preparing || add.isPending;
  const fromPrice = dish?.variants.length ? Math.min(...dish.variants.map(item => Number(item.price))) : Number(dish?.price ?? 0);
  const unitPrice = Number(variant?.price ?? dish?.price ?? 0);
  return <BottomSheet visible={!!dish} onClose={onClose} sheet maxHeight="88%" paddingBottomInset={Math.max(insets.bottom, 20)}
    panelStyle={{ width: '100%', maxWidth: 448, alignSelf: 'center', borderTopLeftRadius: 24, borderTopRightRadius: 24 }} bodyStyle={{ paddingHorizontal: 0, paddingVertical: 0 }}>
    <SheetScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.productContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.productHeader}><QrPhoto url={dish?.imageUrl} name={dish?.name ?? ''} style={styles.productImage} /><View style={styles.productInfo}><Text style={styles.productName}>{dish?.name}</Text>{dish?.description ? <Text style={styles.productDescription} numberOfLines={3}>{dish.description}</Text> : null}<Text style={styles.productPrice} translate>от {money(fromPrice)}</Text></View></View>
      {dish?.variants.length ? <View style={styles.variants}><Text style={[styles.productLabel, styles.variantsLabel]} translate>Размер</Text>{dish.variants.map(item => {
        const selected = variantId === item.id;
        // shadow-[0_0_0_1px_rgba(37,99,235,0.18)]: a 1px ring outside the primary border.
        return <View key={item.id} style={[styles.variantRing, selected && styles.variantRingActive]}><FastPressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setVariantId(item.id)} style={[styles.variantRow, selected && styles.variantSelected]}><View style={styles.variantLeft}><View style={[styles.radio, selected && { borderColor: colors.primary }]}>{selected ? <View style={styles.radioDot} /> : null}</View><Text style={styles.variantName} numberOfLines={1}>{item.name}</Text></View><Text style={styles.variantPrice}>{money(item.price)}</Text></FastPressable></View>;
      })}</View> : null}
      <View style={styles.quantityRow}><Text style={styles.productLabel} translate>Количество</Text><QrQuantity value={quantity} onChange={value => setQuantity(Math.max(1, Math.min(99, value)))} /></View>
      {error ? <Text accessibilityRole="alert" style={styles.productError}>{error}</Text> : null}
    </SheetScrollView>
    <View style={styles.productFooter}><QrActionButton label="Добавить" amount={unitPrice * quantity} busy={busy} busyLabel="Добавляем…" onPress={() => void onAdd()} /></View>
  </BottomSheet>;
}
const styles = StyleSheet.create({
  error: { padding: 12, color: colors.danger, fontSize: 13 },
  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32 },
  notFoundText: { fontSize: 15, color: colors.textSecondary, textAlign: 'center' }, notFoundHint: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },
  productContent: { paddingHorizontal: 20, paddingTop: 12 }, productHeader: { flexDirection: 'row', gap: 16 }, productImage: { width: 112, height: 112, borderRadius: 16 }, productInfo: { flex: 1, minWidth: 0, paddingTop: 4 }, productName: { fontSize: 18, lineHeight: 23, fontWeight: '700', color: colors.textPrimary }, productDescription: { marginTop: 8, color: colors.textSecondary, fontSize: 13, lineHeight: 20 }, productPrice: { marginTop: 12, fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  productLabel: { fontSize: 13, fontWeight: '700', color: colors.textPrimary }, variants: { marginTop: 16, gap: 6 }, variantsLabel: { marginBottom: 1 },
  variantRing: { marginHorizontal: -1, padding: 1, borderRadius: 9 }, variantRingActive: { backgroundColor: 'rgba(37,99,235,0.18)' },
  variantRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: 12, paddingVertical: 10 }, variantSelected: { borderColor: colors.primary }, variantLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }, radio: { height: 16, width: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }, radioDot: { height: 8, width: 8, borderRadius: 4, backgroundColor: colors.primary }, variantName: { flex: 1, fontSize: 13, fontWeight: '500', color: colors.textPrimary }, variantPrice: { fontSize: 13, fontWeight: '500', color: colors.textPrimary },
  quantityRow: { marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, productError: { marginTop: 12, fontSize: 14, color: colors.danger },
  productFooter: { paddingHorizontal: 20, paddingTop: 20 },
});
