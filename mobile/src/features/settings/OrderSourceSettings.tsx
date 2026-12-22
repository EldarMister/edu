// Port of PWA features/settings/OrderSourceSettings.tsx: «Настройки → Заказы → Источники заказов».
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { Button, Loading, Toggle } from '@/components/ui';
import { FinanceEditorPage } from '@/features/finance/components';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { WarehouseDirectoryField } from '@/screens/admin/WarehouseDirectoryTable';
import { useChangeOrderSource, useOrderSources, type OrderSource } from '@/services/api/orderSources';
import { colors, spacing } from '@/theme';
import { SettingsLink, SettingsSection, settingsStyles } from './SettingsLayout';

/** The table of sources: «Отображать на кассе» saves at once; the editor opens in place of the settings page. */
export function OrderSourceSettings({ editable, open }: { editable: boolean; open: (id?: string) => void }) {
  const t = useT();
  const sources = useOrderSources();
  const change = useChangeOrderSource();
  return <SettingsSection title="Источники заказов">
    {sources.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(sources.error)}</Text> : null}
    {change.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(change.error)}</Text> : null}
    {sources.data?.length ? <View style={styles.table}>
      <View style={settingsStyles.tableHead}>
        <Text style={[settingsStyles.tableHeadCell, styles.name]} translate>Название</Text>
        <Text style={[settingsStyles.tableHeadCell, styles.toggle]} translate>Отображать на кассе</Text>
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
          <SettingsLink onPress={() => { if (!change.isPending) open(row.id); }}>Редактировать</SettingsLink>
        </View> : null}
      </View>)}
    </View> : null}
    {editable ? <View style={styles.add}>
      <Button title="Добавить источник" variant="secondary" size="md" style={settingsStyles.button} disabled={change.isPending}
        onPress={() => open()} />
    </View> : null}
  </SettingsSection>;
}

export function OrderSourceEditor({ id, editable, close }: { id?: string; editable: boolean; close: () => void }) {
  const sources = useOrderSources();
  const source = sources.data?.find((row) => row.id === id);
  if (id && !source) return <FinanceEditorPage title="Источник заказа" onClose={close}>
    {sources.isPending ? <Loading /> : <Text accessibilityRole="alert" style={styles.error} translate={!sources.isError}>
      {sources.isError ? apiError(sources.error) : 'Источник заказа не найден'}
    </Text>}
  </FinanceEditorPage>;
  return <SourceForm key={id ?? 'new'} source={source} editable={editable} close={close} />;
}

function SourceForm({ source, editable, close }: { source?: OrderSource; editable: boolean; close: () => void }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const [name, setName] = useState(source?.name ?? '');
  const [visible, setVisible] = useState(source?.visibleOnPos ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const change = useChangeOrderSource();
  const dirty = name !== (source?.name ?? '') || visible !== (source?.visibleOnPos ?? true);
  const guarded = useGuardedEditorClose(editable && dirty, close, save);
  async function save() {
    if (!editable || !name.trim() || change.isPending) return false;
    try {
      await change.mutateAsync({ id: source?.id, data: { name: name.trim(), visibleOnPos: visible } });
      guarded.markSaved();
      return true;
    } catch { return false; }
  }
  const back = () => { if (!change.isPending) guarded.close(); };
  return <FinanceEditorPage title={source ? 'Источник заказа' : 'Новый источник заказа'} onClose={back} footer={<View style={styles.footer}>
    {editable ? <Button title="Сохранить" size="md" disabled={!dirty || !name.trim() || change.isPending}
      onPress={() => void save().then((saved) => { if (saved) close(); })} /> : null}
    <Button title="Назад" variant="secondary" size="md" disabled={change.isPending} onPress={back} />
    {editable && source ? <Button title="Удалить" variant="secondary" danger size="md" disabled={change.isPending} style={styles.ghost}
      onPress={() => setConfirmDelete(true)} /> : null}
  </View>}>
    <View style={styles.form}>
      <WarehouseDirectoryField label="Название" wide={wide}>
        <TextInput accessibilityLabel="Название" style={settingsStyles.input} value={name} maxLength={120}
          editable={editable && !change.isPending} onChangeText={setName} />
      </WarehouseDirectoryField>
      <WarehouseDirectoryField label="Отображать на кассе" wide={wide}>
        <View style={styles.switch}>
          <Toggle accessibilityLabel={t('Отображать на кассе')} checked={visible} disabled={!editable || change.isPending} onChange={setVisible} />
        </View>
      </WarehouseDirectoryField>
      {change.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(change.error)}</Text> : null}
    </View>
    {confirmDelete && source ? <BottomSheet visible modal={448} title="Удалить источник заказа?" dismissible={!change.isPending}
      onClose={() => { if (!change.isPending) setConfirmDelete(false); }} footer={<View style={[styles.footer, styles.end]}>
        <Button title="Отмена" variant="secondary" size="md" disabled={change.isPending} onPress={() => setConfirmDelete(false)} />
        <Button title="Удалить" variant="danger" size="md" disabled={change.isPending} onPress={async () => {
          try {
            await change.mutateAsync({ id: source.id, remove: true });
            guarded.markSaved();
            close();
          } catch { setConfirmDelete(false); }
        }} />
      </View>}>
      <Text style={settingsStyles.tableText}>{source.name}</Text>
    </BottomSheet> : null}
  </FinanceEditorPage>;
}

const styles = StyleSheet.create({
  table: { maxWidth: 903, marginTop: 8 },
  name: { flex: 1, minWidth: 0 },
  toggle: { width: 116 },
  link: { width: 120 },
  add: { flexDirection: 'row', marginTop: 8 },
  form: { gap: spacing.lg },
  switch: { alignItems: 'flex-start' },
  ghost: { borderColor: 'transparent', backgroundColor: 'transparent' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  end: { flexGrow: 1, justifyContent: 'flex-end' },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
});
