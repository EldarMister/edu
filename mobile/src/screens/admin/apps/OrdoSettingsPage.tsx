// Port of PWA features/admin/pages/apps/OrdoSettingsPage.tsx.
import React, { useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { locateDevice } from '@/features/settings/locateDevice';
import { SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, settingsStyles } from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { QR_SOCIALS, SOCIAL_PLACEHOLDERS } from '@/services/api/qrMenu';
import type { OrdoContact } from '@/services/api/ordo';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { settingsForm, settingsInput } from './ordoForm';
import { parsePoint } from './ordoPoint';
import { useOrdoDraft } from './useOrdoDraft';

const LINKS = [
  { view: 'clients', title: 'Клиенты', text: 'Кто приходит, сколько покупает и сколько бонусов накопил' },
  { view: 'clientGroups', title: 'Группы клиентов', text: 'Процент бонусов или скидки для каждой группы' },
  { view: 'programs', title: 'Программы лояльности', text: 'Оплата бонусами, приветственный бонус, переход между группами' },
  { view: 'exclusions', title: 'Исключения', text: 'Категории и блюда, которые не участвуют в программе' },
];

/** «Настройки»: контакты, точка на карте и соцсети заведения, внизу — разделы программы лояльности. */
export function OrdoSettingsPage() {
  const t = useT();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const notify = useQrNotify();
  const marketing = usePermissions().canSection('marketing');
  const draft = useOrdoDraft(settingsForm, settingsInput);
  const { form, set } = draft;
  const [locating, setLocating] = useState(false);
  // Из общих настроек: их гость видит, пока поле пустое.
  const general = draft.data?.defaults;
  const text = (field: OrdoContact | 'address', label: string, placeholder: string, maxLength: number,
    extra: { keyboardType?: 'phone-pad' | 'email-address'; plain?: boolean } = {}) => (
    <TextInput accessibilityLabel={label} style={[settingsStyles.input, styles.field]} value={form?.[field] ?? ''} placeholder={placeholder} maxLength={maxLength}
      keyboardType={extra.keyboardType} autoCapitalize={extra.plain ? 'none' : undefined} autoCorrect={extra.plain ? false : undefined}
      onChangeText={(value) => set(field, value)} />
  );

  async function locate() {
    setLocating(true);
    try {
      const place = await locateDevice();
      if (place) set('point', `${place.latitude.toFixed(6)}, ${place.longitude.toFixed(6)}`);
      else notify.error(new Error(t('Геолокация недоступна на этом устройстве')));
    } catch {
      notify.error(new Error(t('Не удалось получить геолокацию. Разрешите доступ.')));
    } finally {
      setLocating(false);
    }
  }

  const generalPoint = general?.lat != null && general.lng != null ? { lat: general.lat, lng: general.lng } : null;
  const typed = !!form?.point.trim();
  const place = form && typed ? parsePoint(form.point) : generalPoint;
  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && (
          <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
            <SettingsSection strong title="Контакты" intro="Гость видит заполненные поля в карточке заведения. Пустые телефон и адрес берутся из общих настроек.">
              <SettingsRow label="Номер телефона">
                {text('phone', 'Номер телефона', general?.phone || '+996 500 123 456', 40, { keyboardType: 'phone-pad' })}
              </SettingsRow>
              <SettingsRow label="Эл. почта">{text('email', 'Эл. почта', 'hello@edu-cafe.kg', 120, { keyboardType: 'email-address', plain: true })}</SettingsRow>
              <SettingsRow label="Адрес">{text('address', 'Адрес', general?.address || t('Город, улица, дом'), 200)}</SettingsRow>
              <SettingsRow label="Точка на карте" hintTone={place ? undefined : typed ? 'danger' : 'warning'}
                hint={place ? <SettingsLink onPress={() => {
                  void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`).catch(notify.error);
                }}>Проверить точку на карте</SettingsLink>
                  : typed ? 'Вставьте координаты «широта, долгота» или ссылку из 2ГИС или Google Карт.'
                    : 'Точка не задана: заведение видно только в списке, на карте приложения его нет.'}>
                <View style={settingsStyles.inline}>
                  <TextInput accessibilityLabel="Точка на карте" style={[settingsStyles.input, styles.point]} value={form.point}
                    placeholder={generalPoint ? `${generalPoint.lat}, ${generalPoint.lng}` : t('Координаты или ссылка из 2ГИС')}
                    autoCapitalize="none" autoCorrect={false} onChangeText={(value) => set('point', value)} />
                  <Button title="Я сейчас здесь" variant="secondary" size="md" style={settingsStyles.button} loading={locating} onPress={() => void locate()} />
                </View>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection strong title="Социальные сети" intro="Можно вписать имя профиля или полную ссылку.">
              {QR_SOCIALS.map(({ key, label }) => (
                <SettingsRow key={key} label={label}>
                  {text(key, label, (key === 'instagram' && general?.instagram) || SOCIAL_PLACEHOLDERS[key], 200, { plain: true })}
                </SettingsRow>
              ))}
            </SettingsSection>

            {marketing ? (
              <SettingsSection strong title="Программа лояльности">
                <View style={styles.links}>
                  {LINKS.map((link) => (
                    <FastPressable key={link.view} accessibilityRole="link" accessibilityLabel={link.title} style={styles.link}
                      onPress={() => confirmEditorNavigation(() => navigation.navigate('Admin', { section: 'marketing', view: link.view }))}>
                      <View style={styles.linkText}>
                        <Text style={styles.linkTitle} translate>{link.title}</Text>
                        <Text style={styles.linkNote} translate>{link.text}</Text>
                      </View>
                      <PwaIcon name="chevronRight" size={18} color={colors.textMuted} strokeWidth={2} />
                    </FastPressable>
                  ))}
                </View>
              </SettingsSection>
            ) : null}
          </SettingsForm>
        )
      }
    </SettingsGate>
  );
}

const styles = StyleSheet.create({
  // PWA `.settings-page--general`: the fields are narrower than the column.
  field: { maxWidth: 470 },
  point: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, maxWidth: 330 },
  links: { maxWidth: 903 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  linkText: { flex: 1, minWidth: 0 },
  linkTitle: { color: colors.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '500' },
  linkNote: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
});
