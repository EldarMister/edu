import React, { useState } from 'react';
import { Clipboard, StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Button, Toggle } from '@/components/ui';
import { API_BASE } from '@/config/env';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useGenerateDeliveryApiKey, type Settings } from '@/services/api/settings';
import { SettingsCode, SettingsForm, SettingsGate, SettingsRow, SettingsSection, settingsStyles, useSettingsDraft } from './SettingsLayout';

const deliveryForm = (data: Settings) => ({ deliveryEnabled: data.deliveryEnabled });

/** PWA DeliverySettingsPage: «Доставка» — приём онлайн-заказов с сайта или приложения через API EDU POS. */
export function DeliverySettingsPage() {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const generateDeliveryKey = useGenerateDeliveryApiKey();
  const [generatedDeliveryKey, setGeneratedDeliveryKey] = useState<string | null>(null);
  const draft = useSettingsDraft({ read: deliveryForm });
  const { form, set, data, dirty } = draft;

  async function createDeliveryKey() {
    try {
      const result = await generateDeliveryKey.mutateAsync();
      setGeneratedDeliveryKey(result.apiKey);
      push({ message: t('Новый API-ключ создан. Скопируйте его сейчас.'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  function copyKey(key: string) {
    try {
      Clipboard.setString(key);
      push({ message: t('Ключ скопирован'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  return <SettingsGate query={draft.settings}>{() => form && data && <SettingsForm editable={draft.editable}
    dirty={dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    <SettingsSection>
      <SettingsRow label="Работать с доставкой" toggle hint="Приём заказов с внешнего сайта или приложения через API EDU POS.">
        <Toggle accessibilityLabel="Работать с доставкой" checked={form.deliveryEnabled} onChange={(value) => {
          setGeneratedDeliveryKey(null);
          set('deliveryEnabled', value);
        }} />
      </SettingsRow>
    </SettingsSection>

    {form.deliveryEnabled ? <SettingsSection title="Подключение сайта или приложения">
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
        {generatedDeliveryKey || isOwner ? <View style={[settingsStyles.buttons, styles.actions]}>
          {generatedDeliveryKey ? <Button size="md" variant="secondary" title="Копировать ключ" style={settingsStyles.button}
            onPress={() => copyKey(generatedDeliveryKey)} /> : null}
          {isOwner ? <Button size="md" variant="secondary" style={settingsStyles.button}
            title={generateDeliveryKey.isPending ? 'Создаём…' : data.deliveryApiKeyConfigured ? 'Перевыпустить ключ' : 'Создать API-ключ'}
            disabled={dirty || !data.deliveryEnabled || generateDeliveryKey.isPending} onPress={() => void createDeliveryKey()} /> : null}
        </View> : null}
      </SettingsRow>
    </SettingsSection> : null}
  </SettingsForm>}</SettingsGate>;
}

const styles = StyleSheet.create({
  actions: { marginTop: 8 },
});
