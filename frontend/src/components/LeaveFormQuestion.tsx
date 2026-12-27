import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/lib/i18n';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * What a form with something typed in it asks before it closes: the app's own window, not the browser's.
 * `leave(close)` closes at once while nothing is typed; `question` is put next to the form.
 */
export function useLeaveQuestion(dirty: boolean) {
  const t = useT();
  const [close, setClose] = useState<(() => void) | null>(null);
  return {
    leave: (onClose: () => void) => { if (dirty) setClose(() => onClose); else onClose(); },
    question: close && createPortal(<ConfirmDialog title="Закрыть форму без сохранения?" action="Закрыть" danger={false}
      onClose={() => setClose(null)} onConfirm={() => { setClose(null); close(); }}>
      <p>{t('Введённые данные не сохранятся.')}</p>
    </ConfirmDialog>, document.body),
  };
}
