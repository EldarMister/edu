import { useState, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { useT } from '@/lib/i18n';
import { onlineMenuLink, useOnlineMenuMutations, useOnlineMenuStatus, useQrMenuMutations, useQrMenuStatus } from '../qr/api';
import { useQrEditable, useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppIcon, OnlineMenuArt, QrMenuArt, QueueBoardArt } from './AppArt';
import type { AppKey } from './AppsPage';
import { queueDisplayLink, useQueueDisplayMutations, useQueueDisplayStatus } from './queue-api';
import './apps.css';

interface AppCopy {
  name: string;
  category: string;
  /** Абзацы вступления; **так** выделяется главное. */
  about: string[];
  features: { title: string; text: string }[];
  steps: { title: string; text: string }[];
  /** Сообщения о подключении и отключении и текст подтверждения отключения. */
  connected: string;
  disconnected: string;
  offTitle: string;
  offText: string;
}

const COPY: Record<AppKey, AppCopy> = {
  qr: {
    name: 'QR-меню',
    category: 'Меню и заказы',
    about: [
      '**QR-меню** — меню вашего заведения в телефоне гостя. Гость сканирует QR-код на столе, смотрит блюда с фото и ценами и отправляет заказ сам, не дожидаясь официанта.',
      'Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Заказ со стола', text: 'Гости одного стола собирают общий заказ со своих телефонов. Заказ сразу приходит на кассу, кухню и бар.' },
      { title: 'Меню из EDU POS', text: 'Блюда, цены и стоп-лист берутся из вашего меню автоматически. Останется выбрать, что показывать гостю, добавить фото и описания.' },
      { title: 'Дизайн под заведение', text: 'Загрузите логотип, выберите акцентный цвет и добавьте слайдер с акциями и новинками.' },
      { title: 'Отзывы и статистика', text: 'Гости ставят оценку и пишут отзыв после заказа. Оценку и отзывы видят все, кто открыл меню, а вы видите, сколько человек его открывали.' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить» — это бесплатно. В боковом меню появится раздел «QR-меню».' },
      { title: 'Проверьте меню', text: 'На вкладке «Меню» отметьте, какие категории и блюда видит гость, расставьте их по порядку, добавьте фото и описания.' },
      { title: 'Настройте оформление', text: 'На вкладке «Дизайн» загрузите логотип, выберите цвет и добавьте слайды. Справа — предпросмотр на телефоне.' },
      { title: 'Распечатайте QR-коды', text: 'На вкладке «QR-код» у каждого стола свой код. Распечатайте их и поставьте на столы.' },
      { title: 'Принимайте заказы', text: 'Гость сканирует код и отправляет заказ — он появляется у официанта, на кухне и в баре, как обычный заказ стола.' },
      { title: 'Читайте отзывы', text: 'Оценки и отзывы гостей собираются на вкладке «Отзывы».' },
    ],
    connected: 'QR-меню подключено',
    disconnected: 'QR-меню отключено',
    offTitle: 'Отключить QR-меню?',
    offText: 'QR-коды на столах перестанут открывать меню, гости не смогут отправлять заказы. Настройки, меню и отзывы сохранятся — приложение можно подключить снова.',
  },
  online: {
    name: 'Онлайн-меню',
    category: 'Меню и продвижение',
    about: [
      '**Онлайн-меню** — страница с меню вашего заведения по одной ссылке. Разместите её в профиле Instagram, TikTok, Telegram или отправьте гостю в мессенджере: меню откроется в браузере, без приложений и регистрации.',
      'Это то же меню, что и QR-меню, но для соцсетей: гость смотрит блюда и цены, а заказ делает уже в заведении. Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Одна ссылка для всех соцсетей', text: 'Короткий адрес с названием заведения и QR-код к нему — для шапки профиля, сторис, визиток и витрины.' },
      { title: 'Всегда актуальные цены', text: 'Меню берётся из EDU POS: изменили цену или поставили блюдо на стоп — страница обновилась сама.' },
      { title: 'Настраивается как QR-меню', text: 'Свои видимость и порядок блюд, логотип, цвет и слайдер. При подключении всё копируется из QR-меню — настраивать заново не нужно.' },
      { title: 'Контакты под рукой', text: 'Адрес, телефон и соцсети заведения — в карточке «О заведении», а кнопка «Позвонить» всегда на экране.' },
      { title: 'Статистика', text: 'Видно, сколько человек открыли меню и сколько раз — по дням.' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить». Меню, оформление и контакты скопируются из QR-меню, а странице сразу выдаётся адрес.' },
      { title: 'Проверьте меню и дизайн', text: 'На вкладках «Меню» и «Дизайн» можно скрыть лишнее и изменить оформление — отдельно от QR-меню.' },
      { title: 'Скопируйте ссылку', text: 'На вкладке «Ссылка» скопируйте адрес страницы, при желании измените его и скачайте QR-код.' },
      { title: 'Разместите в соцсетях', text: 'Вставьте ссылку в шапку профиля Instagram или TikTok, в описание Telegram-канала, в 2ГИС и на карты.' },
      { title: 'Следите за статистикой', text: 'На вкладке «Статистика» видно, сколько гостей открывают меню.' },
    ],
    connected: 'Онлайн-меню подключено',
    disconnected: 'Онлайн-меню отключено',
    offTitle: 'Отключить онлайн-меню?',
    offText: 'Ссылка перестанет открываться у гостей. Настройки, меню и адрес страницы сохранятся — приложение можно подключить снова.',
  },
  queue: {
    name: 'Табло заказов',
    category: 'Зал и обслуживание',
    about: [
      '**Табло заказов** — экран «Готовятся / Готовы» для монитора или ТВ в зале. Гость видит, что его заказ приняли и когда его можно забирать, — и не подходит к кассе с вопросом «скоро ли?».',
      'Подходит для фастфуда, кофеен, фудкортов и самовывоза. Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Работает само', text: 'Заказ попадает на табло, как только его отправили на кухню, переходит в «Готовы», когда кухня и бар всё приготовили, и исчезает, когда заказ забрали, подали или оплатили.' },
      { title: 'Нужен только браузер', text: 'Табло открывается по короткой ссылке на любом мониторе, ТВ или планшете. Вход и установка приложений не нужны.' },
      { title: 'Номера столов или заказов', text: 'Покажите номера столов, если гости сидят в зале, или номера заказов из чека — для самовывоза.' },
      { title: 'Голосовое объявление', text: 'Табло может объявить готовый заказ голосом: «Заказ номер 12 готов».' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить» — это бесплатно. В боковом меню появится раздел «Табло заказов», а табло получит свою ссылку.' },
      { title: 'Выберите, что показывать', text: 'Номера столов или номера заказов — переключается в кабинете приложения в любой момент.' },
      { title: 'Откройте ссылку на мониторе', text: 'Наберите короткий адрес в браузере ТВ или монитора в зале и разверните страницу на весь экран.' },
      { title: 'Включите звук', text: 'Чтобы табло объявляло готовые заказы, нажмите на значок динамика на экране табло.' },
      { title: 'Работайте как обычно', text: 'Официант и кухня ничего не делают дополнительно: табло следит за статусами заказов само.' },
    ],
    connected: 'Табло заказов подключено',
    disconnected: 'Табло заказов отключено',
    offTitle: 'Отключить табло заказов?',
    offText: 'Экран в зале перестанет показывать заказы. Ссылка и настройки сохранятся — приложение можно подключить снова.',
  },
};

/** «**важное**» → жирный текст. */
function rich(text: string): ReactNode[] {
  return text.split('**').map((part, index) => (index % 2 === 1 ? <b key={index}>{part}</b> : part));
}

function Spark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden>
      <path d="M12 3c.6 4.6 4.4 8.4 9 9-4.6.6-8.4 4.4-9 9-.6-4.6-4.4-8.4-9-9 4.6-.6 8.4-4.4 9-9Z" />
    </svg>
  );
}

/**
 * Страница приложения, как в каталоге Poster: значок, кнопка «Открыть» или «Подключить», цена,
 * вкладки «О приложении» и «Инструкция» и рисунок с экраном гостя.
 * Приложения по умолчанию не подключены: их подключает и отключает владелец.
 */
export function AppInfoPage({ app, onBack, onOpen }: {
  app: AppKey;
  onBack: () => void;
  /** Открыть кабинет приложения; justConnected — сразу после подключения. */
  onOpen: (app: AppKey, justConnected?: boolean) => void;
}) {
  const t = useT();
  const copy = COPY[app];
  const editable = useQrEditable();
  const notify = useQrNotify();
  const onlineStatus = useOnlineMenuStatus(app === 'online');
  const qrStatus = useQrMenuStatus(app === 'qr');
  const queueStatus = useQueueDisplayStatus(app === 'queue');
  const online = useOnlineMenuMutations();
  const qr = useQrMenuMutations();
  const queue = useQueueDisplayMutations();
  const status = app === 'qr' ? qrStatus : app === 'online' ? onlineStatus : queueStatus;
  const { connect, disconnect } = app === 'qr' ? qr : app === 'online' ? online : queue;
  const [tab, setTab] = useState<'about' | 'guide'>('about');
  const [confirmOff, setConfirmOff] = useState(false);

  const connected = !!status.data?.connected;
  const pending = status.isPending;
  const onlineLink = app === 'online' && connected ? onlineMenuLink(onlineStatus.data?.slug) : null;
  const queueLink = app === 'queue' && connected ? queueDisplayLink(queueStatus.data?.code) : null;
  const link = onlineLink ? { href: `${onlineLink}?preview=1`, text: onlineLink } : queueLink ? { href: queueLink, text: queueLink } : null;

  function connectApp() {
    connect.mutate(undefined, {
      onSuccess: () => {
        notify.success(t(copy.connected));
        onOpen(app, true);
      },
      onError: notify.error,
    });
  }

  function disconnectApp() {
    disconnect.mutate(undefined, {
      onSuccess: () => {
        setConfirmOff(false);
        notify.success(t(copy.disconnected));
      },
      onError: notify.error,
    });
  }

  return (
    <div className="app-info">
      <WorkspaceHeaderTitle>
        <div className="app-info-head">
          <button type="button" aria-label={t('Назад ко всем приложениям')} title={t('Все приложения')} onClick={onBack}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m15 5-7 7 7 7" />
            </svg>
          </button>
          <h1>{t(copy.name)}</h1>
        </div>
      </WorkspaceHeaderTitle>

      <aside className="app-info-side">
        <div className="app-info-icon"><AppIcon app={app} size={132} /></div>
        {connected ? (
          <button type="button" className="btn-primary btn-md app-info-main" onClick={() => onOpen(app)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
            </svg>
            {t('Открыть')}
          </button>
        ) : (
          <button type="button" className="btn-primary btn-md app-info-main" disabled={pending || !editable || connect.isPending} onClick={connectApp}>
            {t(connect.isPending ? 'Подключаем…' : 'Подключить')}
          </button>
        )}
        {connected && editable && (
          <button type="button" className="app-info-off" onClick={() => setConfirmOff(true)}>{t('Отключить')}</button>
        )}
        {!connected && !pending && !editable && (
          <p className="app-info-note">{t('Подключить приложение может сотрудник с правом изменять раздел «Меню».')}</p>
        )}

        <p className="app-info-price">{t('Бесплатно')}</p>
        <dl className="app-info-meta">
          <dt>{t('Категория')}</dt>
          <dd>{t(copy.category)}</dd>
          <dt>{t('Разработчик')}</dt>
          <dd>EDU POS</dd>
          {link && (
            <>
              <dt>{t('Ссылка')}</dt>
              <dd><a href={link.href} target="_blank" rel="noopener noreferrer">{link.text.replace(/^https?:\/\//, '')}</a></dd>
            </>
          )}
        </dl>
      </aside>

      <div className="app-info-main-col">
        <section className="app-info-card">
          <div className="app-info-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'about'} onClick={() => setTab('about')}>{t('О приложении')}</button>
            <button type="button" role="tab" aria-selected={tab === 'guide'} onClick={() => setTab('guide')}>{t('Инструкция')}</button>
          </div>
          {tab === 'about' ? (
            <div className="app-info-text" role="tabpanel">
              {copy.about.map((paragraph) => <p key={paragraph}>{rich(t(paragraph))}</p>)}
              {copy.features.map((feature) => (
                <div key={feature.title}>
                  <h2><Spark />{t(feature.title)}</h2>
                  <p>{t(feature.text)}</p>
                </div>
              ))}
            </div>
          ) : (
            <ol className="app-info-steps" role="tabpanel">
              {copy.steps.map((step, index) => (
                <li key={step.title}>
                  <span aria-hidden>{index + 1}</span>
                  <div>
                    <h2>{t(step.title)}</h2>
                    <p>{t(step.text)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="app-info-card">
          <h2 className="app-info-card-title">{t('Как это выглядит')}</h2>
          <div className={`app-info-shot app-info-shot--${app}`}>
            {app === 'qr' ? <QrMenuArt /> : app === 'online' ? <OnlineMenuArt /> : <QueueBoardArt />}
          </div>
        </section>
      </div>

      {confirmOff && (
        <Modal
          open
          onClose={() => setConfirmOff(false)}
          title={t(copy.offTitle)}
          manageFocus
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary btn-md" onClick={() => setConfirmOff(false)}>{t('Отмена')}</button>
              <button type="button" className="btn-danger btn-md" disabled={disconnect.isPending} onClick={disconnectApp}>
                {t(disconnect.isPending ? 'Отключаем…' : 'Отключить')}
              </button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-text-secondary">
            {t(copy.offText)}
          </p>
        </Modal>
      )}
    </div>
  );
}
