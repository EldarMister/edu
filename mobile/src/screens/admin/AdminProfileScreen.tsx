import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Card, SegmentTabs } from '@/components/ui';
import { PwaIcon } from '@/components/PwaIcon';
import { StaffShiftCard } from '@/components/StaffShiftGate';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useLocale, type Locale } from '@/store/locale';
import { colors, spacing } from '@/theme';
import { printNativeTestReceipt } from './print';

const languages: { key: Locale; label: string }[] = [
  { key: 'ru', label: 'Русский' }, { key: 'ky', label: 'Кыргызча' },
];

export function AdminProfileScreen() {
  const t = useT();
  const user = useAuth((state) => state.user);
  const { locale, setLocale } = useLocale();
  const wide = useWindowDimensions().width >= 768;
  const [printing, setPrinting] = React.useState(false);
  const [error, setError] = React.useState('');

  async function printSample() {
    if (printing) return;
    setPrinting(true);
    setError('');
    try { await printNativeTestReceipt(t('Пробная печать')); }
    catch (cause) { setError(apiError(cause)); }
    finally { setPrinting(false); }
  }

  return <ScrollView contentContainerStyle={styles.content}>
    {user ? <Card style={styles.user}>
      <View style={styles.avatar}><Text style={styles.initial}>{Array.from(user.name.trim() || t('Профиль'))[0]?.toLocaleUpperCase()}</Text></View>
      <View style={styles.flex}>
        <Text numberOfLines={1} style={styles.title}>{user.name}</Text>
        <Text numberOfLines={1} style={styles.phone}>{user.phone}</Text>
      </View>
    </Card> : null}
    <View style={[styles.columns, wide && styles.wide]}>
      <View style={styles.column}>
        <StaffShiftCard />
        {user && user.role !== 'OWNER' && user.permissions?.workShiftRequired === false ? <Card style={styles.card}>
          <Text style={styles.title} translate>Смена</Text>
          <Text style={styles.muted} translate>Для вашей должности учёт смен отключён.</Text>
        </Card> : null}
        <Card style={styles.language}>
          <Text style={styles.title} translate>Язык системы</Text>
          <SegmentTabs items={languages} value={locale} onChange={setLocale} />
        </Card>
      </View>
      <View style={styles.column}>
        <Card style={styles.card}>
          <View style={styles.iconTitle}>
            <PwaIcon name="adminPrinter" size={20} color={colors.textSecondary} />
            <Text style={styles.title} translate>Принтер чеков</Text>
          </View>
          <Text style={styles.muted} translate>Выберите принтер в системном окне печати.</Text>
          <Button title="Пробная печать" icon="adminPrinter" size="md" variant="secondary" loading={printing}
            style={{ alignSelf: 'flex-start' }} onPress={() => void printSample()} />
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        </Card>
      </View>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: 16, width: '100%', maxWidth: 896 },
  user: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  flex: { flex: 1, minWidth: 0 },
  phone: { marginTop: 4, color: colors.textMuted, fontSize: 14 },
  columns: { gap: 16 },
  wide: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flex: 1, gap: 16, minWidth: 0 },
  card: { padding: 20, gap: 12 },
  language: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: 20, gap: 12 },
  iconTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  muted: { color: colors.textMuted, fontSize: 14 },
  error: { color: colors.danger, fontSize: 14 },
});
