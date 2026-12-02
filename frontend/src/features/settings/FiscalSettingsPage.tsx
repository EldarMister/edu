import { useState } from 'react';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { WorkspacePending } from '../admin/components/WorkspacePending';
import { useAdminSettings, useTestFiscalConnection, useUpdateSettings } from './api';
import { SettingsForm, SettingsRow, SettingsSection } from './SettingsLayout';

type Mode = '' | 'mock';

export function FiscalSettingsPage() {
  const t = useT();
  const { canEditSection, isOwner } = usePermissions();
  const editable = canEditSection('settings');
  const settings = useAdminSettings();
  const update = useUpdateSettings();
  const test = useTestFiscalConnection();
  const push = useNotifications((state) => state.push);
  const [draft, setDraft] = useState<Mode>();
  const [error, setError] = useState('');
  const [tested, setTested] = useState(false);
  const saved = settings.data?.fiscalProvider ?? '';
  const mode = draft ?? saved;
  const dirty = draft !== undefined && (draft !== saved || update.isPending);
  const { markSaved } = useEditorDirty(editable && dirty, save);

  if (settings.isPending) return <WorkspacePending />;
  if (settings.error) return <p role="alert" className="text-sm text-danger">{apiError(settings.error)}</p>;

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

  return (
    <SettingsForm editable={editable} dirty={dirty} saving={update.isPending || test.isPending} onSave={save} error={error}>
      <SettingsSection>
        <SettingsRow label="Режим ККМ"
          hint={mode === 'mock' ? t('Эмуляция формирует тестовый чек для проверки печати.') : undefined}>
          <select className="input" aria-label={t('Режим ККМ')} value={mode}
            disabled={!editable || update.isPending || test.isPending}
            onChange={(event) => {
              setDraft(event.target.value === 'mock' ? 'mock' : '');
              setError('');
              setTested(false);
            }}>
            <option value="">{t('Выключена')}</option>
            <option value="mock">{t('Эмуляция')}</option>
            {saved === 'ekassa' && <option value="ekassa" disabled>eKassa · {t('Ожидает подключения')}</option>}
            {saved === 'yakassa' && <option value="yakassa" disabled>YaKassa · {t('Ожидает подключения')}</option>}
          </select>
        </SettingsRow>
        {editable && isOwner && saved === 'mock' && !dirty && <SettingsRow label="Проверка"
          hint={tested ? <span role="status">{t('Эмуляция работает')}</span> : undefined} hintTone="success">
          <button type="button" className="btn-secondary btn-md" disabled={test.isPending} onClick={() => void runTest()}>
            {test.isPending ? t('Проверка…') : t('Проверить эмуляцию')}
          </button>
        </SettingsRow>}
      </SettingsSection>

      <SettingsSection title="Подключение кассы">
        <SettingsRow label="NewCas" hint={<a href="https://support.goodoo.kg/knowledgebase.php?article=8" target="_blank" rel="noreferrer">
          NewCas · {t('Установка FiscalCore для Windows')}
        </a>}>
          <p className="pt-2 text-text-secondary">
            {t('Для смарт-карты NewCas использует FiscalCore на кассовом компьютере. Для подключения к EDU POS нужны модель считывателя и версия фискального сервиса.')}
          </p>
        </SettingsRow>
        <SettingsRow label="eKassa и YaKassa" hint={<span className="flex flex-wrap gap-3">
          <a href="https://ekassa.kg/api/" target="_blank" rel="noreferrer">eKassa API</a>
          <a href="https://yakassa.kg/blog/integracziya-onlajn-kassy-s-vashej-sistemoj-uchyota-kak-eto-rabotaeta/" target="_blank" rel="noreferrer">YaKassa API</a>
        </span>}>
          <p className="pt-2 text-text-secondary">{t('Для подключения eKassa или YaKassa нужны спецификация API и тестовый доступ к кассе.')}</p>
        </SettingsRow>
      </SettingsSection>
    </SettingsForm>
  );
}
