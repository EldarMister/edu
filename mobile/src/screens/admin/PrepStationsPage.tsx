import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { PwaIcon } from '@/components/PwaIcon';
import { Button, Field, Toggle } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { usePrepStations, usePrepStationMutations } from '@/services/api/prepStations';
import { useAuth } from '@/store/auth';
import { colors, fontSize, radius, spacing } from '@/theme';
import type { PrepStationEntry } from '@/types';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WarehouseDirectorySearch, WarehouseDirectorySort } from './WarehouseDirectoryTable';

type StationStatus = '' | 'active' | 'archived';
const STATUS_OPTIONS: { value: StationStatus; label: string }[] = [
  { value: '', label: 'Все станции' },
  { value: 'active', label: 'Активные' },
  { value: 'archived', label: 'В архиве' },
];

export function PrepStationsPage() {
  const editable = useAuth((state) => state.user?.role === 'OWNER');
  const t = useT();
  const query = usePrepStations();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StationStatus>('');
  const [ascending, setAscending] = useState(true);
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [deleting, setDeleting] = useState<PrepStationEntry | null>(null);
  const needle = search.trim().toLocaleLowerCase('ru');
  const rows = (query.data ?? []).map((station) => ({
    station,
    label: station.isBuiltIn ? t(station.name) : station.name,
  })).filter(({ station, label }) => (
    (!status || station.isActive === (status === 'active')) && label.toLocaleLowerCase('ru').includes(needle)
  )).sort((a, b) => a.label.localeCompare(b.label, 'ru') * (ascending ? 1 : -1));
  const editing = editor ? query.data?.find(({ id }) => id === editor.id) : undefined;
  const closeEditor = () => setEditor(null);

  return <>
    <WorkspaceHeaderCount count={query.isSuccess ? rows.length : undefined} />
    {editable ? <WorkspaceHeaderActions>
      <Button title="Добавить" accessibilityLabel="Добавить станцию" size="md" onPress={() => setEditor({})} />
    </WorkspaceHeaderActions> : null}
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {query.isLoading && <AdminLoadingSkeleton />}
      {query.isError && !query.data && <View style={styles.toolbar}>
        <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
        <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
      </View>}
      {query.data && <View style={styles.table}>
        <AnchoredSelectScope>
          <View style={styles.toolbar}>
            <WarehouseDirectorySearch label="Поиск станции" value={search} onChange={setSearch} />
            <Select title="Статус станции" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          </View>
        </AnchoredSelectScope>
        <View style={styles.row}>
          <View style={styles.nameCell}>
            <WarehouseDirectorySort ascending={ascending} onToggle={() => setAscending((value) => !value)} />
          </View>
          <Text style={[styles.status, styles.muted]} translate>Статус</Text>
          {editable && <View style={styles.actions} />}
        </View>
        {rows.map(({ station, label }) => <View key={station.id} style={styles.row}>
          {editable ? <FastPressable style={styles.nameCell} accessibilityRole="button"
            accessibilityLabel={t('Редактировать станцию') + ': ' + label} onPress={() => setEditor({ id: station.id })}>
            <Text style={styles.link} numberOfLines={1}>{label}</Text>
          </FastPressable> : <Text style={[styles.nameCell, styles.name]} numberOfLines={1}>{label}</Text>}
          <Text style={[styles.status, styles.muted]} translate>{station.isActive ? 'Активна' : 'В архиве'}</Text>
          {editable && <View style={styles.actions}>
            <FastPressable accessibilityRole="button" accessibilityLabel={t('Редактировать станцию') + ': ' + label}
              onPress={() => setEditor({ id: station.id })} style={styles.action}>
              <PwaIcon name="pencil" size={16} color={colors.textMuted} />
            </FastPressable>
            {!station.isBuiltIn && <FastPressable accessibilityRole="button" accessibilityLabel={t('Удалить станцию') + ': ' + label}
              onPress={() => setDeleting(station)} style={styles.action}>
              <PwaIcon name="trash" size={16} color={colors.danger} />
            </FastPressable>}
          </View>}
        </View>)}
        {!rows.length && <Text style={[styles.notice, styles.muted]} translate>Станции не найдены</Text>}
      </View>}
    </ScrollView>
    {editor && !editable ? <StationNotice title="Нет доступа" onClose={closeEditor}>
      <Text accessibilityRole="alert" style={styles.noticeText} translate>У вас нет доступа к редактированию станций.</Text>
    </StationNotice> : editor?.id && query.isSuccess && !editing ? <StationNotice title="Станция не найдена" onClose={closeEditor}>
      <Text accessibilityRole="alert" style={styles.noticeText} translate>Станция по этой ссылке не найдена. Вернитесь к списку станций.</Text>
    </StationNotice> : editor && (!editor.id || editing) ? <StationEditor key={editing?.id ?? 'new'} station={editing} onClose={closeEditor} /> : null}
    {editable && deleting && <DeleteStation station={deleting} onClose={() => setDeleting(null)} />}
  </>;
}

function StationNotice({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  return <BottomSheet visible title={title} presentation={width >= 768 ? 'dialog' : 'bottom'} onClose={onClose}
    footer={<Button title="Закрыть" variant="secondary" onPress={onClose} />}>
    <View style={styles.dialogContent}>{children}</View>
  </BottomSheet>;
}

function StationEditor({ station, onClose }: { station?: PrepStationEntry; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { create, update } = usePrepStationMutations();
  const t = useT();
  const [name, setName] = useState(station?.name ?? '');
  const [active, setActive] = useState(station?.isActive ?? true);
  const [error, setError] = useState('');
  const saving = create.isPending || update.isPending;
  const guarded = useGuardedEditorClose(name !== (station?.name ?? '') || active !== (station?.isActive ?? true), onClose);

  async function save() {
    const value = name.trim();
    if (!value || saving) return;
    setError('');
    try {
      if (!station) await create.mutateAsync(value);
      else if (station.name !== value || station.isActive !== active) {
        await update.mutateAsync({ id: station.id, name: value, isActive: active });
      }
      guarded.markSaved();
      onClose();
    } catch (cause) {
      setError(apiError(cause));
    }
  }

  const close = () => { if (!saving) guarded.close(); };
  return <BottomSheet visible title={station ? 'Редактирование станции' : 'Добавление станции'}
    presentation={width >= 768 ? 'dialog' : 'bottom'} dismissible={!saving} onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" disabled={saving} onPress={close} />
      <Button title="Сохранить" disabled={!name.trim()} loading={saving} onPress={() => void save()} />
    </View>}>
    <Field label="Название" accessibilityLabel={t('Название станции')} value={name}
      placeholder="Например, «Кухня»" onChangeText={setName} maxLength={80} editable={!saving} />
    {station && <View style={styles.statusField}>
      <Text style={styles.name} translate>Статус</Text>
      <View style={styles.editorStatus}>
        <Text style={styles.name} translate>Активна</Text>
        <Toggle checked={active} onChange={setActive} disabled={saving} accessibilityLabel="Активна" />
      </View>
    </View>}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </BottomSheet>;
}

function DeleteStation({ station, onClose }: { station: PrepStationEntry; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { remove } = usePrepStationMutations();
  const [confirmation, setConfirmation] = useState('');
  const confirmed = confirmation.trim() === station.name;
  return <BottomSheet visible title="Удалить станцию?" presentation={width >= 768 ? 'dialog' : 'bottom'}
    dismissible={!remove.isPending} onClose={onClose} footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={onClose} />
      <Button title={remove.isPending ? "Удаляем…" : "Удалить"} variant="danger" disabled={!confirmed || remove.isPending} onPress={() => {
        if (confirmed && !remove.isPending) remove.mutate({ id: station.id, confirmation }, { onSuccess: onClose });
      }} />
    </View>}>
    <View style={styles.dialogContent}>
      <Text translate>Удалить станцию «{station.name}»?</Text>
      <Field label="Введите название станции для подтверждения" value={confirmation}
        onChangeText={setConfirmation} maxLength={80} autoCorrect={false} autoCapitalize="none" editable={!remove.isPending} />
      {remove.error && <Text accessibilityRole="alert" style={styles.error}>{apiError(remove.error)}</Text>}
    </View>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  table: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.md },
  row: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  nameCell: { flex: 1, minWidth: 0 },
  name: { fontSize: fontSize.base, color: colors.textPrimary },
  status: { minWidth: 70 },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  statusField: { gap: 4, marginTop: 12 },
  editorStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: spacing.sm },
  actions: { flexDirection: 'row', width: 72 },
  action: { width: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  dialogContent: { gap: spacing.sm },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  link: { fontSize: fontSize.sm, color: colors.primary, fontWeight: '500' },
  notice: { padding: spacing.md, textAlign: 'center' },
  error: { color: colors.danger, fontSize: fontSize.sm },
  noticeText: { color: colors.textSecondary, fontSize: fontSize.sm },
});
