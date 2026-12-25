import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppVersion } from '@/components/AppVersion';
import { Spinner } from '@/components/Spinner';
import { WaiterVoiceSettings } from '@/features/kitchen/KitchenVoiceSettings';
import { ShiftElapsed } from '@/features/settings/ShiftCard';
import type { ShiftRequestStatus } from '@/features/settings/work-shift-request';
import { warehouseDay, warehousePeriodRange } from '@/features/admin/pages/warehouse/warehouse-period';
import { api } from '@/lib/api';
import { displayOrderNumber, money, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { PushStatus } from '@/lib/push';
import { beep } from '@/lib/sound';
import { useAuth } from '@/store/auth';
import { useLocale, type Locale } from '@/store/locale';
import { useNotifications } from '@/store/notifications';
import { useTerminalLock } from '@/store/terminalLock';
import type { WaiterShift } from '@/types';
import { useWaiterCabinet, useWaiterRequests } from '../api';
import { leaveTerminal } from '../lockTerminal';
import type { TerminalReportData } from '../reportData';
import { REQUEST_KIND, REQUEST_STATUS, WaiterOrderDetails } from '../WaiterCabinet';
import { pushStatusText } from '../WaiterProfile';

const PERIODS = [
  { value: 'day', preset: 'today', label: 'Сегодня' },
  { value: 'week', preset: 'week', label: '7 дней' },
  { value: 'month', preset: 'month', label: '30 дней' },
] as const;
type Period = (typeof PERIODS)[number]['value'];

/** The employee at the till: the shift, the settings of the register and the day in figures, all on one screen of tiles. */
export function PosProfile({
  shift, trackShift, shiftBusy, shiftRequest, onStartShift, onEndShift, pushStatus, onEnablePush, takesPayments, onBack, onChecks,
}: {
  shift: WaiterShift | null;
  trackShift: boolean;
  shiftBusy: boolean;
  shiftRequest?: ShiftRequestStatus;
  onStartShift: () => void;
  onEndShift: () => void;
  pushStatus: PushStatus;
  onEnablePush: () => void;
  /** A cashier's figures are the money taken; anyone else's are the orders served. */
  takesPayments: boolean;
  onBack: () => void;
  onChecks: () => void;
}) {
  const t = useT();
  const user = useAuth((state) => state.user);
  const { locale, setLocale } = useLocale();
  const lightTheme = useTerminalLock((state) => state.lightTheme);
  const setLightTheme = useTerminalLock((state) => state.setLightTheme);
  const notifications = useNotifications((state) => state.history);
  const requests = useWaiterRequests();
  const [period, setPeriod] = useState<Period>('day');
  const [orderId, setOrderId] = useState<string | null>(null);
  const reprintable = useWaiterCabinet(period).data?.reprintableOrderIds;
  if (!user) return null;
  const active = shift?.status === 'active' ? shift : null;
  const canEnablePush = !['subscribed', 'unsupported', 'denied', 'checking'].includes(pushStatus);

  return (
    <div className="pos">
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--fixed" onClick={onBack}>{t('Назад')}</button>
        <div className="pos-info">
          <span className="pos-info-title">{user.name}</span>
          <span className="pos-info-sub">{t(user.positionName ?? (user.role === 'OWNER' ? 'Владелец' : 'Кассир'))} · {user.phone}</span>
        </div>
        <button type="button" className="pos-tile" onClick={onChecks}>{t('Мои чеки')}</button>
        <button type="button" className="pos-tile pos-tile--fixed pos-tile--red" onClick={leaveTerminal}>{t('Выйти')}</button>
      </div>

      <div className="pos-body">
        <div className="pos-profile-side">
          {trackShift && <Block title="Смена">
            {!active && shiftRequest === 'pending'
              ? <p className="pos-notice" role="status">{t('Ожидается подтверждение начала смены')}</p>
              : <>
                {active && <div className="pos-joined">
                  <Figure label="Начало" value={timeHM(active.startedAt)} />
                  <Figure label="Время в смене" value={<ShiftElapsed startedAt={active.startedAt} />} />
                </div>}
                <button type="button" className={`pos-tile ${active ? 'pos-tile--accent' : 'pos-tile--green'}`} disabled={shiftBusy}
                  onClick={active ? onEndShift : onStartShift}>{shiftBusy ? <Spinner /> : t(active ? 'Завершить смену' : 'Начать смену')}</button>
              </>}
          </Block>}
          <Block title="Язык">
            <Choice<Locale> label="Язык" value={locale} onChange={setLocale}
              options={[{ value: 'ky', label: 'Кыргызча' }, { value: 'ru', label: 'Русский' }]} />
          </Block>
          <Block title="Тема">
            <Choice label="Тема" value={lightTheme ? 'light' : 'dark'} onChange={(value) => setLightTheme(value === 'light')}
              options={[{ value: 'dark', label: 'Тёмная' }, { value: 'light', label: 'Светлая' }]} />
          </Block>
          <Block title="Звук и уведомления">
            <p className="pos-info-sub pos-profile-hint">{pushStatus === 'subscribed' ? t('Уведомления включены: придут, даже если касса закрыта') : pushStatusText(pushStatus, t)}</p>
            {canEnablePush && <button type="button" className="pos-tile pos-tile--accent" onClick={onEnablePush}>{t('Включить уведомления')}</button>}
            <div className="pos-joined">
              <WaiterVoiceSettings userId={user.id} triggerClassName="pos-tile pos-tile--grow" />
              <button type="button" className="pos-tile pos-tile--grow" onClick={() => beep('notify')}>{t('Проверить звук')}</button>
            </div>
          </Block>
          <AppVersion className="pt-1" />
        </div>

        <div className="pos-profile-main">
          <Block title={takesPayments ? 'Принято оплат' : 'Мои заказы'} className="shrink-0">
            <Choice label="Период" value={period} onChange={setPeriod} options={PERIODS} />
            {takesPayments ? <TakenFigures period={period} cashierId={user.id} /> : <ServedFigures period={period} />}
          </Block>
          <div className="pos-profile-lists">
            <Block title="Заявки">
              {requests.isPending ? <Spinner className="mx-auto h-5 w-5" />
                : requests.isError && !requests.data ? <p role="alert" className="text-sm text-danger">{t('Не удалось загрузить заявки')}</p>
                  : !requests.data?.length ? <p className="pos-info-sub">{t('Заявок пока нет')}</p>
                    : <div className="pos-checks">{requests.data.map((request) => (
                      <button key={request.id} type="button" className="pos-check" onClick={() => setOrderId(request.orderId)}>
                        <span className="pos-check-title">{t(REQUEST_KIND[request.kind])}</span>
                        <span className="pos-check-sum">{request.amount && money(request.amount)}</span>
                        <span className="pos-check-note"><b>{t((REQUEST_STATUS[request.status] ?? REQUEST_STATUS.pending).label)}</b> · {[
                          displayOrderNumber(request.orderNumber), request.tableNumber != null && `${t('Стол')} ${request.tableNumber}`,
                          timeHM(request.createdAt), request.itemName, request.reason,
                        ].filter(Boolean).join(' · ')}</span>
                      </button>
                    ))}</div>}
            </Block>
            <Block title="Уведомления">
              {notifications.length ? <div className="pos-checks">{notifications.map(({ id, message, at }) => (
                <div key={id} className="pos-check pos-check--text"><span>{message}</span><span className="pos-check-note">{timeHM(at)}</span></div>
              ))}</div> : <p className="pos-info-sub">{t('Уведомлений пока нет')}</p>}
            </Block>
          </div>
        </div>
      </div>
      {orderId && <WaiterOrderDetails id={orderId} onClose={() => setOrderId(null)} reprintable={reprintable?.includes(orderId) ?? false} />}
    </div>
  );
}

function Block({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  const t = useT();
  return <section className={`pos-block ${className}`}><h3 className="pos-menu-group">{t(title)}</h3>{children}</section>;
}

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  const t = useT();
  return <div className="pos-joined" role="group" aria-label={t(label)}>
    {options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value}
      className={`pos-tile pos-tile--grow${option.value === value ? ' pos-tile--accent' : ''}`} onClick={() => onChange(option.value)}>{t(option.label)}</button>)}
  </div>;
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  const t = useT();
  return <div className="pos-figure"><span>{t(label)}</span><strong>{value}</strong></div>;
}

/** What the cashier took: the same figures as «Отчёт за период» with this cashier chosen. */
function TakenFigures({ period, cashierId }: { period: Period; cashierId: string }) {
  const t = useT();
  const { dateFrom, dateTo } = warehousePeriodRange(PERIODS.find(({ value }) => value === period)!.preset, warehouseDay(), '', '');
  const report = useQuery({
    queryKey: ['orders', 'taken', cashierId, dateFrom, dateTo],
    queryFn: async ({ signal }) => (await api.get<TerminalReportData>('/terminal/report', { signal, params: {
      from: new Date(`${dateFrom}T00:00:00+06:00`).toISOString(),
      to: new Date(new Date(`${dateTo}T00:00:00+06:00`).getTime() + 86_400_000).toISOString(),
      cashierId,
    } })).data,
  });
  if (report.isError && !report.data) return <p role="alert" className="text-sm text-danger">{t('Не удалось загрузить статистику')}</p>;
  const totals = report.data?.totals;
  const sum = (value?: number) => value === undefined ? '…' : money(value);
  return <div className="pos-figures">
    <Figure label="Выручка" value={sum(totals?.revenue)} />
    <Figure label="Чеков" value={totals?.checks ?? '…'} />
    <Figure label="Наличные" value={sum(totals?.cash)} />
    <Figure label="Карта" value={sum(totals?.card)} />
    <Figure label="QR-код" value={sum(totals?.qr)} />
    <Figure label="Возвраты" value={sum(totals?.refunded)} />
  </div>;
}

function ServedFigures({ period }: { period: Period }) {
  const t = useT();
  const cabinet = useWaiterCabinet(period);
  if (cabinet.isError && !cabinet.data) return <p role="alert" className="text-sm text-danger">{t('Не удалось загрузить статистику')}</p>;
  const stats = cabinet.data?.stats;
  return <div className="pos-figures">
    <Figure label="Выручка" value={stats ? money(stats.revenue) : '…'} />
    <Figure label="Завершено" value={stats?.completed ?? '…'} />
    <Figure label="Отменено" value={stats?.cancelled ?? '…'} />
  </div>;
}
