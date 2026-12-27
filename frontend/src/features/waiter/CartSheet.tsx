import { SheetHandle } from '@/components/SheetHandle';
import { useSheetMotion } from '@/components/sheet-motion';
import { useBackLayer } from '@/lib/back-layers';
import { useCartUndo } from './useCartUndo';
import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { money } from '@/lib/format';
import { Spinner } from '@/components/Spinner';
import { NumberTicker } from '@/components/NumberTicker';
import { useCart, cartTotals } from './cart';
import { CartLinesList, TakeawaySwitch } from './CartItems';
import { GuestCartLines, type PhoneGuests } from './GuestParts';

/**
 * Корзина как нижний bottom sheet поверх экрана меню.
 * Открывается по тапу на мини-блок корзины над нижней навигацией.
 */
export function CartSheet({
  open,
  onClose,
  onSubmit,
  submitting,
  canSubmit,
  submitLabel,
  delivery,
  typeControl,
  roundTotal,
  guests,
}: {
  open: boolean;
  onClose: () => void;
  /** Отправка заказа по текущей логике (create / addItems). */
  onSubmit: () => void;
  submitting: boolean;
  /** Есть ли активная смена (иначе отправка заблокирована вышестоящей логикой). */
  canSubmit: boolean;
  /** Текст основной кнопки (зависит от режима и направления позиций). */
  submitLabel: string;
  delivery?: boolean;
  typeControl?: ReactNode;
  roundTotal?: boolean;
  /** Гостевая система: блюда по гостям. */
  guests?: PhoneGuests;
}) {
  const t = useT();
  const { lines, comment, commentOpen, inc, setComment, setCommentOpen, setLineTakeaway, setAllTakeaway } = useCart();
  const { dec, clear } = useCartUndo();
  const totals = cartTotals(lines, roundTotal);
  const hasLines = lines.length > 0;
  const allTakeaway = hasLines && lines.every((l) => l.takeaway);

  const { mounted, visible, shade, panel: slide } = useSheetMotion(open);
  const panel = useRef<HTMLDivElement>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Закрытие по Escape и по системной кнопке «назад».
  useBackLayer(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[data-modal-panel][aria-modal="true"]')) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!mounted) return null;

  return (
    <div className="sheet-layer fixed inset-0 z-40 md:hidden">
      {/* Затемнение фона */}
      <div
        className="absolute inset-0 touch-none bg-black/40"
        style={shade}
        onClick={onClose}
        aria-hidden
      />

      {/* Лист корзины */}
      <div
        ref={panel}
        className="absolute inset-x-0 bottom-0 flex max-h-[78dvh] flex-col rounded-t-2xl bg-white shadow-soft"
        style={{
          ...slide,
          transform: visible ? 'translateY(0)' : 'translateY(100%)',
          paddingBottom: 'calc(58px + env(safe-area-inset-bottom))',
        }}
        role="dialog"
        aria-label={t('Корзина')}
      >
        <SheetHandle panel={panel} onClose={onClose} enabled={open && visible} />
        <div className="shrink-0 px-4 pb-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text-primary">{t(typeControl ? 'Новый заказ' : 'Корзина')}</h2>
            {typeControl}
            {hasLines && !delivery && (
              <span onPointerDown={(e) => e.stopPropagation()}>
                <TakeawaySwitch on={allTakeaway} onChange={setAllTakeaway} />
              </span>
            )}
          </div>
        </div>

        {/* Список блюд */}
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
          {!hasLines ? (
            <p className="py-12 text-center text-sm text-text-muted">{t('Корзина пуста')}</p>
          ) : guests ? (
            <GuestCartLines guests={guests} lines={lines} inc={inc} dec={dec} onToggleTakeaway={setLineTakeaway} />
          ) : (
            <CartLinesList lines={lines} inc={inc} dec={dec} onToggleTakeaway={delivery ? undefined : setLineTakeaway} />
          )}
        </div>

        {/* Итог + действия */}
        <div className="shrink-0 px-4 pt-3">
          {commentOpen && (
            <input
              className="input mb-3 h-10 text-sm"
              placeholder={t('Комментарий к заказу')}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              autoFocus
            />
          )}

          <div className="space-y-1 border-t border-border pt-3">
            {totals.roundingAmount > 0 && <div className="flex justify-between text-sm text-text-muted">
              <span>{t('Округление')}</span>
              <span>−{money(totals.roundingAmount)}</span>
            </div>}
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-medium text-text-secondary">{t('Итого')}</span>
              <NumberTicker value={totals.final} className="text-lg font-semibold text-text-primary" />
            </div>
          </div>

          <button
            className="btn-primary mt-3 h-12 w-full rounded-lg font-semibold disabled:opacity-50"
            disabled={!hasLines || submitting || !canSubmit}
            onClick={onSubmit}
          >
            {submitting ? <Spinner /> : submitLabel}
          </button>

          {hasLines && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                className="-ml-2 h-11 px-2 text-sm font-medium text-primary hover:underline disabled:opacity-50"
                disabled={lines.some((line) => line.editAllowed === false || line.cancelAllowed === false)}
                onClick={() => {
                  clear();
                  onClose();
                }}
              >
                {t('Очистить')}
              </button>
              <button
                className={`-mr-2 h-11 px-2 text-sm font-medium hover:underline ${
                  commentOpen ? 'text-text-secondary' : 'text-primary'
                }`}
                onClick={() => setCommentOpen(!commentOpen)}
              >
                {commentOpen ? t('Скрыть комментарий') : t('Комментарий')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
