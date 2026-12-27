import React, { useState } from 'react';
import { Image, Linking, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PaperView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { Select } from '@/components/Select';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useCashRegisters } from '@/services/api/cashRegisters';
import { useT } from '@/lib/i18n';
import { DEFAULT_RECEIPT_TEXT, formatReceiptPhones, receiptFooterText } from '@/lib/receipt';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useAdminSettings, useTestFiscalConnection, useUpdateSettings, type Settings, type SettingsInput } from '@/services/api/settings';
import type { SettingsView } from '@/navigation/adminWorkspaceNavigation';
import type { ReceiptPrintSettings } from '@/types';
import { receiptLogoAllowed, receiptLogoMime, RECEIPT_LOGO_TYPES } from '@/utils/settingsDraft';
import { colors } from '@/theme';
import { PrintProgramPage, TillProgramPage } from './PrintProgramPage';
import {
  SettingsSwitch, SettingsChecks, SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, settingsStyles,
  useSettingsBackGuard,
} from './SettingsLayout';

const RECEIPT_LIMIT = 120;
const LOGO_ERROR = 'Загрузите PNG, JPG или WEBP размером до 500 КБ.';

type FiscalProvider = '' | 'mock' | 'ekassa' | 'yakassa';
const open = (url: string) => () => { void Linking.openURL(url); };

function receiptForm(settings: Settings) {
  return {
    receiptLanguage: (settings.receiptLanguage === 'ky' ? 'ky' : 'ru') as ReceiptPrintSettings['receiptLanguage'],
    receiptPrintCafeName: settings.receiptPrintCafeName ?? true,
    receiptPrintAddress: settings.receiptPrintAddress ?? true,
    receiptPrintPhone: settings.receiptPrintPhone ?? true,
    receiptAutoPrint: settings.receiptAutoPrint ?? false,
    receiptPrintComment: settings.receiptPrintComment ?? false,
    receiptPrintTaxTotals: settings.receiptPrintTaxTotals ?? false,
    receiptText: settings.receiptText ?? DEFAULT_RECEIPT_TEXT,
    receiptLogoData: settings.receiptLogoData ?? '',
    receiptPrintLogo: settings.receiptPrintLogo ?? true,
    receiptPrintRequestsOnly: settings.receiptPrintRequestsOnly ?? false,
    receiptPrintRegisterId: settings.receiptPrintRegisterId ?? '',
    fiscalProvider: (settings.fiscalProvider ?? '') as FiscalProvider,
  };
}

type ReceiptForm = ReturnType<typeof receiptForm>;
type HeaderFlag = 'receiptPrintCafeName' | 'receiptPrintAddress' | 'receiptPrintPhone';

/** PWA ReceiptSettingsPage: «Чек и ККМ» — печать чека, режим ККМ и подключение фискальной кассы. Only the changed fields are sent. */
export function ReceiptSettingsPage({ onOpenView }: { onOpenView?: (view: SettingsView) => void }) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const editable = canEditSection('settings');
  const settings = useAdminSettings();
  const update = useUpdateSettings();
  const test = useTestFiscalConnection();
  const registers = useCashRegisters(isOwner);
  const push = useNotifications((state) => state.push);
  const [changes, setChanges] = useState<Partial<ReceiptForm>>({});
  const [saveError, setSaveError] = useState('');
  const [readingLogo, setReadingLogo] = useState(false);
  const [tested, setTested] = useState(false);
  // PWA opens the pages of the programs in a new tab: the unsaved changes stay here.
  const [program, setProgram] = useState<'till' | 'print' | null>(null);
  const dirty = Object.keys(changes).length > 0;
  const busy = update.isPending || readingLogo || test.isPending;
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
    if (key === 'fiscalProvider') setTested(false);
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

  async function runTest() {
    setSaveError('');
    setTested(false);
    try {
      const result = await test.mutateAsync();
      if (result.ok) setTested(true);
      else setSaveError(t('Проверка эмуляции не прошла'));
    } catch (failure) {
      setSaveError(apiError(failure));
    }
  }

  async function save() {
    if (!editable || busy || !dirty) return false;
    setSaveError('');
    try {
      // An empty choice turns auto print off; the field is sent only when it was changed (older servers do not know it).
      const { receiptPrintRegisterId, ...rest } = changes;
      await update.mutateAsync((receiptPrintRegisterId === undefined ? rest
        : { ...rest, receiptPrintRegisterId: receiptPrintRegisterId || null }) as SettingsInput);
      markSaved();
      setChanges({});
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (failure) {
      setSaveError(apiError(failure));
      return false;
    }
  }

  if (program === 'till') return <TillProgramPage onBack={() => setProgram(null)} />;
  if (program) return <PrintProgramPage onBack={() => setProgram(null)} onTill={() => setProgram('till')} />;
  return <SettingsGate query={settings}>{() => {
    if (!data || !saved) return null;
    const form = { ...saved, ...changes };
    // A server older than the switch always prints the receipt's own logo.
    const mayHideLogo = data.receiptPrintLogo !== undefined;
    const logo = form.receiptLogoData || data.logoData;
    const footerText = receiptFooterText(form.receiptText, form.receiptLanguage);
    const headerFields: { key: HeaderFlag; label: string; value: string }[] = [
      { key: 'receiptPrintCafeName', label: 'Печатать название заведения', value: data.cafeName },
      { key: 'receiptPrintAddress', label: 'Печатать адрес', value: data.address },
      { key: 'receiptPrintPhone', label: 'Печатать телефон для связи', value: formatReceiptPhones(data.phone, data.phone2) },
    ];
    return <SettingsForm editable={editable} dirty={dirty} saving={busy} onSave={save} error={saveError}>
      <View pointerEvents={busy ? 'none' : 'auto'}>
        <SettingsSection title="Чек">
          <SettingsRow label="Язык чека">
            <Select title="Язык чека" value={form.receiptLanguage} style={settingsStyles.select} disabled={!editable || busy}
              options={[
                { value: 'ru', label: 'Русский' },
                { value: 'ky', label: 'Кыргызча' },
              ]}
              onChange={(value) => set('receiptLanguage', value === 'ky' ? 'ky' : 'ru')} />
          </SettingsRow>

          {/* PWA «Товарный чек»; a server older than these settings does not send them. */}
          {data.receiptAutoPrint !== undefined ? <SettingsRow label="Товарный чек">
            <SettingsChecks>
              <SettingsSwitch label="Автоматически печатать чек при закрытии заказа" checked={form.receiptAutoPrint}
                onChange={(value) => set('receiptAutoPrint', value)} />
              {data.receiptPrintComment !== undefined ? <SettingsSwitch label="Печатать комментарий к чеку" checked={form.receiptPrintComment}
                onChange={(value) => set('receiptPrintComment', value)} /> : null}
              {data.receiptPrintTaxTotals !== undefined ? <SettingsSwitch label="Печатать итоговые суммы по налогам" checked={form.receiptPrintTaxTotals}
                onChange={(value) => set('receiptPrintTaxTotals', value)} /> : null}
            </SettingsChecks>
          </SettingsRow> : null}

          <SettingsRow label="Реквизиты для товарного чека и счёта"
            hint={editable && onOpenView ? <SettingsLink onPress={() => confirmEditorNavigation(() => onOpenView('general'))}>
              Заполнить реквизиты
            </SettingsLink> : undefined}>
            <SettingsChecks>
              {headerFields.map(({ key, label, value }) => <SettingsSwitch key={key} label={label} checked={form[key]}
                hint={value || t('Не указано')} translateHint={false} onChange={(checked) => set(key, checked)} />)}
            </SettingsChecks>
          </SettingsRow>

          <SettingsRow label="Логотип на чеке" hint={!mayHideLogo ? 'PNG, JPG или WEBP размером до 500 КБ.' : form.receiptPrintLogo ? <>
            {'Без своего логотипа печатается логотип из общих настроек.'} {'PNG, JPG или WEBP размером до 500 КБ.'}
          </> : undefined}>
            {mayHideLogo ? <SettingsChecks>
              <SettingsSwitch label="Печатать логотип" checked={form.receiptPrintLogo} onChange={(value) => set('receiptPrintLogo', value)} />
            </SettingsChecks> : null}
            {form.receiptPrintLogo && logo ? <PaperView style={styles.logo}>
              <Image accessibilityLabel={t('Логотип на чеке')} source={{ uri: logo }} resizeMode="contain" style={styles.logoImage} />
            </PaperView> : null}
            {editable && form.receiptPrintLogo ? <View style={[settingsStyles.buttons, styles.logoButtons]}>
              <Button size="md" variant="secondary" title={form.receiptLogoData ? 'Заменить' : 'Загрузить другой'} loading={readingLogo} disabled={update.isPending}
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

          {isOwner ? <SettingsRow label="Автопечать заявок официантов"
            hint={form.receiptPrintRegisterId
              ? 'Счёт или чек сразу выходит на принтере этой кассы, даже если она закрыта ПИН-кодом. Сама печатает касса для Windows; если кассир работает в браузере, установите на этот компьютер программу печати. Что не напечаталось, остаётся заявкой кассиру.'
              : 'Кассир видит заявку на экране кассы, слышит сигнал и нажимает «Напечатать».'}>
            <Select title="Автопечать заявок официантов" value={form.receiptPrintRegisterId} style={settingsStyles.select}
              disabled={!editable || busy || registers.isPending}
              options={[
                { value: '', label: 'Выключена: заявкой кассиру' },
                ...(registers.data ?? []).map((register) => ({ value: register.id, label: register.name, translate: false })),
              ]}
              onChange={(value) => set('receiptPrintRegisterId', value)} />
            {form.receiptPrintRegisterId ? <View style={[settingsStyles.buttons, styles.logoButtons]}>
              <Button size="md" variant="secondary" title="Касса для Windows" style={settingsStyles.button} onPress={() => setProgram('till')} />
              <Button size="md" variant="secondary" title="Программа печати" style={settingsStyles.button} onPress={() => setProgram('print')} />
            </View> : null}
          </SettingsRow> : null}
        </SettingsSection>

        <SettingsSection title="ККМ">
          <SettingsRow label="Режим ККМ"
            hint={form.fiscalProvider === 'mock' ? 'Эмуляция формирует тестовый чек для проверки печати.' : undefined}>
            <Select<FiscalProvider> title="Режим ККМ" value={form.fiscalProvider} style={settingsStyles.select}
              disabled={!editable || busy}
              options={[
                { value: '', label: 'Выключена' },
                { value: 'mock', label: 'Эмуляция' },
                ...(saved.fiscalProvider === 'ekassa'
                  ? [{ value: 'ekassa' as const, label: 'eKassa · ' + t('Ожидает подключения'), translate: false, disabled: true }] : []),
                ...(saved.fiscalProvider === 'yakassa'
                  ? [{ value: 'yakassa' as const, label: 'YaKassa · ' + t('Ожидает подключения'), translate: false, disabled: true }] : []),
              ]}
              onChange={(value) => set('fiscalProvider', value === 'mock' ? 'mock' : '')} />
          </SettingsRow>
          {editable && isOwner && saved.fiscalProvider === 'mock' && changes.fiscalProvider === undefined ? <SettingsRow label="Проверка"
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
      </View>
    </SettingsForm>;
  }}</SettingsGate>;
}

const styles = StyleSheet.create({
  logo: { height: 80, maxWidth: 240, marginVertical: 8, padding: 8, borderRadius: 6, backgroundColor: '#FFFFFF' },
  logoImage: { width: '100%', height: '100%' },
  logoButtons: { marginTop: 8 },
  ghost: { borderColor: 'transparent', backgroundColor: 'transparent' },
  note: { paddingTop: 8 },
  link: { color: colors.primary },
});
