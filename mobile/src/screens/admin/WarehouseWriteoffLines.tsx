import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { Text } from '@/components/typography';
import { Button, Card, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import {
  useWriteoffOptions, useWriteoffPreview, type StockDocument, type WriteoffFileLine, type WriteoffSourceInput, type WriteoffSourceLine,
} from '@/services/api/stockDocuments';
import { useWarehousePackages } from '@/services/api/warehouse';
import { unitLabel, unitTypeOf, unitsForType } from '@/services/api/warehouseUnits';
import {
  changeWriteoffPackage, changeWriteoffUnit, emptyWriteoffLine, importWriteoffRows, sameWriteoffSource, writeoffDraftLines, writeoffFormKey,
  writeoffLineInput, writeoffLineIssues, writeoffPreviewPlan, type DraftWriteoffLine,
} from '@/utils/warehouseWriteoffForm';
import { WarehouseDocumentProductPicker } from './WarehouseDocumentProductPicker';
import { colors, spacing } from '@/theme';
import { money } from '@/utils/format';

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
  if (!editor) {
    const savedTotal = total !== undefined ? total : sourceLines.some((line) => line.total == null) ? null : sourceLines.reduce((sum, line) => sum + (line.total ?? 0), 0);
    return <Card style={styles.panel}>{sourceLines.map((line) => <View key={line.sourceLineId} style={styles.item}>
      <View style={styles.row}><Text style={[styles.title, styles.flex]}>{line.name}</Text>
        <Text>{line.quantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} {line.packageName ?? (line.kind === 'dish' && line.unitCode === 'pcs' ? 'порц.' : line.unit)}</Text>
        {showCost ? <Text>{line.total == null ? '—' : money(line.total)}</Text> : null}
      </View>
      {line.packageName ? <Text style={styles.muted}>1 {line.packageName} = {line.packageQuantity} {line.packageUnit ? unitLabel(line.packageUnit) : line.unit}</Text> : null}
      <Text style={styles.muted}>{line.details || '—'}</Text>
      <RecipeParts line={line} showCost={showCost} />
    </View>)}
    {showCost && sourceLines.length > 0 ? <View style={[styles.row, styles.item]}>
      <Text style={[styles.title, styles.flex]} translate>Итого</Text>
      <Text style={styles.title}>{savedTotal == null ? '—' : money(savedTotal)}</Text>
    </View> : null}
    </Card>;
  }
  function update(row: DraftWriteoffLine, next: DraftWriteoffLine) { editor!.setRows((rows) => rows.map((value) => value.sourceLineId === row.sourceLineId ? next : value)); }
  const oldLines = new Map(editor.snapshots.map((line) => [line.sourceLineId, line]));
  const updatedRecipe = editor.lines.some((line) => (line.kind === 'dish' || line.parts.some((part) => part.ingredientId !== line.sourceId))
    && oldLines.has(line.sourceLineId) && oldLines.get(line.sourceLineId)?.recipeSignature !== line.recipeSignature);
  return <Card style={styles.panel}>
    <Text style={styles.heading} translate>Наименование</Text>
    {editor.options.isPending ? <Text style={styles.loading} translate>Загрузка продуктов и блюд…</Text> : null}
    {editor.packages.isPending && !editor.options.isPending ? <Text style={styles.loading} translate>Загрузка фасовок…</Text> : null}
    {updatedRecipe ? <Text style={[styles.loading, styles.secondary]} translate>Состав пересчитан на дату списания. Проверьте продукты ниже перед сохранением.</Text> : null}
    {editor.rows.map((row, index) => {
      const packages = (editor.packages.data ?? []).filter((pack) => pack.isActive && unitTypeOf(pack.unit) === unitTypeOf(row.unit));
      const selected = choiceId(row);
      const oldLine = oldLines.get(row.sourceLineId);
      const choices = editor.choices.map((choice) => ({ id: choice.id, name: choice.id === selected && oldLine && sameWriteoffSource(row, oldLine) ? oldLine.name : choice.name,
        group: choice.group, detail: choice.detail, unit: choice.unitLabel }));
      if (row.sourceId && !choices.some((choice) => choice.id === selected) && (oldLine || row.name)) choices.push({ id: selected,
        name: oldLine?.name ?? row.name!, group: row.kind === 'dish' ? 'Блюда' : 'Ингредиенты', detail: undefined, unit: unitLabel(row.unit) });
      const issue = showErrors ? editor.issues.get(row.sourceLineId) : undefined;
      const productError = issue?.product ?? (showErrors && requireRows && !editor.enteredCount && index === 0 ? 'Добавьте хотя бы один продукт.' : undefined);
      const measures = unitsForType(unitTypeOf(row.unit)).map((unit) => ({ value: unit.value as string,
        label: row.kind === 'dish' && unit.value === 'pcs' ? 'порц.' : unit.label, translate: false }));
      packages.forEach((pack) => measures.push({ value: `pack:${pack.id}`, label: `${pack.name} · ${pack.quantity} ${unitLabel(pack.unit)}`, translate: false }));
      if (row.packageId && !measures.some((unit) => unit.value === `pack:${row.packageId}`)) measures.push({ value: `pack:${row.packageId}`, label: `${row.packageName ?? 'Сохранённая фасовка'} · ${row.packageQuantity ?? ''} ${row.packageUnit ? unitLabel(row.packageUnit) : ''}`, translate: false });
      const line = editor.lines.find((value) => value.sourceLineId === row.sourceLineId);
      const amount = recordedAmounts ? recordedAmounts.get(row.sourceLineId) : line?.total;
      const savedParts = recordedAmounts?.has(row.sourceLineId) ? oldLines.get(row.sourceLineId)?.parts : undefined;
      return <View key={row.sourceLineId} style={styles.item}>
        <View style={styles.row}>
        <View style={styles.flex}>
        <WarehouseDocumentProductPicker label={`Продукт или блюдо · строка ${index + 1}`} value={row.sourceId ? selected : ''} options={choices}
          disabled={disabled} loading={editor.options.isPending} loadError={editor.options.isError ? 'Не удалось загрузить продукты.' : undefined}
          onRetry={() => void editor.options.refetch()} fallbackName={oldLine?.name ?? row.name} error={productError} onChange={(id) => {
            const choice = editor.choices.find((value) => value.id === id);
            if (choice && id !== selected) update(row, { sourceLineId: row.sourceLineId, kind: choice.kind, sourceId: choice.sourceId, variantId: choice.variantId,
              name: choice.name, unit: choice.unit, quantity: row.imported ? '' : '1', details: row.details, imported: row.imported });
          }} />
        {row.imported ? <Text style={styles.muted}>Из файла · {row.imported}</Text> : null}
        </View>
        <FastPressable style={styles.remove} accessibilityRole="button" accessibilityLabel={`Убрать ${line?.name ?? row.name ?? 'строку'}`} disabled={disabled}
          onPress={() => editor.setRows((rows) => rows.length === 1 ? [emptyWriteoffLine()] : rows.filter((value) => value.sourceLineId !== row.sourceLineId))}>
          <Text style={styles.muted}>×</Text>
        </FastPressable>
        </View>
        <View style={styles.row}><View style={styles.flex}><Field label={row.packageId ? 'Количество фасовок' : 'Количество'} keyboardType="decimal-pad" value={row.quantity} editable={!disabled && !!row.sourceId} error={issue?.quantity} onChangeText={(quantity) => update(row, { ...row, quantity })} /></View>
          <View style={styles.flex}><Text style={styles.unitLabel} translate>Ед. / фасовка</Text><Select searchable={packages.length > 5} title="Единица или фасовка" value={row.packageId ? `pack:${row.packageId}` : row.unit} options={measures} disabled={disabled || !row.sourceId || editor.packages.isPending} onChange={(unit) => {
            if (unit.startsWith('pack:')) { const pack = packages.find((value) => value.id === unit.slice(5)); if (pack && pack.id !== row.packageId) update(row, changeWriteoffPackage(row, pack)); }
            else update(row, changeWriteoffUnit(row, unit as DraftWriteoffLine['unit']));
          }} />
          {row.packageId && line?.physicalQuantity != null ? <Text style={styles.muted}>= {line.physicalQuantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} {unitLabel(row.unit)}</Text> : null}
          </View></View>
        {row.sourceId && showCost ? <Text style={styles.amount}>Сумма: {amount == null ? '—' : money(amount)}</Text> : null}
        <Field label="Детали" accessibilityLabel={`Детали · строка ${index + 1}`} value={row.details ?? ''} maxLength={300} editable={!disabled && !!row.sourceId}
          onChangeText={(details) => update(row, { ...row, details })} />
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
    {editor.calculating ? <View style={[styles.row, styles.loading]}><ActivityIndicator color={colors.primary} /><Text style={styles.muted} translate>Расчёт состава…</Text></View> : null}
    {editor.preview.isError ? <View style={styles.loading}>
      <Text style={styles.error} accessibilityRole="alert">{apiError(editor.preview.error)}</Text>
      <FastPressable accessibilityRole="button" style={styles.action} onPress={editor.refresh}><Text style={styles.link} translate>Обновить расчёт</Text></FastPressable>
    </View> : null}
    {editor.options.isError || editor.packages.isError ? <View style={styles.loading}>
      <Text style={styles.error} accessibilityRole="alert">{editor.options.isError ? 'Не удалось загрузить продукты и блюда.' : 'Не удалось загрузить фасовки.'}</Text>
      <Button title="Повторить загрузку" variant="secondary" size="md" onPress={() => { void editor.options.refetch(); void editor.packages.refetch(); }} />
    </View> : null}
  </Card>;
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
          <Text style={styles.muted}>{part.quantity.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} {part.unit}</Text>
          {showCost ? <Text style={styles.muted}>{amount == null ? '—' : money(amount)}</Text> : null}
        </View>;
      })}
    </View>}
  </>;
}

const styles = StyleSheet.create({
  panel: { padding: 0, overflow: 'hidden' },
  item: { padding: 12, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  heading: { padding: 12, fontSize: 13, color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  title: { fontWeight: '600', color: colors.textPrimary },
  muted: { color: colors.textMuted, fontSize: 13 },
  secondary: { color: colors.textSecondary, fontSize: 13 },
  caption: { color: colors.textSecondary, fontSize: 12, marginBottom: 4 },
  unitLabel: { color: colors.textMuted, fontSize: 13, marginBottom: 6 },
  amount: { color: colors.textPrimary, textAlign: 'right', fontSize: 13 },
  error: { color: colors.danger, fontSize: 13 },
  loading: { padding: 12, color: colors.textMuted },
  link: { color: colors.primary, fontSize: 14 },
  remove: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  action: { minHeight: 34, justifyContent: 'center', alignSelf: 'flex-start' },
  recipe: { padding: 8, borderRadius: 8, backgroundColor: colors.background, gap: 4 },
});
