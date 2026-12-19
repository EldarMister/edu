import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { api, apiError } from '@/lib/api';
import { displayOrderNumber, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { usePreparationStations } from '@/features/kitchen/stations';
import { printTerminalReport } from './printReport';
import {
  averageCheck, cancellationPlace, kindLabel, openGroups, reportMoment, reportPayments, stationLabel, stationTotals,
  type TerminalReportData,
} from './reportData';
import './terminal-report.css';

const PRESETS = [
  { key: 'today', label: 'Сегодня', from: 0, to: 1 },
  { key: 'yesterday', label: 'Вчера', from: -1, to: 0 },
  { key: 'week', label: '7 дней', from: -6, to: 1 },
] as const;
type Preset = (typeof PRESETS)[number]['key'] | 'custom';

const pad = (value: number) => String(value).padStart(2, '0');
/** A moment as a `datetime-local` input takes it, in the cash desk's own time. */
const inputValue = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
/** Midnight of today moved by whole days. */
const dayStart = (offset: number) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date;
};
const validDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** The cashier's report at the terminal: the money of a period, by waiter, and what is still open. */
export function TerminalReport({ onClose }: { onClose: () => void }) {
  const t = useT();
  const user = useAuth((state) => state.user);
  const { data: stations } = usePreparationStations();
  const [preset, setPreset] = useState<Preset>('today');
  const [from, setFrom] = useState(() => inputValue(dayStart(0)));
  const [to, setTo] = useState(() => inputValue(dayStart(1)));
  const fromDate = validDate(from);
  const toDate = validDate(to);
  const valid = !!fromDate && !!toDate && fromDate < toDate;

  const report = useQuery({
    queryKey: ['terminal-report', from, to],
    enabled: valid,
    queryFn: async () => (await api.get<TerminalReportData>('/terminal/report', {
      params: { from: fromDate!.toISOString(), to: toDate!.toISOString() },
    })).data,
  });
  const data = valid ? report.data : undefined;

  const pick = (key: Exclude<Preset, 'custom'>) => {
    const range = PRESETS.find((item) => item.key === key)!;
    setPreset(key);
    setFrom(inputValue(dayStart(range.from)));
    setTo(inputValue(dayStart(range.to)));
  };

  return (
    <Modal open title={t('Отчёт за период')} onClose={onClose} panelClassName="max-w-4xl"
      footer={<div className="flex w-full gap-2">
        <button type="button" className="btn-secondary btn-lg flex-1" onClick={onClose}>{t('Закрыть')}</button>
        <button type="button" className="btn-secondary btn-lg flex-1" disabled={!valid || report.isFetching} onClick={() => report.refetch()}>
          {t('Обновить')}
        </button>
        <button type="button" className="btn-primary btn-lg flex-1 font-semibold" disabled={!data}
          onClick={() => data && printTerminalReport(data, { cashier: user?.name ?? '', stations })}>
          {t('Печать')}
        </button>
      </div>}>
      <div className="terminal-report">
        <div className="terminal-report-period">
          <div className="terminal-report-presets" role="group" aria-label={t('Период')}>
            {PRESETS.map(({ key, label }) => (
              <button key={key} type="button" aria-pressed={preset === key}
                className={preset === key ? 'btn-primary btn-md' : 'btn-secondary btn-md'} onClick={() => pick(key)}>
                {t(label)}
              </button>
            ))}
          </div>
          <label className="terminal-report-date">
            <span>{t('С')}</span>
            <input type="datetime-local" className="input" value={from} max={to}
              onChange={(event) => { setPreset('custom'); setFrom(event.target.value); }} />
          </label>
          <label className="terminal-report-date">
            <span>{t('По')}</span>
            <input type="datetime-local" className="input" value={to} min={from}
              onChange={(event) => { setPreset('custom'); setTo(event.target.value); }} />
          </label>
        </div>

        {!valid ? <p className="terminal-report-note" role="alert">{t('Начало периода должно быть раньше конца')}</p>
          : report.isError ? <p className="terminal-report-note" role="alert">{apiError(report.error)}</p>
            : !data ? <p className="terminal-report-note">{t('Загрузка…')}</p>
              : <ReportBody data={data} stations={stations} busy={report.isFetching} />}
      </div>
    </Modal>
  );
}

function ReportBody({ data, stations, busy }: { data: TerminalReportData; stations?: { id: string; name: string }[]; busy: boolean }) {
  const t = useT();
  const { totals, open } = data;
  const withService = totals.service > 0 || data.waiters.some((row) => (row.service ?? 0) > 0);
  const stationSums = stationTotals(data.stations);
  // Before and after discounts only when the server knows the first and there was something to take off.
  const stationDiscounts = data.stations.every((row) => row.gross !== undefined) && stationSums.discount > 0;
  const cancellations = data.cancellations;

  return (
    <div className="terminal-report-grid" aria-busy={busy}>
      <section>
        <h4>{t('Выручка')}</h4>
        <dl>
          {reportPayments(totals).map(({ label, amount }) => <Row key={label} label={t(label)} value={money(amount)} />)}
          <Row total label={t('Итого')} value={money(totals.revenue)} />
          <Row label={t('Чеков')} value={String(totals.checks)} />
          {totals.checks > 0 && <Row label={t('Средний чек')} value={money(averageCheck(totals))} />}
          {totals.service > 0 && <Row label={t('Обслуживание')} value={money(totals.service)} />}
          {totals.deliveryFee > 0 && <Row label={t('Доставка')} value={money(totals.deliveryFee)} />}
          {totals.discount > 0 && <Row label={t('Скидки')} value={`−${money(totals.discount)}`} />}
          {data.promotions?.map((row) => <Row key={row.name} label={`${t('в т.ч.')} «${row.name}» · ${row.checks}`} value={`−${money(row.amount)}`} />)}
          {totals.refunded > 0 && <Row label={t('Возвраты')} value={`−${money(totals.refunded)}`} />}
        </dl>

        <h4>{t('Сейчас открыто')}</h4>
        {open.orders ? <>
          {openGroups(open).map(({ key, label, group }) => (
            <div key={key} className="terminal-report-group" data-group={key}>
              <h5>{t(label)}</h5>
              {group.orders ? <dl>
                {group.waiters.map((row) => <Row key={row.id} label={`${t(row.name)} · ${row.orders}`} value={money(row.amount)} />)}
                <Row subtotal label={`${t('Сумма')} · ${group.orders}`} value={money(group.amount)} />
              </dl> : <p className="terminal-report-empty">{t('Нет')}</p>}
            </div>
          ))}
          <dl><Row total label={`${t('Всего открыто')} · ${open.orders}`} value={money(open.amount)} /></dl>
        </> : <p className="terminal-report-empty">{t('Открытых заказов нет')}</p>}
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

        <h4>{t('По типам заказов')}</h4>
        <dl>
          {data.kinds.map((row) => <Row key={row.kind} label={`${t(kindLabel(row.kind))} · ${row.checks}`} value={money(row.amount)} />)}
          <Row total label={`${t('Итого')} · ${totals.checks}`} value={money(totals.revenue)} />
        </dl>

        {data.stations.length > 0 && <>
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
            {data.stations.map((row) => <Row key={row.station} label={t(stationLabel(row.station, stations))} value={money(row.amount)} />)}
            <Row total label={t('Итого')} value={money(stationSums.amount)} />
          </dl>}
        </>}
      </section>

      {cancellations && <section className="terminal-report-wide">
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
    </div>
  );
}

function Row({ label, value, total = false, subtotal = false }: { label: string; value: string; total?: boolean; subtotal?: boolean }) {
  return <div className="terminal-report-row" data-total={total || undefined} data-subtotal={subtotal || undefined}><dt>{label}</dt><dd>{value}</dd></div>;
}
