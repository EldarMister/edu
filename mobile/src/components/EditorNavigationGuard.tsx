import React from 'react';
import { StyleSheet } from 'react-native';
import { create } from 'zustand';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { useAuth } from '@/store/auth';
import { colors, fontSize, spacing } from '@/theme';

/**
 * Port of PWA components/EditorNavigationGuard.tsx.
 * Editors register their dirty state with useEditorDirty(); navigation code asks
 * confirmEditorNavigation(next) before leaving the current page. When some editor
 * has unsaved changes the shared «Есть несохранённые изменения» dialog is shown.
 */
type SaveEditor = () => Promise<boolean>;
/** Wording of the dialog for an editor that saves in its own way (a supply is kept as a draft). */
export type LeavePrompt = { title: string; question: string; save: string };
type Entry = { dirty: boolean; saved: boolean; save?: SaveEditor; prompt?: LeavePrompt };

const editors = new Set<Entry>();
const dirtyEditors = () => [...editors].filter((editor) => editor.dirty);

export function hasUnsavedEditors() {
  return dirtyEditors().length > 0;
}

type PendingNavigation = { next: () => void; entries: Entry[]; userId: string };
const useBlocker = create<{ pending: PendingNavigation | null }>(() => ({ pending: null }));

function requestNavigation(next: () => void, entries: Entry[]) {
  const userId = useAuth.getState().user?.id;
  if (!userId || !entries.length) {
    next();
    return;
  }
  if (useBlocker.getState().pending?.userId === userId) return;
  useBlocker.setState({ pending: { next, entries, userId } });
}

/** Register a form independently of where its header/footer are rendered. */
export function useEditorDirty(dirty: boolean, save?: SaveEditor, prompt?: LeavePrompt) {
  const entry = React.useRef<Entry>({ dirty: false, saved: false });
  React.useLayoutEffect(() => {
    const current = entry.current;
    editors.add(current);
    return () => { editors.delete(current); };
  }, []);
  React.useLayoutEffect(() => {
    if (!dirty) entry.current.saved = false;
    entry.current.dirty = dirty && !entry.current.saved;
    entry.current.save = save;
    entry.current.prompt = prompt;
  });
  const markSaved = React.useCallback(() => { entry.current.saved = true; entry.current.dirty = false; }, []);
  const confirmClose = React.useCallback((next: () => void) => {
    requestNavigation(next, entry.current.dirty ? [entry.current] : []);
  }, []);
  return { markSaved, confirmClose };
}

/** Leaving a workspace guards every dirty editor. Closing a nested form only guards that form. */
export function confirmEditorNavigation(next: () => void) {
  requestNavigation(next, dirtyEditors());
}

/** Mount once near the root of a workspace (admin, terminal, kitchen). */
export function EditorNavigationGuard() {
  const pending = useBlocker((state) => state.pending);
  const userId = useAuth((state) => state.user?.id);
  const isCurrent = !!pending && pending.userId === userId;
  React.useLayoutEffect(() => {
    if (!isCurrent && pending && useBlocker.getState().pending === pending) useBlocker.setState({ pending: null });
  }, [isCurrent, pending]);
  return isCurrent ? <UnsavedChangesDialog pending={pending} /> : null;
}

function UnsavedChangesDialog({ pending }: { pending: PendingNavigation }) {
  const [canSave] = React.useState(() => pending.entries.every((entry) => entry.save !== undefined));
  // The editor's own wording is used only when it is the single document being left.
  const [prompt] = React.useState(() => canSave && pending.entries.length === 1 ? pending.entries[0].prompt : undefined);
  const [saving, setSaving] = React.useState(false);
  const [saveFailed, setSaveFailed] = React.useState(false);
  const inFlight = React.useRef(false);
  const isCurrent = () => useBlocker.getState().pending === pending && useAuth.getState().user?.id === pending.userId;
  const reset = () => { if (isCurrent()) useBlocker.setState({ pending: null }); };

  function proceed() {
    if (!isCurrent()) return;
    reset();
    pending.next();
  }

  function leave() {
    if (!inFlight.current) proceed();
  }

  async function saveAndLeave() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setSaveFailed(false);
    try {
      for (const entry of pending.entries) {
        if (!isCurrent()) return;
        if (editors.has(entry) && entry.dirty && (!entry.save || !await entry.save())) {
          setSaveFailed(true);
          return;
        }
      }
      proceed();
    } catch {
      if (isCurrent()) setSaveFailed(true);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const stay = () => { if (!inFlight.current) reset(); };

  return <BottomSheet visible title={prompt?.title ?? 'Есть несохранённые изменения'} presentation="center" hideHandle onClose={stay}
    dismissible={!saving} footer={<View style={canSave ? styles.footerStack : undefined}>
      {canSave ? <Button title={saving ? 'Сохраняем…' : prompt?.save ?? 'Сохранить и выйти'} size="lg" disabled={saving}
        onPress={() => void saveAndLeave()} /> : null}
      {prompt ? <>
        {/* Three full-width actions: the long labels do not fit side by side on a 320 pt screen. */}
        <Button title="Выйти без сохранения" variant="danger" size="lg" disabled={saving} onPress={leave} />
        <Button title="Продолжить редактирование" variant="secondary" size="lg" disabled={saving} onPress={stay} />
      </> : <View style={styles.row}>
        <View style={styles.cell}>
          <Button title="Продолжить редактирование" variant="secondary" size="lg" disabled={saving} onPress={stay} />
        </View>
        <View style={styles.cell}>
          <Button title="Выйти без сохранения" variant="danger" size="lg" disabled={saving} onPress={leave} />
        </View>
      </View>}
    </View>}>
    <SheetScrollView contentContainerStyle={styles.body}>
      <Text style={styles.text} translate>{prompt?.question ?? (canSave ? 'Сохранить изменения перед переходом на другую страницу?'
        : 'Изменения в документе ещё не сохранены. Остаться на странице и закончить работу?')}</Text>
      {saveFailed ? <Text accessibilityRole="alert" style={styles.error} translate>
        Не удалось сохранить изменения. Проверьте поля и повторите попытку.</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  footerStack: { gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  cell: { flex: 1 },
  body: { paddingBottom: spacing.sm },
  text: { fontSize: fontSize.sm, color: colors.textSecondary },
  error: { marginTop: spacing.sm, fontSize: fontSize.sm, color: colors.danger },
});
