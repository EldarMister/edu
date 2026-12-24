// PWA features/print-station/PrintProgramPage.tsx as a phone shows it: the program is only for the till's Windows computer.
import React, { useEffect } from 'react';
import { BackHandler, Linking, Share, StyleSheet, useWindowDimensions } from 'react-native';
import { BrandLogo } from '@/components/BrandLogo';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { WEB_URL } from '@/config/env';
import { useT } from '@/lib/i18n';
import { WorkspaceHeaderTitle } from '@/screens/admin/WorkspaceHeader';
import { colors } from '@/theme';
import { settingsStyles } from './SettingsLayout';

const PROGRAM_LINK = `${WEB_URL}/print-station`;

const STEPS = [
  { title: 'Запустите скачанный файл и нажмите «Установить»',
    text: 'Если Windows покажет синее окно «Система Windows защитила ваш компьютер», нажмите «Подробнее», затем «Выполнить в любом случае»: так она встречает каждую новую программу.' },
  { title: 'Войдите и выберите принтер',
    text: 'Телефон и пароль те же, что в EDU POS: кассир с правом печати чеков или администратор. Затем сделайте пробную печать.' },
  { title: 'Дальше всё само',
    text: 'Программа запускается вместе с Windows и ждёт заявки со значком у часов. Окно можно закрыть: печать продолжится.' },
];

/** «Программа печати»: what it is, the address to open on the till's computer and how to install it there. */
export function PrintProgramPage({ onBack }: { onBack: () => void }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => back.remove();
  }, [onBack]);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.page, wide && styles.pageWide]}>
      <WorkspaceHeaderTitle title={t('Программа печати')} onBack={onBack} backLabel={t('Назад')} backHint={t('Чек и ККМ')} />
      <BrandLogo />
      <Text accessibilityRole="header" style={[styles.title, wide && styles.titleWide]} translate>Программа печати для Windows</Text>
      <Text style={styles.lead} translate>
        Ставится на компьютер с принтером чеков и сама печатает чеки и счета, которые официанты отправили со своих телефонов. Работает в фоне, браузер для неё не нужен.
      </Text>

      <View style={styles.notice}>
        <Text style={styles.text}>
          {t('Откройте эту страницу на компьютере кассы с Windows:')}{' '}
          <Text accessibilityRole="link" style={styles.address} onPress={() => { void Linking.openURL(PROGRAM_LINK).catch(() => undefined); }}>
            {PROGRAM_LINK.replace(/^https?:\/\//, '')}
          </Text>
        </Text>
        <Button title="Поделиться" variant="secondary" size="md" style={{ ...settingsStyles.button, ...styles.share }}
          onPress={() => { void Share.share({ message: PROGRAM_LINK }).catch(() => undefined); }} />
      </View>

      <View style={styles.steps}>
        {STEPS.map(({ title, text }, index) => (
          <View key={title} style={styles.step}>
            <View style={styles.number}><Text style={styles.numberText}>{index + 1}</Text></View>
            <View style={styles.stepText}>
              <Text accessibilityRole="header" style={styles.stepTitle} translate>{title}</Text>
              <Text style={[styles.text, styles.stepNote]} translate>{text}</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.foot} translate>Автопечать включает владелец: «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов».</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  page: { width: '100%', maxWidth: 672, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 40 },
  pageWide: { paddingVertical: 64 },
  title: { marginTop: 32, color: colors.textPrimary, fontSize: 24, lineHeight: 32, fontWeight: '600' },
  titleWide: { fontSize: 30, lineHeight: 36 },
  lead: { marginTop: 12, color: colors.textSecondary, fontSize: 16, lineHeight: 24 },
  notice: { marginTop: 24, alignItems: 'flex-start', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.border,
    borderRadius: 12, backgroundColor: colors.card },
  text: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  address: { color: colors.textPrimary, fontWeight: '600' },
  share: { alignSelf: 'flex-start' },
  steps: { marginTop: 40, gap: 24 },
  step: { flexDirection: 'row', gap: 16 },
  number: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.primarySoft },
  numberText: { color: colors.primary, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  stepText: { flex: 1, minWidth: 0, paddingTop: 4 },
  stepTitle: { color: colors.textPrimary, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  stepNote: { marginTop: 4 },
  foot: { marginTop: 40, color: colors.textMuted, fontSize: 14, lineHeight: 20 },
});
