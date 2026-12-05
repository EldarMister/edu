import React, { useState } from 'react';
import { Clipboard, Linking, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Toggle } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { API_BASE, WEB_URL } from '@/config/env';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { DEFAULT_WAITER_PERMISSIONS } from '@/lib/order-permissions';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useGenerateDeliveryApiKey, type Settings } from '@/services/api/settings';
import { geoCoordinate } from '@/utils/settingsDraft';
import { colors } from '@/theme';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import {
  SettingsCode, SettingsForm, SettingsGate, SettingsRow, SettingsSection, SettingsValueUnit, settingsStyles, useSettingsDraft,
} from './SettingsLayout';

function orderForm(data: Settings) {
  return {
    queueDisplayEnabled: data.queueDisplayEnabled,
    queueDisplayMode: data.queueDisplayMode,
    qrGeoEnabled: data.qrGeoEnabled,
    qrGeoLat: data.qrGeoLat,
    qrGeoLng: data.qrGeoLng,
    // Typed text; saved as before: at least 20 m, 150 m when empty.
    qrGeoRadius: String(data.qrGeoRadius),
    deliveryEnabled: data.deliveryEnabled,
    waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
  };
}

const queueModes = [
  { value: 'table', label: 'Номера столов' },
  { value: 'number', label: 'Номера заказов' },
] as const;

/** PWA OrderSettingsPage: «Заказы» — экран очереди в зале, гео-проверка QR-меню, доставка через API и права официантов. */
export function OrderSettingsPage() {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const generateDeliveryKey = useGenerateDeliveryApiKey();
  const [generatedDeliveryKey, setGeneratedDeliveryKey] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const draft = useSettingsDraft({
    read: orderForm,
    patch: ({ qrGeoRadius, ...changes }) => ({
      ...changes,
      ...(qrGeoRadius !== undefined ? { qrGeoRadius: Math.max(20, Number(qrGeoRadius) || 150) } : {}),
    }),
  });
  const { form, set, data, dirty } = draft;

  // PWA captureLocation: fix the cafe coordinates from the owner's device position (6 decimals, 10 s timeout).
  async function captureLocation() {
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
      draft.edit((current) => ({ ...current, qrGeoLat: lat, qrGeoLng: lng }));
      push({ message: t('Координаты получены. Нажмите «Сохранить»'), type: 'success', at: new Date().toISOString() });
    } catch {
      push({ message: t('Не удалось получить геолокацию. Разрешите доступ.'), type: 'error', at: new Date().toISOString() });
    } finally {
      setLocating(false);
    }
  }

  async function createDeliveryKey() {
    try {
      const result = await generateDeliveryKey.mutateAsync();
      setGeneratedDeliveryKey(result.apiKey);
      push({ message: t('Новый API-ключ создан. Скопируйте его сейчас.'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function copy(value: string, message: string) {
    try {
      Clipboard.setString(value);
      push({ message: t(message), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const queueUrl = data.queueDisplayCode ? `${WEB_URL}/q/${data.queueDisplayCode}` : '';
    const located = form.qrGeoLat != null && form.qrGeoLng != null;
    return <SettingsForm editable={draft.editable} dirty={dirty} saving={draft.saving}
      canSave={draft.valid} onSave={draft.save}>
      <SettingsSection title="Экран очереди заказов">
        <SettingsRow label="Показывать экран очереди" toggle
          hint="Табло «Готовятся / Готовы» для монитора в зале. Откройте /queue на отдельном экране.">
          <Toggle accessibilityLabel="Показывать экран очереди" checked={form.queueDisplayEnabled}
            onChange={(value) => set('queueDisplayEnabled', value)} />
        </SettingsRow>
        {form.queueDisplayEnabled ? <>
          <SettingsRow label="Что показывать">
            <View accessibilityRole="radiogroup" accessibilityLabel={t('Что показывать')} style={styles.segmented}>
              {queueModes.map((mode) => {
                const active = form.queueDisplayMode === mode.value;
                return <FastPressable key={mode.value} accessibilityRole="radio" accessibilityState={{ checked: active }}
                  onPress={() => set('queueDisplayMode', mode.value)} style={[styles.segment, active && styles.segmentActive]}>
                  <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]} translate>{mode.label}</Text>
                </FastPressable>;
              })}
            </View>
          </SettingsRow>
          <SettingsRow label="Ссылка для монитора" hint={data.queueDisplayCode
            ? 'Откройте эту ссылку на мониторе или ТВ в зале.' : 'Сохраните изменения — появится ссылка для монитора.'}>
            {queueUrl ? <View style={styles.link}>
              <View style={settingsStyles.inline}>
                <SettingsCode numberOfLines={1} style={styles.queueUrl}>{queueUrl}</SettingsCode>
                <Button size="md" variant="secondary" title="Копировать" style={settingsStyles.button} onPress={() => copy(queueUrl, 'Ссылка скопирована')} />
              </View>
              <Text accessibilityRole="link" style={styles.open}
                onPress={() => void Linking.openURL(queueUrl).catch((err) => push({ message: apiError(err), type: 'error', at: new Date().toISOString() }))}>
                {t('Открыть экран очереди')} ↗
              </Text>
            </View> : null}
          </SettingsRow>
        </> : null}
      </SettingsSection>

      <SettingsSection title="QR-меню">
        <SettingsRow label="Гео-проверка QR-заказа" toggle
          hint="Заказ из QR-меню примут, только если гость рядом с кафе. Проверка работает, когда заданы координаты.">
          <Toggle accessibilityLabel="Гео-проверка QR-заказа" checked={form.qrGeoEnabled}
            onChange={(value) => set('qrGeoEnabled', value)} />
        </SettingsRow>
        {form.qrGeoEnabled ? <>
          <SettingsRow label="Координаты кафе">
            <View style={settingsStyles.inline}>
              <Text numberOfLines={1} style={[styles.coordinates, { color: located ? colors.textPrimary : colors.warning }]}>
                {located ? `${form.qrGeoLat}, ${form.qrGeoLng}` : t('не заданы')}
              </Text>
              <Button size="md" variant="secondary" title={located ? 'Обновить' : 'Задать'} loading={locating}
                style={settingsStyles.button} onPress={() => void captureLocation()} />
            </View>
          </SettingsRow>
          <SettingsRow label="Радиус">
            <SettingsValueUnit suffix="м" accessibilityLabel="Радиус" keyboardType="number-pad" value={form.qrGeoRadius}
              onChangeText={(value) => set('qrGeoRadius', value)} style={styles.radius} inputStyle={styles.radiusInput} />
          </SettingsRow>
        </> : null}
      </SettingsSection>

      <SettingsSection title="Доставка">
        <SettingsRow label="Работать с доставкой" toggle hint="Приём заказов с внешнего сайта или приложения через API EDU POS.">
          <Toggle accessibilityLabel="Работать с доставкой" checked={form.deliveryEnabled} onChange={(value) => {
            setGeneratedDeliveryKey(null);
            set('deliveryEnabled', value);
          }} />
        </SettingsRow>
        {form.deliveryEnabled ? <>
          <SettingsRow label="Адрес API">
            <SettingsCode>{API_BASE}/integration/v1</SettingsCode>
          </SettingsRow>
          <SettingsRow label="API-ключ"
            hint={generatedDeliveryKey ? 'Сохраните ключ сейчас: повторно полный ключ показан не будет.'
              : !isOwner ? 'Создавать и перевыпускать API-ключ может только владелец.'
                : dirty || !data.deliveryEnabled ? 'Сначала сохраните включение доставки, затем создайте ключ.' : undefined}
            hintTone={generatedDeliveryKey ? 'warning' : undefined}>
            <SettingsCode translate={!generatedDeliveryKey && !data.deliveryApiKeyPrefix}>
              {generatedDeliveryKey ?? data.deliveryApiKeyPrefix ?? 'Ключ ещё не создан'}
            </SettingsCode>
            {generatedDeliveryKey || isOwner ? <View style={[settingsStyles.buttons, styles.keyActions]}>
              {generatedDeliveryKey ? <Button size="md" variant="secondary" title="Копировать ключ" style={settingsStyles.button}
                onPress={() => copy(generatedDeliveryKey, 'Ключ скопирован')} /> : null}
              {isOwner ? <Button size="md" variant="secondary" style={settingsStyles.button}
                title={generateDeliveryKey.isPending ? 'Создаём…' : data.deliveryApiKeyConfigured ? 'Перевыпустить ключ' : 'Создать API-ключ'}
                disabled={dirty || !data.deliveryEnabled || generateDeliveryKey.isPending} onPress={() => void createDeliveryKey()} /> : null}
            </View> : null}
          </SettingsRow>
        </> : null}
      </SettingsSection>

      <OrderPermissionsSettings permissions={form.waiterOrderPermissions} disabled={draft.saving}
        onPermissions={(value) => set('waiterOrderPermissions', value)} />
    </SettingsForm>;
  }}</SettingsGate>;
}

const styles = StyleSheet.create({
  segmented: { flexDirection: 'row', maxWidth: 384, padding: 4, borderRadius: 8, backgroundColor: colors.background },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 6 },
  segmentActive: { backgroundColor: colors.white, elevation: 1, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  segmentLabel: { color: colors.textMuted, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  segmentLabelActive: { color: colors.primary },
  link: { gap: 8 },
  queueUrl: { flex: 1 },
  open: { alignSelf: 'flex-start', color: colors.primary, fontSize: 14, lineHeight: 20 },
  coordinates: { flex: 1, minWidth: 0, paddingVertical: 8, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  radius: { width: 128 },
  radiusInput: { textAlign: 'center' },
  keyActions: { marginTop: 8 },
});
