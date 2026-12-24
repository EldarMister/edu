import { useEffect, useState } from 'react';
import { Toggle } from '@/components/Toggle';
import { SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppInfoPage } from './AppInfoPage';
import type { AppKey } from './AppsPage';
import {
  ATLAS_NAV, atlasHoursLines, downloadAtlasMenu, useAtlasMutations, useAtlasRestaurant, useAtlasStatus,
  type AtlasMenuStats, type AtlasRestaurant, type AtlasStatus, type AtlasView,
} from './atlas-api';
import { AtlasAnalytics } from './AtlasAnalytics';
import { AtlasOrders } from './AtlasOrders';
import '../qr/qr-admin.css';
import './atlas.css';

const when = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : null);

/** Вкладки кабинета, доступные сотруднику: заказы — по праву «Заказы», остальное — по праву «Меню». */
export function atlasTabs(canMenu: boolean, canOrders: boolean) {
  return ATLAS_NAV.filter(({ key }) => (key === 'orders' ? canOrders : canMenu));
}

/**
 * Приложение «Atlas»: доставка еды. Меню и наличие блюд транслируются из EDU POS в Atlas,
 * заказы доставки приходят сюда, уходят на кухню, а готовность возвращается в Atlas — к курьеру.
 * Пока приложение не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function AtlasSection({ view, onView, onApps, onOpenApp, onInfo }: {
  view: AtlasView;
  onView: (view: AtlasView) => void;
  onApps: () => void;
  onOpenApp: (app: AppKey, justConnected?: boolean) => void;
  /** Страница «О приложении» — там же приложение отключают. */
  onInfo: () => void;
}) {
  const t = useT();
  const { canSection } = usePermissions();
  const canMenu = canSection('menu');
  const tabs = atlasTabs(canMenu, canSection('orders'));
  const status = useAtlasStatus();
  if (status.data && !status.data.connected) {
    return canMenu
      ? <AppInfoPage app="atlas" onBack={onApps} onOpen={onOpenApp} />
      : <p className="qr-empty"><b>{t('Atlas не подключён')}</b>{t('Подключить приложение может сотрудник с доступом к разделу «Меню».')}</p>;
  }
  const current = tabs.find((tab) => tab.key === view)?.key ?? tabs[0]?.key;

  return (
    <div className="qr-admin atlas">
      <WorkspaceHeaderTitle>
        <div className="qr-head">
          <h1>Atlas</h1>
          <nav className="qr-tabs" aria-label={t('Разделы приложения Atlas')}>
            {tabs.map((tab) => (
              <button key={tab.key} type="button" aria-current={tab.key === current ? 'page' : undefined} onClick={() => onView(tab.key)}>
                {t(tab.label)}
                {tab.key === 'orders' && !!status.data?.newOrders && <span className="atlas-tab-badge">{status.data.newOrders}</span>}
              </button>
            ))}
          </nav>
        </div>
      </WorkspaceHeaderTitle>
      <SettingsGate query={status}>
        {() => (
          <>
            {current === 'orders' && status.data && <AtlasOrders status={status.data} />}
            {current === 'menu' && status.data && <AtlasMenu status={status.data} />}
            {current === 'analytics' && <AtlasAnalytics />}
            {current === 'settings' && status.data && <AtlasSettings status={status.data} onInfo={onInfo} />}
          </>
        )}
      </SettingsGate>
    </div>
  );
}

const MENU_STATS: { key: keyof Omit<AtlasMenuStats, 'warnings'>; label: string }[] = [
  { key: 'dishes', label: 'Блюд' },
  { key: 'categories', label: 'Категорий' },
  { key: 'variants', label: 'Порций и вариантов' },
  { key: 'modifiers', label: 'Модификаторов' },
  { key: 'photos', label: 'С фото' },
  { key: 'discounts', label: 'Со скидкой' },
  { key: 'unavailable', label: 'Сейчас недоступны' },
];

/** «Меню»: что и когда ушло в Atlas. Меню транслируется само; здесь — состояние, повтор и выгрузка файлом. */
function AtlasMenu({ status }: { status: AtlasStatus }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('menu');
  const notify = useQrNotify();
  const { syncMenu } = useAtlasMutations();
  const [exporting, setExporting] = useState(false);
  const menu = status.menu;
  const stats = menu?.stats ?? null;
  const warnings = stats?.warnings ?? [];

  function exportMenu() {
    setExporting(true);
    downloadAtlasMenu().then(
      () => notify.success(t('Меню сохранено в файл')),
      notify.error,
    ).finally(() => setExporting(false));
  }

  return (
    <div className="settings-page settings-page--general">
      <SettingsSection
        title="Трансляция меню"
        intro={t('Меню в Atlas ведётся из EDU POS. Категории, блюда, цены, порции, модификаторы и фото отправляются в Atlas сами — через несколько секунд после изменения. Менять меню в кабинете кафе Atlas, пока приложение подключено, нельзя.')}
      >
        <SettingsRow label="Состояние">
          {menu?.error ? (
            <p className="atlas-state" data-tone="danger" role="alert">{t('Меню не отправлено')}: {menu.error}</p>
          ) : menu?.syncedAt ? (
            <p className="atlas-state" data-tone="success">{t('Меню в Atlas совпадает с EDU POS')}</p>
          ) : (
            <p className="atlas-state">{t('Меню ещё не отправлялось')}</p>
          )}
          {menu?.syncedAt && <p className="settings-hint">{t('Последняя отправка')}: {when(menu.syncedAt)}</p>}
        </SettingsRow>
        {stats && (
          <SettingsRow label="Отправлено в Atlas">
            <dl className="atlas-stats">
              {MENU_STATS.map(({ key, label }) => (
                <div key={key}><dt>{t(label)}</dt><dd>{(stats[key] ?? 0).toLocaleString('ru-RU')}</dd></div>
              ))}
            </dl>
          </SettingsRow>
        )}
        {warnings.length > 0 && (
          <SettingsRow label="Замечания" hint={t('Эти блюда ушли в Atlas не полностью или не ушли. Исправьте их в разделе «Меню» — трансляция повторится сама.')}>
            <ul className="atlas-warnings">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          </SettingsRow>
        )}
        <SettingsRow>
          <div className="flex flex-wrap gap-2">
            <button
              type="button" className="btn-primary btn-md" disabled={!editable || syncMenu.isPending}
              onClick={() => syncMenu.mutate(undefined, { onSuccess: () => notify.success(t('Меню отправлено в Atlas')), onError: notify.error })}
            >
              {t(syncMenu.isPending ? 'Отправляем…' : 'Отправить меню сейчас')}
            </button>
            <button type="button" className="btn-secondary btn-md" disabled={exporting} onClick={exportMenu}>
              {t(exporting ? 'Готовим файл…' : 'Скачать меню файлом')}
            </button>
          </div>
          <p className="settings-hint">{t('Файл — то же меню в формате импорта Atlas (JSON). Он пригодится, чтобы перенести меню вручную.')}</p>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Наличие блюд"
        intro={t('Блюдо показывается в Atlas как недоступное, когда оно в стоп-листе EDU POS или закончилось на складе. Когда блюдо возвращается в продажу, оно снова доступно в Atlas. Обычно это занимает несколько секунд.')}
      >
        {null}
      </SettingsSection>

      <SettingsSection
        title="Цены и видимость в Atlas"
        intro={t('В EDU POS для этих заказов заведён источник «Atlas». В карточке блюда, в блоке «Настройки цен и отображение для заведений», для него можно задать отдельную цену или скрыть блюдо из Atlas. Скидка на блюдо передаётся уже в цене: клиент видит старую и новую цену.')}
      >
        {null}
      </SettingsSection>
    </div>
  );
}

/** Что кафе принимает в Atlas. Прежний сервер Atlas способов не присылает: наличные и QR, если он загружен. */
function paymentsLabel(restaurant: AtlasRestaurant, t: (text: string) => string) {
  const { cash, qr } = restaurant.payments ?? { cash: true, qr: restaurant.paymentQr };
  if (cash && qr) return t('Наличные и перевод по QR');
  if (qr) return t('Только перевод по QR');
  return t(restaurant.paymentQr ? 'Только наличные, перевод по QR выключен' : 'Только наличные, QR-код не загружен');
}

const DISPATCH_LABEL: Record<string, string> = {
  MANUAL: 'Вручную — кнопкой «Вызвать курьера Atlas» в заказе',
  ON_READY: 'Автоматически, когда заказ готов',
  BEFORE_READY: 'Автоматически, заранее — чтобы курьер приехал к готовности',
};

/** «Настройки»: с каким кафе Atlas связаны, автоприём и время приготовления по умолчанию. */
function AtlasSettings({ status, onInfo }: { status: AtlasStatus; onInfo: () => void }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('menu');
  const notify = useQrNotify();
  const restaurant = useAtlasRestaurant();
  const { settings, takeProfile } = useAtlasMutations();
  const saved = status.defaultPrepMinutes ?? 20;
  const [prep, setPrep] = useState(String(saved));
  useEffect(() => setPrep(String(saved)), [saved]);
  const prepValue = Number(prep);
  const prepValid = Number.isInteger(prepValue) && prepValue >= 1 && prepValue <= 240;

  return (
    <div className="settings-page settings-page--general">
      <SettingsSection title="Связь с Atlas">
        <SettingsRow label="Кафе в Atlas" hint={restaurant.data?.address || undefined}>
          <p className="atlas-state">{restaurant.data?.name ?? status.restaurant?.name}</p>
        </SettingsRow>
        <SettingsRow label="Данные кафе" hint={t('Название, логотип, адрес и телефон Atlas берёт из общих настроек, пока в нём не указаны свои. Кнопка заменит и свои.')}>
          <button
            type="button" className="btn-secondary btn-md" disabled={!editable || takeProfile.isPending}
            onClick={() => takeProfile.mutate(undefined, { onSuccess: () => notify.success(t('Данные кафе в Atlas обновлены')), onError: notify.error })}
          >
            {t(takeProfile.isPending ? 'Отправляем…' : 'Взять из общих настроек')}
          </button>
        </SettingsRow>
        <SettingsRow label="Ключ" hint={t('Ключ хранится в зашифрованном виде. Чтобы сменить кафе или ключ, отключите приложение и подключите заново.')}>
          <p className="atlas-state font-mono">{status.keyPrefix}…</p>
        </SettingsRow>
        {status.connectedAt && (
          <SettingsRow label="Подключено">
            <p className="atlas-state">{when(status.connectedAt)}</p>
          </SettingsRow>
        )}
        {restaurant.isError && (
          <SettingsRow label="Состояние">
            <p className="atlas-state" data-tone="danger" role="alert">{t('Atlas сейчас не отвечает. Заказы и меню обновятся, когда связь восстановится.')}</p>
          </SettingsRow>
        )}
      </SettingsSection>

      <SettingsSection title="Приём заказов">
        <SettingsRow
          label="Автоприём" toggle
          hint={t('Новые заказы принимаются сами и сразу уходят на кухню. Заказы с переводом по QR всё равно ждут, пока менеджер подтвердит оплату.')}
        >
          <Toggle
            checked={!!status.autoAccept}
            disabled={!editable || settings.isPending}
            ariaLabel={t('Автоприём')}
            onChange={(autoAccept) => settings.mutate({ autoAccept }, {
              onSuccess: () => notify.success(t(autoAccept ? 'Автоприём включён' : 'Автоприём выключен')),
              onError: notify.error,
            })}
          />
        </SettingsRow>
        <SettingsRow label="Время приготовления, мин" hint={t('Подставляется при приёме заказа и используется при автоприёме. От 1 до 240 минут.')}>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input" style={{ maxWidth: 120 }} inputMode="numeric" value={prep} disabled={!editable}
              aria-invalid={!prepValid} onChange={(event) => setPrep(event.target.value.replace(/\D/g, '').slice(0, 3))}
            />
            <button
              type="button" className="btn-primary btn-md" disabled={!editable || !prepValid || prepValue === saved || settings.isPending}
              onClick={() => settings.mutate({ defaultPrepMinutes: prepValue }, { onSuccess: () => notify.success(t('Время приготовления сохранено')), onError: notify.error })}
            >
              {t('Сохранить')}
            </button>
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Курьер">
        <SettingsRow label="Вызов курьера Atlas" hint={t('Меняется в кабинете кафе Atlas: «Настройки» → «Доставка».')}>
          <p className="atlas-state">{restaurant.data ? t(DISPATCH_LABEL[restaurant.data.courierDispatch] ?? restaurant.data.courierDispatch) : '—'}</p>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Время работы">
        <SettingsRow label="Время работы в Atlas" hint={t('Вне этого времени кафе в Atlas закрыто и заказы не приходят. Меняется в кабинете кафе Atlas: «Настройки» → «Время работы».')}>
          <p className="atlas-state">
            {!restaurant.data ? '—' : !restaurant.data.hours?.days ? t('Заказы принимаются в любое время')
              : atlasHoursLines(restaurant.data.hours.days, t).map((line) => <span key={line} className="block">{line}</span>)}
          </p>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Оплата">
        <SettingsRow label="Способы оплаты в Atlas" hint={t('Меняются в кабинете кафе Atlas: «Настройки» → «Оплата».')}>
          <p className="atlas-state">{restaurant.data ? paymentsLabel(restaurant.data, t) : '—'}</p>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Отключение"
        intro={t('Отключить приложение можно на его странице. История заказов и аналитика сохранятся.')}
      >
        <SettingsRow>
          <button type="button" className="btn-secondary btn-md" onClick={onInfo}>{t('Открыть страницу приложения')}</button>
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}
