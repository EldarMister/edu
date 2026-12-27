// Port of PWA features/admin/pages/apps/TillAppPage.tsx. A phone cannot install the program, so the page gives the address
// to open on the till's computer, as the PWA does on anything but Windows.
import React, { useState } from 'react';
import { Clipboard, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { WEB_URL } from '@/config/env';
import { TILL_PROGRAM_PATH, TillProgramPage } from '@/features/settings/PrintProgramPage';
import { useT } from '@/lib/i18n';
import { colors, useThemeColor } from '@/theme';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { TillArt } from './AppArt';
import { AppInfoFrame, appInfoStyles, type AppStory } from './AppInfoPage';

const STORY: AppStory = {
  name: 'Касса для Windows',
  about: [
    '**Касса для Windows** — та же касса, что в браузере: те же экраны, кнопки и права сотрудников. Но это отдельная программа на компьютере кассы, и она продолжает продавать, когда пропал интернет.',
    'Заказы, столы и кассовые смены общие: на одном компьютере можно работать в программе, на другом — в браузере.',
  ],
  features: [
    { title: 'Интернет вернулся — ничего не потерялось', text: 'Заказы и оплаты хранятся на компьютере кассы и уходят на сервер сами, в том порядке, в каком их приняли. Один и тот же заказ не запишется дважды. Сколько заказов ждёт отправки, видно в полосе сверху.' },
    { title: 'Что ждёт интернета', text: 'Без связи нельзя менять состав уже отправленного заказа, переносить столы и блюда, делить счёт по блюдам, делать возврат, закрывать смену, смотреть отчёты и архив, применять акции и бонусы ordo +.' },
    { title: 'Обновляется сама', text: 'Новая версия ставится, когда на кассе никто не работает. Скачивать её заново не нужно.' },
    { title: 'Что пока есть только в браузере', text: 'Рация и сканирование карты гостя камерой. В программе код карты вводят вручную.' },
  ],
  guide: [
    { title: 'Чтобы установить кассу:', steps: [
      'На компьютере кассы нажмите **Скачать** на этой странице или откройте ссылку, указанную слева: вход в админку для неё не нужен.',
      'Запустите скачанный файл и нажмите **Установить**. Пароль администратора Windows не понадобится.',
      'Если Windows покажет синее окно «Система Windows защитила ваш компьютер», нажмите **Подробнее**, затем **Выполнить в любом случае**: так она встречает каждую новую программу.',
      'Войдите с телефоном и паролем сотрудника. Если у сотрудника есть ПИН-код, дальше хватит его.',
    ] },
    { title: 'Чтобы чеки и бегунки печатались сами:', steps: [
      'В кассе откройте **Функции** → **Устройства**: там видны все принтеры компьютера и их состояние.',
      'Выберите принтер для чеков, для счетов и для бегунков каждой станции кухни. Дальше всё печатается сразу, без вопросов.',
      'Если выбранный принтер выключен или в нём закончилась бумага, касса скажет об этом голосом и покажет красную полосу сверху.',
      'Там же владелец решает, что делать с заявками официантов на счёт и чек: **Печатать сразу** или показывать кассиру.',
      'Бегунки включаются в админке: **Персонал** → **Станции** → станция → «Планшет и бегунки» или «Только бегунки».',
    ] },
    { title: 'Чтобы касса работала без интернета:', steps: [
      'Один раз войдите в неё с интернетом: она сохранит меню, столы и сотрудника на этом компьютере.',
      'Если связь пропадёт, сверху появится полоса «Нет интернета». Принимайте заказы и оплату как обычно.',
      'Не удаляйте программу, пока в полосе есть заказы, которые ждут отправки.',
    ] },
    { title: 'Чтобы удалить кассу:', steps: [
      'Откройте «Параметры» Windows → **Приложения** → **EDU POS Касса** → **Удалить**. Отправленные заказы и смены останутся на сервере.',
    ] },
  ],
};

/** Чем программа лучше вкладки браузера; в каждой строке — что делает она и что делает браузер. */
const COMPARE: { about: string; till: string; web: string }[] = [
  { about: 'Пропал интернет', till: 'Принимает заказы и оплату, печатает чеки и бегунки', web: 'Новый заказ не отправить, пока связь не вернётся' },
  { about: 'Печать чека', till: 'Сразу на выбранный принтер', web: 'Каждый раз через окно печати браузера' },
  { about: 'Счёт и чек по заявке официанта', till: 'Печатает сама, даже закрытая ПИН-кодом', web: 'Ждёт, пока кассир нажмёт «Напечатать»' },
  { about: 'Бегунки на кухню', till: 'Печатает сама, для каждой станции свой принтер', web: 'Нужна ещё одна программа — программа печати' },
  { about: 'Принтер не работает', till: 'Предупреждает голосом и показывает на экране, что случилось', web: 'Не видит принтеры' },
  { about: 'Экран', till: 'Касса на весь экран, без вкладок и адресной строки', web: 'Одна из вкладок: её можно случайно закрыть' },
  { about: 'Начало дня', till: 'Открывается сама вместе с Windows', web: 'Нужно открыть браузер и страницу кассы' },
  { about: 'Уведомления и голос', till: 'Работают сразу', web: 'Нужно разрешить в браузере' },
];

function Check() {
  const map = useThemeColor();
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={map(colors.success)} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" style={styles.check}>
      <Path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

/** A table from 720 px; on a phone the rows fold into blocks with the names of the columns inside. */
function Compare() {
  const wide = useWindowDimensions().width >= 720;
  const cell = (label: string, text: string, till = false) => (
    <View style={wide ? styles.cell : styles.part}>
      {wide ? null : <Text style={styles.partLabel} translate>{label}</Text>}
      <View style={styles.answer}>
        {till ? <Check /> : null}
        <Text style={[styles.answerText, till && styles.answerTill]} translate>{text}</Text>
      </View>
    </View>
  );
  return (
    <View>
      <Text accessibilityRole="header" style={styles.title} translate>Чем она лучше кассы в браузере</Text>
      <View style={styles.table}>
        {wide ? (
          <View style={[styles.row, styles.rowWide]}>
            <View style={styles.aboutCell} />
            <Text style={[styles.cell, styles.head, styles.headTill]} translate>Касса для Windows</Text>
            <Text style={[styles.cell, styles.head]} translate>Касса в браузере</Text>
          </View>
        ) : null}
        {COMPARE.map((row) => (
          <View key={row.about} style={[styles.row, wide ? styles.rowWide : styles.rowPhone]}>
            <Text style={wide ? [styles.aboutCell, styles.about] : [styles.about, styles.aboutPhone]} translate>{row.about}</Text>
            {cell('Касса для Windows', row.till, true)}
            {cell('Касса в браузере', row.web)}
          </View>
        ))}
      </View>
    </View>
  );
}

/** Версия кассы на сайте — та же, с которой сверяются установленные программы. */
function useTillVersion() {
  return useQuery({
    queryKey: ['windows-till-version'],
    queryFn: async () => {
      const info = await (await fetch(`${WEB_URL}/downloads/print-station.json`, { cache: 'no-store' })).json() as { till?: { version?: string } };
      return info.till?.version ?? null;
    },
    retry: false,
  });
}

/** «Касса для Windows» в каталоге: её не подключают, а ставят на компьютер кассы. */
export function TillAppPage({ onBack }: { onBack: () => void }) {
  const t = useT();
  const notify = useQrNotify();
  const version = useTillVersion();
  const [instructions, setInstructions] = useState(false);
  const link = WEB_URL + TILL_PROGRAM_PATH;

  function copy() {
    try {
      Clipboard.setString(link);
      notify.success(t('Ссылка скопирована'));
    } catch {
      notify.error(new Error(t('Не удалось скопировать')));
    }
  }

  if (instructions) return <TillProgramPage onBack={() => setInstructions(false)} backHint="Касса для Windows" />;
  return (
    <AppInfoFrame app="till" story={STORY} onBack={onBack} compare={<Compare />} art={<TillArt />}
      side={<>
        <Button title="Скопировать ссылку" size="md" onPress={copy} style={appInfoStyles.mainButtonPlain} />
        <Text style={appInfoStyles.note} translate>Программа ставится на компьютер с Windows. Откройте на нём эту ссылку.</Text>
        <Text style={appInfoStyles.price} translate>Бесплатно</Text>
        <View style={appInfoStyles.meta}>
          <Text style={appInfoStyles.metaTerm} translate>Ссылка</Text>
          <Text accessibilityRole="link" style={[appInfoStyles.metaValue, appInfoStyles.metaLink]} onPress={() => setInstructions(true)}>
            {link.replace(/^https?:\/\//, '')}
          </Text>
          <Text style={appInfoStyles.metaTerm} translate>Система</Text>
          <Text style={appInfoStyles.metaValue}>Windows 10 {t('и')} 11</Text>
          {version.data ? (
            <>
              <Text style={appInfoStyles.metaTerm} translate>Версия</Text>
              <Text style={appInfoStyles.metaValue}>{version.data}</Text>
            </>
          ) : null}
          <Text style={appInfoStyles.metaTerm} translate>Категория</Text>
          <Text style={appInfoStyles.metaValue} translate>Касса</Text>
          <Text style={appInfoStyles.metaTerm} translate>Разработчик</Text>
          <Text style={[appInfoStyles.metaValue, appInfoStyles.metaLast]}>EDU POS</Text>
        </View>
      </>} />
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 22, marginBottom: 6, color: colors.textPrimary, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  table: { marginTop: 12, marginBottom: 8 },
  row: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rowWide: { flexDirection: 'row', alignItems: 'flex-start' },
  rowPhone: { paddingVertical: 14 },
  aboutCell: { width: '24%', paddingVertical: 12, paddingRight: 16 },
  cell: { width: '38%', paddingVertical: 12, paddingRight: 16 },
  head: { paddingTop: 6, color: colors.textMuted, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  headTill: { color: colors.textPrimary, fontWeight: '600' },
  about: { color: colors.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '500' },
  aboutPhone: { fontWeight: '600' },
  part: { marginTop: 8 },
  partLabel: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  answer: { flexDirection: 'row', alignItems: 'flex-start' },
  answerText: { flex: 1, minWidth: 0, color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
  answerTill: { color: colors.textPrimary },
  check: { marginTop: 2, marginRight: 8 },
});
