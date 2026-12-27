import { useState, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { REPORT_PERIODS, ReportPeriodFilter } from '@/features/admin/pages/warehouse/ReportPeriodFilter';
import { useT } from '@/lib/i18n';
import type { Order, ReceiptPrintType } from '@/types';
import { useArchiveEmployees, type ArchivePerson } from './api';
import { ARCHIVE_FILTERS, ArchiveListEnd, ArchiveReceipt, useArchiveRow, useArchiveState } from './OrderArchiveParts';

/** «Архив чеков» on a phone; the till has its own screen (pos/PosArchive.tsx). */
export function WaiterOrderArchive({ everyone, onClose, onNewOrder, canStartOrder, onPrint, printing, titleActions }: {
  /** Whoever sees every order picks an employee; anyone else has only their own checks. */
  everyone: boolean;
  onClose: () => void;
  onNewOrder: () => void;
  canStartOrder: boolean;
  onPrint?: (order: Order, type: ReceiptPrintType) => void;
  printing: boolean;
  titleActions: ReactNode;
}) {
  const t = useT();
  const [person, setPerson] = useState<ArchivePerson | null>(null);
  const archive = useArchiveState(person, setPerson);
  const row = useArchiveRow(archive);
  const employees = useArchiveEmployees(archive.range, everyone);
  const [showMobileReceipt, setShowMobileReceipt] = useState(false);
  const receiptShown = showMobileReceipt && !!archive.selectedId;

  const people: ArchivePerson[] = [
    ...(employees.data?.waiters ?? []).map((waiter) => ({ kind: 'waiter' as const, ...waiter })),
    ...(employees.data?.cashiers ?? []).map((cashier) => ({ kind: 'cashier' as const, ...cashier })),
  ];
  // The chosen employee may have no checks in the new period: the choice stays visible.
  if (person && !people.some(({ kind, id }) => kind === person.kind && id === person.id)) people.unshift(person);
  const key = ({ kind, id }: ArchivePerson) => `${kind}:${id}`;

  return (
    <Modal open kind="screen" everywhere title={t('Архив чеков')} titleActions={titleActions} onClose={onClose}>
      <div className="flex h-full flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-white px-3 py-3 md:px-5">
          <div role="group" aria-label={t('Способ оплаты')} className="order-last flex w-full gap-1 overflow-x-auto md:order-none md:w-auto">
            {ARCHIVE_FILTERS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={archive.filter === value} onClick={() => { archive.setFilter(value); setShowMobileReceipt(false); }}
                className={`min-h-10 shrink-0 rounded-lg px-3 text-sm font-medium ${archive.filter === value
                  ? 'bg-primary/10 text-link'
                  : 'text-text-secondary hover:bg-background hover:text-text-primary'}`}>{t(label)}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {everyone && <Select className="h-9 w-52" ariaLabel={t('Чьи чеки показать')} value={person ? key(person) : ''}
              options={[{ value: '', label: t('Все сотрудники') }, ...people.map((one) => ({
                value: key(one), label: `${t(one.kind === 'waiter' ? 'Официант' : 'Кассир')}: ${one.name}`,
              }))]}
              onChange={(value) => { archive.setPerson(people.find((one) => key(one) === value) ?? null); setShowMobileReceipt(false); }} />}
            <ReportPeriodFilter preset={archive.period} today={archive.today} range={archive.range} label={t('Период')} allCaption={t('За всё время')} todayCaption={t('Сегодня')}
              presets={REPORT_PERIODS} onPreset={(value) => { archive.setPeriod(value); setShowMobileReceipt(false); }}
              onRange={(from, to) => { archive.setRange(from, to); setShowMobileReceipt(false); }} />
            <button type="button" className="btn-primary btn-md" onClick={onNewOrder} disabled={!canStartOrder}>{t('Новый заказ')}</button>
          </div>
        </div>
        <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(15rem,24%)_minmax(0,1fr)]">
          <div key={archive.listKey}
            className={`min-h-0 overflow-y-auto bg-background md:block md:border-r md:border-border ${receiptShown ? 'hidden' : ''}`}>
            <ul className="space-y-1 p-2">
              {archive.orders.map((order) => {
                const { title, amount, dishes, at, who, state } = row(order);
                const active = order.id === archive.selectedId;
                return <li key={order.id}>
                  <button type="button" aria-current={active ? 'true' : undefined} onClick={() => { archive.open(order.id); setShowMobileReceipt(true); }}
                    className={`grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 rounded-xl border p-3 text-left text-sm ${active
                      ? 'border-primary/30 bg-white shadow-sm'
                      : 'border-transparent hover:border-border hover:bg-white'}`}>
                    <span className="truncate font-semibold">{title}</span>
                    <span className="font-semibold tabular-nums">{amount}</span>
                    {dishes && <span className="col-span-2 truncate text-text-secondary">{dishes}</span>}
                    <span className="col-span-2 truncate text-xs text-text-muted">{at} · {who}{state && ` · ${state}`}</span>
                  </button>
                </li>;
              })}
            </ul>
            <div className="px-3 pb-3"><ArchiveListEnd archive={archive} buttonClass="btn-secondary btn-md w-full" /></div>
          </div>
          <div className={`min-h-0 min-w-0 overflow-y-auto md:block ${receiptShown ? '' : 'hidden'}`}>
            {archive.selectedId
              ? <ArchiveReceipt key={archive.selectedId} id={archive.selectedId} onShowList={() => setShowMobileReceipt(false)} onPrint={onPrint} printing={printing} />
              : !archive.list.isPending && <p className="px-4 py-10 text-center text-sm text-text-muted">{t('Здесь откроется выбранный чек')}</p>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
