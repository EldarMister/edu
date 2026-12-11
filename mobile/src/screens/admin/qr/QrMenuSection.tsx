// Port of PWA features/admin/pages/qr/QrMenuSection.tsx.
import React from 'react';
import { Linking, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { colors, spacing, useThemeColor } from '@/theme';
import { firstMenuLink, QR_NAV, useQrCodeTables, type QrAdminView } from '@/services/api/qrMenu';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { WorkspaceTabs } from '../WorkspaceTabs';
import { QrCodesPage } from './QrCodesPage';
import { QrDesignPage } from './QrDesignPage';
import { QrMenuContentPage } from './QrMenuContentPage';
import { QrReviewsPage } from './QrReviewsPage';
import { QrSettingsPage } from './QrSettingsPage';
import { QrStatsPage } from './QrStatsPage';

/** Приложение «QR-меню»: шесть вкладок и ссылка «Моё меню», как в Poster QR. */
export function QrMenuSection({ view, onView }: { view: QrAdminView; onView: (view: QrAdminView) => void }) {
  const map = useThemeColor();
  const tables = useQrCodeTables();
  const menuLink = firstMenuLink(tables.data);
  return (
    <View style={styles.page}>
      {menuLink ? (
        <WorkspaceHeaderActions>
          <FastPressable accessibilityRole="link" style={styles.myMenu}
            onPress={() => { void Linking.openURL(`${menuLink}?preview=1`).catch(() => undefined); }}>
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={map(colors.textSecondary)} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
            </Svg>
            <Text style={styles.myMenuText} translate>Моё меню</Text>
          </FastPressable>
        </WorkspaceHeaderActions>
      ) : null}
      <View style={styles.tabs}>
        <WorkspaceTabs label="Разделы QR-меню" value={view} onChange={onView} items={QR_NAV.map(({ key, label }) => ({ key, label }))} />
      </View>
      <View style={styles.body}>
        {view === 'stats' && <QrStatsPage />}
        {view === 'menu' && <QrMenuContentPage />}
        {view === 'design' && <QrDesignPage />}
        {view === 'codes' && <QrCodesPage />}
        {view === 'reviews' && <QrReviewsPage />}
        {view === 'settings' && <QrSettingsPage />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  tabs: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.card },
  body: { flex: 1 },
  myMenu: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderRadius: 8 },
  myMenuText: { color: colors.textSecondary, fontSize: 15, lineHeight: 20 },
});
