import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Card } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { StaffShiftCard } from '@/components/StaffShiftGate';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useLocale, type Locale } from '@/store/locale';
import { colors, spacing } from '@/theme';
import { printNativeTestReceipt } from './print';

const languages: { value: Locale; label: string }[] = [
  { value: 'ru', label: 'Русский' }, { value: 'ky', label: 'Кыргызча' },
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
        <Text numberOfLines={1} style={styles.name}>{user.name}</Text>
        <Text numberOfLines={1} style={styles.phone}>{user.phone}</Text>
      </View>
    </Card> : null}
    <View style={[styles.columns, wide && styles.wide]}>
      <View style={styles.column}>
        <StaffShiftCard />
        {user && user.role !== 'OWNER' && user.permissions?.workShiftRequired === false ? <Card style={styles.shiftOff}>
          <Text style={styles.title} translate>Смена</Text>
          <Text style={styles.muted} translate>Для вашей должности учёт смен отключён.</Text>
        </Card> : null}
        {/* PWA: card flex flex-wrap items-center justify-between gap-3 p-5. */}
        <Card style={styles.language}>
          <View style={styles.languageTitle}>
            <PwaIcon name="globe" size={16} color={colors.textMuted} />
            <Text style={styles.languageLabel} translate>Язык системы</Text>
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('Язык системы')} style={styles.languageGroup}>
            {languages.map(({ value, label }) => {
              const active = locale === value;
              return <FastPressable key={value} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => setLocale(value)} style={[styles.languageButton, active && styles.languageButtonActive]}>
                <Text style={[styles.languageText, active && styles.languageTextActive]} translate>{label}</Text>
              </FastPressable>;
            })}
          </View>
        </Card>
      </View>
      <View style={styles.column}>
        <Card style={styles.card}>
          <View style={styles.iconTitle}>
            <PwaIcon name="adminPrinter" size={20} color={colors.textSecondary} />
            <Text style={styles.title} translate>Принтер чеков</Text>
          </View>
          <Text style={styles.muted} translate>Выберите принтер в системном окне печати.</Text>
          {/* PWA .workspace-tool: link-coloured 14px label after a 20px icon, min-height 36, padding 0 10. */}
          <FastPressable accessibilityRole="button" accessibilityLabel={t('Пробная печать')} disabled={printing}
            accessibilityState={{ disabled: printing, busy: printing }} onPress={() => void printSample()}
            style={[styles.tool, printing && styles.toolDisabled]}>
            <PwaIcon name="adminPrinter" size={20} color={colors.primary} />
            <Text style={styles.toolText} translate>Пробная печать</Text>
          </FastPressable>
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
  // h2 font-semibold: the inherited 16px base size.
  name: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  phone: { marginTop: 4, color: colors.textMuted, fontSize: 14 },
  columns: { gap: 16 },
  wide: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flex: 1, gap: 16, minWidth: 0 },
  card: { padding: 20, gap: 12 },
  // space-y-2 p-5.
  shiftOff: { padding: 20, gap: 8 },
  language: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: 20, gap: 12 },
  // h3 flex items-center gap-2 text-sm font-medium; IconGlobe h-4 w-4 text-text-muted.
  languageTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  languageLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '500' },
  // flex rounded-lg border border-border p-0.5.
  languageGroup: { flexDirection: 'row', borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 2 },
  // rounded-md px-3 py-1.5 text-sm text-text-secondary; aria-pressed:bg-primary/10 aria-pressed:text-primary.
  languageButton: { borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
  languageButtonActive: { backgroundColor: colors.primarySoft },
  languageText: { color: colors.textSecondary, fontSize: 14 },
  languageTextActive: { color: colors.primary },
  iconTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  muted: { color: colors.textMuted, fontSize: 14 },
  tool: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 36,
    paddingHorizontal: 10, borderRadius: 8 },
  toolDisabled: { opacity: 0.56 },
  toolText: { color: colors.primary, fontSize: 14 },
  error: { color: colors.danger, fontSize: 14 },
});
