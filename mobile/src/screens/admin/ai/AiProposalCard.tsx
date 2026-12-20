// Port of PWA features/admin/pages/ai/AiProposalCard.tsx: the preview of a change prepared by EDU AI.
import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { DateField } from '@/components/DateField';
import { FormCheckbox } from '@/components/FormCheckbox';
import { AnchoredSelectScope, Select, type SelectOption } from '@/components/Select';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, radius, spacing, useThemeColor, useThemeMode } from '@/theme';
import { aiNumber, ALL_UNITS, UNIT_LABEL, UNITS_BY_TYPE, unitTypeOf } from '@/utils/eduAi';
import {
  useAiIngredientOptions, useAiProposalMutations,
  type ActionField, type ActionPayload, type ActionPreview, type ActionValue, type AiProposal, type AiUnit, type CompositionRow, type IngredientOption,
  type InvoicePayload, type InvoicePreview, type InvoiceRow, type MenuItemPayload, type MenuItemPreview, type PreviewRow, type RecipeChangePayload,
  type RecipeChangePreview, type StockItemPayload, type StockItemPreview,
} from '@/services/api/ai';
import {
  AiButton, AiInput, AiLinkButton, AiLinkContext, aiStyles, AiTable, Field, Marks, Note, NumberField, Subtitle, Summary, SummaryItem, SummarySmall,
  Tag, TextButton, type AiColumn, type AiTableRow,
} from './aiUi';

const KIND_LABEL: Record<AiProposal['kind'], string> = { menu_item: 'Новая позиция меню', recipe_change: 'Изменение техкарты', stock_item: 'Новая карточка склада', invoice: 'Накладная', action: 'Действие' };
const STOCK_KIND: Record<StockItemPayload['kind'], string> = { ingredient: 'Ингредиент', package: 'Фасовка', packaging: 'Упаковка', preparation: 'Полуфабрикат' };

function CloseIcon({ size = 18 }: { size?: number }) {
  const mapColor = useThemeColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={mapColor(colors.textMuted)} strokeWidth={2} strokeLinecap="round">
    <Path d="M6 6l12 12M18 6 6 18" />
  </Svg>;
}

/** .ai-icon-btn: a 36px icon action. */
function IconButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}><CloseIcon /></FastPressable>;
}

function unitOptions(units: AiUnit[], t: (value: string) => string): SelectOption<string>[] {
  return units.map((code) => ({ value: code, label: t(UNIT_LABEL[code]), translate: false }));
}

/** Состав: ингредиент, брутто, нетто, себестоимость строки. У техкарты — отметки «добавлено / было …». */
function Composition({ items, rows, ingredients, costsVisible, readOnly, onChange }: {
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

function Output({ quantity, unit, readOnly, onChange }: {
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

function CostLine({ preview, price, before }: { preview: { foodCost: number | null; foodCostPercent?: number | null; costsVisible: boolean }; price: number | null;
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

function Instructions({ value, readOnly, onChange }: { value: string; readOnly: boolean; onChange: (value: string) => void }) {
  const t = useT();
  return <>
    <Subtitle>{t('Технология приготовления')}</Subtitle>
    {readOnly ? <Text style={aiStyles.textBlock}>{value || '—'}</Text>
      : <AiInput multiline value={value} label={t('Технология приготовления')} onChange={onChange} />}
  </>;
}

function MenuItemBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: MenuItemPayload; preview: MenuItemPreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: MenuItemPayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<MenuItemPayload>) => edit({ ...payload, ...change });
  return <>
    <View style={styles.fields}>
      <Field label={t('Название')}>{readOnly ? payload.name : <AiInput value={payload.name} label={t('Название')} onChange={(name) => set({ name })} />}</Field>
      <Field label={t('Категория')}>
        {readOnly ? preview.categoryName ?? '—' : (
          <Select value={payload.categoryId ?? ''} onChange={(categoryId) => set({ categoryId })} searchable title={t('Категория')} placeholder={t('Выберите категорию')}
            style={aiStyles.select} options={preview.options.categories.map((category) => ({ value: category.id, label: category.name, translate: false }))} />
        )}
      </Field>
      <Field label={t('Цена продажи')}>
        {readOnly ? `${aiNumber(payload.price)} ${t('сом')}`
          : <NumberField value={payload.price} label={t('Цена продажи')} unit={t('сом')} invalid={payload.price == null} onChange={(price) => set({ price })} />}
      </Field>
      {payload.kind === 'dish' && <Field label={t('Выход порции')}><Output quantity={payload.outputQuantity} unit={payload.outputUnit} readOnly={readOnly} onChange={set} /></Field>}
    </View>
    {payload.kind === 'dish' && <>
      <Subtitle>{t('Состав')}</Subtitle>
      <Composition items={payload.items} rows={preview.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={readOnly} onChange={(items) => set({ items })} />
      <CostLine preview={preview} price={payload.price} />
      <Instructions value={payload.instructions} readOnly={readOnly} onChange={(instructions) => set({ instructions })} />
    </>}
  </>;
}

function RecipeChangeBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: RecipeChangePayload; preview: RecipeChangePreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: RecipeChangePayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<RecipeChangePayload>) => edit({ ...payload, ...change });
  return <>
    <Subtitle>{t('Состав')}</Subtitle>
    <Composition items={payload.items} rows={preview.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={readOnly} onChange={(items) => set({ items })} />
    <View style={styles.fields}>
      <Field label={t('Выход порции')}>
        {payload.outputQuantity != null || !readOnly
          ? <Output quantity={payload.outputQuantity} unit={payload.outputUnit} readOnly={readOnly} onChange={set} />
          : <Text style={aiStyles.cellName}>{preview.output ? `${aiNumber(preview.output.amount, 3)} ${t(preview.output.unit)}` : '—'}</Text>}
      </Field>
    </View>
    <CostLine preview={preview} price={preview.price} before={preview.before} />
    {payload.instructions != null && <Instructions value={payload.instructions} readOnly={readOnly} onChange={(instructions) => set({ instructions })} />}
  </>;
}

function StockItemBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: StockItemPayload; preview: StockItemPreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: StockItemPayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<StockItemPayload>) => edit({ ...payload, ...change });
  return <>
    <View style={styles.fields}>
      <Field label={t('Тип')}>{t(STOCK_KIND[payload.kind])}</Field>
      <Field label={t('Название')}>{readOnly ? payload.name : <AiInput value={payload.name} label={t('Название')} onChange={(name) => set({ name })} />}</Field>
      {payload.kind === 'package' ? (
        <Field label={t('В одной фасовке')}>
          {readOnly ? `${aiNumber(payload.packageQuantity, 3)} ${t(UNIT_LABEL[payload.unit])}` : (
            <View style={aiStyles.amount}>
              <NumberField value={payload.packageQuantity} label={t('В одной фасовке')} invalid={!(payload.packageQuantity && payload.packageQuantity > 0)}
                onChange={(packageQuantity) => set({ packageQuantity })} />
              <Select value={payload.unit} onChange={(unit) => set({ unit: unit as AiUnit })} title={t('Единица')} style={aiStyles.unit} options={unitOptions(ALL_UNITS, t)} />
            </View>
          )}
        </Field>
      ) : payload.kind === 'packaging' ? <>
        <Field label={t('Единица учёта')}>{t('шт')}</Field>
        <Field label={t('Цена для гостя')}>
          {readOnly ? (payload.chargePrice ? `${aiNumber(payload.chargePrice)} ${t('сом')}` : t('Бесплатная'))
            : <NumberField value={payload.chargePrice ?? null} label={t('Цена для гостя')} unit={t('сом')} placeholder={t('бесплатно')} onChange={(chargePrice) => set({ chargePrice })} />}
        </Field>
      </> : <>
        <Field label={t('Единица учёта')}>
          {readOnly ? t(preview.unitLabel) : <Select value={payload.unit} onChange={(unit) => set({ unit: unit as AiUnit })} title={t('Единица учёта')}
            style={aiStyles.unitWide} options={unitOptions(ALL_UNITS, t)} />}
        </Field>
        <Field label={t('Категория')}>{readOnly ? payload.category || '—' : <AiInput value={payload.category} label={t('Категория')} onChange={(category) => set({ category })} />}</Field>
      </>}
      {payload.kind === 'preparation' && <Field label={t('Выход')}><Output quantity={payload.outputQuantity} unit={payload.outputUnit} readOnly={readOnly} onChange={set} /></Field>}
    </View>
    {payload.kind === 'preparation' && <>
      <Subtitle>{t('Состав')}</Subtitle>
      <Composition items={payload.items} rows={preview.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={readOnly} onChange={(items) => set({ items })} />
      <CostLine preview={preview} price={null} />
      <Instructions value={payload.instructions} readOnly={readOnly} onChange={(instructions) => set({ instructions })} />
    </>}
  </>;
}

/** Форма действия: поля и подписи собирает сервер, здесь они только рисуются. */
function ActionBody({ payload, preview, readOnly, edit }: { payload: ActionPayload; preview: ActionPreview; readOnly: boolean; edit: (payload: ActionPayload) => void }) {
  const t = useT();
  const set = (key: string, value: ActionValue) => edit({ ...payload, values: { ...payload.values, [key]: value } });
  const shown = (field: ActionField, value: ActionValue) => {
    if (field.type === 'static') return field.text ?? '—';
    if (field.type === 'toggle') return t(value ? 'Да' : 'Нет');
    if (field.type === 'select') return field.options?.find((option) => option.value === value)?.label ?? '—';
    if (value == null || value === '') return '—';
    if (field.type === 'date' && typeof value === 'string') return value.split('-').reverse().join('.');
    if (field.type === 'number') return `${aiNumber(value as number, 3)}${field.unit ? ` ${t(field.unit)}` : ''}`;
    return String(value);
  };
  return <View style={styles.fields}>
    {preview.fields.map((field) => {
      const value = payload.values[field.key] ?? null;
      const label = t(field.label);
      let control: ReactNode;
      if (readOnly || field.type === 'static') control = <Text style={field.type === 'textarea' ? aiStyles.textBlock : aiStyles.cellName}>{shown(field, value)}</Text>;
      else if (field.type === 'number') {
        control = <NumberField value={typeof value === 'number' ? value : null} label={label} unit={field.unit ? t(field.unit) : undefined} onChange={(next) => set(field.key, next)} />;
      } else if (field.type === 'select') {
        control = <Select value={typeof value === 'string' ? value : ''} onChange={(next) => set(field.key, next || null)} searchable={(field.options?.length ?? 0) > 8}
          title={label} placeholder={t('Выберите')} style={aiStyles.select}
          options={(field.options ?? []).map((option) => ({ value: option.value, label: t(option.label), translate: false }))} />;
      } else if (field.type === 'date') {
        control = <DateField value={typeof value === 'string' ? value : ''} onChangeText={(next) => set(field.key, next || null)} accessibilityLabel={label} />;
      } else if (field.type === 'toggle') {
        control = <FormCheckbox checked={value === true} onChange={(checked) => set(field.key, checked)} accessibilityLabel={label}>
          <Text style={aiStyles.cellName}>{t(value ? 'Да' : 'Нет')}</Text>
        </FormCheckbox>;
      } else if (field.type === 'textarea') {
        control = <AiInput multiline short value={typeof value === 'string' ? value : ''} label={label} onChange={(next) => set(field.key, next)} />;
      } else control = <AiInput value={typeof value === 'string' ? value : ''} label={label} onChange={(next) => set(field.key, next)} />;
      return <Field key={field.key} label={label}>
        {control}
        {field.was !== undefined && <Text style={aiStyles.fieldWas}>{t('было')}: {t(field.was)}</Text>}
        {field.hint && !readOnly ? <Text style={aiStyles.hint}>{t(field.hint)}</Text> : null}
      </Field>;
    })}
  </View>;
}

/** A select whose value the user still has to fix (PWA aria-invalid). */
const SELECT_INVALID = { ...aiStyles.select, borderColor: colors.danger };

const REVIEW_FIELD: Record<InvoiceRow['review'][number]['field'], string> = { name: 'Название', quantity: 'Количество', unit: 'Единица', price: 'Цена', total: 'Сумма', match: 'Товар' };

function InvoiceBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: InvoicePayload; preview: InvoicePreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: InvoicePayload) => void;
}) {
  const t = useT();
  const openLink = React.useContext(AiLinkContext);
  const dark = useThemeMode() === 'dark';
  const set = (change: Partial<InvoicePayload>) => edit({ ...payload, ...change });
  const patch = (key: string, change: Partial<InvoiceRow>) => set({ rows: payload.rows.map((row) => (row.key === key ? { ...row, ...change } : row)) });
  const byKey = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const byId = useMemo(() => new Map(ingredients.map((item) => [item.id, item])), [ingredients]);
  // В поставку принимается только то, что учитывается на складе.
  const stocked = useMemo(() => ingredients.filter((item) => !item.virtual), [ingredients]);
  const supplier = preview.options.suppliers.find((item) => item.id === payload.supplierId);
  const warehouse = preview.options.warehouses.find((item) => item.id === payload.warehouseId) ?? preview.options.warehouses.find((item) => item.isDefault);
  const marked = (row: InvoiceRow, field: InvoiceRow['review'][number]['field']) => row.review.some((mark) => mark.field === field);
  const columns: AiColumn[] = [
    { key: 'source', label: t('В накладной'), width: 240 },
    { key: 'product', label: t('Товар на складе'), width: 236, grow: true },
    { key: 'quantity', label: t('Количество'), width: 108, numeric: true },
    { key: 'unit', label: t('Фасовка / единица'), width: 166 },
    { key: 'price', label: t('Цена'), width: 108, numeric: true },
    { key: 'total', label: t('Сумма'), width: 108, numeric: true },
    ...(!readOnly ? [{ key: 'act', width: 48 }] : []),
  ];
  const rows = payload.rows.map((row): AiTableRow => {
    const view = byKey.get(row.key);
    const item = row.ingredientId ? byId.get(row.ingredientId) : undefined;
    const first = row.candidates.filter((candidate) => stocked.some((entry) => entry.id === candidate.id));
    const firstIds = new Set(first.map((candidate) => candidate.id));
    const productOptions: SelectOption<string>[] = [
      ...first.map((candidate) => ({ value: candidate.id, label: `${candidate.name} — ${t('похожее')}`, translate: false })),
      ...stocked.filter((entry) => !firstIds.has(entry.id)).map((entry) => ({ value: entry.id, label: `${entry.name}, ${entry.unitLabel}`, translate: false })),
    ];
    const unitChoices: SelectOption<string>[] = [
      ...unitOptions(item ? UNITS_BY_TYPE[item.unitType] : ALL_UNITS, t),
      ...preview.options.packages.filter((pack) => !item || pack.unitType === item.unitType).map((pack) => ({ value: `package:${pack.id}`, label: pack.name, translate: false })),
    ];
    return {
      key: row.key,
      tone: row.review.length ? 'changed' : undefined,
      cells: {
        source: <View>
          <Text style={aiStyles.cellName}>{row.sourceName || '—'}</Text>
          <Marks>
            {row.page != null && payload.fileNames.length + payload.fallback.length > 0 && <Tag>{t('стр.')} {row.page}</Tag>}
            {row.readBy === 'fallback' && <Tag tone="warn">{t('Прочитано повторно')}</Tag>}
            {row.matchSource === 'ai' && <Tag tone="warn">{t('Товар подобран — проверьте')}</Tag>}
          </Marks>
          {row.review.map((mark) => <Text key={mark.field + mark.reason} style={[aiStyles.review, { color: dark ? '#F0C060' : '#8A5A00' }]}>{t(REVIEW_FIELD[mark.field])}: {mark.reason}</Text>)}
          {row.review.length > 0 && row.sourceText ? <Text style={aiStyles.sourceText} accessibilityLabel={t('Исходный фрагмент')}>«{row.sourceText}»</Text> : null}
          {view?.problems.map((problem) => <Text key={problem} style={aiStyles.problem}>{t(problem)}</Text>)}
          {!readOnly && row.review.length > 0 && <TextButton title="Проверено, всё верно" onPress={() => patch(row.key, { reviewed: true, review: [] })} />}
        </View>,
        product: readOnly ? view?.ingredientName ?? '—' : (
          <Select value={row.ingredientId ?? ''} searchable title={t('Товар на складе')} placeholder={t('Выберите товар')} options={productOptions}
            style={!row.ingredientId || marked(row, 'match') ? SELECT_INVALID : aiStyles.select}
            onChange={(id) => {
              const next = byId.get(id);
              // Единица остаётся, если подходит к выбранному товару.
              const keep = next && row.unit && !row.unit.startsWith('package:') && UNITS_BY_TYPE[next.unitType].includes(row.unit as AiUnit);
              patch(row.key, { ingredientId: id, unit: next && !keep ? next.unit : row.unit });
            }} />
        ),
        quantity: readOnly ? aiNumber(row.quantity, 3)
          : <NumberField value={row.quantity} label={t('Количество')} invalid={row.quantity == null || marked(row, 'quantity')} onChange={(quantity) => patch(row.key, { quantity })} />,
        unit: readOnly ? t(view?.unitLabel ?? '') : (
          <Select value={row.unit} onChange={(unit) => patch(row.key, { unit })} title={t('Фасовка / единица')} placeholder={t('Выберите')} options={unitChoices}
            style={!row.unit || marked(row, 'unit') ? SELECT_INVALID : aiStyles.select} />
        ),
        price: readOnly ? aiNumber(row.price)
          : <NumberField value={row.price} label={t('Цена')} invalid={marked(row, 'price')} onChange={(price) => patch(row.key, { price })} />,
        total: readOnly ? aiNumber(view?.total ?? row.total)
          : <NumberField value={row.total} label={t('Сумма')} placeholder={view?.total != null ? String(view.total).replace('.', ',') : ''}
            invalid={marked(row, 'total') || (row.total == null && row.price == null)} onChange={(total) => patch(row.key, { total })} />,
        act: <IconButton label={`${t('Убрать')}: ${row.sourceName}`} onPress={() => set({ rows: payload.rows.filter((entry) => entry.key !== row.key) })} />,
      },
    };
  });
  return <>
    <View style={styles.fields}>
      <Field label={t('Поставщик')}>
        {readOnly ? supplier?.name ?? (payload.supplierName || '—') : <View>
          <Select value={payload.supplierId ?? ''} onChange={(supplierId) => set({ supplierId: supplierId || null })} searchable title={t('Поставщик')}
            placeholder={t('Без поставщика')} style={aiStyles.select}
            options={[{ value: '', label: t('Без поставщика'), translate: false }, ...preview.options.suppliers.map((item) => ({ value: item.id, label: item.name, translate: false }))]} />
          {payload.supplierName && !supplier ? <Text style={aiStyles.hint}>{t('В накладной')}: {payload.supplierName}</Text> : null}
        </View>}
      </Field>
      <Field label={t('Номер накладной')}>{readOnly ? payload.number || '—' : <AiInput value={payload.number} label={t('Номер накладной')} onChange={(number) => set({ number })} />}</Field>
      <Field label={t('Дата')}>
        {readOnly ? (payload.date ? payload.date.split('-').reverse().join('.') : '—')
          : <DateField value={payload.date} onChangeText={(date) => set({ date })} accessibilityLabel={t('Дата')} />}
      </Field>
      <Field label={t('Склад')}>
        {readOnly || preview.options.warehouses.length < 2 ? warehouse?.name ?? '—' : (
          <Select value={payload.warehouseId ?? warehouse?.id ?? ''} onChange={(warehouseId) => set({ warehouseId })} title={t('Склад')} style={aiStyles.select}
            options={preview.options.warehouses.map((item) => ({ value: item.id, label: item.name, translate: false }))} />
        )}
      </Field>
    </View>

    {payload.fallback.length > 0 && <Note>
      {t('Повторно прочитаны страницы')}: {payload.fallback.map((page) => `${page.page} — ${t(page.reason)}`).join('; ')}. {t('Такие строки отмечены, спорные поля нужно проверить.')}
    </Note>}
    {preview.duplicates.map((duplicate) => <Note key={duplicate.reason} tone="warn">
      <Text style={styles.noteWarnText}>
        {duplicate.reason}{' '}
        {duplicate.link ? <Text style={styles.inlineLink} onPress={() => duplicate.link && openLink(duplicate.link)}>{t(duplicate.link.label)}</Text> : null}
      </Text>
    </Note>)}

    <AiTable columns={columns} rows={rows} empty={t('Позиции не найдены')} />

    <Summary>
      <SummaryItem label={t('Позиций')} value={String(payload.rows.length)} extra={<SummarySmall>{t('готово')}: {preview.readyRows}</SummarySmall>} />
      <SummaryItem label={t('Сумма позиций')} value={`${aiNumber(preview.rowsTotal)} ${t('сом')}`} />
      <SummaryItem label={t('Итог в накладной')}
        value={readOnly ? (payload.total != null ? `${aiNumber(payload.total)} ${t('сом')}` : '—')
          : <NumberField value={payload.total} label={t('Итог в накладной')} unit={t('сом')} onChange={(total) => set({ total })} />}
        extra={preview.totalMatches === true ? <Tag tone="ok">{t('Суммы сходятся')}</Tag>
          : preview.totalMatches === false ? <Tag tone="bad">{t('Суммы не сходятся')}</Tag> : null} />
    </Summary>
  </>;
}

function SavedMark() {
  const mapColor = useThemeColor();
  return <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={mapColor(colors.success)} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
    <Path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>;
}

/**
 * Превью изменения, которое подготовил EDU AI. Его можно поправить: сервер пересчитывает себестоимость и проверки.
 * В карточки и документы оно попадает только после «Подтвердить», а об успехе сообщается, когда сервер подтвердил запись.
 */
export function AiProposalCard({ proposal, conversationId }: { proposal: AiProposal; conversationId: string }) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const notify = (message: string, type: 'success' | 'error' | 'info') => push({ message, type, at: new Date().toISOString() });
  const { update, confirm, cancel, refresh } = useAiProposalMutations(conversationId);
  const readOnly = proposal.status !== 'pending';
  const ingredients = useAiIngredientOptions(!readOnly);
  const [payload, setPayload] = useState<AiProposal['payload']>(proposal.payload);
  const latest = useRef(payload);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [saving, setSaving] = useState(false);

  // Ответ сервера заменяет черновик, если пользователь с тех пор ничего не менял.
  useEffect(() => {
    if (dirty.current) return;
    latest.current = proposal.payload;
    setPayload(proposal.payload);
  }, [proposal.payload]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function save() {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!dirty.current) return chain.current;
    const sent = latest.current;
    setSaving(true);
    chain.current = chain.current.then(() => update.mutateAsync({ id: proposal.id, payload: sent })).then((saved) => {
      if (latest.current !== sent) return;
      dirty.current = false;
      latest.current = saved.payload;
      setPayload(saved.payload);
    }).catch((error) => {
      dirty.current = false;
      notify(apiError(error), 'error');
      return refresh();
    }).finally(() => setSaving(false));
    return chain.current;
  }

  function edit(next: AiProposal['payload']) {
    latest.current = next;
    dirty.current = true;
    setPayload(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 600);
  }

  async function onConfirm() {
    await save();
    if (dirty.current) return;
    try {
      const result = await confirm.mutateAsync(proposal.id);
      notify(result.message, result.outcome === 'applied' ? 'success' : 'info');
    } catch (error) {
      notify(apiError(error), 'error');
      void refresh();
    }
  }

  const preview = proposal.preview;
  const problems = preview.problems ?? [];
  const busy = saving || confirm.isPending || cancel.isPending || proposal.status === 'applying';
  const links = proposal.result?.links ?? [];
  const options = ingredients.data ?? [];
  const blocked = problems.length > 0 || (proposal.kind === 'invoice' && (proposal.preview.readyRows < proposal.payload.rows.length || proposal.preview.reviewRows > 0));
  const pending = proposal.status === 'pending' || proposal.status === 'applying';
  const phone = useWindowDimensions().width <= 640;

  return <AnchoredSelectScope>
    <View style={[styles.card, phone && styles.cardPhone, pending && styles.cardPending, proposal.status === 'cancelled' && styles.cardCancelled]} accessibilityLabel={proposal.title}>
      <View style={styles.head}>
        <View style={styles.headText}>
          {proposal.kind === 'action' ? <Text style={styles.kind}>{t(proposal.preview.actionLabel)}</Text>
            : !proposal.title.startsWith(KIND_LABEL[proposal.kind]) ? <Text style={styles.kind}>{t(KIND_LABEL[proposal.kind])}</Text> : null}
          <Text style={styles.title}>{proposal.title}</Text>
        </View>
        {proposal.status === 'applied' ? <Tag tone="ok">{t('Сохранено')}</Tag>
          : proposal.status === 'cancelled' ? <Tag>{t('Отменено')}</Tag>
            : proposal.status === 'applying' ? <Tag tone="warn">{t('Сохраняется…')}</Tag> : <Tag tone="warn">{t('Ждёт подтверждения')}</Tag>}
      </View>

      {proposal.kind === 'menu_item' && <MenuItemBody payload={payload as MenuItemPayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'recipe_change' && <RecipeChangeBody payload={payload as RecipeChangePayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'stock_item' && <StockItemBody payload={payload as StockItemPayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'invoice' && <InvoiceBody payload={payload as InvoicePayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}

      {proposal.kind === 'action' && <ActionBody payload={payload as ActionPayload} preview={proposal.preview} readOnly={readOnly} edit={edit} />}

      {proposal.kind !== 'invoice' && proposal.kind !== 'action' && proposal.preview.creates.length > 0 && !readOnly && <Note>
        {t('Вместе с этим будут созданы карточки ингредиентов')}: {proposal.preview.creates.map((item) => `${item.name} (${t(item.unit)})`).join(', ')}.
      </Note>}
      {proposal.kind !== 'invoice' && proposal.kind !== 'action' && proposal.preview.estimated && !readOnly
        && <Note tone="warn">{t('Нормы и цены предложил помощник. Проверьте их перед сохранением.')}</Note>}
      {!readOnly && preview.notes.map((note) => <Note key={note}>{note}</Note>)}
      {!readOnly && problems.map((problem) => <Note key={problem} tone="bad">{problem}</Note>)}
      {proposal.error && !readOnly ? <Note tone="bad">{proposal.error}</Note> : null}

      <View style={styles.foot}>
        {proposal.status === 'applied' ? <>
          <View style={styles.saved}>
            <SavedMark />
            <Text style={styles.savedText}>{t(proposal.kind === 'invoice' ? 'Черновик поставки сохранён. Проведите его в разделе «Поставки».' : 'Сохранено')}</Text>
          </View>
          {links.map((link, index) => <AiLinkButton key={link.href} link={link} primary={index === 0} />)}
        </> : proposal.status === 'cancelled' ? <Text style={aiStyles.muted}>{t('Изменение отменено, ничего не сохранено.')}</Text> : <>
          <AiButton variant={proposal.kind === 'action' && proposal.preview.danger ? 'danger' : 'primary'} disabled={busy || blocked} onPress={() => void onConfirm()}
            title={confirm.isPending || proposal.status === 'applying' ? 'Сохраняем…' : proposal.kind === 'invoice' ? 'Сохранить черновик поставки'
              : proposal.kind === 'action' ? proposal.preview.confirmLabel : 'Подтвердить'} />
          <AiButton variant="ghost" title="Отменить" disabled={busy} onPress={() => cancel.mutate(proposal.id, { onError: (error) => notify(apiError(error), 'error') })} />
          {saving ? <Text style={aiStyles.muted}>{t('Пересчитываем…')}</Text> : null}
          {!saving && blocked && proposal.kind === 'invoice' ? <Text style={aiStyles.muted}>{t('Заполните и проверьте отмеченные строки')}</Text> : null}
        </>}
      </View>
    </View>
  </AnchoredSelectScope>;
}

const styles = StyleSheet.create({
  card: { gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.card, padding: spacing.lg },
  cardPending: { borderColor: 'rgba(0, 91, 255, 0.4)', shadowColor: colors.primary, shadowOpacity: 0.07, shadowRadius: 8, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  cardPhone: { padding: spacing.md },
  cardCancelled: { opacity: 0.75 },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  headText: { flex: 1, minWidth: 0 },
  kind: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  title: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  fields: { gap: 10 },
  addRow: { maxWidth: 320, marginTop: spacing.sm },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, alignSelf: 'flex-end' },
  noteWarnText: { fontSize: 13, lineHeight: 19, color: colors.textPrimary },
  inlineLink: { color: colors.primary, textDecorationLine: 'underline' },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: 'auto' },
  savedText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.success },
});
