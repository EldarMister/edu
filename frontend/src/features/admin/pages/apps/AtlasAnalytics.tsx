import { useState } from 'react';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { WorkspacePending } from '../../components/WorkspacePending';
import { useAtlasAnalytics, type AtlasAnalytics as Analytics, type AtlasPeriod } from './atlas-api';
import { ATLAS_PERIODS } from './AtlasOrders';

const count = (value: number) => value.toLocaleString('ru-RU');
/** Среднее время в минутах; меньше минуты — так и пишем, а не «0 мин». */
const minutes = (value: number | null, unit: string) => (value === null ? '—' : value < 1 ? `< 1 ${unit}` : `${count(value)} ${unit}`);
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—');

function dayLabel(date: string, long = false) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('ru-RU', long ? { day: 'numeric', month: 'long', weekday: 'short' } : { day: 'numeric', month: 'short' });
}

function niceMax(value: number) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((candidate) => candidate * power >= value) ?? 10;
  return step * power;
}

/** «Аналитика»: продажи через Atlas — деньги, скорость, каналы, блюда, часы пик и причины отмен. */
export function AtlasAnalytics() {
  const t = useT();
  const [period, setPeriod] = useState<AtlasPeriod>('week');
  const query = useAtlasAnalytics(period);
  const data = query.data;
  return (
    <div className="atlas-analytics">
      <div className="qr-segment" role="group" aria-label={t('Период')}>
        {ATLAS_PERIODS.map((item) => (
          <button key={item.value} type="button" aria-pressed={period === item.value} onClick={() => setPeriod(item.value)}>{t(item.label)}</button>
        ))}
      </div>
      {query.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-danger">{apiError(query.error)}</p>
          <button type="button" className="btn-secondary btn-md" onClick={() => void query.refetch()}>{t('Повторить')}</button>
        </div>
      ) : !data ? (
        <WorkspacePending layout="overview" />
      ) : data.totals.orders === 0 ? (
        <p className="qr-empty">
          <b>{t('За этот период заказов из Atlas не было')}</b>
          {t('Данные появятся после первого заказа доставки.')}
        </p>
      ) : (
        <Report data={data} />
      )}
    </div>
  );
}

function Report({ data }: { data: Analytics }) {
  const t = useT();
  const { totals, timing } = data;
  const min = t('мин');
  return (
    <>
      <div className="atlas-tiles">
        <Tile label={t('Выручка')} value={money(totals.revenue)} hint={t('Блюда в выполненных заказах, без доставки')} />
        <Tile label={t('Выполнено заказов')} value={count(totals.completed)} hint={`${t('из')} ${count(totals.orders)} · ${percent(totals.completed, totals.orders)}`} />
        <Tile label={t('Средний чек')} value={money(totals.averageCheck)} hint={t('Выручка на выполненный заказ')} />
        <Tile label={t('Отменено')} value={count(totals.cancelled)} hint={`${percent(totals.cancelled, totals.orders)} ${t('заказов')}`} />
        <Tile label={t('Приём заказа')} value={minutes(timing.acceptMinutes, min)} hint={t('От оформления до принятия')} />
        <Tile label={t('Приготовление')} value={minutes(timing.cookMinutes, min)} hint={t('От принятия до готовности')} />
        <Tile label={t('До выдачи')} value={minutes(timing.totalMinutes, min)} hint={t('От оформления до клиента')} />
        <Tile label={t('В работе сейчас')} value={count(totals.inProgress)} hint={t('Новые и ещё не завершённые')} />
      </div>

      {data.byDay.length > 1 && (
        <section className="atlas-panel">
          <h2>{t('Заказы по дням')}</h2>
          <Bars
            points={data.byDay.map((day, index) => ({ key: day.date, label: index % Math.ceil(data.byDay.length / 8) === 0 ? dayLabel(day.date) : '', title: dayLabel(day.date, true), value: day.orders, detail: `${t('выполнено')} ${count(day.completed)} · ${money(day.revenue)}` }))}
            unit={t('заказов')}
          />
          <details>
            <summary className="cursor-pointer text-sm text-text-secondary">{t('По дням таблицей')}</summary>
            <table className="qr-table mt-2">
              <thead><tr><th>{t('День')}</th><th>{t('Заказы')}</th><th>{t('Выполнено')}</th><th>{t('Выручка')}</th></tr></thead>
              <tbody>
                {[...data.byDay].reverse().map((day) => (
                  <tr key={day.date}><td>{dayLabel(day.date, true)}</td><td>{count(day.orders)}</td><td>{count(day.completed)}</td><td>{money(day.revenue)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      )}

      <section className="atlas-panel">
        <h2>{t('Заказы по часам')}</h2>
        <Bars
          points={data.byHour.map(({ hour, orders }) => ({ key: String(hour), label: hour % 3 === 0 ? `${hour}:00` : '', title: `${hour}:00–${hour + 1}:00`, value: orders }))}
          unit={t('заказов')}
        />
      </section>

      <div className="atlas-split">
        <section className="atlas-panel">
          <h2>{t('Доставка и самовывоз')}</h2>
          <Shares head={t('Способ получения')} rows={[
            { label: t('Доставка'), ...data.fulfillment.delivery },
            { label: t('Самовывоз'), ...data.fulfillment.pickup },
          ]} />
          <p className="atlas-muted">{t('Клиенты заплатили за доставку')}: {money(totals.deliveryFees)}</p>
        </section>
        <section className="atlas-panel">
          <h2>{t('Оплата')}</h2>
          <Shares head={t('Способ оплаты')} rows={[
            { label: t('При получении'), ...data.payment.cash },
            { label: t('Перевод по QR'), ...data.payment.qr },
          ]} />
        </section>
      </div>

      <div className="atlas-split">
        <section className="atlas-panel">
          <h2>{t('Популярные блюда')}</h2>
          {data.topDishes.length === 0 ? <p className="atlas-muted">{t('Появятся после первого выполненного заказа.')}</p> : (
            <table className="qr-table">
              <thead><tr><th>{t('Блюдо')}</th><th>{t('Продано')}</th><th>{t('Выручка')}</th></tr></thead>
              <tbody>
                {data.topDishes.map((dish) => <tr key={dish.name}><td>{dish.name}</td><td>{count(dish.quantity)}</td><td>{money(dish.revenue)}</td></tr>)}
              </tbody>
            </table>
          )}
        </section>
        <section className="atlas-panel">
          <h2>{t('Причины отмен')}</h2>
          {data.cancelReasons.length === 0 ? <p className="atlas-muted">{t('Отмен за этот период не было.')}</p> : (
            <table className="qr-table">
              <thead><tr><th>{t('Причина')}</th><th>{t('Заказов')}</th></tr></thead>
              <tbody>
                {data.cancelReasons.map((row) => <tr key={row.reason}><td>{row.reason}</td><td>{count(row.count)}</td></tr>)}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="qr-tile">
      <div className="qr-tile-label">{label}</div>
      <div className="qr-tile-value">{value}</div>
      <div className="qr-tile-delta">{hint}</div>
    </div>
  );
}

/** Доли двух каналов: одна полоса, числа рядом — цвет не единственный носитель смысла. */
function Shares({ head, rows }: { head: string; rows: { label: string; orders: number; revenue: number }[] }) {
  const t = useT();
  const total = rows.reduce((sum, row) => sum + row.orders, 0);
  return (
    <table className="qr-table">
      <thead><tr><th>{head}</th><th>{t('Заказов')}</th><th>{t('Доля')}</th><th>{t('Выручка')}</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <td>{row.label}</td>
            <td>{count(row.orders)}</td>
            <td>
              <span className="atlas-share" aria-hidden><i style={{ width: `${total > 0 ? (row.orders / total) * 100 : 0}%` }} /></span>
              {percent(row.orders, total)}
            </td>
            <td>{money(row.revenue)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** label — подпись под столбиком (пустая, когда подписи редеют), title — полное имя для подсказки. */
interface BarPoint { key: string; label: string; title: string; value: number; detail?: string }

/** Столбики одной величины: одна шкала от нуля, подсказка по наведению и фокусу. */
function Bars({ points, unit }: { points: BarPoint[]; unit: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...points.map((point) => point.value), 1));
  const ticks = [max, max / 2, 0];
  const shown = active === null ? null : points[active];
  return (
    <div className="atlas-bars" onMouseLeave={() => setActive(null)}>
      <div className="atlas-bars-scale" aria-hidden>{ticks.map((tick) => <span key={tick}>{count(tick)}</span>)}</div>
      <div className="atlas-bars-plot">
        <ul>
          {points.map((point, index) => (
            <li key={point.key} data-active={active === index}>
              <button
                type="button"
                aria-label={`${point.title}: ${count(point.value)} ${unit}${point.detail ? `, ${point.detail}` : ''}`}
                onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}
              >
                <i style={{ height: `${(point.value / max) * 100}%` }} />
              </button>
            </li>
          ))}
        </ul>
        <ol aria-hidden>
          {points.map((point) => <li key={point.key}>{point.label}</li>)}
        </ol>
        {shown && active !== null && (
          <div className="qr-chart-tip atlas-bars-tip" style={{ left: `${((active + 0.5) / points.length) * 100}%` }} role="status">
            <b>{shown.title}</b>
            <div><span>{count(shown.value)} {unit}</span></div>
            {shown.detail && <div><span>{shown.detail}</span></div>}
          </div>
        )}
      </div>
    </div>
  );
}
