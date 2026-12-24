// Port of PWA features/admin/pages/apps/OrdoSection.tsx: the «ordo +» cabinet of the «Приложения» section.
import React from 'react';
import { StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { money } from '@/utils/format';
import { ORDO_NAV, useOrdoCabinet, useOrdoStatus, type OrdoAdminView } from '@/services/api/ordo';
import { MenuChannelProvider, type AppKey } from '@/services/api/qrMenu';
import { QrMenuContentPage } from '../qr/QrMenuContentPage';
import { qrSectionStyles } from '../qr/QrMenuSection';
import { QrStatsPage } from '../qr/QrStatsPage';
import { AppTabs, HeaderPageLink } from '../qr/qrUi';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppInfoPage } from './AppInfoPage';
import { AutoGrid } from './atlasUi';
import { OrdoDesignPage } from './OrdoDesignPage';
import { OrdoSettingsPage } from './OrdoSettingsPage';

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
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const status = useOrdoStatus();
  if (status.data && !status.data.connected) return <AppInfoPage app="ordo" onBack={onApps} onOpen={onOpenApp} />;
  return (
    <View style={qrSectionStyles.page}>
      <WorkspaceHeaderTitle title="ordo +" />
      <HeaderPageLink label="О приложении"
        onPress={() => confirmEditorNavigation(() => navigation.navigate('Admin', { section: 'apps', view: 'all', app: 'ordo' }))} />
      <AppTabs label="Разделы ordo +" value={view} onChange={onView} items={ORDO_NAV} />
      <View style={qrSectionStyles.body}>
        <SettingsGate query={status}>
          {() => (
            <MenuChannelProvider value="ordo">
              {view === 'stats' && <QrStatsPage><Totals /></QrStatsPage>}
              {view === 'menu' && <QrMenuContentPage />}
              {view === 'design' && <OrdoDesignPage />}
              {view === 'settings' && <OrdoSettingsPage />}
            </MenuChannelProvider>
          )}
        </SettingsGate>
      </View>
    </View>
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
    <View style={styles.totals}>
      <Text accessibilityRole="header" style={styles.title} translate>Программа лояльности за всё время</Text>
      <AutoGrid min={190} gap={12}>
        {tiles.map(([label, value]) => (
          <View key={label} style={styles.tile}>
            <Text style={styles.tileLabel}>{label}</Text>
            <Text style={styles.tileValue}>{value}</Text>
          </View>
        ))}
      </AutoGrid>
    </View>
  );
}

const styles = StyleSheet.create({
  // PWA margin-top 32 less the page's own 16 between blocks.
  totals: { marginTop: 16 },
  title: { marginBottom: 12, color: colors.textPrimary, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  tile: { paddingVertical: 16, paddingHorizontal: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  tileLabel: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  tileValue: { marginTop: 6, color: colors.textPrimary, fontSize: 24, lineHeight: 32, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
