// PWA features/print-station/PrintProgramPage.tsx as a phone shows it: the programs are only for the till's Windows computer.
import React, { useEffect, type ReactNode } from 'react';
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

export const TILL_PROGRAM_PATH = '/windows-till';

type Step = { title: string; text: string };
const INSTALL: Step = { title: 'Запустите скачанный файл и нажмите «Установить»',
  text: 'Если Windows покажет синее окно «Система Windows защитила ваш компьютер», нажмите «Подробнее», затем «Выполнить в любом случае»: так она встречает каждую новую программу.' };

/** «Программа печати»: it prints the waiters' requests where the cashier works in a browser. */
export function PrintProgramPage({ onBack, onTill }: { onBack: () => void; onTill: () => void }) {
  const t = useT();
  return (
    <ProgramPage onBack={onBack} path="/print-station" title="Программа печати" heading="Программа печати для Windows"
      about="Ставится на компьютер с принтером чеков и сама печатает чеки и счета, которые официанты отправили со своих телефонов. Работает в фоне, браузер для неё не нужен."
      steps={[
        { title: 'Войдите и выберите принтер',
          text: 'Телефон и пароль те же, что в EDU POS: кассир с правом печати чеков или администратор. Затем сделайте пробную печать.' },
        { title: 'Дальше всё само',
          text: 'Программа запускается вместе с Windows и ждёт заявки со значком у часов. Окно можно закрыть: печать продолжится.' },
      ]}>
      <Text style={styles.footText} translate>Автопечать включает владелец: «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов».</Text>
      <Text style={styles.footText}>
        {t('Программа нужна, если кассир работает в браузере. Касса для Windows печатает заявки официантов сама:')}{' '}
        <Text accessibilityRole="link" style={styles.link} onPress={onTill}>{t('скачать кассу')}</Text>
      </Text>
    </ProgramPage>
  );
}

/** «Касса для Windows»: the same till as in the browser, a program of its own on the till's computer. */
export function TillProgramPage({ onBack, backHint }: { onBack: () => void; backHint?: string }) {
  return (
    <ProgramPage onBack={onBack} backHint={backHint} path={TILL_PROGRAM_PATH} title="Касса для Windows" heading="Касса для Windows"
      about="Та же касса, что в браузере, но отдельной программой: открывается на весь экран, без окна печати выдаёт чеки, бегунки и заявки официантов и принимает заказы, когда пропал интернет."
      steps={[
        { title: 'Войдите в кассу', text: 'Телефон и пароль те же, что в EDU POS. Если у сотрудника есть ПИН-код, дальше хватит его.' },
        { title: 'Выберите принтеры',
          text: '«Функции» → «Устройства»: принтер для чеков, для счетов и для бегунков каждого цеха. Там же видно, какой принтер не готов, и выбирается, печатать ли заявки официантов сразу.' },
      ]}>
      <Text style={styles.footText} translate>Чтобы касса работала без интернета, один раз войдите в неё с интернетом: она сохранит меню и столы.</Text>
    </ProgramPage>
  );
}

/** What the program is, the address to open on the till's computer and how to install it there. */
function ProgramPage({ onBack, backHint = 'Чек и ККМ', path, title, heading, about, steps, children }: {
  onBack: () => void; backHint?: string; path: string; title: string; heading: string; about: string; steps: Step[]; children: ReactNode;
}) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const link = WEB_URL + path;
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => back.remove();
  }, [onBack]);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.page, wide && styles.pageWide]}>
      <WorkspaceHeaderTitle title={t(title)} onBack={onBack} backLabel={t('Назад')} backHint={t(backHint)} />
      <BrandLogo />
      <Text accessibilityRole="header" style={[styles.title, wide && styles.titleWide]} translate>{heading}</Text>
      <Text style={styles.lead} translate>{about}</Text>

      <View style={styles.notice}>
        <Text style={styles.text}>
          {t('Откройте эту страницу на компьютере кассы с Windows:')}{' '}
          <Text accessibilityRole="link" style={styles.address} onPress={() => { void Linking.openURL(link).catch(() => undefined); }}>
            {link.replace(/^https?:\/\//, '')}
          </Text>
        </Text>
        <Button title="Поделиться" variant="secondary" size="md" style={{ ...settingsStyles.button, ...styles.share }}
          onPress={() => { void Share.share({ message: link }).catch(() => undefined); }} />
      </View>

      <View style={styles.steps}>
        {[INSTALL, ...steps].map((step, index) => (
          <View key={step.title} style={styles.step}>
            <View style={styles.number}><Text style={styles.numberText}>{index + 1}</Text></View>
            <View style={styles.stepText}>
              <Text accessibilityRole="header" style={styles.stepTitle} translate>{step.title}</Text>
              <Text style={[styles.text, styles.stepNote]} translate>{step.text}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.foot}>{children}</View>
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
  foot: { marginTop: 40, gap: 12 },
  footText: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  link: { color: colors.primary, fontWeight: '500' },
});
