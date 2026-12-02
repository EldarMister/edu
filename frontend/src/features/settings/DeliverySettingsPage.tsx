import { useState } from 'react';
import { Toggle } from '@/components/Toggle';
import { API_URL, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useGenerateDeliveryApiKey, type Settings } from './api';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft } from './SettingsLayout';

const deliveryForm = (data: Settings) => ({ deliveryEnabled: data.deliveryEnabled });

/** «Доставка»: приём онлайн-заказов с сайта или приложения через API EDU POS. */
export function DeliverySettingsPage() {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const generateDeliveryKey = useGenerateDeliveryApiKey();
  const [generatedDeliveryKey, setGeneratedDeliveryKey] = useState<string | null>(null);
  const draft = useSettingsDraft({ read: deliveryForm });
  const { form, set, data, dirty } = draft;

  const createDeliveryKey = async () => {
    try {
      const result = await generateDeliveryKey.mutateAsync();
      setGeneratedDeliveryKey(result.apiKey);
      push({ message: t('Новый API-ключ создан. Скопируйте его сейчас.'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  return <SettingsGate query={draft.settings}>{() => form && data && <SettingsForm editable={draft.editable}
    dirty={dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    <SettingsSection>
      <SettingsRow label="Работать с доставкой" toggle
        hint={t('Приём заказов с внешнего сайта или приложения через API EDU POS.')}>
        <Toggle ariaLabel={t('Работать с доставкой')} checked={form.deliveryEnabled} onChange={(value) => {
          setGeneratedDeliveryKey(null);
          set('deliveryEnabled', value);
        }} />
      </SettingsRow>
    </SettingsSection>

    {form.deliveryEnabled && <SettingsSection title="Подключение сайта или приложения">
      <SettingsRow label="Адрес API">
        <code className="settings-code">{API_URL}/api/integration/v1</code>
      </SettingsRow>
      <SettingsRow label="API-ключ"
        hint={generatedDeliveryKey ? t('Сохраните ключ сейчас: повторно полный ключ показан не будет.')
          : !isOwner ? t('Создавать и перевыпускать API-ключ может только владелец.')
            : dirty || !data.deliveryEnabled ? t('Сначала сохраните включение доставки, затем создайте ключ.') : undefined}
        hintTone={generatedDeliveryKey ? 'warning' : undefined}>
        <code className="settings-code">{generatedDeliveryKey ?? data.deliveryApiKeyPrefix ?? t('Ключ ещё не создан')}</code>
        {(generatedDeliveryKey || isOwner) && <div className="mt-2 flex flex-wrap gap-2">
          {generatedDeliveryKey && <button type="button" className="btn-secondary btn-md" onClick={() => {
            void navigator.clipboard?.writeText(generatedDeliveryKey);
            push({ message: t('Ключ скопирован'), type: 'success', at: new Date().toISOString() });
          }}>{t('Копировать ключ')}</button>}
          {isOwner && <button type="button" className="btn-secondary btn-md" onClick={() => void createDeliveryKey()}
            disabled={dirty || !data.deliveryEnabled || generateDeliveryKey.isPending}>
            {generateDeliveryKey.isPending ? t('Создаём…')
              : data.deliveryApiKeyConfigured ? t('Перевыпустить ключ') : t('Создать API-ключ')}
          </button>}
        </div>}
      </SettingsRow>
    </SettingsSection>}
  </SettingsForm>}</SettingsGate>;
}
