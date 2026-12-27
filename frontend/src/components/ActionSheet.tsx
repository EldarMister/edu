import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Modal } from './Modal';

export interface SheetAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** Deleting and cancelling: red, and last. */
  danger?: boolean;
  /** Why it cannot be done now; the row stays in sight with the reason under it. */
  blocked?: string;
}

/** «⋯» on a phone: what else can be done with the order, one tap each. */
export function ActionSheet({ title, actions, onClose }: { title: string; actions: SheetAction[]; onClose: () => void }) {
  const t = useT();
  return <Modal open kind="sheet" title={title} onClose={onClose}
    contentClassName="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
    <ul>
      {actions.map(({ label, icon, onSelect, danger, blocked }) => <li key={label}>
        <button type="button" disabled={!!blocked} onClick={() => { onClose(); onSelect(); }}
          className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[15px] font-medium transition-colors hover:bg-background active:bg-background disabled:opacity-50 ${
            danger ? 'text-danger' : 'text-text-primary'}`}>
          <span aria-hidden="true" className={`grid w-6 shrink-0 place-items-center ${danger ? '' : 'text-text-muted'}`}>{icon}</span>
          <span className="min-w-0 flex-1">{t(label)}
            {blocked && <span className="block text-xs font-normal text-text-muted">{t(blocked)}</span>}</span>
        </button>
      </li>)}
    </ul>
  </Modal>;
}
