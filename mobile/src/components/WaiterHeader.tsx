import { useAuth } from '@/store/auth';
import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { AppHeader } from './AppHeader';
import { BrandLogo } from './BrandLogo';
import { ConnectionBadge, OfflineNotice } from './ConnectionStatus';
import { WorkspaceLinks } from './WorkspaceLinks';
import { Text } from './typography';
import { colors, fontSize, spacing } from '@/theme';
import { useConnectionStatus } from '@/services/socket';
import { TerminalFunctionsButton } from '@/screens/waiter/TerminalFunctions';
import { TableActionsButton } from '@/screens/waiter/TableActionsButton';

/**
 * Шапка терминала (PWA WaiterApp header): логотип слева; справа «Функции»
 * (не для официантов), карандаш действий со столом на экране столов, индикатор соединения и имя сотрудника на широком экране.
 */
export function WaiterHeader({ functionsOpen = false, onOpenFunctions, navigationTabs, tableActions = false }: {
  functionsOpen?: boolean;
  onOpenFunctions?: () => void;
  /** The phone's tables screen: the table's actions as a pencil beside the connection dot (PWA 8963e2c4). */
  tableActions?: boolean;
  navigationTabs?: React.ReactNode;
}) {
  const user = useAuth((state) => state.user);
  const online = useConnectionStatus();
  const { width } = useWindowDimensions();
  return (
    <View>
      <View
        accessibilityElementsHidden={!online}
        importantForAccessibility={online ? 'auto' : 'no-hide-descendants'}
        style={!online && styles.hiddenHeader}
      >
        <AppHeader
          // PWA WaiterApp header: gap-2 (xl:gap-4), pl-2 sm:pl-4.
          style={{ gap: width >= 1280 ? 16 : 8, paddingLeft: width >= 640 ? 16 : 8 }}
          left={<BrandLogo />}
          center={navigationTabs}
          right={
            <View style={styles.status}>
              {onOpenFunctions ? <TerminalFunctionsButton open={functionsOpen} onOpen={onOpenFunctions} /> : null}
              {tableActions ? <TableActionsButton /> : null}
              {/* PWA ConnectionStatus: a dot only; «Онлайн» is its screen-reader label. */}
              <ConnectionBadge online compact />
              {width >= 640 && user?.name ? <Text style={styles.name} numberOfLines={1}>{user.name}</Text> : null}
            </View>
          }
        />
      </View>
      <WorkspaceLinks />
      {!online && <OfflineNotice style={styles.offlineNotice} />}
    </View>
  );
}

const styles = StyleSheet.create({
  hiddenHeader: { opacity: 0 },
  offlineNotice: { ...StyleSheet.absoluteFill, justifyContent: 'center', paddingVertical: 0 },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { maxWidth: 180, fontSize: fontSize.sm, color: colors.textSecondary },
});
