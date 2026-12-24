// PWA qr-admin.css `.qr-design` and `.qr-preview`: the form of a «Дизайн» tab and the phone with its live preview.
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { SettingsLink, SettingsSection } from '@/features/settings/SettingsLayout';
import { colors } from '@/theme';

/** From 1180 px the phone stands to the right of the form; narrower it follows the form's sections. */
export function DesignLayout({ preview, children }: {
  preview: React.ReactNode;
  /** The form; `below` goes after its last section. */
  children: (below: React.ReactNode) => React.ReactNode;
}) {
  const beside = useWindowDimensions().width >= 1180;
  if (!beside) return <>{children(<SettingsSection>{preview}</SettingsSection>)}</>;
  return (
    <View style={styles.row}>
      <View style={styles.form}>{children(null)}</View>
      <ScrollView style={styles.side} contentContainerStyle={styles.sideContent} showsVerticalScrollIndicator={false}>{preview}</ScrollView>
    </View>
  );
}

export function DesignPreview({ theme, onToggleTheme, note, children }: {
  theme: 'light' | 'dark'; onToggleTheme: () => void; note: string; children: React.ReactNode;
}) {
  return (
    <>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={styles.title} translate>Предпросмотр</Text>
        <SettingsLink onPress={onToggleTheme}>{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</SettingsLink>
      </View>
      {children}
      <Text style={styles.note} translate>{note}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', backgroundColor: colors.card },
  form: { flex: 1, minWidth: 0 },
  // 360 px of the phone's column and the page's gutter.
  side: { flexGrow: 0, width: 400 },
  sideContent: { paddingTop: 16, paddingBottom: 24, paddingHorizontal: 20 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  note: { marginTop: 12, color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
});
