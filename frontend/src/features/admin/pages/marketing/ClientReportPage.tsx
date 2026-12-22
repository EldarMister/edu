import { useState, type ReactNode } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { money } from '@/lib/format';
import { DonutChart, RankBars, TrendChart, VIZ } from '../StatisticsCharts';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { financeDateTime } from '../finance/finance-format';
import { EditorPage } from '../warehouse/EditorPage';
import { useListPeriod } from '../warehouse/ListPeriodFilter';
import { REPORT_PERIODS } from '../warehouse/ReportPeriodFilter';
import { QueryState } from '../warehouse/WarehouseUi';
import { ClientBonuses } from './ClientBonuses';
import { cardText, percentText, useClientReport, type ClientReport, type EntryKind, type PayMethod, type ReportFigures } from './loyalty-api';
import { grouped, type Step } from './loyalty-values';

const METHODS: Record<PayMethod, string> = { cash: 'Наличные', card: 'Карта', qr: 'QR-код', bonuses: 'Бонусы', other: 'Другие оплаты' };
const METHOD_COLORS: Record<PayMethod, string> = { cash: VIZ[0], card: VIZ[1], qr: VIZ[2], bonuses: VIZ[3], other: VIZ[4] };
const ENTRIES: Record<EntryKind, string> = { welcome: 'Приветственный бонус', earn: 'Начислено за чек', spend: 'Оплата чека', refund_earn: 'Возврат: начисленное снято',
  refund_spend: 'Возврат: списанное возвращено', manual: 'Изменено вручную' };
type Metric = 'revenue' | 'profit' | 'checks' | 'avgCheck' | 'earned' | 'spent';
const METRICS: Record<Metric, { label: string; color: string; format: (value: number) => string }> = {
  revenue: { label: 'Выручка', color: VIZ[0], format: money },
  profit: { label: 'Прибыль', color: VIZ[2], format: money },
  checks: { label: 'Чеков', color: VIZ[1], format: (value) => String(Math.round(value)) },
  avgCheck: { label: 'Средний чек', color: VIZ[0], format: money },
  earned: { label: 'Начислено бонусов', color: VIZ[3], format: money },
  spent: { label: 'Списано бонусов', color: VIZ[3], format: money },
};
const CHECK_PARTS = [{ key: 'discount', label: 'Скидка клиента' }, { key: 'spent', label: 'Списано бонусов' }, { key: 'earned', label: 'Начислено' }] as const;
const STEPS = { day: 'День', week: 'Неделя', month: 'Месяц' };
const dayOf = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const monthOf = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', month: 'short', year: 'numeric' });
const pieces = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

/** «Отчёт» клиента: his part of the sales statistics, what he orders and every movement of his bonuses. */
export function ClientReportPage({ id, onClose, onCheck }: { id: string; onClose: () => void; onCheck?: (orderId: string) => void }) {
  const editable = usePermissions().canEditSection('marketing');
  const { preset, range, filter } = useListPeriod('client', 'month', 'Период', REPORT_PERIODS);
  const query = useClientReport(id, preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const [changing, setChanging] = useState(false);
  const data = query.data;
  return <EditorPage title={data ? 'Отчёт: ' + data.client.name : 'Отчёт по клиенту'} onClose={onClose}>
    <WorkspaceHeaderActions>
      {data && editable && <button type="button" className="btn-secondary btn-md" onClick={() => setChanging(true)}>Бонусы</button>}
      {filter}
    </WorkspaceHeaderActions>
    {data ? <Report data={data} onCheck={onCheck} /> : <QueryState pending={query.isPending} error={query.error} />}
    {changing && data && <ClientBonuses client={data.client} onClose={() => setChanging(false)} />}
  </EditorPage>;
}

function Report({ data, onCheck }: { data: ClientReport; onCheck?: (orderId: string) => void }) {
  const { client, today, total } = data;
  const keys = (Object.keys(METRICS) as Metric[]).filter((key) => total[key] != null);
  const [metric, setMetric] = useState<Metric>('revenue');
  const [chosen, setChosen] = useState<Step | null>(null);
  const [by, setBy] = useState<'amount' | 'checks'>('amount');
  const span = (Date.parse(data.range.to) - Date.parse(data.range.from)) / 86_400_000;
  const step = chosen ?? (span > 120 ? 'month' : span > 45 ? 'week' : 'day');
  const points = grouped(data.days, step);
  const label = (day: string) => step === 'month' ? monthOf.format(new Date(day + 'T00:00:00Z')) : (step === 'week' ? 'нед. ' : '') + dayOf.format(new Date(day + 'T00:00:00Z'));
  const methods = (Object.keys(METHODS) as PayMethod[]).filter((method) => data.methods[method].amount > 0);
  const { label: metricLabel, color, format } = METRICS[metric];
  // A cafe with bonuses only has no discounts to show, and the other way round.
  const parts = CHECK_PARTS.filter(({ key }) => data.recentChecks.some((check) => check[key] > 0));
  const figure = (row: ReportFigures, key: Metric) => METRICS[key].format(row[key] ?? 0);
  return <div className="grid gap-4 pt-1">
    <section className="card flex flex-wrap items-start justify-between gap-x-10 gap-y-4 p-4 sm:p-5">
      <dl className="grid grid-cols-2 gap-x-10 gap-y-3 text-sm sm:flex sm:flex-wrap">
        <Fact label="Номер карты">{cardText(client.cardNumber) || '—'}{client.fromApp && <span className="ml-2 text-xs text-text-muted">ordo +</span>}</Fact>
        <Fact label="Телефон">{client.phone ?? '—'}</Fact>
        <Fact label="Группа">{client.group.name} · {client.group.program === 'bonus' ? 'бонусы' : 'скидка'} {percentText(client.group.percent)}</Fact>
        <Fact label="Бонусов сейчас">{money(client.balance)}</Fact>
        <Fact label="Покупки за всё время">{money(client.totalPaid)}{client.checks > 0 && <span className="text-text-muted"> · чеков: {client.checks}</span>}</Fact>
        <Fact label="Последний визит">{financeDateTime(client.lastVisitAt)}</Fact>
      </dl>
    </section>

    <section className="card p-4 sm:p-5">
      <h3 className={today.checks ? 'mb-3 text-base font-semibold' : 'text-base font-semibold'}>Сегодня
        {!today.checks && <span className="ml-3 text-sm font-normal text-text-muted">покупок не было</span>}</h3>
      {today.checks > 0 && <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {keys.map((key) => <div key={key} className="min-w-0"><dt className="truncate text-[13px] text-text-muted">{METRICS[key].label}</dt>
          <dd className={`mt-1 truncate text-lg font-semibold ${today[key] ? 'text-text-primary' : 'text-text-muted'}`}>{figure(today, key)}</dd></div>)}
      </dl>}
    </section>

    <section className="card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">За период</h3>
        <Segments label="Шаг графика" labels={STEPS} value={step} onChange={setChosen} />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-x-4 border-b border-border sm:grid-cols-3 lg:grid-cols-6" role="tablist" aria-label="Показатель на графике">
        {keys.map((key) => <button key={key} type="button" role="tab" aria-selected={metric === key} onClick={() => setMetric(key)}
          className={`-mb-px min-w-0 border-b-2 pb-2.5 pt-1 text-left transition-colors ${metric === key ? 'border-text-primary' : 'border-transparent hover:border-border'}`}>
          <span className={`block truncate text-[13px] ${metric === key ? 'text-text-primary' : 'text-text-muted'}`}>{METRICS[key].label}</span>
          <span className="mt-0.5 block truncate text-lg font-semibold text-text-primary">{figure(total, key)}</span>
        </button>)}
      </div>
      <TrendChart labels={points.map(({ day }) => label(day))} series={[{ name: metricLabel, color, values: points.map((row) => row[metric] ?? 0) }]}
        format={format} empty="За этот период покупок нет" />
    </section>

    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Методы оплаты" side={<Segments label="Что считать" labels={{ amount: 'Оборот', checks: 'Чеки' }} value={by} onChange={setBy} />}>
        {methods.length ? <DonutChart total={by === 'amount' ? 'Всего' : 'Оплат'} format={by === 'amount' ? money : String}
          parts={methods.map((method) => ({ name: METHODS[method], color: METHOD_COLORS[method], value: data.methods[method][by] }))} /> : <Empty />}
      </Panel>
      <Panel title="Любимые блюда">
        {data.dishes.length ? <RankBars rows={data.dishes.slice(0, 6).map((dish) => ({ key: dish.name, name: dish.name, value: dish.quantity,
          text: pieces.format(dish.quantity) + ' шт', extra: money(dish.revenue) }))} /> : <Empty />}
      </Panel>
    </div>

    <Panel title="Чеки">
      {data.recentChecks.length ? <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
        <thead><tr><th>Чек</th><th>Дата</th><th className="text-right">Сумма</th>{parts.map(({ key, label: head }) => <th key={key} className="text-right">{head}</th>)}</tr></thead>
        <tbody>{data.recentChecks.map((check) => <tr key={check.id}>
          <td>{onCheck ? <button type="button" className="font-medium text-primary hover:underline" onClick={() => onCheck(check.id)}>№{check.orderNumber}</button> : '№' + check.orderNumber}
            {check.refunded && <span className="ml-2 text-xs text-danger">возврат</span>}</td>
          <td className="whitespace-nowrap text-text-secondary">{financeDateTime(check.closedAt)}</td>
          <Sum value={check.total} strong />{parts.map(({ key }) => <Sum key={key} value={check[key]} />)}
        </tr>)}</tbody>
      </table></div> : <Empty />}
    </Panel>

    <Panel title="Движение бонусов" side={<span className="text-sm text-text-muted">за всё время</span>}>
      {data.entries.length ? <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
        <thead><tr><th>Дата</th><th>Что произошло</th><th className="text-right">Бонусы</th><th className="text-right">Стало</th></tr></thead>
        <tbody>{data.entries.map((entry) => <tr key={entry.id}>
          <td className="whitespace-nowrap text-text-secondary">{financeDateTime(entry.createdAt)}</td>
          <td>{ENTRIES[entry.kind]}{entry.orderNumber != null && ` №${entry.orderNumber}`}
            {(entry.comment || entry.kind === 'manual') && <span className="block text-xs text-text-muted">{[entry.comment, entry.actorName].filter(Boolean).join(' · ')}</span>}</td>
          <td className={`whitespace-nowrap text-right tabular-nums ${entry.amount > 0 ? 'text-success' : ''}`}>{entry.amount > 0 ? '+' : '−'}{money(Math.abs(entry.amount))}</td>
          <td className="whitespace-nowrap text-right tabular-nums text-text-secondary">{money(entry.balance)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="py-8 text-center text-sm text-text-muted">Бонусов пока не было</p>}
    </Panel>
  </div>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-[13px] text-text-muted">{label}</dt><dd className="mt-0.5 font-medium text-text-primary">{children}</dd></div>;
}

function Sum({ value, strong }: { value: number; strong?: boolean }) {
  return <td className={`whitespace-nowrap text-right tabular-nums ${strong ? 'font-medium' : value ? 'text-text-secondary' : 'text-text-light'}`}>{value || strong ? money(value) : '—'}</td>;
}

function Panel({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return <section className="card min-w-0 p-4 sm:p-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-semibold">{title}</h3>{side}</div>
    {children}
  </section>;
}

const Empty = () => <p className="py-10 text-center text-sm text-text-muted">За этот период покупок нет</p>;

function Segments<T extends string>({ label, labels, value, onChange }: { label: string; labels: Record<T, string>; value: T; onChange: (value: T) => void }) {
  return <div className="flex rounded-lg bg-background p-1" role="radiogroup" aria-label={label}>
    {(Object.keys(labels) as T[]).map((key) => <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}
      className={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${value === key ? 'bg-card text-text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'}`}>{labels[key]}</button>)}
  </div>;
}
