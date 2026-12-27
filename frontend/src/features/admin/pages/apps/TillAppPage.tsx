import { useQuery } from '@tanstack/react-query';
import { useT } from '@/lib/i18n';
import { TILL_PROGRAM_PATH } from '@/features/print-station/PrintProgramPage';
import { TILL_PROGRAM } from '@/features/print-station/program';
import { useProgramDownload } from '@/features/print-station/useProgramDownload';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { TillArt } from './AppArt';
import { AppInfoFrame, type AppStory } from './AppInfoPage';
import { DownloadIcon } from './AppsPage';

const STORY: AppStory = {
  name: 'Касса для Windows',
  about: [
    '**Касса для Windows** — та же касса, что в браузере: те же экраны, кнопки и права сотрудников. Но это отдельная программа на компьютере кассы, и она продолжает продавать, когда пропал интернет.',
    'Заказы, столы и кассовые смены общие: на одном компьютере можно работать в программе, на другом — в браузере.',
  ],
  features: [
    { title: 'Интернет вернулся — ничего не потерялось', text: 'Заказы и оплаты хранятся на компьютере кассы и уходят на сервер сами, в том порядке, в каком их приняли. Один и тот же заказ не запишется дважды. Сколько заказов ждёт отправки, видно в полосе сверху.' },
    { title: 'Что ждёт интернета', text: 'Без связи нельзя менять состав уже отправленного заказа, переносить столы и блюда, делить счёт по блюдам, делать возврат, закрывать смену, смотреть отчёты и архив, применять акции и бонусы ordo +.' },
    { title: 'Обновляется сама', text: 'Новая версия ставится, когда на кассе никто не работает. Скачивать её заново не нужно.' },
    { title: 'Что пока есть только в браузере', text: 'Рация и сканирование карты гостя камерой. В программе код карты вводят вручную.' },
  ],
  guide: [
    { title: 'Чтобы установить кассу:', steps: [
      'На компьютере кассы нажмите **Скачать** на этой странице или откройте ссылку, указанную слева: вход в админку для неё не нужен.',
      'Запустите скачанный файл и нажмите **Установить**. Пароль администратора Windows не понадобится.',
      'Если Windows покажет синее окно «Система Windows защитила ваш компьютер», нажмите **Подробнее**, затем **Выполнить в любом случае**: так она встречает каждую новую программу.',
      'Войдите с телефоном и паролем сотрудника. Если у сотрудника есть ПИН-код, дальше хватит его.',
    ] },
    { title: 'Чтобы чеки и бегунки печатались сами:', steps: [
      'В кассе откройте **Функции** → **Устройства**: там видны все принтеры компьютера и их состояние.',
      'Выберите принтер для чеков, для счетов и для бегунков каждой станции кухни. Дальше всё печатается сразу, без вопросов.',
      'Если выбранный принтер выключен или в нём закончилась бумага, касса скажет об этом голосом и покажет красную полосу сверху.',
      'Там же владелец решает, что делать с заявками официантов на счёт и чек: **Печатать сразу** или показывать кассиру.',
      'Бегунки включаются в админке: **Персонал** → **Станции** → станция → «Планшет и бегунки» или «Только бегунки».',
    ] },
    { title: 'Чтобы касса работала без интернета:', steps: [
      'Один раз войдите в неё с интернетом: она сохранит меню, столы и сотрудника на этом компьютере.',
      'Если связь пропадёт, сверху появится полоса «Нет интернета». Принимайте заказы и оплату как обычно.',
      'Не удаляйте программу, пока в полосе есть заказы, которые ждут отправки.',
    ] },
    { title: 'Чтобы удалить кассу:', steps: [
      'Откройте «Параметры» Windows → **Приложения** → **EDU POS Касса** → **Удалить**. Отправленные заказы и смены останутся на сервере.',
    ] },
  ],
};

/** Чем программа лучше вкладки браузера; в каждой строке — что делает она и что делает браузер. */
const COMPARE: { about: string; till: string; web: string }[] = [
  { about: 'Пропал интернет', till: 'Принимает заказы и оплату, печатает чеки и бегунки', web: 'Новый заказ не отправить, пока связь не вернётся' },
  { about: 'Печать чека', till: 'Сразу на выбранный принтер', web: 'Каждый раз через окно печати браузера' },
  { about: 'Счёт и чек по заявке официанта', till: 'Печатает сама, даже закрытая ПИН-кодом', web: 'Ждёт, пока кассир нажмёт «Напечатать»' },
  { about: 'Бегунки на кухню', till: 'Печатает сама, для каждой станции свой принтер', web: 'Нужна ещё одна программа — программа печати' },
  { about: 'Принтер не работает', till: 'Предупреждает голосом и показывает на экране, что случилось', web: 'Не видит принтеры' },
  { about: 'Экран', till: 'Касса на весь экран, без вкладок и адресной строки', web: 'Одна из вкладок: её можно случайно закрыть' },
  { about: 'Начало дня', till: 'Открывается сама вместе с Windows', web: 'Нужно открыть браузер и страницу кассы' },
  { about: 'Уведомления и голос', till: 'Работают сразу', web: 'Нужно разрешить в браузере' },
];

function Compare() {
  const t = useT();
  return (
    <>
      <h2>{t('Чем она лучше кассы в браузере')}</h2>
      <table className="app-info-compare">
        <thead>
          <tr><td /><th scope="col">{t('Касса для Windows')}</th><th scope="col">{t('Касса в браузере')}</th></tr>
        </thead>
        <tbody>
          {COMPARE.map((row) => (
            <tr key={row.about}>
              <th scope="row">{t(row.about)}</th>
              <td data-label={t('Касса для Windows')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.500 4.500 4.500L19 7.500" /></svg>
                <span>{t(row.till)}</span>
              </td>
              <td data-label={t('Касса в браузере')}><span>{t(row.web)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Версия кассы на этом сайте — та же, с которой сверяются установленные программы. */
function useTillVersion() {
  return useQuery({
    queryKey: ['windows-till-version'],
    queryFn: async () => {
      const info = await (await fetch('/downloads/print-station.json', { cache: 'no-store' })).json() as { till?: { version?: string } };
      return info.till?.version ?? null;
    },
    retry: false,
  });
}

/** «Касса для Windows» в каталоге: её не подключают, а скачивают на компьютер кассы. */
export function TillAppPage({ onBack }: { onBack: () => void }) {
  const t = useT();
  const notify = useQrNotify();
  const version = useTillVersion();
  const { onWindows, loading, error, download } = useProgramDownload(TILL_PROGRAM);
  const link = `${window.location.origin}${TILL_PROGRAM_PATH}`;

  function copy() {
    navigator.clipboard?.writeText(link).then(
      () => notify.success(t('Ссылка скопирована')),
      () => notify.error(new Error(t('Не удалось скопировать'))),
    );
  }

  return (
    <AppInfoFrame app="till" story={STORY} onBack={onBack} compare={<Compare />} art={<TillArt />}
      side={<>
        {onWindows ? (
          <button type="button" className="btn-primary btn-md app-info-main" disabled={loading} onClick={() => void download()}>
            <DownloadIcon />{t(loading ? 'Скачиваем…' : 'Скачать')}
          </button>
        ) : (
          <button type="button" className="btn-primary btn-md app-info-main" onClick={copy}>{t('Скопировать ссылку')}</button>
        )}
        {error && <p role="alert" className="app-info-note text-danger">{error}</p>}
        <p className="app-info-note">
          {t(onWindows ? 'Если касса стоит на другом компьютере, откройте на нём ссылку ниже.' : 'Программа ставится на компьютер с Windows. Откройте на нём эту ссылку.')}
        </p>
        <p className="app-info-price">{t('Бесплатно')}</p>
        <dl className="app-info-meta">
          <dt>{t('Ссылка')}</dt>
          <dd><a href={link} target="_blank" rel="noopener noreferrer">{link.replace(/^https?:\/\//, '')}</a></dd>
          <dt>{t('Система')}</dt>
          <dd>Windows 10 {t('и')} 11</dd>
          {version.data && (
            <>
              <dt>{t('Версия')}</dt>
              <dd>{version.data}</dd>
            </>
          )}
          <dt>{t('Категория')}</dt>
          <dd>{t('Касса')}</dd>
          <dt>{t('Разработчик')}</dt>
          <dd>EDU POS</dd>
        </dl>
      </>} />
  );
}
