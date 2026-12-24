import React, { useState } from 'react';
import { Image, Linking, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { PaperView, View } from '@/components/themed';
import { TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { useT } from '@/lib/i18n';
import type { SettingsView } from '@/navigation/adminWorkspaceNavigation';
import { PictureFlattener } from '@/screens/admin/PictureFlattener';
import { pickQrImage } from '@/screens/admin/qr/QrMenuEditors';
import { useQrNotify } from '@/screens/admin/qr/useQrSettingsDraft';
import { colors } from '@/theme';
import { generalForm, generalPatch, parseLocation, parseRadius } from './generalForm';
import { locateDevice } from './locateDevice';
import {
  SettingsSwitch, SettingsChecks, SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, SettingsValueUnit, settingsStyles,
  useSettingsDraft,
} from './SettingsLayout';

/** PWA GeneralSettingsPage: «Общие» → «Настройки компании», реквизиты кафе, общие правила кассы и рабочие смены. */
export function GeneralSettingsPage({ onOpenView }: { onOpenView?: (view: SettingsView) => void }) {
  const t = useT();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const draft = useSettingsDraft({ read: generalForm, patch: generalPatch });
  const { form, set, data } = draft;
  const notify = useQrNotify();
  const [readingLogo, setReadingLogo] = useState(false);
  const [locating, setLocating] = useState(false);
  const open = (view: SettingsView) => onOpenView && confirmEditorNavigation(() => onOpenView(view));

  async function chooseLogo() {
    setReadingLogo(true);
    try {
      const picture = await pickQrImage(480, 0.9, '#ffffff');
      if (picture) set('logoData', picture);
    } catch (failure) {
      notify.error(failure);
    } finally {
      setReadingLogo(false);
    }
  }

  // The owner stands in the cafe and takes its point from this device.
  async function captureLocation() {
    setLocating(true);
    try {
      const place = await locateDevice();
      if (!place) {
        notify.error(new Error(t('Геолокация недоступна на этом устройстве')));
        return;
      }
      set('cafeLocation', `${place.latitude.toFixed(6)}, ${place.longitude.toFixed(6)}`);
      notify.success(t('Координаты получены. Нажмите «Сохранить»'));
    } catch {
      notify.error(new Error(t('Не удалось получить геолокацию. Разрешите доступ.')));
    } finally {
      setLocating(false);
    }
  }

  const field = (key: 'cafeName' | 'address' | 'phone' | 'phone2' | 'instagram' | 'website', label: string, placeholder: string,
    props: Partial<React.ComponentProps<typeof TextInput>> = {}) => form ? <TextInput accessibilityLabel={label} value={form[key]}
      placeholder={placeholder} onChangeText={(value) => set(key, value)} style={[settingsStyles.input, styles.field]} {...props} /> : null;

  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const point = parseLocation(form.cafeLocation);
    const radius = parseRadius(form.workShiftGeoRadius);
    const locationProblem = form.cafeLocation.trim() && !point ? 'Введите широту и долготу через запятую, например 42.874600, 74.612200.'
      : form.workShiftGeoEnabled && !point ? 'Без координат заведения проверку не включить.' : null;
    // A server older than these settings does not send them.
    const hasLogo = data.logoData !== undefined;
    const hasGeo = data.workShiftGeoEnabled !== undefined;
    return <SettingsForm editable={draft.editable}
      dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
      <SettingsSection>
        <SettingsRow label="Название кафе" hint={<>
          {'Название, адрес и телефоны печатаются на чеке, если это включено в'} <SettingsLink onPress={() => open('receipt')}>настройках чека</SettingsLink>.
        </>}>
          {field('cafeName', 'Название кафе', 'EDU CAFE')}
        </SettingsRow>
        {hasLogo ? <SettingsRow label="Логотип"
          hint="Квадратная картинка PNG, JPG или WebP. Название, логотип и контакты отсюда берут чек, QR-меню, онлайн-меню, ordo + и Atlas, пока в них не указаны свои.">
          <View style={styles.logoRow}>
            {form.logoData ? <PaperView style={styles.logo}>
              <Image accessibilityLabel={t('Логотип')} source={{ uri: form.logoData }} resizeMode="cover" style={styles.logoImage} />
            </PaperView> : null}
            {draft.editable ? <>
              <Button title={form.logoData ? 'Заменить' : 'Загрузить'} variant="secondary" size="md" loading={readingLogo} style={settingsStyles.button}
                onPress={() => void chooseLogo()} />
              {form.logoData ? <Button title="Убрать" variant="secondary" danger size="md" style={ghostButton} disabled={readingLogo}
                onPress={() => set('logoData', '')} /> : null}
            </> : null}
          </View>
        </SettingsRow> : null}
        <SettingsRow label="Адрес">{field('address', 'Адрес', 'г. Бишкек, ул. Киевская 120')}</SettingsRow>
        <SettingsRow label="Номер телефона">{field('phone', 'Номер телефона', '+996 500 123 456', { keyboardType: 'phone-pad' })}</SettingsRow>
        <SettingsRow label="Доп. номер">{field('phone2', 'Доп. номер', '+996 700 123 456', { keyboardType: 'phone-pad' })}</SettingsRow>
        <SettingsRow label="Instagram">{field('instagram', 'Instagram', '@edu_cafe', { autoCapitalize: 'none' })}</SettingsRow>
        <SettingsRow label="Сайт">{field('website', 'Сайт', 'edu-cafe.kg', { autoCapitalize: 'none', keyboardType: 'url' })}</SettingsRow>
      </SettingsSection>

      <SettingsSection strong title="Общие настройки">
        <SettingsRow label="Касса">
          <SettingsChecks>
            <SettingsSwitch label="Округлять сумму заказа" checked={form.roundOrderTotal}
              hint="Итог новых заказов округляется вниз до целого сома, например 10,60 → 10."
              onChange={(value) => set('roundOrderTotal', value)} />
            <SettingsSwitch label="Учитывать налоги" checked={form.taxesEnabled} disabled={draft.saving}
              hint={<>
                {'Настройте ставки в разделе'} <SettingsLink onPress={() => open('taxes')}>«Налоги»</SettingsLink>{' '}
                {'и назначьте их позициям или категориям меню.'}
              </>}
              onChange={(value) => set('taxesEnabled', value)} />
          </SettingsChecks>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection strong title="Рабочие смены">
        <SettingsRow>
          <SettingsChecks>
            <SettingsSwitch label="Требовать подтверждения начала рабочей смены" checked={form.workShiftApprovalRequired}
              hint={<>
                {'Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены».'}{' '}
                {'Для отдельной должности правило можно изменить в'}{' '}
                <SettingsLink onPress={() => confirmEditorNavigation(() => navigation.navigate('Admin', { section: 'staff', view: 'positions' }))}>
                  «Персонал → Должности»
                </SettingsLink>.
              </>}
              onChange={(value) => set('workShiftApprovalRequired', value)} />
            {hasGeo ? <SettingsSwitch label="Проверять местоположение при начале смены" checked={form.workShiftGeoEnabled}
              hint="Сотрудник начнёт смену, только если его телефон или компьютер находится рядом с заведением. Браузер спросит разрешение на геолокацию."
              onChange={(value) => set('workShiftGeoEnabled', value)} /> : null}
          </SettingsChecks>
        </SettingsRow>
        {hasGeo && form.workShiftGeoEnabled ? <>
          <SettingsRow label="Координаты заведения" hintTone={locationProblem ? 'danger' : undefined}
            hint={locationProblem ?? <>
              {'Те же координаты использует гео-проверка QR-меню.'}{' '}
              {point ? <SettingsLink onPress={() => {
                void Linking.openURL(`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=18/${point.lat}/${point.lng}`)
                  .catch(notify.error);
              }}>Показать на карте</SettingsLink> : null}
            </>}>
            <View style={settingsStyles.inline}>
              {/* Not a number pad: iOS has no comma and minus on it. */}
              <TextInput accessibilityLabel="Координаты заведения" value={form.cafeLocation} placeholder="42.874600, 74.612200"
                keyboardType="numbers-and-punctuation" autoCapitalize="none" autoCorrect={false}
                onChangeText={(value) => set('cafeLocation', value)} style={[settingsStyles.input, styles.location]} />
              <Button title="Определить здесь" variant="secondary" size="md" loading={locating} style={settingsStyles.button}
                onPress={() => void captureLocation()} />
            </View>
          </SettingsRow>
          <SettingsRow label="Допустимое расстояние" hintTone={radius === null ? 'danger' : undefined}
            hint={radius === null ? 'От 20 до 5000 метров.' : 'Внутри зданий геолокация ошибается на десятки метров: меньше 100 м ставить не стоит.'}>
            <SettingsValueUnit suffix="м" accessibilityLabel="Допустимое расстояние" keyboardType="number-pad" value={form.workShiftGeoRadius}
              invalid={radius === null} onChangeText={(value) => set('workShiftGeoRadius', value)} style={styles.radius} />
          </SettingsRow>
        </> : null}
      </SettingsSection>
      <PictureFlattener />
    </SettingsForm>;
  }}</SettingsGate>;
}

const styles = StyleSheet.create({
  // PWA `.settings-page--general`: the fields are narrower than the column.
  field: { maxWidth: 470 },
  logoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  logo: { width: 56, height: 56, overflow: 'hidden', borderRadius: 28, borderWidth: 1, borderColor: colors.border, backgroundColor: '#FFFFFF' },
  logoImage: { width: '100%', height: '100%' },
  ghost: { borderColor: 'transparent', backgroundColor: 'transparent' },
  location: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  radius: { width: 128 },
});
const ghostButton = { ...settingsStyles.button, ...styles.ghost };
