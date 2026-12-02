import React from 'react';
import { useAuth } from '@/store/auth';
import type { Settings } from '@/services/api/settings';
import { CashHandoverSetting, CashShiftSettings } from '@/features/cash-shifts/CashShiftControls';
import {
  SettingsCheck, SettingsChecks, SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft,
} from './SettingsLayout';

const shiftForm = (data: Settings) => ({
  workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
  cashCollectionAccountId: data.cashCollectionAccountId ?? '',
});

/** PWA ShiftSettingsPage: «Смены» — кассовые смены, сдача наличных официантами и подтверждение рабочих смен. */
export function ShiftSettingsPage() {
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const draft = useSettingsDraft({
    read: shiftForm,
    patch: ({ cashCollectionAccountId, ...changes }) => ({
      ...changes,
      ...(cashCollectionAccountId !== undefined ? { cashCollectionAccountId: cashCollectionAccountId || null } : {}),
    }),
  });
  const { form, set } = draft;
  return <SettingsGate query={draft.settings}>{() => form && <SettingsForm editable={draft.editable}
    dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    {isOwner ? <CashShiftSettings collectionAccountId={form.cashCollectionAccountId}
      onCollectionAccountChange={(value) => set('cashCollectionAccountId', value)} /> : null}
    {isOwner ? <CashHandoverSetting /> : null}
    <SettingsSection title="Рабочие смены">
      <SettingsRow>
        <SettingsChecks>
          <SettingsCheck label="Требовать подтверждения начала рабочей смены" checked={form.workShiftApprovalRequired}
            hint="Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены»."
            onChange={(value) => set('workShiftApprovalRequired', value)} />
        </SettingsChecks>
      </SettingsRow>
    </SettingsSection>
  </SettingsForm>}</SettingsGate>;
}
