// Port of PWA features/qr/QrMenuApp.tsx: the menu of a table opened by its QR code.
import React from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { API_URL } from '@/config/env';
import { apiError } from '@/lib/api';
import type { RootStackParamList } from '@/navigation/types';
import { getGuestKey } from '@/services/api/guest';
import {
  getGuestPosition, joinSession, qrSessionKey, trackMenuVisit, useAddItem, useQrMenu, useQrSession, useRemoveItem, useUpdateItem,
  type QrDish, type QrJoinResult, type QrMenu, type QrSession,
} from '@/services/api/qr';
import { QrCartProvider, type QrCart } from './qr/DishCard';
import { InfoSheet } from './qr/InfoSheet';
import { MenuScreen } from './qr/MenuScreen';
import { OrderScreen } from './qr/OrderScreen';
import { QrLoading, QrNotFound, QrPage } from './qr/Page';
import { ProductSheet } from './qr/ProductSheet';
import { ReviewSheet } from './qr/ReviewSheet';
import { ReviewsSheet } from './qr/ReviewsSheet';
import { SubmittedScreen, type SubmittedOrder } from './qr/SubmittedScreen';
import { useQrTheme } from './qr/theme';
import { ClosedScreen, GuestToast } from './qr/ui';

const MAX_QUANTITY = 99;
const TOAST_MS = 3500;
const JOIN_RETRY_MS = 5000;
const storageKey = (token: string) => `edu_qr_submitted_order_${token}`;

export function QrMenuScreen() {
  const { params: { tableToken, preview } } = useRoute<RouteProp<RootStackParamList, 'QrMenu'>>();
  const { theme, toggle } = useQrTheme();
  const menuQ = useQrMenu(tableToken);
  const menu = menuQ.data;
  return <QrPage theme={theme} menu={menu}>
    {menuQ.isLoading ? <QrLoading />
      : !menu ? <QrNotFound title="Стол не найден или ссылка устарела." hint="Отсканируйте QR-код на столе ещё раз." onRetry={() => void menuQ.refetch()} />
        // Another table is another visit: nothing of the previous one stays.
        : <GuestMenu key={tableToken} token={tableToken} menu={menu} countVisit={preview === undefined} onToggleTheme={toggle} />}
  </QrPage>;
}

function GuestMenu({ token, menu, countVisit, onToggleTheme }: { token: string; menu: QrMenu; countVisit: boolean; onToggleTheme: () => void }) {
  const qc = useQueryClient();
  const [join, setJoin] = React.useState<QrJoinResult | null>(null);
  const [joinAttempt, setJoinAttempt] = React.useState(0);
  const sessionQ = useQrSession(token, !!join);
  const addItem = useAddItem(token);
  const updateItem = useUpdateItem(token);
  const removeItem = useRemoveItem(token);
  const [screen, setScreen] = React.useState<'menu' | 'order' | 'submitted'>('menu');
  const [dish, setDish] = React.useState<QrDish | null>(null);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [reviewsOpen, setReviewsOpen] = React.useState(false);
  const reviewNext = React.useRef(false);
  const [orderComment, setOrderComment] = React.useState('');
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(() => new Set());
  const [toast, setToast] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState<SubmittedOrder | null>(null);
  // Визит закрыт официантом: гость больше не может заказывать до явного «нового заказа».
  const [closed, setClosed] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const session = sessionQ.data;
  const guestId = join?.guestId ?? null;
  const tableId = menu.table?.id;
  const geoRequired = !!menu.geo.required;
  const fail = React.useCallback((cause: unknown) => { if (mounted.current) setToast(apiError(cause)); }, []);
  const refreshSession = React.useCallback(() => void qc.invalidateQueries({ queryKey: qrSessionKey(token) }), [qc, token]);

  // Вход гостя после загрузки меню (меню проверяет токен стола); без связи — ещё одна попытка чуть позже.
  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    joinSession(token).then((next) => {
      if (cancelled) return;
      setJoin(next);
      if (next.status === 'closed') setClosed(true);
    }).catch((cause) => {
      if (cancelled) return;
      if (joinAttempt === 0) fail(cause);
      timer = setTimeout(() => setJoinAttempt((value) => value + 1), JOIN_RETRY_MS);
    });
    return () => { cancelled = true; clearTimeout(timer); };
  }, [fail, joinAttempt, token]);

  // Один просмотр на открытие; меню, открытое владельцем из кабинета (?preview), в статистику гостей не идёт.
  React.useEffect(() => { if (countVisit) void trackMenuVisit({ token }); }, [countVisit, token]);

  const save = React.useCallback((order: SubmittedOrder | null) => {
    setSubmitted(order);
    void (order ? AsyncStorage.setItem(storageKey(token), JSON.stringify(order)) : AsyncStorage.removeItem(storageKey(token))).catch(() => undefined);
  }, [token]);
  React.useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem(storageKey(token)).then((raw) => {
      if (cancelled || !raw) return;
      const order = JSON.parse(raw) as Partial<SubmittedOrder>;
      if (typeof order.orderId !== 'string') return;
      setSubmitted((current) => current ?? { orderNumber: '', status: 'new', items: [], totalAmount: '0', itemCount: 0, ...order, orderId: order.orderId! });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [token]);

  React.useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const submittedRef = React.useRef(submitted);
  submittedRef.current = submitted;
  /** The composition is taken from the cart at the moment of sending, so «Мои заказы» shows it at once. */
  const onSubmitted = React.useCallback((result: { orderId: string; orderNumber: string; status: string }) => {
    const previous = submittedRef.current;
    const cart = qc.getQueryData<QrSession>(qrSessionKey(token));
    // Свой только что отправленный заказ с уже снятым составом — не затираем пустым.
    const next: SubmittedOrder = {
      orderId: result.orderId, orderNumber: result.orderNumber, status: result.status,
      ...(previous?.orderId === result.orderId && previous.items.length > 0
        ? { items: previous.items, totalAmount: previous.totalAmount, itemCount: previous.itemCount }
        : { items: cart?.items ?? [], totalAmount: cart?.totalAmount ?? '0', itemCount: cart?.itemCount ?? 0 }),
    };
    submittedRef.current = next;
    save(next);
    setOrderComment('');
    setDish(null);
    setScreen('submitted');
    refreshSession();
    void qc.invalidateQueries({ queryKey: ['qr', 'submitted-order', token] });
  }, [qc, refreshSession, save, token]);

  // Realtime: общий заказ и статус для всех гостей стола. Свой сокет без JWT, служебный не трогаем.
  const joined = !!join;
  React.useEffect(() => {
    if (!tableId || !joined) return;
    const socket = io(API_URL, { transports: ['websocket', 'polling'], reconnection: true });
    const enter = async () => socket.emit('qr:join', { tableId, tableToken: token, guestKey: await getGuestKey() });
    socket.on('connect', () => void enter());
    socket.on('qr:cart_updated', (payload?: QrSession) => {
      if (payload && Array.isArray(payload.items)) qc.setQueryData(qrSessionKey(token), payload);
      else refreshSession();
    });
    socket.on('qr:guest_joined', refreshSession);
    socket.on('qr:guest_left', refreshSession);
    socket.on('qr:order_submitted', onSubmitted);
    socket.on('qr:order_status_changed', (payload?: { orderId: string; status: string }) => {
      const previous = submittedRef.current;
      if (payload && previous?.orderId === payload.orderId) {
        const next = { ...previous, status: payload.status };
        submittedRef.current = next;
        save(next);
      }
      void qc.invalidateQueries({ queryKey: ['qr', 'submitted-order', token] });
    });
    socket.on('qr:session_closed', () => {
      // Официант закрыл стол → визит завершён, показываем «Заказ завершён».
      setClosed(true);
      setDish(null);
      void AsyncStorage.removeItem(storageKey(token)).catch(() => undefined);
      refreshSession();
    });
    const heartbeat = setInterval(() => void enter(), 30_000);
    return () => { clearInterval(heartbeat); socket.emit('qr:leave', { tableId }); socket.disconnect(); };
  }, [joined, onSubmitted, qc, refreshSession, save, tableId, token]);

  // Корзина гостя: «+» на карточке добавляет блюдо сразу, блюдо с вариантами открывает шторку.
  const guest = React.useRef({ guestId, geoRequired });
  guest.current = { guestId, geoRequired };
  const { mutate: update } = updateItem;
  const { mutate: remove } = removeItem;
  const { mutateAsync: add } = addItem;
  const actions = React.useMemo(() => {
    const mine = () => (qc.getQueryData<QrSession>(qrSessionKey(token))?.items ?? []).filter((item) => item.guestId === guest.current.guestId);
    const increase = async (target: QrDish) => {
      if (target.variants.length > 0) return setDish(target);
      const own = mine().find((item) => item.dishId === target.id && !item.variantId && !item.comment);
      if (own) {
        if (own.quantity < MAX_QUANTITY) update({ itemId: own.id, quantity: own.quantity + 1 }, { onError: fail });
        return;
      }
      setBusy((current) => new Set(current).add(target.id));
      try {
        const coords = guest.current.geoRequired ? await getGuestPosition() : null;
        if (!mounted.current) return;
        await add({ dishId: target.id, quantity: 1, ...(coords ? { lat: coords.lat, lng: coords.lng } : {}) });
      } catch (cause) {
        fail(cause);
      } finally {
        setBusy((current) => {
          const next = new Set(current);
          next.delete(target.id);
          return next;
        });
      }
    };
    return {
      open: (target: QrDish) => setDish(target),
      increase: (target: QrDish) => void increase(target),
      decrease: (target: QrDish) => {
        const own = mine().filter((item) => item.dishId === target.id).pop();
        if (!own) return;
        if (own.quantity > 1) update({ itemId: own.id, quantity: own.quantity - 1 }, { onError: fail });
        else remove(own.id, { onError: fail });
      },
    };
  }, [add, fail, qc, remove, token, update]);
  const cart = React.useMemo<QrCart>(() => {
    const quantities = new Map<string, number>();
    for (const item of session?.items ?? []) {
      if (item.guestId === guestId && item.dishId) quantities.set(item.dishId, (quantities.get(item.dishId) ?? 0) + item.quantity);
    }
    return { ...actions, quantities, busy };
  }, [actions, busy, guestId, session?.items]);

  /** «Сделать новый заказ» — явно открываем новый визит после закрытия стола. */
  const startNewOrder = async () => {
    setReopening(true);
    try {
      const next = await joinSession(token, true);
      if (!mounted.current) return;
      setJoin(next);
      setClosed(next.status === 'closed');
      save(null);
      setScreen('menu');
      await qc.invalidateQueries({ queryKey: qrSessionKey(token) });
    } catch (cause) {
      fail(cause);
    } finally {
      if (mounted.current) setReopening(false);
    }
  };

  const { refetch: refetchSession } = sessionQ;
  /** Прошлый заказ отправлен → начинаем новый круг: заново входим за гостем новой сессии, иначе свои позиции не изменить. */
  const backToMenu = React.useCallback(() => {
    setScreen('menu');
    joinSession(token).then((next) => {
      if (!mounted.current) return;
      setJoin(next);
      if (next.status === 'closed') setClosed(true);
      refreshSession();
    }).catch(() => { if (mounted.current) void refetchSession(); });
  }, [refetchSession, refreshSession, token]);

  // The system «back» returns to the menu first.
  useFocusEffect(React.useCallback(() => {
    if (screen === 'menu') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'submitted') backToMenu();
      else setScreen('menu');
      return true;
    });
    return () => subscription.remove();
  }, [backToMenu, screen]));

  const hasSubmittedOrder = !!submitted?.orderId && submitted.itemCount > 0;
  const isClosed = closed || join?.status === 'closed' || session?.status === 'closed';
  const openReview = menu.reviewsEnabled ? () => setReviewOpen(true) : undefined;
  // Отзыв оставляют после заказа: с экрана заказа, после закрытия стола и из экрана «Отзывы».
  const leaveReview = openReview && (hasSubmittedOrder || isClosed) ? () => { reviewNext.current = true; setReviewsOpen(false); } : undefined;

  return <QrCartProvider value={cart}>
    {isClosed ? <ClosedScreen busy={reopening} onNewOrder={() => void startNewOrder()} onReview={openReview} />
      : screen === 'submitted' && submitted ? <SubmittedScreen token={token} order={submitted} menu={menu} onBackToMenu={backToMenu} onReview={openReview} />
        : screen === 'order' && session ? <OrderScreen token={token} menu={menu} session={session} guestId={guestId} comment={orderComment}
          onCommentChange={setOrderComment} onBack={() => setScreen('menu')} onSubmitted={onSubmitted} />
          : <MenuScreen menu={menu} session={session} hasSubmittedOrder={hasSubmittedOrder} onToggleTheme={onToggleTheme} onOpenOrder={() => setScreen('order')}
            onOpenSubmittedOrder={() => setScreen('submitted')} onOpenInfo={() => setInfoOpen(true)} onOpenReviews={() => setReviewsOpen(true)} />}
    {toast ? <GuestToast text={toast} /> : null}

    <ProductSheet token={token} dish={isClosed ? null : dish} menu={menu} onClose={() => setDish(null)} />
    <InfoSheet open={infoOpen} menu={menu} onClose={() => setInfoOpen(false)} />
    {/* One sheet at a time: the form opens when the list has gone. */}
    <ReviewsSheet open={reviewsOpen} source={{ token }} summary={menu.reviews} onClose={() => setReviewsOpen(false)} onLeave={leaveReview}
      onDismiss={() => { if (reviewNext.current) { reviewNext.current = false; setReviewOpen(true); } }} />
    <ReviewSheet token={token} open={reviewOpen} onClose={() => setReviewOpen(false)} />
  </QrCartProvider>;
}
