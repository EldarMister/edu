import React, { useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { Select } from '@/components/Select';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useAdminSettings, useTestFiscalConnection, useUpdateSettings } from '@/services/api/settings';
import { colors } from '@/theme';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, settingsStyles, useSettingsBackGuard } from './SettingsLayout';

type Mode = '' | 'mock';
type Provider = Mode | 'ekassa' | 'yakassa';

const open = (url: string) => () => { void Linking.openURL(url); };

/** PWA FiscalSettingsPage: «ККМ» — режим кассы, проверка эмуляции и подключение фискальной кассы. */
export function FiscalSettingsPage() {
  const t = useT();
  const { canEditSection } = usePermissions();
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const editable = canEditSection('settings');
  const settings = useAdminSettings();
  const update = useUpdateSettings();
  const test = useTestFiscalConnection();
  const push = useNotifications((state) => state.push);
  const [draft, setDraft] = useState<Mode>();
  const [error, setError] = useState('');
  const [tested, setTested] = useState(false);
  const saved = (settings.data?.fiscalProvider ?? '') as Provider;
  const mode: Provider = draft ?? saved;
  const dirty = draft !== undefined && (draft !== saved || update.isPending);
  const { markSaved } = useEditorDirty(editable && dirty, save);
  useSettingsBackGuard(editable && dirty, () => {
    setDraft(undefined);
    setError('');
  });

  async function save() {
    if (!editable || !dirty || draft === undefined || update.isPending || test.isPending) return false;
    setError('');
    try {
      await update.mutateAsync({ fiscalProvider: draft });
      markSaved();
      setDraft(undefined);
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    }
  }

  async function runTest() {
    setError('');
    setTested(false);
    try {
      const result = await test.mutateAsync();
      if (result.ok) setTested(true);
      else setError(t('Проверка эмуляции не прошла'));
    } catch (failure) {
      setError(apiError(failure));
    }
  }

  return <SettingsGate query={settings}>{() => <SettingsForm editable={editable} dirty={dirty}
    saving={update.isPending || test.isPending} onSave={save} error={error}>
    <SettingsSection>
      <SettingsRow label="Режим ККМ" hint={mode === 'mock' ? 'Эмуляция формирует тестовый чек для проверки печати.' : undefined}>
        <Select<Provider> title="Режим ККМ" value={mode} style={settingsStyles.select}
          disabled={!editable || update.isPending || test.isPending}
          options={[
            { value: '', label: 'Выключена' },
            { value: 'mock', label: 'Эмуляция' },
            ...(saved === 'ekassa' ? [{ value: 'ekassa' as const, label: 'eKassa · ' + t('Ожидает подключения'), translate: false, disabled: true }] : []),
            ...(saved === 'yakassa' ? [{ value: 'yakassa' as const, label: 'YaKassa · ' + t('Ожидает подключения'), translate: false, disabled: true }] : []),
          ]}
          onChange={(value) => {
            setDraft(value === 'mock' ? 'mock' : '');
            setError('');
            setTested(false);
          }} />
      </SettingsRow>
      {editable && isOwner && saved === 'mock' && !dirty ? <SettingsRow label="Проверка"
        hint={tested ? 'Эмуляция работает' : undefined} hintTone="success">
        <Button size="md" variant="secondary" title={test.isPending ? 'Проверка…' : 'Проверить эмуляцию'} disabled={test.isPending}
          style={{ ...settingsStyles.button, alignSelf: 'flex-start' }} onPress={() => void runTest()} />
      </SettingsRow> : null}
    </SettingsSection>

    <SettingsSection title="Подключение кассы">
      <SettingsRow label="NewCas" hint={<Text accessibilityRole="link" style={styles.link}
        onPress={open('https://support.goodoo.kg/knowledgebase.php?article=8')}>NewCas · {t('Установка FiscalCore для Windows')}</Text>}>
        <Text style={[settingsStyles.muted, styles.note]} translate>
          Для смарт-карты NewCas использует FiscalCore на кассовом компьютере. Для подключения к EDU POS нужны модель считывателя и версия фискального сервиса.
        </Text>
      </SettingsRow>
      <SettingsRow label="eKassa и YaKassa" hint={<>
        <Text accessibilityRole="link" style={styles.link} onPress={open('https://ekassa.kg/api/')}>eKassa API</Text>
        {'   '}
        <Text accessibilityRole="link" style={styles.link}
          onPress={open('https://yakassa.kg/blog/integracziya-onlajn-kassy-s-vashej-sistemoj-uchyota-kak-eto-rabotaeta/')}>YaKassa API</Text>
      </>}>
        <Text style={[settingsStyles.muted, styles.note]} translate>
          Для подключения eKassa или YaKassa нужны спецификация API и тестовый доступ к кассе.
        </Text>
      </SettingsRow>
    </SettingsSection>
  </SettingsForm>}</SettingsGate>;
}

const styles = StyleSheet.create({
  note: { paddingTop: 8 },
  link: { color: colors.primary },
});
