import React from 'react';
import { AppState, BackHandler, Linking, Platform, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { BrandLogo } from '@/components/BrandLogo';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useLaunchSplashVisible } from '@/features/splash/SplashHold';
import { colors, fontSize, spacing } from '@/theme';
import { useAppUpdatePrefs } from './store';
import { androidPackage, currentAppVersion, updateState, type AppRelease } from './version';

const RECHECK_MS = 5 * 60 * 1000;
const storeName = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

async function openStore(release: AppRelease) {
  if (Platform.OS === 'android') {
    // Приложение Play открывает страницу сразу с кнопкой «Обновить»; без него — сайт Play.
    try { await Linking.openURL(`market://details?id=${androidPackage}`); return; } catch { /* Play не установлен */ }
  }
  await Linking.openURL(release.storeUrl).catch(() => undefined);
}

/**
 * Спрашивает сервер о версиях в сторах при запуске и при возвращении в приложение.
 * Ниже последней — шторка «Доступна новая версия» (можно отложить до следующей версии).
 * Ниже минимальной — экран обновления поверх всего, без возможности закрыть.
 */
export function AppUpdateGate() {
  const launching = useLaunchSplashVisible();
  const [release, setRelease] = React.useState<AppRelease | null>(null);
  const [hiddenThisSession, setHiddenThisSession] = React.useState<string | null>(null);
  const dismissedVersion = useAppUpdatePrefs((state) => state.dismissedVersion);
  const dismiss = useAppUpdatePrefs((state) => state.dismiss);
  const checkedAt = React.useRef(0);

  const check = React.useCallback(async () => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
    checkedAt.current = Date.now();
    try {
      const { data } = await api.get<AppRelease>('/app/version', { params: { platform: Platform.OS }, timeout: 10_000 });
      setRelease(data);
    } catch {
      // Нет сети или старый сервер без проверки версий — молча работаем дальше.
    }
  }, []);

  React.useEffect(() => {
    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - checkedAt.current > RECHECK_MS) void check();
    });
    return () => subscription.remove();
  }, [check]);

  const state = updateState(release);
  const required = state.kind === 'required';

  React.useEffect(() => {
    if (!required || Platform.OS !== 'android') return;
    // Кнопка «Назад» не закрывает экран обновления.
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => back.remove();
  }, [required]);

  if (launching || state.kind === 'none') return null;
  if (state.kind === 'required') return <RequiredUpdate release={state.release} version={state.version} onUpdate={() => void openStore(state.release)} />;
  if (dismissedVersion === state.version || hiddenThisSession === state.version) return null;
  return <BottomSheet visible title="Доступна новая версия" onClose={() => dismiss(state.version)}
    footer={<View style={styles.row}>
      <View style={styles.cell}><Button title="Позже" variant="secondary" onPress={() => dismiss(state.version)} /></View>
      <View style={styles.cell}><Button title="Обновить" onPress={() => { setHiddenThisSession(state.version); void openStore(state.release); }} /></View>
    </View>}>
    <SheetScrollView contentContainerStyle={styles.body}>
      <Versions version={state.version} />
      <Text style={styles.text} translate>{Platform.OS === 'ios'
        ? 'Обновите приложение в App Store, чтобы получить исправления и новые возможности.'
        : 'Обновите приложение в Google Play, чтобы получить исправления и новые возможности.'}</Text>
      <Notes notes={state.release.notes} />
    </SheetScrollView>
  </BottomSheet>;
}

function RequiredUpdate({ release, version, onUpdate }: { release: AppRelease; version: string; onUpdate: () => void }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.required, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg }]}
    accessibilityViewIsModal>
    <View style={styles.requiredBody}>
      <BrandLogo />
      <Text style={styles.requiredTitle} accessibilityRole="header" translate>Нужно обновить приложение</Text>
      <Text style={[styles.text, styles.center]} translate>{Platform.OS === 'ios'
        ? 'Эта версия больше не поддерживается. Обновите приложение в App Store, чтобы продолжить работу.'
        : 'Эта версия больше не поддерживается. Обновите приложение в Google Play, чтобы продолжить работу.'}</Text>
      <Versions version={version} centered />
      <Notes notes={release.notes} />
    </View>
    <Button title={`Обновить в ${storeName}`} accessibilityLabel="Обновить" onPress={onUpdate} />
  </View>;
}

function Versions({ version, centered }: { version: string; centered?: boolean }) {
  return <View style={[styles.versions, centered && styles.versionsCentered]}>
    <Text style={styles.version}><Text style={styles.versionLabel} translate>Новая версия</Text>{`: ${version}`}</Text>
    <Text style={styles.version}><Text style={styles.versionLabel} translate>У вас</Text>{`: ${currentAppVersion}`}</Text>
  </View>;
}

function Notes({ notes }: { notes: string | null }) {
  if (!notes?.trim()) return null;
  return <View style={styles.notes}>
    <Text style={styles.notesTitle} translate>Что нового</Text>
    <Text style={styles.text}>{notes.trim()}</Text>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  cell: { flex: 1 },
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  text: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  center: { textAlign: 'center' },
  versions: { gap: 2 },
  versionsCentered: { alignItems: 'center' },
  version: { fontSize: fontSize.sm, color: colors.textPrimary, fontWeight: '600' },
  versionLabel: { fontWeight: '400', color: colors.textMuted },
  notes: { gap: spacing.xs, borderRadius: 12, padding: spacing.md, backgroundColor: colors.background },
  notesTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  required: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, elevation: 1000, justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, backgroundColor: colors.card,
  },
  requiredBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  requiredTitle: { fontSize: fontSize.xl, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
});
