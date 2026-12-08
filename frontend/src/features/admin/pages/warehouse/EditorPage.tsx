import { createContext, useCallback, useState, type ReactNode } from 'react';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
export { useEditorDirty } from '@/components/EditorNavigationGuard';

export const EditorFooterTarget = createContext<HTMLDivElement | null>(null);

export function EditorPage({ title, onClose, children, footer, open = true, dirty = false, pinnedFooter = false, className = '' }: {
  title?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  open?: boolean;
  className?: string;
  panelClassName?: string;
  dirty?: boolean;
  pinnedFooter?: boolean;
}) {
  useEditorDirty(open && dirty);
  const [footerTarget, setFooterTarget] = useState<HTMLDivElement | null>(null);
  const focusHeading = useCallback((heading: HTMLHeadingElement | null) => {
    if (open) heading?.focus({ preventScroll: true });
  }, [open]);
  if (!open) return null;
  return (
    <EditorFooterTarget.Provider value={footerTarget}>
    <section className={`min-w-0 bg-white text-text-primary ${pinnedFooter ? 'flex h-full flex-col' : ''} ${className}`} aria-label={title} data-editor-page
      style={pinnedFooter ? { minHeight: 0 } : undefined}>
      <WorkspaceHeaderTitle>
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={onClose} className="workspace-back shrink-0 text-primary" aria-label="Назад">
            <svg width="20" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m15 5-7 7 7 7" /></svg>
          </button>
          <h1 ref={focusHeading} tabIndex={-1} className="text-xl font-semibold outline-none lg:text-2xl">{title}</h1>
        </div>
      </WorkspaceHeaderTitle>
      <div className={`editor-content min-w-0 pb-6 ${pinnedFooter ? 'min-h-0 flex-1 overflow-y-auto' : ''}`}>{children}</div>
      <div ref={setFooterTarget} className={`editor-footer z-20 border-t border-border bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] ${pinnedFooter ? 'shrink-0 px-4 sm:px-6' : 'sticky bottom-0 px-1'}`}>{footer}</div>
    </section>
    </EditorFooterTarget.Provider>
  );
}
