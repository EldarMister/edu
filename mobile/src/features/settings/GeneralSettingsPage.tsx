import React from 'react';
import { StyleSheet } from 'react-native';
import { TextInput } from '@/components/typography';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import type { Settings } from '@/services/api/settings';
import type { SettingsView } from '@/navigation/adminWorkspaceNavigation';
import {
  SettingsSwitch, SettingsChecks, SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, settingsStyles,
  useSettingsDraft,
} from './SettingsLayout';

function generalForm(data: Settings) {
  return {
    cafeName: data.cafeName,
    address: data.address,
    phone: data.phone,
    phone2: data.phone2,
    instagram: data.instagram ?? '',
    website: data.website ?? '',
    roundOrderTotal: data.roundOrderTotal ?? false,
    taxesEnabled: data.taxesEnabled ?? false,
    workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
  };
}

/** PWA GeneralSettingsPage: «Общие» → «Настройки компании», реквизиты кафе, общие правила кассы и рабочие смены. */
export function GeneralSettingsPage({ onOpenView }: { onOpenView?: (view: SettingsView) => void }) {
  const draft = useSettingsDraft({ read: generalForm });
  const { form, set } = draft;
  const open = (view: SettingsView) => onOpenView && confirmEditorNavigation(() => onOpenView(view));
  const field = (key: 'cafeName' | 'address' | 'phone' | 'phone2' | 'instagram' | 'website', label: string, placeholder: string,
    props: Partial<React.ComponentProps<typeof TextInput>> = {}) => form ? <TextInput accessibilityLabel={label} value={form[key]}
      placeholder={placeholder} onChangeText={(value) => set(key, value)} style={[settingsStyles.input, styles.field]} {...props} /> : null;
  return <SettingsGate query={draft.settings}>{() => form && <SettingsForm editable={draft.editable}
    dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    <SettingsSection>
      <SettingsRow label="Название кафе" hint={<>
        {'Название, адрес и телефоны печатаются на чеке, если это включено в'} <SettingsLink onPress={() => open('receipt')}>настройках чека</SettingsLink>.
      </>}>
        {field('cafeName', 'Название кафе', 'EDU CAFE')}
      </SettingsRow>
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
            hint="Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены»."
            onChange={(value) => set('workShiftApprovalRequired', value)} />
        </SettingsChecks>
      </SettingsRow>
    </SettingsSection>
  </SettingsForm>}</SettingsGate>;
}

// PWA `.settings-page--general`: the fields are narrower than the column.
const styles = StyleSheet.create({ field: { maxWidth: 470 } });
