import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ScrollView, View, PaperView } from '@/components/themed';
import React, { useEffect, useState } from 'react';
import { BackHandler, Clipboard, Image, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useThemeColor } from '@/theme/runtime';
import { Text, TextInput } from '@/components/typography';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Location from 'expo-location';
import { Button, Card, Toggle } from '@/components/ui';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, fontSize, radius, spacing } from '@/theme';
import { API_BASE, WEB_URL } from '@/config/env';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import type { Locale } from '@/store/locale';
import {
  useAdminSettings,
  useTestFiscalConnection,
  useUpdateSettings,
  useGenerateDeliveryApiKey,
  usePaymentSettlementAccounts,
  resolveQrSrc,
  type Settings,
  type SettingsInput,
} from '@/services/api/settings';
import { useAuth } from '@/store/auth';
import {
  changedSettingsFields, geoCoordinate, mergeSavedSettingsDraft, parseProcessingFeeRate, receiptLogoAllowed, receiptLogoMime,
  RECEIPT_LOGO_TYPES,
} from '@/utils/settingsDraft';
import { DEFAULT_RECEIPT_TEXT, formatReceiptPhones, receiptFooterText } from '@/lib/receipt';
import { DEFAULT_WAITER_PERMISSIONS, type WaiterOrderPermissions } from '@/lib/order-permissions';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import { WarehouseAccountingSettings } from './WarehouseAccountingSettings';
import { FormCheckbox } from '@/components/FormCheckbox';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { CashHandoverSetting, CashShiftSettings } from '@/features/cash-shifts/CashShiftControls';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import type { SettingsView } from '@/navigation/adminWorkspaceNavigation';
import type { ReceiptPrintSettings } from '@/types';

type FiscalProvider = '' | 'ekassa' | 'yakassa' | 'mock';
type QueueMode = 'table' | 'number';

type Form = ReceiptPrintSettings & {
  receiptLogoData: string;
  receiptPrintRequestsOnly: boolean;
  roundOrderTotal: boolean;
  workShiftApprovalRequired: boolean;
  taxesEnabled: boolean;
  waiterOrderPermissions: WaiterOrderPermissions;
  cafeName: string;
  address: string;
  phone: string;
  phone2: string;
  instagram: string;
  website: string;
  receiptText: string;
  language: Locale;
  payQr: boolean;
  payCash: boolean;
  payCard: boolean;
  cardProcessingFeeRate: string;
  qrProcessingFeeRate: string;
  cardSettlementAccountId: string;
  qrSettlementAccountId: string;
  cashCollectionAccountId: string;
  deliveryEnabled: boolean;
  qrImageUrl: string | null;
  qrGeoEnabled: boolean;
  qrGeoLat: string;
  qrGeoLng: string;
  qrGeoRadius: string;
  queueDisplayEnabled: boolean;
  queueDisplayMode: QueueMode;
  fiscalProvider: FiscalProvider;
};

const RECEIPT_LIMIT = 120;
const LANG_OPTIONS: { value: Locale; label: string }[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'ky', label: 'Кыргызча' },
];
const QUEUE_OPTIONS: { value: QueueMode; label: string }[] = [
  { value: 'table', label: 'Номера столов' },
  { value: 'number', label: 'Номера заказов' },
];
const FISCAL_OPTIONS: { value: FiscalProvider; label: string }[] = [
  { value: '', label: 'Выключена' },
  { value: 'mock', label: 'Эмуляция' },
];

const toNumberOrNull = (value: string) => {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
};

function settingsForm(data: Settings): Form {
  return {
    waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
    cafeName: data.cafeName, address: data.address, phone: data.phone, phone2: data.phone2,
    instagram: data.instagram ?? '', website: data.website ?? '', receiptText: data.receiptText ?? DEFAULT_RECEIPT_TEXT,
    language: data.language, payQr: data.payQr, payCash: data.payCash, payCard: data.payCard,
    cardProcessingFeeRate: String(data.cardProcessingFeeRate ?? 0), qrProcessingFeeRate: String(data.qrProcessingFeeRate ?? 0),
    cardSettlementAccountId: data.cardSettlementAccountId ?? '', qrSettlementAccountId: data.qrSettlementAccountId ?? '',
    cashCollectionAccountId: data.cashCollectionAccountId ?? '',
    deliveryEnabled: data.deliveryEnabled, qrImageUrl: data.qrImageUrl,
    qrGeoEnabled: data.qrGeoEnabled, qrGeoLat: data.qrGeoLat != null ? String(data.qrGeoLat) : '',
    qrGeoLng: data.qrGeoLng != null ? String(data.qrGeoLng) : '', qrGeoRadius: String(data.qrGeoRadius),
    queueDisplayEnabled: data.queueDisplayEnabled, queueDisplayMode: data.queueDisplayMode,
    fiscalProvider: (data.fiscalProvider ?? '') as FiscalProvider,
    receiptLanguage: data.receiptLanguage === 'ky' ? 'ky' : 'ru',
    receiptPrintCafeName: data.receiptPrintCafeName ?? true,
    receiptPrintAddress: data.receiptPrintAddress ?? true,
    receiptPrintPhone: data.receiptPrintPhone ?? true,
    receiptLogoData: data.receiptLogoData ?? '',
    receiptPrintRequestsOnly: data.receiptPrintRequestsOnly ?? false,
    taxesEnabled: data.taxesEnabled ?? false,
    roundOrderTotal: data.roundOrderTotal ?? false,
    workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
  };
}

/**
 * Настройки владельца — порт PWA SettingsPage / ReceiptSettingsPage / FiscalSettingsPage.
 * Unsaved changes are guarded by the shared EditorNavigationGuard (useEditorDirty).
 */
export type SettingsNavigationGuard = (next: () => void) => void;
type SettingsProps = {
  view: SettingsView;
  /** @deprecated settings register with useEditorDirty; kept for older callers. */
  navigationGuard?: React.MutableRefObject<SettingsNavigationGuard | null>;
  /** Switch the settings tab (PWA «Заполнить реквизиты» link). */
  onOpenView?: (view: SettingsView) => void;
  focusCashShiftSettings?: boolean;
};

export function SettingsScreen(props: SettingsProps) {
  const { canSection } = usePermissions();
  return canSection('settings') ? <CafeSettingsScreen {...props} /> : <AppearanceSettings />;
}

function AppearanceSettings() {
  return <View style={{ flex: 1, backgroundColor: colors.background }}>
    <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm }}><Card><ThemeSwitch /></Card></View>
  </View>;
}

// PWA ReceiptSettingsPage has no printer block: the test print lives in the admin profile (AdminProfileScreen).

function CafeSettingsScreen({ view, onOpenView, focusCashShiftSettings }: SettingsProps) {
  const t = useT();
  const settingsScroll = React.useRef<ScrollView>(null);
  const settingsContent = React.useRef<View>(null);
  const cashShiftSettings = React.useRef<View>(null);
  const focusCashShifts = React.useCallback(() => {
    if (!focusCashShiftSettings) return;
    const content = settingsContent.current;
    if (!content) return;
    cashShiftSettings.current?.measureLayout(content, (_, y) => settingsScroll.current?.scrollTo({ y, animated: false }));
  }, [focusCashShiftSettings]);
  React.useEffect(focusCashShifts, [focusCashShifts]);
  const { canAction, canEditSection, canSection } = usePermissions();
  const { width } = useWindowDimensions();
  const narrow = width < 640;
  const desktop = width >= 1024;
  const [gridWidth, setGridWidth] = useState(0);
  const { data, isLoading, isError, error } = useAdminSettings();
  const update = useUpdateSettings();
  const testFiscal = useTestFiscalConnection();
  const deliveryKey = useGenerateDeliveryApiKey();
  const isOwner = useAuth((s) => s.user?.role === 'OWNER');
  const settlementAccounts = usePaymentSettlementAccounts(isOwner && view === 'general');
  const editable = canEditSection('settings');
  const userId = useAuth((s) => s.user?.id);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const push = useNotifications((state) => state.push);
  const [form, setForm] = useState<Form | null>(null);
  const [dirty, setDirty] = useState(false);
  const [fiscalCheck, setFiscalCheck] = useState<'ok' | null>(null);
  // PWA ReceiptSettingsPage / FiscalSettingsPage report save and validation errors inline (role="alert").
  const [saveError, setSaveError] = useState('');
  const baseline = React.useRef<{ settingsId: string; userId?: string; form: Form } | null>(null);
  const formRef = React.useRef(form);
  formRef.current = form;

  useEffect(() => {
    if (!data) return;
    const contextChanged = baseline.current?.settingsId !== data.id || baseline.current?.userId !== userId;
    if (dirty && !contextChanged) return;
    const next = settingsForm(data);
    baseline.current = { settingsId: data.id, userId, form: next };
    formRef.current = next;
    setForm(next);
    setDirty(false);
    setFiscalCheck(null);
    if (contextChanged) setGeneratedKey(null);
  }, [data, dirty, userId]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    if (!editable) return;
    setSaveError('');
    setForm((current) => {
      if (!current) return current;
      const next = { ...current, [key]: value };
      if (!next.payQr && !next.payCash && !next.payCard) {
        push({
          message: t('Должен быть включён хотя бы один способ оплаты'),
          type: 'error',
          at: new Date().toISOString(),
        });
        return current;
      }
      setDirty(true);
      if (key === 'fiscalProvider') setFiscalCheck(null);
      return next;
    });
  };

  const toSettingsInput = (source: Form): SettingsInput => ({
    waiterOrderPermissions: source.waiterOrderPermissions,
    cafeName: source.cafeName,
    address: source.address,
    phone: source.phone,
    phone2: source.phone2,
    instagram: source.instagram,
    website: source.website,
    receiptText: source.receiptText,
    receiptLanguage: source.receiptLanguage,
    receiptPrintCafeName: source.receiptPrintCafeName,
    receiptPrintAddress: source.receiptPrintAddress,
    receiptPrintPhone: source.receiptPrintPhone,
    receiptLogoData: source.receiptLogoData,
    ...(isOwner ? { receiptPrintRequestsOnly: source.receiptPrintRequestsOnly } : {}),
    taxesEnabled: source.taxesEnabled,
    roundOrderTotal: source.roundOrderTotal,
    workShiftApprovalRequired: source.workShiftApprovalRequired,
    language: source.language,
    payQr: source.payQr,
    payCash: source.payCash,
    payCard: source.payCard,
    ...(isOwner ? {
      cardProcessingFeeRate: parseProcessingFeeRate(source.cardProcessingFeeRate) ?? undefined,
      qrProcessingFeeRate: parseProcessingFeeRate(source.qrProcessingFeeRate) ?? undefined,
      cardSettlementAccountId: source.cardSettlementAccountId || null,
      qrSettlementAccountId: source.qrSettlementAccountId || null,
      cashCollectionAccountId: source.cashCollectionAccountId || null,
    } : {}),
    deliveryEnabled: source.deliveryEnabled,
    qrImageUrl: source.qrImageUrl ?? '',
    qrGeoEnabled: source.qrGeoEnabled,
    qrGeoLat: toNumberOrNull(source.qrGeoLat),
    qrGeoLng: toNumberOrNull(source.qrGeoLng),
    qrGeoRadius: Math.max(20, Number(source.qrGeoRadius) || 150),
    queueDisplayEnabled: source.queueDisplayEnabled,
    queueDisplayMode: source.queueDisplayMode,
    fiscalProvider: source.fiscalProvider,
  });

  async function createDeliveryKey() {
    try { const result = await deliveryKey.mutateAsync(); setGeneratedKey(result.apiKey); push({ message: t('Новый API-ключ создан. Скопируйте его сейчас.'), type: 'success', at: new Date().toISOString() }); }
    catch (err) { push({ message: apiError(err), type: 'error', at: new Date().toISOString() }); }
  }
  async function pickQrImage() {
    setUploading(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'image/webp'], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = result.assets[0];
      if (file.mimeType && !['image/png', 'image/jpeg', 'image/webp'].includes(file.mimeType)) {
        push({ message: 'Поддерживаются только PNG, JPG или WEBP', type: 'error', at: new Date().toISOString() });
        return;
      }
      if (file.size && file.size > 2 * 1024 * 1024) {
        push({ message: 'Файл слишком большой (макс. 2 МБ)', type: 'error', at: new Date().toISOString() });
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      // PWA QrPaymentCard: the QR code is saved immediately, outside the settings draft.
      await update.mutateAsync({ qrImageUrl: `data:${file.mimeType || 'image/png'};base64,${base64}` });
      push({ message: 'QR-код сохранён', type: 'success', at: new Date().toISOString() });
    } catch (err) { push({ message: apiError(err), type: 'error', at: new Date().toISOString() }); }
    finally { setUploading(false); }
  }
  async function deleteQrImage() {
    setUploading(true);
    try {
      await update.mutateAsync({ qrImageUrl: '' });
      push({ message: 'QR-код удалён', type: 'danger', at: new Date().toISOString() });
    } catch (err) { push({ message: apiError(err), type: 'error', at: new Date().toISOString() }); }
    finally { setUploading(false); }
  }
  async function pickReceiptLogo() {
    setUploading(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: [...RECEIPT_LOGO_TYPES], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = result.assets[0];
      const info = file.size == null ? await FileSystem.getInfoAsync(file.uri) : null;
      const size = file.size ?? (info?.exists ? info.size : undefined);
      const mime = receiptLogoMime(file.mimeType, file.name);
      // PWA ReceiptSettingsPage.chooseLogo: PNG/JPG/WEBP up to 500 KB, otherwise an inline error.
      if (!mime || !receiptLogoAllowed(mime, size)) {
        setSaveError(t('Загрузите PNG, JPG или WEBP размером до 500 КБ.'));
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      if (!receiptLogoAllowed(mime, Math.floor(base64.length * 3 / 4))) {
        setSaveError(t('Загрузите PNG, JPG или WEBP размером до 500 КБ.'));
        return;
      }
      set('receiptLogoData', `data:${mime};base64,${base64}`);
    } catch (err) {
      setSaveError(apiError(err));
    } finally {
      setUploading(false);
    }
  }

  // PWA captureLocation: fix the cafe coordinates from the owner's device position (6 decimals, 10 s timeout).
  async function locate() {
    setLocating(true);
    try {
      if (!await Location.hasServicesEnabledAsync().catch(() => false)) {
        push({ message: t('Геолокация недоступна на этом устройстве'), type: 'error', at: new Date().toISOString() });
        return;
      }
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('location-permission');
      let timer: ReturnType<typeof setTimeout> | undefined;
      const position = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('location-timeout')), 10_000); }),
      ]).finally(() => clearTimeout(timer));
      const lat = geoCoordinate(position.coords.latitude);
      const lng = geoCoordinate(position.coords.longitude);
      setSaveError('');
      setForm((current) => current ? { ...current, qrGeoLat: String(lat), qrGeoLng: String(lng) } : current);
      setDirty(true);
      push({ message: t('Координаты получены. Нажмите «Сохранить изменения»'), type: 'success', at: new Date().toISOString() });
    } catch {
      push({ message: t('Не удалось получить геолокацию. Разрешите доступ.'), type: 'error', at: new Date().toISOString() });
    } finally { setLocating(false); }
  }

  const copyText = (value: string, message: string) => {
    try {
      Clipboard.setString(value);
      push({ message: t(message), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  const validFees = !form || (parseProcessingFeeRate(form.cardProcessingFeeRate) !== null
    && parseProcessingFeeRate(form.qrProcessingFeeRate) !== null);

  const inlineErrors = view !== 'general';
  const saveSettings = async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!form || !editable || !dirty || update.isPending || uploading || testFiscal.isPending || !validFees) return false;
    const submitted = form;
    const settingsId = data?.id;
    setSaveError('');
    try {
      const body = toSettingsInput(submitted);
      const patch = baseline.current ? changedSettingsFields(body, toSettingsInput(baseline.current.form)) : body;
      const saved = await update.mutateAsync(patch);
      if (useAuth.getState().user?.id !== userId || baseline.current?.settingsId !== settingsId) return false;
      const savedForm = settingsForm(saved);
      const next = mergeSavedSettingsDraft(submitted, formRef.current ?? submitted, savedForm);
      baseline.current = { settingsId: saved.id, userId, form: savedForm };
      formRef.current = next.form;
      setForm(next.form);
      setDirty(next.dirty);
      if (!silent) {
        push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      }
      return true;
    } catch (err) {
      if (inlineErrors) setSaveError(apiError(err));
      else push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
      return false;
    }
  };

  // PWA FiscalSettingsPage.runTest: the result stays inline next to the buttons.
  const runFiscalCheck = async () => {
    setSaveError('');
    setFiscalCheck(null);
    try {
      const res = await testFiscal.mutateAsync();
      if (res.ok) setFiscalCheck('ok');
      else setSaveError(t('Проверка эмуляции не прошла'));
    } catch (err) {
      setSaveError(apiError(err));
    }
  };

  // PWA SettingsPage / ReceiptSettingsPage / FiscalSettingsPage: useEditorDirty(editable && dirty, save).
  useEditorDirty(editable && dirty, () => saveSettings());

  // Android back on a dirty form asks the shared unsaved-changes dialog; leaving restores the saved values.
  React.useEffect(() => {
    if (!dirty || !editable) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      confirmEditorNavigation(() => {
        setDirty(false);
        setSaveError('');
        if (baseline.current) {
          formRef.current = baseline.current.form;
          setForm(baseline.current.form);
        }
      });
      return true;
    });
    return () => back.remove();
  }, [dirty, editable]);

  if (isLoading) return <AdminLoadingSkeleton layout="form" />;

  if (isError || !data) {
    return (
      <View style={{ flex: 1 }}>
        <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{apiError(error)}</Text></View>
      </View>
    );
  }

  if (!form) return <AdminLoadingSkeleton layout="form" />;

  const noMethod = !form.payQr && !form.payCash && !form.payCard;
  const queueUrl = data.queueDisplayCode ? `${WEB_URL}/q/${data.queueDisplayCode}` : '';

  return (
    <AnchoredSelectScope><ScrollView ref={settingsScroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {!editable ? <Text style={styles.helper} translate>Настройки доступны только для просмотра.</Text> : null}
      <View ref={settingsContent} collapsable={false} style={{ gap: spacing.md }} pointerEvents={editable ? 'auto' : 'none'} accessibilityState={{ disabled: !editable }}>
      {view === 'general' ? <>
      <Card style={styles.card}>
        <Text style={styles.sectionTitle} translate>Настройки кассы</Text>
        {/* PWA SettingsPage «Настройки кассы»: two native checkboxes, the tax note as a separate paragraph. */}
        <FormCheckbox checked={form.roundOrderTotal} alignTop gap={12} accessibilityLabel="Округлять сумму заказа"
          onChange={(value) => set('roundOrderTotal', value)}>
          <Text style={styles.checkText} translate>Округлять сумму заказа</Text>
          <Text style={[styles.checkMuted, styles.checkNote]} translate>Итог новых заказов округляется вниз до целого сома, например 10,60 → 10.</Text>
        </FormCheckbox>
        <View>
          <FormCheckbox checked={form.taxesEnabled} gap={12} disabled={update.isPending} accessibilityLabel="Учитывать налоги"
            onChange={(value) => set('taxesEnabled', value)}>
            <Text style={styles.checkStrong} translate>Учитывать налоги</Text>
          </FormCheckbox>
          <Text style={[styles.checkMuted, styles.checkNote]} translate>Настройте ставки в разделе «Налоги» и назначьте их позициям или категориям меню.</Text>
        </View>
      </Card>
      {canSection('warehouse') && canAction('warehouseSettings') ? <WarehouseAccountingSettings readOnly={!editable} /> : null}
      <OrderPermissionsSettings permissions={form.waiterOrderPermissions} disabled={update.isPending}
        onPermissions={(value) => set('waiterOrderPermissions', value)} />
      <View style={[styles.settingsGrid, desktop && { flexDirection: 'row' }]} onLayout={event => setGridWidth(event.nativeEvent.layout.width)}>
      <Card style={{ ...styles.card, ...(desktop ? { width: gridWidth > 0 ? (gridWidth - 32) / 3 * 2 + 16 : undefined, flex: gridWidth > 0 ? undefined : 2, minWidth: 0 } : {}) }}>
        <Text style={styles.cardTitle} translate>Информация о кафе</Text>
        <Input label="Название кафе" value={form.cafeName} onChangeText={(v) => set('cafeName', v)} placeholder="EDU CAFE" />
        <Input label="Адрес" value={form.address} onChangeText={(v) => set('address', v)} placeholder="г. Бишкек, ул. Киевская 120" />
        <View style={[styles.twoCols, narrow && styles.singleCol]}>
          <Input label="Номер телефона" value={form.phone} onChangeText={(v) => set('phone', v)} placeholder="+996 500 123 456"
            keyboardType="phone-pad" style={narrow ? undefined : styles.col} />
          <Input label="Доп. номер" value={form.phone2} onChangeText={(v) => set('phone2', v)} placeholder="+996 700 123 456"
            keyboardType="phone-pad" style={narrow ? undefined : styles.col} />
        </View>
        <View style={[styles.twoCols, narrow && styles.singleCol]}>
          <Input label="Instagram" value={form.instagram} onChangeText={(v) => set('instagram', v)} placeholder="@edu_cafe"
            autoCapitalize="none" style={narrow ? undefined : styles.col} />
          <Input label="Сайт" value={form.website} onChangeText={(v) => set('website', v)} placeholder="edu-cafe.kg"
            autoCapitalize="none" keyboardType="url" style={narrow ? undefined : styles.col} />
        </View>
        {isOwner ? <View ref={cashShiftSettings} collapsable={false} onLayout={focusCashShifts}>
          <CashShiftSettings collectionAccountId={form.cashCollectionAccountId} disabled={!editable}
            onCollectionAccountChange={(value) => set('cashCollectionAccountId', value)} />
        </View> : null}
        {isOwner && <CashHandoverSetting disabled={!editable} />}
        <View style={styles.shiftApproval}>
          <FormCheckbox checked={form.workShiftApprovalRequired} accessibilityLabel="Требовать подтверждения начала рабочей смены"
            onChange={(value) => set('workShiftApprovalRequired', value)}>
            <Text style={styles.checkMedium} translate>Требовать подтверждения начала рабочей смены</Text>
          </FormCheckbox>
          <Text style={styles.helper} translate>Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены».</Text>
        </View>
        <View style={[styles.settingBlock, !narrow && styles.col]}>
          <View style={styles.inlineTitle}><IconPin /><Text style={[styles.sectionTitle, { flex: 1 }]} numberOfLines={1} translate>Гео-проверка QR-заказа</Text><Toggle checked={form.qrGeoEnabled} onChange={(value) => set('qrGeoEnabled', value)} /></View>
          {form.qrGeoEnabled ? <View style={styles.geoBox}><View style={styles.geoRow}><View style={{ flex: 1 }}><Text style={styles.helper} translate>Координаты кафе</Text><Text style={styles.coordinates} numberOfLines={1} translate={!(form.qrGeoLat && form.qrGeoLng)}>{form.qrGeoLat && form.qrGeoLng ? `${form.qrGeoLat}, ${form.qrGeoLng}` : 'не заданы'}</Text></View><Button size="md" title={form.qrGeoLat && form.qrGeoLng ? 'Обновить' : 'Задать'} variant="secondary" loading={locating} style={styles.compactAction} onPress={() => void locate()} /></View><View style={styles.radiusRow}><Text style={styles.label} translate>Радиус</Text><TextInput style={[styles.input, styles.radiusInput]} value={form.qrGeoRadius} onChangeText={(value) => set('qrGeoRadius', value)} keyboardType="number-pad" /><Text style={styles.helper} translate>м</Text></View></View> : null}
        </View>
      </Card>

      <View style={[styles.settingsSide, desktop && { width: gridWidth > 0 ? (gridWidth - 32) / 3 : undefined, flex: gridWidth > 0 ? undefined : 1 }]}>
      {/* PWA «Способы оплаты»: title mb-3, rows space-y-1, notes mt-3 / mt-2, accounts fieldset mt-4 pt-4 space-y-3. */}
      <Card style={{ ...styles.card, gap: 0 }}>
        <Text style={[styles.sectionTitle, styles.payTitle]} translate>Способы оплаты</Text>
        <View style={styles.payRows}>
          <ToggleRow icon="qr" tone="primary" title="QR-код" desc="Оплата через QR-код" checked={form.payQr} onChange={(v) => set('payQr', v)} />
          <ToggleRow icon="cash" tone="success" title="Наличные" desc="Оплата наличными средствами" checked={form.payCash} onChange={(v) => set('payCash', v)} />
          <ToggleRow icon="card" tone="warning" title="Карта" desc="Оплата банковской картой" checked={form.payCard} onChange={(v) => set('payCard', v)} />
        </View>
        <Text style={[styles.helper, styles.payNote, noMethod && { color: colors.danger }]} translate>
          {noMethod
            ? 'Должен быть включён хотя бы один способ оплаты'
            : 'Отключённые способы оплаты будут недоступны на экране оплаты'}
        </Text>
        {form.payQr && !data.qrImageUrl ? (
          <Text style={[styles.warning, styles.payWarning]} translate>QR-оплата включена, но QR-код не загружен — официанты не смогут принять оплату по QR.</Text>
        ) : null}
        {isOwner ? <View style={[styles.nested, styles.payAccounts]}>
          <Text style={styles.payAccountsTitle} translate>Расчётные счета и комиссия</Text>
          {([
            { label: 'Карта', account: 'cardSettlementAccountId', rate: 'cardProcessingFeeRate' },
            { label: 'QR', account: 'qrSettlementAccountId', rate: 'qrProcessingFeeRate' },
          ] as const).map(({ label, account, rate }) => {
            const defaultName = settlementAccounts.data?.find(({ isDefault }) => isDefault)?.name;
            return <View key={account} style={styles.settlementRow}>
              <View style={[styles.inputBlock, { flex: 1, minWidth: 0 }]}>
                <Text style={styles.label} translate={false}>{label + ' · счёт'}</Text>
                <Select title={label + ' · счёт'} value={form[account]} disabled={!settlementAccounts.isSuccess || update.isPending}
                  placeholder={settlementAccounts.isPending ? 'Загрузка счетов…' : 'Выберите счёт'}
                  options={[
                    { value: '', label: defaultName ? 'Основной: ' + defaultName : 'Основной расчётный счёт', translate: !defaultName },
                    ...(settlementAccounts.data ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false })),
                  ]} onChange={(value) => set(account, value)} />
              </View>
              <View style={[styles.inputBlock, { width: 96 }]}>
                <Text style={styles.label} translate>Комиссия, %</Text>
                <TextInput accessibilityLabel={label + ' · комиссия, %'} style={[styles.input, styles.feeInput,
                  parseProcessingFeeRate(form[rate]) === null && { borderColor: colors.danger }]}
                  value={form[rate]} keyboardType="decimal-pad" maxLength={8} onChangeText={(value) => set(rate, value)} />
              </View>
            </View>;
          })}
          {settlementAccounts.isError ? <View style={styles.retryRow}>
            <Text accessibilityRole="alert" style={styles.errorSmall} translate>Не удалось загрузить счета.</Text>
            <FastPressable accessibilityRole="button" onPress={() => void settlementAccounts.refetch()}>
              <Text style={[styles.errorSmall, { textDecorationLine: 'underline' }]} translate>Повторить</Text>
            </FastPressable>
          </View> : null}
          <Text style={[styles.helper, !validFees && { color: colors.danger }]} translate>
            {validFees
              ? 'Счёт и ставка фиксируются при открытии смены. При закрытии комиссия с оплат за вычетом возвратов этой смены учитывается как расход по счёту оплаты. 0% отключает комиссию.'
              : 'Введите ставку от 0 до 100% с точностью до четырёх знаков после запятой.'}
          </Text>
        </View> : null}
      </Card>

      <Card style={styles.card}>
        <View style={styles.inlineTitle}><PwaIcon name="qr" size={20} color={colors.textSecondary} /><Text style={[styles.sectionTitle, { flex: 1 }]} translate>QR-оплата</Text><View style={[styles.qrBadge, { backgroundColor: data.qrImageUrl ? colors.successSoft : colors.background }]}><Text style={[styles.qrBadgeText, { color: data.qrImageUrl ? colors.success : colors.textMuted }]} translate>{data.qrImageUrl ? 'QR-код загружен' : 'Не загружен'}</Text></View></View>
        {data.qrImageUrl ? <View style={styles.qrPreviewRow}><PaperView style={styles.qrPreview}><Image source={{ uri: resolveQrSrc(data.qrImageUrl) ?? undefined }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /></PaperView><View style={{ flex: 1, gap: 8 }}><Text style={styles.helper} translate>Этот QR-код увидят официанты на экране оплаты.</Text><View style={styles.qrActions}><Button size="md" title="Изменить" variant="secondary" style={styles.qrButton} loading={uploading} onPress={() => void pickQrImage()} /><Button size="md" icon="trash" title="Удалить" variant="danger" style={styles.qrButton} disabled={uploading} onPress={() => void deleteQrImage()} /></View></View></View> : <View style={styles.qrEmpty}><Text style={[styles.helper, { textAlign: 'center' }]} translate>Загрузите QR-код для приёма оплаты. PNG, JPG или WEBP до 2 МБ.</Text><Button size="md" title="Загрузить QR-код" loading={uploading} onPress={() => void pickQrImage()} style={{ alignSelf: 'center' }} /></View>}
      </Card>



      <Card style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderTitle}>
            <IconMonitor />
            <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} translate>Экран очереди заказов</Text>
          </View>
          <Toggle checked={form.queueDisplayEnabled} onChange={(v) => set('queueDisplayEnabled', v)} />
        </View>
        <Text style={[styles.helper, { marginTop: -4 }]} translate>Табло «Готовятся / Готовы» для монитора в зале. Откройте /queue на отдельном экране.</Text>
        {form.queueDisplayEnabled ? (
          <View style={{ gap: spacing.md }}>
            <View style={{ gap: 6 }}>
              <Text style={styles.label} translate>Что показывать</Text>
              <View style={styles.segmented}>{QUEUE_OPTIONS.map(option => <FastPressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: form.queueDisplayMode === option.value }} onPress={() => set('queueDisplayMode', option.value)} style={[styles.segment, form.queueDisplayMode === option.value && styles.segmentActive]}><Text style={[styles.segmentLabel, form.queueDisplayMode === option.value && { color: colors.primary }]} translate>{option.label}</Text></FastPressable>)}</View>
            </View>
            {queueUrl ? (
              <View style={styles.linkBox}>
                <Text style={styles.helper} translate>Откройте эту ссылку на мониторе/ТВ:</Text>
                <View style={styles.copyRow}>
                  <Text selectable numberOfLines={1} style={[styles.code, { flex: 1 }]}>{queueUrl}</Text>
                  <Button size="md" title="Копировать" variant="secondary" style={styles.compactAction}
                    onPress={() => copyText(queueUrl, 'Ссылка скопирована')} />
                </View>
                <Button size="md" title="Открыть экран очереди" variant="secondary" style={styles.compactAction}
                  onPress={() => void Linking.openURL(queueUrl).catch((err) => push({ message: apiError(err), type: 'error', at: new Date().toISOString() }))} />
              </View>
            ) : (
              <Text style={[styles.helper, styles.hintBox]} translate>Сохраните изменения — появится ссылка для монитора.</Text>
            )}
          </View>
        ) : null}
      </Card>

      <Card style={styles.card}>
        <ToggleRow title="Онлайн-заказы / Доставка" desc="Приём заказов с внешнего сайта или приложения через API EDU POS." checked={form.deliveryEnabled}
          onChange={(v) => { setGeneratedKey(null); set('deliveryEnabled', v); }} />
        {form.deliveryEnabled ? <View style={styles.linkBox}>
          <View style={{ gap: 4 }}>
            <Text style={styles.helper} translate>Адрес API</Text>
            <Text selectable style={styles.code}>{API_BASE}/integration/v1</Text>
          </View>
          <View style={{ gap: 4 }}>
            <Text style={styles.helper} translate>API-ключ</Text>
            <Text selectable style={styles.code} translate={!generatedKey && !data.deliveryApiKeyPrefix}>{generatedKey ?? data.deliveryApiKeyPrefix ?? 'Ключ ещё не создан'}</Text>
            {generatedKey ? <Text style={[styles.warning, { fontWeight: '500' }]} translate>Сохраните ключ сейчас: повторно полный ключ показан не будет.</Text> : null}
          </View>
          {generatedKey || isOwner ? <View style={styles.qrActions}>
            {generatedKey ? <Button size="md" title="Копировать ключ" variant="secondary" style={styles.compactAction}
              onPress={() => copyText(generatedKey, 'Ключ скопирован')} /> : null}
            {isOwner ? <Button size="md" variant="secondary" style={styles.compactAction}
              title={deliveryKey.isPending ? 'Создаём…' : data.deliveryApiKeyConfigured ? 'Перевыпустить ключ' : 'Создать API-ключ'}
              disabled={dirty || !data.deliveryEnabled || deliveryKey.isPending} onPress={() => void createDeliveryKey()} /> : null}
          </View> : null}
          {isOwner && (dirty || !data.deliveryEnabled) ? <Text style={styles.helper} translate>Сначала сохраните включение доставки, затем создайте ключ.</Text> : null}
          {!isOwner ? <Text style={styles.helper} translate>Создавать и перевыпускать API-ключ может только владелец.</Text> : null}
        </View> : null}
      </Card>

      </View>
      </View>
      </> : view === 'receipt' ? (
        <Card style={styles.card}>
          <View style={styles.inputBlock}>
            <Text style={styles.label} translate>Язык чека</Text>
            <Select title="Язык чека" value={form.receiptLanguage} options={LANG_OPTIONS} disabled={uploading || update.isPending}
              onChange={(value) => set('receiptLanguage', value)} />
          </View>
          <View style={styles.requisites}>
            <Text style={styles.checkStrong} translate>Реквизиты для товарного чека и счёта</Text>
            {/* PWA ReceiptSettingsPage: checkboxes with the printed value under the label. */}
            {([
              { key: 'receiptPrintCafeName', label: 'Печатать название заведения', value: data.cafeName },
              { key: 'receiptPrintAddress', label: 'Печатать адрес', value: data.address },
              { key: 'receiptPrintPhone', label: 'Печатать телефон для связи', value: formatReceiptPhones(data.phone, data.phone2) },
            ] as const).map(({ key, label, value }) => <FormCheckbox key={key} checked={form[key]} alignTop gap={12} accessibilityLabel={label}
              onChange={(checked) => set(key, checked)}>
              <Text style={styles.checkText} translate>{label}</Text>
              <Text style={styles.requisiteValue} translate={!value}>{value || 'Не указано'}</Text>
            </FormCheckbox>)}
            {editable && onOpenView ? <FastPressable accessibilityRole="link" onPress={() => confirmEditorNavigation(() => onOpenView('general'))}>
              <Text style={styles.link} translate>Заполнить реквизиты</Text>
            </FastPressable> : null}
          </View>
          <Text style={styles.label} translate>Логотип на чеке</Text>
          {form.receiptLogoData ? <PaperView style={styles.logoPreview}>
            <Image accessibilityLabel="Логотип на чеке" source={{ uri: form.receiptLogoData }} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
          </PaperView> : null}
          {editable ? <View style={styles.qrActions}>
            <Button size="md" title="Загрузить логотип" variant="secondary" loading={uploading} disabled={update.isPending} onPress={() => void pickReceiptLogo()} />
            {form.receiptLogoData ? <Button size="md" title="Удалить логотип" variant="secondary" disabled={uploading || update.isPending} onPress={() => set('receiptLogoData', '')} /> : null}
          </View> : null}
        <View style={styles.inputBlock}>
          <Text style={styles.label} translate>Текст в чеке</Text>
          <TextInput
            accessibilityLabel="Текст в чеке"
            value={receiptFooterText(form.receiptText, form.receiptLanguage)}
            onChangeText={(v) => set('receiptText', v.slice(0, RECEIPT_LIMIT))}
            multiline
            editable={!uploading && !update.isPending}
            maxLength={RECEIPT_LIMIT}
            style={[styles.input, styles.textArea]}
          />
          <Text style={styles.counter}>{receiptFooterText(form.receiptText, form.receiptLanguage).length}/{RECEIPT_LIMIT}</Text>
        </View>
          {isOwner && <View style={styles.inputBlock}>
            <Text style={styles.label} translate>Список печати счетов и чеков</Text>
            <Select title="Список печати счетов и чеков" value={form.receiptPrintRequestsOnly ? 'requests' : 'all'} disabled={uploading || update.isPending} options={[
              { value: 'all', label: 'Все доступные счета и чеки' },
              { value: 'requests', label: 'Только по заявкам официантов' },
            ]} onChange={(value) => set('receiptPrintRequestsOnly', value === 'requests')} />
          </View>}
        </Card>
      ) : (
        <>
        <Card style={styles.card}>
          <View style={styles.inputBlock}>
            <Text style={styles.label} translate>Режим ККМ</Text>
            <Select title="Режим ККМ" value={form.fiscalProvider} disabled={!editable || update.isPending || testFiscal.isPending} options={[
              ...FISCAL_OPTIONS,
              ...(data.fiscalProvider === 'ekassa' ? [{ value: 'ekassa' as const, label: 'eKassa · Ожидает подключения', disabled: true }] : []),
              ...(data.fiscalProvider === 'yakassa' ? [{ value: 'yakassa' as const, label: 'YaKassa · Ожидает подключения', disabled: true }] : []),
            ]} onChange={(value) => set('fiscalProvider', value)} />
          </View>
          {form.fiscalProvider === 'mock' && <Text style={styles.noteText} translate>Эмуляция формирует тестовый чек для проверки печати.</Text>}
          {editable ? <View style={styles.fiscalActions}>
            <Button size="md" title="Сохранить изменения" disabled={!dirty || update.isPending} loading={update.isPending}
              onPress={() => void saveSettings()} />
            {isOwner && data.fiscalProvider === 'mock' && !dirty ? <Button size="md" title={testFiscal.isPending ? 'Проверка…' : 'Проверить эмуляцию'}
              variant="secondary" disabled={testFiscal.isPending} onPress={() => void runFiscalCheck()} /> : null}
            {fiscalCheck === 'ok' ? <Text accessibilityRole="text" style={[styles.noteText, { color: colors.success }]} translate>Эмуляция работает</Text> : null}
          </View> : null}
          {saveError ? <Text accessibilityRole="alert" style={styles.errorText}>{saveError}</Text> : null}
        </Card>
        <Card style={styles.card}>
          <Text style={styles.sectionTitle} translate>Подключение кассы</Text>
          <Text style={styles.noteText} translate>Для смарт-карты NewCas использует FiscalCore на кассовом компьютере. Для подключения к EDU POS нужны модель считывателя и версия фискального сервиса.</Text>
          <FastPressable accessibilityRole="link" onPress={() => void Linking.openURL('https://support.goodoo.kg/knowledgebase.php?article=8')}>
            <Text style={styles.link}>NewCas · <Text style={styles.link} translate>Установка FiscalCore для Windows</Text></Text>
          </FastPressable>
          <View style={styles.nested}>
            <Text style={styles.noteText} translate>Для подключения eKassa или YaKassa нужны спецификация API и тестовый доступ к кассе.</Text>
            <View style={styles.qrActions}>
              <FastPressable accessibilityRole="link" onPress={() => void Linking.openURL('https://ekassa.kg/api/')}>
                <Text style={styles.link}>eKassa API</Text>
              </FastPressable>
              <FastPressable accessibilityRole="link"
                onPress={() => void Linking.openURL('https://yakassa.kg/blog/integracziya-onlajn-kassy-s-vashej-sistemoj-uchyota-kak-eto-rabotaeta/')}>
                <Text style={styles.link}>YaKassa API</Text>
              </FastPressable>
            </View>
          </View>
        </Card>
        </>
      )}
      </View>
      {view === 'receipt' && saveError ? <Text accessibilityRole="alert" style={styles.errorText}>{saveError}</Text> : null}
      {editable && view !== 'fiscal' && (
      <View style={styles.savePanel}>
        <Text style={[styles.saveText, dirty && { color: colors.warning }]} translate>
          {dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}
        </Text>
        <Button
          title={update.isPending ? 'Сохраняем…' : 'Сохранить изменения'}
          size="md"
          disabled={!dirty || update.isPending || uploading || !validFees}
          loading={update.isPending}
          onPress={() => void saveSettings()}
          style={styles.saveBtn}
        />
      </View>
      )}
    </ScrollView></AnchoredSelectScope>
  );
}

function Input({
  label,
  style,
  ...props
}: React.ComponentProps<typeof TextInput> & { label: string; style?: object }) {
  return (
    <View style={[styles.inputBlock, style]}>
      <Text style={styles.label} translate>{label}</Text>
      <TextInput placeholderTextColor={colors.textLight} style={styles.input} {...props} />
    </View>
  );
}

const PAY_TONES = {
  primary: { background: colors.primarySoft, color: colors.primary },
  success: { background: colors.successSoft, color: colors.success },
  warning: { background: colors.warningSoft, color: colors.warning },
} as const;

function ToggleRow({
  title,
  desc,
  checked,
  onChange,
  icon,
  tone = 'primary',
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  /** PWA PayRow: payment methods show a tinted icon tile. */
  icon?: 'qr' | 'cash' | 'card';
  tone?: keyof typeof PAY_TONES;
}) {
  return (
    <View style={[styles.toggleRow, icon && styles.payRow]}>
      {icon ? <View style={[styles.payIcon, { backgroundColor: PAY_TONES[tone].background }]}>
        <PwaIcon name={icon} size={20} color={PAY_TONES[tone].color} />
      </View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.toggleTitle, icon && styles.payRowTitle]} translate>{title}</Text>
        <Text style={styles.helper} translate>{desc}</Text>
      </View>
      <Toggle checked={checked} onChange={onChange} />
    </View>
  );
}

/** PWA SettingsPage IconMonitor (queue display card). */
function IconMonitor({ size = 20, color = colors.textSecondary }: { size?: number; color?: string }) {
  const mapColor = useThemeColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={mapColor(color)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Rect x={2} y={3} width={20} height={14} rx={2} />
    <Path d="M8 21h8M12 17v4" />
  </Svg>;
}

/** PWA SettingsPage IconPin (QR geo check). */
function IconPin({ size = 20, color = colors.textSecondary }: { size?: number; color?: string }) {
  const mapColor = useThemeColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={mapColor(color)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
    <Circle cx={12} cy={10} r={3} />
  </Svg>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 960, alignSelf: 'center', padding: spacing.lg, gap: 16, paddingBottom: spacing.xl },
  settingsGrid: { gap: 16, alignItems: 'stretch' },
  settingsSide: { gap: 16, minWidth: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  errorBox: { margin: spacing.lg, borderRadius: radius.md, backgroundColor: colors.dangerSoft, padding: spacing.md },
  errorText: { fontSize: fontSize.sm, color: colors.danger },
  card: { gap: 16, padding: 20 },
  checkText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textPrimary },
  checkMuted: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  checkNote: { marginTop: 4 },
  checkStrong: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  payTitle: { marginBottom: 12 },
  payRows: { gap: 4 },
  payRow: { paddingVertical: 10, paddingHorizontal: 4, gap: 12 },
  payRowTitle: { fontSize: 15, fontWeight: '500' },
  payNote: { marginTop: 12 },
  payWarning: { marginTop: 8 },
  payAccounts: { marginTop: 16, gap: 12 },
  payAccountsTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  requisiteValue: { marginTop: 2, fontSize: fontSize.xs, color: colors.textMuted },
  checkMedium: { fontSize: 16, fontWeight: '500', color: colors.textPrimary },
  shiftApproval: { gap: 4, paddingVertical: 8 },
  cardTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  sectionTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  inlineTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  settingBlock: { gap: 12, paddingTop: 8 },
  geoBox: { gap: 10, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  geoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  coordinates: { color: colors.textPrimary, fontSize: 14, fontWeight: '500' },
  radiusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border },
  radiusInput: { width: 80, minHeight: 36, height: 36, paddingHorizontal: 10, paddingVertical: 0, textAlign: 'center' },
  compactAction: { height: 36, borderRadius: 8, paddingHorizontal: 12 },
  segmented: { flexDirection: 'row', borderRadius: 12, padding: 4, backgroundColor: colors.background },
  segment: { flex: 1, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  segmentActive: { backgroundColor: colors.white, elevation: 1 },
  segmentLabel: { fontSize: 14, fontWeight: '500', color: colors.textMuted },
  qrBadge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999 },
  qrBadgeText: { fontSize: 12, fontWeight: '500' },
  qrPreviewRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  qrPreview: { width: 96, height: 96, padding: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  qrActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  qrDelete: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  qrEmpty: { alignItems: 'center', padding: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12, gap: 12 },
  fiscalRadioRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  fiscalRadio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.textLight, alignItems: 'center', justifyContent: 'center' },
  fiscalRadioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  settlementRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  qrButton: { flex: 1, paddingHorizontal: 10 },
  requisites: { gap: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: spacing.md },
  logoPreview: { height: 80, maxWidth: 240, padding: 8, borderRadius: 6, backgroundColor: '#FFFFFF' },
  link: { color: colors.primary, fontSize: fontSize.sm },
  feeInput: { minHeight: 40, height: 40, paddingVertical: 0 },
  retryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  errorSmall: { fontSize: fontSize.xs, color: colors.danger },
  twoCols: { flexDirection: 'row', gap: 16 },
  singleCol: { flexDirection: 'column' },
  col: { flex: 1 },
  inputBlock: { gap: 6 },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: fontSize.base,
    color: colors.textPrimary,
  },
  textArea: { minHeight: 96, textAlignVertical: 'top' },
  counter: { textAlign: 'right', fontSize: fontSize.xs, color: colors.textMuted },
  noteBox: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, padding: spacing.md, gap: 4 },
  noteText: { fontSize: fontSize.sm, color: colors.textSecondary, lineHeight: 19 },
  helper: { fontSize: fontSize.xs, color: colors.textMuted, lineHeight: 17 },
  warning: { fontSize: fontSize.xs, color: colors.warning, lineHeight: 17 },
  printerPanel: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  statusDot: { width: 12, height: 12, borderRadius: 6 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 4 },
  toggleTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  nested: { gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  queueUrl: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  fiscalActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardHeaderTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  linkBox: { gap: 8, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  copyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  code: { borderRadius: 8, backgroundColor: colors.background, paddingHorizontal: 12, paddingVertical: 8, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  hintBox: { borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingHorizontal: 12, paddingVertical: 8 },
  payIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fiscalResult: { fontSize: fontSize.sm, fontWeight: '600' },
  savePanel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing.md,
  },
  saveText: { flexGrow: 1, fontSize: 14, color: colors.textMuted },
  saveBtn: { height: 40, borderRadius: 8, paddingHorizontal: 20 },
});
