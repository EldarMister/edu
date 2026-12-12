import { useMemo } from 'react';
import { displayOrderNumber } from '@/lib/format';
import {
  useQrSubmittedOrder,
  type QrMenu,
  type QrOrderItemStatus,
  type QrSessionItem,
  type QrSubmittedOrderItem,
} from './api';
import { useQrT } from './i18n';
import { IconBack, IconCheck } from './icons';
import { AccentButton, DishPhoto, IconButton } from './ui';

const STEPS = ['Принят', 'Готовится', 'Готов', 'Подан', 'Оплачен'] as const;

/** Индекс текущего шага по статусу заказа из POS. */
function stepIndex(status: string): number {
  switch (status) {
    case 'cooking':
      return 1;
    case 'ready':
      return 2;
    case 'served':
    case 'picked_up':
      return 3;
    case 'waiting_payment':
      return 4;
    // Оплаченный заказ завершён: отмечены все шаги, пульсирующей точки нет.
    case 'paid':
      return STEPS.length;
    default:
      return 0;
  }
}

type DisplayItem = (QrSessionItem | QrSubmittedOrderItem) & { status?: QrOrderItemStatus };

function itemStatusBadge(status?: QrOrderItemStatus) {
  switch (status) {
    case 'new':
      return { label: 'Отправлен на кухню', cls: 'bg-qr-pill text-qr-ink' };
    case 'accepted':
    case 'cooking':
      return { label: 'Готовится', cls: 'bg-[#f5a524]/15 text-[#b46b00]' };
    case 'ready':
      return { label: 'Готов', cls: 'bg-qr-offer-soft text-qr-offer' };
    case 'served':
      return { label: 'Подан', cls: 'bg-qr-pill text-qr-muted' };
    case 'rejected':
      return { label: 'Отказано', cls: 'bg-[#e5484d]/15 text-[#e5484d]' };
    case 'cancelled':
      return { label: 'Отменено', cls: 'bg-[#e5484d]/15 text-[#e5484d]' };
    default:
      return null;
  }
}

/** «Мои заказы»: отправленный заказ стола, его статус и состав. */
export function SubmittedScreen({
  token,
  orderId,
  orderNumber,
  status,
  items,
  totalAmount,
  itemCount,
  menu,
  onBackToMenu,
  onReview,
}: {
  token: string;
  orderId: string;
  orderNumber: string;
  status: string;
  items: QrSessionItem[];
  totalAmount: string;
  itemCount: number;
  menu: QrMenu;
  onBackToMenu: () => void;
  onReview?: () => void;
}) {
  const { t, items: countItems, money } = useQrT();
  const submittedQ = useQrSubmittedOrder(token, orderId);
  const live = submittedQ.data;
  const currentItems: DisplayItem[] = live?.items ?? items;
  const currentTotal = live?.totalAmount ?? totalAmount;
  const currentCount = live?.itemCount ?? itemCount;
  const current = stepIndex(live?.status ?? status);
  const paid = current === STEPS.length;

  const imageByDish = useMemo(() => new Map(menu.dishes.map((dish) => [dish.id, dish.imageUrl])), [menu.dishes]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-qr-bg">
      <header className="relative flex min-h-[52px] shrink-0 items-center bg-qr-surface px-2">
        <IconButton label={t('Вернуться в меню')} onClick={onBackToMenu}>
          <IconBack size={24} />
        </IconButton>
        <div className="pointer-events-none absolute inset-x-[98px] text-center">
          <h1 className="truncate text-[16px] font-normal leading-[21px]">{t('Мои заказы')}</h1>
          <p className="truncate text-[11px] leading-4 text-qr-muted">{`${t('Стол')} ${menu.table?.number ?? ''} · ${countItems(currentCount)}`}</p>
        </div>
      </header>

      <div className="qr-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex min-h-full flex-col">
          <div className="flex flex-col items-center rounded-b-[24px] bg-qr-surface px-6 pb-6 pt-2 text-center">
            <span className="qr-pop flex h-16 w-16 items-center justify-center rounded-full bg-qr-offer-soft text-qr-offer">
              <IconCheck size={32} strokeWidth={2.4} />
            </span>
            <h2 className="qr-display mt-3 text-[31px] leading-10 tracking-[-0.6px]">{t(paid ? 'Заказ оплачен' : 'Заказ отправлен')}</h2>
            <p className="mt-1 text-[15px] leading-[22px] text-qr-muted">{t(paid ? 'Спасибо! Ждём вас снова' : 'Ваш общий заказ принят')}</p>
            <p className="mt-4 text-[12px] leading-[17px] text-qr-muted">{t('Номер заказа')}</p>
            <p className="text-[32px] font-bold leading-10">{displayOrderNumber(live?.orderNumber ?? orderNumber)}</p>
          </div>

          <div className="mt-1 rounded-[24px] bg-qr-surface px-4 pb-4 pt-3">
            <h3 className="qr-display text-[25px] leading-[31px] tracking-[-0.5px]">{t('Статус заказа')}</h3>
            <ol className="mt-3 space-y-3">
              {STEPS.map((label, index) => {
                const done = index < current;
                const active = index === current;
                return (
                  <li key={label} className="flex items-center gap-3.5">
                    <span
                      className={`flex h-[25px] w-[25px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                        done ? 'bg-[#009b59] text-white' : active ? 'bg-qr-accent text-qr-accent-ink' : 'bg-qr-soft text-qr-muted'
                      }`}
                    >
                      {done ? <IconCheck size={14} strokeWidth={3} /> : index + 1}
                    </span>
                    <span className={`text-[14px] leading-5 ${active ? 'font-semibold' : done ? '' : 'text-qr-muted'}`}>{t(label)}</span>
                    {active && <span className="ml-auto inline-block h-2 w-2 animate-pulse rounded-full bg-qr-accent" />}
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="mt-1 flex-1 rounded-t-[24px] bg-qr-surface px-4 pb-6 pt-3">
            {currentItems.length > 0 && (
              <>
                <h3 className="qr-display text-[25px] leading-[31px] tracking-[-0.5px]">{t('Состав заказа')}</h3>
                <div className="mt-1">
                  {currentItems.map((item) => {
                    const badge = itemStatusBadge(item.status);
                    return (
                      <div key={item.id} className="flex min-h-[82px] items-center gap-2 py-2">
                        <DishPhoto
                          src={item.dishId ? imageByDish.get(item.dishId) ?? null : null}
                          name={item.name}
                          className="h-[66px] w-[66px] shrink-0 rounded-[15px]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="line-clamp-2 text-[13px] leading-[17px]">{item.name}</p>
                          <p className="truncate text-[11px] leading-4 text-qr-muted">
                            {[item.variantName, `${item.quantity} × ${money(item.price)}`].filter(Boolean).join(' · ')}
                          </p>
                          {badge && (
                            <span className={`inline-block rounded-[5px] px-[5px] py-0.5 text-[10px] font-semibold leading-[14px] ${badge.cls}`}>
                              {t(badge.label)}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[12px] font-semibold leading-[17px]">{money(item.lineTotal)}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <footer className="shrink-0 rounded-t-[24px] bg-qr-surface px-3 pb-[max(14px,env(safe-area-inset-bottom))] pt-[9px] shadow-[0_-6px_18px_-12px_rgb(0_0_0/0.25)]">
        {currentItems.length > 0 && (
          <div className="mb-[9px] flex items-center justify-between px-1">
            <span className="qr-display text-[25px] leading-8 tracking-[-0.4px]">{t('Итого')}</span>
            <span className="text-[21px] font-bold tracking-[-0.6px]">{money(currentTotal)}</span>
          </div>
        )}
        <div className="flex gap-[5px]">
          {onReview && (
            <button type="button" onClick={onReview} className="qr-press min-h-[54px] flex-1 rounded-[17px] bg-qr-pill px-3 text-[16px] font-medium leading-[22px]">
              {t('Оставить отзыв')}
            </button>
          )}
          <AccentButton onClick={onBackToMenu} className={onReview ? 'flex-1 whitespace-nowrap !px-3' : 'flex-1'}>
            {t(onReview ? 'В меню' : 'Вернуться в меню')}
          </AccentButton>
        </div>
      </footer>
    </div>
  );
}
