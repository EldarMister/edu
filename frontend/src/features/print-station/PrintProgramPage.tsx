import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { BrandLogo } from '@/components/BrandLogo';
import { IconPrinter } from '@/features/admin/components/icons';
import { downloadPrintProgram } from './program';

export const PRINT_PROGRAM_PATH = '/print-station';

/**
 * The page of the Windows program that prints waiters' requests, at /print-station. It is open to everyone: the
 * employee signs in inside the program. Before the program the station itself worked at this address in a browser
 * window, so computers that still open it come here and are offered the program.
 */
export function PrintProgramPage() {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const onWindows = /Windows/.test(navigator.userAgent);

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Программа печати')} · EDU POS`;
    return () => { document.title = previous; };
  }, [t]);

  async function download() {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      await downloadPrintProgram();
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'Error' ? cause.message : t('Не удалось скачать: проверьте интернет и попробуйте ещё раз'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-full bg-background">
      <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-16">
        <BrandLogo />
        <h1 className="mt-8 text-2xl font-semibold text-text-primary sm:text-3xl">{t('Программа печати для Windows')}</h1>
        <p className="mt-3 text-base leading-6 text-text-secondary">
          {t('Ставится на компьютер с принтером чеков и сама печатает чеки и счета, которые официанты отправили со своих телефонов. Работает в фоне, браузер для неё не нужен.')}
        </p>

        {onWindows ? (
          <div className="mt-6">
            <button type="button" className="btn-primary btn-lg" onClick={() => void download()} disabled={loading}>
              <IconPrinter aria-hidden />
              {loading ? t('Скачиваем…') : t('Скачать программу')}
            </button>
            <p className="mt-2 text-sm text-text-muted">{t('Windows 10 и 11, меньше 1 МБ')}</p>
            {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          </div>
        ) : (
          <p className="mt-6 rounded-xl border border-border bg-card px-4 py-3 text-sm leading-5 text-text-secondary">
            {t('Откройте эту страницу на компьютере кассы с Windows:')}{' '}
            <b className="font-semibold text-text-primary">{window.location.host}{PRINT_PROGRAM_PATH}</b>
          </p>
        )}

        <ol className="mt-10 space-y-6">
          <Step n={1} title={t('Запустите скачанный файл и нажмите «Установить»')}>
            {t('Если Windows покажет синее окно «Система Windows защитила ваш компьютер», нажмите «Подробнее», затем «Выполнить в любом случае»: так она встречает каждую новую программу.')}
          </Step>
          <Step n={2} title={t('Войдите и выберите принтер')}>
            {t('Телефон и пароль те же, что в EDU POS: кассир с правом печати чеков или администратор. Затем сделайте пробную печать.')}
          </Step>
          <Step n={3} title={t('Дальше всё само')}>
            {t('Программа запускается вместе с Windows и ждёт заявки со значком у часов. Окно можно закрыть: печать продолжится.')}
          </Step>
        </ol>

        <p className="mt-10 text-sm leading-5 text-text-muted">
          {t('Автопечать включает владелец: «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов».')}
        </p>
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
