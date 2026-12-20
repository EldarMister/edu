// Port of PWA features/admin/pages/qr/QrMenuSection.tsx.
import React from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { colors, spacing } from '@/theme';
import { firstMenuLink, QR_NAV, useQrCodeTables, useQrMenuStatus, type AppKey, type QrAdminView } from '@/services/api/qrMenu';
import { AppInfoPage } from '../apps/AppInfoPage';
import { WorkspaceTabs } from '../WorkspaceTabs';
import { QrCodesPage } from './QrCodesPage';
import { QrDesignPage } from './QrDesignPage';
import { QrMenuContentPage } from './QrMenuContentPage';
import { QrReviewsPage } from './QrReviewsPage';
import { QrSettingsPage } from './QrSettingsPage';
import { QrStatsPage } from './QrStatsPage';
import { HeaderOpenLink } from './qrUi';

/**
 * Приложение «QR-меню»: шесть вкладок и ссылка «Моё меню», как в Poster QR.
 * Пока приложение не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function QrMenuSection({ view, onView, onApps, onOpenApp }: {
  view: QrAdminView;
  onView: (view: QrAdminView) => void;
  onApps: () => void;
  onOpenApp: (app: AppKey, justConnected?: boolean) => void;
}) {
  const status = useQrMenuStatus();
  const tables = useQrCodeTables();
  if (status.data && !status.data.connected) return <AppInfoPage app="qr" onBack={onApps} onOpen={onOpenApp} />;

  const menuLink = firstMenuLink(tables.data);
  return (
    <View style={styles.page}>
      {menuLink ? <HeaderOpenLink label="Моё меню" href={`${menuLink}?preview=1`} /> : null}
      <View style={styles.tabs}>
        <WorkspaceTabs label="Разделы QR-меню" value={view} onChange={onView} items={QR_NAV.map(({ key, label }) => ({ key, label }))} />
      </View>
      <View style={styles.body}>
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
      </View>
    </View>
  );
}

export const qrSectionStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  tabs: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.card },
  body: { flex: 1 },
});
const styles = qrSectionStyles;
