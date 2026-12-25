import { useState, type ReactNode } from 'react';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useT } from '@/lib/i18n';
import { ColumnButton } from '../components/ColumnControl';
import { ColumnCheckbox, ColumnPopover } from '../components/ColumnPopover';

/** Parts shared by the overview of the statistics and the page of expenses, so that both look and behave the same. */

const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' });
export const dayLabel = (value: string) => day.format(new Date(value + 'T00:00:00Z'));

/** Change against the previous period in percent; null when there is nothing to compare with. */
export function change(current: number, previous: number | null | undefined) {
  if (previous == null) return null;
  // Against zero a percentage says nothing (it would be «+100%» everywhere).
  if (!previous) return null;
  return Math.round((current - previous) / Math.abs(previous) * 100);
}

/** Which figures and blocks of a page the user keeps on the screen; remembered on this device. */
export function useShownBlocks(page: string) {
  const [hiddenList, setHiddenList] = useColumnPreference(page);
  const hidden = new Set(hiddenList.split(',').filter(Boolean));
  return {
    shown: (key: string) => !hidden.has(key),
    setShown: (key: string, on: boolean) => {
      const next = new Set(hidden);
      if (on) next.delete(key); else next.add(key);
      setHiddenList([...next].join(','));
    },
    reset: () => setHiddenList(''),
  };
}

export function BlockSettings({ groups, shown, setShown, onReset }: {
  groups: { title: string; items: (readonly [key: string, label: string])[] }[];
  shown: (key: string) => boolean; setShown: (key: string, on: boolean) => void; onReset: () => void;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <ColumnButton label={t('Показывать на экране')} expanded={!!anchor} onClick={(event) => setAnchor(anchor ? null : event.currentTarget)} />
      {anchor && <ColumnPopover anchor={anchor} title={t('Показывать на экране')} onClose={() => setAnchor(null)} onReset={onReset}>
        {groups.map(({ title, items }, index) => (
          <div key={title}>
            <p className={`px-1 pb-1 text-xs font-medium text-text-muted ${index ? 'mt-1 border-t border-border pt-2' : 'pt-0.5'}`}>{t(title)}</p>
            {items.map(([key, label]) => (
              <ColumnCheckbox key={key} checked={shown(key)} onChange={(checked) => setShown(key, checked)}>{t(label)}</ColumnCheckbox>
            ))}
          </div>
        ))}
      </ColumnPopover>}
    </>
  );
}

export type Figure = { key: string; label: string; value: string; delta: number | null; plain?: boolean; hint?: string; color?: string };

const MAIN_COLUMNS: Record<number, string> = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'xl:grid-cols-4' };

/** Lines between the main figures: three stand in a row from a tablet on, four only on a wide screen, two by two before it. */
function mainCell(count: number, index: number) {
  if (count === 4) return `${index % 2 ? 'border-l border-border pl-4 sm:pl-5' : ''} ${index === 2 ? 'xl:border-l xl:border-border xl:pl-5' : ''}`;
  return `${count === 3 && index === 0 ? 'col-span-2 sm:col-span-1' : ''}
    ${index > 0 ? 'sm:border-l sm:border-border sm:pl-5' : ''} ${(count === 3 ? index === 2 : index === 1) ? 'border-l border-border pl-4' : ''}`;
}

/** The figures of a period in one card: the main ones large, what explains them, then the counters. */
export function SummaryCard({ main, counters, swatches, details, extra, footnote }: {
  main: Figure[]; counters: Figure[]; swatches?: boolean; details?: ReactNode; extra?: ReactNode; footnote?: ReactNode;
}) {
  const t = useT();
  if (!main.length && !counters.length && !extra) return null;
  return (
    <section className="card min-w-0 p-4 sm:p-5" aria-label={t('Итоги периода')}>
      {main.length > 0 && (
        <div className={`grid grid-cols-2 gap-x-4 gap-y-4 ${MAIN_COLUMNS[main.length]}`}>
          {main.map((item, index) => (
            <div key={item.key} className={`min-w-0 ${mainCell(main.length, index)}`}>
              <p className="flex items-center gap-1.5 truncate text-[13px] text-text-muted">
                {swatches && index > 0 && item.color && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: item.color }} />}
                {t(item.label)}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="truncate text-[24px] font-semibold leading-tight text-text-primary sm:text-[26px]">{item.value}</span>
                {item.delta != null && <TrendPill value={item.delta} plain={item.plain} />}
              </div>
              {item.hint && <p className="mt-1 text-xs text-text-muted">{item.hint}</p>}
            </div>
          ))}
        </div>
      )}
      {details}
      {extra}
      {counters.length > 0 && <div className={main.length || extra ? 'mt-5 border-t border-border pt-4' : ''}><SummaryFigures items={counters} /></div>}
      {footnote && <p className="mt-4 text-xs text-text-muted">{footnote}</p>}
    </section>
  );
}

export function SummaryFigures({ items }: { items: Figure[] }) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((item) => (
        <div key={item.key} className="min-w-0">
          <p className="truncate text-[12px] text-text-muted">{t(item.label)}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-[17px] font-semibold leading-tight text-text-primary">{item.value}</span>
            {item.delta != null && <TrendPill value={item.delta} plain={item.plain} />}
          </div>
          {item.hint && <p className="mt-0.5 truncate text-xs text-text-muted">{item.hint}</p>}
        </div>
      ))}
    </div>
  );
}

export function Panel({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="card min-w-0 p-4 sm:p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 truncate text-base font-semibold text-text-primary">{title}</h3>
        {note != null && <span className="shrink-0 text-sm font-semibold text-text-primary">{note}</span>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-text-muted">{children}</p>;
}

/** Growth is green and a fall is red; for a cost neither is good or bad, so `plain` keeps it neutral. */
export function TrendPill({ value, plain }: { value: number; plain?: boolean }) {
  const flat = value === 0;
  const positive = value > 0;
  const cls = flat || plain ? 'bg-background text-text-muted' : positive ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger';
  return (
    <span className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[12px] font-semibold leading-none ${cls}`}>
      {!flat && (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" className={positive ? '' : 'rotate-180'}>
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      )}
      {positive ? '+' : ''}{value}%
    </span>
  );
}
