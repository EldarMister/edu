import React, { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { PaperView, View } from '@/components/themed';
import { TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { Select } from '@/components/Select';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { DEFAULT_RECEIPT_TEXT, formatReceiptPhones, receiptFooterText } from '@/lib/receipt';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useAdminSettings, useUpdateSettings, type Settings, type SettingsInput } from '@/services/api/settings';
import type { SettingsView } from '@/navigation/adminWorkspaceNavigation';
import type { ReceiptPrintSettings } from '@/types';
import { receiptLogoAllowed, receiptLogoMime, RECEIPT_LOGO_TYPES } from '@/utils/settingsDraft';
import {
  SettingsCheck, SettingsChecks, SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, settingsStyles,
  useSettingsBackGuard,
} from './SettingsLayout';

const RECEIPT_LIMIT = 120;
const LOGO_ERROR = 'Загрузите PNG, JPG или WEBP размером до 500 КБ.';

function receiptForm(settings: Settings) {
  return {
    receiptLanguage: (settings.receiptLanguage === 'ky' ? 'ky' : 'ru') as ReceiptPrintSettings['receiptLanguage'],
    receiptPrintCafeName: settings.receiptPrintCafeName ?? true,
    receiptPrintAddress: settings.receiptPrintAddress ?? true,
    receiptPrintPhone: settings.receiptPrintPhone ?? true,
    receiptText: settings.receiptText ?? DEFAULT_RECEIPT_TEXT,
    receiptLogoData: settings.receiptLogoData ?? '',
    receiptPrintRequestsOnly: settings.receiptPrintRequestsOnly ?? false,
  };
}

type ReceiptForm = ReturnType<typeof receiptForm>;
type HeaderFlag = 'receiptPrintCafeName' | 'receiptPrintAddress' | 'receiptPrintPhone';

/** PWA ReceiptSettingsPage: «Чек» → «Настройки чека». Only the changed fields are sent. */
export function ReceiptSettingsPage({ onOpenView }: { onOpenView?: (view: SettingsView) => void }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const editable = canEditSection('settings');
  const settings = useAdminSettings();
  const update = useUpdateSettings();
  const push = useNotifications((state) => state.push);
  const [changes, setChanges] = useState<Partial<ReceiptForm>>({});
  const [saveError, setSaveError] = useState('');
  const [readingLogo, setReadingLogo] = useState(false);
  const dirty = Object.keys(changes).length > 0;
  const busy = update.isPending || readingLogo;
  const { markSaved } = useEditorDirty(editable && dirty, save);
  useSettingsBackGuard(editable && dirty, () => {
    setChanges({});
    setSaveError('');
  });

  const data = settings.data;
  const saved = data ? receiptForm(data) : null;

  function set<K extends keyof ReceiptForm>(key: K, value: ReceiptForm[K]) {
    if (!saved) return;
    setSaveError('');
    setChanges((current) => {
      const next = { ...current };
      if (value === saved[key]) delete next[key];
      else next[key] = value;
      return next;
    });
  }

  // PWA chooseLogo: PNG, JPG or WEBP up to 500 KB, otherwise an inline error.
  async function chooseLogo() {
    setReadingLogo(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: [...RECEIPT_LOGO_TYPES], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = result.assets[0];
      const info = file.size == null ? await FileSystem.getInfoAsync(file.uri) : null;
      const size = file.size ?? (info?.exists ? info.size : undefined);
      const mime = receiptLogoMime(file.mimeType, file.name);
      if (!mime || !receiptLogoAllowed(mime, size)) {
        setSaveError(t(LOGO_ERROR));
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      if (!receiptLogoAllowed(mime, Math.floor(base64.length * 3 / 4))) {
        setSaveError(t(LOGO_ERROR));
        return;
      }
      set('receiptLogoData', `data:${mime};base64,${base64}`);
    } catch (failure) {
      setSaveError(apiError(failure));
    } finally {
      setReadingLogo(false);
    }
  }

  async function save() {
    if (!editable || busy || !dirty) return false;
    setSaveError('');
    try {
      await update.mutateAsync(changes as SettingsInput);
      markSaved();
      setChanges({});
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (failure) {
      setSaveError(apiError(failure));
      return false;
    }
  }

  return <SettingsGate query={settings}>{() => {
    if (!data || !saved) return null;
    const form = { ...saved, ...changes };
    const footerText = receiptFooterText(form.receiptText, form.receiptLanguage);
    const headerFields: { key: HeaderFlag; label: string; value: string }[] = [
      { key: 'receiptPrintCafeName', label: 'Печатать название заведения', value: data.cafeName },
      { key: 'receiptPrintAddress', label: 'Печатать адрес', value: data.address },
      { key: 'receiptPrintPhone', label: 'Печатать телефон для связи', value: formatReceiptPhones(data.phone, data.phone2) },
    ];
    return <SettingsForm editable={editable} dirty={dirty} saving={busy} onSave={save} error={saveError}>
      <View pointerEvents={busy ? 'none' : 'auto'}>
        <SettingsSection>
          <SettingsRow label="Язык чека">
            <Select title="Язык чека" value={form.receiptLanguage} style={settingsStyles.select} disabled={!editable || busy}
              options={[
                { value: 'ru', label: 'Русский' },
                { value: 'ky', label: 'Кыргызча' },
              ]}
              onChange={(value) => set('receiptLanguage', value === 'ky' ? 'ky' : 'ru')} />
          </SettingsRow>

          <SettingsRow label="Реквизиты для товарного чека и счёта"
            hint={editable && onOpenView ? <SettingsLink onPress={() => confirmEditorNavigation(() => onOpenView('general'))}>
              Заполнить реквизиты
            </SettingsLink> : undefined}>
            <SettingsChecks>
              {headerFields.map(({ key, label, value }) => <SettingsCheck key={key} label={label} checked={form[key]}
                hint={value || t('Не указано')} translateHint={false} onChange={(checked) => set(key, checked)} />)}
            </SettingsChecks>
          </SettingsRow>

          <SettingsRow label="Логотип на чеке" hint="PNG, JPG или WEBP размером до 500 КБ.">
            {form.receiptLogoData ? <PaperView style={styles.logo}>
              <Image accessibilityLabel={t('Логотип на чеке')} source={{ uri: form.receiptLogoData }} resizeMode="contain" style={styles.logoImage} />
            </PaperView> : null}
            {editable ? <View style={settingsStyles.buttons}>
              <Button size="md" variant="secondary" title="Загрузить логотип" loading={readingLogo} disabled={update.isPending}
                style={settingsStyles.button} onPress={() => void chooseLogo()} />
              {form.receiptLogoData ? <Button size="md" variant="secondary" title="Удалить логотип" disabled={busy}
                style={{ ...settingsStyles.button, ...styles.ghost }} onPress={() => set('receiptLogoData', '')} /> : null}
            </View> : null}
          </SettingsRow>

          <SettingsRow label="Текст в чеке" hint={`${footerText.length}/${RECEIPT_LIMIT}`}>
            <TextInput accessibilityLabel="Текст в чеке" value={footerText} multiline maxLength={RECEIPT_LIMIT}
              editable={!busy} onChangeText={(value) => set('receiptText', value.slice(0, RECEIPT_LIMIT))}
              style={[settingsStyles.input, settingsStyles.textArea]} />
          </SettingsRow>

          {isOwner ? <SettingsRow label="Список печати счетов и чеков">
            <Select title="Список печати счетов и чеков" value={form.receiptPrintRequestsOnly ? 'requests' : 'all'}
              style={settingsStyles.select} disabled={!editable || busy}
              options={[
                { value: 'all', label: 'Все доступные счета и чеки' },
                { value: 'requests', label: 'Только по заявкам официантов' },
              ]}
              onChange={(value) => set('receiptPrintRequestsOnly', value === 'requests')} />
          </SettingsRow> : null}
        </SettingsSection>
      </View>
    </SettingsForm>;
  }}</SettingsGate>;
}

const styles = StyleSheet.create({
  logo: { height: 80, maxWidth: 240, marginBottom: 8, padding: 8, borderRadius: 6, backgroundColor: '#FFFFFF' },
  logoImage: { width: '100%', height: '100%' },
  ghost: { borderColor: 'transparent', backgroundColor: 'transparent' },
});
