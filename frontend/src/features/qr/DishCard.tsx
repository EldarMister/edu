import { memo } from 'react';
import { dishFromPrice, type QrDish } from './api';
import { useQrT } from './i18n';
import { IconPlus } from './icons';
import { DiscountBadge, DishPhoto, Stepper } from './ui';

/** Карточка блюда: фото, поверх него «+» или счётчик, под фото — цена и название. */
export const DishCard = memo(function DishCard({
  dish,
  quantity = 0,
  compact = false,
  tall = false,
  disabled = false,
  viewOnly = false,
  onOpen,
  onIncrease,
  onDecrease,
}: {
  dish: QrDish;
  quantity?: number;
  /** Узкая карточка в три колонки: «Вам может понравиться» и «Что-то ещё?». */
  compact?: boolean;
  /** Вытянутое фото (1 : 1,14) — в подборках; в сетке меню фото квадратное. */
  tall?: boolean;
  disabled?: boolean;
  /** Только просмотр (онлайн-меню): карточка открывает блюдо, добавить его нельзя. */
  viewOnly?: boolean;
  onOpen: () => void;
  onIncrease: () => void;
  onDecrease: () => void;
}) {
  const { t, from, money } = useQrT();
  const price = dishFromPrice(dish);
  const hasVariants = dish.variants.length > 0;
  const label = money(price.final);
  const sale = price.percent > 0;
  return (
    <div className="relative min-w-0">
      <button type="button" onClick={onOpen} aria-label={dish.name} className="qr-press block w-full text-left">
        <span className={`relative block overflow-hidden bg-qr-soft ${compact ? 'rounded-[20px]' : 'rounded-[24px]'}`}>
          <DishPhoto src={dish.imageUrl} name={dish.name} className={`w-full ${tall ? 'aspect-[100/114]' : 'aspect-square'}`} />
          <DiscountBadge
            percent={price.percent}
            size={compact ? 'small' : 'card'}
            className={`absolute ${compact ? 'left-[9px] top-[9px]' : 'left-3 top-3'}`}
          />
        </span>
        <span className="block px-[5px] pt-2">
          <span className={`flex min-h-[22px] ${compact ? 'flex-col items-start' : 'flex-wrap items-baseline gap-x-1'}`}>
            <span className={`font-bold leading-[22px] ${compact ? 'text-[14px]' : 'text-[15px]'} ${sale ? 'text-qr-sale' : ''}`}>
              {hasVariants ? from(label) : label}
            </span>
            {sale && <span className="truncate text-[11px] leading-[17px] text-qr-dim line-through">{money(price.unit)}</span>}
          </span>
          <span className={`mt-px line-clamp-2 ${compact ? 'text-[12px] leading-[15px]' : 'text-[13px] leading-[17px]'}`}>{dish.name}</span>
          {!compact && dish.description && (
            <span className="mt-px block truncate text-[12px] leading-4 text-qr-dim">{dish.description}</span>
          )}
        </span>
      </button>
      {/* Кнопки лежат поверх фото отдельно от ссылки на блюдо: нажатия не пересекаются. */}
      {!viewOnly && <div className={`pointer-events-none absolute inset-x-0 top-0 ${tall ? 'aspect-[100/114]' : 'aspect-square'}`}>
        <div className="absolute inset-x-2 bottom-2 flex h-[38px] items-center justify-end">
          {quantity > 0 ? (
            <div className="pointer-events-auto w-full">
              <Stepper
                variant="card"
                value={quantity}
                min={1}
                name={dish.name}
                disabled={disabled}
                onChange={(next) => (next > quantity ? onIncrease() : onDecrease())}
                onRemove={onDecrease}
              />
            </div>
          ) : (
            <button
              type="button"
              aria-label={`${t('Добавить')}: ${dish.name}`}
              disabled={disabled}
              onClick={onIncrease}
              className="qr-press pointer-events-auto flex h-[38px] w-[38px] items-center justify-center rounded-full bg-qr-knob text-qr-ink shadow-[var(--qr-knob-shadow)]"
            >
              <IconPlus size={24} />
            </button>
          )}
        </div>
      </div>}
    </div>
  );
});
