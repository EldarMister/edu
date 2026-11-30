import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, FlatList, ScrollView, View } from '@/components/themed';
import { randomUUID } from 'expo-crypto';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { Alert, Text, TextInput } from '@/components/typography';
import { Button, Card, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import {
  stockDocumentWorkbook,
  useStockDocument,
  useStockDocumentMutations,
  useWriteoffReasons,
  type StockDocument,
  type StockDocumentItem,
  type StockDocumentKind,
  type StockInventoryMode,
} from '@/services/api/stockDocuments';
import { qty, useIngredients, useWarehousePackages, type WarehouseLocation } from '@/services/api/warehouse';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { money } from '@/utils/format';
import { balanceMoney } from '@/utils/warehouseBalance';
import { documentDisplayStatus, documentQuantities, STOCK_DOCUMENT_STATUS } from '@/utils/warehouseDocumentForm';
import { warehouseTimingFor, warehouseTimingValue, warehouseTimingError, warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { changeWriteoffUnit, recordedWriteoffAmounts, writeoffDraftLines, type DraftWriteoffLine } from '@/utils/warehouseWriteoffForm';
import { WarehouseTimingField } from './WarehouseTimingField';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { useWarehouseWriteoffLines, WarehouseWriteoffLines } from './WarehouseWriteoffLines';
import { WarehouseDocumentRegister, type DocumentRegisterScope, type RegisterPreset } from './WarehouseDocumentRegister';
import { WarehouseInventoryScope } from './WarehouseInventoryScope';
import { WarehouseWriteoffReasonField, writeoffReasonInput, writeoffReasonLabel } from './WarehouseWriteoffReasonField';
import { WarehouseWriteoffReasonsPage } from './WarehouseWriteoffReasonsPage';
import { exportWriteoffLines, WarehouseWriteoffFileImport } from './WarehouseWriteoffFileImport';
import { WarehouseToolButton } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { printWarehouseTable } from './warehouseMovementPrint';
import { WarehouseInventoryFlow } from './WarehouseInventoryFlow';
import { WorkspaceTabs } from './WorkspaceTabs';

const MODE_OPTIONS: { value: StockInventoryMode; label: string }[] = [
  { value: 'full', label: 'Полная' },
  { value: 'partial', label: 'Частичная' },
];

const documentTitle = (kind: StockDocumentKind) => kind === 'inventory' ? 'Инвентаризация' : 'Списание';
const documentDate = warehouseTimeDisplay;
const modeLabel = (mode: StockInventoryMode | null) => MODE_OPTIONS.find((option) => option.value === mode)?.label;
const parseQuantity = (value: string) => Number(value.trim().replace(',', '.'));
type CountFilter = '' | 'uncounted' | 'differences' | 'shortage' | 'surplus';
const signedMoney = (value: number) => value < 0 ? `−${money(Math.abs(value))}` : value > 0 ? `+${money(value)}` : money(0);
const documentValue = (kind: StockDocumentKind, value: number) => kind === 'inventory' ? signedMoney(value) : money(Math.abs(value));
type WriteoffFields = { note: string; reason: string; rows: DraftWriteoffLine[]; warehouseId: string };

export function WarehouseDocumentsTab({ kind, ...scope }: DocumentRegisterScope & { kind: 'inventory' | 'writeoff' }) {
  const { canAction } = usePermissions();
  const canEdit = canAction(kind === 'inventory' ? 'warehouseCount' : 'warehouseWriteoff');
  const warehouse = scope.locations.find((location) => location.id === scope.warehouseId)
    ?? scope.locations.find((location) => location.isDefault) ?? scope.locations[0];
  const [creating, setCreating] = useState<{ copyId?: string } | null>(null);
  const [openId, setOpenId] = useState<string>();
  const [tab, setTab] = useState<'list' | 'reasons'>('list');
  const [preset, setPreset] = useState<RegisterPreset & { version: number }>();
  const writeoff = kind === 'writeoff';
  const navigation = writeoff ? <WorkspaceTabs label="Списания" value={tab} onChange={setTab}
    items={[{ key: 'list', label: 'Список' }, { key: 'reasons', label: 'Причины' }] as const} /> : null;
  const sheets = <>
    {creating && warehouse ? creating.copyId
      ? <CopyWriteoffSheet id={creating.copyId} warehouse={warehouse} locations={scope.locations} onClose={() => setCreating(null)}
        onCreated={(id) => { setCreating(null); setOpenId(id); }} />
      : <CreateDocumentSheet kind={kind} warehouse={warehouse} locations={scope.locations}
        onClose={() => setCreating(null)} onCreated={(id) => { setCreating(null); setOpenId(id); }} /> : null}
    {openId ? <DocumentSheet key={openId} id={openId} locations={scope.locations} onClose={() => setOpenId(undefined)} /> : null}
  </>;
  if (writeoff && tab === 'reasons') return <>
    <WarehouseWriteoffReasonsPage navigation={navigation} onSelect={(reason, period) => {
      setPreset((current) => ({ reason, period, version: (current?.version ?? 0) + 1 }));
      setTab('list');
    }} />
    {sheets}
  </>;
  return <>
    {navigation}
    <WarehouseDocumentRegister key={preset?.version ?? 0} {...scope} kind={kind} preset={preset} showCost={canAction('warehouseCosts')}
      canCreate={canEdit} onCreate={warehouse ? () => setCreating({}) : undefined} onOpen={setOpenId}
      onCopy={writeoff && warehouse ? (copyId) => setCreating({ copyId }) : undefined} />
    {sheets}
  </>;
}

/** PWA CopyWriteoff: the source rows, reason and comment start a new document; outdated packages fall back to the unit. */
function CopyWriteoffSheet({ id, warehouse, locations, onClose, onCreated }: {
  id: string; warehouse: WarehouseLocation; locations: WarehouseLocation[]; onClose: () => void; onCreated: (id: string) => void;
}) {
  const query = useStockDocument(id);
  const source = query.data?.kind === 'writeoff' && !query.data.deletedAt ? query.data : undefined;
  const reasonId = source?.writeoffReasonId ?? source?.reason;
  const usesPackages = source?.sourceLines?.some((line) => !!line.packageId) ?? false;
  const reasons = useWriteoffReasons(!!reasonId);
  const packages = useWarehousePackages(usesPackages);
  const pending = query.isPending || (!!reasonId && reasons.isPending) || (usesPackages && packages.isPending);
  const error = (query.data ? null : query.error) ?? (reasonId && !reasons.data ? reasons.error : null)
    ?? (usesPackages && !packages.data ? packages.error : null);
  if (source && !pending && !error) {
    const usable = new Map(packages.data?.filter((pack) => pack.isActive).map((pack) => [pack.id, pack]));
    const rows = writeoffDraftLines(source.sourceLines, source.items).map((row) => {
      const pack = row.packageId ? usable.get(row.packageId) : undefined;
      const sameSize = pack && pack.unit === row.packageUnit && pack.quantity === row.packageQuantity;
      const line = row.packageId && !sameSize ? changeWriteoffUnit(row, row.unit) : row;
      return { ...line, sourceLineId: randomUUID(), packageSnapshotLineId: undefined };
    });
    const location = locations.some((entry) => entry.id === source.warehouseId) ? source.warehouseId : '';
    return <CreateDocumentSheet kind="writeoff" warehouse={warehouse} locations={locations} onClose={onClose} onCreated={onCreated}
      initialWriteoff={{ note: source.note ?? '', warehouseId: location,
        reason: reasonId && reasons.data?.some((reason) => reason.id === reasonId) ? reasonId : '', rows }} />;
  }
  return <WarehouseWorkspace title="Копирование списания" onClose={onClose} pending={pending}>
    <View style={styles.pageContent}>
      <FormError message={error ? apiError(error) : 'Исходное списание не найдено.'} />
      {error ? <Button title="Повторить" variant="secondary" size="md" onPress={() => {
        if (query.isError) void query.refetch();
        if (reasonId && reasons.isError) void reasons.refetch();
        if (usesPackages && packages.isError) void packages.refetch();
      }} /> : null}
    </View>
  </WarehouseWorkspace>;
}

function CreateDocumentSheet({ kind, warehouse, locations, onClose, onCreated, initialWriteoff }: {
  kind: 'inventory' | 'writeoff';
  warehouse: WarehouseLocation;
  locations: WarehouseLocation[];
  onClose: () => void;
  onCreated: (id: string) => void;
  initialWriteoff?: WriteoffFields;
}) {
  const inventory = kind === 'inventory';
  const { can, canAction } = usePermissions();
  const canApprove = canAction('warehouseApprove');
  const showCost = canAction('warehouseCosts');
  const notify = useNotifications((state) => state.push);
  const { create } = useStockDocumentMutations();
  const initialLocation = initialWriteoff ? initialWriteoff.warehouseId : warehouse.id;
  const [location, setLocation] = useState(initialLocation);
  const [mode, setMode] = useState<StockInventoryMode>('full');
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState(initialWriteoff?.reason ?? '');
  const [note, setNote] = useState(initialWriteoff?.note ?? '');
  const [error, setError] = useState('');
  const [fileReading, setFileReading] = useState(false);
  const [requestKey] = useState(() => randomUUID());
  const [timing, setTiming] = useState(() => warehouseTimingFor());
  const inFlight = useRef(false);
  const partial = inventory && mode === 'partial';
  const items = useIngredients('', location, partial);
  const writeoff = useWarehouseWriteoffLines(!inventory, location, undefined, inventory ? undefined : warehouseTimingValue(timing),
    initialWriteoff?.rows);
  const timingError = warehouseTimingError(timing);
  const draftReady = !!location && !timingError && !fileReading && (inventory ? !partial || (items.isSuccess && selected.length > 0) : writeoff.ready);
  const postReady = draftReady && (inventory || !!writeoff.enteredCount);
  const dirty = location !== initialLocation || mode !== 'full' || selected.length > 0 || reason !== (initialWriteoff?.reason ?? '')
    || note !== (initialWriteoff?.note ?? '') || timing.mode === 'past' || (!inventory && writeoff.dirty);
  const busy = create.isPending || fileReading;

  function close() {
    if (inFlight.current) return;
    if (!dirty) onClose();
    else Alert.alert('Есть несохранённые изменения', 'Выйти без сохранения?', [
      { text: 'Продолжить', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: onClose },
    ]);
  }

  async function start(finalize: boolean) {
    if (inFlight.current || !(finalize ? postReady : draftReady)) return;
    const time = warehouseTimingValue(timing);
    if (time === undefined) return;
    inFlight.current = true;
    setError('');
    try {
      const document = await create.mutateAsync({ warehouseId: location, kind, requestKey, note: note.trim(),
        ...(inventory ? { mode, countedAt: time, items: partial ? selected.map((ingredientId) => ({ ingredientId, quantity: null })) : undefined }
          : { effectiveAt: time, ...writeoffReasonInput(reason), sourceLines: writeoff.input(),
            finalize: finalize ? canApprove ? 'post' : 'submit' : undefined }) });
      if (inventory) onCreated(document.id);
      else {
        notify({ message: document.status === 'posted' ? 'Документ проведён' : document.status === 'submitted'
          ? 'Документ отправлен на утверждение' : 'Черновик сохранён', type: 'success', at: new Date().toISOString() });
        onClose();
      }
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      inFlight.current = false;
    }
  }

  const footer = <View style={styles.actions}>
    <Button title={inventory ? 'Начать подсчёт' : canApprove ? 'Сохранить' : 'Отправить на утверждение'}
      size="md" style={styles.action} disabled={!postReady || busy} loading={create.isPending} onPress={() => void start(true)} />
    {!inventory && <Button title="Сохранить черновик" size="md" variant="secondary" style={styles.action}
      disabled={busy || !draftReady} onPress={() => void start(false)} />}
    {!inventory && showCost && <Text style={styles.footerTotal}>{timing.mode === 'past' ? 'Стоимость после проведения'
      : writeoff.calculating ? 'Итого: расчёт…' : writeoff.total == null ? 'Итого: стоимость неполная' : 'Итого: ' + money(writeoff.total)}</Text>}
  </View>;

  return <WarehouseWorkspace onClose={close} title={inventory ? 'Новая инвентаризация' : 'Новое списание'} footer={footer}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      {!inventory ? <>
        {can('actions.exportReports') ? <View style={styles.tools}>
          <WarehouseToolButton icon="export" label="Экспорт CSV" disabled={!writeoff.enteredCount || busy} onPress={() => exportWriteoffLines(writeoff.rows)} />
        </View> : null}
        <WarehouseWriteoffFileImport disabled={busy || !writeoff.options.isSuccess} onBusy={setFileReading} onRead={writeoff.importRows} />
      </> : null}
      <Card style={styles.fields}>
        {!inventory && <WarehouseTimingField label="Дата и время списания" value={timing} onChange={setTiming} disabled={busy} />}
        <View style={styles.stack}>
          <Text style={styles.muted} translate>Склад</Text>
          <Select title="Склад документа" placeholder="Выберите склад" value={location} options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
            onChange={(id) => { setLocation(id); setSelected([]); }} disabled={busy} />
          {!location ? <Text style={styles.error} translate>Выберите склад.</Text> : null}
        </View>
        {inventory ? <>
          <WarehouseTimingField label="Проверка остатков" value={timing} onChange={setTiming} disabled={busy} inventory />
          <View style={styles.stack}>
            <Text style={styles.muted} translate>Тип инвентаризации</Text>
            <View style={styles.segmented}>{MODE_OPTIONS.map((option) => <FastPressable key={option.value}
              style={[styles.segment, mode === option.value && styles.segmentActive]} accessibilityRole="button"
              accessibilityState={{ selected: mode === option.value, disabled: busy }} disabled={busy} onPress={() => setMode(option.value)}>
              <Text style={mode === option.value ? styles.status : styles.muted} translate>{option.label}</Text>
            </FastPressable>)}</View>
            <Text style={styles.muted} translate>{mode === 'full' ? 'Все продукты с остатком или движениями на выбранном складе.' : 'Выберите ниже продукты, которые будете проверять.'}</Text>
          </View>
        </> : <View style={styles.stack}>
          <Text style={styles.muted} translate>Причина</Text>
          <WarehouseWriteoffReasonField value={reason} onChange={setReason} disabled={busy} />
        </View>}
        <Field label="Комментарий" value={note} onChangeText={setNote} multiline maxLength={1000} editable={!busy} style={styles.note} />
      </Card>
      {inventory ? <>
        {partial && <WarehouseInventoryScope key={location} products={(items.data ?? []).filter((item) => item.preparationMode !== 'virtual')}
          selected={selected} onChange={setSelected} disabled={busy} loading={items.isPending} error={items.error}
          onRetry={() => void items.refetch()} />}
        <Text style={styles.muted} translate>Начните подсчёт и внесите фактические остатки. Пустое поле означает «не посчитано». Для отсутствующего товара укажите 0.</Text>
      </> : <>
        <WarehouseWriteoffLines editor={writeoff} disabled={busy} showCost={showCost && timing.mode !== 'past'} />
        <Text style={styles.muted} translate>{canApprove ? '«Сохранить» проведёт документ и изменит остатки. Черновик сохраняет данные без изменения остатков.' : 'Черновик не меняет остатки. Они изменятся после утверждения документа.'}</Text>
      </>}
      <FormError message={error} />
    </ScrollView>
  </WarehouseWorkspace>;
}


export function DocumentSheet({ id, locations, onClose }: {
  id: string;
  locations: WarehouseLocation[];
  onClose: () => void;
}) {
  const query = useStockDocument(id, true);
  const { canAction } = usePermissions();
  const [viewOnly, setViewOnly] = useState(false);
  if (!query.data) {
    return (
      <WarehouseWorkspace onClose={onClose} title="Складской документ" pending={query.isPending}>
        {query.isError ? <QueryError error={query.error} retry={() => void query.refetch()} /> : null}
      </WarehouseWorkspace>
    );
  }
  const document = query.data;
  const canEditPostedWriteoff = document.kind === 'writeoff' && document.status === 'posted' && !document.deletedAt
    && canAction('warehouseWriteoff') && canAction('warehouseApprove') && !document.reversalBlockedReason;
  if (canEditPostedWriteoff && !viewOnly) return <PostedWriteoffEditor key={document.id} document={document} locations={locations}
    onReview={() => setViewOnly(true)} onReload={async () => (await query.refetch({ throwOnError: true })).data} onClose={onClose} />;
  return <DocumentForm key={id} incoming={document} warehouseName={locations.find((location) => location.id === document.warehouseId)?.name}
    onClose={onClose} onEditWriteoff={canEditPostedWriteoff ? () => setViewOnly(false) : undefined} />;
}

/** PWA PostedWriteoffEditor: a posted write-off is corrected in place; stock is recalculated from its date. */
function PostedWriteoffEditor({ document, locations, onClose, onReview, onReload }: {
  document: StockDocument;
  locations: WarehouseLocation[];
  onClose: () => void;
  onReview: () => void;
  onReload: () => Promise<StockDocument | undefined>;
}) {
  const { editPostedWriteoff } = useStockDocumentMutations();
  const { can, canAction } = usePermissions();
  const notify = useNotifications((state) => state.push);
  const [original, setOriginal] = useState(document);
  const originalAt = original.effectiveAt ?? original.postedAt ?? original.createdAt;
  const [warehouseId, setWarehouseId] = useState(original.warehouseId);
  const originalReason = original.writeoffReasonId ?? original.reason ?? '';
  const [reason, setReason] = useState(originalReason);
  const [note, setNote] = useState(original.note ?? '');
  const [timing, setTiming] = useState(() => warehouseTimingFor(originalAt));
  const [error, setError] = useState('');
  const [reloading, setReloading] = useState(false);
  const saving = useRef(false);
  const timingProblem = warehouseTimingError(timing);
  const effectiveAt = timing.mode === 'current' ? undefined : warehouseTimingValue(timing, originalAt) ?? undefined;
  const lines = useWarehouseWriteoffLines(true, warehouseId, original, effectiveAt);
  const stale = original.revision !== document.revision;
  const pending = editPostedWriteoff.isPending || reloading;
  const stockContextChanged = warehouseId !== original.warehouseId || effectiveAt !== originalAt;
  const recalculateSources = lines.dirty || (stockContextChanged && !!original.sourceLines?.length);
  const savedAmounts = recordedWriteoffAmounts(original, lines.rows, stockContextChanged);
  const displayAmounts = savedAmounts ?? new Map<string, number | null>();
  const canSeeCosts = canAction('warehouseCosts');
  const recordedTotal = original.sourceTotal ?? (original.varianceValue == null ? null : Math.abs(original.varianceValue));
  const dateValid = !timingProblem && !!effectiveAt;
  const dirty = stockContextChanged || reason !== originalReason || note.trim() !== (original.note ?? '') || !dateValid || lines.dirty;

  function showReview() {
    if (pending) return;
    if (!dirty) { onReview(); return; }
    Alert.alert('Отменить несохранённые изменения списания?', '', [
      { text: 'Назад', style: 'cancel' }, { text: 'Отменить изменения', style: 'destructive', onPress: onReview },
    ]);
  }
  function close() {
    if (pending) return;
    if (!dirty) { onClose(); return; }
    Alert.alert('Есть несохранённые изменения', 'Выйти без сохранения?', [
      { text: 'Продолжить', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: onClose },
    ]);
  }
  async function reload() {
    setReloading(true);
    try {
      const data = await onReload();
      if (!data) return;
      setOriginal(data);
      setWarehouseId(data.warehouseId);
      setReason(data.writeoffReasonId ?? data.reason ?? '');
      setNote(data.note ?? '');
      setTiming(warehouseTimingFor(data.effectiveAt ?? data.postedAt ?? data.createdAt));
      lines.adopt(data);
      setError('');
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      setReloading(false);
    }
  }
  async function save() {
    if (pending || saving.current || stale || !dirty || !dateValid || !effectiveAt) return;
    if (recalculateSources && (!lines.ready || !lines.enteredCount)) {
      setError(lines.firstError || 'Добавьте хотя бы один продукт.');
      return;
    }
    saving.current = true;
    setError('');
    try {
      await editPostedWriteoff.mutateAsync({
        id: original.id, revision: original.revision, warehouseId,
        effectiveAt: effectiveAt === originalAt ? undefined : effectiveAt,
        ...writeoffReasonInput(reason, original.writeoffReasonId), note: note.trim(), sourceLines: recalculateSources ? lines.input() : undefined,
      });
      notify({ message: 'Изменения списания сохранены. Остатки обновлены.', type: 'success', at: new Date().toISOString() });
      onClose();
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      saving.current = false;
    }
  }

  const footer = <View style={styles.actions}>
    <Button title="Сохранить" size="md" style={styles.action} loading={editPostedWriteoff.isPending}
      disabled={pending || stale || !dirty || !dateValid || !effectiveAt || (recalculateSources && (lines.calculating || !lines.options.isSuccess))}
      onPress={() => void save()} />
    {canSeeCosts ? <Text style={styles.footerTotal}>{!savedAmounts ? 'Сумма появится после сохранения'
      : `Итого: ${recordedTotal == null ? 'стоимость неполная' : balanceMoney(recordedTotal)}`}</Text> : null}
  </View>;
  return <WarehouseWorkspace title="Редактирование списания" onClose={close} footer={footer}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <View style={styles.tools}>
        {can('actions.exportReports') ? <WarehouseToolButton icon="export" label="Экспорт CSV" disabled={pending || !lines.enteredCount}
          onPress={() => exportWriteoffLines(lines.rows, canSeeCosts ? displayAmounts : undefined)} /> : null}
        <Button title="Посмотреть документ" size="md" variant="secondary" disabled={pending} onPress={showReview} />
      </View>
      <Card style={styles.fields}>
        <WarehouseTimingField label="Дата и время списания" value={timing} onChange={setTiming} disabled={pending || stale} />
        <View style={styles.stack}>
          <Text style={styles.muted} translate>Склад</Text>
          <Select title="Склад списания" value={warehouseId} disabled={pending || stale}
            options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))} onChange={setWarehouseId} />
        </View>
        <View style={styles.stack}>
          <Text style={styles.muted} translate>Причина</Text>
          <WarehouseWriteoffReasonField value={reason} onChange={setReason} disabled={pending || stale} fallbackLabel={original.reasonLabel} />
        </View>
        <Field label="Комментарий" value={note} maxLength={1000} multiline editable={!pending && !stale} style={styles.note} onChangeText={setNote} />
      </Card>
      <WarehouseWriteoffLines editor={lines} disabled={pending || stale} showCost={canSeeCosts} recordedAmounts={displayAmounts} />
      {error || stale ? <View style={styles.stack}>
        <FormError message={error || 'Документ изменился. Загрузите актуальные данные.'} />
        {stale || error.includes('Документ уже изменился') ? <Button title="Загрузить изменения" size="md" variant="secondary"
          disabled={pending} onPress={() => void reload()} /> : null}
      </View> : null}
      {!savedAmounts ? <Text style={styles.muted} translate>После сохранения остатки и себестоимость пересчитаются с даты списания.</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

function DocumentForm({ incoming, warehouseName, onClose, onEditWriteoff }: {
  incoming: StockDocument;
  warehouseName?: string;
  onClose: () => void;
  onEditWriteoff?: () => void;
}) {
  const { save, transition } = useStockDocumentMutations();
  const { can, canAction } = usePermissions();
  const [fileReading, setFileReading] = useState(false);
  const [document, setDocument] = useState(incoming);
  const canApprove = canAction('warehouseApprove');
  const showCost = canAction('warehouseCosts');
  const isInventory = document.kind === 'inventory';
  const isFull = document.mode === 'full';
  const isWriteoff = document.kind === 'writeoff';
  const reopened = documentDisplayStatus(document) === 'reopened';
  const canCount = canAction('warehouseCount');
  const canReopenPosted = isInventory && document.status === 'posted' && canCount && canApprove;
  const deleted = !!document.deletedAt;
  const editable = !deleted && document.status === 'draft' && (isInventory ? canCount && (!reopened || canApprove) : canAction('warehouseWriteoff'));
  const reviewing = !deleted && canApprove && document.status === 'submitted';
  const t = useT();
  const ingredients = useIngredients('', document.warehouseId, isInventory);
  const [localRows, setLocalRows] = useState<StockDocumentItem[]>([]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [countSearch, setCountSearch] = useState('');
  const [countFilter, setCountFilter] = useState<CountFilter>('');
  const [focusedCount, setFocusedCount] = useState<string>();
  const [flowItemId, setFlowItemId] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string[]>([]);
  const [note, setNote] = useState<string>();
  const [reason, setReason] = useState<string>();
  const [error, setError] = useState('');
  const [editRevision, setEditRevision] = useState<number>();
  const [timing, setTiming] = useState(() => warehouseTimingFor(isInventory ? document.countedAt : document.effectiveAt));
  const [reverseReason, setReverseReason] = useState('');
  const writeoff = useWarehouseWriteoffLines(editable && isWriteoff, document.warehouseId, document,
    isWriteoff ? warehouseTimingValue(timing, document.effectiveAt ?? null) : undefined);
  const inFlight = useRef(false);
  const pending = save.isPending || transition.isPending || fileReading;
  const currentNote = note ?? document.note ?? '';
  const currentReason = reason ?? document.writeoffReasonId ?? document.reason ?? '';
  const rows = useMemo(() => {
    const current = new Map([...(document.items ?? []), ...localRows].map((row) => [row.ingredientId, row]));
    return [...current.values()].filter((row) => !removed.includes(row.ingredientId));
  }, [document.items, localRows, removed]);
  const rowIds = new Set(rows.map((row) => row.ingredientId));
  const options = (ingredients.data ?? [])
    .filter((ingredient) => !rowIds.has(ingredient.id) && (ingredient.isActive || ingredient.stock !== 0))
    .filter((ingredient) => ingredient.preparationMode !== 'virtual')
    .map((ingredient) => ({ value: ingredient.id, label: ingredient.name, searchText: ingredient.category ?? undefined, translate: false }));
  const rawQuantity = (row: StockDocumentItem) => quantities[row.ingredientId] ?? (row.quantity == null ? '' : String(row.quantity));
  const itemValues = rows.map((row) => ({ ingredientId: row.ingredientId, value: rawQuantity(row).trim() }));
  const values = documentQuantities(itemValues, isInventory);
  const counted = itemValues.filter((item) => item.value !== '');
  const savedTime = (isInventory ? document.countedAt : document.effectiveAt) ?? null;
  const time = reopened ? savedTime : warehouseTimingValue(timing, savedTime);
  const timingChanged = !reopened && time !== savedTime;
  const needsApplyTime = isInventory && !reopened && (timingChanged || (!!time && localRows.length > 0));
  const validNumbers = (isWriteoff ? writeoff.ready : values.valid)
    && (reopened ? values.canSubmit : !warehouseTimingError(timing) && time !== undefined);
  const canSubmit = validNumbers && !needsApplyTime && (isWriteoff ? writeoff.enteredCount > 0 : values.canSubmit);
  const dirty = editRevision !== undefined || timingChanged || (isWriteoff && writeoff.dirty);
  // The separately invalidated context query can briefly contain the revision from before our own save.
  const stale = incoming.revision > document.revision;
  const differences = rows.map((row) => {
    const value = rawQuantity(row);
    const counted = value.trim() !== '';
    const current = parseQuantity(value);
    const difference = needsApplyTime || !counted || !Number.isFinite(current) || row.expected == null ? 0 : current - row.expected;
    return { row, counted, variance: Math.sign(difference) * Math.round(Math.abs(difference) * 1_000_000) };
  });
  const shortageCount = differences.filter((entry) => entry.variance < 0).length;
  const surplusCount = differences.filter((entry) => entry.variance > 0).length;
  const searchText = countSearch.trim().toLocaleLowerCase('ru');
  const catalog = new Map((ingredients.data ?? []).map((item) => [item.id, item]));
  const visibleCounts = differences.filter(({ row, counted, variance }) => {
    if (row.ingredientId === focusedCount) return true;
    const ingredient = catalog.get(row.ingredientId);
    if (searchText && ![row.name, ingredient?.category].some((part) => part?.toLocaleLowerCase('ru').includes(searchText))) return false;
    if (countFilter === 'uncounted') return !counted;
    if (countFilter === 'differences') return variance !== 0;
    if (countFilter === 'shortage') return variance < 0;
    if (countFilter === 'surplus') return variance > 0;
    return true;
  }).map(({ row }) => row);

  function markEdited() {
    setEditRevision((revision) => revision ?? document.revision);
  }

  function addRow(id: string) {
    const ingredient = ingredients.data?.find((entry) => entry.id === id);
    if (!ingredient) return;
    markEdited();
    if ((document.items ?? []).some((row) => row.ingredientId === id)) {
      setRemoved((current) => current.filter((value) => value !== id));
    } else {
      setLocalRows((current) => [...current, {
        ingredientId: ingredient.id, name: ingredient.name, unit: ingredient.unit,
        expected: ingredient.stock, unitCost: ingredient.avgCost, quantity: null, difference: null, value: null,
      }]);
    }
  }

  function removeRow(id: string) {
    markEdited();
    setLocalRows((current) => current.filter((row) => row.ingredientId !== id));
    setRemoved((current) => [...current, id]);
    setQuantities((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function clearEdits(saved: StockDocument) {
    setDocument(saved);
    setTiming(warehouseTimingFor(saved.kind === 'inventory' ? saved.countedAt : saved.effectiveAt));
    if (isWriteoff) writeoff.adopt(saved);
    setLocalRows([]);
    setQuantities({});
    setRemoved([]);
    setNote(undefined);
    setReason(undefined);
    setEditRevision(undefined);
  }
  useEffect(() => { if (stale && !dirty && !pending) clearEdits(incoming); }, [incoming.revision, stale, dirty, pending]);
  function close() {
    if (inFlight.current) return;
    if (dirty) Alert.alert('Есть несохранённые изменения', 'Выйти без сохранения?', [{ text: 'Продолжить', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: onClose }]);
    else onClose();
  }

  async function saveDraft(submit = false, recount = false) {
    if (inFlight.current || stale || !validNumbers || (submit && !canSubmit)) return;
    inFlight.current = true;
    setError('');
    try {
      const updated = await save.mutateAsync({
        id: document.id, revision: editRevision ?? document.revision, recount: recount || undefined,
        ...(isWriteoff ? writeoffReasonInput(currentReason, document.writeoffReasonId) : {}), note: currentNote,
        items: isWriteoff ? undefined : values.items,
        sourceLines: isWriteoff ? writeoff.input() : undefined,
        countedAt: isInventory && !reopened ? time : undefined, effectiveAt: !isInventory ? time : undefined,
        finalize: submit ? canApprove ? 'post' : 'submit' : undefined,
      });
      clearEdits(updated);
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      inFlight.current = false;
    }
  }

  async function changeStatus(action: 'approve' | 'reopen' | 'reverse') {
    if (inFlight.current || stale || (action === 'reverse' && !reverseReason.trim())) return;
    inFlight.current = true;
    setError('');
    try {
      clearEdits(await transition.mutateAsync({ id: document.id, revision: document.revision, action, note: action === 'reverse' ? reverseReason.trim() : undefined }));
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      inFlight.current = false;
    }
  }

  function confirmApprove() {
    Alert.alert('Утвердить и провести?', 'Проведение изменит остатки выбранного склада.', [
      { text: 'Назад', style: 'cancel' },
      { text: 'Провести', onPress: () => void changeStatus('approve') },
    ]);
  }

  const footer: ReactNode = editable ? (
    <View style={styles.actions}>
      <Button title={reopened ? 'Сохранить изменения' : needsApplyTime ? 'Применить дату и остатки' : 'Сохранить черновик'} style={styles.action} size="md" variant="secondary" disabled={!dirty || !validNumbers || pending || stale}
        onPress={() => void saveDraft()} />
      <Button title={reopened ? 'Провести повторно' : canApprove ? 'Провести' : 'На утверждение'} style={styles.action} size="md"
        disabled={!canSubmit || pending || stale} onPress={() => Alert.alert(reopened ? 'Провести инвентаризацию повторно?'
          : canApprove ? 'Провести документ?' : 'Отправить на утверждение?',
        reopened ? 'Остатки и последующие движения пересчитаются с исходной даты проверки.' : 'Проверьте дату и фактические количества.',
        [{ text: 'Назад', style: 'cancel' }, { text: canApprove ? 'Провести' : 'Отправить', onPress: () => void saveDraft(true) }])} />
    </View>
  ) : reviewing ? (
    <View style={styles.actions}>
      <Button title="Вернуть в черновик" style={styles.action} size="md" variant="secondary" disabled={pending || stale} onPress={() => void changeStatus('reopen')} />
      <Button title="Утвердить и провести" style={styles.action} size="md" disabled={pending || stale} onPress={confirmApprove} />
    </View>
  ) : canReopenPosted ? (
    <Button title="Открыть период и редактировать" size="md" disabled={pending || stale}
      onPress={() => Alert.alert('Открыть период инвентаризации',
        'Уточните фактические остатки на исходную дату. Исправленные количества применятся при повторном проведении.',
        [{ text: 'Отмена', style: 'cancel' }, { text: 'Открыть период', onPress: () => void changeStatus('reopen') }])} />
  ) : onEditWriteoff ? (
    <Button title="Редактировать" size="md" disabled={pending} onPress={onEditWriteoff} />
  ) : undefined;
  const exportReports = can('actions.exportReports');
  const tools = <View style={styles.tools}>
    {isInventory && exportReports ? <WarehouseWorkbook iconOnly label="Скачать XLSX" {...stockDocumentWorkbook(document.id, 'inventory')}
      disabled={pending || stale || dirty} /> : null}
    {isWriteoff && exportReports && (editable ? writeoff.enteredCount > 0 : document.itemsCount > 0) ? <WarehouseToolButton icon="export" label="Экспорт CSV"
      disabled={pending} onPress={() => exportWriteoffLines(editable ? writeoff.rows : writeoffDraftLines(document.sourceLines, document.items))} /> : null}
    {isInventory ? <WarehouseToolButton icon="adminPrinter" label={editable ? 'Печать списка' : 'Печать'} disabled={needsApplyTime}
      onPress={() => void printWarehouseTable('Инвентаризационный лист',
        `${warehouseName ?? '—'} · ${document.mode === 'full' ? 'Полная' : 'Частичная'} инвентаризация · Начало: ${documentDate(document.createdAt)}`
        + `${document.postedAt ? ` · Проведена: ${documentDate(document.postedAt)}` : ''} · Бишкек · Проверка остатков: `
        + `${document.countedAt ? `${documentDate(document.countedAt)} · Бишкек` : 'на момент проведения'}`,
        ['№', 'Наименование', 'Ед. изм.', 'Фактический остаток'],
        rows.map((row, index) => [String(index + 1), row.name, row.unit, rawQuantity(row).trim()]),
        { title: `Продуктов: ${rows.length}`, text: 'Пустые поля ещё не посчитаны. Для отсутствующего продукта укажите 0.\n\nПроверил(а): __________________________ Дата и время подсчёта: __________________________' })
        .catch((cause) => setError(apiError(cause)))} /> : null}
  </View>;

  return (
    <WarehouseWorkspace onClose={close} title={documentTitle(document.kind)} footer={footer}>
      <FlatList data={isWriteoff ? [] : visibleCounts} keyExtractor={(item) => item.ingredientId}
        keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pageContent}
        ListHeaderComponent={
          <View style={styles.stack}>
            {tools}
            {isWriteoff && editable ? <WarehouseWriteoffFileImport disabled={pending || stale || !writeoff.options.isSuccess}
              onBusy={setFileReading} onRead={(lines) => { const added = writeoff.importRows(lines); if (added) markEdited(); return added; }} /> : null}
            <View style={styles.row}>
              <Text style={styles.title}>{warehouseName ?? '—'}</Text>
              <Text style={styles.status} translate>{STOCK_DOCUMENT_STATUS[documentDisplayStatus(document)]}</Text>
            </View>
            <Text style={styles.muted}>{documentDate(document.createdAt)}{document.createdByName ? ` · ${document.createdByName}` : ''}</Text>
            {editable && !reopened ? <WarehouseTimingField label={isInventory ? 'Проверка остатков' : 'Дата списания'} value={timing} onChange={setTiming} disabled={pending || stale} inventory={isInventory} /> : <Text>{isInventory ? 'Дата проверки' : 'Учётная дата'}: {savedTime ? documentDate(savedTime) : document.postedAt ? documentDate(document.postedAt) : 'На момент проведения'}</Text>}
            {reopened ? <Text style={styles.muted} translate>Уточните фактические остатки. Дата проверки и список позиций остаются прежними.</Text> : null}
            {needsApplyTime ? <Text style={styles.muted}>Примените дату перед проведением. Учётные остатки будут пересчитаны, введённые фактические количества сохранятся.</Text> : null}
            {stale && dirty ? <><FormError message="Документ изменён другим сотрудником. Ваш ввод сохранён на экране. Перед сохранением загрузите актуальную версию." /><Button title="Загрузить актуальную версию" variant="secondary" onPress={() => Alert.alert('Заменить ваш ввод?', 'Будут загружены последние сохранённые значения.', [{ text: 'Назад', style: 'cancel' }, { text: 'Загрузить', onPress: () => clearEdits(incoming) }])} /></> : null}
            {document.submittedAt ? <Text style={styles.muted}>{t('Отправлено')}: {documentDate(document.submittedAt)}{document.submittedByName ? ` · ${document.submittedByName}` : ''}</Text> : null}
            {document.deletedAt ? <Text style={styles.muted}>{t('Дата удаления')}: {documentDate(document.deletedAt)} · Бишкек</Text> : null}
            {document.postedAt ? <Text style={styles.muted}>{t('Проведён')}: {documentDate(document.postedAt)}{document.postedByName ? ` · ${document.postedByName}` : ''}</Text> : null}
            {isInventory ? <Text style={styles.muted} translate>{modeLabel(document.mode)}</Text> : null}
            {editable && isFull ? <Text style={styles.muted} translate>Введите фактический остаток для каждой позиции. Если остатка нет, укажите 0.</Text> : null}
            {isWriteoff && editable ? <WarehouseWriteoffReasonField value={currentReason} fallbackLabel={document.reasonLabel}
              disabled={pending || stale} onChange={(value) => { markEdited(); setReason(value); }} /> : null}
            {!editable && isWriteoff ? <Text style={styles.muted}>{t('Причина')}: {writeoffReasonLabel(document)}</Text> : null}
            {editable ? <Field label="Комментарий" multiline style={styles.note} value={currentNote} maxLength={1000} editable={!pending && !stale}
              onChangeText={(value) => { markEdited(); setNote(value); }} /> : currentNote ? <Text>{currentNote}</Text> : null}
            {isWriteoff ? <WarehouseWriteoffLines editor={editable ? writeoff : undefined} sourceLines={document.sourceLines} disabled={pending || stale} showCost={showCost && !(editable && timing.mode === 'past')} /> : null}
            {isWriteoff && !editable && !document.sourceLines?.length ? <Text style={styles.muted}>{document.items?.map((item) => `${item.name}: ${item.quantity == null ? '—' : qty(item.quantity, item.unit)}`).join('\n')}</Text> : null}
            {editable && !isFull && !isWriteoff && !reopened ? <Select searchable title="Добавить продукт" placeholder="+ Добавить продукт" value="" options={options} onChange={addRow} disabled={pending || stale} /> : null}
            {ingredients.isError && !ingredients.data ? <QueryError error={ingredients.error} retry={() => void ingredients.refetch()} /> : null}
            {showCost && !(editable && timing.mode === 'past') && (!dirty || isWriteoff) ? <Text style={styles.title}>{t(isInventory ? 'Итоговое расхождение' : 'Сумма списания')}: {(isWriteoff && editable ? writeoff.total : document.varianceValue) == null ? 'Стоимость неизвестна' : documentValue(document.kind, (isWriteoff && editable ? writeoff.total : document.varianceValue)!)}</Text> : null}
            {showCost && editable && timing.mode === 'past' ? <Text style={styles.muted}>Окончательная стоимость определяется на учётную дату при проведении.</Text> : null}
            {isInventory && <Card style={styles.fields}>
              <View style={styles.row}>
                <Text style={styles.muted}>Посчитано: {counted.length} из {rows.length}</Text>
                <FastPressable accessibilityRole="button" onPress={() => setCountFilter('shortage')}><Text style={styles.link}>Недостача: {shortageCount}</Text></FastPressable>
                <FastPressable accessibilityRole="button" onPress={() => setCountFilter('surplus')}><Text style={styles.link}>Излишек: {surplusCount}</Text></FastPressable>
              </View>
              <View style={styles.search}>
                <PwaIcon name="search" size={15} color={colors.textMuted} />
                <TextInput style={styles.searchInput} accessibilityLabel="Поиск продуктов и категорий инвентаризации"
                  placeholder="Быстрый поиск" value={countSearch} onChangeText={setCountSearch} />
              </View>
              <View style={styles.row}>
                <Select title="Позиции инвентаризации" style={styles.compact} value={countFilter} onChange={setCountFilter} options={[
                  { value: '', label: 'Все продукты · ' + rows.length },
                  ...(editable ? [{ value: 'uncounted' as const, label: 'Не посчитано · ' + (rows.length - counted.length) }] : []),
                  { value: 'differences', label: 'С расхождением · ' + (shortageCount + surplusCount) },
                  { value: 'shortage', label: 'Недостача · ' + shortageCount }, { value: 'surplus', label: 'Излишек · ' + surplusCount },
                ]} />
                {countFilter || searchText ? <FastPressable accessibilityRole="button" onPress={() => { setCountSearch(''); setCountFilter(''); }}>
                  <Text style={styles.link}>Сбросить фильтры · {visibleCounts.length}</Text>
                </FastPressable> : editable && counted.length < rows.length ? <FastPressable accessibilityRole="button" onPress={() => setCountFilter('uncounted')}>
                  <Text style={styles.link} translate>К непосчитанному</Text>
                </FastPressable> : null}
              </View>
            </Card>}
            {editable && isInventory && !reopened && canApprove && document.submittedAt ? (
              <Button title="Обновить учётный остаток" size="md" variant="secondary" disabled={pending || !validNumbers}
                onPress={() => Alert.alert('Обновить учётный остаток?', 'Сверьте фактические значения перед сохранением.', [
                  { text: 'Назад', style: 'cancel' },
                  { text: 'Обновить', onPress: () => void saveDraft(false, true) },
                ])} />
            ) : null}
            {document.status === 'posted' && !deleted && canApprove ? <><Field label="Причина сторно" value={reverseReason} onChangeText={setReverseReason} editable={!pending} maxLength={1000} /><Button title="Сторнировать документ" variant="danger" disabled={pending || !reverseReason.trim()} onPress={() => Alert.alert('Сторнировать документ?', 'Будет создано обратное движение остатков.', [{ text: 'Назад', style: 'cancel' }, { text: 'Сторнировать', style: 'destructive', onPress: () => void changeStatus('reverse') }])} /></> : null}
            {document.reversedAt ? <Text style={styles.muted}>Сторно: {documentDate(document.reversedAt)} · {document.reversalReason}</Text> : null}
            <FormError message={error} />
          </View>
        }
        ListEmptyComponent={!isWriteoff ? <Text style={styles.muted} translate>{countFilter || searchText ? 'По выбранным фильтрам ничего не найдено' : 'Позиций пока нет'}</Text> : null}
        renderItem={({ item }) => {
          const value = rawQuantity(item);
          const change = isInventory && item.expected != null
            ? parseQuantity(value) - item.expected
            : -parseQuantity(value);
          const typed = quantities[item.ingredientId] !== undefined;
          const difference = needsApplyTime ? null : typed ? (value.trim() && Number.isFinite(change) ? change : null) : item.difference;
          const differenceValue = typed
            ? difference != null && item.unitCost != null ? difference * item.unitCost : null
            : item.value;
          return (
            <View style={styles.countRow}>
              <View style={styles.row}>
                {isInventory ? <FastPressable accessibilityRole="button" accessibilityLabel={'Движение к плановому остатку: ' + item.name}
                  accessibilityState={{ expanded: flowItemId === item.ingredientId }} style={[styles.flex, styles.flowToggle]}
                  onPress={() => setFlowItemId(flowItemId === item.ingredientId ? null : item.ingredientId)}>
                  <Text style={styles.link}>{flowItemId === item.ingredientId ? '⌄' : '›'}</Text>
                  <Text style={[styles.title, styles.flex]}>{item.name}</Text>
                </FastPressable> : <Text style={[styles.title, styles.flex]}>{item.name}</Text>}
                {editable && !isFull && !reopened ? <FastPressable accessibilityRole="button" accessibilityLabel={`Убрать ${item.name}`} style={styles.remove} disabled={pending || stale}
                  onPress={() => removeRow(item.ingredientId)}><Text style={styles.muted}>×</Text></FastPressable> : null}
              </View>
              {isInventory && flowItemId === item.ingredientId ? <WarehouseInventoryFlow documentId={document.id} item={item} /> : null}
              {item.expected != null && !needsApplyTime ? <Text style={styles.muted}>{t('Плановый остаток')}: {qty(item.expected, item.unit)}</Text> : null}
              {editable ? (
                <Field label={`${t(isInventory ? 'Фактический остаток' : 'Количество')} · ${item.unit}`} value={value} editable={!pending && !stale}
                  keyboardType="decimal-pad" onFocus={() => setFocusedCount(item.ingredientId)}
                  onBlur={() => setFocusedCount((current) => current === item.ingredientId ? undefined : current)} onChangeText={(next) => {
                    markEdited();
                    setQuantities((current) => ({ ...current, [item.ingredientId]: next }));
                  }} />
              ) : <Text>{t(isInventory ? 'Фактический остаток' : 'Количество')}: {item.quantity == null ? 'Не посчитано' : qty(item.quantity, item.unit)}</Text>}
              {difference != null ? <Text style={isInventory && difference < 0 ? styles.error : styles.muted}>
                {t(isInventory ? 'Расхождение' : 'Списание')}: {isInventory && difference > 0 ? '+' : ''}
                {qty(isInventory ? difference : Math.abs(difference), item.unit)}
                {showCost && differenceValue != null ? ` · ${documentValue(document.kind, differenceValue)}` : ''}
              </Text> : null}
            </View>
          );
        }}
      />
    </WarehouseWorkspace>
  );
}

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <View style={styles.stack}><FormError message={apiError(error)} /><Button title="Повторить" variant="secondary" size="md" onPress={retry} /></View>;
}

function FormError({ message }: { message: string }) {
  return message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null;
}

const styles = StyleSheet.create({
  pageContent: { padding: spacing.md, gap: spacing.md, paddingBottom: 32 },
  flex: { flex: 1, minWidth: 130 },
  stack: { gap: spacing.sm, paddingBottom: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  status: { fontSize: fontSize.sm, fontWeight: '600', color: colors.primary },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  error: { fontSize: fontSize.sm, color: colors.danger },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  flowToggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  action: { flexGrow: 1 },
  fields: { gap: spacing.sm },
  footerTotal: { width: '100%', textAlign: 'right', fontWeight: '600', color: colors.textPrimary },
  note: { minHeight: 58, textAlignVertical: 'top' },
  segmented: { flexDirection: 'row', overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 6 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36 },
  segmentActive: { backgroundColor: colors.primarySoft },
  link: { color: colors.primary, fontSize: 13 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, minHeight: 36, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10 },
  searchInput: { flex: 1, minHeight: 34, paddingVertical: 4, fontSize: 14, color: colors.textPrimary },
  compact: { minWidth: 125, height: 36, paddingHorizontal: 9, borderRadius: 6 },
  countRow: { gap: spacing.sm, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.white },
  remove: { width: 30, height: 32, alignItems: 'center', justifyContent: 'center' },
});
