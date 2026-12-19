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
import { IconCheck, IconClock, IconLogout, IconPrinter, IconX } from '@/features/admin/components/icons';
import { usePublicSettings } from '@/features/settings/api';
import type { ReceiptPrintRequest } from '@/types';
import { printInHiddenFrame, printTestSlip } from './hiddenFramePrint';
import { downloadPrintStationSetup } from './setup';
import { usePrintStation, type StationJob } from './usePrintStation';

const PAUSE_KEY = 'edu-pos-print-station-paused';
/**
 * The window title ends with this: the background program («EDU POS - печать чеков») finds the station's window by it,
 * shows the part before it next to the clock and takes a title that stops changing for a stuck page.
 */
const TITLE_MARK = 'EDU POS • печать чеков';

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
  const location = useLocation();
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
  const now = useMinuteClock();
  // Started by the background program: its window hides to the tray instead of closing.
  const inBackground = new URLSearchParams(location.search).get('bg') === '1';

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

  let state: StationState;
  if (!allowed) {
    state = { tone: 'danger', title: t('Эта учётная запись не печатает заявки'),
      text: t('Войдите кассиром с правом «Печатать свои чеки и чеки по заявкам» или администратором с разделом «Печать чека».') };
  } else if (settings.isPending) {
    state = { tone: 'muted', title: t('Загружаем настройки…') };
  } else if (settings.isError && !settings.data) {
    state = { tone: 'danger', title: t('Не удалось загрузить настройки'), text: apiError(settings.error) };
  } else if (!register) {
    state = { tone: 'warning', title: t('Автопечать выключена'),
      text: t('Владелец включает её в «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов». Пока заявки ждут на кассе в разделе «Печать чека».') };
  } else if (paused) {
    state = { tone: 'muted', title: t('Пауза'),
      text: t('Заявки официантов не печатаются здесь и ждут на кассе в разделе «Печать чека».') };
  } else if (!online) {
    state = { tone: 'danger', title: t('Нет связи с сервером'),
      text: t('Переподключаемся… Заявки, пришедшие за это время, напечатаются после восстановления связи.') };
  } else {
    state = { tone: 'success', title: t('Печатает заявки официантов'),
      text: t('Чек и счёт печатаются сразу, как официант нажмёт печать.') };
  }
  const printed = station.jobs.filter((job) => job.status === 'printed').length;
  const failed = station.jobs.filter((job) => job.status === 'failed').length;
  // «! » marks a state that needs a look; the clock changes the title every minute while the page is alive.
  const titleState = state.tone === 'success' && failed ? { warn: true, text: t('Есть ошибки печати') }
    : { warn: state.tone === 'danger' || state.tone === 'warning' || (allowed && !!register && paused), text: state.title };
  const title = `${titleState.warn ? '! ' : ''}${titleState.text} · ${timeHM(now)} · ${TITLE_MARK}`;

  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    const previous = document.title;
    return () => { document.title = previous; };
  }, []);

  return (
    <div className="min-h-full bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo />
            <span aria-hidden="true" className="hidden h-6 w-px bg-border sm:block" />
            <h1 className="truncate text-lg font-semibold text-text-primary">{t('Станция печати')}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span role="status" className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${
              online ? 'border-success/30 bg-success/10 text-success' : 'border-danger/30 bg-danger/10 text-danger'}`}>
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${online ? 'bg-success' : 'bg-danger'}`} />
              {online ? t('Онлайн') : t('Нет соединения')}
            </span>
            <button type="button" title={t('Выйти')}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs text-text-secondary hover:text-text-primary"
              onClick={logout}>
              <span className="hidden max-w-[10rem] truncate sm:inline">{user.name}</span>
              <IconLogout className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </header>

        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-5">
            {inBackground && <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm leading-5 text-text-secondary">
              {t('Станция работает в фоне. Это окно можно закрыть или свернуть: печать продолжится, а открыть его снова можно двойным щелчком по значку EDU POS у часов.')}
            </p>}
            <StatusCard state={state} register={allowed && register ? register.name : ''}
              action={allowed && register ? <button type="button" className="btn-secondary btn-md" onClick={togglePause}>
                {paused ? t('Продолжить') : t('Пауза')}
              </button> : null} />

            <section className="card p-5">
              <h2 className="text-base font-semibold text-text-primary">{t('Настройка этого компьютера')}</h2>
              <p className="mt-1 text-sm text-text-muted">{t('Один раз на компьютере с принтером чеков.')}</p>
              <ol className="mt-4 space-y-4">
                <Step n={1} title={t('Скачайте программу печати')}>
                  <button type="button" className="btn-secondary btn-md mt-2" onClick={() => downloadPrintStationSetup()}>
                    {t('Скачать программу')}
                  </button>
                </Step>
                <Step n={2} title={t('Запустите её')}>
                  <p className="mt-0.5 text-sm leading-5 text-text-muted">
                    {t('Станция будет работать в фоне: без окна на экране, со значком EDU POS у часов. Она запускается сама при включении компьютера и снова открывается, если её закрыли.')}
                  </p>
                </Step>
                <Step n={3} title={t('Сделайте пробную печать')}>
                  <p className="mt-0.5 text-sm leading-5 text-text-muted">
                    {t('Чек должен выйти сразу. Если открылось окно печати, станция открыта не через программу: откройте её двойным щелчком по значку EDU POS.')}
                  </p>
                  <button type="button" className="btn-primary btn-md mt-2" onClick={() => void testPrint()} disabled={testing}>
                    <IconPrinter aria-hidden />
                    {testing ? t('Печатаем…') : t('Пробная печать')}
                  </button>
                  {testError && <p role="alert" className="mt-2 text-sm text-danger">{testError}</p>}
                </Step>
              </ol>
            </section>
          </div>

          <section className="card flex flex-col p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base font-semibold text-text-primary">{t('Журнал печати')}</h2>
              {station.checkedAt && <span className="text-xs text-text-muted">{t('Проверено в')} {timeHM(station.checkedAt)}</span>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Counter label={t('Напечатано')} value={printed} tone="success" />
              <Counter label={t('Ошибки')} value={failed} tone={failed ? 'danger' : 'muted'} />
            </div>
            {station.jobs.length ? (
              <ul className="mt-3 divide-y divide-border">
                {station.jobs.map((job) => <JobRow key={job.request.id} job={job} onRetry={() => station.retry(job)} />)}
              </ul>
            ) : (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-full bg-border/40 text-text-muted">
                  <IconPrinter className="h-6 w-6" />
                </span>
                <p className="text-sm font-medium text-text-secondary">{t('Заявок пока не было')}</p>
                <p className="max-w-xs text-xs leading-5 text-text-muted">{t('Здесь появятся чеки и счета, которые официанты отправят на печать.')}</p>
              </div>
            )}
          </section>
        </div>

        <footer className="mt-auto flex justify-end text-xs text-text-muted">
          <AppVersion />
        </footer>
      </div>
    </div>
  );
}

type Tone = 'success' | 'warning' | 'danger' | 'muted';
type StationState = { tone: Tone; title: string; text?: string };

const TONE: Record<Tone, { card: string; badge: string }> = {
  success: { card: 'border-success/35 bg-success/10', badge: 'bg-success/20 text-success' },
  warning: { card: 'border-warning/35 bg-warning/10', badge: 'bg-warning/20 text-warning' },
  danger: { card: 'border-danger/35 bg-danger/10', badge: 'bg-danger/20 text-danger' },
  muted: { card: 'border-border bg-card', badge: 'bg-border/50 text-text-secondary' },
};

/** What the station is doing now, large: the first thing read from across the room. */
function StatusCard({ state, register, action }: { state: StationState; register: string; action: ReactNode }) {
  const t = useT();
  const tone = TONE[state.tone];
  return (
    <section role="status" className={`rounded-2xl border p-5 ${tone.card}`}>
      <div className="flex items-start gap-4">
        <span aria-hidden="true" className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${tone.badge}`}>
          {state.tone === 'success' ? <IconPrinter className="h-6 w-6" /> : state.tone === 'muted' ? <IconClock className="h-6 w-6" />
            : <span className="text-xl font-bold leading-none">!</span>}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xl font-semibold leading-7 text-text-primary">{state.title}</p>
          {state.text && <p className="mt-1 text-sm leading-5 text-text-secondary">{state.text}</p>}
        </div>
      </div>
      {(register || action) && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
        {register ? <span className="text-sm text-text-secondary">{t('Касса')}: <b className="font-semibold text-text-primary">{register}</b></span> : <span />}
        {action}
      </div>}
    </section>
  );
}

function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-sm font-semibold text-text-primary">{title}</p>
        {children}
      </div>
    </li>
  );
}

function Counter({ label, value, tone }: { label: string; value: number; tone: 'success' | 'danger' | 'muted' }) {
  const color = { success: 'text-success', danger: 'text-danger', muted: 'text-text-primary' }[tone];
  return (
    <div className="rounded-xl border border-border px-4 py-3">
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`mt-0.5 text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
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

/** The current time, renewed every minute. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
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
