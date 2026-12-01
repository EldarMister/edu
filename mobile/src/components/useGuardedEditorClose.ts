import React from 'react';
import { useEditorDirty } from './EditorNavigationGuard';

/**
 * PWA editors live on a route, so closing a dirty one is caught by EditorNavigationGuard.
 * Sheet editors register the same dirty state and ask before closing; while the shared
 * «Есть несохранённые изменения» dialog is open the sheet stays visible (BottomSheet
 * re-opens itself when `visible` is still true after a swipe or back press).
 */
export function useGuardedEditorClose(dirty: boolean, onClose: () => void, save?: () => Promise<boolean>) {
  const { markSaved, confirmClose } = useEditorDirty(dirty, save);
  const close = React.useCallback(() => confirmClose(onClose), [confirmClose, onClose]);
  return { markSaved, close };
}
