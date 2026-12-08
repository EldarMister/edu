import { ModifierPicker } from './ModifierPicker';
import { useCart } from './cart';
import { useState } from 'react';
import type { CartLine } from '@/types';
import { useT } from '@/lib/i18n';
import { NumberTicker } from '@/components/NumberTicker';
import { canIncreaseCartLine, cartLineAmounts, cartLineKey, cartLineName, cartSetChanged } from './cart';

/**
 * Компактный список блюд корзины: название · «−» кол-во «+» · цена,
 * с тонкими разделителями. Используется и в мобильном bottom sheet,
 * и в desktop-панели заказа, чтобы вид был одинаковым.
 */
export function CartLinesList({
  lines,
  inc,
  dec,
  onToggleTakeaway,
  priceWidth = 'w-[68px]',
}: {
  lines: CartLine[];
  inc: (lineKey: string) => void;
  dec: (lineKey: string) => void;
  /** Переключение «с собой» для позиции. Если не передан — чип не показывается. */
  onToggleTakeaway?: (lineKey: string, takeaway: boolean) => void;
  /** Ширина колонки цены (на desktop чуть шире). */
  priceWidth?: string;
}) {
  const t = useT();
  const [modifierLine, setModifierLine] = useState<CartLine | null>(null);
  const setLineModifiers = useCart((state) => state.setLineModifiers);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  return (
    <div className="divide-y divide-border">
      {modifierLine && <ModifierPicker editing line={modifierLine} onClose={() => setModifierLine(null)} onConfirm={(modifiers, variant) => {
        setLineModifiers(cartLineKey(modifierLine), modifiers, variant);
        setModifierLine(null);
      }} />}
      {lines.map((l) => {
        const key = cartLineKey(l);
        const amount = cartLineAmounts(l).final;
        const isSet = !!l.set;
        const changed = isSet && cartSetChanged(l);
        const open = expanded[key];
        const configurable = l.dish.hasModifiers || l.dish.allowIngredientExclusions || !!l.modifierSelections?.length || !!l.excludedIngredientIds?.length;
        const configurationLocked = l.editAllowed === false || l.cancelAllowed === false;
        const name = cartLineName(l);
        return (
          <div key={key} className="py-2">
            {/* In a narrow cart column the name wraps onto its own line instead of shrinking to nothing. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="min-w-[7.5rem] flex-1">
                {isSet || configurable ? <button
                  type="button"
                  onClick={() => isSet ? setExpanded((e) => ({ ...e, [key]: !e[key] })) : setModifierLine(l)}
                  className="block w-full text-left enabled:hover:underline"
                  disabled={!isSet && configurationLocked}
                  aria-expanded={isSet ? !!open : undefined}
                  aria-haspopup={!isSet ? 'dialog' : undefined}
                >
                  <span className="line-clamp-2 block break-words text-[15px] leading-5 text-text-primary">{name}</span>
                  {isSet && (
                    <span className="text-xs text-text-muted">
                      {changed ? t('Состав изменён') : `${l.set!.components.length} ${t('блюд')}`}
                      <span className="ml-1 text-primary">{open ? '▴' : '▾'}</span>
                    </span>
                  )}
                </button> : <span className="line-clamp-2 block break-words text-[15px] leading-5 text-text-primary">{name}</span>}
                {isSet && configurable && <button type="button" className="mt-1 text-xs text-primary" disabled={configurationLocked}
                  onClick={() => setModifierLine(l)}>{t('Добавки и состав')}</button>}
                {l.repeatUnavailable && <p className="text-xs text-text-muted">{t('Для новых порций выберите доступные добавки и состав.')}</p>}
                {l.modifierSelections?.map((option) => <p key={option.optionId} className="text-sm text-text-secondary">
                  {option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : `+ ${option.name} ×${option.quantity}`}
                </p>)}
                {l.excludedIngredientNames?.map((name) => <p key={name} className="text-sm text-warning">Без {name}</p>)}
                {/* Компактная метка «С собой» — только если позиция навынос. Тап снимает отметку. */}
                {l.takeaway && onToggleTakeaway && (
                  <button
                    type="button"
                    onClick={() => onToggleTakeaway(key, false)}
                    aria-label={t('Снять «с собой»')}
                    className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-white px-1.5 py-0.5 text-[11px] leading-none text-text-secondary"
                  >
                    <BagIcon className="h-3 w-3" />
                    {t('С собой')}
                  </button>
                )}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2.5">
                <RoundBtn disabled={l.editAllowed === false || l.cancelAllowed === false} variant="dec" onClick={() => dec(key)} label={t('Уменьшить количество')} />
                <span className="w-5 text-center text-[15px] font-medium text-text-primary">{l.quantity}</span>
                <RoundBtn disabled={!canIncreaseCartLine(l)} variant="inc" onClick={() => inc(key)} label={t('Увеличить количество')} />
              </div>
              <NumberTicker
                value={amount}
                className={`${priceWidth} shrink-0 justify-end text-[15px] font-semibold text-text-primary`}
              />
            </div>
            {l.restrictionReason && <p className="mt-1 text-xs text-amber-700">{l.restrictionReason}</p>}
            {isSet && open && (
              <ul className="mt-1.5 space-y-0.5 pl-1 text-[13px]">
                {l.set!.components.map((c) => (
                  <li key={c.componentId} className="text-text-secondary">
                    {c.action === 'removed' ? (
                      <span className="text-text-light line-through">{c.originalName}</span>
                    ) : c.action === 'replaced' ? (
                      <span>
                        <span className="text-text-light line-through">{c.originalName}</span>
                        <span className="text-primary"> → {c.finalName}</span>
                      </span>
                    ) : (
                      <span>{c.originalName}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Маленький тумблер «С собой» для шапки корзины (весь заказ навынос). */
export function TakeawaySwitch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="inline-flex items-center gap-2 text-sm text-text-secondary"
    >
      <span>С собой</span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          on ? 'bg-primary' : 'bg-slate-300'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-paper shadow transition-transform ${
            on ? 'translate-x-[18px]' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

/** Иконка пакета для отметки «с собой». */
export function BagIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M6 2 4 6v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6l-2-4Z" />
      <path d="M4 6h16M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

export function RoundBtn({
  variant,
  onClick,
  label,
  disabled,
}: {
  disabled?: boolean;
  variant: 'inc' | 'dec';
  onClick: () => void;
  label: string;
}) {
  const isDec = variant === 'dec';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      disabled={disabled}
      className={`flex h-7 w-7 items-center justify-center rounded-full border bg-white transition-colors ${
        isDec
          ? 'border-red-400 text-red-500 hover:bg-red-50'
          : 'border-primary text-primary hover:bg-primary/5'
      }`}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M3 7h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        {!isDec && <path d="M7 3v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
      </svg>
    </button>
  );
}
