// Port of PWA features/admin/pages/ai/AiBatchCards.tsx: the bodies of cards with many rows — a menu from a photo, one change of
// many positions, several tech cards, several financial operations.
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { Select, type SelectOption } from '@/components/Select';
import { useT } from '@/lib/i18n';
import { colors, radius, useThemeMode } from '@/theme';
import { aiNumber, UNIT_LABEL } from '@/utils/eduAi';
import type {
  FinanceBatchPayload, FinanceBatchPreview, FinanceBatchRow, IngredientOption, MenuBulkPayload, MenuBulkPreview, MenuBulkRow, MenuImportCategory, MenuImportPayload,
  MenuImportPreview, MenuImportRow, RecipeBatchPayload, RecipeBatchPreview, RecipeChangePayload,
} from '@/services/api/ai';
import {
  bulkNeedsLook, financeKindChange, financeNeedsLook, importCanTake, importCategoryName, importIncludeAll, importNeedsLook, LONG_LIST, patchRow, sameData,
} from './aiBatch';
import { Composition, CostLine, Output } from './AiFields';
import { AI_ICON, AiCheck, AiIcon, AiInput, AiRadios, aiStyles, Field, Marks, Note, NumberField, Summary, SummaryItem, Tag } from './aiUi';

/** Правка строки, не меняющая функцию при каждом вводе: иначе список из сотен позиций перерисовывался бы целиком. */
function useRowPatch<R extends { key: string }, P extends { rows: R[] }>(payload: P, edit: (payload: P) => void) {
  const latest = useRef({ payload, edit });
  latest.current = { payload, edit };
  return useCallback((key: string, change: Partial<R>) => {
    const now = latest.current;
    now.edit({ ...now.payload, rows: patchRow(now.payload.rows, key, change) });
  }, []);
}

/** Отбор запоминает строки в момент включения: исправленная строка не исчезает из-под рук. */
function useOnly<R extends { key: string }>(rows: R[], needsLook: (row: R) => boolean) {
  const [keys, setKeys] = useState<ReadonlySet<string> | null>(null);
  const attention = rows.filter(needsLook);
  return { only: keys !== null, attention: attention.length, shows: (row: R) => !keys || keys.has(row.key), setOnly: (on: boolean) => setKeys(on ? new Set(attention.map((row) => row.key)) : null) };
}

/** The same object while the data are the same: every answer of the server brings new copies. */
function useSame<T>(value: T): T {
  const kept = useRef(value);
  if (!sameData(kept.current, value)) kept.current = value;
  return kept.current;
}

const ROWS_AT_ONCE = 20;
/** A menu of hundreds of rows is laid out in parts: all of it at once would hold the screen. */
function useGradual(total: number) {
  const [count, setCount] = useState(ROWS_AT_ONCE);
  useEffect(() => {
    if (count >= total) return undefined;
    const timer = setTimeout(() => setCount((now) => now + ROWS_AT_ONCE), 40);
    return () => clearTimeout(timer);
  }, [count, total]);
  return count;
}

type RowProps = { row: unknown; view: unknown; categories: unknown; readOnly: boolean; first: boolean; phone: boolean; wide?: boolean; onChange: unknown };
/** A row is drawn again only when something in it has changed. */
function sameRow(a: RowProps, b: RowProps) {
  return a.readOnly === b.readOnly && a.first === b.first && a.phone === b.phone && a.wide === b.wide && a.categories === b.categories && a.onChange === b.onChange
    && sameData(a.row, b.row) && sameData(a.view, b.view);
}

const usePhone = () => useWindowDimensions().width <= 640;

/** «Отметить все» и отбор строк, на которые стоит посмотреть. */
function ListTools({ total, chosen, attention, only, onOnly, onAll }: { total: number; chosen: number; attention: number; only: boolean; onOnly: (only: boolean) => void; onAll: (include: boolean) => void }) {
  const t = useT();
  return <View style={styles.tools}>
    <AiCheck checked={chosen > 0 && chosen === total} mixed={chosen > 0 && chosen < total} label={t('Отметить все')} onChange={onAll}>
      {t('Отмечено')} {chosen} {t('из')} {total}
    </AiCheck>
    {only || (total > LONG_LIST && attention > 0) ? <AiCheck checked={only} label={t('Только то, что нужно проверить')} onChange={onOnly}>
      {t('Только то, что нужно проверить')} ({attention})
    </AiCheck> : null}
  </View>;
}

function OpenButton({ open, label, onPress }: { open: boolean; label: string; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={onPress}
    style={[styles.open, open && styles.openTurned]}>
    <AiIcon d={AI_ICON.chevronDown} size={18} width={2} color={colors.textMuted} />
  </FastPressable>;
}

/**
 * .ai-item: a mark, the text, the prices on the right and the button that opens the rest. `below` — on a phone the prices go under
 * the text: to the right for several sizes of one position, to the left for «было … → …».
 */
function Item({ first, phone, off = false, check, main, side, below, opener, more }: {
  first: boolean; phone: boolean; off?: boolean; check?: ReactNode; main: ReactNode; side?: ReactNode; below?: 'left' | 'right'; opener?: ReactNode; more?: ReactNode;
}) {
  const gap = phone ? 8 : 10;
  const under = !!side && !!below;
  return <View style={[styles.item, phone && styles.itemPhone, !first && styles.itemLine]}>
    {/* The empty columns of the web grid keep their gaps, so the prices of different rows stay in one line. */}
    <View style={[styles.itemRow, { gap, paddingRight: under ? gap * 2 + (opener ? 36 : 0) : gap * ((side ? 0 : 1) + (opener ? 0 : 1)) }]}>
      {check}
      <View style={[styles.main, off && styles.off]}>{main}</View>
      {side && !under ? <View style={[styles.side, off && styles.off]}>{side}</View> : null}
      {under ? null : opener}
    </View>
    {under ? <View style={[styles.itemRow, styles.itemRowNext, { gap, paddingLeft: check ? 18 + gap : 0 }]}>
      <View style={[styles.side, styles.sideBelow, below === 'left' && styles.sideLeft, off && styles.off]}>{side}</View>
      {opener}
    </View> : null}
    {more ? <View style={styles.more}>{more}</View> : null}
  </View>;
}

function ItemName({ settled, small, children }: { settled: boolean; small?: string; children: ReactNode }) {
  return <Text style={[styles.name, settled && styles.settled]}>{children}{small ? <Text style={styles.nameSmall}>{'  '}{small}</Text> : null}</Text>;
}
const Was = ({ children }: { children: ReactNode }) => <Text style={styles.was}>{children}</Text>;
const Amount = ({ settled, children }: { settled: boolean; children: ReactNode }) => <Text style={[styles.amount, settled && styles.settled]}>{children}</Text>;

// ---------- Меню с фото ----------

type ImportView = MenuImportPreview['rows'][number];

const MenuImportItem = memo(function MenuImportItem({ row, view, categories, readOnly, first, phone, onChange }: {
  row: MenuImportRow; view: ImportView | undefined; categories: SelectOption<string>[]; readOnly: boolean; first: boolean; phone: boolean;
  onChange: (key: string, change: Partial<MenuImportRow>) => void;
}) {
  const t = useT();
  const dark = useThemeMode() === 'dark';
  const [open, setOpen] = useState(false);
  const same = view?.action === 'same';
  const fixed = readOnly || same;
  const set = (change: Partial<MenuImportRow>) => onChange(row.key, change);
  const setVariant = (key: string, change: Partial<MenuImportRow['variants'][number]>) => set({ variants: patchRow(row.variants, key, change) });
  return <Item first={first} phone={phone} off={!row.include || same}
    check={readOnly ? null : <AiCheck style={styles.check} checked={row.include && !same} disabled={same} label={`${t('Добавить')}: ${row.name}`} onChange={(include) => set({ include })} />}
    main={<>
      {fixed ? <ItemName settled={readOnly}>{row.name}</ItemName>
        : <AiInput value={row.name} label={t('Название')} invalid={!row.name.trim()} onChange={(name) => set({ name })} />}
      {row.description && !open ? <Text style={styles.note}>{row.description}</Text> : null}
      <Marks style={styles.marks}>
        {view?.action === 'price' && <Tag tone="warn" wrap>{t('Новая цена, было')} {view.was}</Tag>}
        {same && <Tag>{t('Уже в меню')}</Tag>}
        {row.type === 'goods' && <Tag>{t('Товар')}</Tag>}
        {row.unclear && !readOnly && <Tag tone="warn">{t('Прочитано неуверенно')}</Tag>}
        {view?.problem && !readOnly && row.include && <Tag tone="bad" wrap>{t(view.problem)}</Tag>}
      </Marks>
      {view?.hint && !readOnly ? <Text style={[aiStyles.review, styles.review, { color: dark ? '#F0C060' : '#8A5A00' }]}>{t(view.hint)}</Text> : null}
    </>}
    below={phone && row.variants.length > 1 ? 'right' : undefined}
    side={row.variants.length ? row.variants.map((variant) => <View key={variant.key} style={styles.size}>
      <Text style={styles.sizeName}>{variant.name}</Text>
      {fixed ? <Text style={styles.sizeAmount}>{aiNumber(variant.price)}</Text>
        : <NumberField value={variant.price} label={`${t('Цена')}: ${variant.name}`} unit={t('сом')} width={84} invalid={!variant.price}
          onChange={(price) => setVariant(variant.key, { price })} />}
    </View>) : fixed ? <Amount settled={readOnly}>{aiNumber(row.price)} {t('сом')}</Amount>
      : <NumberField value={row.price} label={t('Цена')} unit={t('сом')} width={84} invalid={!row.price} onChange={(price) => set({ price })} />}
    opener={fixed ? null : <OpenButton open={open} label={t(open ? 'Свернуть' : 'Описание, категория и тип')} onPress={() => setOpen(!open)} />}
    more={open && !fixed ? <View style={styles.fields}>
      <Field label={t('Описание')}><AiInput multiline short value={row.description} maxLength={300} label={t('Описание')} onChange={(description) => set({ description })} /></Field>
      <Field label={t('Категория')}>
        <Select value={row.categoryKey} onChange={(categoryKey) => set({ categoryKey })} searchable={categories.length > 8} title={t('Категория')} options={categories} style={aiStyles.select} />
      </Field>
      {row.variants.length > 0 ? <Field label={t('Размеры')}>
        <View style={styles.sizes}>{row.variants.map((variant) => <AiInput key={variant.key} value={variant.name} label={t('Размер')} style={styles.sizeInput}
          onChange={(name) => setVariant(variant.key, { name })} />)}</View>
      </Field> : null}
      <Field label={t('Тип')}>
        <AiRadios value={row.type} label={t('Тип')} options={[{ value: 'dish', label: t('Блюдо') }, { value: 'goods', label: t('Товар') }]} onChange={(type) => set({ type })} />
        {row.type === 'goods' ? <Text style={[aiStyles.hint, styles.hint]}>{t('Готовый товар со склада: продаётся после первой поставки.')}</Text> : null}
      </Field>
    </View> : null} />;
}, sameRow);

/** Меню с фото, из PDF или таблицы: разделы документа стали категориями. Любую строку можно поправить или снять с неё отметку. */
export function MenuImportBody({ payload, preview, readOnly, edit }: { payload: MenuImportPayload; preview: MenuImportPreview; readOnly: boolean; edit: (payload: MenuImportPayload) => void }) {
  const t = useT();
  const phone = usePhone();
  const views = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const patch = useRowPatch<MenuImportRow, MenuImportPayload>(payload, edit);
  const setCategory = (key: string, change: Partial<MenuImportCategory>) => edit({ ...payload, categories: patchRow(payload.categories, key, change) });
  const canTake = (row: MenuImportRow) => importCanTake(views.get(row.key));
  const includeAll = (include: boolean, key?: string) => edit(importIncludeAll(payload, views, include, key));
  const look = useOnly(payload.rows, (row) => importNeedsLook(row, views.get(row.key)));
  const nameOf = (category: MenuImportCategory) => importCategoryName(category, preview);
  // Список меняется, только когда меняются сами названия: иначе ввод цены перерисовывал бы все строки.
  const categoryOptions = useSame<SelectOption<string>[]>(payload.categories.map((category) => ({ value: category.key, label: nameOf(category), translate: false })));
  const taking = payload.rows.filter(canTake);
  const chosen = taking.filter((row) => row.include).length;
  const { counts } = preview;
  const ownOptions: SelectOption<string>[] = [{ value: '', label: t('Новая категория'), translate: false },
    ...preview.options.categories.map((item) => ({ value: item.id, label: item.name, translate: false }))];
  const shown = (row: MenuImportRow) => (readOnly ? row.include && canTake(row) : look.shows(row));
  let left = useGradual(payload.rows.filter(shown).length);
  return <>
    <Summary>
      <SummaryItem label={t('Новых позиций')} value={String(counts.create)} />
      {counts.price > 0 && <SummaryItem label={t('Новых цен')} value={String(counts.price)} />}
      {counts.same > 0 && <SummaryItem label={t('Уже в меню')} value={String(counts.same)} />}
      {counts.categories > 0 && <SummaryItem label={t('Новых категорий')} value={String(counts.categories)} />}
    </Summary>
    {!readOnly && taking.length > 1 ? <ListTools total={taking.length} chosen={chosen} attention={look.attention} only={look.only} onOnly={look.setOnly} onAll={(include) => includeAll(include)} /> : null}
    <View style={styles.groups}>
      {payload.categories.map((category) => {
        const all = payload.rows.filter((row) => row.categoryKey === category.key);
        const rows = left > 0 ? all.filter(shown).slice(0, left) : [];
        left -= rows.length;
        if (!rows.length) return null;
        const own = all.filter(canTake);
        const marked = own.filter((row) => row.include).length;
        const view = preview.categories.find((item) => item.key === category.key);
        const fresh = view ? view.isNew : !category.categoryId;
        const selectStyle = { ...aiStyles.select, ...(phone ? styles.groupSelectPhone : styles.groupSelect) };
        return <View key={category.key} accessibilityLabel={nameOf(category)}>
          <View style={styles.groupHead}>
            {!readOnly ? <AiCheck checked={marked > 0 && marked === own.length} mixed={marked > 0 && marked < own.length} disabled={!own.length}
              label={`${t('Отметить раздел')}: ${nameOf(category)}`} onChange={(include) => includeAll(include, category.key)} /> : null}
            {readOnly || category.categoryId ? <Text style={styles.groupTitle} accessibilityRole="header">{nameOf(category)}</Text>
              : <AiInput value={category.name} maxLength={60} label={t('Название категории')} invalid={!category.name.trim()} style={[styles.groupName, phone && styles.groupNamePhone]}
                onChange={(name) => setCategory(category.key, { name })} />}
            {fresh ? <Tag tone="ok">{t('Новая')}</Tag> : null}
            {!readOnly ? <View style={[styles.groupSet, phone && styles.groupSetPhone]}>
              <Select value={category.categoryId ?? ''} onChange={(categoryId) => setCategory(category.key, { categoryId: categoryId || null })} searchable={ownOptions.length > 8}
                title={t('Куда добавить')} options={ownOptions} style={selectStyle} />
              {fresh && preview.options.stations.length > 1 ? <Select value={category.station ?? ''} onChange={(station) => setCategory(category.key, { station: station || null })}
                title={t('Где готовят')} placeholder={t('Где готовят')} style={selectStyle}
                options={preview.options.stations.map((item) => ({ value: item.id, label: item.name, translate: false }))} /> : null}
            </View> : null}
          </View>
          <View style={styles.list}>
            {rows.map((row, index) => <MenuImportItem key={row.key} row={row} view={views.get(row.key)} categories={categoryOptions} readOnly={readOnly} first={index === 0} phone={phone} onChange={patch} />)}
          </View>
        </View>;
      })}
    </View>
  </>;
}

// ---------- Одно изменение у многих позиций ----------

type BulkView = MenuBulkPreview['rows'][number];

const MenuBulkItem = memo(function MenuBulkItem({ row, view, categories, readOnly, first, phone, onChange }: {
  row: MenuBulkRow; view: BulkView; categories: SelectOption<string>[]; readOnly: boolean; first: boolean; phone: boolean;
  onChange: (key: string, change: Partial<MenuBulkRow>) => void;
}) {
  const t = useT();
  const set = (change: Partial<MenuBulkRow>) => onChange(row.key, change);
  const prices = [
    ...(row.price !== null && view.price !== null ? [<View key="price" style={styles.size}>
      <Was>{t('было')} {aiNumber(view.price)}</Was>
      {readOnly ? <Text style={styles.sizeAmount}>{aiNumber(row.price)} {t('сом')}</Text>
        : <NumberField value={row.price || null} label={`${t('Новая цена')}: ${view.name}`} unit={t('сом')} width={84} invalid={!row.price} onChange={(price) => set({ price: price ?? 0 })} />}
    </View>] : []),
    ...row.variants.flatMap((variant) => {
      const own = view.variants.find((item) => item.id === variant.id);
      if (!own) return [];
      return [<View key={variant.id} style={styles.size}>
        <Text style={styles.sizeName}>{own.name}</Text>
        <Was>{t('было')} {aiNumber(own.price)}</Was>
        {readOnly ? <Text style={styles.sizeAmount}>{aiNumber(variant.price)}</Text>
          : <NumberField value={variant.price} label={`${t('Новая цена')}: ${view.name}, ${own.name}`} unit={t('сом')} width={84} invalid={!variant.price}
            onChange={(price) => set({ include: true, variants: row.variants.map((item) => (item.id === variant.id ? { ...item, price } : item)) })} />}
      </View>];
    }),
  ];
  return <Item first={first} phone={phone} off={!row.include}
    check={readOnly ? null : <AiCheck style={styles.check} checked={row.include} disabled={view.missing} label={`${t('Изменить')}: ${view.name}`} onChange={(include) => set({ include })} />}
    main={<>
      <ItemName settled={readOnly} small={view.category}>{view.name}</ItemName>
      {row.name === null ? null : readOnly ? view.changes.includes('name') ? <Text style={styles.note}>→ {row.name}</Text> : null
        : <AiInput value={row.name} maxLength={120} label={t('Новое название')} onChange={(name) => set({ name })} />}
      {row.description === null ? null : readOnly ? <Text style={styles.note}>{row.description || '—'}</Text>
        : <AiInput multiline short value={row.description} maxLength={300} label={`${t('Описание')}: ${view.name}`} onChange={(description) => set({ description })} />}
      {row.description !== null && view.description && view.description !== row.description ? <Was>{t('было')}: {view.description}</Was> : null}
      {row.categoryId === null ? null : readOnly ? <Text style={styles.note}>→ {categories.find((item) => item.value === row.categoryId)?.label}</Text>
        : <Select value={row.categoryId} onChange={(categoryId) => set({ categoryId })} searchable={categories.length > 8} title={`${t('Категория')}: ${view.name}`} options={categories} style={aiStyles.select} />}
      <Marks style={styles.marks}>
        {view.changes.includes('stopList') && <Tag tone="warn">{t(row.inStopList ? 'В стоп-лист' : 'Вернуть в продажу')}</Tag>}
        {view.changes.includes('hidden') && <Tag tone="warn">{t(row.hidden ? 'Скрыть из меню' : 'Показать в меню')}</Tag>}
        {!view.changes.length && !view.missing && <Tag>{t('Без изменений')}</Tag>}
        {view.problem && row.include && !readOnly && <Tag tone="bad" wrap>{t(view.problem)}</Tag>}
      </Marks>
    </>}
    below={phone ? 'left' : undefined} side={prices.length ? prices : undefined} />;
}, sameRow);

export function MenuBulkBody({ payload, preview, readOnly, edit }: { payload: MenuBulkPayload; preview: MenuBulkPreview; readOnly: boolean; edit: (payload: MenuBulkPayload) => void }) {
  const phone = usePhone();
  const views = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const patch = useRowPatch<MenuBulkRow, MenuBulkPayload>(payload, edit);
  const categories = useSame<SelectOption<string>[]>(preview.options.categories.map((item) => ({ value: item.id, label: item.name, translate: false })));
  const shown = payload.rows.flatMap((row) => { const view = views.get(row.key); return view ? [{ row, view }] : []; });
  const look = useOnly(payload.rows, (row) => bulkNeedsLook(row, views.get(row.key)));
  const visible = shown.filter(({ row, view }) => (readOnly ? row.include && view.changes.length > 0 : look.shows(row)));
  const count = useGradual(visible.length);
  return <>
    {!readOnly && shown.length > 1 ? <ListTools total={shown.length} chosen={shown.filter(({ row }) => row.include).length} attention={look.attention} only={look.only} onOnly={look.setOnly}
      onAll={(include) => edit({ ...payload, rows: payload.rows.map((row) => ({ ...row, include })) })} /> : null}
    {visible.length > 0 ? <View style={styles.list}>
      {visible.slice(0, count).map(({ row, view }, index) => <MenuBulkItem key={row.key} row={row} view={view} categories={categories} readOnly={readOnly} first={index === 0} phone={phone} onChange={patch} />)}
    </View> : null}
  </>;
}

// ---------- Несколько техкарт ----------

export function RecipeBatchBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: RecipeBatchPayload; preview: RecipeBatchPreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: RecipeBatchPayload) => void;
}) {
  const t = useT();
  const phone = usePhone();
  // Единственную техкарту показываем сразу раскрытой.
  const [opened, setOpened] = useState<string | null>(payload.entries.length === 1 ? payload.entries[0].key : null);
  const views = useMemo(() => new Map(preview.entries.map((entry) => [entry.key, entry])), [preview.entries]);
  const set = (key: string, change: { include?: boolean; recipe?: RecipeChangePayload }) => edit({ ...payload, entries: patchRow(payload.entries, key, change) });
  const free = payload.entries.filter((entry) => !entry.saved);
  const entries = payload.entries.flatMap((entry) => {
    const view = views.get(entry.key);
    return !view || (readOnly && !entry.include && !entry.saved) ? [] : [{ entry, view }];
  });
  return <>
    {!readOnly && free.length > 1 ? <ListTools total={free.length} chosen={free.filter((entry) => entry.include).length} attention={0} only={false} onOnly={() => undefined}
      onAll={(include) => edit({ ...payload, entries: payload.entries.map((entry) => (entry.saved ? entry : { ...entry, include })) })} /> : null}
    {entries.length > 0 ? <View style={styles.list}>
      {entries.map(({ entry, view }, index) => {
        const open = opened === entry.key;
        const locked = readOnly || entry.saved;
        const { recipe } = entry;
        const change = (next: Partial<RecipeChangePayload>) => set(entry.key, { recipe: { ...recipe, ...next } });
        const toggle = () => setOpened(open ? null : entry.key);
        return <Item key={entry.key} first={index === 0} phone={phone} off={!entry.include}
          check={readOnly ? null : <AiCheck style={styles.check} checked={entry.include || entry.saved} disabled={entry.saved} label={`${t('Сохранить техкарту')}: ${view.dishName}`} onChange={(include) => set(entry.key, { include })} />}
          main={<>
            <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={toggle}><Text style={styles.title}>{view.dishName}</Text></FastPressable>
            <Text style={styles.note}>{recipe.items.length ? recipe.items.map((item) => `${item.name} ${aiNumber(item.gross, 3)} ${t(UNIT_LABEL[item.unit])}`).join(', ') : t('Состав пуст')}</Text>
            <Marks style={styles.marks}>
              {entry.saved && !readOnly && <Tag tone="ok">{t('Сохранено')}</Tag>}
              {!readOnly && entry.include && view.problems.map((problem) => <Tag key={problem} tone="bad" wrap>{t(problem)}</Tag>)}
            </Marks>
          </>}
          side={preview.costsVisible && view.foodCost != null ? <>
            <Amount settled={readOnly}>{aiNumber(view.foodCost)} {t('сом')}</Amount>
            {view.foodCostPercent != null ? <Text style={[styles.was, !readOnly && styles.wasUnder]} numberOfLines={1}>{t('Фудкост')} {aiNumber(view.foodCostPercent, 1)}%</Text> : null}
          </> : undefined}
          opener={<OpenButton open={open} label={`${t(open ? 'Свернуть' : 'Открыть состав')}: ${view.dishName}`} onPress={toggle} />}
          more={open ? <>
            <Composition items={recipe.items} rows={view.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={locked} onChange={(items) => change({ items })} />
            <View style={styles.fields}>
              <Field label={t('Выход порции')}>
                {recipe.outputQuantity != null || !locked ? <Output quantity={recipe.outputQuantity} unit={recipe.outputUnit} readOnly={locked} onChange={change} />
                  : view.output ? `${aiNumber(view.output.amount, 3)} ${t(view.output.unit)}` : '—'}
              </Field>
              {recipe.instructions != null ? <Field label={t('Технология приготовления')}>
                {locked ? <Text style={aiStyles.textBlock}>{recipe.instructions || '—'}</Text>
                  : <AiInput multiline value={recipe.instructions} label={t('Технология приготовления')} onChange={(instructions) => change({ instructions })} />}
              </Field> : null}
            </View>
            <CostLine preview={{ foodCost: view.foodCost, foodCostPercent: view.foodCostPercent, costsVisible: preview.costsVisible }} price={view.price} before={view.before} />
            {!locked && view.notes.map((note) => <Note key={note}>{note}</Note>)}
          </> : null} />;
      })}
    </View> : null}
  </>;
}

// ---------- Несколько финансовых операций ----------

const FinanceItem = memo(function FinanceItem({ row, view, categories, readOnly, first, phone, wide = false, onChange }: {
  row: FinanceBatchRow; view: FinanceBatchPreview['rows'][number] | undefined; categories: FinanceBatchPreview['options']['categories']; readOnly: boolean; first: boolean; phone: boolean;
  /** All four fields fit in one line. */
  wide?: boolean; onChange: (key: string, change: Partial<FinanceBatchRow>) => void;
}) {
  const t = useT();
  const set = (change: Partial<FinanceBatchRow>) => onChange(row.key, change);
  if (readOnly) {
    return <View style={[styles.item, phone && styles.itemPhone, !first && styles.itemLine]}>
      <View style={[styles.itemRow, { gap: phone ? 8 : 10 }]}>
        <View style={styles.main}>
          <ItemName settled>{row.note || t(row.kind === 'income' ? 'Доход' : 'Расход')}</ItemName>
          <Text style={styles.note}>{[row.date?.split('-').reverse().join('.'), categories.find((item) => item.id === row.categoryId)?.name].filter(Boolean).join(' · ')}</Text>
        </View>
        <View style={styles.side}><Amount settled>{row.kind === 'income' ? '+' : '−'}{aiNumber(row.amount)} {t('сом')}</Amount></View>
      </View>
    </View>;
  }
  const own = categories.filter((category) => category.kind === 'both' || category.kind === row.kind);
  const date = <DateField value={row.date ?? ''} onChangeText={(value) => set({ date: value || null })} accessibilityLabel={t('Дата')} style={styles.date} />;
  const kind = <Select value={row.kind} title={t('Доход или расход')} style={aiStyles.select} onChange={(value) => set(financeKindChange(row, value, categories))}
    options={[{ value: 'expense', label: t('Расход'), translate: false }, { value: 'income', label: t('Доход'), translate: false }]} />;
  const amount = <NumberField value={row.amount} label={t('Сумма')} unit={t('сом')} width={wide ? undefined : 'fill'} invalid={!row.amount} onChange={(value) => set({ amount: value })} />;
  const category = <Select value={row.categoryId ?? ''} onChange={(categoryId) => set({ categoryId: categoryId || null })} searchable={own.length > 8} title={t('Категория')} placeholder={t('Без категории')}
    style={aiStyles.select} options={[{ value: '', label: t('Без категории'), translate: false }, ...own.map((item) => ({ value: item.id, label: item.name, translate: false }))]} />;
  return <View style={[styles.item, phone && styles.itemPhone, !first && styles.itemLine]}>
    <View style={[styles.itemRow, { gap: phone ? 8 : 10 }]}>
      <AiCheck style={styles.check} checked={row.include} label={`${t('Записать')}: ${row.note || aiNumber(row.amount)}`} onChange={(include) => set({ include })} />
      <View style={[styles.money, !row.include && styles.off]}>
        {wide ? <View style={styles.moneyLine}>
          <View style={styles.moneyDate}>{date}</View><View style={styles.moneyKind}>{kind}</View>{amount}<View style={styles.grow}>{category}</View>
        </View> : <>
          <View style={styles.moneyLine}><View style={styles.grow}>{date}</View><View style={styles.grow}>{kind}</View></View>
          <View style={styles.moneyLine}><View style={styles.grow}>{amount}</View><View style={styles.grow}>{category}</View></View>
        </>}
        <AiInput value={row.note} maxLength={500} placeholder={t('Комментарий')} label={t('Комментарий')} onChange={(note) => set({ note })} />
        <Marks style={styles.marks}>
          {view?.repeated && <Tag tone="warn">{t('Похоже, уже записано')}</Tag>}
          {view?.problem && row.include && <Tag tone="bad" wrap>{t(view.problem)}</Tag>}
        </Marks>
      </View>
    </View>
  </View>;
}, sameRow);

/** The mark, the paddings, the gaps, 136 + 112 + 140 of the fixed fields and at least 140 for the category. */
const MONEY_LINE = 600;

export function FinanceBatchBody({ payload, preview, readOnly, edit }: { payload: FinanceBatchPayload; preview: FinanceBatchPreview; readOnly: boolean; edit: (payload: FinanceBatchPayload) => void }) {
  const t = useT();
  const phone = usePhone();
  const [room, setRoom] = useState(0);
  const views = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const patch = useRowPatch<FinanceBatchRow, FinanceBatchPayload>(payload, edit);
  const categories = useSame(preview.options.categories);
  const look = useOnly(payload.rows, (row) => financeNeedsLook(row, views.get(row.key)));
  const rows = payload.rows.filter((row) => (readOnly ? row.include : look.shows(row)));
  const count = useGradual(rows.length);
  return <>
    <Field label={t('Счёт')}>
      {readOnly ? preview.options.accounts.find((item) => item.id === payload.accountId)?.name ?? '—'
        : <Select value={payload.accountId ?? ''} onChange={(accountId) => edit({ ...payload, accountId })} title={t('Счёт')} placeholder={t('Выберите')} style={aiStyles.select}
          options={preview.options.accounts.map((item) => ({ value: item.id, label: item.name, translate: false }))} />}
    </Field>
    {!readOnly && payload.rows.length > 1 ? <ListTools total={payload.rows.length} chosen={payload.rows.filter((row) => row.include).length} attention={look.attention} only={look.only} onOnly={look.setOnly}
      onAll={(include) => edit({ ...payload, rows: payload.rows.map((row) => ({ ...row, include })) })} /> : null}
    {rows.length > 0 ? <View style={styles.list} onLayout={(event) => setRoom(Math.floor(event.nativeEvent.layout.width))}>
      {rows.slice(0, count).map((row, index) => <FinanceItem key={row.key} row={row} view={views.get(row.key)} categories={categories} readOnly={readOnly} first={index === 0} phone={phone}
        wide={!phone && (!room || room >= MONEY_LINE)} onChange={patch} />)}
    </View> : null}
    <Summary>
      <SummaryItem label={t('Расходы')} value={`${aiNumber(preview.expense)} ${t('сом')}`} />
      <SummaryItem label={t('Доходы')} value={`${aiNumber(preview.income)} ${t('сом')}`} />
    </Summary>
  </>;
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 24, rowGap: 8 },
  groups: { gap: 18 },
  groupHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 8, paddingHorizontal: 4, paddingBottom: 8 },
  groupTitle: { flexShrink: 1, fontSize: 15, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  groupName: { width: 220, fontWeight: '600' },
  groupNamePhone: { width: undefined, flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  groupSet: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginLeft: 'auto' },
  groupSetPhone: { width: '100%', marginLeft: 0, paddingLeft: 28 },
  groupSelect: { width: 190 },
  groupSelectPhone: { flexGrow: 1, flexShrink: 1, flexBasis: 130, minWidth: 0 },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: 10 },

  item: { paddingHorizontal: 10, paddingVertical: 8 },
  itemPhone: { paddingHorizontal: 8 },
  itemLine: { borderTopWidth: 1, borderTopColor: 'rgba(226, 232, 240, 0.7)' },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start' },
  itemRowNext: { marginTop: 6 },
  check: { marginTop: 9 },
  off: { opacity: 0.55 },
  main: { flex: 1, minWidth: 0, gap: 4 },
  side: { flexShrink: 0, maxWidth: '70%', alignItems: 'flex-end', gap: 6 },
  sideBelow: { flex: 1, minWidth: 0, maxWidth: '100%' },
  sideLeft: { alignItems: 'flex-start' },
  more: { gap: 12, marginTop: 6, paddingTop: 10, paddingBottom: 6 },
  open: { width: 36, height: 36, flexShrink: 0, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  openTurned: { transform: [{ rotate: '180deg' }] },

  name: { paddingVertical: 8, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  nameSmall: { fontSize: 12, fontWeight: '400', color: colors.textMuted },
  settled: { paddingVertical: 0 },
  title: { paddingTop: 8, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  note: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  marks: { marginTop: 0 },
  review: { marginTop: 0 },
  amount: { paddingVertical: 8, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  was: { fontSize: 12, lineHeight: 16, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  wasUnder: { marginTop: -12 },
  size: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  sizeName: { flexShrink: 1, fontSize: 13, lineHeight: 20, color: colors.textSecondary },
  sizeAmount: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  sizes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sizeInput: { width: 130 },
  fields: { gap: 10 },
  hint: { marginTop: 4 },

  money: { flex: 1, minWidth: 0, gap: 8 },
  moneyLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  moneyDate: { width: 136 },
  moneyKind: { width: 112 },
  grow: { flex: 1, minWidth: 0 },
  date: { height: 36, borderRadius: radius.sm, borderColor: colors.border, fontSize: 14, lineHeight: 20 },
});
