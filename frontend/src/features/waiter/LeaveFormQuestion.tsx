import { Modal } from '@/components/Modal';
import { useT } from '@/lib/i18n';

/** What the till asks before a form with something typed in it closes: its own window, not the browser's. */
export function LeaveFormQuestion({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const t = useT();
  return (
    <Modal open manageFocus title={t('Закрыть форму без сохранения?')} onClose={onStay} panelClassName="max-w-sm" footer={
      <div className="flex gap-2">
        <button type="button" className="btn-secondary btn-lg flex-1" onClick={onStay}>{t('Отмена')}</button>
        <button type="button" className="btn-primary btn-lg flex-1 font-semibold" data-dialog-initial-focus onClick={onLeave}>{t('Закрыть')}</button>
      </div>
    }>
      <p className="text-sm text-text-secondary">{t('Введённые данные не сохранятся.')}</p>
    </Modal>
  );
}
