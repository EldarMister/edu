import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { useAuth } from '@/store/auth';
import { unregisterPushDevice } from '@/services/push';
import { disconnectSocket } from '@/services/socket';
import { colors, spacing } from '@/theme';

/** PWA App.tsx /access-denied: an account without any workspace (homeForUser → '/access-denied'). */
export function StaffScreen() {
  const logout = useAuth((state) => state.logout);
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.title} translate>Доступ не назначен</Text>
      <Text style={styles.text} translate>Владелец должен назначить должность с доступом к кассе или админ-панели.</Text>
      <Button title="Выйти" variant="secondary" size="md" style={styles.button} onPress={() => {
        void unregisterPushDevice();
        disconnectSocket();
        logout();
      }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg, backgroundColor: colors.background },
  title: { fontSize: 20, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  text: { fontSize: 15, color: colors.textPrimary, textAlign: 'center' },
  button: { alignSelf: 'center' },
});
