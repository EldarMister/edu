import React from 'react';
import { confirmEditorNavigation, useEditorDirty } from './EditorNavigationGuard';

/**
 * PWA editors live on a route, so closing a dirty one is caught by EditorNavigationGuard.
 * Sheet editors register the same dirty state and ask before closing; while the shared
 * «Есть несохранённые изменения» dialog is open the sheet stays visible (BottomSheet
 * re-opens itself when `visible` is still true after a swipe or back press).
 */
export function useGuardedEditorClose(dirty: boolean, onClose: () => void, save?: () => Promise<boolean>) {
  const { markSaved } = useEditorDirty(dirty, save);
  const close = React.useCallback(() => {
    if (dirty) confirmEditorNavigation(onClose);
    else onClose();
  }, [dirty, onClose]);
  return { markSaved, close };
}
