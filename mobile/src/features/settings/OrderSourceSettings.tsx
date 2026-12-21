// Port of PWA features/settings/OrderSourceSettings.tsx: «Настройки → Заказы → Источники заказов».
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { Button, Field, Toggle } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useChangeOrderSource, useOrderSources, type OrderSource } from '@/services/api/orderSources';
import { colors, spacing } from '@/theme';
import { SettingsLink, SettingsSection, settingsStyles } from './SettingsLayout';

/** The table of sources: «Отображать на кассе» saves at once; the editor opens as a dialog (PWA EditorPage). */
export function OrderSourceSettings({ editable }: { editable: boolean }) {
  const t = useT();
  const sources = useOrderSources();
  const change = useChangeOrderSource();
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const source = editor?.id ? sources.data?.find((row) => row.id === editor.id) : undefined;
  return <SettingsSection title="Источники заказов">
    {sources.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(sources.error)}</Text> : null}
    {change.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(change.error)}</Text> : null}
    {sources.data?.length ? <View style={styles.table}>
      <View style={settingsStyles.tableHead}>
        <Text style={[settingsStyles.tableHeadCell, styles.name]} translate>Название</Text>
        <Text style={[settingsStyles.tableHeadCell, styles.toggle]} numberOfLines={1} translate>Отображать на кассе</Text>
        {editable ? <View style={styles.link} /> : null}
      </View>
      {sources.data.map((row) => <View key={row.id} style={settingsStyles.tableRow}>
        <Text style={[settingsStyles.tableCell, settingsStyles.tableText, styles.name]}>{row.name}</Text>
        <View style={[settingsStyles.tableCell, styles.toggle]}>
          <Toggle checked={row.visibleOnPos} disabled={!editable || change.isPending}
            accessibilityLabel={`${t('Отображать на кассе')} · ${row.name}`}
            onChange={(visibleOnPos) => change.mutate({ id: row.id, data: { visibleOnPos } })} />
        </View>
        {editable ? <View style={[settingsStyles.tableCell, styles.link]}>
          <SettingsLink onPress={() => { if (!change.isPending) setEditor({ id: row.id }); }}>Редактировать</SettingsLink>
        </View> : null}
      </View>)}
    </View> : null}
    {editable ? <View style={styles.add}>
      <Button title="Добавить источник" variant="secondary" size="md" style={settingsStyles.button} disabled={change.isPending}
        onPress={() => setEditor({})} />
    </View> : null}
    {editor && editor.id && !source && !sources.isPending ? <SourceMissing error={sources.error} onClose={() => setEditor(null)} /> : null}
    {editor && (!editor.id || source) ? <SourceForm key={source?.id ?? 'new'} source={source} editable={editable}
      onClose={() => setEditor(null)} /> : null}
  </SettingsSection>;
}

function SourceMissing({ error, onClose }: { error: unknown; onClose: () => void }) {
  return <BottomSheet visible modal={448} title="Источник заказа" onClose={onClose}
    footer={<Button title="Назад" variant="secondary" size="md" onPress={onClose} />}>
    <Text accessibilityRole="alert" style={styles.error} translate={!error}>{error ? apiError(error) : 'Источник заказа не найден'}</Text>
  </BottomSheet>;
}

function SourceForm({ source, editable, onClose }: { source?: OrderSource; editable: boolean; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState(source?.name ?? '');
  const [visible, setVisible] = useState(source?.visibleOnPos ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const change = useChangeOrderSource();
  const dirty = name !== (source?.name ?? '') || visible !== (source?.visibleOnPos ?? true);
  const guarded = useGuardedEditorClose(editable && dirty, onClose, save);
  async function save() {
    if (!editable || !name.trim() || change.isPending) return false;
    try {
      await change.mutateAsync({ id: source?.id, data: { name: name.trim(), visibleOnPos: visible } });
      guarded.markSaved();
      return true;
    } catch { return false; }
  }
  const close = () => { if (!change.isPending) guarded.close(); };
  return <BottomSheet visible modal={448} title={source ? 'Источник заказа' : 'Новый источник заказа'}
    dismissible={!change.isPending} onClose={close} footer={<View style={styles.footer}>
      {editable ? <Button title="Сохранить" size="md" disabled={!dirty || !name.trim() || change.isPending}
        onPress={() => void save().then((saved) => { if (saved) onClose(); })} /> : null}
      <Button title="Назад" variant="secondary" size="md" disabled={change.isPending} onPress={close} />
      {editable && source ? <Button title="Удалить" variant="secondary" danger size="md" disabled={change.isPending}
        onPress={() => setConfirmDelete(true)} /> : null}
    </View>}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Field label="Название" value={name} maxLength={120} editable={editable && !change.isPending} onChangeText={setName} />
      <View style={styles.field}>
        <Text style={styles.label} translate>Отображать на кассе</Text>
        <Toggle accessibilityLabel={t('Отображать на кассе')} checked={visible} disabled={!editable || change.isPending} onChange={setVisible} />
      </View>
      {change.isError && !confirmDelete ? <Text accessibilityRole="alert" style={styles.error}>{apiError(change.error)}</Text> : null}
    </SheetScrollView>
    {confirmDelete && source ? <BottomSheet visible modal={448} title="Удалить источник заказа?" dismissible={!change.isPending}
      onClose={() => { if (!change.isPending) setConfirmDelete(false); }} footer={<View style={[styles.footer, styles.end]}>
        <Button title="Отмена" variant="secondary" size="md" disabled={change.isPending} onPress={() => setConfirmDelete(false)} />
        <Button title="Удалить" variant="danger" size="md" disabled={change.isPending} onPress={async () => {
          try {
            await change.mutateAsync({ id: source.id, remove: true });
            guarded.markSaved();
            onClose();
          } catch { setConfirmDelete(false); }
        }} />
      </View>}>
      <Text style={settingsStyles.tableText}>{source.name}</Text>
    </BottomSheet> : null}
  </BottomSheet>;
}

const styles = StyleSheet.create({
  table: { maxWidth: 903, marginTop: 8 },
  name: { flex: 1, minWidth: 0 },
  toggle: { width: 150 },
  link: { width: 120 },
  add: { flexDirection: 'row', marginTop: 8 },
  form: { gap: spacing.md },
  field: { gap: 6, alignItems: 'flex-start' },
  label: { color: colors.textSecondary, fontSize: 14, fontWeight: '500' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  end: { justifyContent: 'flex-end' },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
});
