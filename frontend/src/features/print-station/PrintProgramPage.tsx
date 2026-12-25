import { useEffect, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { BrandLogo } from '@/components/BrandLogo';
import { IconPrinter } from '@/features/admin/components/icons';
import { PRINT_PROGRAM, TILL_PROGRAM, type WindowsProgram } from './program';
import { useProgramDownload } from './useProgramDownload';

export const PRINT_PROGRAM_PATH = '/print-station';
export const TILL_PROGRAM_PATH = '/windows-till';

/**
 * The page of the Windows program that prints waiters' requests, at /print-station. It is open to everyone: the
 * employee signs in inside the program. Before the program the station itself worked at this address in a browser
 * window, so computers that still open it come here and are offered the program.
 */
export function PrintProgramPage() {
  const t = useT();
  return (
    <ProgramPage path={PRINT_PROGRAM_PATH} program={PRINT_PROGRAM} title={t('Программа печати')} heading={t('Программа печати для Windows')}
      about={t('Ставится на компьютер с принтером чеков и сама печатает чеки и счета, которые официанты отправили со своих телефонов. Работает в фоне, браузер для неё не нужен.')}
      steps={[
        [t('Войдите и выберите принтер'), t('Телефон и пароль те же, что в EDU POS: кассир с правом печати чеков или администратор. Затем сделайте пробную печать.')],
        [t('Дальше всё само'), t('Программа запускается вместе с Windows и ждёт заявки со значком у часов. Окно можно закрыть: печать продолжится.')],
      ]}>
      <p>{t('Автопечать включает владелец: «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов».')}</p>
      <p className="mt-3">
        {t('Кассиру за этим же компьютером есть и касса для Windows, без браузера:')}{' '}
        <a className="font-medium text-primary hover:underline" href={TILL_PROGRAM_PATH}>{t('скачать кассу')}</a>
      </p>
    </ProgramPage>
  );
}

/** The page of the till for Windows (windows-pos/), at /windows-till. It is open to everyone too. */
export function TillProgramPage() {
  const t = useT();
  return (
    <ProgramPage path={TILL_PROGRAM_PATH} program={TILL_PROGRAM} title={t('Касса для Windows')} heading={t('Касса для Windows')}
      about={t('Та же касса, что в браузере, но отдельной программой: открывается на весь экран, печатает чеки и бегунки без окна печати и принимает заказы, когда пропал интернет.')}
      steps={[
        [t('Войдите в кассу'), t('Телефон и пароль те же, что в EDU POS. Если у сотрудника есть ПИН-код, дальше хватит его.')],
        [t('Выберите принтеры'), t('«Функции» → «Устройства»: принтер для чеков, для счетов и для бегунков каждого цеха. Там же видно, какой принтер не готов.')],
      ]}>
      <p>{t('Чтобы касса работала без интернета, один раз войдите в неё с интернетом: она сохранит меню и столы.')}</p>
      <p className="mt-3">
        {t('Заявки официантов с телефонов без участия кассира печатает отдельная программа:')}{' '}
        <a className="font-medium text-primary hover:underline" href={PRINT_PROGRAM_PATH}>{t('скачать программу печати')}</a>
      </p>
    </ProgramPage>
  );
}

function ProgramPage({ path, program, title, heading, about, steps, children }: {
  path: string; program: WindowsProgram; title: string; heading: string; about: string; steps: Array<[string, string]>; children: ReactNode;
}) {
  const t = useT();
  const { onWindows, loading, error, download } = useProgramDownload(program);

  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · EDU POS`;
    return () => { document.title = previous; };
  }, [title]);

  return (
    <main className="min-h-full bg-background">
      <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-16">
        <BrandLogo />
        <h1 className="mt-8 text-2xl font-semibold text-text-primary sm:text-3xl">{heading}</h1>
        <p className="mt-3 text-base leading-6 text-text-secondary">
          {about}
        </p>

        {onWindows ? (
          <div className="mt-6">
            <button type="button" className="btn-primary btn-lg" onClick={() => void download()} disabled={loading}>
              <IconPrinter aria-hidden />
              {loading ? t('Скачиваем…') : t('Скачать программу')}
            </button>
            <p className="mt-2 text-sm text-text-muted">{t(program === TILL_PROGRAM ? 'Windows 10 и 11, меньше 3 МБ' : 'Windows 10 и 11, меньше 1 МБ')}</p>
            {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          </div>
        ) : (
          <p className="mt-6 rounded-xl border border-border bg-card px-4 py-3 text-sm leading-5 text-text-secondary">
            {t('Откройте эту страницу на компьютере кассы с Windows:')}{' '}
            <b className="font-semibold text-text-primary">{window.location.host}{path}</b>
          </p>
        )}

        <ol className="mt-10 space-y-6">
          <Step n={1} title={t('Запустите скачанный файл и нажмите «Установить»')}>
            {t('Если Windows покажет синее окно «Система Windows защитила ваш компьютер», нажмите «Подробнее», затем «Выполнить в любом случае»: так она встречает каждую новую программу.')}
          </Step>
          {steps.map(([title, text], index) => <Step key={title} n={index + 2} title={title}>{text}</Step>)}
        </ol>

        <div className="mt-10 text-sm leading-5 text-text-muted">{children}</div>
      </div>
    </main>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{n}</span>
      <div className="min-w-0 pt-1">
        <h2 className="text-base font-semibold text-text-primary">{title}</h2>
        <p className="mt-1 text-sm leading-5 text-text-secondary">{children}</p>
      </div>
    </li>
  );
}
