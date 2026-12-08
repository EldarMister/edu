import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { IconCheck, IconOrders } from '../components/icons';
import { WorkspacePending } from '../components/WorkspacePending';
import { useStatistics, type StatsPeriod } from '../api';
import { RevenueChart } from './StatisticsPage';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { useListPeriod } from './warehouse/ListPeriodFilter';
import { REPORT_PERIODS } from './warehouse/ReportPeriodFilter';

// Подпись KPI заказов зависит от выбранного периода вверху.
const ORDERS_LABEL: Record<StatsPeriod, string> = {
  today: 'Заказов сегодня',
  yesterday: 'Заказов вчера',
  week: 'Заказов за неделю',
  month: 'Заказов за месяц',
  all: 'Заказов за всё время',
  custom: 'Заказов за период',
};

// Заголовок карточки приготовленных блюд зависит от выбранного периода.
const PREPARED_LABEL: Record<StatsPeriod, string> = {
  today: 'Приготовлено сегодня',
  yesterday: 'Приготовлено вчера',
  week: 'Приготовлено за неделю',
  month: 'Приготовлено за месяц',
  all: 'Приготовлено за всё время',
  custom: 'Приготовлено за период',
};

export function StatisticsOverviewPage() {
  const t = useT();
  const { preset, range, filter } = useListPeriod('stats', 'week', t('Период'), REPORT_PERIODS);
  // The legacy dashboard chooses its chart intervals from these preset names.
  const period: StatsPeriod = preset === 'today' || preset === 'yesterday' || preset === 'week'
    || preset === 'month' || preset === 'all' ? preset : 'custom';
  const [viewAll, setViewAll] = useState<{ title: string; columns: Col[]; rows: string[][] } | null>(null);
  const query = useStatistics({
    period,
    from: period === 'custom' ? range.dateFrom : undefined,
    to: period === 'custom' ? range.dateTo : undefined,
  });
  const d = query.data;

  return (
    <div className="space-y-4 overflow-x-hidden">
      <WorkspaceHeaderActions>{filter}</WorkspaceHeaderActions>
      {query.isError ? <div className="card space-y-3 p-5">
        <p role="alert" className="text-danger">{apiError(query.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void query.refetch()}>{t('Повторить')}</button>
      </div> : query.isPending ? <WorkspacePending layout="overview" /> : d && (
        <div className="workspace-stagger space-y-4">
          {/* Метрики: десктоп — две карточки */}
          <div className="hidden gap-4 lg:grid lg:grid-cols-2">
            <MetricCard icon={<IconOrders />} label={t(ORDERS_LABEL[period])} value={String(d.cards.ordersPeriod)} delta={d.trends.orders} />
            <MetricCard icon={<IconCheck />} label="Средний чек" value={money(d.cards.avgCheck)} delta={d.trends.avgCheck} />
          </div>

          {/* Метрики: мобильный — единый сплит-блок (2 показателя) */}
          <div className="card flex divide-x divide-border lg:hidden">
            <SplitMetric icon={<IconOrders />} label={t(ORDERS_LABEL[period])} value={String(d.cards.ordersPeriod)} delta={d.trends.orders} />
            <SplitMetric icon={<IconCheck />} label="Средний чек" value={money(d.cards.avgCheck)} delta={d.trends.avgCheck} />
          </div>

          {/* График выручки */}
          <section className="card p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold text-text-primary">Выручка за период</h3>
              <div className="flex shrink-0 items-baseline gap-3 text-right">
                <span className="text-sm font-medium text-text-muted">{d.cards.ordersPeriod} заказов</span>
                <span className="text-base font-semibold text-text-primary">{money(d.cards.revenuePeriod)}</span>
              </div>
            </div>
            <RevenueChart data={d.revenueSeries} />
          </section>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Panel title="Часы пик">
              <MiniTable
                columns={[{ label: 'Время' }, { label: 'Выручка', align: 'right' }]}
                rows={d.peakHours.map((x) => [`${x.hour} – ${nextHourLabel(x.hour)}`, money(x.amount)])}
                empty="Нет оплаченных заказов за период"
              />
            </Panel>
            <Panel title="Приготовлено блюд">
              <table className="w-full text-sm">
                <tbody>
                  {[
                    ['Всего приготовлено', `${d.prepared.total} шт`],
                    ['В среднем в день', `${d.prepared.avgPerDay} шт`],
                    ['Уникальных блюд', String(d.prepared.uniqueDishes)],
                    ['Максимум за день', `${d.prepared.maxPerDay} шт`],
                  ].map(([label, value]) => (
                    <tr key={label} className="border-b border-border last:border-0">
                      <td className="py-2 font-medium text-text-primary">{label}</td>
                      <td className="py-2 text-right text-text-secondary">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
            <ListCard
              title={t(PREPARED_LABEL[period])}
              columns={[{ label: 'Блюдо' }, { label: 'Кол-во', align: 'right' }]}
              rows={d.prepared.dishes.map((x) => [x.name, `${x.count} шт`])}
              empty="Нет приготовленных блюд за период"
              onViewAll={setViewAll}
            />
            <ListCard
              title="Продано напитков"
              columns={[{ label: 'Напиток' }, { label: 'Кол-во', align: 'right' }]}
              rows={d.drinks.dishes.map((x) => [x.name, `${x.count} шт`])}
              empty="Нет продаж напитков за период"
              onViewAll={setViewAll}
            />
          </div>
        </div>
      )}

      <Modal open={!!viewAll} onClose={() => setViewAll(null)} title={viewAll?.title} panelClassName="max-w-md">
        {viewAll && <MiniTable columns={viewAll.columns} rows={viewAll.rows} empty="—" />}
      </Modal>
    </div>
  );
}

/* ---------- Карточка-список с «Смотреть все» ---------- */

const LIST_LIMIT = 6;

function ListCard({
  title,
  columns,
  rows,
  empty,
  onViewAll,
}: {
  title: string;
  columns: Col[];
  rows: string[][];
  empty: string;
  onViewAll: (v: { title: string; columns: Col[]; rows: string[][] }) => void;
}) {
  return (
    <Panel title={title}>
      <MiniTable columns={columns} rows={rows.slice(0, LIST_LIMIT)} empty={empty} />
      {rows.length > LIST_LIMIT && (
        <button
          type="button"
          onClick={() => onViewAll({ title, columns, rows })}
          className="mt-3 text-sm font-medium text-primary hover:underline"
        >
          Смотреть все
        </button>
      )}
    </Panel>
  );
}

/* ---------- Карточки-метрики ---------- */

function MetricCard({
  icon,
  label,
  value,
  delta,
}: {
  icon: JSX.Element;
  label: string;
  value: React.ReactNode;
  delta: number;
}) {
  return (
    <div className="card flex items-center gap-4 p-5">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-text-muted">{label}</p>
        <p className="mt-1 text-[26px] font-semibold leading-none text-text-primary">{value}</p>
      </div>
      <TrendPill value={delta} />
    </div>
  );
}

/** Половина мобильного сплит-блока KPI. */
function SplitMetric({
  icon,
  label,
  value,
  delta,
}: {
  icon: JSX.Element;
  label: string;
  value: React.ReactNode;
  delta: number;
}) {
  return (
    <div className="flex-1 p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </span>
        <p className="text-[12px] leading-tight text-text-muted">{label}</p>
      </div>
      <p className="mt-2 text-[22px] font-semibold leading-none text-text-primary">{value}</p>
      <div className="mt-2">
        <TrendPill value={delta} />
      </div>
    </div>
  );
}

/* ---------- Панель и компактная таблица ---------- */

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <h3 className="mb-3 text-base font-semibold text-text-primary">{title}</h3>
      {children}
    </section>
  );
}

type Col = { label: string; align?: 'left' | 'right' };

function MiniTable({
  columns,
  rows,
  footer,
  empty,
}: {
  columns: Col[];
  rows: string[][];
  footer?: string[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-text-muted">{empty}</p>;
  }
  const cellAlign = (i: number) => (columns[i]?.align === 'right' ? 'text-right' : 'text-left');
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-border text-xs text-text-muted">
          {columns.map((c, i) => (
            <th key={c.label} className={`pb-2 font-medium ${cellAlign(i)}`}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, ri) => (
          <tr key={ri} className="border-b border-border last:border-0">
            {row.map((cell, ci) => (
              <td
                key={ci}
                className={`py-2 ${cellAlign(ci)} ${ci === 0 ? 'font-medium text-text-primary' : 'text-text-secondary'}`}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {footer && (
        <tfoot>
          <tr className="border-t border-border">
            {footer.map((cell, ci) => (
              <td
                key={ci}
                className={`pt-2 font-semibold text-text-primary ${cellAlign(ci)}`}
              >
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function TrendPill({ value }: { value: number }) {
  const flat = value === 0;
  const positive = value > 0;
  const cls = flat
    ? 'bg-background text-text-muted'
    : positive
      ? 'bg-success/10 text-success'
      : 'bg-danger/10 text-danger';
  return (
    <span className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold leading-none ${cls}`}>
      {!flat && (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" className={positive ? '' : 'rotate-180'}>
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      )}
      {positive ? '+' : ''}{value}%
    </span>
  );
}

function nextHourLabel(hour: string) {
  const value = Number(hour.slice(0, 2));
  return `${String((value + 1) % 24).padStart(2, '0')}:00`;
}
