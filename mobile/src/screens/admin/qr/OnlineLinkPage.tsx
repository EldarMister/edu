// Port of PWA features/admin/pages/qr/OnlineLinkPage.tsx (+ the `.online-*` rules of qr-admin.css).
import React, { useRef, useState } from 'react';
import { Clipboard, StyleSheet, useWindowDimensions } from 'react-native';
import type Svg from 'react-native-svg';
import QRCode from 'react-native-qrcode-svg';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { WEB_URL } from '@/config/env';
import { SettingsForm, SettingsRow, SettingsSection, settingsStyles } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { onlineMenuLink, useOnlineMenuMutations, type OnlineMenuStatus } from '@/services/api/qrMenu';
import { CopyLink } from './qrUi';
import { useQrEditable, useQrNotify } from './useQrSettingsDraft';

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
/** PWA shows `window.location.host`: the host of the web app the guests open. */
const HOST = WEB_URL.replace(/^https?:\/\//, '').replace(/\/.*$/, '');

const PLACES: { title: string; text: string }[] = [
  { title: 'Instagram', text: '«Редактировать профиль» → «Ссылки» → «Добавить внешнюю ссылку».' },
  { title: 'TikTok', text: '«Изменить профиль» → «Веб-сайт».' },
  { title: 'Telegram', text: 'Описание канала или закреплённое сообщение.' },
  { title: 'WhatsApp Business', text: '«Профиль компании» → «Веб-сайт» — и в быстрые ответы на вопрос «Какое у вас меню?».' },
  { title: '2ГИС и карты', text: 'Поле «Сайт» или «Меню» в карточке заведения.' },
];

/** «Ссылка»: адрес онлайн-меню для соцсетей — скопировать, открыть, сменить и скачать QR-код. */
export function OnlineLinkPage({ status }: { status: OnlineMenuStatus }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const editable = useQrEditable();
  const notify = useQrNotify();
  const { setSlug } = useOnlineMenuMutations();
  const link = onlineMenuLink(status.slug) ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qrRef = useRef<Svg | null>(null);

  const slug = draft ?? status.slug ?? '';
  const dirty = slug !== (status.slug ?? '');
  const valid = SLUG_RE.test(slug);

  function copy() {
    try {
      Clipboard.setString(link);
      notify.success(t('Ссылка скопирована'));
    } catch {
      notify.error(new Error(t('Не удалось скопировать')));
    }
  }

  function save() {
    if (!editable || !dirty || !valid || setSlug.isPending) return;
    setSlug.mutate(slug, {
      onSuccess: () => {
        setDraft(null);
        notify.success(t('Адрес страницы изменён'));
      },
      onError: notify.error,
    });
  }

  // PWA downloads online-menu-<адрес>.png; natively the PNG goes to the system share/save sheet (as the table QR codes).
  async function download() {
    if (!qrRef.current || !FileSystem.cacheDirectory || busy) return;
    setBusy(true);
    try {
      const base64 = await new Promise<string>((resolve) => qrRef.current!.toDataURL(resolve, { width: 640, height: 640 }));
      if (!(await Sharing.isAvailableAsync())) throw new Error(t('Сохранение файлов недоступно'));
      const uri = `${FileSystem.cacheDirectory}online-menu-${status.slug ?? 'qr'}.png`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('Скачать PNG') });
    } catch (error) {
      notify.error(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsForm editable>
      <SettingsSection
        title="Ссылка на меню"
        intro="По этой ссылке гости открывают меню в браузере — без приложений и регистрации. Поставьте её в профиль соцсети или отправьте в мессенджере."
      >
        <SettingsRow label="Ссылка">
          <CopyLink link={link} href={`${link}?preview=1`} onCopy={copy} />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Адрес страницы">
        <SettingsRow
          label="Адрес"
          hint={dirty && !valid
            ? 'От 3 до 40 знаков: латинские буквы, цифры и дефис.'
            : 'Латинские буквы, цифры и дефис. После смены адреса старая ссылка перестанет открываться — обновите её в соцсетях.'}
          hintTone={dirty && !valid ? 'danger' : undefined}
        >
          <View style={styles.slug}>
            <View style={styles.slugField}>
              <Text numberOfLines={1} style={styles.slugHost}>{`${HOST}/m/`}</Text>
              <TextInput
                accessibilityLabel="Адрес страницы"
                style={[settingsStyles.input, styles.slugInput, dirty && !valid && settingsStyles.invalid]}
                value={slug}
                maxLength={40}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                editable={editable}
                onChangeText={(value) => setDraft(value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                onSubmitEditing={save}
                returnKeyType="done"
              />
            </View>
            {editable ? (
              <Button title={setSlug.isPending ? 'Сохраняем…' : 'Сохранить'} variant="secondary" size="md"
                disabled={!dirty || !valid || setSlug.isPending} onPress={save} style={settingsStyles.button} />
            ) : null}
          </View>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="QR-код" intro="Тот же адрес кодом — для сторис, визиток, витрины и листовок.">
        <SettingsRow label="Код">
          <View style={styles.code}>
            <View style={styles.codeImage} accessible accessibilityRole="image" accessibilityLabel={t('QR-код ссылки на меню')}>
              {link ? <QRCode value={link} size={146} quietZone={10} ecl="M" getRef={(ref: Svg) => { qrRef.current = ref; }} /> : null}
            </View>
            <Button title="Скачать PNG" variant="secondary" size="md" disabled={!link || busy} onPress={() => { void download(); }}
              style={settingsStyles.button} />
          </View>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Куда поставить ссылку">
        <View style={styles.places}>
          {PLACES.map((place) => (
            <View key={place.title} style={[styles.place, width >= 720 && styles.placeWide]}>
              <Text style={[styles.placeText, styles.placeTitle, width >= 720 && styles.placeTitleWide]}>{place.title}</Text>
              <Text style={[styles.placeText, styles.placeHint]}>{t(place.text)}</Text>
            </View>
          ))}
        </View>
      </SettingsSection>
    </SettingsForm>
  );
}

const styles = StyleSheet.create({
  slug: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  slugField: { flexGrow: 1, flexShrink: 1, flexBasis: 260, maxWidth: 460, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  slugHost: { flexShrink: 0, maxWidth: '55%', color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  slugInput: { flex: 1, minWidth: 0 },
  code: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 16 },
  codeImage: { width: 168, height: 168, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    backgroundColor: '#fffffe' },
  places: { maxWidth: 903, gap: 10, paddingTop: 4 },
  place: { gap: 2 },
  placeWide: { flexDirection: 'row', gap: 16 },
  placeText: { fontSize: 14, lineHeight: 21 },
  placeTitle: { color: colors.textPrimary, fontWeight: '600' },
  placeTitleWide: { width: 190 },
  placeHint: { flex: 1, minWidth: 0, color: colors.textSecondary },
});
