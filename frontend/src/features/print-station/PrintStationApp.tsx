import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { refreshAppToLatestVersion } from '@/lib/app-update';
import { useConnectionStatus } from '@/lib/socket';
import { accessForUser } from '@/lib/workspaces';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import { useUpdateNotifier } from '@/hooks/useUpdateNotifier';
import { AppVersion } from '@/components/AppVersion';
import { BrandLogo } from '@/components/BrandLogo';
import { IconCheck, IconLogout, IconPrinter, IconX } from '@/features/admin/components/icons';
import { usePublicSettings } from '@/features/settings/api';
import type { ReceiptPrintRequest } from '@/types';
import { printInHiddenFrame, printTestSlip } from './hiddenFramePrint';
import { downloadPrintStationSetup } from './setup';
import { usePrintStation, type StationJob } from './usePrintStation';

const PAUSE_KEY = 'edu-pos-print-station-paused';

/** The print station, at /print-station: it needs an employee who may print waiters' requests. */
export function PrintStationApp() {
  const user = useAuth((s) => s.user);
  const accessToken = useAuth((s) => s.accessToken);
  const location = useLocation();
  if (!user || !accessToken) return <Navigate to="/login" replace state={{ from: location }} />;
  return <PrintStation />;
}

function PrintStation() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const logout = useAuth((s) => s.logout);
  const settings = usePublicSettings();
  const { canAction, canEditSection, canOwnerOperation } = usePermissions();
  // The panel's staff print requests from «Печать чека», the till's cashier with «Печатать … чеки по заявкам».
  const allowed = (accessForUser(user).admin ? canEditSection('checks') : canAction('printReceipts'))
    && canOwnerOperation('printRequests');
  const register = settings.data?.receiptPrintRegister ?? null;
  const [paused, setPaused] = useState(() => localStorage.getItem(PAUSE_KEY) === '1');
  const enabled = allowed && !!register && !paused;
  const station = usePrintStation(enabled);
  const online = useConnectionStatus();
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState('');
  useStationUpdates(station.busy || testing);

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Станция печати')} · EDU POS`;
    return () => { document.title = previous; };
  }, [t]);

  function togglePause() {
    const next = !paused;
    localStorage.setItem(PAUSE_KEY, next ? '1' : '0');
    setPaused(next);
  }

  async function testPrint() {
    if (testing) return;
    setTesting(true);
    setTestError('');
    try {
      await printInHiddenFrame((target, onAfterPrint) => printTestSlip(target, onAfterPrint, {
        cafeName: settings.data?.cafeName ?? '',
        register: register ? `${t('Касса')}: ${register.name}` : '',
        employee: user.name,
      }));
    } catch (error) {
      setTestError(error instanceof Error ? error.message : apiError(error));
    } finally {
      setTesting(false);
    }
  }

  let state: ReactNode;
  if (!allowed) {
    state = <StateCard tone="danger" title={t('Эта учётная запись не печатает заявки')}>
      {t('Войдите кассиром с правом «Печатать свои чеки и чеки по заявкам» или администратором с разделом «Печать чека».')}
    </StateCard>;
  } else if (settings.isPending) {
    state = <StateCard tone="muted" title={t('Загружаем настройки…')} />;
  } else if (settings.isError && !settings.data) {
    state = <StateCard tone="danger" title={t('Не удалось загрузить настройки')}>{apiError(settings.error)}</StateCard>;
  } else if (!register) {
    state = <StateCard tone="warning" title={t('Автопечать выключена')}>
      {t('Владелец включает её в «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов». Пока заявки ждут на кассе в разделе «Печать чека».')}
    </StateCard>;
  } else if (paused) {
    state = <StateCard tone="muted" title={t('Пауза')}>
      {t('Заявки официантов не печатаются здесь и ждут на кассе в разделе «Печать чека».')}
    </StateCard>;
  } else {
    state = <StateCard tone={online ? 'success' : 'danger'}
      title={online ? t('Печатает заявки официантов') : t('Нет связи с сервером')}>
      {online
        ? `${t('Касса')}: ${register.name}. ${t('Чек и счёт печатаются сразу, как официант нажмёт печать.')}`
        : t('Переподключаемся… Заявки, пришедшие за это время, напечатаются после восстановления связи.')}
    </StateCard>;
  }

  return (
    <div className="min-h-full bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col gap-4 px-4 py-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo />
            <h1 className="truncate text-lg font-semibold text-text-primary">{t('Станция печати')}</h1>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-text-muted" role="status">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${online ? 'bg-success' : 'bg-danger'}`} />
            {online ? t('Онлайн') : t('Нет соединения')}
          </span>
        </header>

        {state}

        <section className="card space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary btn-md flex-1" onClick={() => void testPrint()} disabled={testing}>
              <IconPrinter aria-hidden />
              {testing ? t('Печатаем…') : t('Пробная печать')}
            </button>
            {allowed && register && <button type="button" className="btn-secondary btn-md" onClick={togglePause}>
              {paused ? t('Продолжить') : t('Пауза')}
            </button>}
          </div>
          {testError && <p role="alert" className="text-sm text-danger">{testError}</p>}
          <p className="text-xs leading-5 text-text-muted">
            {t('Если при пробной печати открылось окно печати, станция запущена не через программу. Скачайте программу на этот компьютер и запустите её: она сделает ярлык «EDU POS - печать чеков», который печатает без окна, и добавит его в автозагрузку.')}
          </p>
          <button type="button" className="btn-secondary btn-md w-full" onClick={() => downloadPrintStationSetup()}>
            {t('Скачать программу печати')}
          </button>
        </section>

        <section className="card flex min-h-0 flex-1 flex-col p-4">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold text-text-primary">{t('Напечатано')}</h2>
            {station.checkedAt && <span className="text-xs text-text-muted">{t('Проверено в')} {timeHM(station.checkedAt)}</span>}
          </div>
          {station.jobs.length ? (
            <ul className="divide-y divide-border">
              {station.jobs.map((job) => <JobRow key={job.request.id} job={job} onRetry={() => station.retry(job)} />)}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-text-muted">{t('Заявок пока не было')}</p>
          )}
        </section>

        <footer className="flex items-center justify-between gap-3 text-xs text-text-muted">
          <span className="min-w-0 truncate">{user.name}</span>
          <div className="flex items-center gap-3">
            <AppVersion />
            <button type="button" className="inline-flex items-center gap-1 hover:text-text-primary" onClick={logout}>
              <IconLogout className="h-4 w-4" aria-hidden />
              {t('Выйти')}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function StateCard({ tone, title, children }: {
  tone: 'success' | 'warning' | 'danger' | 'muted';
  title: string;
  children?: ReactNode;
}) {
  const accent = {
    success: 'border-success/40 bg-success/10 text-success',
    warning: 'border-warning/40 bg-warning/10 text-warning',
    danger: 'border-danger/40 bg-danger/10 text-danger',
    muted: 'border-border bg-card text-text-secondary',
  }[tone];
  return (
    <section role="status" className={`rounded-2xl border px-4 py-4 ${accent}`}>
      <p className="text-base font-semibold">{title}</p>
      {children && <p className="mt-1 text-sm leading-5 text-text-secondary">{children}</p>}
    </section>
  );
}

function JobRow({ job, onRetry }: { job: StationJob; onRetry: () => void }) {
  const t = useT();
  const { request } = job;
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span aria-hidden="true" className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${
        job.status === 'printed' ? 'bg-success/15 text-success' : job.status === 'failed' ? 'bg-danger/15 text-danger' : 'bg-primary/10 text-primary'
      }`}>
        {job.status === 'printed' ? <IconCheck className="h-4 w-4" /> : job.status === 'failed' ? <IconX className="h-4 w-4" />
          : <IconPrinter className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-text-primary">
          {request.type === 'preliminary' ? t('Счёт') : t('Чек')} {displayOrderNumber(request.orderNumber)} · {requestPlace(request, t)}
        </p>
        <p className="text-xs text-text-muted">
          {timeHM(job.at)} · {request.waiterName} · {money(request.amount)}
          {job.status === 'printing' && ` · ${t('печатается…')}`}
        </p>
        {job.status === 'failed' && <p className="mt-0.5 text-xs text-danger">{job.error}</p>}
      </div>
      {job.status === 'failed' && <button type="button" className="btn-secondary h-8 shrink-0 px-3 text-xs" onClick={onRetry}>
        {t('Повторить')}
      </button>}
    </li>
  );
}

function requestPlace(request: ReceiptPrintRequest, t: (text: string) => string) {
  if (request.orderSource === 'delivery') return t('Доставка');
  if (request.orderSource === 'pickup') return t('Самовывоз');
  return `${t('Стол')} ${request.tableNumber}`;
}

/** The station has nobody to press «Обновить»: a new version is loaded by itself between print jobs. */
function useStationUpdates(busy: boolean) {
  const { updateAvailable } = useUpdateNotifier();
  useEffect(() => {
    if (!updateAvailable || busy) return;
    const timer = window.setTimeout(() => void refreshAppToLatestVersion().catch(() => undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [updateAvailable, busy]);
}
