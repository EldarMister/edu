import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import { useNavigation } from '@react-navigation/native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Toggle } from '@/components/ui';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { useT } from '@/lib/i18n';
import { DEFAULT_WAITER_PERMISSIONS } from '@/lib/order-permissions';
import { useNotifications } from '@/store/notifications';
import type { Settings } from '@/services/api/settings';
import { geoCoordinate } from '@/utils/settingsDraft';
import { colors } from '@/theme';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import { OrderSourceEditor, OrderSourceSettings } from './OrderSourceSettings';
import {
  SettingsForm, SettingsGate, SettingsLink, SettingsRow, SettingsSection, SettingsValueUnit, settingsStyles, useSettingsDraft,
} from './SettingsLayout';

function orderForm(data: Settings) {
  return {
    qrGeoEnabled: data.qrGeoEnabled,
    qrGeoLat: data.qrGeoLat,
    qrGeoLng: data.qrGeoLng,
    // Typed text; saved as before: at least 20 m, 150 m when empty.
    qrGeoRadius: String(data.qrGeoRadius),
    waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
    guestSystem: data.guestSystem ?? false,
  };
}

/**
 * PWA OrderSettingsPage: «Заказы» — источники заказов, гостевая система кассы, гео-проверка QR-меню и права официантов.
 * Табло заказов — в «Приложениях».
 */
export function OrderSettingsPage() {
  const t = useT();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const push = useNotifications((state) => state.push);
  const [locating, setLocating] = useState(false);
  /** PWA useEditorRoute `order-source`: the editor takes the page's place, the page's own unsaved changes stay. */
  const [source, setSource] = useState<{ id?: string } | null>(null);
  const draft = useSettingsDraft({
    read: orderForm,
    patch: ({ qrGeoRadius, ...changes }) => ({
      ...changes,
      ...(qrGeoRadius !== undefined ? { qrGeoRadius: Math.max(20, Number(qrGeoRadius) || 150) } : {}),
    }),
  });
  const { form, set, data } = draft;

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

  if (source) return <OrderSourceEditor id={source.id} editable={draft.editable} close={() => setSource(null)} />;
  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const located = form.qrGeoLat != null && form.qrGeoLng != null;
    return <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving}
      canSave={draft.valid} onSave={draft.save}>
      <OrderSourceSettings editable={draft.editable} open={(id) => setSource({ id })} />
      {/* A server older than the guest system does not send it and would refuse it. */}
      {data.guestSystem !== undefined ? <SettingsSection title="Касса">
        <SettingsRow label="Гостевая система" toggle
          hint="На кассе блюда заказа записываются на гостей стола: «Гость 1», «Гость 2»… Гостя можно добавить одной кнопкой, счёт печатается с блюдами каждого гостя. Выключена — заказ без гостей, как раньше.">
          <Toggle accessibilityLabel="Гостевая система" checked={form.guestSystem} onChange={(value) => set('guestSystem', value)} />
        </SettingsRow>
      </SettingsSection> : null}

      <SettingsSection title="Табло заказов"
        intro={<>{'Экран очереди «Готовятся / Готовы» подключается и настраивается в разделе «Приложения».'}{' '}
          <SettingsLink onPress={() => confirmEditorNavigation(() => navigation.navigate('Admin', { section: 'apps', view: 'all', app: 'queue' }))}>
            Открыть «Табло заказов»
          </SettingsLink></>}>
        {null}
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

      <OrderPermissionsSettings permissions={form.waiterOrderPermissions} disabled={draft.saving}
        onPermissions={(value) => set('waiterOrderPermissions', value)} />
    </SettingsForm>;
  }}</SettingsGate>;
}

const styles = StyleSheet.create({
  coordinates: { flex: 1, minWidth: 0, paddingVertical: 8, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  radius: { width: 128 },
  radiusInput: { textAlign: 'center' },
});
