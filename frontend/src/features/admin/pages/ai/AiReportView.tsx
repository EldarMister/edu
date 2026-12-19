import { useT } from '@/lib/i18n';
import { aiNumber, type AiReport, type AiReportColumn } from './ai-api';
import { AiLinkButton } from './AiProposalCard';

function cell(value: string | number | null | undefined, kind: AiReportColumn['kind']) {
  // Пустое значение — «нет данных», а не ноль.
  if (value == null || value === '') return '—';
  if (kind === 'money') return aiNumber(value);
  if (kind === 'number') return aiNumber(value, 3);
  if (kind === 'percent') return `${aiNumber(value, 1)}%`;
  if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10).split('-').reverse().join('.');
  return String(value);
}

/**
 * Отчёт в чате. Все цифры пришли из штатных сервисов EDU POS — помощник только выбрал отчёт и фильтры.
 * Под таблицей: период, фильтры, валюта и ссылка на экран отчёта, где эти же цифры можно проверить.
 */
export function AiReportView({ report }: { report: AiReport }) {
  const t = useT();
  const numeric = (kind: AiReportColumn['kind']) => kind !== 'text' && kind !== 'date';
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
              <b>{cell(total.value, total.kind)}{total.kind === 'money' && total.value != null ? ` ${t(report.currency)}` : ''}</b>
            </div>
          ))}
        </div>
      )}
      {report.rows.length > 0 ? (
        <div className="ai-table-wrap">
          <table className="ai-table ai-table--report">
            <thead>
              <tr>{report.columns.map((column) => <th key={column.key} className={numeric(column.kind) ? 'ai-col-num' : undefined}>{t(column.label)}</th>)}</tr>
            </thead>
            <tbody>
              {report.rows.map((row, index) => (
                <tr key={index}>
                  {report.columns.map((column) => <td key={column.key} className={numeric(column.kind) ? 'ai-col-num' : undefined}>{cell(row[column.key], column.kind)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="ai-empty">{t('За этот период данных нет')}</p>}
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
