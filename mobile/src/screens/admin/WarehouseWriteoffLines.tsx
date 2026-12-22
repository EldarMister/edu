import React, { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { Text } from '@/components/typography';
import { Card, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import {
  useWriteoffOptions, useWriteoffPreview, type StockDocument, type WriteoffFileLine, type WriteoffSourceInput, type WriteoffSourceLine,
} from '@/services/api/stockDocuments';
import { useWarehousePackages } from '@/services/api/warehouse';
import { unitLabel, unitTypeOf, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import {
  changeWriteoffPackage, changeWriteoffUnit, emptyWriteoffLine, importWriteoffRows, sameWriteoffSource, writeoffDraftLines, writeoffFormKey,
  writeoffLineInput, writeoffLineIssues, writeoffPreviewPlan, type DraftWriteoffLine,
} from '@/utils/warehouseWriteoffForm';
import { WarehouseDocumentProductPicker } from './WarehouseDocumentProductPicker';
import { useRecordCards } from './RecordCards';
import { colors, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';

const choiceId = (row: Pick<DraftWriteoffLine, 'kind' | 'sourceId' | 'variantId'>) => `${row.kind}:${row.sourceId}:${row.variantId ?? ''}`;

export function useWarehouseWriteoffLines(enabled: boolean, warehouseId: string, document?: StockDocument,
  effectiveAt?: string | null, initialRows?: DraftWriteoffLine[]) {
  const options = useWriteoffOptions(enabled, effectiveAt);
  const packages = useWarehousePackages(enabled);
  const [rows, setRows] = useState(() => initialRows ?? writeoffDraftLines(enabled ? document?.sourceLines : undefined, enabled ? document?.items : undefined));
  const [snapshots, setSnapshots] = useState(enabled ? document?.sourceLines ?? [] : []);
  const [savedKey, setSavedKey] = useState(() => writeoffFormKey(rows));
  const [refreshVersion, setRefreshVersion] = useState(0);
  const entered = rows.filter((row) => row.sourceId || row.quantity);
  const issues = writeoffLineIssues(rows);
  const firstError = [...issues.values()].flatMap((issue) => [issue.product, issue.quantity]).find(Boolean) ?? '';
  // A changed date or warehouse prices the same rows against a different stock context.
  const originalAt = document?.effectiveAt ?? (document?.status === 'posted' ? document.postedAt : null);
  const forcePreview = refreshVersion > 0 || (effectiveAt ?? null) !== (originalAt ?? null) ||
    (!!document && warehouseId !== document.warehouseId);
  const editedRows = writeoffFormKey(rows) !== savedKey;
  const legacyUnchanged = document?.status === 'posted' && !snapshots.length && !editedRows;
  const plan = writeoffPreviewPlan(rows, snapshots, forcePreview);
  const needsPreview = !legacyUnchanged && plan.needed;
  const serialized = JSON.stringify(plan.inputs);
  const [settled, setSettled] = useState(serialized);
  useEffect(() => { const timer = setTimeout(() => setSettled(serialized), 250); return () => clearTimeout(timer); }, [serialized]);
  const previewInputs: WriteoffSourceInput[] = JSON.parse(settled);
  const preview = useWriteoffPreview(warehouseId, previewInputs, enabled && !!warehouseId && !firstError && needsPreview && settled === serialized,
    refreshVersion, document?.id, effectiveAt);
  const snapshotById = new Map(snapshots.map((line) => [line.sourceLineId, line]));
  const previewById = new Map((settled === serialized && !preview.isError ? preview.data?.sourceLines ?? [] : []).map((line) => [line.sourceLineId, line]));
  const lines = entered.flatMap((row) => {
    const snapshot = snapshotById.get(row.sourceLineId);
    const latest = document?.sourceLines?.find((line) => line.sourceLineId === row.sourceLineId && line.recipeSignature === snapshot?.recipeSignature && sameWriteoffSource(row, line));
    const line = needsPreview && previewById.has(row.sourceLineId) ? previewById.get(row.sourceLineId)
      : !forcePreview && snapshot?.recipeSignature && sameWriteoffSource(row, snapshot) ? latest ?? snapshot : undefined;
    return line ? [line] : [];
  });
  const calculating = enabled && !firstError && needsPreview && (settled !== serialized || preview.isFetching || preview.isPending);
  const ready = !firstError && options.isSuccess && !calculating && (!needsPreview || preview.isSuccess) && (legacyUnchanged || lines.length === entered.length);
  const total = entered.length === 0 ? 0 : needsPreview ? settled === serialized && preview.isSuccess && !preview.isFetching ? preview.data.total : null
    : document?.sourceTotal ?? (lines.some((line) => line.total == null) ? null : lines.reduce((sum, line) => sum + (line.total ?? 0), 0));
  // PWA choices: grouped (goods, dishes, preparations, ingredients), then by category and name.
  const groups = ['Товары', 'Блюда', 'Полуфабрикаты', 'Ингредиенты'];
  const choices = [
    ...(options.data?.ingredients ?? []).map((item) => ({ id: choiceId({ kind: 'ingredient', sourceId: item.id }), kind: 'ingredient' as const, sourceId: item.id, variantId: undefined as string | undefined,
      name: item.name, unit: item.unitCode, label: `${item.kind === 'preparation' ? 'Полуфабрикат' : 'Ингредиент'} · ${item.name}`,
      detail: item.category ?? undefined, unitLabel: item.unit,
      group: item.kind === 'goods' || item.kind === 'beverage' ? 'Товары' : item.kind === 'preparation' || item.kind === 'prepared_dish' ? 'Полуфабрикаты' : 'Ингредиенты' })),
    ...(options.data?.dishes ?? []).flatMap((dish) => (dish.variants.length ? dish.variants : [undefined]).map((variant) => ({
      id: choiceId({ kind: 'dish', sourceId: dish.id, variantId: variant?.id }), kind: 'dish' as const, sourceId: dish.id, variantId: variant?.id,
      name: variant ? `${dish.name} · ${variant.name}` : dish.name, unit: dish.unitCode, label: `Блюдо · ${dish.name}${variant ? ` · ${variant.name}` : ''}`,
      detail: dish.category ?? undefined, unitLabel: dish.unitCode === 'pcs' ? 'порц.' : unitLabel(dish.unitCode), group: 'Блюда',
    }))),
  ].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || (a.detail ?? '').localeCompare(b.detail ?? '', 'ru') || a.name.localeCompare(b.name, 'ru'));
  function adopt(saved: StockDocument) {
    const next = writeoffDraftLines(saved.sourceLines, saved.items);
    setRows(next); setSnapshots(saved.sourceLines ?? []); setSavedKey(writeoffFormKey(next)); setRefreshVersion(0);
  }
  /** Adds recognized file lines; false when the 200-row limit would be exceeded. */
  function importRows(fileLines: WriteoffFileLine[]) {
    const next = importWriteoffRows(rows, fileLines, choices);
    if (!next) return false;
    setRows(next);
    return true;
  }
  return { rows, setRows, options, packages, choices, issues, firstError, enteredCount: entered.length, ready, calculating, total, lines, preview, snapshots, adopt, importRows,
    dirty: editedRows || lines.some((line) => snapshotById.has(line.sourceLineId) && snapshotById.get(line.sourceLineId)?.recipeSignature !== line.recipeSignature),
    refresh: () => setRefreshVersion((value) => value + 1),
    input: () => entered.map((row) => ({ ...writeoffLineInput(row), recipeSignature: lines.find((line) => line.sourceLineId === row.sourceLineId)?.recipeSignature })),
  };
}

const count = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 6 });
const sum = (value: number | null | undefined) => value == null ? '—' : balanceMoney(value);
/** PWA packageLabel: «Коробка (12 шт)»; a dish is counted in portions. */
function packageLabel(kind: DraftWriteoffLine['kind'], pack: { packageName?: string; packageQuantity?: number; packageUnit?: UnitCode }) {
  const unit = pack.packageUnit === 'pcs' && kind === 'dish' ? 'порц.' : unitLabel(pack.packageUnit ?? 'pcs');
  return `${pack.packageName ?? 'Фасовка'} (${pack.packageQuantity == null ? '—' : count(pack.packageQuantity)} ${unit})`;
}

export function WarehouseWriteoffLines({ editor, sourceLines = [], total, disabled = false, showCost, recordedAmounts, showErrors = false, requireRows = false }: {
  editor?: ReturnType<typeof useWarehouseWriteoffLines>; sourceLines?: WriteoffSourceLine[]; disabled?: boolean; showCost: boolean;
  /** Saved document total; computed from the saved lines when omitted. */
  total?: number | null;
  /** Amounts stored with a posted document; shown instead of a fresh preview while its rows are unchanged. */
  recordedAmounts?: ReadonlyMap<string, number | null>;
  /** PWA: row errors appear after the first save attempt; posting also requires at least one row. */
  showErrors?: boolean;
  requireRows?: boolean;
}) {
  // A tablet shows the PWA table, a phone its rows as blocks.
  const table = !useRecordCards();
  const heading = table ? <TableRow editing={!!editor} showCost={showCost} header cells={{ name: <HeadCell label="Наименование" />, quantity: <HeadCell label="Количество" right />,
    unit: <HeadCell label="Ед. / фасовка" />, amount: <HeadCell label="Сумма" right />, details: <HeadCell label="Детали" /> }} /> : null;
  if (!editor) {
    const savedTotal = total !== undefined ? total : sourceLines.some((line) => line.total == null) ? null : sourceLines.reduce((value, line) => value + (line.total ?? 0), 0);
    return <Card style={styles.panel}>
      {heading}
      {sourceLines.map((line) => {
        const unit = line.packageId ? packageLabel(line.kind, line) : line.kind === 'dish' && line.unitCode === 'pcs' ? 'порц.' : line.unit;
        const physical = line.packageId && line.physicalQuantity != null
          ? <Text style={styles.small}>= {count(line.physicalQuantity)} {line.kind === 'dish' && line.unitCode === 'pcs' ? 'порц.' : line.unit}</Text> : null;
        return <View key={line.sourceLineId} style={styles.item}>
          {table ? <TableRow showCost={showCost} cells={{ name: <Text style={styles.value}>{line.name}</Text>, quantity: <Text style={[styles.value, styles.right]}>{count(line.quantity)}</Text>,
            unit: <><Text style={styles.value}>{unit}</Text>{physical}</>, amount: <Text style={[styles.value, styles.right]}>{sum(line.total)}</Text>,
            details: <Text style={styles.value}>{line.details || '—'}</Text> }} /> : <>
            <View style={styles.row}><Text style={[styles.title, styles.flex]}>{line.name}</Text>
              {showCost ? <Text style={styles.value}>{sum(line.total)}</Text> : null}
            </View>
            <Text style={styles.value}>{count(line.quantity)} {unit}</Text>
            {physical}
            {line.details ? <Text style={styles.muted}>{line.details}</Text> : null}
          </>}
          <RecipeParts line={line} showCost={showCost} />
        </View>;
      })}
      {showCost && sourceLines.length > 0 ? table ? <View style={styles.item}><TableRow showCost cells={{ name: <Text style={styles.title} translate>Итого</Text>,
        amount: <Text style={[styles.title, styles.right]}>{sum(savedTotal)}</Text> }} /></View> : <View style={[styles.row, styles.item]}>
        <Text style={[styles.title, styles.flex]} translate>Итого</Text>
        <Text style={styles.title}>{sum(savedTotal)}</Text>
      </View> : null}
    </Card>;
  }
  function update(row: DraftWriteoffLine, next: DraftWriteoffLine) { editor!.setRows((rows) => rows.map((value) => value.sourceLineId === row.sourceLineId ? next : value)); }
  const oldLines = new Map(editor.snapshots.map((line) => [line.sourceLineId, line]));
  const updatedRecipe = editor.lines.some((line) => (line.kind === 'dish' || line.parts.some((part) => part.ingredientId !== line.sourceId))
    && oldLines.has(line.sourceLineId) && oldLines.get(line.sourceLineId)?.recipeSignature !== line.recipeSignature);
  return <Card style={styles.panel}>
    {editor.options.isPending ? <Text style={styles.status} translate>Загрузка продуктов и блюд…</Text> : null}
    {editor.options.isError ? <Problem message="Не удалось загрузить продукты и блюда." action="Повторить загрузку" onPress={() => void editor.options.refetch()} /> : null}
    {editor.packages.isPending && !editor.options.isPending ? <Text style={styles.status} translate>Загрузка фасовок…</Text> : null}
    {editor.packages.isError ? <Problem message="Не удалось загрузить фасовки." action="Повторить загрузку" onPress={() => void editor.packages.refetch()} /> : null}
    {editor.calculating ? <View style={[styles.row, styles.notice]}><ActivityIndicator size="small" color={colors.primary} /><Text style={styles.muted} translate>Расчёт состава…</Text></View> : null}
    {editor.preview.isError ? <Problem message={apiError(editor.preview.error)} action="Обновить расчёт" onPress={editor.refresh} /> : null}
    {updatedRecipe ? <Text style={[styles.status, styles.secondary]} translate>Состав пересчитан на дату списания. Проверьте продукты ниже перед сохранением.</Text> : null}
    {heading}
    {editor.rows.map((row, index) => {
      const selected = choiceId(row);
      const oldLine = oldLines.get(row.sourceLineId);
      const line = editor.lines.find((value) => value.sourceLineId === row.sourceLineId);
      const choices = editor.choices.map((choice) => ({ id: choice.id, name: choice.id === selected && oldLine && sameWriteoffSource(row, oldLine) ? oldLine.name : choice.name,
        group: choice.group, detail: choice.detail, unit: choice.unitLabel }));
      if (row.sourceId && !choices.some((choice) => choice.id === selected) && (oldLine || row.name)) choices.push({ id: selected,
        name: oldLine?.name ?? row.name!, group: row.kind === 'dish' ? 'Блюда' : 'Ингредиенты', detail: undefined, unit: unitLabel(row.unit) });
      const issue = showErrors ? editor.issues.get(row.sourceLineId) : undefined;
      const productError = issue?.product ?? (showErrors && requireRows && !editor.enteredCount && index === 0 ? 'Добавьте хотя бы один продукт.' : undefined);
      // A saved row keeps its package as it was; the directory's current version of it is offered next to it.
      const packages = (editor.packages.data ?? []).filter((pack) => pack.isActive && unitTypeOf(pack.unit) === unitTypeOf(row.unit)
        && !(row.packageSnapshotLineId && row.packageId === pack.id && row.packageName === pack.name && row.packageUnit === pack.unit && row.packageQuantity === pack.quantity));
      const displayPackage = line && row.packageId && line.packageId === row.packageId ? line : row;
      const measure = row.packageId ? `${row.packageSnapshotLineId ? 'saved' : 'pack'}:${row.packageId}` : row.unit;
      const measures = unitsForType(unitTypeOf(row.unit)).map((unit) => ({ value: unit.value as string,
        label: row.kind === 'dish' && unit.value === 'pcs' ? 'порц.' : unit.label, translate: false }));
      for (const pack of packages) {
        const label = pack.id === row.packageId && !row.packageSnapshotLineId ? packageLabel(row.kind, displayPackage)
          : packageLabel(row.kind, { packageName: pack.name, packageQuantity: pack.quantity, packageUnit: pack.unit });
        measures.push({ value: `pack:${pack.id}`, label: label + (row.packageSnapshotLineId && row.packageId === pack.id ? ' · текущая' : ''), translate: false });
      }
      if (row.packageId && !measures.some((unit) => unit.value === measure)) measures.push({ value: measure, label: packageLabel(row.kind, displayPackage), translate: false });
      const amount = recordedAmounts ? recordedAmounts.get(row.sourceLineId) : line?.total;
      const savedParts = recordedAmounts?.has(row.sourceLineId) ? oldLine?.parts : undefined;
      const name = line?.name ?? oldLine?.name ?? row.name;
      const locked = disabled || !row.sourceId;

      const product = <>
        <WarehouseDocumentProductPicker label={`Продукт или блюдо · строка ${index + 1}`} value={row.sourceId ? selected : ''} options={choices}
          disabled={disabled} loading={editor.options.isPending} loadError={editor.options.isError ? 'Не удалось загрузить продукты.' : undefined}
          onRetry={() => void editor.options.refetch()} fallbackName={oldLine?.name ?? row.name} error={productError} onChange={(id) => {
            const choice = editor.choices.find((value) => value.id === id);
            if (choice && id !== selected) update(row, { sourceLineId: row.sourceLineId, kind: choice.kind, sourceId: choice.sourceId, variantId: choice.variantId,
              name: choice.name, unit: choice.unit, quantity: row.imported ? '' : '1', details: row.details, imported: row.imported });
          }} />
        {row.imported ? <Text style={styles.small}>Из файла · {row.imported}</Text> : null}
      </>;
      const quantity = <Field label={table ? undefined : row.packageId ? 'Количество фасовок' : 'Количество'} keyboardType="decimal-pad" value={row.quantity}
        accessibilityLabel={`${row.packageId ? 'Количество фасовок' : 'Количество'} ${name ?? 'продукта'}`} style={table ? styles.tableNumber : undefined}
        editable={!locked} error={issue?.quantity} onChangeText={(value) => update(row, { ...row, quantity: value })} />;
      const unit = <>
        {row.sourceId ? <Select searchable={measures.length > 7} title="Единица или фасовка" value={measure} options={measures} style={table ? styles.tableControl : undefined}
          disabled={locked || editor.packages.isPending} onChange={(value) => {
            if (value === measure) return;
            const pack = value.startsWith('pack:') ? packages.find((entry) => entry.id === value.slice(5)) : undefined;
            if (pack) update(row, changeWriteoffPackage(row, pack));
            else if (!value.includes(':')) update(row, changeWriteoffUnit({ ...row, packageFactor: displayPackage.packageFactor ?? row.packageFactor }, value as UnitCode));
          }} /> : <Text style={[styles.muted, styles.blank]}>—</Text>}
        {row.packageId && line?.physicalQuantity != null ? <Text style={styles.small}>= {count(line.physicalQuantity)} {row.kind === 'dish' && row.unit === 'pcs' ? 'порц.' : unitLabel(row.unit)}</Text> : null}
      </>;
      const details = <Field label={table ? undefined : 'Детали'} accessibilityLabel={`Детали · строка ${index + 1}`} value={row.details ?? ''} maxLength={300}
        style={table ? styles.tableControl : undefined} editable={!locked} onChangeText={(value) => update(row, { ...row, details: value })} />;
      const remove = <FastPressable style={styles.remove} accessibilityRole="button" accessibilityLabel={`Убрать ${name ?? 'строку'}`} disabled={disabled}
        onPress={() => editor.setRows((rows) => rows.length === 1 ? [emptyWriteoffLine()] : rows.filter((value) => value.sourceLineId !== row.sourceLineId))}>
        <Text style={styles.muted}>×</Text>
      </FastPressable>;
      return <View key={row.sourceLineId} style={styles.item}>
        {table ? <TableRow editing showCost={showCost} cells={{ name: product, quantity, unit, amount: <Text style={[styles.value, styles.right]}>{sum(amount)}</Text>, details, remove }} /> : <>
          <View style={styles.row}><View style={styles.flex}>{product}</View>{remove}</View>
          <View style={styles.fields}>
            <View style={styles.flex}>{quantity}</View>
            <View style={styles.flex}><Text style={styles.unitLabel} translate>Ед. / фасовка</Text>{unit}</View>
          </View>
          {row.sourceId && showCost ? <Text style={styles.amount}>Сумма: {sum(amount)}</Text> : null}
          {details}
        </>}
        <RecipeParts key={row.sourceId} line={line} showCost={showCost} recordedParts={recordedAmounts ? savedParts ?? [] : undefined} editing />
      </View>;
    })}
    <View style={styles.tools}>
      <FastPressable accessibilityRole="button" disabled={disabled || editor.rows.length >= 200}
        style={styles.action} onPress={() => editor.setRows((rows) => [...rows, emptyWriteoffLine()])}>
        <Text style={styles.link} translate>+ Добавить</Text>
      </FastPressable>
      {editor.enteredCount > 0 && <FastPressable accessibilityRole="button" disabled={disabled || editor.calculating || !!editor.firstError}
        style={styles.action} onPress={editor.refresh}><Text style={styles.muted} translate>Обновить расчёт</Text></FastPressable>}
    </View>
  </Card>;
}

type LineCells = Partial<Record<'name' | 'quantity' | 'unit' | 'amount' | 'details' | 'remove', ReactNode>>;

/** The PWA table's columns: name, 112, 130, 105 (with costs), 26%, 40 (while editing). */
function TableRow({ cells, showCost, editing = false, header = false }: { cells: LineCells; showCost: boolean; editing?: boolean; header?: boolean }) {
  return <View style={[styles.tableRow, header && styles.tableHead]}>
    <View style={styles.flex}>{cells.name}</View>
    <View style={styles.quantityCell}>{cells.quantity}</View>
    <View style={styles.unitCell}>{cells.unit}</View>
    {showCost ? <View style={styles.amountCell}>{cells.amount}</View> : null}
    <View style={styles.detailsCell}>{cells.details}</View>
    {editing ? <View style={styles.removeCell}>{cells.remove}</View> : null}
  </View>;
}

function HeadCell({ label, right = false }: { label: string; right?: boolean }) {
  return <Text style={[styles.head, right && styles.right]} translate>{label}</Text>;
}

function Problem({ message, action, onPress }: { message: string; action: string; onPress: () => void }) {
  return <View style={[styles.row, styles.notice, styles.wrap]}>
    <Text style={styles.error} accessibilityRole="alert" translate>{message}</Text>
    <FastPressable accessibilityRole="button" onPress={onPress}><Text style={styles.link} translate>{action}</Text></FastPressable>
  </View>;
}

function RecipeParts({ line, showCost, recordedParts, editing = false }: {
  line?: WriteoffSourceLine; showCost: boolean; recordedParts?: WriteoffSourceLine['parts']; editing?: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  if (!line || !line.parts.length || !(line.kind === 'dish' || line.parts.some((part) => part.ingredientId !== line.sourceId))) return null;
  return <>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.action} onPress={() => setExpanded(!expanded)}>
      <Text style={styles.link}>{expanded ? 'Скрыть состав' : 'Состав'} · {line.parts.length}</Text>
    </FastPressable>
    {expanded && <View style={styles.recipe}>
      <Text style={styles.caption} translate>{editing ? 'Будет списано со склада' : 'Состав списания'}</Text>
      {line.parts.map((part, index) => {
        const amount = recordedParts ? recordedParts.find(({ ingredientId }) => ingredientId === part.ingredientId)?.total : part.total;
        return <View key={`${part.ingredientId}:${index}`} style={styles.row}>
          <Text style={[styles.muted, styles.flex]}>{part.name}</Text>
          <Text style={styles.muted}>{count(part.quantity)} {part.unit}</Text>
          {showCost ? <Text style={[styles.muted, styles.partAmount]}>{sum(amount)}</Text> : null}
        </View>;
      })}
    </View>}
  </>;
}

const styles = StyleSheet.create({
  panel: { padding: 0, overflow: 'hidden' },
  item: { padding: 12, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wrap: { flexWrap: 'wrap', columnGap: 6 },
  fields: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  tableRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  tableHead: { padding: 12 },
  head: { color: colors.textMuted, fontSize: 13 },
  quantityCell: { width: 112 },
  unitCell: { width: 130 },
  amountCell: { width: 105 },
  detailsCell: { width: '24%' },
  removeCell: { width: 32 },
  tableControl: { height: 40 },
  tableNumber: { height: 40, textAlign: 'right' },
  blank: { paddingVertical: 10 },
  flex: { flex: 1, minWidth: 0 },
  title: { fontWeight: '600', color: colors.textPrimary },
  value: { color: colors.textPrimary, fontSize: 14, paddingVertical: 2 },
  right: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  muted: { color: colors.textMuted, fontSize: 13 },
  small: { marginTop: 4, color: colors.textMuted, fontSize: 12 },
  secondary: { color: colors.textSecondary },
  caption: { color: colors.textSecondary, fontSize: 12, marginBottom: 4 },
  unitLabel: { color: colors.textMuted, fontSize: 13, marginBottom: 6 },
  amount: { color: colors.textPrimary, textAlign: 'right', fontSize: 13 },
  partAmount: { minWidth: 84, textAlign: 'right' },
  error: { color: colors.danger, fontSize: 14 },
  notice: { paddingHorizontal: 12, paddingTop: 12 },
  status: { paddingHorizontal: 12, paddingTop: 12, color: colors.textMuted, fontSize: 14 },
  link: { color: colors.primary, fontSize: 14 },
  remove: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 4 },
  action: { minHeight: 34, justifyContent: 'center', alignSelf: 'flex-start' },
  recipe: { padding: 8, borderRadius: 8, backgroundColor: colors.background, gap: 4 },
});
