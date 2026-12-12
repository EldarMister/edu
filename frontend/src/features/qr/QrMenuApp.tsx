import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@/components/Spinner';
import { SplashHold } from '@/features/splash/SplashGate';
import { apiError } from '@/lib/api';
import {
  getGuestPosition,
  joinSession,
  menuDesign,
  qrSessionKey,
  qrSubmittedOrderKey,
  trackMenuVisit,
  useAddItem,
  useQrMenu,
  useQrSession,
  useRemoveItem,
  useUpdateItem,
  type QrDish,
  type QrJoinResult,
  type QrSession,
  type QrSessionItem,
  type QrSubmitResult,
} from './api';
import { QrCartProvider, type QrCart } from './cart';
import { QrLanguageProvider, useQrT } from './i18n';
import { InfoSheet } from './InfoSheet';
import { MenuScreen } from './MenuScreen';
import { OrderScreen } from './OrderScreen';
import { ProductSheet } from './ProductSheet';
import { ReviewSheet } from './ReviewSheet';
import { ReviewsSheet } from './ReviewsSheet';
import { useQrRealtime } from './socket';
import { SubmittedScreen } from './SubmittedScreen';
import { accentStyle, useQrTheme } from './theme';
import { CafeLogo, ClosedScreen } from './ui';
import './qr.css';

type Screen = 'menu' | 'order' | 'submitted';

interface SubmittedOrder {
  orderId: string;
  orderNumber: string;
  status: string;
  items: QrSessionItem[];
  totalAmount: string;
  itemCount: number;
}

const MAX_QUANTITY = 99;
const TOAST_MS = 3500;

const submittedOrderStorageKey = (token: string) => `edu_qr_submitted_order_${token}`;

function readSubmittedOrder(token: string): SubmittedOrder | null {
  try {
    const raw = window.localStorage.getItem(submittedOrderStorageKey(token));
    return raw ? (JSON.parse(raw) as SubmittedOrder) : null;
  } catch {
    return null;
  }
}

function saveSubmittedOrder(token: string, order: SubmittedOrder) {
  try {
    window.localStorage.setItem(submittedOrderStorageKey(token), JSON.stringify(order));
  } catch {
    // localStorage can be unavailable in private mode; in-memory state still works.
  }
}

function clearSubmittedOrder(token: string) {
  try {
    window.localStorage.removeItem(submittedOrderStorageKey(token));
  } catch {
    // localStorage can be unavailable in private mode.
  }
}

export function QrMenuApp() {
  const { tableToken = '' } = useParams();
  const qc = useQueryClient();
  const { theme, toggle: toggleTheme } = useQrTheme();

  const menuQ = useQrMenu(tableToken);
  const [join, setJoin] = useState<QrJoinResult | null>(null);
  const joinedRef = useRef(false);
  const visitRef = useRef(false);

  const sessionQ = useQrSession(tableToken, !!join);
  const addItem = useAddItem(tableToken);
  const updateItem = useUpdateItem(tableToken);
  const removeItem = useRemoveItem(tableToken);

  const [screen, setScreen] = useState<Screen>('menu');
  const [dish, setDish] = useState<QrDish | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [orderComment, setOrderComment] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedOrder | null>(() => readSubmittedOrder(tableToken));
  // Визит закрыт официантом: гость больше не может заказывать до явного «нового заказа».
  const [closed, setClosed] = useState(false);
  const [reopening, setReopening] = useState(false);

  const menu = menuQ.data;
  const session = sessionQ.data;
  const guestId = join?.guestId ?? null;
  const design = menu ? menuDesign(menu) : null;

  // Снимок состава заказа из текущей сессии — чтобы показать его на экране «Мои заказы».
  const captureSubmitted = (p: { orderId: string; orderNumber: string; status: string }): SubmittedOrder => {
    const cached = qc.getQueryData<QrSession>(qrSessionKey(tableToken));
    return {
      orderId: p.orderId,
      orderNumber: p.orderNumber,
      status: p.status,
      items: cached?.items ?? [],
      totalAmount: cached?.totalAmount ?? '0',
      itemCount: cached?.itemCount ?? 0,
    };
  };

  // Вход гостя один раз после загрузки меню (меню валидирует токен стола).
  useEffect(() => {
    if (!menu || joinedRef.current) return;
    joinedRef.current = true;
    joinSession(tableToken)
      .then((j) => {
        setJoin(j);
        if (j.status === 'closed') setClosed(true);
      })
      .catch(() => {
        joinedRef.current = false;
      });
  }, [menu, tableToken]);

  // Один просмотр меню на открытие страницы — для статистики в кабинете.
  useEffect(() => {
    if (!menu || visitRef.current) return;
    visitRef.current = true;
    // Владелец открыл меню из кабинета («Моё меню») — в статистику гостей это не идёт.
    if (new URLSearchParams(window.location.search).has('preview')) return;
    trackMenuVisit(tableToken);
  }, [menu, tableToken]);

  // Во вкладке браузера — название заведения, а не кассы.
  const cafeName = design?.name;
  useEffect(() => {
    if (!cafeName) return;
    const previous = document.title;
    document.title = cafeName;
    return () => {
      document.title = previous;
    };
  }, [cafeName]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Realtime: обновления общего заказа и статуса для всех гостей стола.
  useQrRealtime(menu?.table?.id, tableToken, {
    onCartUpdated: (payload) => qc.setQueryData(qrSessionKey(tableToken), payload as QrSession),
    onGuestChanged: () => qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) }),
    onOrderSubmitted: (p) => {
      qc.invalidateQueries({ queryKey: qrSubmittedOrderKey(tableToken, p.orderId) });
      setSubmitted((prev) => {
        // Свой только что отправленный заказ с уже снятым составом — не затираем пустым.
        if (prev?.orderId === p.orderId && prev.items.length > 0) return prev;
        const order = captureSubmitted(p);
        saveSubmittedOrder(tableToken, order);
        return order;
      });
      setOrderComment('');
      setDish(null);
      setScreen('submitted');
      qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
    },
    onOrderStatusChanged: (p) => {
      qc.invalidateQueries({ queryKey: qrSubmittedOrderKey(tableToken, p.orderId) });
      setSubmitted((prev) => {
        if (!prev || prev.orderId !== p.orderId) return prev;
        const next = { ...prev, status: p.status };
        saveSubmittedOrder(tableToken, next);
        return next;
      });
    },
    onSessionClosed: () => {
      // Официант закрыл стол → визит завершён, показываем «Заказ завершён».
      setClosed(true);
      setDish(null);
      clearSubmittedOrder(tableToken);
      qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
    },
  });

  const geoRequired = !!menu?.geo.required;

  // Корзина гостя: «+» на карточке добавляет блюдо сразу, блюдо с вариантами открывает шторку.
  const cart = useMemo<QrCart>(() => {
    const mine = () => (qc.getQueryData<QrSession>(qrSessionKey(tableToken))?.items ?? []).filter((item) => item.guestId === guestId);
    const quantities = new Map<string, number>();
    for (const item of session?.items ?? []) {
      if (item.guestId === guestId && item.dishId) quantities.set(item.dishId, (quantities.get(item.dishId) ?? 0) + item.quantity);
    }
    const fail = (cause: unknown) => setToast(apiError(cause));
    return {
      quantityOf: (dishId) => quantities.get(dishId) ?? 0,
      isBusy: (dishId) => busy.has(dishId),
      open: setDish,
      increase: (target) => {
        if (target.variants.length > 0) {
          setDish(target);
          return;
        }
        const own = mine().find((item) => item.dishId === target.id && !item.variantId && !item.comment);
        if (own) {
          if (own.quantity < MAX_QUANTITY) updateItem.mutate({ itemId: own.id, quantity: own.quantity + 1 }, { onError: fail });
          return;
        }
        setBusy((current) => new Set(current).add(target.id));
        void (async () => {
          try {
            const coords = geoRequired ? await getGuestPosition() : null;
            await addItem.mutateAsync({ dishId: target.id, quantity: 1, ...(coords ? { lat: coords.lat, lng: coords.lng } : {}) });
          } catch (cause) {
            fail(cause);
          } finally {
            setBusy((current) => {
              const next = new Set(current);
              next.delete(target.id);
              return next;
            });
          }
        })();
      },
      decrease: (target) => {
        const own = mine().filter((item) => item.dishId === target.id).pop();
        if (!own) return;
        if (own.quantity > 1) updateItem.mutate({ itemId: own.id, quantity: own.quantity - 1 }, { onError: fail });
        else removeItem.mutate(own.id, { onError: fail });
      },
    };
    // Мутации React Query стабильны по ссылке на mutate/mutateAsync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, guestId, busy, geoRequired, tableToken]);

  if (menuQ.isLoading) {
    return (
      <div className="qr-root flex h-full items-center justify-center text-qr-muted" data-qr-theme={theme}>
        <SplashHold />
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  if (menuQ.isError || !menu || !design) {
    return (
      <QrLanguageProvider language={null}>
        <div className="qr-root h-full" data-qr-theme={theme}>
          <NotFound />
        </div>
      </QrLanguageProvider>
    );
  }

  const hasSubmittedOrder = !!submitted?.orderId && submitted.itemCount > 0;
  const isClosed = closed || join?.status === 'closed' || session?.status === 'closed';
  const openReview = menu.reviewsEnabled ? () => setReviewOpen(true) : undefined;
  // Отзыв оставляют после заказа: с экрана заказа, после закрытия стола и из экрана «Отзывы».
  const leaveReview = openReview && (hasSubmittedOrder || isClosed)
    ? () => {
        setReviewsOpen(false);
        setReviewOpen(true);
      }
    : undefined;

  // «Сделать новый заказ» — явно открываем новый визит после закрытия стола.
  const startNewOrder = () => {
    setReopening(true);
    joinSession(tableToken, true)
      .then((j) => {
        setJoin(j);
        setClosed(false);
        setSubmitted(null);
        clearSubmittedOrder(tableToken);
        setScreen('menu');
        qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
      })
      .catch((cause) => setToast(apiError(cause)))
      .finally(() => setReopening(false));
  };

  const onSubmitted = (r: QrSubmitResult) => {
    const order = captureSubmitted(r);
    setSubmitted(order);
    saveSubmittedOrder(tableToken, order);
    setOrderComment('');
    setScreen('submitted');
    qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
    qc.invalidateQueries({ queryKey: qrSubmittedOrderKey(tableToken, r.orderId) });
  };

  const backToMenu = () => {
    setScreen('menu');
    // Прошлый заказ отправлен → начинаем новый круг: заново входим, чтобы получить
    // свежий guestId в новой draft-сессии (иначе свои позиции не отредактировать).
    joinSession(tableToken)
      .then((j) => {
        setJoin(j);
        qc.invalidateQueries({ queryKey: qrSessionKey(tableToken) });
      })
      .catch(() => {
        void sessionQ.refetch();
      });
  };

  return (
    <QrLanguageProvider language={design.language}>
      <QrCartProvider value={cart}>
        <div className="qr-root h-full" data-qr-theme={theme} style={accentStyle(design.accentColor)}>
          <div className="relative mx-auto flex h-full max-w-md flex-col overflow-hidden">
            {isClosed ? (
              <ClosedScreen busy={reopening} onNewOrder={startNewOrder} onReview={openReview} />
            ) : screen === 'submitted' && submitted ? (
              <SubmittedScreen
                token={tableToken}
                orderId={submitted.orderId}
                orderNumber={submitted.orderNumber}
                status={submitted.status}
                items={submitted.items}
                totalAmount={submitted.totalAmount}
                itemCount={submitted.itemCount}
                menu={menu}
                onBackToMenu={backToMenu}
                onReview={openReview}
              />
            ) : screen === 'order' && session ? (
              <OrderScreen
                token={tableToken}
                menu={menu}
                session={session}
                guestId={guestId}
                comment={orderComment}
                onCommentChange={setOrderComment}
                onBack={() => setScreen('menu')}
                onSubmitted={onSubmitted}
              />
            ) : (
              <MenuScreen
                menu={menu}
                session={session}
                theme={theme}
                hasSubmittedOrder={hasSubmittedOrder}
                onToggleTheme={toggleTheme}
                onOpenOrder={() => setScreen('order')}
                onOpenSubmittedOrder={() => hasSubmittedOrder && setScreen('submitted')}
                onOpenInfo={() => setInfoOpen(true)}
                onOpenReviews={() => setReviewsOpen(true)}
              />
            )}

            {toast && (
              <div className="pointer-events-none absolute inset-x-4 bottom-24 z-40 flex justify-center">
                <p role="alert" className="qr-pop rounded-[14px] bg-[#1f2024] px-4 py-3 text-center text-[14px] leading-5 text-white shadow-[var(--qr-float-shadow)]">
                  {toast}
                </p>
              </div>
            )}
          </div>

          <ProductSheet token={tableToken} dish={isClosed ? null : dish} menu={menu} onClose={() => setDish(null)} />
          <InfoSheet open={infoOpen} menu={menu} onClose={() => setInfoOpen(false)} />
          <ReviewsSheet
            open={reviewsOpen}
            source={{ token: tableToken }}
            summary={menu.reviews}
            onClose={() => setReviewsOpen(false)}
            onLeave={leaveReview}
          />
          <ReviewSheet token={tableToken} open={reviewOpen} onClose={() => setReviewOpen(false)} />
        </div>
      </QrCartProvider>
    </QrLanguageProvider>
  );
}

function NotFound() {
  const { t } = useQrT();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-qr-surface px-8 text-center">
      <CafeLogo src={null} size={56} />
      <p className="text-[16px] font-semibold leading-6">{t('Стол не найден или ссылка устарела.')}</p>
      <p className="text-[14px] leading-5 text-qr-muted">{t('Отсканируйте QR-код на столе ещё раз.')}</p>
    </div>
  );
}
