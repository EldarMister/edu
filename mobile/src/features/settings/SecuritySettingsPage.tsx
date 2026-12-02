import React from 'react';
import { DEFAULT_WAITER_PERMISSIONS } from '@/lib/order-permissions';
import type { Settings } from '@/services/api/settings';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import { SettingsForm, SettingsGate, useSettingsDraft } from './SettingsLayout';

const securityForm = (data: Settings) => ({
  waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
});

/** PWA SecuritySettingsPage: «Безопасность» → «Настройки безопасности», ограничения для официантов. */
export function SecuritySettingsPage() {
  const draft = useSettingsDraft({ read: securityForm });
  const { form, set } = draft;
  return <SettingsGate query={draft.settings}>{() => form && <SettingsForm editable={draft.editable}
    dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    <OrderPermissionsSettings permissions={form.waiterOrderPermissions} disabled={draft.saving}
      onPermissions={(value) => set('waiterOrderPermissions', value)} />
  </SettingsForm>}</SettingsGate>;
}
