import { Modal } from '@/components/Modal';
import { useT } from '@/lib/i18n';
import { AUTO_LOCK_MINUTES, useTerminalLock } from '@/store/terminalLock';

export const autoLockLabel = (minutes: number) => minutes ? `${minutes} мин` : 'выключена';

/**
 * Lets the register lock itself after a time without a touch. The choice is kept on this device.
 * It opens only on the till, so it uses the till's flat tiles: one block, the chosen time blue.
 */
export function AutoLockDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const minutes = useTerminalLock((s) => s.autoLockMinutes);
  const setAutoLock = useTerminalLock((s) => s.setAutoLock);
  return (
    <Modal open kind="sheet" title={t('Автоблокировка кассы')} onClose={onClose} panelClassName="receipt-modal max-w-2xl" footer={
      <button type="button" className="pos-tile w-full" onClick={onClose}>{t('Закрыть')}</button>
    }>
      <p className="pos-lock-hint">
        {t('Касса сама уйдёт на экран блокировки, если её не трогать выбранное время. Нужен ПИН-код хотя бы у одного сотрудника.')}
      </p>
      <div className="pos-lock-grid" role="group" aria-label={t('Автоблокировка кассы')}>
        {AUTO_LOCK_MINUTES.map((value) => (
          <button key={value} type="button" aria-pressed={value === minutes}
            className={`pos-tile${value === minutes ? ' pos-tile--accent' : ''}`}
            onClick={() => setAutoLock(value)}>
            {value
              ? <><span className="pos-lock-value">{value}</span><span className="pos-lock-unit">{t('мин')}</span></>
              : <span className="pos-lock-off">{t('Выключена')}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}
