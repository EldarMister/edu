import { useT } from '@/lib/i18n';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { AppInfoPage } from '../apps/AppInfoPage';
import type { AppKey } from '../apps/AppsPage';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { firstMenuLink, QR_NAV, useQrCodeTables, useQrMenuStatus, type QrAdminView } from './api';
import { QrCodesPage } from './QrCodesPage';
import { QrDesignPage } from './QrDesignPage';
import { QrMenuContentPage } from './QrMenuContentPage';
import { QrReviewsPage } from './QrReviewsPage';
import { QrSettingsPage } from './QrSettingsPage';
import { QrStatsPage } from './QrStatsPage';
import './qr-admin.css';

/**
 * Приложение «QR-меню»: шесть вкладок в шапке и ссылка «Моё меню», как в Poster QR.
 * Пока приложение не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function QrMenuSection({ view, onView, onApps, onOpenApp }: {
  view: QrAdminView;
  onView: (view: QrAdminView) => void;
  onApps: () => void;
  onOpenApp: (app: AppKey, justConnected?: boolean) => void;
}) {
  const t = useT();
  const status = useQrMenuStatus();
  const tables = useQrCodeTables();
  if (status.data && !status.data.connected) return <AppInfoPage app="qr" onBack={onApps} onOpen={onOpenApp} />;

  const menuLink = firstMenuLink(tables.data);
  return (
    <div className="qr-admin">
      <WorkspaceHeaderTitle>
        <div className="qr-head">
          <h1>{t('QR-меню')}</h1>
          <nav className="qr-tabs" aria-label={t('Разделы QR-меню')}>
            {QR_NAV.map((tab) => (
              <button key={tab.key} type="button" aria-current={tab.key === view ? 'page' : undefined} onClick={() => onView(tab.key)}>
                {t(tab.label)}
              </button>
            ))}
          </nav>
        </div>
      </WorkspaceHeaderTitle>
      {menuLink && (
        <WorkspaceHeaderActions>
          <a className="qr-my-menu" href={`${menuLink}?preview=1`} target="_blank" rel="noopener noreferrer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
            </svg>
            {t('Моё меню')}
          </a>
        </WorkspaceHeaderActions>
      )}
      <SettingsGate query={status}>
        {() => (
          <>
            {view === 'stats' && <QrStatsPage />}
            {view === 'menu' && <QrMenuContentPage />}
            {view === 'design' && <QrDesignPage />}
            {view === 'codes' && <QrCodesPage />}
            {view === 'reviews' && <QrReviewsPage />}
            {view === 'settings' && <QrSettingsPage />}
          </>
        )}
      </SettingsGate>
    </div>
  );
}
