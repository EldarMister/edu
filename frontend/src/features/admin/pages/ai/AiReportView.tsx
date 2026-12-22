import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { ColumnChart, RankBars, TrendChart, VIZ } from '../StatisticsCharts';
import { aiNumber, type AiReport, type AiReportColumn } from './ai-api';
import { AiLinkButton } from './AiProposalCard';

const SHORT = 10;

export function reportCell(value: string | number | null | undefined, kind: AiReportColumn['kind']) {
  // Пустое значение — «нет данных», а не ноль.
  if (value == null || value === '') return '—';
  if (kind === 'money') return aiNumber(value);
  if (kind === 'number') return aiNumber(value, 3);
  if (kind === 'percent') return `${aiNumber(value, 1)}%`;
  if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10).split('-').reverse().join('.') + value.slice(10, 16);
  return String(value);
}

/** График над таблицей: линия — динамика, столбцы — сравнение (длинные подписи ложатся строками). */
function ReportChart({ report }: { report: AiReport }) {
  const t = useT();
  const { chart, columns, rows } = report;
  const x = columns.find(({ key }) => key === chart?.x), y = columns.find(({ key }) => key === chart?.y);
  if (!chart || !x || !y) return null;
  const points = rows.map((row) => ({ label: x.kind === 'date' ? reportCell(row[x.key], 'date').slice(0, 5) : reportCell(row[x.key], x.kind), value: Number(row[y.key]) }))
    .filter(({ value }) => Number.isFinite(value));
  if (points.length < 2) return null;
  const format = (value: number) => `${reportCell(value, y.kind)}${y.kind === 'money' ? ` ${t(report.currency)}` : ''}`;
  const empty = t('За этот период данных нет');
  const negative = points.some(({ value }) => value < 0);
  return (
    <figure className="ai-report-chart" aria-label={`${t(y.label)}: ${t(report.title)}`}>
      <figcaption>{t(y.label)}</figcaption>
      {chart.type === 'line' || negative ? <TrendChart labels={points.map(({ label }) => label)} series={[{ name: t(y.label), color: VIZ[0], values: points.map(({ value }) => value) }]} format={format} empty={empty} />
        : points.length <= 12 && points.some(({ label }) => label.length > 6)
          ? <RankBars rows={points.map(({ label, value }, index) => ({ key: String(index), name: label, value, text: format(value) }))} />
          : <ColumnChart data={points} format={format} empty={empty} values />}
    </figure>
  );
}

/**
 * Отчёт в чате. Все цифры пришли с сервера EDU POS — помощник только выбрал отчёт, фильтры и колонки.
 * Под таблицей: период, фильтры, валюта и ссылка на экран, где эти же цифры можно проверить.
 */
export function AiReportView({ report }: { report: AiReport }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const numeric = (kind: AiReportColumn['kind']) => kind !== 'text' && kind !== 'date';
  // Ради двух-трёх строк список не сворачиваем.
  const rows = all || report.rows.length <= SHORT + 3 ? report.rows : report.rows.slice(0, SHORT);
  return (
    <section className="ai-report" aria-label={report.title}>
      <header className="ai-report-head">
        <h3>{t(report.title)}</h3>
        <p>
          {[report.period, ...report.filters].filter(Boolean).join(' · ')}
        </p>
      </header>
      {report.totals.length > 0 && (
        <div className="ai-summary">
          {report.totals.map((total) => (
            <div key={total.label}>
              <span>{t(total.label)}</span>
              <b>{reportCell(total.value, total.kind)}{total.kind === 'money' && total.value != null ? ` ${t(report.currency)}` : ''}</b>
            </div>
          ))}
        </div>
      )}
      <ReportChart report={report} />
      {report.rows.length > 0 ? (
        <div className="ai-table-wrap">
          <table className="ai-table ai-table--report">
            <thead>
              <tr>{report.columns.map((column) => <th key={column.key} className={numeric(column.kind) ? 'ai-col-num text-right' : undefined}>{t(column.label)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  {report.columns.map((column) => <td key={column.key} className={numeric(column.kind) ? 'ai-col-num' : undefined}>{reportCell(row[column.key], column.kind)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="ai-empty">{t('За этот период данных нет')}</p>}
      {rows.length < report.rows.length && <button type="button" className="ai-text-btn ai-report-more" onClick={() => setAll(true)}>{t('Показать все строки')} ({report.rows.length})</button>}
      {report.totalRows > report.rows.length && (
        <p className="ai-muted">{t('Показано')} {report.rows.length} {t('из')} {report.totalRows}. {t('Весь список — на экране отчёта.')}</p>
      )}
      {report.gaps.map((gap) => <p key={gap} className="ai-note ai-note--warn">{gap}</p>)}
      <footer className="ai-report-foot">
        <span className="ai-muted">{t('Суммы в валюте')}: {t(report.currency)} · {t('Время')}: {t(report.timezone)}</span>
        <AiLinkButton link={report.link} />
      </footer>
    </section>
  );
}
