import { useState, type ReactNode } from 'react';
import { Spinner } from '@/components/Spinner';
import { displayOrderNumber, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { isForeignTable, TABLE_STATUS, TABLE_TONE, waiterTableStatus } from '@/lib/status';
import type { Hall, Order } from '@/types';
import type { AvailableWaiter } from '../api';
import { Chevron, PagedGrid } from './PosParts';

type Table = Hall['tables'][number];
const tableName = (table: Pick<Table, 'name' | 'number'>) => table.name || String(table.number);

/** Столы зала плитками, как на экране «Столы», с переключением зала стрелками. */
export function PosTablePicker({ halls, excludeId, viewerId, ordersByTable, selectedId, unavailable, busy, columns = 5, onPick }: {
  halls: Hall[];
  /** Стол, с которого переносят: его в списке нет. */
  excludeId: string;
  viewerId: string | null;
  ordersByTable: Map<string, Order>;
  selectedId: string | null;
  /** Стол, который нельзя выбрать (кроме чужих столов, они недоступны всегда). */
  unavailable?: (table: Table) => boolean;
  busy?: boolean;
  columns?: number;
  onPick: (table: Table) => void;
}) {
  const t = useT();
  const groups = halls
    .map((hall) => ({ id: hall.id, name: hall.name, tables: hall.tables.filter((table) => table.id !== excludeId) }))
    .filter((group) => group.tables.length > 0);
  const [hallId, setHallId] = useState(() =>
    halls.find((hall) => hall.tables.some(({ id }) => id === excludeId))?.id ?? groups[0]?.id ?? '');
  const index = Math.max(0, groups.findIndex(({ id }) => id === hallId));
  const hall = groups[index];
  const step = (direction: 1 | -1) => setHallId(groups[(index + direction + groups.length) % groups.length].id);

  const tile = (table: Table) => {
    const status = waiterTableStatus(table, viewerId);
    const foreign = isForeignTable(table, viewerId);
    const order = ordersByTable.get(table.id);
    return (
      <button key={table.id} type="button" aria-pressed={table.id === selectedId}
        disabled={busy || foreign || unavailable?.(table)}
        className={`pos-tile pos-order-tile${table.id === selectedId ? ' pos-tile--accent' : status === 'free' ? ' pos-tile--dark' : ''}`}
        data-tone={TABLE_TONE[status]} onClick={() => onPick(table)}>
        <span className="pos-order-top">
          <span className="pos-order-number">{tableName(table)}</span>
          {order && !foreign && <span className="pos-order-total">{money(order.finalAmount)}</span>}
        </span>
        <span className="pos-order-meta">{table.occupiedBy?.name ?? t('Свободен')}</span>
        <span className="pos-order-meta">{t(TABLE_STATUS[status].label)} • {table.seats} {t('мест')}</span>
      </button>
    );
  };

  return <>
    <div className="pos-joined pos-row">
      <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Предыдущий зал')}
        disabled={groups.length < 2} onClick={() => step(-1)}><Chevron direction="left" /></button>
      <span className="pos-tile pos-tile--grow" aria-live="polite">{hall?.name ?? t('Залы')}</span>
      <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Следующий зал')}
        disabled={groups.length < 2} onClick={() => step(1)}><Chevron direction="right" /></button>
    </div>
    {hall ? <PagedGrid free fit cells={hall.tables.map(tile)} columns={columns} minRow={96} resetKey={hall.id} label={t('Столы')} />
      : <p className="pos-empty">{t('Нет доступных столов для переноса')}</p>}
  </>;
}

/** Каркас экрана кассы: заголовок с «Назад», строка подсказки, содержимое и «Отмена» / действие внизу. */
function PosActionScreen({ title, facts, note, warn, busy, actionLabel, canAct, onAct, onClose, children }: {
  title: string;
  facts: string[];
  note: string;
  warn?: boolean;
  busy: boolean;
  actionLabel: string;
  canAct: boolean;
  onAct: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="pos">
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--fixed" disabled={busy} onClick={onClose}>{t('Назад')}</button>
        <div className="pos-info">
          <span className="pos-info-title">{title}</span>
          <div className="pos-info-sub">{facts.map((fact) => <span key={fact}>{fact}</span>)}</div>
        </div>
      </div>
      <div className={`pos-notice${warn ? '' : ' pos-notice--hint'}`} role={warn ? 'alert' : 'status'}><span>{note}</span></div>
      {children}
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--grow pos-tile--red" disabled={busy} onClick={onClose}>{t('Отмена')}</button>
        <button type="button" className="pos-tile pos-tile--grow pos-tile--green" disabled={busy || !canAct} onClick={onAct}>
          {busy ? <Spinner /> : t(actionLabel)}
        </button>
      </div>
    </div>
  );
}

const tableFacts = (t: (text: string) => string, table: Table, hallName?: string, order?: Order | null) =>
  [order ? `${t('Заказ')} ${displayOrderNumber(order.orderNumber)}` : '', `${t('Стол')}: ${tableName(table)}`, hallName ?? ''].filter(Boolean);

/** «Пересадить»: весь стол со всеми чеками переезжает на свободный стол. */
export function PosMoveTable({ table, hallName, order, halls, viewerId, ordersByTable, busy, error, onConfirm, onClose }: {
  table: Table;
  hallName?: string;
  order?: Order | null;
  halls: Hall[];
  viewerId: string | null;
  ordersByTable: Map<string, Order>;
  busy: boolean;
  error?: string | null;
  onConfirm: (targetTableId: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [target, setTarget] = useState<Table | null>(null);
  const note = error ?? (target
    ? `${t('Заказ переедет на стол')} ${tableName(target)}.`
    : t('Выберите свободный стол: заказ переедет на него целиком.'));
  return (
    <PosActionScreen title={t('Перенести стол')} facts={tableFacts(t, table, hallName, order)} note={note} warn={!!error}
      busy={busy} actionLabel="Перенести" canAct={!!target} onAct={() => target && onConfirm(target.id)} onClose={onClose}>
      <div className="pos-col pos-col--fill">
        <PosTablePicker halls={halls} excludeId={table.id} viewerId={viewerId} ordersByTable={ordersByTable}
          selectedId={target?.id ?? null} busy={busy} unavailable={({ status }) => status !== 'free'} onPick={setTarget} />
      </div>
    </PosActionScreen>
  );
}

/** «Передать стол»: официанты плитками, как остальной выбор на кассе. */
export function PosTransferTable({ table, hallName, order, waiters, loading, excludeWaiterId, busy, error, onConfirm, onClose }: {
  table: Table;
  hallName?: string;
  order?: Order | null;
  waiters: AvailableWaiter[];
  loading: boolean;
  excludeWaiterId: string | null;
  busy: boolean;
  error?: string | null;
  onConfirm: (waiter: AvailableWaiter) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<AvailableWaiter | null>(null);
  const list = waiters.filter(({ id }) => id !== excludeWaiterId);
  const note = error ?? (chosen
    ? `${t('Стол перейдёт официанту')} ${chosen.name}`
    : t('Выберите официанта, которому нужно передать стол'));
  const facts = tableFacts(t, table, hallName, order);
  if (order?.waiter?.name) facts.push(order.waiter.name);
  return (
    <PosActionScreen title={t('Передать стол')} facts={facts} note={note} warn={!!error}
      busy={busy} actionLabel="Передать" canAct={!!chosen} onAct={() => chosen && onConfirm(chosen)} onClose={onClose}>
      <div className="pos-col pos-col--fill">
        {loading ? <p className="pos-empty"><Spinner /></p>
          : list.length ? <PagedGrid free cells={list.map((waiter) => (
            <button key={waiter.id} type="button" aria-pressed={waiter.id === chosen?.id} disabled={busy}
              className={`pos-tile pos-order-tile${waiter.id === chosen?.id ? ' pos-tile--accent' : ' pos-tile--dark'}`}
              onClick={() => setChosen(waiter)}>
              <span className="pos-order-number">{waiter.name}</span>
              <span className="pos-order-meta">{t('Официант')}</span>
            </button>
          ))} columns={4} minRow={140} label={t('Официанты')} />
            : <p className="pos-empty">{t('Нет доступных официантов для передачи')}</p>}
      </div>
    </PosActionScreen>
  );
}
