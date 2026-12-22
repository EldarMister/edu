import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { FlatList, ScrollView, View } from '@/components/themed';
import { randomUUID } from 'expo-crypto';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { Alert, Text } from '@/components/typography';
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
import { purchaseNumber, qty, useIngredients, usePurchase, useWarehousePackages, type Ingredient, type WarehouseLocation } from '@/services/api/warehouse';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { money } from '@/utils/format';
import { balanceMoney } from '@/utils/warehouseBalance';
import {
  documentDisplayStatus, documentLabel, documentQuantity, documentQuantityError, formatVariance, inventoryCountMatches,
  inventoryCountSummary, inventoryDifference, inventoryDraftValues, inventoryLineMoney, inventoryLineValue, inventoryQuantity,
  inventoryVarianceTotal, STOCK_DOCUMENT_STATUS, type InventoryCountFilter,
} from '@/utils/warehouseDocumentForm';
import { documentQuantityFromBase, documentStockShortages, documentUnitCost, returnableQuantityInUnit } from '@/utils/warehouseStockShortages';
import { warehouseTimingFor, warehouseTimingValue, warehouseTimingError, warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { changeWriteoffUnit, recordedWriteoffAmounts, writeoffDraftLines, type DraftWriteoffLine } from '@/utils/warehouseWriteoffForm';
import { WarehouseTimingField } from './WarehouseTimingField';
import { WarehouseOperationDateField } from './WarehouseOperationDateField';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { useWarehouseWriteoffLines, WarehouseWriteoffLines } from './WarehouseWriteoffLines';
import { WarehouseDocumentRegister, type DocumentRegisterScope, type RegisterPreset } from './WarehouseDocumentRegister';
import { WarehouseDocumentProductPicker } from './WarehouseDocumentProductPicker';
import { WarehouseDocumentStockWarnings } from './WarehouseDocumentStockWarnings';
import { WarehouseInventoryScope } from './WarehouseInventoryScope';
import { WarehouseWriteoffReasonField, writeoffReasonInput, writeoffReasonLabel } from './WarehouseWriteoffReasonField';
import { WarehouseWriteoffReasonsPage } from './WarehouseWriteoffReasonsPage';
import { exportWriteoffLines, WarehouseWriteoffFileImport } from './WarehouseWriteoffFileImport';
import { WarehouseConfirmDialog, WarehouseStatusChip, WarehouseTextTool, WarehouseToolButton } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { printWarehouseTable } from './warehouseMovementPrint';
import { WarehouseInventoryFlow } from './WarehouseInventoryFlow';
import { useRecordCards } from './RecordCards';
import { WorkspaceSearch } from './WorkspaceSearch';

const MODE_OPTIONS: { value: StockInventoryMode; label: string }[] = [
  { value: 'full', label: 'Полная' },
  { value: 'partial', label: 'Частичная' },
];

const documentDate = warehouseTimeDisplay;
type WriteoffFields = { note: string; reason: string; rows: DraftWriteoffLine[]; warehouseId: string };
type DocumentAction = 'warehouseCount' | 'warehouseWriteoff' | 'warehouseTransfer' | 'warehouseReceive';
const documentAction = (kind: StockDocumentKind): DocumentAction => kind === 'inventory' ? 'warehouseCount'
  : kind === 'writeoff' ? 'warehouseWriteoff' : kind === 'transfer' ? 'warehouseTransfer' : 'warehouseReceive';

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
  const sheets = <>
    {creating && warehouse ? creating.copyId
      ? <CopyWriteoffSheet id={creating.copyId} warehouse={warehouse} locations={scope.locations} onClose={() => setCreating(null)}
        onCreated={(id) => { setCreating(null); setOpenId(id); }} />
      : <CreateDocumentSheet kind={kind} warehouse={warehouse} locations={scope.locations}
        onClose={() => setCreating(null)} onCreated={(id) => { setCreating(null); setOpenId(id); }} /> : null}
    {openId ? <DocumentSheet key={openId} id={openId} locations={scope.locations} onClose={() => setOpenId(undefined)} /> : null}
  </>;
  if (writeoff && tab === 'reasons') return <>
    <WarehouseWriteoffReasonsPage onBack={() => setTab('list')} onSelect={(reason, period) => {
      setPreset((current) => ({ reason, period, version: (current?.version ?? 0) + 1 }));
      setTab('list');
    }} />
    {sheets}
  </>;
  return <>
    <WarehouseDocumentRegister key={preset?.version ?? 0} {...scope} kind={kind} preset={preset} showCost={canAction('warehouseCosts')}
      tools={writeoff ? <WarehouseTextTool label="Причины списания" onPress={() => setTab('reasons')} /> : undefined}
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

/** PWA CreateDocument for inventories and write-offs; transfers and returns have their own native forms. */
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
  const canPost = canAction('warehouseApprove');
  const showCost = canAction('warehouseCosts');
  const notify = useNotifications((state) => state.push);
  const { create } = useStockDocumentMutations();
  const initialLocation = initialWriteoff ? initialWriteoff.warehouseId : warehouse.id;
  const initialNote = initialWriteoff?.note ?? '';
  const initialReason = initialWriteoff?.reason ?? '';
  const [location, setLocation] = useState(initialLocation);
  const [mode, setMode] = useState<StockInventoryMode>('full');
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState(initialReason);
  const [note, setNote] = useState(initialNote);
  const [error, setError] = useState('');
  const [fileReading, setFileReading] = useState(false);
  const [requestKey] = useState(() => randomUUID());
  const [initialOperationAt] = useState(() => new Date().toISOString());
  const [timing, setTiming] = useState(() => warehouseTimingFor(inventory ? undefined : initialOperationAt));
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [postAttempt, setPostAttempt] = useState(false);
  const inFlight = useRef(false);
  const partial = inventory && mode === 'partial';
  const initialTime = warehouseTimingFor(initialOperationAt);
  const historical = !inventory && timing.mode === 'past' && (timing.date !== initialTime.date || timing.time !== initialTime.time);
  const effectiveAt = inventory ? undefined : warehouseTimingValue(timing, initialOperationAt);
  const timingReady = !warehouseTimingError(timing, undefined, !inventory) && (inventory ? warehouseTimingValue(timing) !== undefined : effectiveAt !== undefined);
  const items = useIngredients('', location, !!location);
  const writeoff = useWarehouseWriteoffLines(!inventory, location, undefined, effectiveAt, initialWriteoff?.rows);
  const catalogReady = inventory || writeoff.options.isSuccess;
  const busy = create.isPending || fileReading;
  const dirty = location !== initialLocation || mode !== 'full' || selected.length > 0 || reason !== initialReason || note !== initialNote
    || (inventory ? timing.mode === 'past' || !timingReady : effectiveAt !== initialOperationAt || !timingReady) || (!inventory && writeoff.dirty);
  const { markSaved, confirmClose } = useEditorDirty(dirty);
  const scopeError = partial && !selected.length ? 'Выберите продукты, которые нужно посчитать.' : '';
  const shortages = inventory || historical ? [] : documentStockShortages(items.data ?? [],
    writeoff.ready ? writeoff.lines.flatMap((line) => line.parts) : []);

  function invalid(post: boolean) {
    if (!location || scopeError) return true;
    if (inventory) return false;
    return [...writeoff.issues.values()].some((issue) => issue.product || issue.quantity) || (post && !writeoff.enteredCount);
  }

  async function submit(post: boolean, stayOpen = false): Promise<boolean> {
    if (inFlight.current || busy || !catalogReady || !timingReady || (partial && !items.isSuccess)) return false;
    setError('');
    setPostAttempt(post);
    setValidationAttempt((attempt) => attempt + 1);
    if (invalid(post)) return false;
    if (!inventory && !writeoff.ready) {
      setError('Дождитесь расчёта состава или обновите предварительный расчёт.');
      return false;
    }
    inFlight.current = true;
    try {
      const document = await create.mutateAsync({ warehouseId: location, kind, requestKey, note,
        ...(inventory ? { mode, countedAt: warehouseTimingValue(timing), items: partial ? selected.map((ingredientId) => ({ ingredientId, quantity: null })) : undefined }
          : { effectiveAt, ...writeoffReasonInput(reason), sourceLines: writeoff.input(),
            finalize: post ? canPost ? 'post' : 'submit' : undefined }) });
      markSaved();
      if (inventory) {
        if (!stayOpen) onCreated(document.id);
      } else {
        notify({ message: document.status === 'posted' ? 'Документ проведён' : document.status === 'submitted'
          ? 'Документ отправлен на утверждение' : 'Черновик сохранён', type: 'success', at: new Date().toISOString() });
        if (!stayOpen) onClose();
      }
      return true;
    } catch (cause) {
      setError(apiError(cause));
      return false;
    } finally {
      inFlight.current = false;
    }
  }

  const footer = <View style={styles.actions}>
    {!inventory && showCost ? <Text style={styles.footerTotal}>{historical ? 'Стоимость после проведения'
      : writeoff.calculating ? 'Итого: расчёт…' : writeoff.total == null ? 'Итого: стоимость неполная' : 'Итого: ' + balanceMoney(writeoff.total)}</Text> : null}
    <Button title={inventory ? 'Начать подсчёт' : canPost ? 'Сохранить' : 'Отправить на утверждение'} size="md" style={styles.action}
      loading={create.isPending} disabled={busy || !catalogReady || (!inventory && writeoff.calculating)
        || (partial && (!items.isSuccess || !selected.length)) || !timingReady || !location}
      onPress={() => void submit(true)} />
    {!inventory && <Button title="Сохранить черновик" size="md" variant="secondary" style={styles.action}
      disabled={busy || !catalogReady || !timingReady || writeoff.calculating} onPress={() => void submit(false)} />}
  </View>;

  return <WarehouseWorkspace onClose={() => { if (!inFlight.current) confirmClose(onClose); }}
    title={inventory ? 'Новая инвентаризация' : 'Новое списание'} footer={footer}
    headerActions={!inventory && can('actions.exportReports') ? <WarehouseToolButton icon="export" label="Экспорт CSV"
      disabled={!writeoff.enteredCount || busy} onPress={() => exportWriteoffLines(writeoff.rows)} /> : undefined}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      {!inventory ? <WarehouseWriteoffFileImport disabled={busy || !writeoff.options.isSuccess} onBusy={setFileReading} onRead={writeoff.importRows} /> : null}
      <Card style={styles.fields}>
        {!inventory && <WarehouseOperationDateField label="Дата и время списания" value={timing} onChange={setTiming} disabled={busy} />}
        <View style={styles.stack}>
          <Text style={styles.muted} translate>Склад</Text>
          <Select title="Склад документа" placeholder="Выберите склад" value={location} options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
            onChange={(id) => { if (id === location) return; setLocation(id); setSelected([]); setValidationAttempt(0); }} disabled={busy} />
          {validationAttempt > 0 && !location ? <Text style={styles.error} translate>Выберите склад.</Text> : null}
        </View>
        {!inventory ? <View style={styles.stack}>
          <Text style={styles.muted} translate>Причина</Text>
          <WarehouseWriteoffReasonField value={reason} onChange={setReason} disabled={busy} />
        </View> : null}
        {inventory ? <>
          <WarehouseTimingField label="Проверка остатков" value={timing} onChange={setTiming} disabled={busy} inventory />
          <View style={styles.stack}>
            <Text style={styles.muted} translate>Тип инвентаризации</Text>
            <View style={styles.segmented} accessibilityLabel="Тип инвентаризации">{MODE_OPTIONS.map((option) => <FastPressable key={option.value}
              style={[styles.segment, mode === option.value && styles.segmentActive]} accessibilityRole="button"
              accessibilityState={{ selected: mode === option.value, disabled: busy }} disabled={busy} onPress={() => setMode(option.value)}>
              <Text style={mode === option.value ? styles.status : styles.muted} translate>{option.label}</Text>
            </FastPressable>)}</View>
            <Text style={styles.muted} translate>{mode === 'full' ? 'Все продукты с остатком или движениями на выбранном складе.' : 'Выберите ниже продукты, которые будете проверять.'}</Text>
          </View>
        </> : null}
        <Field label="Комментарий" value={note} onChangeText={setNote} multiline maxLength={1000} editable={!busy} style={styles.note} />
      </Card>
      {inventory ? <>
        {partial && <View style={styles.stack}>
          <WarehouseInventoryScope key={location} products={(items.data ?? []).filter((item) => item.preparationMode !== 'virtual')}
            selected={selected} onChange={setSelected} disabled={busy} loading={items.isPending} error={items.error}
            onRetry={() => void items.refetch()} />
          {scopeError ? <Text style={styles.muted} accessibilityRole="text" translate>{scopeError}</Text> : null}
        </View>}
        <Text style={styles.muted} translate>Начните подсчёт и внесите фактические остатки. Пустое поле означает «не посчитано». Для отсутствующего товара укажите 0.</Text>
      </> : <>
        <WarehouseWriteoffLines editor={writeoff} disabled={busy} showCost={showCost && !historical}
          showErrors={validationAttempt > 0} requireRows={postAttempt} />
        <WarehouseDocumentStockWarnings shortages={shortages} />
      </>}
      <FormError message={error} />
      {!inventory ? <Text style={styles.muted} translate>{canPost ? '«Сохранить» проведёт документ и изменит остатки. Черновик сохраняет данные без изменения остатков.' : 'Черновик не меняет остатки. Они изменятся после утверждения документа.'}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

/** PWA StockDocumentModal: every saved stock document (inventory, write-off, transfer, supplier return). */
export function DocumentSheet({ id, locations, onClose, onCopyTransfer }: {
  id: string;
  locations: WarehouseLocation[];
  onClose: () => void;
  onCopyTransfer?: (id: string) => void;
}) {
  const query = useStockDocument(id);
  const { canAction } = usePermissions();
  const [viewOnlyId, setViewOnlyId] = useState<string>();
  const document = query.data;
  if (!document) {
    return (
      <WarehouseWorkspace onClose={onClose} title="Складской документ" pending={query.isPending}>
        {query.isError ? <QueryError error={query.error} retry={() => void query.refetch()} /> : null}
      </WarehouseWorkspace>
    );
  }
  const reopened = documentDisplayStatus(document) === 'reopened';
  const canApproveInventory = canAction('warehouseApprove');
  const canEditDocument = canAction(documentAction(document.kind));
  const canEditDraft = canEditDocument && !document.deletedAt && (!reopened || canApproveInventory);
  const canEditPostedWriteoff = document.kind === 'writeoff' && document.status === 'posted' && !document.deletedAt
    && canEditDocument && canApproveInventory && !document.reversalBlockedReason;
  const editingPostedWriteoff = canEditPostedWriteoff && viewOnlyId !== id;
  const warehouseName = locations.find((location) => location.id === document.warehouseId)?.name ?? '—';
  const canApprove = document.kind === 'transfer' ? canAction('warehouseTransfer')
    : document.kind === 'supplier_return' ? canAction('warehouseReceive') && canAction('warehouseCosts') : canApproveInventory;
  const reload = async () => (await query.refetch({ throwOnError: true })).data;
  if (editingPostedWriteoff) return <PostedWriteoffEditor key={document.id} document={document} locations={locations}
    onReview={() => setViewOnlyId(id)} onReload={reload} onClose={onClose} />;
  if (document.status === 'draft' && canEditDraft) return <StockDocumentDraft key={document.id} document={document}
    warehouseName={warehouseName} locations={locations} canApprove={canApprove} onReload={reload} onClose={onClose} />;
  return <StockDocumentReview document={document} warehouseName={warehouseName} locations={locations} canApprove={canApprove}
    canReopenInventory={canEditDocument && canApproveInventory} onReload={() => { void query.refetch(); }} onClose={onClose}
    onCopyTransfer={onCopyTransfer} onEditWriteoff={canEditPostedWriteoff ? () => setViewOnlyId(undefined) : undefined} />;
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
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState('');
  const [reloading, setReloading] = useState(false);
  const saving = useRef(false);
  const effectiveAt = warehouseTimingValue(timing, originalAt);
  const lines = useWarehouseWriteoffLines(true, warehouseId, original, effectiveAt);
  const stale = original.revision !== document.revision;
  const pending = editPostedWriteoff.isPending || reloading;
  const stockContextChanged = warehouseId !== original.warehouseId || effectiveAt !== originalAt;
  const recalculateSources = lines.dirty || (stockContextChanged && !!original.sourceLines?.length);
  const savedAmounts = recordedWriteoffAmounts(original, lines.rows, stockContextChanged);
  const displayAmounts = savedAmounts ?? new Map<string, number | null>();
  const canSeeCosts = canAction('warehouseCosts');
  const recordedTotal = original.sourceTotal ?? (original.varianceValue == null ? null : Math.abs(original.varianceValue));
  const dateValid = !warehouseTimingError(timing) && !!effectiveAt;
  const dirty = stockContextChanged || reason !== originalReason || note.trim() !== (original.note ?? '') || !dateValid || lines.dirty;
  const { markSaved, confirmClose } = useEditorDirty(dirty);

  // PWA StockDocumentModal showReview: window.confirm «Отменить несохранённые изменения списания?».
  function showReview() {
    if (pending || saving.current) return;
    if (!dirty) { onReview(); return; }
    Alert.alert('Отменить несохранённые изменения списания?', '', [
      { text: 'Назад', style: 'cancel' }, { text: 'Отменить изменения', style: 'destructive', onPress: () => { markSaved(); onReview(); } },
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
      setShowErrors(false);
      setError('');
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      setReloading(false);
    }
  }
  async function save(stayOpen = false): Promise<boolean> {
    if (pending || saving.current || stale || !dirty || !dateValid || !effectiveAt) return false;
    setShowErrors(true);
    if (recalculateSources && (!lines.ready || !lines.enteredCount)) return false;
    saving.current = true;
    setError('');
    try {
      await editPostedWriteoff.mutateAsync({
        id: original.id, revision: original.revision, warehouseId,
        effectiveAt: effectiveAt === originalAt ? undefined : effectiveAt,
        ...writeoffReasonInput(reason, original.writeoffReasonId), note: note.trim(), sourceLines: recalculateSources ? lines.input() : undefined,
      });
      markSaved();
      notify({ message: 'Изменения списания сохранены. Остатки обновлены.', type: 'success', at: new Date().toISOString() });
      if (!stayOpen) onClose();
      return true;
    } catch (cause) {
      setError(apiError(cause));
      return false;
    } finally {
      saving.current = false;
    }
  }

  const footer = <View style={styles.actions}>
    {canSeeCosts ? <Text style={styles.footerTotal}>{!savedAmounts ? 'Сумма появится после сохранения'
      : `Итого: ${recordedTotal == null ? 'стоимость неполная' : balanceMoney(recordedTotal)}`}</Text> : null}
    <Button title="Сохранить" size="md" style={styles.action} loading={editPostedWriteoff.isPending}
      disabled={pending || stale || !dirty || !dateValid || !effectiveAt || (recalculateSources && (lines.calculating || !lines.options.isSuccess))}
      onPress={() => void save()} />
  </View>;
  return <WarehouseWorkspace title="Редактирование списания" onClose={() => { if (!pending && !saving.current) confirmClose(onClose); }} footer={footer}
    headerActions={<>
      {can('actions.exportReports') ? <WarehouseToolButton icon="export" label="Экспорт CSV" disabled={pending || !lines.enteredCount}
        onPress={() => exportWriteoffLines(lines.rows, canSeeCosts ? displayAmounts : undefined)} /> : null}
      <WarehouseTextTool label="Посмотреть документ" disabled={pending} onPress={showReview} />
    </>}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <Card style={styles.fields}>
        <WarehouseOperationDateField label="Дата и время списания" value={timing} onChange={setTiming} disabled={pending || stale} />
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
      <WarehouseWriteoffLines editor={lines} disabled={pending || stale} showCost={canSeeCosts} recordedAmounts={displayAmounts}
        showErrors={showErrors} requireRows />
      {error || stale ? <View style={styles.stack}>
        <FormError message={error || 'Документ изменился. Загрузите актуальные данные.'} />
        {stale || error.includes('Документ уже изменился') ? <Button title="Загрузить изменения" size="md" variant="secondary"
          disabled={pending} onPress={() => void reload()} /> : null}
      </View> : null}
      {!savedAmounts ? <Text style={styles.muted} translate>После сохранения остатки и себестоимость пересчитаются с даты списания.</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

interface DraftItem { item: StockDocumentItem; input: string }
type DocumentRow = StockDocumentItem & { input?: string; error?: string; remaining?: number; stock?: number; category?: string };

const draftItems = (document: StockDocument): DraftItem[] =>
  (document.items ?? []).map((item) => ({ item, input: item.quantity === null ? '' : String(item.quantity) }));
const draftValues = (items: DraftItem[], reason: string, note: string, countedAt?: string | null) =>
  inventoryDraftValues(items.map(({ item, input }) => ({ ingredientId: item.ingredientId, input })), reason, note, countedAt);

/** PWA StockDocumentDraft: one editable draft of any stock document kind. */
function StockDocumentDraft({ document, warehouseName, locations, canApprove, onReload, onClose }: {
  document: StockDocument;
  warehouseName: string;
  locations: WarehouseLocation[];
  canApprove: boolean;
  onReload: () => Promise<StockDocument | undefined>;
  onClose: () => void;
}) {
  const { save: update } = useStockDocumentMutations();
  const { can, canAction } = usePermissions();
  const notify = useNotifications((state) => state.push);
  const reopened = documentDisplayStatus(document) === 'reopened';
  const editable = canAction(documentAction(document.kind));
  const ingredients = useIngredients('', document.warehouseId);
  const sourcePurchase = usePurchase(document.kind === 'supplier_return' ? document.sourcePurchaseId ?? null : null);
  const returnable = new Map(sourcePurchase.data?.returnableItems?.map((item) => [item.ingredientId, item]));
  const savedItems = document.items ?? [];
  const [baseRevision, setBaseRevision] = useState(document.revision);
  const [items, setItems] = useState(() => draftItems(document));
  const [reason, setReason] = useState(document.writeoffReasonId ?? document.reason ?? '');
  const [fileReading, setFileReading] = useState(false);
  const [note, setNote] = useState(document.note ?? '');
  const supportsStockDate = document.kind === 'writeoff' || document.kind === 'transfer';
  const [timing, setTiming] = useState(() => warehouseTimingFor(supportsStockDate ? document.effectiveAt : document.countedAt));
  const [savedCountedAt, setSavedCountedAt] = useState(document.countedAt ?? null);
  const [timingApplied, setTimingApplied] = useState(false);
  const [parametersOpen, setParametersOpen] = useState(false);
  const inventory = document.kind === 'inventory';
  const trackedCountedAt = reopened ? savedCountedAt : warehouseTimingValue(timing, savedCountedAt);
  const countedAt = inventory ? trackedCountedAt : undefined;
  const [savedEffectiveAt, setSavedEffectiveAt] = useState(document.effectiveAt ?? null);
  const effectiveAt = supportsStockDate ? warehouseTimingValue(timing, savedEffectiveAt) : undefined;
  const writeoffLines = useWarehouseWriteoffLines(document.kind === 'writeoff', document.warehouseId, document, effectiveAt);
  const historical = supportsStockDate && timing.mode === 'past';
  const timingChanged = inventory && countedAt !== savedCountedAt;
  const historicalScopeChanged = inventory && !!countedAt && items.some(({ item }) => !savedItems.some((saved) => saved.ingredientId === item.ingredientId));
  const previewNeedsSave = timingChanged || historicalScopeChanged;
  useEffect(() => { if (previewNeedsSave) setParametersOpen(true); }, [previewNeedsSave]);
  const timingReady = reopened || (!inventory && !supportsStockDate) ||
    (!warehouseTimingError(timing, undefined, supportsStockDate) && (supportsStockDate ? effectiveAt !== undefined : countedAt !== undefined));
  const [savedValues, setSavedValues] = useState(() => draftValues(draftItems(document), document.writeoffReasonId ?? document.reason ?? '', document.note ?? '', document.countedAt));
  const hasUnsavedValues = draftValues(items, reason, note, countedAt) !== savedValues;
  const { markSaved, confirmClose } = useEditorDirty(hasUnsavedValues || (supportsStockDate && effectiveAt !== savedEffectiveAt) || !timingReady
    || (document.kind === 'writeoff' && writeoffLines.dirty));
  const [error, setError] = useState('');
  const [reloadError, setReloadError] = useState('');
  const [reloading, setReloading] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [submitAttempt, setSubmitAttempt] = useState(false);
  const inFlight = useRef(false);
  const writeoff = !inventory;
  const needsReason = document.kind === 'writeoff';
  const full = document.mode === 'full';
  const stale = baseRevision !== document.revision;
  const pending = update.isPending || reloading || !editable;
  const sourceReady = document.kind !== 'supplier_return' || sourcePurchase.isSuccess;
  const usedIds = new Set(items.map(({ item }) => item.ingredientId));
  const byId = new Map((ingredients.data ?? []).map((ingredient) => [ingredient.id, ingredient]));
  const available = (ingredients.data ?? []).filter(({ id, preparationMode }) => !usedIds.has(id) && preparationMode !== 'virtual' &&
    (document.kind !== 'supplier_return' || (returnable.get(id)?.remainingQuantityBase ?? 0) > 0));
  function remainingFor(item: StockDocumentItem) {
    return document.kind === 'supplier_return' && sourceReady
      ? returnableQuantityInUnit(returnable.get(item.ingredientId)?.remainingQuantityBase ?? 0, item.unit) : undefined;
  }
  const counted = items.filter(({ input }) => input.trim() !== '');
  const quantityError = document.kind === 'writeoff' ? writeoffLines.firstError || undefined
    : items.map(({ item, input }) => documentQuantityError(input, !writeoff, remainingFor(item))).find(Boolean);
  const invalidCount = !!quantityError;
  const allCounted = counted.length === items.length;
  const canSubmit = document.kind === 'writeoff' ? writeoffLines.enteredCount > 0 && writeoffLines.ready : counted.length > 0 && allCounted;

  function adopt(saved: StockDocument) {
    setBaseRevision(saved.revision);
    setItems(draftItems(saved));
    const savedReason = saved.writeoffReasonId ?? saved.reason ?? '';
    setReason(savedReason);
    setNote(saved.note ?? '');
    setTiming(warehouseTimingFor(supportsStockDate ? saved.effectiveAt : saved.countedAt));
    setSavedEffectiveAt(saved.effectiveAt ?? null);
    setSavedCountedAt(saved.countedAt ?? null);
    setSavedValues(draftValues(draftItems(saved), savedReason, saved.note ?? '', saved.countedAt));
    if (document.kind === 'writeoff') writeoffLines.adopt(saved);
  }

  function ingredientItem(ingredient: Ingredient): StockDocumentItem {
    return { ingredientId: ingredient.id, name: ingredient.name, unit: ingredient.unit, expected: ingredient.stock, quantity: null,
      difference: null, value: null, unitCost: ingredient.avgCost, costKnown: ingredient.valuationKnown };
  }
  function addIngredient(ingredientId: string) {
    const ingredient = byId.get(ingredientId);
    if (ingredient) setItems((current) => [...current, { item: ingredientItem(ingredient), input: '' }]);
  }
  function replaceIngredient(previousId: string, ingredientId: string) {
    const ingredient = byId.get(ingredientId);
    if (previousId === ingredientId || !ingredient || usedIds.has(ingredientId)) return;
    setItems((current) => current.map((row) => row.item.ingredientId !== previousId ? row : { item: ingredientItem(ingredient), input: '' }));
  }

  async function save(action: 'save' | 'submit' | 'recount' | 'apply-time', stayOpen = false): Promise<boolean> {
    if (inFlight.current || pending || fileReading || stale || !sourceReady || !timingReady || ((action === 'submit' || action === 'save') && previewNeedsSave)) return false;
    setError('');
    setValidationAttempt((attempt) => attempt + 1);
    setSubmitAttempt(action === 'submit');
    if (invalidCount || (action === 'submit' && !canSubmit)) return false;
    if (document.kind === 'writeoff' && !writeoffLines.ready) {
      setError('Дождитесь расчёта состава или обновите предварительный расчёт.');
      return false;
    }
    inFlight.current = true;
    try {
      const saved = await update.mutateAsync({
        id: document.id,
        revision: baseRevision,
        finalize: action === 'submit' ? canApprove ? 'post' : 'submit' : undefined,
        ...(needsReason ? writeoffReasonInput(reason, document.writeoffReasonId) : {}),
        note: note.trim(),
        recount: action === 'recount' || undefined,
        countedAt: inventory && !reopened ? countedAt : undefined,
        effectiveAt,
        sourceLines: document.kind === 'writeoff' ? writeoffLines.input() : undefined,
        items: document.kind === 'writeoff' ? undefined : items.map(({ item, input }) => ({ ingredientId: item.ingredientId, quantity: documentQuantity(input) })),
      });
      if (previewNeedsSave) setTimingApplied(true);
      adopt(saved);
      if (action === 'apply-time') setParametersOpen(false);
      markSaved();
      const at = new Date().toISOString();
      if (action === 'submit') notify({ message: reopened ? 'Инвентаризация проведена повторно' : canApprove ? 'Документ проведён' : 'Документ отправлен на утверждение', at });
      else notify({ message: reopened ? 'Изменения сохранены' : timingChanged ? 'Время проверки применено. Фактические количества сохранены.'
        : historicalScopeChanged ? 'Учётные остатки пересчитаны. Фактические количества сохранены.' : 'Черновик сохранён', type: 'success', at });
      if (!stayOpen && (action === 'submit' || writeoff)) onClose();
      return true;
    } catch (cause) {
      setError(apiError(cause));
      return false;
    } finally {
      inFlight.current = false;
    }
  }

  async function reload() {
    setReloading(true);
    setReloadError('');
    try {
      const data = await onReload();
      if (data) adopt(data);
      setError('');
    } catch (cause) {
      setReloadError(apiError(cause));
    } finally {
      setReloading(false);
    }
  }

  const demands = !writeoff ? [] : document.kind === 'writeoff'
    ? writeoffLines.ready ? writeoffLines.lines.flatMap((line) => line.parts) : []
    : items.map(({ item, input }) => ({ ingredientId: item.ingredientId, quantity: documentQuantity(input), unit: item.unit }));
  const shortages = historical ? [] : documentStockShortages(ingredients.data ?? [], demands);
  const deficient = new Set(shortages.map(({ ingredientId }) => ingredientId));
  const rows: DocumentRow[] = items.map(({ item, input }) => {
    const ingredient = byId.get(item.ingredientId);
    const preview = savedItems.find((row) => row.ingredientId === item.ingredientId) ?? item;
    const quantity = documentQuantity(input);
    const validQuantity = quantity !== null && Number.isFinite(quantity) && quantity >= 0 ? quantity : null;
    const fallbackStock = reopened ? null : ingredient?.stock ?? null;
    const fallbackCost = reopened ? null : ingredient?.avgCost ?? null;
    const expected = timingChanged || (historicalScopeChanged && !savedItems.some((saved) => saved.ingredientId === item.ingredientId))
      ? null : preview.expected ?? fallbackStock;
    const unitCost = writeoff
      ? deficient.has(item.ingredientId) ? null : documentUnitCost(item.unit, ingredient?.avgCostBase)
      : preview.costKnown === false ? null : preview.unitCost ?? fallbackCost;
    const difference = validQuantity === null ? null : writeoff ? -validQuantity : expected === null ? null : inventoryDifference(validQuantity, expected);
    const value = !writeoff ? inventoryLineValue(difference, unitCost)
      : difference === null || unitCost === null ? null : Math.round(difference * unitCost * 100) / 100;
    return { ...item, expected, quantity: validQuantity, difference, value, input,
      error: validationAttempt ? documentQuantityError(input, !writeoff, remainingFor(item)) : undefined,
      remaining: remainingFor(item),
      stock: document.kind === 'transfer' && !historical && ingredient ? documentQuantityFromBase(ingredient.stockBase, item.unit) : undefined,
      category: ingredient?.category ?? undefined };
  });
  const totals = rows.filter((row) => row.quantity !== null);
  const unknownValue = totals.some((row) => row.value === null && row.difference !== 0);
  const total = !writeoff ? inventoryVarianceTotal(rows) : totals.length && !unknownValue ? totals.reduce((sum, row) => sum + (row.value ?? 0), 0) : null;
  const submitHint = quantityError ? quantityError
    : document.kind === 'writeoff' && !writeoffLines.enteredCount ? 'Добавьте продукт или блюдо и укажите количество.'
      : document.kind !== 'writeoff' && !counted.length
        ? writeoff ? 'Добавьте продукт и укажите количество.' : 'Внесите фактический остаток хотя бы одного продукта.'
        : !allCounted ? `Осталось посчитать: ${items.length - counted.length}. Для отсутствующего продукта укажите 0.` : '';
  const costs = canAction('warehouseCosts');
  const exportReports = can('actions.exportReports');
  const exportBlocked = hasUnsavedValues || !timingReady || pending || stale;

  const headerActions = <>
    {!writeoff && exportReports ? <WarehouseWorkbook tool label="Скачать XLSX" {...stockDocumentWorkbook(document.id, 'inventory')} disabled={exportBlocked} /> : null}
    {!writeoff ? <WarehouseTextTool icon="adminPrinter" label="Печать списка" disabled={previewNeedsSave || !timingReady}
      onPress={() => void printInventorySheet(document, warehouseName, rows).catch((cause) => setError(apiError(cause)))} /> : null}
    {document.kind === 'writeoff' && exportReports ? <WarehouseToolButton icon="export" label="Экспорт CSV"
      disabled={!writeoffLines.enteredCount || pending || fileReading} onPress={() => exportWriteoffLines(writeoffLines.rows)} /> : null}
  </>;

  const fields = <View style={styles.stack}>
    {!writeoff && exportReports && hasUnsavedValues ? <Text style={styles.hint} translate>Сначала сохраните изменения</Text> : null}
    {document.kind === 'writeoff' ? <WarehouseWriteoffFileImport disabled={pending || stale || fileReading || !writeoffLines.options.isSuccess}
      onBusy={setFileReading} onRead={writeoffLines.importRows} /> : null}
    <Card style={styles.fields}>
      <DocumentHeader document={document} warehouseName={warehouseName} locations={locations} editingStockDate={supportsStockDate} />
      {!writeoff && !reopened ? <View style={styles.parameters}>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: parametersOpen }} style={styles.linkButton}
          onPress={() => setParametersOpen((open) => !open)}>
          <Text style={styles.link} translate>Изменить параметры</Text>
        </FastPressable>
        {parametersOpen ? <View style={styles.stack}>
          <WarehouseTimingField label="Проверка остатков" value={timing} onChange={setTiming} disabled={pending || stale} inventory />
          <Button title="Применить параметры" size="md" variant="secondary" disabled={pending || stale || !timingReady || invalidCount || !previewNeedsSave}
            onPress={() => void save('apply-time')} />
          <Text style={styles.hint} translate>Учётные остатки пересчитаются. Введённые фактические количества сохранятся.</Text>
        </View> : null}
      </View> : null}
      {supportsStockDate ? <WarehouseOperationDateField value={timing} onChange={setTiming} disabled={pending || stale}
        label={document.kind === 'transfer' ? 'Дата и время перемещения' : 'Дата и время списания'} /> : null}
      {needsReason ? <View style={styles.stack}>
        <Text style={styles.muted} translate>Причина списания</Text>
        <WarehouseWriteoffReasonField disabled={pending || stale} value={reason} onChange={setReason}
          fallbackLabel={document.writeoffReasonId || document.reason ? writeoffReasonLabel(document) : undefined} />
      </View> : null}
      <Field label="Комментарий" accessibilityLabel="Комментарий" multiline style={styles.note} value={note} maxLength={1000}
        editable={!pending && !stale} onChangeText={setNote} />
    </Card>
    {!writeoff && (previewNeedsSave || timingApplied) ? <Text accessibilityRole="text" style={styles.notice}>{timingChanged
      ? 'Время проверки ещё не применено. Примените его, чтобы пересчитать учётные остатки. Все введённые фактические количества сохранятся.'
      : historicalScopeChanged ? 'Для новых продуктов ещё нет учётного остатка на выбранное время. Обновите расчёт; введённые фактические количества сохранятся.'
        : `Учётные остатки пересчитаны ${savedCountedAt ? `на ${documentDate(savedCountedAt)} по времени Бишкека` : 'на текущий момент'}. Проверьте, что фактические количества соответствуют этому времени, затем проведите инвентаризацию.`}</Text> : null}
    {ingredients.isError ? <FormError message={apiError(ingredients.error)} /> : null}
  </View>;

  const closing = <View style={styles.stack}>
    {!writeoff ? <Text style={styles.hint} translate>Пустые поля сохраняются как «не посчитано». Для отсутствующего товара укажите 0.</Text> : null}
    {document.kind !== 'writeoff' && !historical && !previewNeedsSave && unknownValue && costs
      ? <Text style={styles.hint} translate>Стоимость части посчитанных позиций неизвестна, итоговая сумма пока не определена.</Text> : null}
    {submitHint && (writeoff || invalidCount || !items.length)
      ? <Text style={invalidCount ? styles.error : styles.muted} accessibilityRole={invalidCount ? 'alert' : 'text'}>{submitHint}</Text> : null}
    {stale || reloadError ? <View style={styles.warning}>
      <Text accessibilityRole="alert" style={styles.title}>{reloadError || 'Документ изменился. Загрузите актуальную версию перед сохранением.'}</Text>
      <Button title="Загрузить изменения" size="md" variant="secondary" disabled={pending} onPress={() => void reload()} />
    </View> : null}
    {writeoff ? <WarehouseDocumentStockWarnings shortages={shortages} isTransfer={document.kind === 'transfer'} /> : null}
    {error ? <View style={styles.stack}>
      <FormError message={error} />
      {document.kind === 'writeoff' && error.includes('Состав изменился')
        ? <Button title="Обновить расчёт" size="md" variant="secondary" disabled={pending} onPress={() => { setError(''); writeoffLines.refresh(); }} />
        : !stale && !reloadError && (writeoff || error.includes('Документ уже изменился'))
          ? <Button title="Загрузить изменения" size="md" variant="secondary" disabled={pending} onPress={() => void reload()} /> : null}
    </View> : null}
    <Text style={styles.muted} translate>{reopened
      ? 'Исправленные количества применятся при повторном проведении. Дата проверки, склад и список позиций зафиксированы.'
      : writeoff
        ? canApprove ? '«Сохранить» проведёт документ и изменит остатки. Черновик сохраняет данные без изменения остатков.' : 'Черновик не меняет остатки. Они изменятся после утверждения документа.'
        : savedCountedAt ? `Черновик не меняет остатки. Учётные и фактические количества сравниваются на ${documentDate(savedCountedAt)} по времени Бишкека. Более поздние движения сохраняются.`
          : 'Черновик не меняет остатки. Учётные остатки показываются на текущий момент; перед проведением проверьте, что введённые фактические количества актуальны.'}</Text>
    {!writeoff && !reopened && error.includes('проведена другая инвентаризация') ? <RecountDetails
      disabled={pending || stale || invalidCount || !timingReady || previewNeedsSave} onSave={() => void save('recount')} /> : null}
  </View>;

  const footerTotal = writeoff && costs ? historical ? 'Стоимость после проведения' : document.kind === 'writeoff'
    ? writeoffLines.calculating ? 'Итого: расчёт…' : writeoffLines.total == null ? 'Итого: стоимость неполная' : `Итого: ${balanceMoney(writeoffLines.total)}`
    : total == null ? 'Итого: стоимость неполная' : `Итого: ${balanceMoney(Math.abs(total))}`
    : !writeoff ? `Посчитано: ${rows.filter((row) => row.quantity !== null).length} из ${items.length}` : undefined;
  const lineBlocked = document.kind === 'writeoff' && (writeoffLines.calculating || !writeoffLines.options.isSuccess);
  const footer = <View style={styles.actions}>
    {footerTotal ? <Text style={styles.footerTotal}>{footerTotal}</Text> : null}
    {previewNeedsSave ? <Text style={[styles.muted, styles.footerNote]} accessibilityRole="text" translate>Примените параметры</Text> : null}
    <Button title={canApprove ? inventory ? 'Провести инвентаризацию' : 'Сохранить' : 'Отправить на утверждение'} size="md" style={styles.action}
      disabled={pending || fileReading || stale || !sourceReady || !timingReady || previewNeedsSave || lineBlocked || (!writeoff && (invalidCount || !canSubmit))}
      onPress={() => void save('submit')} />
    <Button title={reopened ? 'Сохранить изменения' : 'Сохранить черновик'} size="md" variant="secondary" style={styles.action}
      disabled={pending || fileReading || stale || !sourceReady || !timingReady || previewNeedsSave || lineBlocked}
      onPress={() => void save('save')} />
  </View>;
  const title = documentLabel(document);
  const close = () => { if (!inFlight.current) confirmClose(onClose); };

  if (document.kind === 'writeoff') return <WarehouseWorkspace title={title} onClose={close} footer={footer} headerActions={headerActions}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      {fields}
      <WarehouseWriteoffLines editor={writeoffLines} disabled={pending || stale || fileReading} showErrors={validationAttempt > 0}
        requireRows={submitAttempt} showCost={costs && !historical} />
      {closing}
    </ScrollView>
  </WarehouseWorkspace>;
  return <WarehouseWorkspace title={title} onClose={close} footer={footer} headerActions={headerActions}>
    <DocumentItems writeoff={writeoff} rows={rows} total={total} showCost={!historical} header={fields} footer={closing}
      inventoryId={writeoff || timingChanged ? undefined : document.id} previewPending={!writeoff && previewNeedsSave}
      addProducts={!full && !reopened ? {
        options: available,
        onSelect: addIngredient,
        loading: ingredients.isPending || (document.kind === 'supplier_return' && sourcePurchase.isPending),
        error: ingredients.isError || (document.kind === 'supplier_return' && sourcePurchase.isError) ? 'Не удалось загрузить продукты.' : undefined,
        validationError: validationAttempt && submitAttempt && !items.length ? 'Добавьте хотя бы один продукт.' : undefined,
        onRetry: () => { void ingredients.refetch(); if (document.kind === 'supplier_return') void sourcePurchase.refetch(); },
      } : undefined}
      editable={{
        onSelectProduct: writeoff ? replaceIngredient : undefined,
        onChange: (ingredientId, input) => setItems((current) => current.map((row) => row.item.ingredientId === ingredientId ? { ...row, input } : row)),
        onRemove: full || reopened ? undefined : (ingredientId) => setItems((current) => current.filter(({ item }) => item.ingredientId !== ingredientId)),
        disabled: pending || stale,
      }} />
  </WarehouseWorkspace>;
}

function RecountDetails({ disabled, onSave }: { disabled: boolean; onSave: () => void }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.stack}>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.linkButton} onPress={() => setOpen(!open)}>
      <Text style={styles.link} translate>Повторный подсчёт после другой инвентаризации</Text>
    </FastPressable>
    {open ? <>
      <Text style={styles.secondary} translate>Если эти продукты уже проверили другой инвентаризацией, пересчитайте их и внесите свежие фактические остатки. Затем сохраните повторный подсчёт. Это обновит черновик; остатки изменятся только при завершении.</Text>
      <Button title="Сохранить повторный подсчёт" size="md" variant="secondary" disabled={disabled} onPress={onSave} />
    </> : null}
  </View>;
}

function printInventorySheet(document: StockDocument, warehouseName: string, rows: { name: string; unit: string; quantity: number | null }[]) {
  return printWarehouseTable('Инвентаризационный лист',
    `${warehouseName} · ${document.mode === 'full' ? 'Полная' : 'Частичная'} инвентаризация · Начало: ${documentDate(document.createdAt)}`
    + `${document.postedAt ? ` · Проведена: ${documentDate(document.postedAt)}` : ''} · Бишкек · Проверка остатков: `
    + `${document.countedAt ? `${documentDate(document.countedAt)} · Бишкек` : 'на момент проведения'}`,
    ['№', 'Наименование', 'Ед. изм.', 'Фактический остаток'],
    rows.map((row, index) => [String(index + 1), row.name, row.unit,
      row.quantity === null ? '' : row.quantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })]),
    { title: `Продуктов: ${rows.length}`, text: 'Пустые поля ещё не посчитаны. Для отсутствующего продукта укажите 0.\n\nПроверил(а): __________________________ Дата и время подсчёта: __________________________' });
}

/** PWA «Печать» of a posted document: its products, with the amounts the viewer sees on screen. */
function printDocumentItems(document: StockDocument, warehouseName: string, costs: boolean) {
  const taxed = costs && document.kind === 'transfer' && !!document.postedAt;
  const sources = document.sourceLines ?? [];
  const amount = (value: number | null | undefined) => value == null ? '—' : balanceMoney(Math.abs(value));
  const tax = (value: number | null | undefined) => value == null ? 'Требует сверки' : balanceMoney(value);
  const rows = sources.length
    ? sources.map((line) => ({ name: line.name, quantity: line.quantity as number | null, unit: line.packageName ?? line.unit, amounts: [amount(line.total)] }))
    : (document.items ?? []).map((item) => ({ name: item.name, quantity: item.quantity, unit: item.unit,
      amounts: [amount(item.value), ...(taxed ? [tax(item.amountWithVat), tax(item.amountWithoutVat)] : [])] }));
  const total = sources.length ? document.sourceTotal ?? null : document.varianceValue;
  return printWarehouseTable(documentLabel(document), [warehouseName, documentDate(document.effectiveAt ?? document.postedAt ?? document.createdAt), 'Бишкек',
    document.kind === 'writeoff' ? writeoffReasonLabel(document) : null, document.note].filter(Boolean).join(' · '),
    ['№', 'Наименование', 'Количество', ...(!costs ? [] : taxed ? ['Учётная сумма', 'Сумма с НДС', 'Сумма без НДС'] : ['Сумма'])],
    [...rows.map((row, index) => [String(index + 1), row.name,
      row.quantity == null ? '—' : `${row.quantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${row.unit}`, ...(costs ? row.amounts : [])]),
    ...(costs ? [['', 'Итого', '', amount(total), ...(taxed ? [tax(document.amountWithVat), tax(document.amountWithoutVat)] : [])]] : [])]);
}

/** PWA StockDocumentReview: submitted, posted, reversed and deleted documents. */
function StockDocumentReview({ document, warehouseName, locations, canApprove, canReopenInventory, onReload, onClose, onEditWriteoff, onCopyTransfer }: {
  document: StockDocument;
  warehouseName: string;
  locations: WarehouseLocation[];
  canApprove: boolean;
  canReopenInventory: boolean;
  onReload: () => void;
  onClose: () => void;
  onEditWriteoff?: () => void;
  onCopyTransfer?: (id: string) => void;
}) {
  const { transition } = useStockDocumentMutations();
  const { can, canAction } = usePermissions();
  const t = useT();
  const notify = useNotifications((state) => state.push);
  const [error, setError] = useState('');
  const [confirmReopen, setConfirmReopen] = useState(false);
  const [reversal, setReversal] = useState<{ note: string; attempted: boolean } | null>(null);
  const inFlight = useRef(false);
  const pending = transition.isPending;
  const inventory = document.kind === 'inventory';
  const needsApproval = document.status === 'submitted' && !document.deletedAt;
  const canReopenPosted = inventory && document.status === 'posted' && canReopenInventory;
  const canReverse = document.status === 'posted' && !document.deletedAt && canAction('warehouseApprove');
  const pendingHistorical = !!document.effectiveAt && document.status === 'submitted';
  const showAvailability = needsApproval && !inventory && !pendingHistorical;
  const approvalCatalog = useIngredients('', document.warehouseId, showAvailability);
  const approvalDemands = document.kind === 'writeoff' && document.sourceLines?.length
    ? document.sourceLines.flatMap((line) => line.parts) : document.items ?? [];
  const shortages = showAvailability ? documentStockShortages(approvalCatalog.data ?? [], approvalDemands) : [];
  const reason = document.kind === 'writeoff' ? writeoffReasonLabel(document) : null;
  const costs = canAction('warehouseCosts');

  async function change(action: 'approve' | 'reopen' | 'reverse', note?: string) {
    if (pending || inFlight.current) return;
    if (action === 'reverse' && !note) return;
    inFlight.current = true;
    setError('');
    try {
      await transition.mutateAsync({ id: document.id, action, revision: document.revision, note });
      setConfirmReopen(false);
      setReversal(null);
      notify({ message: action === 'approve' ? 'Документ проведён' : action === 'reverse' ? 'Проведение отменено'
        : canReopenPosted ? 'Инвентаризация открыта для редактирования' : 'Документ возвращён в черновик', at: new Date().toISOString() });
    } catch (cause) {
      setError(apiError(cause));
      setReversal(null);
      if (canReopenPosted && action === 'reopen') {
        setConfirmReopen(false);
        onReload();
      }
    } finally {
      inFlight.current = false;
    }
  }

  const exportReports = can('actions.exportReports');
  const headerActions = <>
    {document.kind === 'transfer' && (document.status === 'posted' || document.status === 'reversed') ? <>
      {exportReports ? <WarehouseWorkbook tool label="Скачать акт XLSX" {...stockDocumentWorkbook(document.id, 'transfer')} /> : null}
      {canAction('warehouseTransfer') && onCopyTransfer ? <WarehouseTextTool label="Копировать" onPress={() => onCopyTransfer(document.id)} /> : null}
    </> : null}
    {document.kind === 'writeoff' && document.itemsCount > 0 && exportReports ? <WarehouseToolButton icon="export" label="Экспорт CSV"
      onPress={() => exportWriteoffLines(writeoffDraftLines(document.sourceLines, document.items))} /> : null}
    {inventory && exportReports ? <WarehouseWorkbook tool label="Скачать XLSX" {...stockDocumentWorkbook(document.id, 'inventory')} disabled={pending} /> : null}
    <WarehouseToolButton icon="adminPrinter" label="Печать" onPress={() => void (inventory
      ? printInventorySheet(document, warehouseName, document.items ?? []) : printDocumentItems(document, warehouseName, costs && !pendingHistorical)).catch((cause) => setError(apiError(cause)))} />
  </>;

  const fields = <View style={styles.stack}>
    <Card style={styles.fields}>
      <DocumentHeader document={document} warehouseName={warehouseName} locations={locations} />
      {reason ? <Meta label="Причина"><Text style={styles.value}>{reason}</Text></Meta> : null}
      <Meta label="Комментарий"><Text style={styles.value}>{document.note || '—'}</Text></Meta>
    </Card>
    {inventory && document.countedAt ? <Text style={styles.notice}>
      {`${t('Расхождение рассчитано на')} ${documentDate(document.countedAt)} ${t('по времени Бишкека')}.`}
      {document.postedAt ? ` ${t('Документ проведён')} ${documentDate(document.postedAt)}. ${t('Последующие движения сохранены.')}` : ` ${t('Остатки изменятся после проведения.')}`}
      {costs ? ` ${t('Стоимость корректировки определяется на момент проведения.')}` : ''}
    </Text> : null}
    {pendingHistorical && costs ? <Text style={styles.notice} translate>Себестоимость будет рассчитана на складскую дату при проведении.</Text> : null}
  </View>;

  const closing = <View style={styles.stack}>
    {showAvailability ? <WarehouseDocumentStockWarnings shortages={shortages} isTransfer={document.kind === 'transfer'} /> : null}
    {canReverse && document.reversalBlockedReason ? <Text style={styles.blocked}>{t('Отмена проведения недоступна.')} {document.reversalBlockedReason}</Text> : null}
    {document.reversedAt ? <Text style={styles.muted}>{t('Сторнирован')}: {documentDate(document.reversedAt)}{document.reversedByName ? ` · ${document.reversedByName}` : ''}{document.reversalReason ? `\n${document.reversalReason}` : ''}</Text> : null}
    <FormError message={error} />
  </View>;

  const footer = (needsApproval && canApprove) || canReverse || canReopenPosted || onEditWriteoff ? <View style={styles.actions}>
    {onEditWriteoff ? <Button title="Редактировать" size="md" style={styles.action} disabled={pending} onPress={onEditWriteoff} /> : null}
    {needsApproval && canApprove ? <>
      <Button title="Утвердить и провести" size="md" style={styles.action} disabled={pending} onPress={() => void change('approve')} />
      {canAction('warehouseApprove') ? <Button title="Вернуть в черновик" size="md" variant="secondary" style={styles.action} disabled={pending}
        onPress={() => void change('reopen')} /> : null}
    </> : null}
    {canReopenPosted ? <Button title="Открыть период и редактировать" size="md" style={styles.action} disabled={pending}
      onPress={() => { setError(''); setConfirmReopen(true); }} /> : null}
    {canReverse ? <Button title="Отменить проведение" size="md" variant="secondary" style={styles.action}
      disabled={pending || !!document.reversalBlockedReason} onPress={() => setReversal({ note: '', attempted: false })} /> : null}
  </View> : undefined;

  return <WarehouseWorkspace title={documentLabel(document)} onClose={onClose} footer={footer} headerActions={headerActions}>
    {document.kind === 'writeoff' && !!document.sourceLines?.length ? <ScrollView contentContainerStyle={styles.pageContent}>
      {fields}
      <WarehouseWriteoffLines sourceLines={document.sourceLines} total={document.sourceTotal} showCost={costs && !pendingHistorical} />
      {closing}
    </ScrollView> : <DocumentItems writeoff={!inventory} rows={document.items ?? []} total={document.varianceValue} showCost={!pendingHistorical}
      inventoryId={inventory ? document.id : undefined} header={fields} footer={closing}
      taxed={document.kind === 'transfer' && document.postedAt && costs ? document : undefined} />}
    {confirmReopen && canReopenPosted ? <WarehouseConfirmDialog title="Открыть период инвентаризации" confirmLabel="Открыть период"
      pendingLabel="Открыть период" danger={false} pending={pending} onClose={() => setConfirmReopen(false)} onConfirm={() => void change('reopen')}>
      Уточните фактические остатки на исходную дату. Исправленные количества применятся при повторном проведении.
    </WarehouseConfirmDialog> : null}
    {reversal ? <WarehouseConfirmDialog title="Отменить проведение" confirmLabel="Отменить проведение" pendingLabel="Отменить проведение"
      pending={pending} onClose={() => setReversal(null)} onConfirm={() => {
        const note = reversal.note.trim();
        if (!note) setReversal({ ...reversal, attempted: true });
        else void change('reverse', note);
      }}>
      <Field label="Укажите причину отмены проведения" value={reversal.note} maxLength={1000} multiline style={styles.note} editable={!pending} autoFocus
        error={reversal.attempted && !reversal.note.trim() ? t('Укажите причину отмены проведения') : undefined}
        onChangeText={(note) => setReversal({ note, attempted: false })} />
    </WarehouseConfirmDialog> : null}
  </WarehouseWorkspace>;
}

/** PWA DocumentHeader: operation date, warehouses, source receipt, inventory mode, status and posting. */
function DocumentHeader({ document, warehouseName, locations, editingStockDate = false }: {
  document: StockDocument;
  warehouseName: string;
  locations: WarehouseLocation[];
  editingStockDate?: boolean;
}) {
  const sourcePurchase = usePurchase(document.kind === 'supplier_return' ? document.sourcePurchaseId ?? null : null);
  const destination = locations.find((location) => location.id === document.destinationWarehouseId);
  const inventory = document.kind === 'inventory';
  const status = documentDisplayStatus(document);
  const operationDate = inventory ? document.createdAt : document.effectiveAt ?? document.postedAt ?? document.createdAt;
  const operator = !inventory && document.postedAt ? document.postedByName : document.createdByName;
  return <View style={styles.meta}>
    {!editingStockDate ? <Meta label={inventory ? 'Начало инвентаризации' : document.effectiveAt ? 'Складская дата' : 'Дата и время'}>
      <Text style={styles.value}>{documentDate(operationDate)}{!document.effectiveAt && operator ? ` · ${operator}` : ''}</Text>
    </Meta> : null}
    <Meta label={document.kind === 'transfer' ? 'Со склада' : 'Склад'}><Text style={styles.value}>{warehouseName}</Text></Meta>
    {destination ? <Meta label="На склад"><Text style={styles.value}>{destination.name}</Text></Meta> : null}
    {document.kind === 'supplier_return' ? <Meta label="Исходная поставка">
      {sourcePurchase.data ? <Text style={styles.value}>{purchaseNumber(sourcePurchase.data.number)} · {sourcePurchase.data.supplier} · {documentDate(sourcePurchase.data.date)}</Text>
        : sourcePurchase.isPending ? <Text style={styles.muted} translate>Загрузка поставки…</Text>
          : <View style={styles.inline}>
            <Text accessibilityRole="alert" style={styles.error} translate>Не удалось загрузить поставку.</Text>
            <FastPressable accessibilityRole="button" onPress={() => void sourcePurchase.refetch()}><Text style={styles.link} translate>Повторить загрузку</Text></FastPressable>
          </View>}
      {sourcePurchase.data && sourcePurchase.data.status !== 'completed'
        ? <Text style={styles.error} translate>Исходная поставка отменена. Возврат по ней провести нельзя.</Text> : null}
    </Meta> : null}
    {inventory ? <Meta label="Тип инвентаризации"><Text style={styles.value} translate>{document.mode === 'full' ? 'Полная' : 'Частичная'}</Text></Meta> : null}
    {inventory && status !== 'draft' ? <Meta label="Остатки проверены на">
      <Text style={styles.value} translate={!(document.countedAt || document.postedAt)}>{document.countedAt || document.postedAt
        ? `${documentDate(document.countedAt ?? document.postedAt!)} · Бишкек` : 'Момент проведения'}</Text>
    </Meta> : null}
    <Meta label="Статус"><WarehouseStatusChip status={status}>{STOCK_DOCUMENT_STATUS[status]}</WarehouseStatusChip></Meta>
    {document.deletedAt ? <Meta label="Дата удаления"><Text style={styles.value}>{documentDate(document.deletedAt)} · Бишкек</Text></Meta> : null}
    {document.postedAt && (inventory || document.effectiveAt) ? <Meta label={inventory ? 'Проведена' : 'Проведён'}>
      <Text style={styles.value}>{documentDate(document.postedAt)} · Бишкек{document.postedByName ? ` · ${document.postedByName}` : ''}</Text>
    </Meta> : document.postedAt ? <Meta label="Создан">
      <Text style={styles.value}>{documentDate(document.createdAt)}{document.createdByName ? ` · ${document.createdByName}` : ''}</Text>
    </Meta> : document.submittedAt ? <Meta label="Отправлен"><Text style={styles.value}>{documentDate(document.submittedAt)}</Text></Meta> : null}
  </View>;
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return <View style={styles.metaRow}>
    <Text style={styles.metaLabel} translate>{label}</Text>
    <View style={styles.metaValue}>{children}</View>
  </View>;
}

/** PWA DocumentItems: inventory count sheet with progress and filters, or the product rows of a transfer/return. */
function DocumentItems({ rows, total, writeoff, editable, addProducts, inventoryId, previewPending = false, showCost = true, header, footer, taxed }: {
  rows: DocumentRow[];
  /** PWA StockDocumentModal: a posted transfer shows «Учётная сумма», «Сумма с НДС» and «Сумма без НДС». */
  taxed?: { amountWithVat?: number | null; amountWithoutVat?: number | null };
  total: number | null;
  writeoff: boolean;
  inventoryId?: string;
  previewPending?: boolean;
  showCost?: boolean;
  header: ReactNode;
  footer: ReactNode;
  editable?: {
    onSelectProduct?: (previousId: string, id: string) => void;
    onChange: (id: string, value: string) => void;
    onRemove?: (id: string) => void;
    disabled: boolean;
  };
  addProducts?: { options: Ingredient[]; onSelect: (id: string) => void; loading?: boolean; error?: string; validationError?: string; onRetry?: () => void };
}) {
  const { canAction } = usePermissions();
  const t = useT();
  const costs = (showCost || !!taxed) && canAction('warehouseCosts');
  const [adding, setAdding] = useState(false);
  const taxedAmount = (value: number | null | undefined) => value == null ? t('Требует сверки') : balanceMoney(value);
  const taxedLines = (accounting: number | null, amounts: { amountWithVat?: number | null; amountWithoutVat?: number | null }, style: object) => <View style={styles.taxed}>
    <Text style={style}>{t('Учётная сумма')}: {accounting == null ? '—' : balanceMoney(Math.abs(accounting))}</Text>
    <Text style={style}>{t('Сумма с НДС')}: {taxedAmount(amounts.amountWithVat)}</Text>
    <Text style={style}>{t('Сумма без НДС')}: {taxedAmount(amounts.amountWithoutVat)}</Text>
  </View>;
  const [search, setSearch] = useState('');
  const [countFilter, setCountFilter] = useState<InventoryCountFilter>('');
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const [flowItemId, setFlowItemId] = useState<string | null>(null);
  const searchText = search.trim().toLocaleLowerCase('ru');
  const summary = inventoryCountSummary(rows);
  const visibleRows = writeoff ? rows : rows.filter((row) =>
    (!searchText || `${row.name} ${row.category ?? ''}`.toLocaleLowerCase('ru').includes(searchText)) &&
    ((previewPending && countFilter !== 'uncounted') || inventoryCountMatches(row, countFilter) || focusedRow === row.ingredientId));
  const amount = (value: number | null) => writeoff ? value === null ? '—' : balanceMoney(Math.abs(value)) : formatVariance(value, money);
  const lineAmount = writeoff ? amount : inventoryLineMoney;
  // A tablet shows the PWA table, a phone its rows as blocks.
  const table = !useRecordCards();
  const variance = (row: DocumentRow) => inventoryCountMatches(row, 'shortage') ? styles.shortage : inventoryCountMatches(row, 'surplus') ? styles.surplus : undefined;
  function focusUncounted() {
    const row = rows.find((item) => item.quantity === null);
    if (!row) return;
    setSearch('');
    setCountFilter('uncounted');
    setFocusedRow(row.ingredientId);
  }

  const progress = !writeoff && rows.length > 0 ? <Card style={styles.fields}>
    <View style={styles.row}>
      <Text style={styles.value}>{summary.counted} {t('из')} {summary.total} {t('посчитано')}</Text>
      <Text style={styles.muted}>{t('Не посчитано')}: {summary.uncounted}</Text>
    </View>
    {previewPending ? <Text style={styles.muted} translate>Обновите учётные остатки для расчёта расхождений.</Text> : <View style={styles.row}>
      <FastPressable accessibilityRole="button" onPress={() => { setCountFilter('shortage'); setFocusedRow(null); }}>
        <Text style={styles.link}>{t('Недостача')}: {summary.shortage}{costs && summary.shortage > 0 ? ` · ${summary.shortageValue === null ? t('стоимость неизвестна') : `−${balanceMoney(summary.shortageValue)}`}` : ''}</Text>
      </FastPressable>
      <FastPressable accessibilityRole="button" onPress={() => { setCountFilter('surplus'); setFocusedRow(null); }}>
        <Text style={styles.link}>{t('Излишек')}: {summary.surplus}{costs && summary.surplus > 0 ? ` · ${summary.surplusValue === null ? t('стоимость неизвестна') : `+${balanceMoney(summary.surplusValue)}`}` : ''}</Text>
      </FastPressable>
    </View>}
    {editable && summary.uncounted > 0 ? <FastPressable accessibilityRole="button" disabled={editable.disabled} onPress={focusUncounted}>
      <Text style={styles.link} translate>К непосчитанному</Text>
    </FastPressable> : null}
    <View style={styles.countTools}>
      <WorkspaceSearch label="Поиск продуктов и категорий инвентаризации" value={search} onChange={setSearch} />
      <View style={styles.filter}>
        <Select title="Позиции инвентаризации" value={countFilter} disabled={previewPending}
          onChange={(value) => { setCountFilter(value); setFocusedRow(null); }} options={[
            { value: '' as InventoryCountFilter, label: `${t('Все продукты')} · ${summary.total}`, translate: false },
            ...(editable ? [{ value: 'uncounted' as InventoryCountFilter, label: `${t('Не посчитано')} · ${summary.uncounted}`, translate: false }] : []),
            { value: 'differences', label: `${t('С расхождением')} · ${summary.shortage + summary.surplus}`, translate: false },
            { value: 'shortage', label: `${t('Недостача')} · ${summary.shortage}`, translate: false },
            { value: 'surplus', label: `${t('Излишек')} · ${summary.surplus}`, translate: false },
          ]} />
      </View>
      {searchText || countFilter ? <FastPressable accessibilityRole="button" onPress={() => { setSearch(''); setCountFilter(''); }}>
        <Text style={styles.link}>{t('Сбросить фильтры')} · {t('показано')} {visibleRows.length}</Text>
      </FastPressable> : null}
    </View>
  </Card> : null;

  const empty = !visibleRows.length && !(writeoff && addProducts) ? <Text style={styles.empty} translate>{rows.length
    ? countFilter === 'uncounted' && !searchText ? 'Все продукты посчитаны.' : countFilter && !searchText ? 'Нет продуктов с таким расхождением.' : 'Продукты не найдены. Измените поиск или фильтр.'
    : addProducts ? writeoff ? 'Добавьте продукт в документ.' : 'Выберите ниже продукты, которые нужно проверить.' : 'В документе нет позиций.'}</Text> : null;

  type Cells = Partial<Record<'name' | 'expected' | 'quantity' | 'difference' | 'amount' | 'withVat' | 'withoutVat', ReactNode>>;
  const columns: { key: keyof Cells; label: string; flex: number }[] = taxed ? [
    { key: 'name', label: 'Наименование', flex: 3 }, { key: 'quantity', label: 'Количество', flex: 1.4 }, { key: 'amount', label: 'Учётная сумма', flex: 1.4 },
    { key: 'withVat', label: 'Сумма с НДС', flex: 1.4 }, { key: 'withoutVat', label: 'Сумма без НДС', flex: 1.4 },
  ] : [
    { key: 'name', label: 'Наименование', flex: 3 },
    ...(!writeoff ? [{ key: 'expected' as const, label: 'Плановый остаток', flex: 1.4 }] : []),
    { key: 'quantity', label: writeoff ? 'Количество' : 'Фактический остаток', flex: 1.7 },
    ...(!writeoff ? [{ key: 'difference' as const, label: 'Разница', flex: 1.3 }] : []),
    ...(costs ? [{ key: 'amount' as const, label: writeoff ? 'Сумма' : 'Разница в деньгах', flex: 1.4 }] : []),
  ];
  const line = (cells: Cells, tail?: ReactNode) => <View style={styles.tableRow}>
    {columns.map(({ key, flex }) => <View key={key} style={[styles.tableCell, { flex }, key !== 'name' && styles.tableValue]}>{cells[key]}</View>)}
    {editable?.onRemove ? <View style={styles.remove}>{tail}</View> : null}
  </View>;
  const tableHead = table && visibleRows.length ? <View style={styles.tableHead}>
    {line(Object.fromEntries(columns.map(({ key, label }) => [key, <Text key={key} style={styles.muted} translate>{label}</Text>])))}
  </View> : null;

  const totalRow = taxed ? table ? <View style={styles.itemRow}>{line({ name: <Text style={styles.title} translate>Итого</Text>,
    amount: <Text style={styles.title}>{total == null ? '—' : balanceMoney(Math.abs(total))}</Text>,
    withVat: <Text style={styles.title}>{taxedAmount(taxed.amountWithVat)}</Text>, withoutVat: <Text style={styles.title}>{taxedAmount(taxed.amountWithoutVat)}</Text> })}
  </View> : <View style={[styles.itemRow, styles.row]}>
    <Text style={[styles.title, styles.flex]} translate>Итого</Text>
    {taxedLines(total, taxed, styles.title)}
  </View> : !writeoff || !editable ? <View style={[styles.itemRow, styles.row]}>
    <Text style={[styles.title, styles.flex]} translate>{writeoff ? 'Итого' : 'Итого расхождение'}</Text>
    <Text style={styles.title}>{costs ? amount(total) : ''}</Text>
  </View> : null;

  const adder = addProducts ? <View style={styles.adder}>
    {adding || !rows.length ? <WarehouseDocumentProductPicker key={rows.length} value="" label="Добавить продукт" autoOpen={adding}
      options={addProducts.options.map((option) => ({ id: option.id, name: option.name, unit: option.unit, detail: writeoff ? option.category ?? undefined : undefined }))}
      disabled={editable?.disabled} loading={addProducts.loading} loadError={addProducts.error} error={addProducts.validationError}
      onRetry={addProducts.onRetry} onChange={(id) => { addProducts.onSelect(id); setAdding(false); setSearch(''); }} />
      : <FastPressable accessibilityRole="button" disabled={editable?.disabled} onPress={() => setAdding(true)} style={styles.linkButton}>
        <Text style={styles.link} translate>+ Добавить</Text>
      </FastPressable>}
  </View> : null;

  return <FlatList data={visibleRows} keyExtractor={(row) => row.ingredientId} keyboardShouldPersistTaps="handled"
    contentContainerStyle={styles.pageContent}
    ListHeaderComponent={<View style={styles.stack}>{header}{progress}{tableHead}</View>}
    ListEmptyComponent={empty ?? undefined}
    ListFooterComponent={<View style={styles.stack}>{totalRow}{adder}{footer}</View>}
    renderItem={({ item: row }) => {
      const name = writeoff && editable?.onSelectProduct && addProducts ? <WarehouseDocumentProductPicker value={row.ingredientId} label={`Продукт · ${row.name}`} disabled={editable.disabled}
        options={[{ id: row.ingredientId, name: row.name, unit: row.unit }, ...addProducts.options.map((option) => ({ id: option.id, name: option.name, unit: option.unit, detail: option.category ?? undefined }))]}
        loading={addProducts.loading} loadError={addProducts.error} onRetry={addProducts.onRetry} fallbackName={row.name}
        onChange={(ingredientId) => editable.onSelectProduct?.(row.ingredientId, ingredientId)} />
        : inventoryId ? <FastPressable accessibilityRole="button" accessibilityLabel={`Движение к плановому остатку: ${row.name}`}
          accessibilityState={{ expanded: flowItemId === row.ingredientId }} style={styles.flowToggle}
          onPress={() => setFlowItemId(flowItemId === row.ingredientId ? null : row.ingredientId)}>
          <Text style={styles.link}>{flowItemId === row.ingredientId ? '⌄' : '›'}</Text>
          <Text style={[styles.title, styles.flex]} numberOfLines={2}>{row.name}</Text>
        </FastPressable> : <Text style={styles.title}>{row.name}</Text>;
      const remove = editable?.onRemove ? <FastPressable accessibilityRole="button" accessibilityLabel={`Убрать ${row.name}`} style={styles.remove}
        disabled={editable.disabled} onPress={() => editable.onRemove?.(row.ingredientId)}><Text style={styles.muted}>×</Text></FastPressable> : null;
      const expected = row.expected === null ? '—' : inventoryQuantity(row.expected, row.unit);
      const difference = row.difference === null ? '—' : inventoryQuantity(row.difference, row.unit, true);
      const counted = row.quantity === null ? '—' : writeoff ? qty(row.quantity, row.unit) : inventoryQuantity(row.quantity, row.unit);
      const quantity = editable ? <View style={[styles.stack, table && styles.quantityCell]}>
        <Field label={table ? undefined : `${writeoff ? 'Количество' : 'Фактический остаток'} · ${row.unit}`}
          rightSlot={table ? <Text style={styles.muted}>{row.unit}</Text> : undefined} accessibilityLabel={`${t(writeoff ? 'Количество' : 'Фактический остаток')} · ${row.name}`}
          value={row.input ?? ''} placeholder={!writeoff ? t('Не посчитано') : undefined} keyboardType="decimal-pad" editable={!editable.disabled}
          onFocus={() => setFocusedRow(row.ingredientId)} onBlur={() => setFocusedRow((current) => current === row.ingredientId ? null : current)}
          onChangeText={(value) => editable.onChange(row.ingredientId, value)} />
        {row.remaining !== undefined ? <Text style={styles.muted}>{t('К возврату')}: {qty(row.remaining, row.unit)}</Text> : null}
        {row.stock !== undefined ? <Text style={styles.muted}>{t('На складе')} {row.stock.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} {row.unit}</Text> : null}
        {row.error ? <Text style={styles.error}>{row.error}</Text> : null}
      </View> : null;
      const flow = inventoryId && flowItemId === row.ingredientId ? <WarehouseInventoryFlow documentId={inventoryId} item={row} /> : null;
      if (table) return <View style={styles.itemRow}>
        {line({ name, expected: <Text style={styles.secondary}>{expected}</Text>, quantity: quantity ?? <Text style={styles.value}>{counted}</Text>,
          difference: <Text style={[styles.secondary, variance(row)]}>{difference}</Text>,
          amount: <Text style={[styles.value, !writeoff && variance(row)]}>{taxed ? row.value == null ? '—' : balanceMoney(Math.abs(row.value)) : lineAmount(row.value)}</Text>,
          withVat: <Text style={styles.value}>{taxedAmount(row.amountWithVat)}</Text>, withoutVat: <Text style={styles.value}>{taxedAmount(row.amountWithoutVat)}</Text> }, remove)}
        {flow}
      </View>;
      return <View style={styles.itemRow}>
        <View style={styles.row}><View style={styles.flex}>{name}</View>{remove}</View>
        {flow}
        {!writeoff ? <Text style={styles.muted}>{t('Плановый остаток')}: {expected}</Text> : null}
        {quantity ?? <Text>{t(writeoff ? 'Количество' : 'Фактический остаток')}: {counted}</Text>}
        {!writeoff ? <Text style={[styles.muted, variance(row)]}>{t('Разница')}: {difference}</Text> : null}
        {taxed ? taxedLines(row.value, row, styles.amount)
          : costs ? <Text style={[styles.amount, !writeoff && variance(row)]}>{t(writeoff ? 'Сумма' : 'Разница в деньгах')}: {lineAmount(row.value)}</Text> : null}
      </View>;
    }} />;
}

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <View style={styles.stack}><FormError message={apiError(error)} /><Button title="Повторить" variant="secondary" size="md" onPress={retry} /></View>;
}

function FormError({ message }: { message: string }) {
  return message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null;
}

const styles = StyleSheet.create({
  pageContent: { padding: spacing.md, gap: spacing.md, paddingBottom: 32 },
  flex: { flex: 1, minWidth: 0 },
  stack: { gap: spacing.sm, paddingBottom: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  title: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  value: { fontSize: fontSize.sm, color: colors.textPrimary },
  status: { fontSize: fontSize.sm, fontWeight: '600', color: colors.primary },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  secondary: { fontSize: fontSize.sm, color: colors.textSecondary },
  hint: { fontSize: 12, color: colors.textMuted },
  error: { fontSize: fontSize.sm, color: colors.danger },
  notice: { fontSize: fontSize.sm, color: colors.textSecondary, padding: 12, borderRadius: 8, backgroundColor: colors.primarySoft },
  warning: { gap: spacing.sm, padding: 12, borderRadius: 8, backgroundColor: colors.background },
  blocked: { fontSize: fontSize.sm, color: colors.textSecondary, padding: 12, borderRadius: 8, backgroundColor: colors.background },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  flowToggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  action: { flexGrow: 1 },
  fields: { gap: spacing.sm },
  parameters: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  footerTotal: { width: '100%', textAlign: 'right', fontWeight: '600', color: colors.textPrimary },
  footerNote: { width: '100%', textAlign: 'right' },
  note: { minHeight: 58, textAlignVertical: 'top' },
  segmented: { flexDirection: 'row', overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 6 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36 },
  segmentActive: { backgroundColor: colors.primarySoft },
  link: { color: colors.primary, fontSize: 13 },
  linkButton: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  countTools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  filter: { minWidth: 180, flexGrow: 1 },
  itemRow: { gap: spacing.sm, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.white },
  remove: { width: 30, height: 32, alignItems: 'center', justifyContent: 'center' },
  tableHead: { paddingHorizontal: 12 },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tableCell: { minWidth: 0 },
  tableValue: { alignItems: 'flex-end' },
  quantityCell: { width: '100%' },
  amount: { fontSize: fontSize.sm, color: colors.textPrimary, textAlign: 'right' },
  taxed: { alignItems: 'flex-end', gap: 2 },
  shortage: { color: colors.danger },
  surplus: { color: colors.success },
  empty: { paddingVertical: 32, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  adder: { maxWidth: 420 },
  meta: { gap: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, minHeight: 28 },
  metaLabel: { width: 132, fontSize: fontSize.sm, color: colors.textSecondary },
  metaValue: { flex: 1, minWidth: 0, gap: 2 },
});
