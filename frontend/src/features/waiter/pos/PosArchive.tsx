import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { REPORT_PERIODS, ReportPeriodFilter } from '@/features/admin/pages/warehouse/ReportPeriodFilter';
import { useTillRefundRequests } from '@/features/refunds/api';
import { TillRefundQueue } from '@/features/refunds/TillRefundQueue';
import { useT } from '@/lib/i18n';
import type { Order, ReceiptPrintType } from '@/types';
import { useArchiveEmployees, type ArchivePerson } from '../api';
import { ARCHIVE_FILTERS, ArchiveListEnd, ArchiveReceipt, useArchiveRow, useArchiveState } from '../OrderArchiveParts';
import { PosBar, type BoardView } from './PosBoard';
import { Chevron, IconPlus, PosBadge } from './PosParts';

/** «Архив чеков» of the till: the closed checks of the venue on the left, the open one on the right. */
export function PosArchive({ person, onPerson, everyone, canWork, onView, onPrint, printing, functionsOpen, onFunctions, onLock }: {
  person: ArchivePerson | null;
  onPerson: (person: ArchivePerson | null) => void;
  /** Whoever sees every order picks an employee; anyone else has only their own checks. */
  everyone: boolean;
  canWork: boolean;
  onView: (view: BoardView) => void;
  onPrint?: (order: Order, type: ReceiptPrintType) => void;
  printing: boolean;
  functionsOpen: boolean;
  onFunctions: () => void;
  onLock: () => void;
}) {
  const t = useT();
  const archive = useArchiveState(person, onPerson);
  const row = useArchiveRow(archive);
  const [picking, setPicking] = useState(false);
  const refundRequests = useTillRefundRequests();
  const [queueOpen, setQueueOpen] = useState(false);
  const employees = useArchiveEmployees(archive.range, everyone && picking);

  const choice = (label: string, value: ArchivePerson | null) => {
    const chosen = value ? person?.kind === value.kind && person.id === value.id : !person;
    return <button key={value ? value.kind + value.id : 'all'} type="button" aria-pressed={chosen}
      className={`pos-tile${chosen ? ' pos-tile--accent' : ''}`} onClick={() => { archive.setPerson(value); setPicking(false); }}>{label}</button>;
  };

  return (
    <div className="pos">
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--green" disabled={!canWork} onClick={() => onView('tables')}>
          <IconPlus size={20} />{t('Новый заказ')}
        </button>
        {everyone ? <button type="button" className="pos-tile pos-tile--grow" aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)}>
          <span className="pos-info-title">{person ? `${t(person.kind === 'waiter' ? 'Официант' : 'Кассир')}: ${person.name}` : t('Все сотрудники')}</span>
          <Chevron direction="down" size={18} />
        </button> : <span className="pos-tile pos-tile--grow">{t('Мои чеки')}</span>}
        <ReportPeriodFilter preset={archive.period} today={archive.today} range={archive.range} label={t('Период')} allCaption={t('За всё время')} todayCaption={t('Сегодня')}
          presets={REPORT_PERIODS} onPreset={archive.setPeriod} onRange={archive.setRange} />
      </div>

      <div className="pos-row pos-sections">
        <div className="pos-joined" style={{ flex: '1 1 0' }} role="group" aria-label={t('Способ оплаты')}>
          {ARCHIVE_FILTERS.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={archive.filter === value}
              className={`pos-tile pos-tile--grow${archive.filter === value ? ' pos-tile--accent' : ''}`} onClick={() => archive.setFilter(value)}>{t(label)}</button>
          ))}
        </div>
        {refundRequests !== undefined && <button type="button" className="pos-tile" aria-haspopup="dialog" aria-expanded={queueOpen}
          onClick={() => setQueueOpen(true)}>{t('Заявки на возврат')}<PosBadge count={refundRequests} /></button>}
      </div>

      <div className="pos-body">
        <div key={archive.listKey} className="pos-checks">
          {archive.orders.map((order) => {
            const { title, amount, dishes, at, who, state } = row(order);
            return <button key={order.id} type="button" className="pos-check" aria-current={order.id === archive.selectedId ? 'true' : undefined}
              onClick={() => archive.open(order.id)}>
              <span className="pos-check-title">{title}</span>
              <span className="pos-check-sum">{amount}</span>
              {dishes && <span className="pos-check-note">{dishes}</span>}
              <span className="pos-check-note">{at} · {who}{state && <b> · {state}</b>}</span>
            </button>;
          })}
          <ArchiveListEnd archive={archive} buttonClass="pos-tile pos-tile--dark" />
        </div>
        <div className="pos-panel pos-panel--scroll pos-check-paper" key={archive.selectedId}>
          {archive.selectedId
            ? <ArchiveReceipt pos id={archive.selectedId} onPrint={onPrint} printing={printing} />
            : <p className="pos-empty">{t('Здесь откроется выбранный чек')}</p>}
        </div>
      </div>

      <PosBar view="archive" onView={onView} functionsOpen={functionsOpen} onFunctions={onFunctions} onLock={onLock} />

      {queueOpen && <TillRefundQueue onClose={() => setQueueOpen(false)} />}
      {picking && <Modal open title={t('Чьи чеки показать')} onClose={() => setPicking(false)} panelClassName="max-w-3xl">
        <div className="space-y-4 py-2">
          <div className="pos-people">{choice(t('Все сотрудники'), null)}</div>
          {employees.isError && <p role="alert" className="text-sm text-danger">{t('Не удалось загрузить сотрудников')}</p>}
          {([['waiter', 'Официанты: кто обслуживал', employees.data?.waiters], ['cashier', 'Кассиры: кто принял оплату', employees.data?.cashiers]] as const)
            .map(([kind, label, people]) => !!people?.length && <section key={kind} className="space-y-2">
              <h4 className="pos-menu-group">{t(label)}</h4>
              <div className="pos-people">{people.map(({ id, name }) => choice(name, { kind, id, name }))}</div>
            </section>)}
          {employees.isSuccess && !employees.data.waiters.length && !employees.data.cashiers.length
            && <p className="text-sm text-text-muted">{t('В чеках за этот период сотрудников нет')}</p>}
        </div>
      </Modal>}
    </div>
  );
}
