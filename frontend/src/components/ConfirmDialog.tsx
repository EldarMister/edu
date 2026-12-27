import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Modal } from './Modal';

/** A question before something that cannot be taken back: what will happen, «Отмена» and the action itself. */
export function ConfirmDialog({ title, children, action, busyAction, busy = false, disabled = false, danger = true, cancel = 'Отмена', error, onConfirm, onClose }: {
  title: string;
  children: ReactNode;
  /** The button that does it: «Удалить», «Завершить». */
  action: string;
  /** Its text while the work is going on: «Удаляем…». */
  busyAction?: string;
  busy?: boolean;
  disabled?: boolean;
  danger?: boolean;
  cancel?: string;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return <Modal open kind="dialog" manageFocus dismissible={!busy} title={t(title)} onClose={onClose} footer={
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" data-dialog-initial-focus disabled={busy} onClick={onClose}>{t(cancel)}</button>
      <button type="button" className={`${danger ? 'btn-danger' : 'btn-primary'} btn-md`} disabled={busy || disabled} onClick={onConfirm}>
        {t(busy && busyAction ? busyAction : action)}
      </button>
    </div>
  }>
    <div className="space-y-2 text-sm leading-6 text-text-secondary">{children}</div>
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
  </Modal>;
}
