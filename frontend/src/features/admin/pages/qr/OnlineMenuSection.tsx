import { useT } from '@/lib/i18n';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { AppInfoPage } from '../apps/AppInfoPage';
import type { AppKey } from '../apps/AppsPage';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { MenuChannelProvider, ONLINE_NAV, onlineMenuLink, useOnlineMenuStatus, type OnlineAdminView } from './api';
import { OnlineLinkPage } from './OnlineLinkPage';
import { QrDesignPage } from './QrDesignPage';
import { QrMenuContentPage } from './QrMenuContentPage';
import { QrSettingsPage } from './QrSettingsPage';
import { QrStatsPage } from './QrStatsPage';
import './qr-admin.css';

/**
 * Приложение «Онлайн-меню»: меню заведения по ссылке для соцсетей. Вкладки — как у QR-меню,
 * но настройки свои (канал online); вместо кодов столов — одна ссылка. Пока приложение
 * не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function OnlineMenuSection({ view, onView, onApps, onOpenApp }: {
  view: OnlineAdminView;
  onView: (view: OnlineAdminView) => void;
  onApps: () => void;
  onOpenApp: (app: AppKey, justConnected?: boolean) => void;
}) {
  const t = useT();
  const status = useOnlineMenuStatus();
  if (status.data && !status.data.connected) return <AppInfoPage app="online" onBack={onApps} onOpen={onOpenApp} />;

  const link = onlineMenuLink(status.data?.slug);
  return (
    <div className="qr-admin">
      <WorkspaceHeaderTitle>
        <div className="qr-head">
          <h1>{t('Онлайн-меню')}</h1>
          <nav className="qr-tabs" aria-label={t('Разделы онлайн-меню')}>
            {ONLINE_NAV.map((tab) => (
              <button key={tab.key} type="button" aria-current={tab.key === view ? 'page' : undefined} onClick={() => onView(tab.key)}>
                {t(tab.label)}
              </button>
            ))}
          </nav>
        </div>
      </WorkspaceHeaderTitle>
      {link && (
        <WorkspaceHeaderActions>
          <a className="qr-my-menu" href={`${link}?preview=1`} target="_blank" rel="noopener noreferrer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
            </svg>
            {t('Моё меню')}
          </a>
        </WorkspaceHeaderActions>
      )}
      <SettingsGate query={status}>
        {() => (
          <MenuChannelProvider value="online">
            {view === 'stats' && <QrStatsPage />}
            {view === 'menu' && <QrMenuContentPage />}
            {view === 'design' && <QrDesignPage />}
            {view === 'link' && status.data && <OnlineLinkPage status={status.data} />}
            {view === 'settings' && <QrSettingsPage />}
          </MenuChannelProvider>
        )}
      </SettingsGate>
    </div>
  );
}
