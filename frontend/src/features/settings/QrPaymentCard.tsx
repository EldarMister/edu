import { useRef, useState } from 'react';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { readAsDataUrl } from '@/lib/image';
import { useNotifications } from '@/store/notifications';
import { IconTrash } from '../admin/components/icons';
import { useUpdateSettings } from './api';
import { SettingsRow } from './SettingsLayout';

const ACCEPT = 'image/png,image/jpeg,image/webp';
const MAX_BYTES = 2 * 1024 * 1024; // 2 МБ

/** QR-код для оплаты: сохраняется сразу, без кнопки «Сохранить». */
export function QrPaymentCard({ qrImageUrl }: { qrImageUrl: string | null }) {
  const t = useT();
  const update = useUpdateSettings();
  const push = useNotifications((s) => s.push);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  function pick() {
    fileRef.current?.click();
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // позволяем выбрать тот же файл повторно
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      push({ message: 'Поддерживаются только PNG, JPG или WEBP', type: 'error', at: new Date().toISOString() });
      return;
    }
    if (file.size > MAX_BYTES) {
      push({ message: 'Файл слишком большой (макс. 2 МБ)', type: 'error', at: new Date().toISOString() });
      return;
    }

    setBusy(true);
    try {
      const dataUrl = await readAsDataUrl(file);
      await update.mutateAsync({ qrImageUrl: dataUrl });
      push({ message: 'QR-код сохранён', type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    setBusy(true);
    try {
      await update.mutateAsync({ qrImageUrl: '' });
      push({ message: 'QR-код удалён', type: 'danger', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    } finally {
      setBusy(false);
    }
  }

  const hasQr = !!qrImageUrl;

  return (
    <SettingsRow label="QR-код" hint={hasQr
      ? t('Этот QR-код увидят официанты на экране оплаты.')
      : t('Загрузите QR-код для приёма оплаты. PNG, JPG или WEBP до 2 МБ.')}>
      <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" aria-label={t('Загрузить QR-код')} onChange={onFile} />
      <div className="flex flex-wrap items-center gap-4">
        {hasQr && <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-paper p-1.5">
          <img src={qrImageUrl} alt="QR" className="h-full w-full object-contain" />
        </div>}
        <div className="flex min-w-0 flex-col items-start gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            hasQr ? 'bg-success/10 text-success' : 'bg-background text-text-muted'}`}>
            {hasQr ? t('QR-код загружен') : t('Не загружен')}
          </span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${hasQr ? 'btn-secondary' : 'btn-primary'} btn-md`} onClick={pick} disabled={busy}>
              {busy ? <Spinner /> : t(hasQr ? 'Изменить' : 'Загрузить QR-код')}
            </button>
            {hasQr && <button type="button" className="btn-danger btn-md" onClick={onDelete} disabled={busy}>
              <IconTrash className="h-4 w-4" />
              {t('Удалить')}
            </button>}
          </div>
        </div>
      </div>
    </SettingsRow>
  );
}
