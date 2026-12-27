import { useEffect, useRef, useState } from 'react';
import { SheetHandle } from '@/components/SheetHandle';
import { useSheetMotion } from '@/components/sheet-motion';
import { useDialogEscape } from '@/components/useDialogEscape';
import { displayOrderNumber, money, orderItemDisplayName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { beep } from '@/lib/sound';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { waiterNotificationSoundEnabled } from '@/services/kitchenVoiceSettings';
import { usePublicSettings } from '@/features/settings/api';
import { useReceiptPrint } from './receiptPrint';
import { AUTO_PRINT_PATIENCE_MS } from './receiptRequests';

/**
 * Нижний лист «Печать чека» у официанта. Не на весь экран — открывается снизу
 * поверх текущего экрана. Заявка уходит на кассу: она печатает сразу или ждёт кассира.
 * Состояния: ожидание / распечатан / отклонён.
 */
export function ReceiptPrintSheet() {
  const t = useT();
  const { request, receipt, status, sheetOpen, openSheet, closeSheet, dismiss } = useReceiptPrint();
  const push = useNotifications((state) => state.push);
  const open = !!request && sheetOpen;
  const isPrelim = request?.type === 'preliminary';
  const title = isPrelim ? t('Печать счёта') : t('Печать чека');

  const { mounted, visible, shade, panel: slide } = useSheetMotion(open);
  const panel = useRef<HTMLDivElement>(null);
  useDialogEscape(panel, open, primaryClose);
  const lastAcceptedSoundRequestId = useRef<string | null>(null);
  const automatic = !!usePublicSettings().data?.receiptPrintRegister;
  // The till that prints by itself has not done it: it is off, or its printer is.
  const [late, setLate] = useState(false);
  const requestId = request?.id;
  /** Sent is not printed yet: the two are always told apart, in the sheet and in what is said without it. */
  const tell = useRef((_late: boolean) => {});
  tell.current = (late) => {
    if (!request || sheetOpen || status !== 'pending' || (late && !automatic)) return;
    push({
      message: late ? t('Касса пока не напечатала. Заявку видит кассир')
        : `${t(isPrelim ? 'Счёт' : 'Чек')} ${displayOrderNumber(request.orderNumber)} ${t('отправлен на печать')}`,
      type: late ? 'error' : 'info',
      at: new Date().toISOString(),
      action: { label: 'Подробнее', run: openSheet },
    });
  };
  useEffect(() => {
    setLate(false);
    if (!requestId) return;
    tell.current(false);
    const timer = window.setTimeout(() => { setLate(true); tell.current(true); }, AUTO_PRINT_PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, [requestId]);

  useEffect(() => {
    if (!open || status !== 'printed' || !request) return;
    if (lastAcceptedSoundRequestId.current === request.id) return;
    lastAcceptedSoundRequestId.current = request.id;
    if (waiterNotificationSoundEnabled(useAuth.getState().user?.id)) beep('accept');
  }, [open, request, status]);

  if (!mounted || !request) return null;

  // Закрытие крестиком/оверлеем: в ожидании — «продолжить работу» (запрос
  // остаётся), в финальных состояниях — полный сброс.
  function primaryClose() {
    if (status === 'pending') closeSheet();
    else dismiss();
  }

  return (
    <div className="receipt-modal fixed inset-0 z-[60]">
      <div
        className="absolute inset-0 touch-none bg-black/40"
        style={shade}
        onClick={primaryClose}
        aria-hidden
      />

      <div
        ref={panel}
        className="terminal-dialog absolute inset-x-0 bottom-0 flex max-h-[80dvh] flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] shadow-soft md:max-w-md"
        data-visible={visible}
        data-modal-panel={open || undefined}
        style={slide}
        role="dialog"
        aria-modal={open}
        aria-label={title}
      >
        {/* Шапка */}
        <SheetHandle panel={panel} onClose={primaryClose} enabled={open} className="md:hidden" />
        <div className="relative shrink-0 px-4 pb-1 md:pt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
            <button
              onClick={primaryClose}
              aria-label={t('Закрыть')}
              className="-mr-1 rounded-lg p-1 text-text-light hover:text-text-secondary"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          {status === 'pending' && <WaitingState />}
          {status === 'printed' && <PrintedState />}
          {status === 'rejected' && <RejectedState />}
        </div>

        {/* Кнопка действия */}
        <div className="shrink-0 px-4 pb-4 pt-1">
          {status === 'pending' && (
            <button className="btn-secondary btn-lg w-full font-semibold" onClick={closeSheet}>
              {t('Продолжить работу')}
            </button>
          )}
          {status === 'printed' && (
            <button className="btn-primary btn-lg w-full font-semibold" onClick={dismiss}>
              {t('Готово')}
            </button>
          )}
          {status === 'rejected' && (
            <button className="btn-secondary btn-lg w-full font-semibold" onClick={dismiss}>
              {t('Продолжить работу')}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  function WaitingState() {
    return (
      <div className="flex flex-col items-center text-center">
        <PrinterAnimation />
        <p className="mt-2 max-w-[280px] text-sm text-text-secondary">
          {!automatic ? t(isPrelim ? 'Заявка на кассе. Кассир напечатает счёт' : 'Заявка на кассе. Кассир напечатает чек')
            : late ? t('Касса пока не напечатала. Заявку видит кассир')
              : t(isPrelim ? 'Печатаем счёт на кассе' : 'Печатаем чек на кассе')}
        </p>
        {receipt && <OrderCard />}
      </div>
    );
  }

  function PrintedState() {
    return (
      <div className="flex flex-col items-center py-4 text-center">
        <div className="animate-check-pop flex h-20 w-20 items-center justify-center rounded-full bg-success/10">
          <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>
        <h3 className="mt-4 text-xl font-semibold text-text-primary">
          {isPrelim ? t('Ваш счёт распечатан') : t('Ваш чек распечатан')}
        </h3>
        <p className="mt-1 text-sm text-text-muted">{isPrelim ? t('Заберите счёт') : t('Заберите чек')}</p>
      </div>
    );
  }

  function RejectedState() {
    return (
      <div className="flex flex-col items-center py-4 text-center">
        <div className="animate-check-pop flex h-20 w-20 items-center justify-center rounded-full bg-danger/10">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </div>
        <h3 className="mt-4 text-xl font-semibold text-text-primary">
          {isPrelim ? t('Печать счёта отклонена') : t('Печать чека отклонена')}
        </h3>
        <p className="mt-1 text-sm text-text-muted">{t('Касса отклонила заявку')}</p>
      </div>
    );
  }

  function OrderCard() {
    if (!receipt) return null;
    return (
      <div className="mt-4 w-full rounded-xl border border-border p-3 text-left text-sm">
        <div className="flex items-center justify-between font-medium text-text-primary">
          <span>{displayOrderNumber(receipt.orderNumber)}</span>
          <span className="text-text-muted">
            {receipt.source === 'delivery' || receipt.source === 'pickup' ? t(receipt.source === 'pickup' ? 'Самовывоз' : 'Доставка') : `${t('Стол')} ${receipt.tableNumber}`}
          </span>
        </div>
        <div className="mt-2 space-y-1">
          {receipt.items.map((it, i) => (
            <div key={i} className="flex justify-between gap-2">
              <span className="min-w-0 truncate text-text-secondary">
                {orderItemDisplayName(it)} <span className="text-text-light">×{it.quantity}</span>
              </span>
              <span className="shrink-0">{money(it.finalPrice)}</span>
            </div>
          ))}
        </div>
        {Number(receipt.serviceChargeAmount) > 0 && (
          <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm text-text-secondary">
            <span>{t('Обслуживание')}</span>
            <span>{money(receipt.serviceChargeAmount)}</span>
          </div>
        )}
        {Number(receipt.deliveryFee) > 0 && <div className="flex justify-between"><span>{t('Доставка')}</span><span>{money(receipt.deliveryFee ?? 0)}</span></div>}
        {receipt.packagingCharges?.map((line) => <div key={line.name} className="flex justify-between"><span>{t('Упаковка')}: {line.name} × {Number(line.quantity)}</span><span>{money(line.amount)}</span></div>)}
          {Number(receipt.roundingAmount) > 0 && (
          <div className="mt-2 flex justify-between text-sm text-text-secondary">
            <span>{t('Округление')}</span>
            <span>−{money(receipt.roundingAmount ?? 0)}</span>
          </div>
        )}
        <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold text-text-primary">
          <span>{t('Итого')}</span>
          <span>{money(receipt.finalAmount)}</span>
        </div>
      </div>
    );
  }
}

/** Минималистичная анимация печати: чек непрерывно выезжает из принтера. */
function PrinterAnimation() {
  return (
    <div className="relative mx-auto mt-1 h-[104px] w-28 select-none" aria-hidden>
      {/* Лист в лотке подачи (сверху) */}
      <div className="absolute left-1/2 top-0 h-3 w-12 -translate-x-1/2 rounded-t-md border border-b-0 border-slate-200 bg-slate-50" />

      {/* Выезжающий из щели чек (его верх скрыт корпусом принтера) */}
      <div className="absolute left-1/2 top-[42px] w-[60px] -translate-x-1/2">
        <div className="animate-receipt-feed rounded-b-md border border-t-0 border-slate-200 bg-white px-2 pb-2 pt-1 shadow-sm">
          <div className="space-y-[5px]">
            <div className="h-[3px] w-full rounded bg-slate-200" />
            <div className="h-[3px] w-2/3 rounded bg-slate-200" />
            <div className="h-[3px] w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      </div>

      {/* Корпус принтера */}
      <div className="absolute left-1/2 top-3 z-10 h-10 w-24 -translate-x-1/2 rounded-xl border border-slate-200 bg-slate-100 shadow-sm">
        {/* Щель выдачи */}
        <div className="absolute bottom-1.5 left-1/2 h-1 w-16 -translate-x-1/2 rounded-full bg-slate-300" />
        {/* Синий индикатор */}
        <div className="absolute right-2.5 top-2.5 h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
      </div>
    </div>
  );
}
