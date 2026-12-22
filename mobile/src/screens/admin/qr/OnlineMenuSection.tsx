// Port of PWA features/admin/pages/qr/OnlineMenuSection.tsx.
import React from 'react';
import { View } from '@/components/themed';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import {
  MenuChannelProvider, ONLINE_NAV, onlineMenuLink, useOnlineMenuStatus, type AppKey, type OnlineAdminView,
} from '@/services/api/qrMenu';
import { AppInfoPage } from '../apps/AppInfoPage';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { OnlineLinkPage } from './OnlineLinkPage';
import { QrDesignPage } from './QrDesignPage';
import { QrMenuContentPage } from './QrMenuContentPage';
import { qrSectionStyles as styles } from './QrMenuSection';
import { QrSettingsPage } from './QrSettingsPage';
import { QrStatsPage } from './QrStatsPage';
import { AppTabs, HeaderOpenLink } from './qrUi';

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
    <View style={styles.page}>
      <WorkspaceHeaderTitle title={t('Онлайн-меню')} />
      {link ? <HeaderOpenLink label="Моё меню" href={`${link}?preview=1`} /> : null}
      <AppTabs label="Разделы онлайн-меню" value={view} onChange={onView} items={ONLINE_NAV} />
      <View style={styles.body}>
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
      </View>
    </View>
  );
}
