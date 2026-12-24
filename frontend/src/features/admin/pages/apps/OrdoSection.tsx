import { Link } from 'react-router-dom';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { MenuChannelProvider } from '../qr/api';
import { QrMenuContentPage } from '../qr/QrMenuContentPage';
import { QrStatsPage } from '../qr/QrStatsPage';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppInfoPage } from './AppInfoPage';
import type { AppKey } from './AppsPage';
import { ORDO_NAV, useOrdoCabinet, useOrdoStatus, type OrdoAdminView } from './ordo-api';
import { OrdoDesignPage } from './OrdoDesignPage';
import { OrdoSettingsPage } from './OrdoSettingsPage';
import '../qr/qr-admin.css';
import './ordo.css';

/**
 * Приложение «ordo +»: вкладки в шапке, как у QR-меню, — что показывать гостю в приложении и кто туда заходит. Сами клиенты
 * и условия программы — в «Маркетинге». Пока приложение не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function OrdoSection({ view, onView, onApps, onOpenApp }: {
  view: OrdoAdminView;
  onView: (view: OrdoAdminView) => void;
  onApps: () => void;
  onOpenApp: (app: AppKey, justConnected?: boolean) => void;
}) {
  const t = useT();
  const status = useOrdoStatus();
  if (status.data && !status.data.connected) return <AppInfoPage app="ordo" onBack={onApps} onOpen={onOpenApp} />;
  return (
    <div className="qr-admin">
      <WorkspaceHeaderTitle>
        <div className="qr-head">
          <h1>ordo +</h1>
          <nav className="qr-tabs" aria-label={t('Разделы ordo +')}>
            {ORDO_NAV.map((tab) => (
              <button key={tab.key} type="button" aria-current={tab.key === view ? 'page' : undefined} onClick={() => onView(tab.key)}>
                {t(tab.label)}
              </button>
            ))}
          </nav>
        </div>
      </WorkspaceHeaderTitle>
      <WorkspaceHeaderActions>
        <Link className="qr-my-menu" to="?section=apps&view=all&app=ordo">{t('О приложении')}</Link>
      </WorkspaceHeaderActions>
      <SettingsGate query={status}>
        {() => (
          <MenuChannelProvider value="ordo">
            {view === 'stats' && <><QrStatsPage /><Totals /></>}
            {view === 'menu' && <QrMenuContentPage />}
            {view === 'design' && <OrdoDesignPage />}
            {view === 'settings' && <OrdoSettingsPage />}
          </MenuChannelProvider>
        )}
      </SettingsGate>
    </div>
  );
}

/** Программа лояльности за всё время — под посещениями страницы. */
function Totals() {
  const t = useT();
  const totals = useOrdoCabinet().data?.totals;
  if (!totals) return null;
  const tiles = [
    [t('Клиентов'), totals.clients.toLocaleString('ru-RU')],
    [t('Из приложения'), totals.fromApp.toLocaleString('ru-RU')],
    [t('Начислено бонусов'), money(totals.earned)],
    [t('Оплачено бонусами'), money(totals.spent)],
    [t('На руках у клиентов'), money(totals.balance)],
  ];
  return (
    <section className="ordo-totals">
      <h2>{t('Программа лояльности за всё время')}</h2>
      <div className="qr-tiles">
        {tiles.map(([label, value]) => (
          <div key={label} className="qr-tile"><div className="qr-tile-label">{label}</div><div className="qr-tile-value">{value}</div></div>
        ))}
      </div>
    </section>
  );
}
