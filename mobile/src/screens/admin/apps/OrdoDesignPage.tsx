// Port of PWA features/admin/pages/apps/OrdoDesignPage.tsx.
import React, { useMemo, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, settingsStyles } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { useQrMenuContent } from '@/services/api/qrMenu';
import { PictureFlattener } from '../PictureFlattener';
import { DesignLayout, DesignPreview } from '../qr/DesignLayout';
import { pickQrImage } from '../qr/QrMenuEditors';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { designForm, designInput, ordoGuestPage } from './ordoForm';
import { OrdoLogo, OrdoPhonePreview } from './OrdoPhonePreview';
import { useOrdoDraft } from './useOrdoDraft';

/** «Дизайн»: название, логотип и шапка — с живым предпросмотром страницы заведения в рамке телефона. */
export function OrdoDesignPage() {
  const t = useT();
  const draft = useOrdoDraft(designForm, designInput);
  const { form, set, data } = draft;
  const content = useQrMenuContent();
  const notify = useQrNotify();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  async function pick(field: 'logo' | 'cover', side: number, quality: number) {
    try {
      const picture = await pickQrImage(side, quality, '#ffffff');
      if (picture) set(field, picture);
    } catch (failure) {
      notify.error(failure);
    }
  }
  const pickCover = () => void pick('cover', 1280, 0.84);

  const page = useMemo(() => (data && form ? ordoGuestPage(data, form, content.data) : null), [data, form, content.data]);

  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && page && (
          <DesignLayout preview={
            <DesignPreview theme={theme} onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
              note="Так страницу заведения увидит гость в приложении ordo +.">
              <OrdoPhonePreview page={page} theme={theme} />
            </DesignPreview>
          }>
            {(below) => (
              <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving} onSave={draft.save}>
                <SettingsSection strong title="Заведение">
                  <SettingsRow label="Название" hint="Так заведение подписано в приложении. Пустое поле — название из общих настроек.">
                    <TextInput accessibilityLabel="Название" style={[settingsStyles.input, styles.field]} value={form.displayName} maxLength={80}
                      placeholder={data?.defaults.name} onChangeText={(value) => set('displayName', value)} />
                  </SettingsRow>
                  <SettingsRow label="Логотип" hint="Квадратная картинка PNG, JPG или WebP. Без своего логотипа берётся логотип из общих настроек.">
                    <View style={styles.inline}>
                      <OrdoLogo src={page.logo} name={page.name} size={56} />
                      <Button title={form.logo ? 'Заменить' : 'Загрузить'} variant="secondary" size="md" style={settingsStyles.button}
                        onPress={() => void pick('logo', 384, 0.9)} />
                      {form.logo ? <Button title="Убрать" variant="secondary" danger size="md" style={ghostButton} onPress={() => set('logo', null)} /> : null}
                    </View>
                  </SettingsRow>
                </SettingsSection>

                <SettingsSection strong title="Шапка"
                  intro="Фотография вверху страницы заведения. Лучше горизонтальная, 16:9. Без неё страница начинается с названия.">
                  <View style={[styles.cover, !form.cover && styles.coverEmpty]}>
                    {form.cover ? (
                      <Image source={{ uri: form.cover }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={t('Шапка')} />
                    ) : (
                      <FastPressable accessibilityRole="button" style={styles.coverAdd} onPress={pickCover}>
                        <Text style={styles.coverAddText}>{`+ ${t('Добавить фото')}`}</Text>
                      </FastPressable>
                    )}
                  </View>
                  {form.cover ? (
                    <View style={[styles.inline, styles.coverButtons]}>
                      <Button title="Заменить" variant="secondary" size="md" style={settingsStyles.button} onPress={pickCover} />
                      <Button title="Убрать" variant="secondary" danger size="md" style={ghostButton} onPress={() => set('cover', null)} />
                    </View>
                  ) : null}
                </SettingsSection>
                {below}
                <PictureFlattener />
              </SettingsForm>
            )}
          </DesignLayout>
        )
      }
    </SettingsGate>
  );
}

const styles = StyleSheet.create({
  field: { maxWidth: 470 },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  // PWA `.qr-slide` in a grid of 190 px columns.
  cover: { marginTop: 8, width: 220, maxWidth: '100%', aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.background },
  coverEmpty: { borderStyle: 'dashed' },
  coverAdd: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  coverAddText: { color: colors.primary, fontSize: 14 },
  coverButtons: { marginTop: 12 },
  ghost: { borderColor: 'transparent', backgroundColor: 'transparent' },
});
const ghostButton = { ...settingsStyles.button, ...styles.ghost };
