// Port of PWA features/admin/pages/ai/AiFields.tsx: the composition, the output and the cost line shared by the cards of the assistant.
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Select, type SelectOption } from '@/components/Select';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing, useThemeColor } from '@/theme';
import { aiNumber, ALL_UNITS, UNIT_LABEL, UNITS_BY_TYPE, unitTypeOf } from '@/utils/eduAi';
import type { AiUnit, CompositionRow, IngredientOption, PreviewRow } from '@/services/api/ai';
import { AiInput, aiStyles, AiTable, Marks, NumberField, Summary, SummaryItem, SummarySmall, Tag, TextButton, type AiColumn, type AiTableRow } from './aiUi';

function CloseIcon({ size = 18 }: { size?: number }) {
  const mapColor = useThemeColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={mapColor(colors.textMuted)} strokeWidth={2} strokeLinecap="round">
    <Path d="M6 6l12 12M18 6 6 18" />
  </Svg>;
}

/** .ai-icon-btn: a 36px icon action. */
export function IconButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}><CloseIcon /></FastPressable>;
}

export function unitOptions(units: AiUnit[], t: (value: string) => string): SelectOption<string>[] {
  return units.map((code) => ({ value: code, label: t(UNIT_LABEL[code]), translate: false }));
}

/** Состав: ингредиент, брутто, нетто, себестоимость строки. У техкарты — отметки «добавлено / было …». */
export function Composition({ items, rows, ingredients, costsVisible, readOnly, onChange }: {
  items: CompositionRow[]; rows: PreviewRow[]; ingredients: IngredientOption[]; costsVisible: boolean; readOnly: boolean;
  onChange: (items: CompositionRow[]) => void;
}) {
  const t = useT();
  const byKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
  const byId = useMemo(() => new Map(ingredients.map((item) => [item.id, item])), [ingredients]);
  const options = useMemo<SelectOption<string>[]>(() => ingredients.map((item) => ({ value: item.id, label: `${item.name}, ${item.unitLabel}`, translate: false })), [ingredients]);
  const removed = rows.filter((row) => row.change === 'removed');
  const patch = (key: string, change: Partial<CompositionRow>) => onChange(items.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const pick = (key: string, id: string) => {
    const item = byId.get(id);
    if (!item) return;
    const row = items.find((entry) => entry.key === key);
    // Единица строки остаётся, если она подходит к выбранному ингредиенту.
    const unit = row && unitTypeOf(row.unit) === item.unitType ? row.unit : UNITS_BY_TYPE[item.unitType][0];
    patch(key, { ingredientId: item.id, name: item.name, isNew: false, unit });
  };
  const add = (id: string) => {
    const item = byId.get(id);
    if (!item) return;
    onChange([...items, { key: `new:${Date.now()}`, ingredientId: item.id, name: item.name, isNew: false, gross: 0, net: null, unit: UNITS_BY_TYPE[item.unitType][0] }]);
  };
  const columns: AiColumn[] = [
    { key: 'name', label: t('Ингредиент'), width: readOnly ? 180 : 220, grow: true },
    { key: 'gross', label: t('Брутто'), width: readOnly ? 100 : 192, numeric: true },
    { key: 'net', label: t('Нетто'), width: readOnly ? 100 : 108, numeric: true },
    ...(costsVisible ? [{ key: 'cost', label: t('Себестоимость'), width: 120, numeric: true }] : []),
    ...(!readOnly ? [{ key: 'act', width: 48 }] : []),
  ];
  const tableRows: AiTableRow[] = [
    ...items.map((row): AiTableRow => {
      const view = byKey.get(row.key);
      const item = row.ingredientId ? byId.get(row.ingredientId) : undefined;
      const units = item ? UNITS_BY_TYPE[item.unitType] : row.isNew ? ALL_UNITS : UNITS_BY_TYPE[unitTypeOf(row.unit)];
      return {
        key: row.key,
        tone: view?.change === 'added' ? 'added' : view?.change === 'changed' ? 'changed' : undefined,
        cells: {
          name: <View>
            {readOnly ? <Text style={aiStyles.cellName}>{row.name}</Text> : row.isNew ? (
              <View style={aiStyles.stack}>
                <AiInput value={row.name} label={t('Название нового ингредиента')} onChange={(name) => patch(row.key, { name })} />
                <Select value="" onChange={(id) => pick(row.key, id)} options={options} searchable placeholder={t('или выберите со склада')}
                  title={t('Выбрать ингредиент со склада')} style={aiStyles.select} />
              </View>
            ) : (
              <Select value={row.ingredientId ?? ''} onChange={(id) => pick(row.key, id)} searchable title={t('Ингредиент')} placeholder={row.name}
                style={aiStyles.select} options={item ? options : [{ value: row.ingredientId ?? '', label: row.name, translate: false }, ...options]} />
            )}
            <Marks>
              {row.isNew && <Tag tone="warn">{t('Новая карточка')}</Tag>}
              {view?.change === 'added' && <Tag tone="ok">{t('Добавлено')}</Tag>}
              {view?.change === 'changed' && view.before && <Tag tone="warn">{t('Было')}: {aiNumber(view.before.gross, 3)} {view.before.unitLabel}</Tag>}
              {view?.estimated && <Tag tone="warn">{t('Проверьте норму')}</Tag>}
              {view?.problem && <Tag tone="bad">{t(view.problem)}</Tag>}
            </Marks>
          </View>,
          gross: readOnly ? `${aiNumber(row.gross, 3)} ${UNIT_LABEL[row.unit]}` : (
            <View style={aiStyles.amount}>
              <NumberField value={row.gross || null} label={t('Брутто')} invalid={!(row.gross > 0)} onChange={(gross) => patch(row.key, { gross: gross ?? 0 })} />
              <Select value={row.unit} onChange={(unit) => patch(row.key, { unit: unit as AiUnit })} title={t('Единица')} style={aiStyles.unit}
                options={unitOptions(units, t)} />
            </View>
          ),
          net: readOnly ? (view?.net != null ? `${aiNumber(view.net, 3)} ${UNIT_LABEL[row.unit]}` : '—')
            : <NumberField value={row.net} label={t('Нетто')} onChange={(net) => patch(row.key, { net })}
              placeholder={view?.net != null ? String(view.net).replace('.', ',') : row.gross != null ? String(row.gross).replace('.', ',') : t('авто')} />,
          cost: <Text style={[aiStyles.cellMuted, !readOnly && aiStyles.cellCost, { textAlign: 'right' }]}>{view?.lineCost != null ? aiNumber(view.lineCost) : '—'}</Text>,
          act: <IconButton label={`${t('Убрать')}: ${row.name}`} onPress={() => onChange(items.filter((entry) => entry.key !== row.key))} />,
        },
      };
    }),
    ...removed.map((row): AiTableRow => ({
      key: row.key,
      tone: 'removed',
      cells: {
        name: <View>
          <Text style={[aiStyles.cellName, aiStyles.removedName]}>{row.name}</Text>
          <Marks><Tag tone="bad">{t('Убрано')}</Tag></Marks>
        </View>,
        gross: row.before ? `${aiNumber(row.before.gross, 3)} ${row.before.unitLabel}` : '',
        act: <TextButton title="Вернуть" onPress={() => row.before && onChange([...items, { key: row.key, ingredientId: row.ingredientId, name: row.name, isNew: false,
          gross: row.before.gross, net: row.before.net, unit: row.before.unit }])} />,
      },
    })),
  ];
  return <View>
    <AiTable columns={!readOnly && removed.length ? columns.map((column) => column.key === 'act' ? { ...column, width: 72 } : column) : columns}
      rows={tableRows} empty={t('Состав пуст')} />
    {!readOnly && <View style={styles.addRow}>
      <Select value="" onChange={add} options={options} searchable placeholder={t('Добавить ингредиент')} title={t('Добавить ингредиент')} style={aiStyles.select} />
    </View>}
  </View>;
}

export function Output({ quantity, unit, readOnly, onChange }: {
  quantity: number | null; unit: AiUnit | null; readOnly: boolean; onChange: (change: { outputQuantity?: number | null; outputUnit?: AiUnit | null }) => void;
}) {
  const t = useT();
  if (readOnly) return <Text style={aiStyles.cellName}>{quantity ? `${aiNumber(quantity, 3)} ${unit ? t(UNIT_LABEL[unit]) : ''}` : '—'}</Text>;
  return <View style={aiStyles.amount}>
    <NumberField value={quantity} label={t('Выход')} placeholder={t('авто')}
      onChange={(outputQuantity) => onChange({ outputQuantity, ...(outputQuantity != null && !unit ? { outputUnit: 'g' as AiUnit } : {}) })} />
    <Select value={unit ?? 'g'} onChange={(next) => onChange({ outputUnit: next as AiUnit })} title={t('Единица выхода')} style={aiStyles.unit}
      options={unitOptions(ALL_UNITS, t)} />
  </View>;
}

export function CostLine({ preview, price, before }: { preview: { foodCost: number | null; foodCostPercent?: number | null; costsVisible: boolean }; price: number | null;
  before?: { foodCost: number | null; foodCostPercent: number | null } }) {
  const t = useT();
  if (!preview.costsVisible) return null;
  return <Summary>
    {price != null && <SummaryItem label={t('Цена продажи')} value={`${aiNumber(price)} ${t('сом')}`} />}
    <SummaryItem label={t('Расчётная себестоимость')} value={preview.foodCost != null ? `${aiNumber(preview.foodCost)} ${t('сом')}` : '—'}
      extra={before?.foodCost != null && before.foodCost !== preview.foodCost ? <SummarySmall>{t('было')} {aiNumber(before.foodCost)}</SummarySmall> : null} />
    {preview.foodCostPercent !== undefined && <SummaryItem label={t('Фудкост')}
      value={preview.foodCostPercent != null ? `${aiNumber(preview.foodCostPercent, 1)}%` : '—'}
      extra={before?.foodCostPercent != null && before.foodCostPercent !== preview.foodCostPercent
        ? <SummarySmall>{t('было')} {aiNumber(before.foodCostPercent, 1)}%</SummarySmall> : null} />}
  </Summary>;
}

const styles = StyleSheet.create({
  addRow: { maxWidth: 320, marginTop: spacing.sm },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, alignSelf: 'flex-end' },
});
