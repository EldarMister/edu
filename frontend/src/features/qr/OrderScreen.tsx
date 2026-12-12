import { useMemo, useState } from 'react';
import { NumberTicker } from '@/components/NumberTicker';
import { apiError } from '@/lib/api';
import {
  dishUnitPrice,
  getGuestPosition,
  useRemoveItem,
  useSubmitOrder,
  useUpdateItem,
  type QrMenu,
  type QrSession,
  type QrSessionItem,
  type QrSubmitResult,
} from './api';
import { CartDishCard, orderableDishes } from './cart';
import { useQrT } from './i18n';
import { IconBack, IconBasket, IconChevron, IconChevronCircle, IconComment, IconTrash } from './icons';
import { AccentButton, CommentSheet, ConfirmModal, DiscountBadge, DishPhoto, IconButton, OnlineDot, Stepper } from './ui';

const SUGGESTIONS = 12;

/** Корзина — общий заказ стола: позиции всех гостей, комментарий и отправка. */
export function OrderScreen({
  token,
  menu,
  session,
  guestId,
  comment,
  onCommentChange,
  onBack,
  onSubmitted,
  preview,
}: {
  token: string;
  menu: QrMenu;
  session: QrSession;
  guestId: string | null;
  comment: string;
  onCommentChange: (value: string) => void;
  onBack: () => void;
  onSubmitted: (result: QrSubmitResult) => void;
  /** Предпросмотр в кабинете: корзина живёт локально, на сервер ничего не уходит. */
  preview?: { setQuantity: (itemId: string, quantity: number) => void; remove: (itemId: string) => void };
}) {
  const { t, items: countItems, guests: countGuests, money } = useQrT();
  const updateItem = useUpdateItem(token);
  const removeItem = useRemoveItem(token);
  const submit = useSubmitOrder(token);
  const [confirm, setConfirm] = useState<'submit' | 'clear' | null>(null);
  const [editingComment, setEditingComment] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dishById = useMemo(() => new Map(menu.dishes.map((dish) => [dish.id, dish])), [menu.dishes]);

  /** Сумма строки без скидки блюда — чтобы показать зачёркнутую цену, как в меню. */
  const fullLine = (item: QrSessionItem) => {
    const dish = item.dishId ? dishById.get(item.dishId) : undefined;
    if (!dish) return null;
    const base = item.variantId ? dish.variants.find((variant) => variant.id === item.variantId)?.price : dish.price;
    if (base == null) return null;
    const price = dishUnitPrice(dish, base);
    return price.percent > 0 ? { percent: price.percent, total: price.unit * item.quantity } : null;
  };

  // Группируем только гостей, у которых есть позиции: старые гости могут оставаться в сессии.
  const groups = useMemo(
    () =>
      session.guests
        .map((guest) => ({ guest, items: session.items.filter((item) => item.guestId === guest.id) }))
        .filter((group) => group.items.length > 0)
        // Свои позиции — первыми.
        .sort((a, b) => Number(b.guest.id === guestId) - Number(a.guest.id === guestId)),
    [session, guestId],
  );
  const shared = groups.length > 1 || groups.some((group) => group.guest.id !== guestId);
  const mine = session.items.filter((item) => item.guestId === guestId);

  const suggestions = useMemo(() => {
    const inCart = new Set(session.items.map((item) => item.dishId));
    return orderableDishes(menu.dishes)
      .filter((dish) => !inCart.has(dish.id))
      .slice(0, SUGGESTIONS);
  }, [menu.dishes, session.items]);

  const fail = (cause: unknown) => setError(apiError(cause));

  const send = async () => {
    setError(null);
    if (preview) {
      setConfirm(null);
      setError(t('Это предпросмотр: заказ не отправляется.'));
      return;
    }
    try {
      // Если владелец включил гео-проверку — берём координаты гостя (отказ → мягкий пропуск).
      const coords = menu.geo.required ? await getGuestPosition() : null;
      const result = await submit.mutateAsync({ coords, comment });
      setConfirm(null);
      onSubmitted(result);
    } catch (cause) {
      fail(cause);
      setConfirm(null);
    }
  };

  const clearMine = async () => {
    setClearing(true);
    setError(null);
    try {
      for (const item of mine) {
        if (preview) preview.remove(item.id);
        else await removeItem.mutateAsync(item.id);
      }
    } catch (cause) {
      fail(cause);
    } finally {
      setClearing(false);
      setConfirm(null);
    }
  };

  const row = (item: QrSessionItem) => {
    const own = item.guestId === guestId;
    const full = fullLine(item);
    return (
      <div key={item.id} className="flex min-h-[82px] items-center gap-2 py-2">
        <span className="relative shrink-0">
          <DishPhoto
            src={item.dishId ? dishById.get(item.dishId)?.imageUrl ?? null : null}
            name={item.name}
            className="h-[66px] w-[66px] rounded-[15px]"
          />
          {full && <DiscountBadge percent={full.percent} size="thumb" className="absolute bottom-1 left-1" />}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="line-clamp-2 text-[13px] leading-[17px]">{item.name}</p>
          {(item.variantName || item.comment) && (
            <p className="line-clamp-2 text-[11px] leading-4 text-qr-muted">{[item.variantName, item.comment].filter(Boolean).join(' · ')}</p>
          )}
          <p className="flex flex-wrap items-baseline gap-x-1 text-[12px] font-semibold leading-[17px]">
            <span className={full ? 'text-qr-sale' : ''}>{money(item.lineTotal)}</span>
            {full && <span className="text-[11px] font-normal text-qr-dim line-through">{money(full.total)}</span>}
          </p>
        </div>
        {own ? (
          <Stepper
            value={item.quantity}
            name={item.name}
            onChange={(quantity) => (preview ? preview.setQuantity(item.id, quantity) : updateItem.mutate({ itemId: item.id, quantity }, { onError: fail }))}
            onRemove={() => (preview ? preview.remove(item.id) : removeItem.mutate(item.id, { onError: fail }))}
          />
        ) : (
          <span className="shrink-0 px-2 text-[13px] font-semibold text-qr-muted">× {item.quantity}</span>
        )}
      </div>
    );
  };

  const empty = session.itemCount === 0;
  const total = Number(session.totalAmount);
  const fullTotal = session.items.reduce((sum, item) => sum + (fullLine(item)?.total ?? Number(item.lineTotal)), 0);
  const discounted = fullTotal > total + 0.004 + (session.rounding?.amount ?? 0);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-qr-bg">
      <header className="relative flex min-h-[52px] shrink-0 items-center justify-between bg-qr-surface px-2">
        <IconButton label={t('Назад')} onClick={onBack}>
          <IconBack size={24} />
        </IconButton>
        <div className="pointer-events-none absolute inset-x-[98px] text-center">
          <h1 className="truncate text-[16px] font-normal leading-[21px]">{t(shared ? 'Общий заказ' : 'Корзина')}</h1>
          {!empty && (
            <p className="truncate text-[11px] leading-4 text-qr-muted">
              {`${t('Стол')} ${menu.table?.number ?? ''} · ${countItems(session.itemCount)}`}
              {shared ? ` · ${countGuests(groups.length)}` : ''}
            </p>
          )}
        </div>
        {mine.length > 0 && (
          <IconButton label={t('Очистить мои позиции')} onClick={() => setConfirm('clear')}>
            <IconTrash size={24} />
          </IconButton>
        )}
      </header>

      {empty ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 bg-qr-surface p-7 text-center">
          <span className="flex h-[120px] w-[120px] items-center justify-center rounded-full bg-qr-pill text-qr-muted">
            <IconBasket size={52} strokeWidth={1.6} />
          </span>
          <p className="text-[23px] font-bold leading-7">{t('Корзина пуста')}</p>
          <p className="text-[15px] leading-[22px] text-qr-muted">{t('Добавьте блюда из меню.')}</p>
          <AccentButton onClick={onBack} className="w-full">
            {t('Выбрать блюда')}
          </AccentButton>
        </div>
      ) : (
        <>
          <div className="qr-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="flex min-h-full flex-col">
              <div className="rounded-b-[24px] bg-qr-surface px-4 pb-2.5 pt-[3px]">
                {groups.map(({ guest, items }, index) => (
                  <div key={guest.id}>
                    {shared && (
                      <p className={`flex items-center gap-2 text-[12px] font-semibold leading-4 text-qr-muted ${index > 0 ? 'mt-1 border-t border-qr-line pt-3' : 'pt-2'}`}>
                        <OnlineDot on={guest.isOnline} />
                        {guest.id === guestId ? t('Вы') : `${t('Гость')} ${index + 1}`}
                      </p>
                    )}
                    {items.map(row)}
                  </div>
                ))}
              </div>

              <div className="mt-1 rounded-[24px] bg-qr-surface px-4 py-[15px]">
                <button
                  type="button"
                  onClick={() => setEditingComment(true)}
                  className="qr-press flex min-h-[48px] w-full items-center gap-[7px] rounded-[17px] bg-qr-pill px-2.5 text-left"
                >
                  <IconComment size={21} className="shrink-0" />
                  <span className="h-[25px] w-px shrink-0 bg-qr-line" />
                  <span className={`line-clamp-2 min-w-0 flex-1 pl-1 text-[12px] font-medium leading-[15px] ${comment ? '' : 'text-qr-muted'}`}>
                    {comment || t('Комментарий к заказу')}
                  </span>
                  <IconChevron size={18} className="shrink-0" />
                </button>
              </div>

              <div className="mt-1 flex-1 rounded-t-[24px] bg-qr-surface px-4 pb-[190px] pt-3">
                {suggestions.length > 0 && (
                  <>
                    <h2 className="qr-display mb-3.5 text-[25px] leading-[31px] tracking-[-0.5px]">{t('Что-то ещё?')}</h2>
                    <div className="grid grid-cols-3 gap-x-2 gap-y-[22px]">
                      {suggestions.map((dish) => (
                        <CartDishCard key={dish.id} dish={dish} compact tall />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
            <div className="flex justify-end px-3 pb-2">
              <button
                type="button"
                onClick={() => setConfirm('submit')}
                disabled={submit.isPending}
                className="qr-press pointer-events-auto flex min-h-[54px] min-w-[130px] items-center justify-center gap-2 rounded-[30px] bg-qr-accent px-[22px] text-[16px] font-semibold leading-[22px] text-qr-accent-ink shadow-[var(--qr-float-shadow)]"
              >
                {t(submit.isPending ? 'Отправляем…' : 'Отправить')}
                <IconChevronCircle size={24} />
              </button>
            </div>
            <footer className="pointer-events-auto rounded-t-[24px] bg-qr-surface px-3 pb-[max(16px,env(safe-area-inset-bottom))] pt-[9px] shadow-[0_-6px_18px_-12px_rgb(0_0_0/0.25)]">
              {error && <p className="mb-1 px-1 text-center text-[13px] leading-[19px] text-[#c74747]">{error}</p>}
              <div className="flex items-center justify-between px-1">
                <span className="qr-display text-[25px] leading-8 tracking-[-0.4px]">{t('Итого')}</span>
                <span className="flex items-baseline gap-1.5">
                  {discounted && <span className="text-[13px] leading-5 text-qr-dim line-through">{money(fullTotal)}</span>}
                  <NumberTicker
                    value={total}
                    format={money}
                    className={`text-[21px] font-bold tracking-[-0.6px] ${discounted ? 'text-qr-sale' : ''}`}
                  />
                </span>
              </div>
              <p className="px-1 text-[12px] leading-[17px] text-qr-muted">
                {`${t('Стол')} ${menu.table?.number ?? ''} · ${countItems(session.itemCount)}`}
                {session.rounding && session.rounding.amount > 0 ? ` · ${t('Округление')} −${money(session.rounding.amount)}` : ''}
              </p>
            </footer>
          </div>
        </>
      )}

      <CommentSheet
        open={editingComment}
        label={t('Комментарий к заказу')}
        value={comment}
        maxLength={300}
        onSave={onCommentChange}
        onClose={() => setEditingComment(false)}
      />
      <ConfirmModal
        open={confirm === 'submit'}
        title={t('Отправить заказ?')}
        text={t('Все позиции общего заказа будут отправлены официанту и на кухню.')}
        busy={submit.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={send}
      />
      <ConfirmModal
        open={confirm === 'clear'}
        title={t('Убрать ваши позиции?')}
        text={t('Позиции других гостей останутся в заказе.')}
        confirmLabel={t('Убрать')}
        busy={clearing}
        onCancel={() => setConfirm(null)}
        onConfirm={clearMine}
      />
    </div>
  );
}
