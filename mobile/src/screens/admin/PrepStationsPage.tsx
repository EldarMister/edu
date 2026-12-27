import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { usePrepStations, usePrepStationMutations, type PreparationStation, type StationOrderMode } from '@/services/api/prepStations';
import { useAuth } from '@/store/auth';
import { colors, fontSize, spacing } from '@/theme';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { DocumentField } from './DocumentField';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WarehouseDirectorySearch, WarehouseDirectorySort } from './WarehouseDirectoryTable';

type StationStatus = '' | 'active' | 'archived';
const STATUS_OPTIONS: { value: StationStatus; label: string }[] = [
  { value: '', label: 'Все станции' },
  { value: 'active', label: 'Активные' },
  { value: 'archived', label: 'В архиве' },
];

const ORDER_MODES: { value: StationOrderMode; label: string; hint: string }[] = [
  { value: 'screen', label: 'Планшет', hint: 'Повар видит заказы на экране и сам отмечает, что блюдо готово.' },
  { value: 'both', label: 'Планшет и бегунки', hint: 'Заказ виден на экране и печатается на принтере. Готовность повар отмечает на планшете.' },
  { value: 'tickets', label: 'Только бегунки', hint: 'Заказ только печатается. Готовность никто не отмечает: касса и официант подают блюда сразу, без ожидания кухни.' },
];
const modeLabel = (mode?: StationOrderMode) => ORDER_MODES.find(({ value }) => value === (mode ?? 'screen'))!.label;

/** Бегунки включены, но ни один компьютер их не забирает: заказы до повара не дойдут. */
function noPrinter(station: PreparationStation) {
  return station.isActive && (station.orderMode ?? 'screen') !== 'screen'
    && (!station.ticketsAskedAt || Date.now() - Date.parse(station.ticketsAskedAt) > 3 * 60_000);
}

export function PrepStationsPage() {
  const editable = useAuth((state) => state.user?.role === 'OWNER');
  const t = useT();
  const query = usePrepStations();
  const cards = useRecordCards();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StationStatus>('');
  const [ascending, setAscending] = useState(true);
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [deleting, setDeleting] = useState<PreparationStation | null>(null);
  const needle = search.trim().toLocaleLowerCase('ru');
  const rows = (query.data ?? []).map((station) => ({
    station,
    label: station.isBuiltIn ? t(station.name) : station.name,
  })).filter(({ station, label }) => (
    (!status || station.isActive === (status === 'active')) && label.toLocaleLowerCase('ru').includes(needle)
  )).sort((a, b) => a.label.localeCompare(b.label, 'ru') * (ascending ? 1 : -1));
  const editing = editor ? query.data?.find(({ id }) => id === editor.id) : undefined;
  const closeEditor = () => setEditor(null);
  const stationName = (station: PreparationStation, label: string, style?: ViewStyle) => editable
    ? <FastPressable style={style} accessibilityRole="button" accessibilityLabel={t('Редактировать станцию') + ': ' + label} onPress={() => setEditor({ id: station.id })}>
      <Text style={styles.link} numberOfLines={1}>{label}</Text>
    </FastPressable> : <Text style={[style, styles.name]} numberOfLines={1}>{label}</Text>;
  const mode = (station: PreparationStation) => <Text style={styles.name}>
    {t(modeLabel(station.orderMode))}{noPrinter(station) ? <Text style={styles.warning}> · {t('не печатаются')}</Text> : null}
  </Text>;
  const state = (station: PreparationStation) => <Text style={station.isActive ? styles.name : styles.muted} translate>{station.isActive ? 'Активна' : 'В архиве'}</Text>;
  const actions = (station: PreparationStation, label: string) => editable ? <RowActions>
    <RowActionButton kind="edit" label={t('Редактировать станцию') + ': ' + label} onPress={() => setEditor({ id: station.id })} />
    <RowActionsMenu label={t('Другие действия') + ': ' + label}
      actions={station.isBuiltIn ? [] : [{ label: 'Удалить', danger: true, onAction: () => setDeleting(station) }]} />
  </RowActions> : null;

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
          {cards ? null : <>
            <Text style={[styles.mode, styles.head]} translate>Заказы</Text>
            <Text style={[styles.status, styles.head]} translate>Статус</Text>
            {editable && <View style={styles.actions} />}
          </>}
        </View>
        {rows.map(({ station, label }, index) => cards ? <RecordCard key={station.id} first={!index} title={stationName(station, label)} trailing={actions(station, label)}>
          <RecordMetric label="Заказы">{mode(station)}</RecordMetric>
          <RecordMetric label="Статус">{state(station)}</RecordMetric>
        </RecordCard> : <View key={station.id} style={styles.row}>
          {stationName(station, label, styles.nameCell)}
          <View style={styles.mode}>{mode(station)}</View>
          <View style={styles.status}>{state(station)}</View>
          {editable && <View style={styles.actions}>{actions(station, label)}</View>}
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

function StationEditor({ station, onClose }: { station?: PreparationStation; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { create, update } = usePrepStationMutations();
  const t = useT();
  const [name, setName] = useState(station?.name ?? '');
  const [active, setActive] = useState(station?.isActive ?? true);
  const savedMode = station?.orderMode ?? 'screen';
  const [orderMode, setOrderMode] = useState<StationOrderMode>(savedMode);
  const [error, setError] = useState('');
  const saving = create.isPending || update.isPending;
  const guarded = useGuardedEditorClose(name !== (station?.name ?? '') || active !== (station?.isActive ?? true) || orderMode !== savedMode, onClose);

  async function save() {
    const value = name.trim();
    if (!value || saving) return;
    setError('');
    try {
      // A changed mode only: a server before the tickets refuses the field, and saving the name must not depend on it.
      const mode = orderMode === savedMode ? {} : { orderMode };
      if (!station) await create.mutateAsync({ name: value, ...mode });
      else if (station.name !== value || station.isActive !== active || orderMode !== savedMode) {
        await update.mutateAsync({ id: station.id, name: value, isActive: active, ...mode });
      }
      guarded.markSaved();
      onClose();
    } catch (cause) {
      setError(apiError(cause));
    }
  }

  const close = () => { if (!saving) guarded.close(); };
  return <BottomSheet visible title={station ? 'Редактирование станции' : 'Добавление станции'}
    presentation={width >= 768 ? 'dialog' : 'bottom'} panelStyle={styles.editor} dismissible={!saving} onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" size="md" disabled={saving} onPress={close} />
      <Button title="Сохранить" size="md" disabled={!name.trim()} loading={saving} onPress={() => void save()} />
    </View>}>
    <View style={styles.form}>
      <DocumentField label="Название">
        <Field accessibilityLabel={t('Название станции')} value={name}
          placeholder="Например, «Кухня»" onChangeText={setName} maxLength={80} editable={!saving} />
      </DocumentField>
      <DocumentField label="Заказы приходят">
        <View accessibilityRole="radiogroup" accessibilityLabel={t('Заказы приходят')} style={styles.modes}>
          {ORDER_MODES.map(({ value, label, hint }) => {
            const checked = orderMode === value;
            return <FastPressable key={value} accessibilityRole="radio" accessibilityLabel={t(label)} accessibilityState={{ checked, disabled: saving }}
              disabled={saving} onPress={() => setOrderMode(value)} style={styles.modeOption}>
              <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
              <View style={styles.modeText}>
                <Text style={styles.name} translate>{label}</Text>
                <Text style={styles.muted} translate>{hint}</Text>
              </View>
            </FastPressable>;
          })}
        </View>
        {orderMode !== 'screen' && (!station || savedMode === 'screen' || noPrinter(station)) ? <Text style={[styles.printerNote, styles.warning]} translate>
          Бегунки сейчас никто не печатает. Откройте на компьютере кассы программу кассы или печати чеков и выберите принтер для этой станции.
        </Text> : null}
      </DocumentField>
      {station && <DocumentField label="Статус">
        <FormCheckbox checked={active} onChange={setActive} disabled={saving} accessibilityLabel="Активна" style={styles.check}>
          <Text style={styles.name} translate>Активна</Text>
        </FormCheckbox>
      </DocumentField>}
    </View>
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </BottomSheet>;
}

function DeleteStation({ station, onClose }: { station: PreparationStation; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { remove } = usePrepStationMutations();
  const [confirmation, setConfirmation] = useState('');
  const confirmed = confirmation.trim() === station.name;
  return <BottomSheet visible title="Удалить станцию?" presentation={width >= 768 ? 'dialog' : 'bottom'}
    dismissible={!remove.isPending} onClose={onClose} footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={onClose} style={styles.grow} />
      <Button title={remove.isPending ? "Удаляем…" : "Удалить"} variant="danger" fontWeight="600" style={styles.grow} disabled={!confirmed || remove.isPending} onPress={() => {
        if (confirmed && !remove.isPending) remove.mutate({ id: station.id, confirmation }, { onSuccess: onClose });
      }} />
    </View>}>
    <View style={styles.dialogContent}>
      <Text style={styles.noticeText} translate>Удалить станцию «{station.name}»?</Text>
      <Field label="Введите название станции для подтверждения" value={confirmation}
        onChangeText={setConfirmation} maxLength={80} autoCorrect={false} autoCapitalize="none" editable={!remove.isPending} />
      {remove.error && <Text accessibilityRole="alert" style={styles.error}>{apiError(remove.error)}</Text>}
    </View>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: 20 },
  // PWA .poster-directory-surface: a white sheet, rounded at the top, without a frame.
  table: { backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.lg },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border },
  nameCell: { flex: 1.7, minWidth: 0 },
  name: { fontSize: 14, color: colors.textPrimary },
  head: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  mode: { flex: 2, minWidth: 0 },
  status: { flex: 1, minWidth: 70 },
  warning: { fontSize: 14, color: colors.warning },
  muted: { fontSize: 14, color: colors.textMuted },
  editor: { maxWidth: 672 },
  form: { gap: spacing.lg },
  modes: { gap: 10, paddingTop: spacing.sm },
  modeOption: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  modeText: { flex: 1, minWidth: 0 },
  radio: { width: 16, height: 16, marginTop: 2, borderRadius: 8, borderWidth: 1, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  printerNote: { marginTop: 6 },
  check: { minHeight: 36 },
  grow: { flex: 1 },
  actions: { width: 80 },
  dialogContent: { gap: spacing.sm },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  link: { fontSize: 14, color: colors.primary },
  notice: { paddingVertical: 36, paddingHorizontal: spacing.md, textAlign: 'center' },
  error: { color: colors.danger, fontSize: fontSize.sm },
  noticeText: { color: colors.textSecondary, fontSize: fontSize.sm },
});
