// Port of PWA features/admin/pages/qr/useQrSettingsDraft.ts.
import { useState } from 'react';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { useSettingsBackGuard } from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { useQrAdminSettings, useUpdateQrSettings, type QrAdminSettings, type QrSettingsInput } from '@/services/api/qrMenu';

/** Раздел «QR-меню» открыт тем же правом, что и «Меню». */
export function useQrEditable() {
  return usePermissions().canEditSection('menu');
}

export function useQrNotify() {
  const push = useNotifications((state) => state.push);
  return {
    success: (message: string) => push({ message, type: 'success', at: new Date().toISOString() }),
    error: (failure: unknown) => push({
      message: failure instanceof Error && !('isAxiosError' in failure) && failure.message ? failure.message : apiError(failure),
      type: 'error', at: new Date().toISOString(),
    }),
  };
}

/**
 * Черновик части настроек QR-меню с кнопкой «Сохранить».
 * На сервер уходят только изменённые поля, поэтому вкладки не затирают друг друга.
 */
export function useQrSettingsDraft<F extends object>(
  read: (data: QrAdminSettings) => F,
  toInput: (changes: Partial<F>) => QrSettingsInput = (changes) => changes as QrSettingsInput,
) {
  const t = useT();
  const editable = useQrEditable();
  const query = useQrAdminSettings();
  const update = useUpdateQrSettings();
  const notify = useQrNotify();
  const [draft, setDraft] = useState<F | null>(null);

  const baseline = query.data ? read(query.data) : null;
  const form = draft ?? baseline;
  const changes: Partial<F> = {};
  if (draft && baseline) {
    for (const key of Object.keys(draft) as (keyof F)[]) {
      if (draft[key] !== baseline[key]) changes[key] = draft[key];
    }
  }
  const dirty = Object.keys(changes).length > 0;

  async function save() {
    if (!editable || !dirty || update.isPending) return false;
    const sent = draft;
    try {
      await update.mutateAsync(toInput(changes));
      setDraft((latest) => (latest === sent ? null : latest));
      notify.success(t('Настройки сохранены'));
      return true;
    } catch (failure) {
      notify.error(failure);
      return false;
    }
  }
  useEditorDirty(editable && dirty, save);
  useSettingsBackGuard(editable && dirty, () => setDraft(null));

  function set<K extends keyof F>(key: K, value: F[K]) {
    if (form) setDraft({ ...form, [key]: value });
  }

  return { query, data: query.data, form, set, dirty, save, editable, saving: update.isPending };
}
