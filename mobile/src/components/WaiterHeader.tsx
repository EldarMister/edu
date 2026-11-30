import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { AppHeader } from './AppHeader';
import { BrandLogo } from './BrandLogo';
import { ConnectionBadge, OfflineNotice } from './ConnectionStatus';
import { Text } from './typography';
import { colors, fontSize, spacing } from '@/theme';
import { useConnectionStatus } from '@/services/socket';
import { TerminalFunctionsButton } from '@/screens/waiter/TerminalFunctions';

/**
 * Шапка терминала (PWA WaiterApp header): логотип слева; справа «Функции»
 * (не для официантов), индикатор соединения и имя сотрудника на широком экране.
 */
export function WaiterHeader({ functionsOpen = false, onOpenFunctions }: {
  functionsOpen?: boolean;
  onOpenFunctions?: () => void;
}) {
  const user = useAuth((state) => state.user);
  const { effectiveRole } = usePermissions();
  const waiterRole = (effectiveRole ?? user?.role) === 'WAITER';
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
          left={<BrandLogo />}
          right={
            <View style={styles.status}>
              {!waiterRole && onOpenFunctions ? <TerminalFunctionsButton open={functionsOpen} onOpen={onOpenFunctions} /> : null}
              <ConnectionBadge online />
              {width >= 640 && user?.name ? <Text style={styles.name} numberOfLines={1}>{user.name}</Text> : null}
            </View>
          }
        />
      </View>
      {!online && <OfflineNotice style={styles.offlineNotice} />}
    </View>
  );
}

const styles = StyleSheet.create({
  hiddenHeader: { opacity: 0 },
  offlineNotice: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', paddingVertical: 0 },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { maxWidth: 180, fontSize: fontSize.sm, color: colors.textSecondary },
});
