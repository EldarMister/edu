import React, { useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select, type SelectOption } from '@/components/Select';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { qty, useIngredients, type Ingredient, type WarehouseLocation } from '@/services/api/warehouse';
import {
  useProcessingDocument, useProcessingMutations, useWarehouseProcessing, type ProcessingDocument,
  type ProcessingLine, type ProcessingValues,
} from '@/services/api/warehouseProcessing';
import { unitTypeOf, unitsForType } from '@/services/api/warehouseUnits';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, radius, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { allocatedProcessingShare, changeProcessingUnit, processingDraftRow, processingFormInput, type ProcessingDraftRow } from '@/utils/warehouseProcessingForm';
import { warehouseDateTimeIso, warehouseTimeDisplay,
  warehouseTimingError, warehouseTimingFor, warehouseTimingValue } from '@/utils/warehouseTiming';
import { CatalogueIngredientEditor } from './MenuStockCatalogue';
import { WarehouseOperationDateField } from './WarehouseOperationDateField';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { WarehouseColumnButton, WarehouseFilters, visibleWarehouseColumns } from './WarehouseFilters';
import { useWarehouseListPeriod } from './WarehouseListPeriod';
import { WarehouseConfirmDialog, WarehouseRowIconButton, WarehouseStatusChip } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { formatDocumentListDate } from './WarehouseDocumentRegister';

const statuses = { draft: 'Черновик', posted: 'Проведена', reversed: 'Проведение отменено' } as const;
const formatPrice = (value: number | null | undefined) => value == null ? '—'
  : value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' с';
const rowSummary = (rows: ProcessingLine[]) =>
  rows.map((line) => line.name + ' · ' + qty(line.quantity, line.unitLabel)).join(', ') || '—';
const processingColumns = { date: 'Дата', inputs: 'Исходные продукты', outputs: 'Полученные продукты', note: 'Комментарий' };
type ProcessingColumn = keyof typeof processingColumns;
const defaultColumns = Object.keys(processingColumns) as ProcessingColumn[];
const pageSize = 25;

type ProcessingScope = { warehouseId?: string; locations: WarehouseLocation[] };

export function WarehouseProcessingTab({ warehouseId, locations, warehouseFilter, onResetWarehouse }: ProcessingScope & {
  warehouseFilter?: ReactNode;
  onResetWarehouse?: () => void;
}) {
  const { canAction } = usePermissions();
  const canProduce = canAction('warehouseProduce');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<{ id?: string; copy?: ProcessingDocument } | null>(null);
  const period = useWarehouseListPeriod('month', 'Период', () => setPage(1));
  const [savedColumns, saveColumns] = useColumnPreference<ProcessingColumn>('warehouse-processing', []);
  const columns = visibleWarehouseColumns(savedColumns, defaultColumns);
  const from = period.range.dateFrom ? warehouseDateTimeIso({ date: period.range.dateFrom, time: '00:00' }) : undefined;
  const endMinute = period.range.dateTo ? warehouseDateTimeIso({ date: period.range.dateTo, time: '23:59' }) : undefined;
  const to = endMinute ? new Date(Date.parse(endMinute) + 59_999).toISOString() : undefined;
  const query = useWarehouseProcessing({ warehouseId, search: search.trim() || undefined, from, to });
  const documents = query.data ?? [];
  const pageCount = Math.max(1, Math.ceil(documents.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const filtered = !!(search || period.changed || warehouseId);
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const cell = (document: ProcessingDocument, column: ProcessingColumn) => column === 'date'
    ? <View key={column} style={styles.dateColumn}>
      <FastPressable accessibilityRole="button" onPress={() => setEditor({ id: document.id })}>
        <Text style={styles.link}>{formatDocumentListDate(document.date)}</Text>
      </FastPressable>
      {document.status !== 'posted' && <View style={styles.statusRow}><WarehouseStatusChip status={document.status}>{statuses[document.status]}</WarehouseStatusChip></View>}
    </View>
    : <Text key={column} style={styles.productsColumn}>{column === 'note' ? document.note || '—' : rowSummary(document[column])}</Text>;

  return <View style={styles.stack}>
    <View style={styles.headerActions}>
      <WarehouseColumnButton columns={columns} available={defaultColumns} resetColumns={defaultColumns}
        label={(key) => processingColumns[key]} onChange={(next) => saveColumns(next.join(',') === defaultColumns.join(',') ? [] : next)} />
      {canAction('exportReports') ? <WarehouseWorkbook iconOnly label="Экспорт Excel" url="/admin/warehouse/processing/register.xlsx"
        body={{ ids: documents.map(({ id }) => id), columns }} filename="Переработки.xlsx" disabled={!documents.length} /> : null}
      {canProduce && <Button title="Добавить" size="md" disabled={!locations.length} onPress={() => setEditor({})} />}
    </View>
    <Card style={styles.registrySurface}>
      <View style={styles.registryToolbar}>
        <WarehouseFilters view="processing" filters={[
          { key: 'period', label: 'Период', defaultVisible: true, control: period.filter, clear: period.changed ? period.reset : undefined },
          { key: 'warehouse', label: 'Склад', defaultVisible: true, control: warehouseFilter,
            clear: warehouseId ? () => { onResetWarehouse?.(); setPage(1); } : undefined },
        ]} />
        <Field value={search} placeholder="Поиск..." accessibilityLabel="Поиск переработок" containerStyle={styles.searchContainer}
          style={styles.search} maxLength={160}
          onChangeText={(value) => { setSearch(value); setPage(1); }} />
      </View>
      {filtered && <InlineProcessingAction label="Сбросить всё" onPress={() => {
        setSearch(''); period.reset(); setPage(1); onResetWarehouse?.();
      }} />}
      {query.isPending && <ActivityIndicator color={colors.primary} />}
      {query.isError && <QueryError error={query.error} retry={() => void query.refetch()} />}
      {query.isSuccess && (documents.length && cards ? <View>
        {documents.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((document, index) => <RecordCard key={document.id} first={index === 0}
          title={<View style={styles.cardTitle}>
            <FastPressable accessibilityRole="button" onPress={() => setEditor({ id: document.id })}>
              <Text style={styles.link}>{formatDocumentListDate(document.date)}</Text>
            </FastPressable>
            {document.status !== 'posted' && <WarehouseStatusChip status={document.status}>{statuses[document.status]}</WarehouseStatusChip>}
          </View>}
          trailing={<>
            {document.status === 'draft' ? <WarehouseRowIconButton icon="edit" label="Редактировать переработку" onPress={() => setEditor({ id: document.id })} />
              : <InlineProcessingAction label="Открыть" onPress={() => setEditor({ id: document.id })} />}
            {canProduce && <InlineProcessingAction label="Копировать" onPress={() => setEditor({ copy: document })} />}
          </>}>
          {columns.filter((column) => column !== 'date').map((column) => <RecordMetric key={column} label={processingColumns[column]} wide
            value={column === 'note' ? document.note || '—' : rowSummary(document[column])} />)}
        </RecordCard>)}
      </View> : documents.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled">
          <View style={styles.register}>
            <View style={styles.registerRow}>
              {columns.map((column) => <Text key={column} style={[column === 'date' ? styles.dateColumn : styles.productsColumn, styles.muted]} translate>
                {processingColumns[column]}</Text>)}
            </View>
            {documents.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((document) => (
              <View key={document.id} style={styles.registerRow}>
                {columns.map((column) => cell(document, column))}
                <View style={styles.rowActions}>
                  {document.status === 'draft' ? <WarehouseRowIconButton icon="edit" label="Редактировать переработку" onPress={() => setEditor({ id: document.id })} />
                    : <InlineProcessingAction label="Открыть" onPress={() => setEditor({ id: document.id })} />}
                  {canProduce && <InlineProcessingAction label="Копировать" onPress={() => setEditor({ copy: document })} />}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      ) : <View style={styles.empty}>
        <Text style={styles.heading} translate>{filtered ? 'Ничего не найдено' : 'Здесь будут переработки'}</Text>
        <Text style={styles.muted} translate>{filtered ? 'Попробуйте изменить поиск или период.' : 'Нажмите «Добавить», чтобы создать первую переработку.'}</Text>
      </View>)}
    </Card>
    {query.isSuccess && pageCount > 1 && <View style={styles.toolbar}>
      <Button title="Назад" size="md" variant="secondary" disabled={currentPage === 1} onPress={() => setPage(currentPage - 1)} />
      <Text>{currentPage} / {pageCount}</Text>
      <Button title="Далее" size="md" variant="secondary" disabled={currentPage === pageCount} onPress={() => setPage(currentPage + 1)} />
    </View>}
    {editor && <ProcessingEditor key={editor.id ?? editor.copy?.id ?? 'new'} {...{ warehouseId, locations }}
      id={editor.id} copy={editor.copy} onClose={() => setEditor(null)} />}
  </View>;
}

export function ProcessingEditor({ id, copy, warehouseId, locations, onClose }: ProcessingScope & {
  id?: string; copy?: ProcessingDocument; onClose: () => void;
}) {
  const query = useProcessingDocument(id ?? null);
  if (id && !query.data) return <WarehouseWorkspace title="Переработка" onClose={onClose} pending={query.isPending}>
    {query.isError ? <View style={styles.content}><QueryError error={query.error} retry={() => void query.refetch()} /></View> : null}
  </WarehouseWorkspace>;
  return <ProcessingForm initialDocument={query.data} copy={copy} warehouseId={warehouseId} locations={locations} onClose={onClose} />;
}

const emptyRow = (warehouseId: string, share = ''): ProcessingDraftRow => ({
  key: randomUUID(), ingredientId: '', warehouseId, name: '', quantity: '', unit: 'kg', share,
});
const workingValues = (effectiveAt: string | null | undefined, note: string, inputs: ProcessingDraftRow[], outputs: ProcessingDraftRow[]) =>
  JSON.stringify([effectiveAt, note, inputs.map(rowValues), outputs.map(rowValues)]);
const rowValues = ({ ingredientId, quantity, unit, warehouseId, share }: ProcessingDraftRow) =>
  [ingredientId, quantity, unit, warehouseId, share];

function ProcessingForm({ initialDocument, copy, warehouseId, locations, onClose }: ProcessingScope & {
  initialDocument?: ProcessingDocument; copy?: ProcessingDocument; onClose: () => void;
}) {
  const { canAction } = usePermissions();
  const notify = useNotifications((state) => state.push);
  const defaultId = warehouseId ?? locations.find((location) => location.isDefault)?.id ?? locations[0]?.id ?? '';
  const [document, setDocument] = useState(initialDocument);
  const source = initialDocument ?? copy;
  const initialRows = (output: boolean) => {
    const lines = output ? source?.outputs : source?.inputs;
    if (!lines?.length) return [emptyRow(defaultId, output ? '100' : '')];
    return lines.map((line) => {
      const row = processingDraftRow(line);
      return copy ? { ...row, savedLine: undefined } : row;
    });
  };
  const [timing, setTiming] = useState(() => warehouseTimingFor(initialDocument?.effectiveAt));
  const [note, setNote] = useState(source?.note ?? '');
  const [inputs, setInputs] = useState(() => initialRows(false));
  const [outputs, setOutputs] = useState(() => initialRows(true));
  const [savedValues, setSavedValues] = useState(() => workingValues(initialDocument?.effectiveAt ?? null, note, inputs, outputs));
  // Costs of the saved lines no longer apply once the composition changes (PWA rowsChanged).
  const [rowsChanged, setRowsChanged] = useState(!!copy);
  const [requestKey] = useState(() => randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState('');
  const [ingredientTarget, setIngredientTarget] = useState<{ key: string; output: boolean; name: string }>();
  const busy = useRef(false);
  const { save, transition } = useProcessingMutations();
  const editable = (!document || document.status === 'draft') && canAction('warehouseProduce');
  const catalogue = useIngredients('', undefined, editable);
  const eligible = useMemo(() => (catalogue.data ?? []).filter((item) => item.isActive && item.preparationMode !== 'virtual'), [catalogue.data]);
  const effectiveAt = warehouseTimingValue(timing, document?.effectiveAt);
  const timingError = warehouseTimingError(timing);
  const values = workingValues(effectiveAt, note, inputs, outputs);
  const dirty = editable && values !== savedValues;
  const { markSaved, confirmClose } = useEditorDirty(editable && (!!timingError || effectiveAt === undefined || dirty));
  const stale = !!document && !!initialDocument && document.revision < initialDocument.revision;
  const share = allocatedProcessingShare(outputs);
  const locationOptions = locations.map(({ id, name }) => ({ value: id, label: name, translate: false }));
  const changeInputs = (rows: ProcessingDraftRow[]) => { setInputs(rows); setRowsChanged(true); };
  const changeOutputs = (rows: ProcessingDraftRow[]) => { setOutputs(rows); setRowsChanged(true); };

  function adopt(saved: ProcessingDocument) {
    const nextInputs = saved.inputs.length ? saved.inputs.map(processingDraftRow) : [emptyRow(defaultId)];
    const nextOutputs = saved.outputs.length ? saved.outputs.map(processingDraftRow) : [emptyRow(defaultId, '100')];
    setDocument(saved);
    setTiming(warehouseTimingFor(saved.effectiveAt));
    setNote(saved.note ?? '');
    setInputs(nextInputs);
    setOutputs(nextOutputs);
    setRowsChanged(false);
    setSavedValues(workingValues(saved.effectiveAt ?? null, saved.note ?? '', nextInputs, nextOutputs));
  }

  function close() {
    if (busy.current) return;
    confirmClose(onClose);
  }

  async function saveDocument(complete: boolean, stayOpen = false): Promise<boolean> {
    if (busy.current || !editable || stale || timingError) return false;
    if (effectiveAt === undefined) { setError('Укажите дату и время переработки.'); return false; }
    const checked = processingFormInput(inputs, outputs, complete);
    if (checked.error) { setError(checked.error); return false; }
    const payload: ProcessingValues = { effectiveAt, note: note.trim(), inputs: checked.lines, outputs: checked.outputs };
    busy.current = true;
    setPending(true);
    setError('');
    try {
      let saved = document;
      if (!saved) {
        saved = await save.mutateAsync({ ...payload, complete, requestKey });
      } else if (dirty) {
        saved = await save.mutateAsync({ ...payload, id: saved.id, revision: saved.revision, complete });
      }
      if (complete && saved.status === 'draft') {
        saved = await transition.mutateAsync({ id: saved.id, revision: saved.revision, action: 'post' });
      }
      adopt(saved);
      markSaved();
      notify({ message: complete ? 'Переработка проведена' : 'Черновик переработки сохранён', type: 'success', at: new Date().toISOString() });
      if (!stayOpen) onClose();
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function reverse() {
    if (busy.current || document?.status !== 'posted' || document.reversalBlockedReason || !reason.trim() || stale || !canAction('warehouseApprove')) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const saved = await transition.mutateAsync({ id: document.id, revision: document.revision, action: 'reverse', note: reason.trim() });
      adopt(saved);
      markSaved();
      setReversing(false);
      notify({ message: 'Проведение переработки отменено', type: 'danger', at: new Date().toISOString() });
      onClose();
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const showCost = canAction('warehouseCosts');
  const totalText = !showCost ? undefined : editable && rowsChanged ? 'Итого будет рассчитано после сохранения'
    : document ? document.totalCost != null ? 'Итого: ' + formatPrice(document.totalCost) : 'Итого: стоимость неизвестна' : undefined;
  const footer = <View style={styles.footer}>
    {editable ? <View style={styles.actions}>
      <Button title="Сохранить" size="md" disabled={pending || stale || !!timingError || !catalogue.isSuccess} onPress={() => void saveDocument(true)} />
      <Button title="Сохранить черновик" size="md" variant="secondary" disabled={pending || stale || !!timingError || !catalogue.isSuccess}
        onPress={() => void saveDocument(false)} />
    </View> : <View style={styles.actions}>
      <WarehouseStatusChip status={document?.status ?? 'draft'}>{statuses[document?.status ?? 'draft']}</WarehouseStatusChip>
      {document?.status === 'posted' && canAction('warehouseApprove') ? <Button title="Отменить проведение" size="md" variant="secondary"
        disabled={pending || stale || !!document.reversalBlockedReason} onPress={() => { setReason(''); setError(''); setReversing(true); }} /> : null}
    </View>}
    {totalText ? <Text style={styles.heading} translate={totalText.startsWith('Итого будет') || totalText.endsWith('неизвестна')}>{totalText}</Text> : null}
  </View>;

  return <WarehouseWorkspace title={document ? 'Переработка' : 'Новая переработка'} onClose={close} footer={footer}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {document && !editable && canAction('exportReports') ? <View style={styles.headerActions}>
        <WarehouseWorkbook label="Скачать акт Excel" url={`/admin/warehouse/processing/${encodeURIComponent(document.id)}/act.xlsx`}
          filename={`Акт переработки ${document.id.slice(0, 8)}.xlsx`} />
      </View> : null}
      <Card style={styles.metadata}>
        {editable ? <>
          <WarehouseOperationDateField label="Дата и время переработки" value={timing} onChange={setTiming} disabled={pending || stale} />
          <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={1000} multiline
            style={styles.note} editable={!pending && !stale} />
        </> : <>
          {document ? <Value label="Дата и время переработки" value={warehouseTimeDisplay(document.date)} /> : null}
          <Value label="Комментарий" value={note || '—'} />
        </>}
        {document && <View style={styles.valueRow}>
          <Text style={styles.muted} translate>Статус</Text>
          <WarehouseStatusChip status={document.status}>{statuses[document.status]}</WarehouseStatusChip>
        </View>}
        {document?.postedAt ? <Value label="Проведено" value={warehouseTimeDisplay(document.postedAt)} /> : null}
        {document?.status === 'reversed' && document.reversedAt ? <Value label="Проведение отменено" value={warehouseTimeDisplay(document.reversedAt)} /> : null}
        {document?.status === 'reversed' && document.reverseReason ? <Value label="Причина отмены" value={document.reverseReason} /> : null}
      </Card>
      {stale && <Card style={styles.stack}>
        <Text style={styles.error}>Документ изменён другим сотрудником.</Text>
        <Button title="Загрузить актуальную версию" variant="secondary" disabled={pending} onPress={() => {
          if (!initialDocument) return;
          const load = () => { adopt(initialDocument); setError(''); };
          if (dirty) Alert.alert('Загрузить актуальную версию?', 'Несохранённые изменения будут сброшены.', [
            { text: 'Назад', style: 'cancel' }, { text: 'Загрузить', style: 'destructive', onPress: load },
          ]); else load();
        }} />
      </Card>}
      {editable && catalogue.isPending && <ActivityIndicator color={colors.primary} />}
      {editable && catalogue.isError && <QueryError error={catalogue.error} retry={() => void catalogue.refetch()} />}
      <LineGroup title="Исходные продукты" rows={inputs} onChange={changeInputs} {...{ defaultId, eligible, locationOptions, editable, showCost, rowsChanged }}
        onCreateIngredient={canAction('warehouseReceive') ? (key, name) => setIngredientTarget({ key, output: false, name }) : undefined}
        disabled={pending || stale || (editable && !catalogue.isSuccess)} />
      <LineGroup title="Полученные продукты" output rows={outputs} onChange={changeOutputs} {...{ defaultId, eligible, locationOptions, editable, showCost, rowsChanged }}
        onCreateIngredient={canAction('warehouseReceive') ? (key, name) => setIngredientTarget({ key, output: true, name }) : undefined}
        disabled={pending || stale || (editable && !catalogue.isSuccess)} />
      {editable && <Text style={styles.hint}>
        <Text translate>Стоимость исходных продуктов определяется по остаткам на дату переработки. Распределите её между полученными продуктами.</Text>
        {' '}<Text translate>Сейчас распределено:</Text> {share.toLocaleString('ru-RU', { maximumFractionDigits: 4 })}%.
        {' '}<Text translate>«Сохранить» проведёт переработку и изменит остатки. Черновик сохраняет данные без изменения остатков.</Text>
        {' '}<Text translate>Если указали прошедшую дату, система пересчитает связанные складские движения.</Text>
      </Text>}
      {error && !reversing ? <Text style={styles.error} accessibilityRole="alert" translate>{error}</Text> : null}
      {document?.reversalBlockedReason ? <Text accessibilityRole="text" style={styles.blocked}>{document.reversalBlockedReason}</Text> : null}
    </ScrollView>
    {reversing && document ? <WarehouseConfirmDialog title="Отменить проведение" confirmLabel="Отменить проведение" pendingLabel="Отменяем…"
      pending={pending} error={error || undefined} onClose={() => setReversing(false)} onConfirm={() => void reverse()}>
      <Field label="Причина отмены проведения переработки" value={reason} onChangeText={setReason} editable={!pending}
        maxLength={2000} multiline style={styles.note} autoFocus />
    </WarehouseConfirmDialog> : null}
    {ingredientTarget && <CatalogueIngredientEditor item={null} compact defaultKind="raw" initialName={ingredientTarget.name}
      onClose={() => setIngredientTarget(undefined)}
      onSaved={(ingredient) => (ingredientTarget.output ? changeOutputs : changeInputs)((ingredientTarget.output ? outputs : inputs).map((row) =>
        row.key === ingredientTarget.key ? { ...row, ingredientId: ingredient.id, name: ingredient.name,
          unit: ingredient.displayUnit, savedLine: undefined } : row))} />}
  </WarehouseWorkspace>;
}

function LineGroup({ title, rows, onChange, defaultId, eligible, locationOptions, editable, disabled, showCost, rowsChanged, output = false, onCreateIngredient }: {
  title: string; rows: ProcessingDraftRow[]; onChange: (rows: ProcessingDraftRow[]) => void;
  defaultId: string; eligible: Ingredient[]; locationOptions: SelectOption<string>[];
  editable: boolean; disabled: boolean; showCost: boolean; rowsChanged: boolean; output?: boolean;
  onCreateIngredient?: (key: string, name: string) => void;
}) {
  const productLabel = output ? 'Полученный продукт' : 'Исходный продукт';
  const productOptions = eligible.map((item) => ({
    value: item.id, label: item.name, translate: false, searchText: item.category ?? undefined,
  }));
  return <Card style={styles.products}>
    <Text style={styles.heading} accessibilityRole="header" translate>{title}</Text>
    {!rows.length && !editable && <Text style={styles.muted}>Нет продуктов</Text>}
    {rows.map((row) => {
      const update = (next: ProcessingDraftRow) => onChange(rows.map((line) => line.key === row.key ? next : line));
      const patch = (value: Partial<ProcessingDraftRow>) => update({ ...row, ...value, savedLine: undefined });
      const saved = row.savedLine;
      const location = locationOptions.find((option) => option.value === row.warehouseId);
      const ingredient = eligible.find((item) => item.id === row.ingredientId);
      const costsOutdated = editable && rowsChanged;
      const unitCost = saved?.unitCost == null || costsOutdated ? row.ingredientId && editable ? 'По остатку' : '—' : formatPrice(saved.unitCost);
      const lineCost = saved?.lineCost == null || costsOutdated ? '—' : formatPrice(saved.lineCost);
      return <View key={row.key} style={styles.line}>
        {editable ? <>
          <View style={styles.lineHeading}>
            <View style={styles.filter}>
              <Select title={productLabel} placeholder={row.name || 'Выберите продукт'} searchable
                value={row.ingredientId} options={productOptions} disabled={disabled} style={styles.select}
                createOption={onCreateIngredient ? { onCreate: (name) => onCreateIngredient(row.key, name) } : undefined}
                onChange={(id) => {
                  const item = eligible.find((entry) => entry.id === id);
                  if (item && id !== row.ingredientId) patch({ ingredientId: id, name: item.name, unit: item.displayUnit });
                }} />
            </View>
            <FastPressable style={styles.remove} accessibilityRole="button" accessibilityLabel="Удалить строку" disabled={disabled}
              onPress={() => onChange(rows.length > 1 ? rows.filter((line) => line.key !== row.key) : [emptyRow(defaultId, output ? '100' : '')])}>
              <PwaIcon name="close" size={16} color={colors.textMuted} />
            </FastPressable>
          </View>
          <View style={styles.stackSmall}>
            <Text style={styles.muted} translate>Склад</Text>
            <Select title="Склад продукта" placeholder="Выберите склад" value={row.warehouseId} options={locationOptions} disabled={disabled}
              style={styles.select} onChange={(value) => patch({ warehouseId: value })} />
          </View>
          <View style={styles.toolbar}>
            <Field label="Количество" value={row.quantity} onChangeText={(quantity) => patch({ quantity })} containerStyle={styles.filter}
              accessibilityLabel={`Количество · ${ingredient?.name ?? row.name ?? (output ? 'полученный продукт' : 'исходный продукт')}`}
              keyboardType="decimal-pad" style={styles.numeric} editable={!disabled && !!row.ingredientId} />
            <View style={styles.filter}>
              <Text style={styles.muted} translate>Единица</Text>
              <Select title="Единица количества" value={row.unit} options={unitsForType(ingredient?.unitType ?? unitTypeOf(row.unit))}
                disabled={disabled || !row.ingredientId} style={styles.select} onChange={(unit) => update(changeProcessingUnit(row, unit))} />
            </View>
          </View>
          {output && <Field label="Пропорция себестоимости" accessibilityLabel="Доля себестоимости" value={row.share}
            onChangeText={(share) => patch({ share })} rightSlot={<Text style={styles.muted}>%</Text>}
            keyboardType="decimal-pad" style={styles.numeric} editable={!disabled && !!row.ingredientId} />}
        </> : <>
          <Text style={styles.heading}>{row.name || 'Продукт'}</Text>
          <Value label="Склад" value={location?.label || saved?.warehouseName || '—'} />
          <Value label="Количество" value={saved ? qty(saved.quantity, saved.unitLabel) : '—'} />
        </>}
        {showCost && (row.ingredientId || !editable) ? <View style={styles.stackSmall}>
          <Value label="Себестоимость" value={unitCost} translateValue={unitCost === 'По остатку'} />
          {!editable && <Value label="Пропорция себестоимости" value={saved?.costSharePercent == null ? '—' : String(saved.costSharePercent) + '%'} />}
          <Value label="Итого" value={lineCost} />
        </View> : null}
      </View>;
    })}
    {editable && <InlineProcessingAction label="+ Добавить" disabled={disabled || rows.length >= 200}
      onPress={() => onChange([...rows, emptyRow(defaultId, output ? rows.length ? '0' : '100' : '')])} />}
  </Card>;
}

function InlineProcessingAction({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return <FastPressable style={styles.inlineAction} accessibilityRole="button" disabled={disabled} onPress={onPress}>
    <Text style={disabled ? styles.muted : styles.link} translate>{label}</Text>
  </FastPressable>;
}

function Value({ label, value, translateValue = false }: { label: string; value: string; translateValue?: boolean }) {
  return <View style={styles.valueRow}><Text style={styles.muted} translate>{label}</Text>
    <Text style={styles.value} translate={translateValue}>{value}</Text></View>;
}

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <View style={styles.stackSmall}>
    <Text style={styles.error}>{apiError(error)}</Text>
    <Button title="Повторить" size="md" variant="secondary" onPress={retry} />
  </View>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, gap: spacing.md },
  stack: { gap: spacing.md },
  stackSmall: { gap: spacing.xs },
  metadata: { padding: 12, gap: 12 },
  products: { padding: 12, gap: spacing.sm },
  registrySurface: { padding: 12, gap: spacing.sm },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  registryToolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  searchContainer: { flexBasis: '100%' },
  search: { height: 36, borderRadius: 20 },
  select: { height: 36, borderRadius: radius.sm, paddingHorizontal: 9 },
  numeric: { height: 36, borderRadius: radius.sm, textAlign: 'right' },
  note: { minHeight: 56, height: 'auto', textAlignVertical: 'top', borderRadius: radius.sm, paddingTop: 8, paddingBottom: 8 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  filter: { flex: 1, gap: spacing.xs },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  footer: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  empty: { paddingVertical: spacing.xl, gap: spacing.sm, alignItems: 'center' },
  register: { minWidth: 800 },
  registerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingVertical: 10 },
  dateColumn: { width: 152 },
  productsColumn: { width: 248, color: colors.textPrimary },
  heading: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  line: { gap: spacing.sm, borderTopColor: colors.border, borderTopWidth: 1, paddingTop: spacing.sm },
  lineHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  remove: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  inlineAction: { minHeight: 32, alignSelf: 'flex-start', justifyContent: 'center' },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  link: { color: colors.primary },
  error: { color: colors.danger, fontSize: fontSize.sm },
  valueRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  value: { color: colors.textPrimary, flexShrink: 1, textAlign: 'right' },
  statusRow: { marginTop: 4, alignItems: 'flex-start' },
  hint: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  blocked: { borderRadius: radius.sm, padding: 12, fontSize: fontSize.sm, color: colors.textSecondary, backgroundColor: colors.background },
});
