import { Modal } from '@/components/Modal';
import { useT } from '@/lib/i18n';
import { AUTO_LOCK_MINUTES, useTerminalLock } from '@/store/terminalLock';

export const autoLockLabel = (minutes: number) => minutes ? `${minutes} мин` : 'выключена';

/** Lets the register lock itself after a time without a touch. The choice is kept on this device. */
export function AutoLockDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const minutes = useTerminalLock((s) => s.autoLockMinutes);
  const setAutoLock = useTerminalLock((s) => s.setAutoLock);
  return (
    <Modal open title={t('Автоблокировка кассы')} onClose={onClose} footer={
      <button type="button" className="btn-secondary btn-lg w-full" onClick={onClose}>{t('Закрыть')}</button>
    }>
      <p className="mb-3 text-sm text-text-secondary">
        {t('Касса сама уйдёт на экран блокировки, если её не трогать выбранное время. Нужен ПИН-код хотя бы у одного сотрудника.')}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={t('Автоблокировка кассы')}>
        {AUTO_LOCK_MINUTES.map((value) => (
          <button key={value} type="button" aria-pressed={value === minutes}
            className={`btn-lg ${value === minutes ? 'btn-primary font-semibold' : 'btn-secondary'}`}
            onClick={() => setAutoLock(value)}>
            {value ? `${value} ${t('мин')}` : t('Выключена')}
          </button>
        ))}
      </div>
    </Modal>
  );
}
