import type { ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Dish } from '@/types';
import { portionsLeft } from '../cart';
import { PickSum, useVariantCounts, variantPrice, type VariantPick } from '../VariantPickerSheet';

/** Tiles of a choice. `counted`: they keep the room for their counters, so the grid does not jump. */
export function PosPickGrid({ counted = false, children }: { counted?: boolean; children: ReactNode }) {
  return <div className="pos-pick-grid" data-counted={counted ? '' : undefined}>{children}</div>;
}

/** A tile to pick: a touch adds one. The picked one is blue and, unless it is taken only once, carries − N +. */
export function PosPickTile({ name, note, photo, count, once = false, full = false, disabled = false, onChange }: {
  name: string;
  note?: ReactNode;
  photo?: string | null;
  count: number;
  once?: boolean;
  full?: boolean;
  disabled?: boolean;
  onChange: (delta: 1 | -1) => void;
}) {
  const t = useT();
  const picked = count > 0;
  return <div className="pos-pick" data-picked={picked ? '' : undefined}>
    <button type="button" className="pos-pick-hit" aria-pressed={picked} disabled={disabled || (picked && !once && full)}
      onClick={() => onChange(once && picked ? -1 : 1)}>
      {photo && <img src={photo} alt="" loading="lazy" />}
      <span className="pos-cell-name">{name}</span>
      {note && <span className="pos-pick-note">{note}</span>}
    </button>
    {picked && !once && <PosPickCount name={name} count={count} full={full} onChange={onChange}
      labels={[`${t('Уменьшить количество')}: ${name}`, `${t('Увеличить количество')}: ${name}`]} />}
  </div>;
}

export function PosPickCount({ name, count, min = 0, full, labels, onChange }: {
  name: string; count: number; min?: number; full: boolean; labels: [string, string]; onChange: (delta: 1 | -1) => void;
}) {
  return <div className="pos-pick-count">
    <button type="button" aria-label={labels[0]} disabled={count <= min} onClick={() => onChange(-1)}>−</button>
    <output aria-label={name} aria-live="polite">{count}</output>
    <button type="button" aria-label={labels[1]} disabled={full} onClick={() => onChange(1)}>+</button>
  </div>;
}

export function PosPickFooter({ total, label, disabled, onCancel, onConfirm, children }: {
  total: number | null; label: string; disabled: boolean; onCancel: () => void; onConfirm: () => void; children?: ReactNode;
}) {
  const t = useT();
  return <div className="pos-pick-footer">
    <div className="pos-pick-total">{t('Итого')} <output aria-live="polite">{total == null ? '—' : money(total)}</output></div>
    {children}
    <button type="button" className="pos-tile pos-tile--red" onClick={onCancel}>{t('Отменить')}</button>
    <button type="button" className="pos-tile pos-tile--green" disabled={disabled} onClick={onConfirm}>{label}</button>
  </div>;
}

/** The sizes of a dish on the cash desk: several of them and several portions of each go to the check at once. */
export function PosVariants({ dish, onClose, onAdd }: { dish: Dish; onClose: () => void; onAdd: (picks: VariantPick[]) => void }) {
  const t = useT();
  const { counts, change, picks, portions, total, sum } = useVariantCounts(dish);
  return <Modal open kind="sheet" title={dish.name} onClose={onClose} panelClassName="max-w-2xl"
    footer={<PosPickFooter total={total} disabled={!portions} onCancel={onClose} onConfirm={() => onAdd(picks)}
      label={`${t('Добавить')}${portions ? ` · ${portions} ${t('шт.')}` : ''}`} />}>
    <div className="space-y-2 py-2">
      <h4 className="pos-menu-group">{t('Выберите размер и количество')}</h4>
      <PosPickGrid counted>
        {dish.variants.map((variant) => {
          const count = counts[variant.id] ?? 0;
          const left = portionsLeft(dish, variant);
          const price = variantPrice(dish, variant);
          return <PosPickTile key={variant.id} name={variant.name} count={count} full={left !== undefined && count >= left} disabled={left === 0}
            note={left === 0 ? t('Нет в наличии') : left !== undefined && count >= left ? `${t('Осталось')}: ${left}`
              : count > 1 ? <PickSum count={count} price={price} sum={sum(variant)} /> : price}
            onChange={(delta) => change(variant, delta)} />;
        })}
      </PosPickGrid>
    </div>
  </Modal>;
}

/** One touch on a size takes it: for the replacement of a rejected dish. */
export function PosOneVariant({ dish, onClose, onPick }: { dish: Dish; onClose: () => void; onPick: (variant: Dish['variants'][number]) => void }) {
  const t = useT();
  return <Modal open kind="sheet" title={dish.name} onClose={onClose} panelClassName="max-w-2xl">
    <div className="space-y-2 py-2">
      <h4 className="pos-menu-group">{t('Выберите размер')}</h4>
      <PosPickGrid>
        {dish.variants.map((variant) => {
          const outOfStock = portionsLeft(dish, variant) === 0;
          return <PosPickTile key={variant.id} once name={variant.name} count={0} disabled={outOfStock}
            note={outOfStock ? t('Нет в наличии') : variantPrice(dish, variant)} onChange={() => onPick(variant)} />;
        })}
      </PosPickGrid>
    </div>
  </Modal>;
}
