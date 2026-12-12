import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NumberTicker } from '@/components/NumberTicker';
import { apiError } from '@/lib/api';
import { dishUnitPrice, getGuestPosition, useAddItem, type QrDish, type QrMenu } from './api';
import { CartDishCard, orderableDishes } from './cart';
import { useQrT } from './i18n';
import { IconChevron, IconClose, IconComment } from './icons';
import { BottomSheet, CommentSheet, DiscountBadge, DishPhoto, RadioMark, Stepper } from './ui';

const RECOMMENDATIONS = 12;

/** Шторка блюда: фото, описание, выбор варианта, подборка и добавление в общий заказ. */
export function ProductSheet({
  token,
  dish,
  menu,
  onClose,
  onAdd,
  viewOnly = false,
}: {
  token: string;
  dish: QrDish | null;
  menu: QrMenu;
  onClose: () => void;
  /** Предпросмотр в кабинете: «Добавить» не идёт на сервер, а отдаёт блюдо сюда. */
  onAdd?: (dish: QrDish, quantity: number, variantId: string | null) => void;
  /** Онлайн-меню: блюдо только смотрят — цены вариантов списком, без комментария и «Добавить». */
  viewOnly?: boolean;
}) {
  // Пока шторка уезжает вниз, в ней остаётся последнее открытое блюдо.
  const [shown, setShown] = useState(dish);
  const [comment, setComment] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);
  const { t } = useQrT();

  useEffect(() => {
    if (dish) setShown(dish);
  }, [dish]);

  // У каждого блюда свой комментарий: новое блюдо — пустое поле.
  const dishId = dish?.id ?? null;
  useEffect(() => {
    setComment('');
    setCommentOpen(false);
  }, [dishId]);

  const current = dish ?? shown;
  return (
    <>
      <BottomSheet open={!!dish} onClose={onClose} tall overPhoto>
        {current && (
          <ProductBody
            key={current.id}
            token={token}
            dish={current}
            menu={menu}
            comment={comment}
            onEditComment={() => setCommentOpen(true)}
            onClose={onClose}
            onAdd={onAdd}
            viewOnly={viewOnly}
          />
        )}
      </BottomSheet>
      <CommentSheet
        open={commentOpen && !!dish}
        label={t('Комментарий к блюду')}
        value={comment}
        onSave={setComment}
        onClose={() => setCommentOpen(false)}
      />
    </>
  );
}

function ProductBody({
  token,
  dish,
  menu,
  comment,
  onEditComment,
  onClose,
  onAdd,
  viewOnly,
}: {
  token: string;
  dish: QrDish;
  menu: QrMenu;
  comment: string;
  onEditComment: () => void;
  onClose: () => void;
  onAdd?: (dish: QrDish, quantity: number, variantId: string | null) => void;
  viewOnly: boolean;
}) {
  const { t, money, from } = useQrT();
  const add = useAddItem(token);
  const hasVariants = dish.variants.length > 0;
  const [variantId, setVariantId] = useState<string | null>(hasVariants ? dish.variants[0].id : null);
  const [quantity, setQuantity] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = useRef<HTMLParagraphElement>(null);

  const variant = hasVariants ? dish.variants.find((item) => item.id === variantId) ?? dish.variants[0] : null;
  const price = dishUnitPrice(dish, variant?.price ?? dish.price);
  const sale = price.percent > 0;
  const description = dish.description?.trim() ?? '';
  // Варианты показываем как доплату к самому дешёвому: «+0 сом», «+100 сом».
  const variantPrices = dish.variants.map((item) => dishUnitPrice(dish, item.price).final);
  const cheapest = variantPrices.length > 0 ? Math.min(...variantPrices) : 0;

  // «Всё описание» нужно только когда текст не помещается в три строки.
  useLayoutEffect(() => {
    const node = text.current;
    if (node && !expanded) setClamped(node.scrollHeight > node.clientHeight + 1);
  }, [description, expanded]);

  const recommendations = useMemo(() => {
    const others = orderableDishes(menu.dishes).filter((item) => item.id !== dish.id);
    const sameCategory = others.filter((item) => item.categoryId === dish.categoryId);
    const rest = others.filter((item) => item.categoryId !== dish.categoryId);
    return [...sameCategory, ...rest].slice(0, RECOMMENDATIONS);
  }, [menu.dishes, dish.id, dish.categoryId]);

  const submit = async () => {
    setError(null);
    if (onAdd) {
      onAdd(dish, quantity, variant?.id ?? null);
      onClose();
      return;
    }
    try {
      const coords = menu.geo.required ? await getGuestPosition() : null;
      await add.mutateAsync({
        dishId: dish.id,
        variantId: variant?.id,
        quantity,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      });
      onClose();
    } catch (cause) {
      setError(apiError(cause));
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label={t('Закрыть')}
        onClick={onClose}
        className="qr-press absolute right-3 top-3 z-10 flex h-[42px] w-[42px] items-center justify-center rounded-full bg-qr-knob text-qr-ink"
      >
        <IconClose size={24} />
      </button>

      <div className="qr-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">
        <div className="overflow-hidden rounded-b-[26px] bg-qr-surface">
          <DishPhoto
            src={dish.imageUrl}
            name={dish.name}
            eager
            className={`w-full ${!dish.imageUrl ? 'aspect-[100/46]' : hasVariants ? 'aspect-[100/64]' : 'aspect-[100/78]'}`}
          />
          {(sale || description) && (
            <div className="flex flex-col items-start gap-3 px-4 pb-[18px] pt-3.5">
              <DiscountBadge percent={price.percent} size="tag" />
              {description && (
                <div className="relative w-full">
                  <p ref={text} className={`whitespace-pre-line text-[15px] leading-5 ${expanded ? '' : 'line-clamp-3'}`}>
                    {description}
                  </p>
                  {clamped && !expanded && (
                    <button
                      type="button"
                      onClick={() => setExpanded(true)}
                      className="absolute bottom-0 right-0 pl-12 text-[14px] leading-5 text-qr-dim"
                      style={{ background: 'linear-gradient(90deg, transparent, var(--qr-surface) 40px)' }}
                    >
                      {t('Всё описание')}
                    </button>
                  )}
                  {expanded && (
                    <button type="button" onClick={() => setExpanded(false)} className="ml-auto block pb-1 pt-0.5 text-[14px] leading-5 text-qr-dim">
                      {t('Свернуть')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {hasVariants && viewOnly && (
          <div className="mt-1.5 rounded-[26px] bg-qr-surface px-4 pb-2.5 pt-5">
            <h3 className="mb-1 text-[13px] font-normal leading-5 text-qr-dim">{t('Варианты')}</h3>
            <ul>
              {dish.variants.map((item, index) => (
                <li
                  key={item.id}
                  className={`flex min-h-[52px] items-center justify-between gap-3 py-3 ${index > 0 ? 'border-t border-qr-line' : ''}`}
                >
                  <span className="min-w-0 text-[14px] leading-5">{item.name}</span>
                  <span className={`shrink-0 text-[14px] font-semibold leading-5 ${sale ? 'text-qr-sale' : ''}`}>{money(variantPrices[index])}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {hasVariants && !viewOnly && (
          <div className="mt-1.5 rounded-[26px] bg-qr-surface px-4 pb-2.5 pt-5">
            <h3 className="mb-1 text-[13px] font-normal leading-5 text-qr-dim">{t('Выберите вариант')}</h3>
            <div role="radiogroup" aria-label={t('Выберите вариант')}>
              {dish.variants.map((item, index) => {
                const checked = item.id === variant?.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => setVariantId(item.id)}
                    className="flex min-h-[59px] w-full items-center gap-3.5 text-left"
                  >
                    <RadioMark checked={checked} />
                    <span
                      className={`flex min-h-[59px] min-w-0 flex-1 flex-wrap content-center items-baseline gap-x-2.5 py-3 ${
                        index > 0 ? 'border-t border-qr-line' : ''
                      }`}
                    >
                      <span className="text-[14px] leading-5">{item.name}</span>
                      <span className="text-[14px] leading-5 text-qr-dim">+{money(variantPrices[index] - cheapest)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!viewOnly && <div className="mt-1.5 rounded-[24px] bg-qr-surface px-4 py-[15px]">
          <button
            type="button"
            onClick={onEditComment}
            className="qr-press flex min-h-[48px] w-full items-center gap-[7px] rounded-[17px] bg-qr-pill px-2.5 text-left"
          >
            <IconComment size={21} className="shrink-0" />
            <span className="h-[25px] w-px shrink-0 bg-qr-line" />
            <span className={`min-w-0 flex-1 pl-1 text-[12px] font-medium leading-[15px] line-clamp-2 ${comment ? '' : 'text-qr-muted'}`}>
              {comment || t('Комментарий к блюду')}
            </span>
            <IconChevron size={18} className="shrink-0" />
          </button>
        </div>}

        {recommendations.length > 0 && (
          <div className="mt-1.5 rounded-[26px] bg-qr-surface px-4 pb-[18px] pt-4">
            <h3 className="qr-display mb-4 text-[25px] leading-8 tracking-[-0.4px]">{t('Вам может понравиться')}</h3>
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-3 min-[360px]:grid-cols-3">
              {recommendations.map((item) => (
                <CartDishCard key={item.id} dish={item} compact tall />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 bg-qr-surface px-2 pb-[max(14px,env(safe-area-inset-bottom))] pt-2.5">
        {error && <p className="mb-2 px-2 text-center text-[13px] leading-[19px] text-[#c74747]">{error}</p>}
        <div className="flex min-h-[24px] items-center justify-between gap-2.5 px-2">
          <p className={`line-clamp-2 min-w-0 flex-1 leading-5 ${viewOnly ? 'text-[16px] font-medium' : 'text-[14px]'}`}>
            {dish.name}
            {variant && !viewOnly && <span className="text-[12px] text-[#b2b2b2]"> {variant.name}</span>}
          </p>
          {viewOnly ? (
            <span className="flex max-w-[48%] flex-wrap items-baseline justify-end gap-x-1.5">
              {sale && !hasVariants && <span className="text-[12px] leading-[18px] text-qr-dim line-through">{money(price.unit)}</span>}
              <span className={`text-[17px] font-semibold leading-[22px] ${sale ? 'text-qr-sale' : ''}`}>
                {hasVariants ? from(money(cheapest)) : money(price.final)}
              </span>
            </span>
          ) : (
          <span className="flex max-w-[48%] flex-wrap items-end justify-end gap-x-1">
            {sale && <span className="text-[11px] leading-[18px] text-qr-dim line-through">{money(price.unit * quantity)}</span>}
            <NumberTicker value={price.final * quantity} format={money} className={`h-[22px] items-center text-[15px] font-semibold ${sale ? 'text-qr-sale' : ''}`} />
          </span>
          )}
        </div>
        {!viewOnly && <div className="mt-2.5 flex items-center gap-[5px]">
          <Stepper
            variant="footer"
            value={quantity}
            onChange={setQuantity}
            disabled={add.isPending}
            name={dish.name}
            style={{ width: 'clamp(108px, 29%, 126px)' }}
          />
          <button
            type="button"
            onClick={submit}
            disabled={add.isPending}
            className="qr-press h-14 min-w-0 flex-1 rounded-[17px] bg-qr-accent px-2.5 text-center text-[16px] font-medium leading-5 text-qr-accent-ink"
          >
            {t(add.isPending ? 'Добавляем…' : 'Добавить')}
          </button>
        </div>}
      </div>
    </>
  );
}
