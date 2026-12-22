// The frame of a guest page: colours, language, the heading font and the status bar of the guest's own theme.
import React from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/typography';
import { useLaunchSplashVisible } from '@/features/splash/SplashHold';
import { ThemeScope } from '@/theme';
import { menuDesign, type QrMenu } from '@/services/api/qr';
import { QrLookProvider, useQr, type QrTheme } from './theme';
import { CafeLogo, FRAME, SoftButton } from './ui';

export function QrPage({ theme, menu, children }: { theme: QrTheme; menu?: QrMenu; children: React.ReactNode }) {
  // A failed font leaves the system one: the menu still opens.
  const [loaded, failed] = useFonts({ 'QR Display': require('../../../../assets/fonts/Oswald-Bold.ttf') });
  const design = menu ? menuDesign(menu) : null;
  return <ThemeScope mode="light"><QrLookProvider theme={theme} accent={design?.accentColor} language={design?.language}>
    <Frame>{menu && !loaded && !failed ? <QrLoading /> : children}</Frame>
  </QrLookProvider></ThemeScope>;
}

function Frame({ children }: { children: React.ReactNode }) {
  const { c, theme } = useQr();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const launching = useLaunchSplashVisible();
  return <View style={[styles.flex, { paddingTop: insets.top, backgroundColor: c.surface }]}>
    {focused ? <StatusBar animated barStyle={launching || theme === 'dark' ? 'light-content' : 'dark-content'} /> : null}
    <View style={styles.frame}>{children}</View>
  </View>;
}

export function QrLoading() {
  const { c } = useQr();
  return <View style={styles.center}><ActivityIndicator size="large" color={c.muted} /></View>;
}

/** Меню нет или оно не открылось. «Повторить» есть только в приложении: страницу здесь не перезагрузить. */
export function QrNotFound({ title, hint, onRetry }: { title: string; hint: string; onRetry: () => void }) {
  const { t, c } = useQr();
  return <View style={styles.center}>
    <CafeLogo src={null} size={56} />
    <Text style={[styles.title, { color: c.ink }]}>{t(title)}</Text>
    <Text style={[styles.hint, { color: c.muted }]}>{t(hint)}</Text>
    <SoftButton title={t('Повторить')} onPress={onRetry} style={styles.retry} />
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  frame: { flex: 1, width: '100%', maxWidth: FRAME, alignSelf: 'center', overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32 },
  title: { fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  retry: { minHeight: 44, paddingHorizontal: 20 },
});
