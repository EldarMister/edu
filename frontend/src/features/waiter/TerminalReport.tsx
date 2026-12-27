import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Toggle } from '@/components/Toggle';
import { api, apiError } from '@/lib/api';
import { displayOrderNumber, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { usePreparationStations } from '@/features/kitchen/stations';
import { usePublicSettings } from '@/features/settings/api';
import { printTerminalReport } from './printReport';
import {
  averageCheck, cancellationPlace, kindLabel, openGroups, reportMoment, reportPayments, reportStamp, reportSummary,
  reportTitle, stationLabel, stationTotals, type TerminalReportData,
} from './reportData';
import './terminal-report.css';

const PRESETS = [
  { key: 'today', label: 'Сегодня', from: 0, to: 0 },
  { key: 'yesterday', label: 'Вчера', from: -1, to: -1 },
  { key: 'week', label: '7 дней', from: -6, to: 0 },
] as const;

const pad = (value: number) => String(value).padStart(2, '0');
/** A day as a `date` input takes it, in the cash desk's own time. */
const dayValue = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const moment = (day: string, time: string) => {
  const date = new Date(`${day}T${time || '00:00'}`);
  return Number.isNaN(date.getTime()) ? null : date;
};

type Form = { fromDay: string; fromTime: string; toDay: string; toTime: string; cashierId: string; byProduct: boolean };

/** The cashier's report at the terminal: first the period, the cashier and whether to list the dishes, then the report itself. */
export function TerminalReport({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [form, setForm] = useState<Form>(() => ({
    fromDay: dayValue(0), fromTime: '00:00', toDay: dayValue(0), toTime: '23:59', cashierId: '', byProduct: true,
  }));
  const [shown, setShown] = useState(false);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));

  // «Заканчивая 23:59» takes in the whole last minute.
  const fromDate = moment(form.fromDay, form.fromTime);
  const lastMinute = moment(form.toDay, form.toTime);
  const toDate = lastMinute && new Date(lastMinute.getTime() + 60_000);
  const valid = !!fromDate && !!toDate && fromDate < toDate;
  const range = valid ? { from: fromDate!.toISOString(), to: toDate!.toISOString() } : null;

  const cashiers = useQuery({
    queryKey: ['terminal-report-cashiers', range?.from, range?.to],
    enabled: !!range,
    queryFn: async () => (await api.get<{ id: string; name: string }[]>('/terminal/report/cashiers', { params: range })).data,
  });
  const report = useQuery({
    queryKey: ['terminal-report', range?.from, range?.to, form.cashierId],
    enabled: shown && !!range,
    queryFn: async () => (await api.get<TerminalReportData>('/terminal/report', {
      params: { ...range, cashierId: form.cashierId || undefined },
    })).data,
  });
  const cashierName = cashiers.data?.find(({ id }) => id === form.cashierId)?.name;

  const bar = (back: string | null, title: string) => (
    <div className="terminal-report-bar">
      {back ? <button type="button" className="terminal-report-back" onClick={() => setShown(false)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="m15 18-6-6 6-6" /></svg>
        <span className="terminal-report-back-long">{t(back)}</span>
        <span className="terminal-report-back-short">{t('Назад')}</span>
      </button> : <span />}
      <h3>{t(title)}</h3>
      <button type="button" className="terminal-report-close" aria-label={t('Закрыть')} onClick={onClose}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M18 6 6 18M6 6l12 12" /></svg>
      </button>
    </div>
  );

  if (!shown) {
    return (
      <Modal open kind="screen" onClose={onClose} panelClassName="max-w-2xl" toolbar={bar(null, 'Отчёт по продажам')}
        footer={<button type="button" className="btn-primary btn-lg w-full font-semibold sm:w-auto sm:px-8" disabled={!valid}
          onClick={() => setShown(true)}>{t('Составить отчёт')}</button>}>
        <div className="terminal-report-form">
          <div className="terminal-report-presets" role="group" aria-label={t('Период')}>
            {PRESETS.map(({ key, label, from, to }) => {
              const active = form.fromDay === dayValue(from) && form.toDay === dayValue(to) && form.fromTime === '00:00' && form.toTime === '23:59';
              return <button key={key} type="button" aria-pressed={active} className={active ? 'btn-primary btn-md' : 'btn-secondary btn-md'}
                onClick={() => set({ fromDay: dayValue(from), toDay: dayValue(to), fromTime: '00:00', toTime: '23:59' })}>{t(label)}</button>;
            })}
          </div>
          <FormRow label="Начиная с">
            <input type="date" className="input" aria-label={t('Дата начала')} value={form.fromDay} onChange={(event) => set({ fromDay: event.target.value })} />
            <input type="time" className="input terminal-report-time" aria-label={t('Время начала')} value={form.fromTime}
              onChange={(event) => set({ fromTime: event.target.value })} />
          </FormRow>
          <FormRow label="Заканчивая">
            <input type="date" className="input" aria-label={t('Дата окончания')} value={form.toDay} onChange={(event) => set({ toDay: event.target.value })} />
            <input type="time" className="input terminal-report-time" aria-label={t('Время окончания')} value={form.toTime}
              onChange={(event) => set({ toTime: event.target.value })} />
          </FormRow>
          <FormRow label="Кассир">
            <select className="input" aria-label={t('Кассир')} value={form.cashierId} onChange={(event) => set({ cashierId: event.target.value })}>
              <option value="">{t('Все кассиры')}</option>
              {form.cashierId && !cashierName && <option value={form.cashierId}>{t('Выбранный кассир')}</option>}
              {cashiers.data?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </FormRow>
          <FormRow label="Продажи по товарам" inline>
            <Toggle ariaLabel={t('Продажи по товарам')} checked={form.byProduct} onChange={(byProduct) => set({ byProduct })} />
          </FormRow>
          {!valid && <p className="terminal-report-note" role="alert">{t('Начало периода должно быть раньше конца')}</p>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal open kind="screen" onClose={onClose} panelClassName="max-w-4xl" toolbar={bar('Отчёт по продажам', 'Отчёт')}>
      {!range ? <p className="terminal-report-note" role="alert">{t('Начало периода должно быть раньше конца')}</p>
        : report.isError ? <p className="terminal-report-note" role="alert">{apiError(report.error)}</p>
          : !report.data ? <p className="terminal-report-note">{t('Загрузка…')}</p>
            : <ReportBody data={report.data} busy={report.isFetching} cashier={cashierName ?? (form.cashierId ? t('Выбранный кассир') : t('Все кассиры'))}
              byProduct={form.byProduct} />}
    </Modal>
  );
}

function FormRow({ label, inline, children }: { label: string; inline?: boolean; children: ReactNode }) {
  const t = useT();
  return <div className="terminal-report-field" data-inline={inline || undefined}><span>{t(label)}</span><div>{children}</div></div>;
}

function ReportBody({ data, busy, cashier, byProduct }: { data: TerminalReportData; busy: boolean; cashier: string; byProduct: boolean }) {
  const t = useT();
  const user = useAuth((state) => state.user);
  const { data: stations } = usePreparationStations();
  const cafeName = usePublicSettings().data?.cafeName ?? '';
  const { totals, open } = data;
  const withService = totals.service > 0 || data.waiters.some((row) => (row.service ?? 0) > 0);
  const stationSums = stationTotals(data.stations);
  // Before and after discounts only when the server knows the first and there was something to take off.
  const stationDiscounts = data.stations.every((row) => row.gross !== undefined) && stationSums.discount > 0;
  const cancellations = data.cancellations;
  const summary = reportSummary(totals);
  const products = byProduct ? data.products ?? [] : [];

  return (
    <article className="terminal-report" aria-busy={busy}>
      <header className="terminal-report-head">
        <div>
          <h2>{reportTitle(data.range, t)}</h2>
          <dl className="terminal-report-facts">
            {cafeName && <><dt>{t('Заведение')}</dt><dd>{cafeName}</dd></>}
            <dt>{t('Кассир')}</dt><dd>{cashier}</dd>
            <dt>{t('Начиная с')}</dt><dd>{reportStamp(data.range.from)}</dd>
            <dt>{t('Заканчивая')}</dt><dd>{reportStamp(new Date(new Date(data.range.to).getTime() - 60_000).toISOString())}</dd>
          </dl>
        </div>
        <button type="button" className="btn-primary btn-lg !flex-none font-semibold"
          onClick={() => printTerminalReport(data, { printedBy: user?.name ?? '', stations, cafeName, cashier, byProduct })}>
          {t('Распечатать')}
        </button>
      </header>

      {byProduct && (products.length ? <table className="terminal-report-products">
        <thead><tr><th>{t('Наименование')}</th><th>{t('Кол-во')}</th><th>{t('Цена')}</th><th>{t('Итого')}</th></tr></thead>
        <tbody>
          {products.map((row) => <tr key={`${row.name}:${row.price}`}>
            <td>{row.name}</td><td>{row.quantity}</td><td>{money(row.price)}</td><td>{money(row.amount)}</td>
          </tr>)}
        </tbody>
      </table> : <p className="terminal-report-empty">{t(data.products ? 'За период нет продаж' : 'Сервер пока не отдаёт продажи по товарам')}</p>)}

      <dl className="terminal-report-summary">
        <Leader label={t('Кол-во заказов')} value={String(totals.checks)} />
        <Leader label={t('Итого')} value={money(summary.gross)} strong />
        <Leader label={t('Скидки')} value={money(summary.discount)} indent />
        {summary.refunded > 0 && <Leader label={t('Возвраты')} value={money(summary.refunded)} indent />}
        <Leader label={t('С учётом скидок')} value={money(totals.revenue)} total />
      </dl>

      <section>
        <h4>{t('Оплаты')}</h4>
        <dl>
          {reportPayments(totals).map(({ label, amount }) => <Leader key={label} label={t(label)} value={money(amount)} />)}
          {totals.checks > 0 && <Leader label={t('Средний чек')} value={money(averageCheck(totals))} />}
          {totals.service > 0 && <Leader label={t('Обслуживание')} value={money(totals.service)} />}
          {totals.deliveryFee > 0 && <Leader label={t('Доставка')} value={money(totals.deliveryFee)} />}
          {data.promotions?.map((row) => <Leader key={row.name} label={`${t('Акция')} «${row.name}» · ${row.checks}`} value={`−${money(row.amount)}`} />)}
        </dl>
      </section>

      <section>
        <h4>{t('По официантам')}</h4>
        {data.waiters.length ? <table>
          <thead><tr>
            <th>{t('Официант')}</th><th>{t('Чеков')}</th><th>{t('Сумма')}</th>
            {withService && <th>{t('Обсл.')}</th>}<th>{t('ЗП')}</th>
          </tr></thead>
          <tbody>
            {data.waiters.map((row) => <tr key={row.id}>
              <td>{t(row.name)}</td><td>{row.checks}</td><td>{money(row.amount)}</td>
              {withService && <td>{money(row.service ?? 0)}</td>}<td>{money(row.salary)}</td>
            </tr>)}
          </tbody>
          <tfoot><tr>
            <td>{t('Итого')}</td><td>{totals.checks}</td><td>{money(totals.revenue)}</td>
            {withService && <td>{money(totals.service)}</td>}<td>{money(totals.salary)}</td>
          </tr></tfoot>
        </table> : <p className="terminal-report-empty">{t('За период нет закрытых чеков')}</p>}
      </section>

      <section>
        <h4>{t('По типам заказов')}</h4>
        <dl>
          {data.kinds.map((row) => <Leader key={row.kind} label={`${t(kindLabel(row.kind))} · ${row.checks}`} value={money(row.amount)} />)}
        </dl>
      </section>

      {data.stations.length > 0 && <section>
        <h4>{t('По цехам')}</h4>
        {stationDiscounts ? <table>
          <thead><tr><th>{t('Цех')}</th><th>{t('Сумма')}</th><th>{t('Скидка')}</th><th>{t('Итого')}</th></tr></thead>
          <tbody>
            {data.stations.map((row) => <tr key={row.station}>
              <td>{t(stationLabel(row.station, stations))}</td><td>{money(row.gross ?? row.amount)}</td>
              <td>{row.discount ? `−${money(row.discount)}` : '—'}</td><td>{money(row.amount)}</td>
            </tr>)}
          </tbody>
          <tfoot><tr>
            <td>{t('Итого')}</td><td>{money(stationSums.gross)}</td><td>−{money(stationSums.discount)}</td><td>{money(stationSums.amount)}</td>
          </tr></tfoot>
        </table> : <dl>
          {data.stations.map((row) => <Leader key={row.station} label={t(stationLabel(row.station, stations))} value={money(row.amount)} />)}
          <Leader label={t('Итого')} value={money(stationSums.amount)} strong />
        </dl>}
      </section>}

      <section>
        <h4>{t('Сейчас открыто')}</h4>
        {open.orders ? <dl>
          {openGroups(open).map(({ key, label, group }) => <div key={key} className="terminal-report-group" data-group={key}>
            <h5>{t(label)}</h5>
            {group.orders ? <>
              {group.waiters.map((row) => <Leader key={row.id} label={`${t(row.name)} · ${row.orders}`} value={money(row.amount)} indent />)}
              <Leader label={`${t('Сумма')} · ${group.orders}`} value={money(group.amount)} strong />
            </> : <p className="terminal-report-empty">{t('Нет')}</p>}
          </div>)}
          <Leader label={`${t('Всего открыто')} · ${open.orders}`} value={money(open.amount)} total />
        </dl> : <p className="terminal-report-empty">{t('Открытых заказов нет')}</p>}
      </section>

      {cancellations && <section>
        <h4>{t('Отмены')}{cancellations.rows.length > 0 && ` · ${cancellations.quantity} ${t('шт')} · ${money(cancellations.amount)}`}</h4>
        {cancellations.rows.length ? <table className="terminal-report-cancels">
          <thead><tr>
            <th>{t('Время')}</th><th>{t('Чек')}</th><th>{t('Официант')}</th><th>{t('Блюдо')}</th><th>{t('Кол-во')}</th><th>{t('Сумма')}</th>
          </tr></thead>
          <tbody>
            {cancellations.rows.map((row, index) => <tr key={`${row.at}:${index}`}>
              <td>{reportMoment(row.at, data.range)}</td>
              <td>№{displayOrderNumber(row.orderNumber)}<small>{cancellationPlace(row, t)}</small></td>
              <td>{t(row.waiter)}{row.by && row.by !== row.waiter && <small>{t('Отменил')}: {row.by}</small>}</td>
              <td>{row.name}{row.reason && <small>{row.reason}</small>}</td>
              <td>−{row.quantity}</td>
              <td>{money(row.amount)}</td>
            </tr>)}
          </tbody>
          <tfoot><tr>
            <td colSpan={4}>{t('Итого')}</td><td>−{cancellations.quantity}</td><td>{money(cancellations.amount)}</td>
          </tr></tfoot>
        </table> : <p className="terminal-report-empty">{t('За период отмен нет')}</p>}
      </section>}
      <p className="terminal-report-printed">{t('Составлен')}: {reportStamp(new Date().toISOString())}</p>
    </article>
  );
}

/** A figure of the report: its name, a thin line to the value, and the value. */
function Leader({ label, value, strong = false, total = false, indent = false }: {
  label: string; value: string; strong?: boolean; total?: boolean; indent?: boolean;
}) {
  return (
    <div className="terminal-report-leader" data-strong={strong || undefined} data-total={total || undefined} data-indent={indent || undefined}>
      <dt>{label}</dt><span aria-hidden /><dd>{value}</dd>
    </div>
  );
}
