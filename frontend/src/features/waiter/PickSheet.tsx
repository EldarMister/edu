import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { NumberTicker } from '@/components/NumberTicker';
import { SheetHandle } from '@/components/SheetHandle';
import { useDialogEscape } from '@/components/useDialogEscape';
import { IconX } from '@/features/admin/components/icons';
import { useT } from '@/lib/i18n';
import { RoundBtn } from './RoundBtn';

const SHEET_MS = 520;
const SHEET_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';

/** The sheet of the waiter's phone where a dish is put together: its size, portions, additions. Opens while `item` is given. */
export function PickSheet<Item>({ item, onClose, zIndexClass = 'z-[70]', title, hint, label, children }: {
  item: Item | null;
  onClose: () => void;
  zIndexClass?: string;
  title: (item: Item) => string;
  hint: (item: Item) => string;
  label: string;
  children: (item: Item) => ReactNode;
}) {
  const t = useT();
  // The item stays on screen while the sheet slides away; every opening starts with a clean choice.
  const [shown, setShown] = useState<{ item: Item; opening: number } | null>(null);
  const [visible, setVisible] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useDialogEscape(panel, !!item, onClose);

  useEffect(() => {
    if (item) {
      setShown((previous) => ({ item, opening: (previous?.opening ?? 0) + 1 }));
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
    const id = setTimeout(() => {
      setShown(null);
    }, SHEET_MS);
    return () => clearTimeout(id);
  }, [item]);

  if (!shown) return null;

  return (
    <div className={`fixed inset-0 ${zIndexClass}`}>
      <div
        className="absolute inset-0 bg-black/40"
        style={{ transition: `opacity ${SHEET_MS}ms ease`, opacity: visible ? 1 : 0 }}
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panel}
        // While the sheet slides away its buttons are off: a second tap must not add the dish again.
        className={`terminal-dialog receipt-modal absolute inset-x-0 bottom-0 mx-auto flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-2xl bg-white shadow-soft ${item ? '' : 'pointer-events-none'}`}
        data-visible={visible}
        data-modal-panel={item ? true : undefined}
        style={{
          transition: `transform ${SHEET_MS}ms ${SHEET_EASE}`,
        }}
        role="dialog"
        aria-modal={!!item}
        aria-label={label}
      >
        <SheetHandle panel={panel} onClose={onClose} enabled={!!item && visible} className="md:hidden" />
        <div className="shrink-0 px-4 pb-2 md:pt-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="min-w-0 break-words text-xl font-semibold text-text-primary">{title(shown.item)}</h2>
            <button type="button" onClick={onClose} aria-label={t('Закрыть')}
              className="hidden shrink-0 rounded-lg p-1 text-text-muted hover:bg-background md:block"><IconX /></button>
          </div>
          <p className="mt-2 text-[15px] font-medium text-text-secondary">{hint(shown.item)}</p>
        </div>
        <Fragment key={shown.opening}>{children(shown.item)}</Fragment>
      </div>
    </div>
  );
}

export function PickList({ children }: { children: ReactNode }) {
  return <div className="no-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-3 pt-1">{children}</div>;
}

export function PickCounter({ name, count, min = 0, full = false, onChange }: {
  name: string;
  count: number;
  min?: number;
  full?: boolean;
  onChange: (delta: 1 | -1) => void;
}) {
  const t = useT();
  return (
    <div className="flex shrink-0 items-center">
      <RoundBtn large variant="dec" disabled={count <= min} onClick={() => onChange(-1)} label={`${t('Уменьшить количество')}: ${name}`} />
      <output aria-label={name} aria-live="polite" className="w-10 text-center text-[19px] font-semibold tabular-nums text-text-primary">{count}</output>
      <RoundBtn large variant="inc" disabled={full} onClick={() => onChange(1)} label={`${t('Увеличить количество')}: ${name}`} />
    </div>
  );
}

/**
 * A line to pick: a size or an addition. Until it is picked there is only its name and price, and a tap picks it;
 * then it shows its counter, or a tick when it is taken only once. Its height stays the same, so lines do not jump.
 */
export function PickRow({ name, photo, price, detail, note, count, once = false, full = false, disabled = false, plain = false, onChange, children }: {
  name: string;
  photo?: string | null;
  price?: string;
  /** Under the name of a picked line: its price or sum. */
  detail?: ReactNode;
  note?: ReactNode;
  count: number;
  once?: boolean;
  full?: boolean;
  disabled?: boolean;
  /** A line of a list instead of a card. */
  plain?: boolean;
  onChange: (delta: 1 | -1) => void;
  children?: ReactNode;
}) {
  const picked = count > 0;
  const counter = picked && !once;
  const second = <>{counter && detail}{note && <span className={counter && detail ? 'ml-2' : ''}>{note}</span>}</>;
  return (
    <div data-chosen={picked || undefined} className={plain ? '' : `pos-option rounded-xl border transition-colors ${picked ? 'border-primary bg-primary/5' : 'border-border bg-white'}`}>
      <div className={`flex items-center ${plain ? 'min-h-[52px]' : 'min-h-[66px] pr-3.5'} ${disabled ? 'opacity-50' : ''}`}>
        <button type="button" aria-pressed={picked} disabled={disabled || (counter && full)}
          onClick={() => onChange(once && picked ? -1 : 1)}
          className={`flex min-w-0 flex-1 items-center gap-3 self-stretch py-1.5 text-left disabled:cursor-default ${plain ? '' : 'pl-3.5'}`}>
          {photo && <img src={photo} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover" />}
          <span className="min-w-0 flex-1">
            <span className={`block break-words text-[16px] leading-5 text-text-primary ${picked || !plain ? 'font-medium' : ''}`}>{name}</span>
            {((counter && detail) || note) && <span className="mt-0.5 block text-[13px] leading-4 text-text-muted">{second}</span>}
          </span>
          {price && !counter && <span className={`shrink-0 text-text-primary ${plain ? 'text-[15px]' : 'text-[16px] font-semibold'}`}>{price}</span>}
          {once && picked && <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-white">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </span>}
        </button>
        {counter && <div className="pl-2"><PickCounter name={name} count={count} full={full} onChange={onChange} /></div>}
      </div>
      {children}
    </div>
  );
}

export function PickTotal({ value }: { value: number }) {
  const t = useT();
  return (
    <div className="min-w-[88px] shrink-0">
      <p className="text-[13px] leading-4 text-text-muted">{t('Итого')}</p>
      <NumberTicker value={value} className="mt-1 text-[20px] font-semibold text-text-primary" />
    </div>
  );
}

export function PickFooter({ start, label, disabled, onConfirm }: { start?: ReactNode; label: string; disabled: boolean; onConfirm: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-4 border-t border-border px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
      {start}
      <button type="button" className="btn-primary h-12 min-w-0 flex-1 truncate rounded-lg px-3 font-semibold disabled:opacity-50" disabled={disabled} onClick={onConfirm}>
        {label}
      </button>
    </div>
  );
}
