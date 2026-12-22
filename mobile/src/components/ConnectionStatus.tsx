import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/typography';
import { colors, fontSize, spacing } from '@/theme';
import { useThemeColors } from '@/theme/runtime';
import { useConnectionStatus } from '@/services/socket';

/** Индикатор соединения — как PWA ConnectionStatus: только точка, «Онлайн/Нет соединения» для экранного диктора. */
export function ConnectionStatus({ compact = true }: { compact?: boolean }) {
  const online = useConnectionStatus();
  return <ConnectionBadge online={online} compact={compact} />;
}

export function ConnectionBadge({ online, compact = false }: { online: boolean; compact?: boolean }) {
  const palette = useThemeColors();
  return (
    <View style={styles.row} accessible accessibilityRole="text" accessibilityLabel={online ? 'Онлайн' : 'Нет соединения'}>
      <View style={[styles.dot, { backgroundColor: online ? palette.success : palette.danger }]} />
      {!compact ? (
        <Text style={[styles.text, { color: online ? colors.textSecondary : colors.danger }]} translate>
          {online ? 'Онлайн' : 'Нет соединения'}
        </Text>
      ) : null}
    </View>
  );
}

/** Баннер при потере соединения (ТЗ §9, PWA OfflineBanner). `inFlow` — своей строкой, а не поверх шапки. */
export function OfflineBanner({ inFlow = false }: { inFlow?: boolean } = {}) {
  const online = useConnectionStatus();
  const { top } = useSafeAreaInsets();
  return online ? null : <OfflineNotice style={inFlow ? undefined : { ...styles.floating, top }} />;
}

export function OfflineNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[styles.banner, style]} accessibilityLiveRegion="polite">
      <Text style={styles.bannerText} translate>Нет соединения с сервером. Переподключаемся…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { fontSize: fontSize.sm },
  banner: {
    backgroundColor: colors.danger,
    paddingVertical: 8,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  floating: {
    position: 'absolute', left: 0, right: 0, zIndex: 70, elevation: 8,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  bannerText: { color: colors.white, fontSize: fontSize.sm, fontWeight: '500', textAlign: 'center' },
});
