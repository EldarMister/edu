import { SheetHandle } from '@/components/SheetHandle';
import { NumberTicker } from '@/components/NumberTicker';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { resolveApiImage } from '@/lib/image';
import { useQrT } from './i18n';
import { IconCheck, IconMinus, IconPlus } from './icons';

const SHEET_MS = 360;
const SHEET_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const plainNumber = (n: number) => String(n);

/** Логотип заведения: загруженная картинка или буква на акцентном круге. */
/** Логотип заведения; пока кафе не загрузило свой — знак EDU POS. */
export function CafeLogo({ src, size = 40 }: { src: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveApiImage(src);
  useEffect(() => setFailed(false), [resolved]);
  if (resolved && !failed) {
    return (
      <img
        src={resolved}
        alt=""
        onError={() => setFailed(true)}
        className="shrink-0 rounded-full bg-qr-soft object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return <img src="/brand/edupos-app-icon.svg" alt="" className="shrink-0 rounded-full" style={{ width: size, height: size }} />;
}

const SUN_RAYS = ['M12 1.4v2.4', 'm20.3 3.7-2.5 2.5', 'M22.6 12h-2.4', 'M12 22.6v-2.4', 'M1.4 12h2.4', 'm20.3 20.3-2.5-2.5', 'm3.7 20.3 2.5-2.5', 'm3.7 3.7 2.5 2.5'];

/**
 * Анимированный значок темы «Classic» (toggles.dev): солнце в светлой теме, луна в тёмной.
 * Сама анимация — в qr.css, блок .qr-theme-toggle.
 */
export function ThemeToggleIcon({ dark, size = 26 }: { dark: boolean; size?: number }) {
  const clip = `qr-theme-clip-${useId()}`;
  return (
    <svg className="qr-theme-toggle" data-dark={dark} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <clipPath id={clip}>
          <path d="M0 0h25a1 1 0 0010 10v14H0Z" />
        </clipPath>
      </defs>
      <g stroke="currentColor" strokeLinecap="round">
        <circle cx={12} cy={12} r={5} fill="currentColor" clipPath={`url(#${clip})`} />
        {SUN_RAYS.map((d) => (
          <path key={d} d={d} fill="none" strokeWidth={2} />
        ))}
      </g>
    </svg>
  );
}

/** Кнопка-иконка 44×44 в шапках экранов. */
export function IconButton({ label, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`qr-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-qr-ink ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Основная кнопка в акцентном цвете кафе. */
export function AccentButton({ className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`qr-press flex min-h-[54px] items-center justify-center gap-2 rounded-[17px] bg-qr-accent px-[22px] text-[16px] font-semibold leading-[22px] text-qr-accent-ink ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Маленькая зелёная точка online. */
export function OnlineDot({ on = true }: { on?: boolean }) {
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${on ? 'bg-[#22a35a]' : 'bg-qr-muted'}`} aria-hidden />;
}

const STEPPER = {
  /** Белый на фото карточки. */
  card: { box: 'h-[38px] w-full rounded-[19px] bg-qr-knob shadow-[var(--qr-knob-shadow)]', button: 'w-8', icon: 22, count: 'text-[14px] font-bold' },
  /** Крупный серый в подвале шторки блюда. */
  footer: { box: 'h-14 rounded-[17px] bg-qr-pill', button: 'w-10', icon: 23, count: 'text-[16px] font-semibold' },
  /** Серый в строке корзины. */
  soft: { box: 'h-[34px] rounded-[12px] bg-qr-pill', button: 'w-[31px]', icon: 21, count: 'text-[13px] font-semibold' },
} as const;

/** Счётчик количества. `min` — нижняя граница; при `onRemove` минус на границе убирает позицию. */
export function Stepper({
  value,
  onChange,
  onRemove,
  min = 1,
  max = 99,
  variant = 'soft',
  disabled = false,
  name,
  style,
}: {
  value: number;
  onChange: (value: number) => void;
  onRemove?: () => void;
  min?: number;
  max?: number;
  variant?: keyof typeof STEPPER;
  disabled?: boolean;
  name?: string;
  style?: CSSProperties;
}) {
  const { t } = useQrT();
  const look = STEPPER[variant];
  const atMin = value <= min;
  const decrease = () => (atMin ? onRemove?.() : onChange(value - 1));
  const suffix = name ? `: ${name}` : '';
  return (
    <div className={`flex shrink-0 items-center justify-between text-qr-ink ${look.box}`} style={style}>
      <button
        type="button"
        aria-label={`${t('Уменьшить')}${suffix}`}
        disabled={disabled || (atMin && !onRemove)}
        onClick={decrease}
        className={`qr-press flex h-full items-center justify-center ${look.button}`}
      >
        <IconMinus size={look.icon} />
      </button>
      <NumberTicker value={value} format={plainNumber} className={`min-w-[20px] justify-center ${look.count}`} />
      <button
        type="button"
        aria-label={`${t('Увеличить')}${suffix}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
        className={`qr-press flex h-full items-center justify-center ${look.button}`}
      >
        <IconPlus size={look.icon} />
      </button>
    </div>
  );
}

/** Круглая отметка выбора (вариант блюда) — слева от названия. */
export function RadioMark({ checked }: { checked: boolean }) {
  return (
    <span
      className={`flex h-[25px] w-[25px] shrink-0 items-center justify-center rounded-full border ${
        checked ? 'border-qr-accent bg-qr-accent text-qr-accent-ink' : 'border-qr-line bg-qr-soft text-transparent'
      }`}
    >
      <IconCheck size={16} strokeWidth={2.6} />
    </span>
  );
}

/** Bottom-sheet: затемнение + панель, выезжающая снизу. Рендерится внутри корня QR-меню. */
export function BottomSheet({
  open,
  onClose,
  children,
  tall = false,
  overPhoto = false,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Высокая шторка (карточка блюда) — на 92% экрана. */
  tall?: boolean;
  /** Ручка лежит поверх фото — рисуем её светлой. */
  overPhoto?: boolean;
}) {
  const [render, setRender] = useState(open);
  const [visible, setVisible] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setRender(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setVisible(false);
    const id = setTimeout(() => setRender(false), SHEET_MS);
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!render) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true">
      <div
        className="qr-backdrop"
        style={{ transition: `opacity ${SHEET_MS}ms ease`, opacity: visible ? 1 : 0 }}
        onClick={onClose}
      />
      <div
        ref={panel}
        className={`relative z-10 flex w-full max-w-md flex-col overflow-hidden bg-qr-bg ${
          tall ? 'h-[92dvh] rounded-t-[28px]' : 'max-h-[88dvh] rounded-t-[26px]'
        }`}
        style={{
          transform: visible ? 'translateY(0)' : 'translateY(100%)',
          transition: `transform ${SHEET_MS}ms ${SHEET_EASE}`,
        }}
      >
        {/* Ручка занимает только середину верхнего края: кнопки в углах шторки остаются нажимаемыми. */}
        <div className="qr-handle absolute left-1/2 top-0 z-20 w-[88px] -translate-x-1/2" data-over-photo={overPhoto}>
          <SheetHandle panel={panel} onClose={onClose} enabled={open && visible} className="!h-6" />
        </div>
        {children}
      </div>
    </div>
  );
}

/** Шторка комментария: одно поле с линией в цвет акцента и кнопка «Готово». */
export function CommentSheet({
  open,
  label,
  value,
  maxLength = 200,
  onSave,
  onClose,
}: {
  open: boolean;
  label: string;
  value: string;
  maxLength?: number;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = useQrT();
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    // Фокус после начала выезда шторки: иначе клавиатура дёргает анимацию.
    const timer = window.setTimeout(() => input.current?.focus(), 80);
    return () => window.clearTimeout(timer);
    // Значение читаем только в момент открытия.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = () => {
    onSave(draft.trim());
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose}>
      <form
        className="bg-qr-surface px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-[26px]"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <input
          ref={input}
          aria-label={label}
          className="qr-line-field mb-5"
          value={draft}
          maxLength={maxLength}
          enterKeyHint="done"
          onChange={(event) => setDraft(event.target.value)}
          placeholder={label}
        />
        <AccentButton type="submit" className="w-full">
          {t('Готово')}
        </AccentButton>
      </form>
    </BottomSheet>
  );
}

/** Центрированное подтверждение (отправка заказа, очистка своих позиций). */
export function ConfirmModal({
  open,
  title,
  text,
  cancelLabel,
  confirmLabel,
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  text: string;
  cancelLabel?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useQrT();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-6" role="dialog" aria-modal="true">
      <div className="qr-backdrop animate-fade-in" onClick={onCancel} />
      <div className="qr-pop relative z-10 w-full max-w-sm rounded-[26px] bg-qr-surface p-5">
        <h3 className="qr-display text-[25px] leading-8 tracking-[-0.4px]">{title}</h3>
        <p className="mt-2 text-[15px] leading-[22px] text-qr-ink-soft">{text}</p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="qr-press min-h-[54px] flex-1 rounded-[17px] bg-qr-pill px-3 text-[16px] font-medium leading-[22px]"
          >
            {cancelLabel ?? t('Отмена')}
          </button>
          <AccentButton onClick={onConfirm} disabled={busy} className="flex-1 !px-3">
            {confirmLabel ?? t('Отправить')}
          </AccentButton>
        </div>
      </div>
    </div>
  );
}

const PhotoPlaceholder = ({ className = '' }: { className?: string }) => (
  <div className={`flex items-center justify-center bg-qr-soft text-qr-muted ${className}`}>
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-1.7 1.2-2.5 3.2-2.5 6v4H17m0-10v18" />
    </svg>
  </div>
);

/** Фото блюда с fallback-заглушкой при отсутствии или ошибке загрузки. */
export function DishPhoto({ src, name, className = '', eager = false }: { src: string | null; name: string; className?: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveApiImage(src);
  useEffect(() => setFailed(false), [resolved]);
  if (!resolved || failed) return <PhotoPlaceholder className={className} />;
  return (
    <img
      src={resolved}
      alt={name}
      className={`bg-qr-soft object-cover ${className}`}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

/** Зелёный бейдж скидки. `size`: card — на фото карточки, small — в узкой карточке, tag — в шторке блюда. */
export function DiscountBadge({ percent, size = 'card', className = '' }: { percent: number; size?: 'card' | 'small' | 'tag' | 'thumb'; className?: string }) {
  if (percent <= 0) return null;
  const shape =
    size === 'card'
      ? 'rounded-[7px] px-[7px] py-1 text-[13px] leading-[17px]'
      : size === 'small'
        ? 'rounded-[7px] px-1.5 py-[3px] text-[12px] leading-4'
        : size === 'tag'
          ? 'rounded-[5px] px-[5px] py-0.5 text-[12px] leading-4'
          : 'rounded-[5px] px-1 py-px text-[9px] leading-3';
  return <span className={`bg-[#009b59] font-semibold text-white ${shape} ${className}`}>−{percent}%</span>;
}

/** Экран завершённого визита: стол закрыт официантом, заказывать нельзя. */
export function ClosedScreen({
  busy = false,
  onNewOrder,
  onReview,
}: {
  busy?: boolean;
  onNewOrder: () => void;
  onReview?: () => void;
}) {
  const { t } = useQrT();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 bg-qr-surface px-7 text-center">
      <div className="qr-pop flex h-[72px] w-[72px] items-center justify-center rounded-full bg-qr-offer-soft text-qr-offer">
        <IconCheck size={34} strokeWidth={2.4} />
      </div>
      <div>
        <h2 className="qr-display text-[31px] leading-10 tracking-[-0.6px]">{t('Заказ завершён')}</h2>
        <p className="mt-2 text-[15px] leading-[22px]">{t('Спасибо, что были у нас! Этот заказ закрыт.')}</p>
        <p className="mt-1 text-[13px] leading-5 text-qr-muted">{t('Чтобы заказать снова, начните новый заказ.')}</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        <AccentButton onClick={onNewOrder} disabled={busy}>{t('Сделать новый заказ')}</AccentButton>
        {onReview && (
          <button type="button" onClick={onReview} className="qr-press min-h-[54px] rounded-[17px] bg-qr-pill text-[16px] font-medium leading-[22px]">
            {t('Оставить отзыв')}
          </button>
        )}
      </div>
    </div>
  );
}
