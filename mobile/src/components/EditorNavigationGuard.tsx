import React from 'react';
import { StyleSheet } from 'react-native';
import { create } from 'zustand';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { colors, fontSize, spacing } from '@/theme';

/**
 * Port of PWA components/EditorNavigationGuard.tsx.
 * Editors register their dirty state with useEditorDirty(); navigation code asks
 * confirmEditorNavigation(next) before leaving the current page. When some editor
 * has unsaved changes the shared «Есть несохранённые изменения» dialog is shown.
 */
type SaveEditor = () => Promise<boolean>;
type Entry = { dirty: boolean; saved: boolean; save?: SaveEditor };

const editors = new Set<Entry>();
const dirtyEditors = () => [...editors].filter((editor) => editor.dirty);

export function hasUnsavedEditors() {
  return dirtyEditors().length > 0;
}

/** Register a form independently of where its header/footer are rendered. */
export function useEditorDirty(dirty: boolean, save?: SaveEditor) {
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
  });
  const markSaved = React.useCallback(() => { entry.current.saved = true; entry.current.dirty = false; }, []);
  return { markSaved };
}

const useBlocker = create<{ proceed: (() => void) | null }>(() => ({ proceed: null }));

/** Runs `next` immediately, or after the user confirms leaving unsaved editors. */
export function confirmEditorNavigation(next: () => void) {
  if (!hasUnsavedEditors()) {
    next();
    return;
  }
  useBlocker.setState({ proceed: next });
}

/** Mount once near the root of a workspace (admin, terminal, kitchen). */
export function EditorNavigationGuard() {
  const proceed = useBlocker((state) => state.proceed);
  return proceed ? <UnsavedChangesDialog proceed={proceed} /> : null;
}

function UnsavedChangesDialog({ proceed }: { proceed: () => void }) {
  const [canSave] = React.useState(() => {
    const pending = dirtyEditors();
    return pending.length > 0 && pending.every((editor) => editor.save !== undefined);
  });
  const [saving, setSaving] = React.useState(false);
  const [saveFailed, setSaveFailed] = React.useState(false);
  const reset = () => useBlocker.setState({ proceed: null });
  const leave = () => {
    reset();
    for (const editor of dirtyEditors()) { editor.dirty = false; editor.saved = true; }
    proceed();
  };

  async function saveAndLeave() {
    if (saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      for (const editor of dirtyEditors()) {
        if (editor.dirty && (!editor.save || !await editor.save())) {
          setSaveFailed(true);
          return;
        }
      }
      reset();
      proceed();
    } finally {
      setSaving(false);
    }
  }

  const stay = () => { if (!saving) reset(); };

  return <BottomSheet visible title="Есть несохранённые изменения" presentation="center" hideHandle onClose={stay}
    footer={<View style={canSave ? styles.footerStack : undefined}>
      {canSave ? <Button title={saving ? 'Сохраняем…' : 'Сохранить и выйти'} size="lg" disabled={saving}
        onPress={() => void saveAndLeave()} /> : null}
      <View style={styles.row}>
        <View style={styles.cell}>
          <Button title="Продолжить редактирование" variant="secondary" size="lg" disabled={saving} onPress={stay} />
        </View>
        <View style={styles.cell}>
          <Button title="Выйти без сохранения" variant="danger" size="lg" disabled={saving} onPress={leave} />
        </View>
      </View>
    </View>}>
    <SheetScrollView contentContainerStyle={styles.body}>
      <Text style={styles.text} translate>{canSave ? 'Сохранить изменения перед переходом на другую страницу?'
        : 'Изменения в документе ещё не сохранены. Остаться на странице и закончить работу?'}</Text>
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
