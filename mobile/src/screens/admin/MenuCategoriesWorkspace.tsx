// Port of PWA MenuCategoryWorkspace.tsx, MenuCategoriesPage/CategoryTrashPage/MenuCategoryForm/DeleteCategorySheet
// (MenuPage.tsx), MenuCategoryFields.tsx and IngredientCategoriesPage.tsx.
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, type ViewInstance as NativeView } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { SheetScrollView } from '@/components/BottomSheet';
import { useDeletionParticles } from '@/components/DeletionParticles';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useGuardedEditorClose } from '@/components/useGuardedEditorClose';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, radius, spacing } from '@/theme';
import { balanceCategoryKey, ingredientCategoryOptions } from '@/utils/warehouseBalanceColumns';
import { RecordCard, RecordMetric, RecordSort } from './RecordCards';
import { surfaceStyles, useTableRoom } from './reportSurface';
import { WarehouseDirectoryField, WarehouseDirectorySection } from './WarehouseDirectoryTable';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import { prepStationOptions, usePrepStations } from '@/services/api/prepStations';
import { useAdminCategories, useCategoryMutations, type AdminCategory, type MenuCategoryInput } from '@/services/api/admin';
import { useCategoryTrash, useIngredientCategories, useIngredientCategoryMutations, type IngredientCategory } from '@/services/api/menuWorkspace';
import { balanceMoney, balanceQuantity } from '@/utils/warehouseBalance';
import { menuCategoryOptions } from './menuRecipeDraft';
import { MenuTaxSelect } from './MenuTaxSelect';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WarehouseInputVatReconciliation } from './WarehouseInputVat';
import { RadioRow } from './MenuListTools';
import { MenuStockCatalogue } from './MenuStockCatalogue';
import { CategoryOrderSourceFields } from './MenuOrderSourceFields';
import { shareCsv } from './print';
import {
  AddButton, ColumnSettingsButton, DialogButtons, ListLoadError, MenuDialog, printTableReport, RowActionMenu, RowIconButton,
  ToolIconButton, ToolTextButton, visibleColumns,
} from './MenuWorkspaceUi';

export function MenuCategoryWorkspace({ initialType = 'menu' }: { initialType?: 'menu' | 'ingredients' }) {
  const { canSection } = usePermissions();
  const phone = useWindowDimensions().width < 640;
  const canViewIngredients = canSection('warehouse');
  const [search, setSearch] = useState('');
  // PWA: «Категории товаров и тех. карт» and «Категории ингредиентов» are two menu entries, with no switch in the page.
  const showIngredients = canViewIngredients && initialType === 'ingredients';
  const toolbar = <View style={[surfaceStyles.toolbar, phone && surfaceStyles.toolbarPhone]}>
    <WorkspaceSearch label="Поиск категорий" value={search} onChange={setSearch} />
  </View>;
  // PWA opens «Ингредиенты» filtered by the category; natively the filtered catalogue opens in place with a way back.
  const [openedCategory, setOpenedCategory] = useState<string | null>(null);
  if (showIngredients && openedCategory !== null) return <View style={styles.flex}>
    <FastPressable accessibilityRole="button" onPress={() => setOpenedCategory(null)} style={styles.back}>
      <Text style={styles.link} translate>← Категории ингредиентов</Text>
    </FastPressable>
    <MenuStockCatalogue view="ingredients" initialCategory={openedCategory} />
  </View>;
  return showIngredients ? <IngredientCategoriesPage search={search} toolbar={toolbar} onOpenCategory={setOpenedCategory} />
    : <MenuCategoriesPage search={search} toolbar={toolbar} clearSearch={() => setSearch('')} />;
}

const categoryColumnLabels = { name: 'Название', station: 'Станция', count: 'Позиций меню' };
type CategoryColumn = keyof typeof categoryColumnLabels;
const categoryColumns: CategoryColumn[] = ['name', 'station', 'count'];
const initialCategoryColumns: CategoryColumn[] = ['name'];
const categoryWidths: Record<CategoryColumn, number> = { name: 230, station: 130, count: 130 };

function MenuCategoriesPage({ search, toolbar, clearSearch }: { search: string; toolbar: React.ReactNode; clearSearch: () => void }) {
  const t = useT();
  const categoriesQ = useAdminCategories();
  const { stations } = usePrepStations();
  const { canAction } = usePermissions();
  const editable = canAction('editMenu');
  const { reorder, update } = useCategoryMutations();
  const push = useNotifications((state) => state.push);
  const particles = useDeletionParticles();
  // PWA editor route: categories are opened by id, so a removed category shows «Категория недоступна».
  const [editor, setEditor] = useState<{ id: string } | 'new' | 'trash' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ category: AdminCategory; play?: () => void } | null>(null);
  const sorted = (categoriesQ.data ?? []).filter((category) => !category.id.startsWith('menu-root:')).sort((a, b) => a.sortOrder - b.sortOrder);
  const categoryPaths = new Map(menuCategoryOptions(sorted).map(({ value, label }) => [value, label]));
  const needle = search.trim().toLocaleLowerCase();
  const [savedColumns, saveColumns] = useColumnPreference<CategoryColumn>('menu-product-categories', []);
  const visible = visibleColumns(savedColumns, initialCategoryColumns, categoryColumns);
  const actionWidth = editable ? 88 : 0;
  // PWA: with the names alone the list fits a phone as it is; more columns turn into blocks there.
  const minWidth = visible.length === 1 ? 0 : visible.reduce((sum, key) => sum + categoryWidths[key], 32 + actionWidth);
  const { room, stretch, cards, onLayout } = useTableRoom(minWidth);
  const rows = sorted.filter((category) => (categoryPaths.get(category.id) ?? category.name).toLocaleLowerCase().includes(needle));
  const stationNames = new Map<string, string>(prepStationOptions(stations).map((station) => [station.value, t(station.label)]));
  for (const station of stations) stationNames.set(station.id, station.isBuiltIn ? t(station.name) : station.name);
  async function move(categoryId: string, offset: number) {
    const index = sorted.findIndex((category) => category.id === categoryId), destination = index + offset;
    if (index < 0 || destination < 0 || destination >= sorted.length) return;
    const ids = sorted.map((category) => category.id);
    [ids[index], ids[destination]] = [ids[destination], ids[index]];
    try { await reorder.mutateAsync(ids); }
    catch (failure) { push({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
  }
  if (editor === 'trash') return editable ? <CategoryTrashPage onClose={() => setEditor(null)} />
    : <WarehouseWorkspace title="Корзина категорий" onClose={() => setEditor(null)}>
      <View style={styles.pageContent}>
        <Text accessibilityRole="alert" style={styles.cellText} translate>У вас нет доступа к восстановлению категорий.</Text>
      </View>
    </WarehouseWorkspace>;
  const editingId = editor && editor !== 'new' ? editor.id : null;
  const editingIndex = editingId ? sorted.findIndex(({ id }) => id === editingId) : -1;
  const editing = editingIndex >= 0 ? sorted[editingIndex] : null;
  const position = editingIndex + 1 || 1;
  const widthOf = (key: CategoryColumn) => key !== 'name' ? categoryWidths[key]
    : minWidth ? categoryWidths.name + stretch : room - 32 - actionWidth;
  const nameOf = (category: AdminCategory) => <FastPressable accessibilityRole="button" style={styles.nameCell} onPress={() => setEditor({ id: category.id })}>
    <Text style={styles.link} numberOfLines={2}>{categoryPaths.get(category.id) ?? category.name}
      {!category.isActive ? <Text style={styles.muted}>{'  ' + t('Скрыта')}</Text> : null}</Text>
  </FastPressable>;
  const stationOf = (category: AdminCategory) => stationNames.get(category.prepStation) ?? category.prepStation;
  const actionsOf = (category: AdminCategory) => editable ? <>
    <RowIconButton label={`${t('Изменить категорию')} ${category.name}`} onPress={() => setEditor({ id: category.id })} />
    <RowActionMenu label={`${t('категория')} ${category.name}`} title={category.name} disabled={reorder.isPending || update.isPending}
      actions={[...(sorted[0]?.id === category.id ? [] : [{ value: 'up', label: 'Поднять выше' }]),
        ...(sorted.at(-1)?.id === category.id ? [] : [{ value: 'down', label: 'Опустить ниже' }]),
        { value: 'visibility', label: category.isActive ? 'Скрыть с кассы' : 'Показать на кассе' },
        { value: 'delete', label: 'Удалить' }]}
      onAction={(action) => {
        if (action === 'delete') setDeleteTarget({ category, play: particles.capture(category.id) });
        else if (action === 'up') void move(category.id, -1);
        else if (action === 'down') void move(category.id, 1);
        else if (action === 'visibility') update.mutate({ id: category.id, isActive: !category.isActive }, {
          onError: (error) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() }),
        });
      }} />
  </> : null;
  if (editor === 'new' && editable) return <MenuCategoryForm key="new" onClose={() => setEditor(null)} />;
  if (editing) return <MenuCategoryForm key={editing.id} category={editing} position={position} categoryCount={sorted.length} onClose={() => setEditor(null)} />;
  if (editingId) return <WarehouseWorkspace title="Категория" onClose={() => setEditor(null)} pending={categoriesQ.isPending}>
    <View style={styles.pageContent}>{categoriesQ.isError
      ? <ListLoadError error={categoriesQ.error} onRetry={() => void categoriesQ.refetch()} pending={categoriesQ.isFetching} />
      : <Text style={styles.secondaryText} translate>Категория недоступна.</Text>}</View>
  </WarehouseWorkspace>;
  return <View style={styles.flex}>
    <WorkspaceHeaderCount count={categoriesQ.isSuccess ? rows.length : undefined} />
    <WorkspaceHeaderActions><View style={styles.headerActions}>
      <ColumnSettingsButton columns={visible} available={categoryColumns} resetColumns={initialCategoryColumns} label={(key) => categoryColumnLabels[key]}
        onChange={(values, reset) => saveColumns(reset ? [] : values)} />
      {editable ? <ToolTextButton catalogue icon="trash" label="Корзина" onPress={() => setEditor('trash')} /> : null}
      {editable ? <AddButton accessibilityLabel="Добавить категорию" onPress={() => setEditor('new')} /> : null}
    </View></WorkspaceHeaderActions>
    <SheetScrollView contentContainerStyle={surfaceStyles.page} keyboardShouldPersistTaps="handled">
      <View style={surfaceStyles.surface} onLayout={onLayout}>
        {toolbar}
        {categoriesQ.isPending ? <AdminLoadingSkeleton /> : categoriesQ.isError ? <View style={styles.inset}>
          <ListLoadError error={categoriesQ.error} onRetry={() => void categoriesQ.refetch()} pending={categoriesQ.isFetching} /></View> : <>
          {cards ? rows.map((category, index) => <View key={category.id} ref={(row: NativeView | null) => particles.register(category.id, row)} collapsable={false}>
            <RecordCard first={index === 0} title={nameOf(category)} trailing={actionsOf(category)}>
              {visible.slice(1).map((key) => <RecordMetric key={key} label={categoryColumnLabels[key]} value={key === 'station' ? stationOf(category) : category._count.dishes} />)}
            </RecordCard>
          </View>) : <ScrollView horizontal showsHorizontalScrollIndicator={false}><View style={{ width: Math.max(room, minWidth) }}>
            <View style={styles.headRow}>
              {visible.map((key) => <Text key={key} style={[styles.heading, key === 'count' && styles.right, { width: widthOf(key) }]} translate>{categoryColumnLabels[key]}</Text>)}
            </View>
            {rows.map((category) => <View key={category.id} ref={(row: NativeView | null) => particles.register(category.id, row)} collapsable={false} style={styles.row}>
              {visible.map((key) => <View key={key} style={{ width: widthOf(key) }}>{key === 'name' ? nameOf(category)
                : <Text style={[styles.cellText, key === 'count' && styles.right]} numberOfLines={2}>{key === 'station' ? stationOf(category) : category._count.dishes}</Text>}</View>)}
              {editable ? <View style={[styles.actions, { width: actionWidth }]}>{actionsOf(category)}</View> : null}
            </View>)}
          </View></ScrollView>}
          {!rows.length ? <View style={styles.empty}>
            <Text style={styles.emptyText} translate>{search ? 'Категории по этому запросу не найдены'
              : editable ? 'Добавьте первую категорию товаров и блюд' : 'Категорий пока нет'}</Text>
            {search ? <FastPressable accessibilityRole="button" onPress={clearSearch}><Text style={styles.link} translate>Сбросить поиск</Text></FastPressable> : null}
          </View> : null}
        </>}
      </View>
    </SheetScrollView>
    {deleteTarget ? <DeleteCategorySheet category={deleteTarget.category} categories={sorted} onRemoved={deleteTarget.play}
      onDone={() => setDeleteTarget(null)} /> : null}
    {particles.overlay}
  </View>;
}

const trashWidths = [180, 120, 140, 200];

function CategoryTrashPage({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { list, restore } = useCategoryTrash();
  const { cards, stretch, onLayout } = useTableRoom(trashWidths.reduce((sum, width) => sum + width, 0));
  const push = useNotifications((state) => state.push);
  type TrashRow = NonNullable<typeof list.data>[number];
  const archivedAt = (value: string) => new Date(value).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', dateStyle: 'short', timeStyle: 'short' });
  const restoreOf = (row: TrashRow) => row.parentInTrash
    ? <Text style={[styles.mutedText, styles.right]}>{t('Сначала восстановите')} «{row.parentInTrash}»</Text>
    : <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Восстановить категорию')} ${row.name}`} disabled={restore.isPending}
      onPress={() => restore.mutate(row.id, { onSuccess: () => push({ message: `Категория «${row.name}» восстановлена`, type: 'success', at: new Date().toISOString() }) })}>
      <Text style={styles.link} translate>Восстановить</Text>
    </FastPressable>;
  return <WarehouseWorkspace title="Корзина категорий" onClose={onClose}>
    <ScrollView contentContainerStyle={styles.pageContent}>
      <Text style={styles.mutedText} translate>Категории со вложенными разделами и позициями можно восстановить в течение 30 дней после удаления.</Text>
      {list.isPending ? <AdminLoadingSkeleton /> : list.isError ? <ListLoadError error={list.error} pending={list.isFetching} onRetry={() => void list.refetch()} />
        : !list.data.length ? <Text style={styles.cellText} translate>Корзина пуста</Text> : <View onLayout={onLayout}>
          {cards ? list.data.map((row, index) => <RecordCard key={row.id} first={index === 0} title={row.name}>
            <RecordMetric label="Позиций меню" value={row.itemCount} />
            <RecordMetric label="Дата удаления" value={archivedAt(row.archivedAt)} />
            <View style={styles.trashTail}>{restoreOf(row)}</View>
          </RecordCard>) : <>
            <View style={styles.headRow}>
              {['Категория', 'Позиций меню', 'Дата удаления'].map((label, index) => <Text key={label} translate
                style={[styles.heading, index === 1 && styles.right, { width: trashWidths[index] + (index ? 0 : stretch - 56) }]}>{label}</Text>)}
            </View>
            {list.data.map((row) => <View key={row.id} style={styles.row}>
              <Text style={[styles.name, { width: trashWidths[0] + stretch - 56 }]}>{row.name}</Text>
              <Text style={[styles.cellText, styles.right, { width: trashWidths[1] }]}>{row.itemCount}</Text>
              <Text style={[styles.cellText, { width: trashWidths[2] }]}>{archivedAt(row.archivedAt)}</Text>
              <View style={[styles.trashTail, { width: trashWidths[3] }]}>{restoreOf(row)}</View>
            </View>)}
          </>}
        </View>}
      {restore.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(restore.error)}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

/** PWA MenuCategoryFields draft: parent, tax mode and the order sources that hide the category. */
export function useMenuCategoryDraft(category?: AdminCategory) {
  const initialTax = !category || category.taxMode === 'inherit' ? '' : category.taxId ?? 'exempt';
  const [parentId, setParentId] = useState(category?.parentId ?? '');
  const [tax, setTax] = useState(initialTax);
  const [sourceVisibility, setSourceVisibility] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((category?.sourceRules ?? []).map(({ sourceId, visible }) => [sourceId, !visible])));
  function input(): Omit<MenuCategoryInput, 'name'> {
    const fields: Omit<MenuCategoryInput, 'name'> = {};
    if (!category || parentId !== (category.parentId ?? '')) fields.parentId = parentId || null;
    if (!category || tax !== initialTax) {
      fields.taxMode = tax === '' ? 'inherit' : tax === 'exempt' ? 'none' : 'explicit';
      if (fields.taxMode === 'explicit') fields.taxId = tax;
    }
    // Only changed rows are sent: an older server without order sources never receives the field.
    const sourceRules = Object.entries(sourceVisibility).flatMap(([sourceId, hidden]) => {
      const visible = category?.sourceRules?.find((rule) => rule.sourceId === sourceId)?.visible ?? true;
      return visible === !hidden ? [] : [{ sourceId, visible: !hidden }];
    });
    if (sourceRules.length) fields.sourceRules = sourceRules;
    return fields;
  }
  return { parentId, setParentId, tax, setTax, sourceVisibility, setSourceVisibility, input };
}

/** `directory`: the category's own page, where everything but the parent is under «Дополнительные параметры». */
export function MenuCategoryFields({ draft, editingId, disabled, directory = false, children }: {
  draft: ReturnType<typeof useMenuCategoryDraft>; editingId?: string; disabled: boolean; directory?: boolean; children?: React.ReactNode;
}) {
  const wide = useWindowDimensions().width >= 768;
  const [expanded, setExpanded] = useState(false);
  const categories = useAdminCategories();
  const items = categories.data ?? [];
  const parent = draft.parentId ? items.find((category) => category.id === draft.parentId)
    : items.find((category) => category.id.startsWith('menu-root:'));
  const parentSelect = <>
    <AnchoredSelectScope>
      <Select title="Родительская категория" value={draft.parentId} onChange={draft.setParentId} searchable
        disabled={disabled || categories.isPending || categories.isError}
        options={[{ value: '', label: 'Главный экран' }, ...menuCategoryOptions(items, { excludeId: editingId }).map((option) => ({ ...option, translate: false }))]} />
    </AnchoredSelectScope>
    {categories.isError ? <FastPressable accessibilityRole="button" onPress={() => void categories.refetch()}>
      <Text style={styles.link} translate>Загрузить категории повторно</Text></FastPressable> : null}
  </>;
  const options = <>
    <MenuTaxSelect title="Налог категории" value={draft.tax} onChange={draft.setTax} inherit parentCategory categoryTaxId={parent?.taxId} disabled={disabled} />
    <CategoryOrderSourceFields disabled={disabled} hidden={draft.sourceVisibility}
      onChange={(sourceId, visible) => draft.setSourceVisibility((current) => ({ ...current, [sourceId]: !visible }))} />
    {children}
  </>;
  if (!directory) return <>{parentSelect}{options}</>;
  return <>
    <WarehouseDirectoryField label="Категория" wide={wide}>{parentSelect}</WarehouseDirectoryField>
    <WarehouseDirectorySection label="Дополнительные параметры" expanded={expanded} onPress={() => setExpanded(!expanded)} />
    {expanded ? options : null}
  </>;
}

function MenuCategoryForm({ category, position = 1, categoryCount = 1, onClose }: {
  category?: AdminCategory; position?: number; categoryCount?: number; onClose: () => void;
}) {
  const t = useT();
  const { create, update } = useCategoryMutations();
  const { stations } = usePrepStations();
  const { canAction } = usePermissions();
  const editable = canAction('editMenu');
  const push = useNotifications((state) => state.push);
  const wide = useWindowDimensions().width >= 768;
  const [name, setName] = useState(category?.name ?? '');
  const draft = useMenuCategoryDraft(category);
  const [selectedStation, setSelectedStation] = useState(category?.prepStation);
  const prepStation = selectedStation ?? stations.find((station) => station.isActive)?.id ?? 'none';
  const [initialPosition] = useState(position);
  const [newPosition, setNewPosition] = useState(String(position));
  const [error, setError] = useState('');
  const pending = create.isPending || update.isPending;
  const snapshot = JSON.stringify([name, selectedStation, newPosition, draft.input()]);
  const [baseline] = useState(snapshot);
  const saving = React.useRef(false);
  const guarded = useGuardedEditorClose(editable && snapshot !== baseline, onClose);
  const close = () => { if (!pending && !saving.current) guarded.close(); };
  async function save(closeAfter = true): Promise<boolean> {
    if (!editable || pending || saving.current) return false;
    if (!name.trim()) { setError('Поле «Название» обязательно для заполнения.'); return false; }
    const nextPosition = Number(newPosition);
    if (category && (!Number.isInteger(nextPosition) || nextPosition < 1 || nextPosition > categoryCount)) {
      setError(`Укажите позицию от 1 до ${categoryCount}.`);
      return false;
    }
    saving.current = true;
    setError('');
    try {
      const body = { name: name.trim(), prepStation, ...draft.input() };
      if (category) await update.mutateAsync({ id: category.id, ...body, ...(nextPosition !== initialPosition ? { position: nextPosition } : {}) });
      else await create.mutateAsync(body);
      push({ message: 'Категория сохранена', type: 'success', at: new Date().toISOString() });
      guarded.markSaved();
      if (closeAfter) onClose();
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    } finally {
      saving.current = false;
    }
  }
  const title = category ? (editable ? 'Редактирование категории' : 'Категория') : 'Добавление категории';
  // PWA MenuCategoryForm: a page with «Сохранить» first; the station and the position are among the extra parameters.
  return <WarehouseWorkspace title={title} onClose={close} footer={<View style={styles.formActions}>
    {editable ? <Button title={pending ? 'Сохранение…' : 'Сохранить'} size="md" disabled={pending} onPress={() => void save()} /> : null}
    <Button title={editable ? 'Отмена' : 'Закрыть'} variant="secondary" size="md" disabled={pending} onPress={close} />
  </View>}>
    <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled">
      <View pointerEvents={editable && !pending ? 'auto' : 'none'} style={styles.form}>
        <WarehouseDirectoryField label="Название" wide={wide}>
          <TextInput style={[styles.input, !!error && !name.trim() && styles.inputInvalid]} accessibilityLabel={t('Название категории')} value={name} maxLength={60}
            onChangeText={(value) => { setName(value); setError(''); }} autoFocus={editable && !category} />
        </WarehouseDirectoryField>
        <MenuCategoryFields directory editingId={category?.id} draft={draft} disabled={!editable || pending}>
          <WarehouseDirectoryField label="Станция" wide={wide}>
            <AnchoredSelectScope><Select title="Станция категории" value={prepStation} onChange={setSelectedStation}
              options={prepStationOptions(stations, prepStation)} disabled={!editable || pending} /></AnchoredSelectScope>
          </WarehouseDirectoryField>
          {category ? <WarehouseDirectoryField label="Позиция в списке" wide={wide}>
            <View style={styles.positionRow}>
              <TextInput style={[styles.input, styles.positionInput]} accessibilityLabel={t('Позиция в списке')} keyboardType="number-pad"
                value={newPosition} onChangeText={setNewPosition} />
              <Text style={styles.mutedText}>{t('из')} {categoryCount}</Text>
            </View>
          </WarehouseDirectoryField> : null}
        </MenuCategoryFields>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

function ModalField({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={styles.field}><Text style={styles.fieldLabel} translate>{label}</Text>{children}</View>;
}

function DeleteCategorySheet({ category, categories, onRemoved, onDone }: {
  category: AdminCategory; categories: AdminCategory[]; onRemoved?: () => void; onDone: () => void;
}) {
  const t = useT();
  const { remove } = useCategoryMutations();
  const push = useNotifications((state) => state.push);
  const moveOptions = menuCategoryOptions(categories).filter(({ value }) => value !== category.id);
  const [strategy, setStrategy] = useState<'move' | 'delete'>('delete');
  const [targetId, setTargetId] = useState('');
  const [error, setError] = useState('');
  const childrenByParent = new Map<string, AdminCategory[]>();
  for (const item of categories) {
    if (!item.parentId) continue;
    childrenByParent.set(item.parentId, [...(childrenByParent.get(item.parentId) ?? []), item]);
  }
  const archivedIds = new Set([category.id]);
  let archivedPositions = category._count.dishes;
  for (const id of archivedIds) {
    for (const child of childrenByParent.get(id) ?? []) {
      if (archivedIds.has(child.id)) continue;
      archivedIds.add(child.id);
      archivedPositions += child._count.dishes;
    }
  }
  const hasDishes = category._count.dishes > 0;
  const canDelete = strategy === 'delete' || !!targetId;
  async function run() {
    if (!canDelete || remove.isPending) return;
    setError('');
    try {
      await remove.mutateAsync({ id: category.id, strategy, targetCategoryId: strategy === 'move' ? targetId : undefined });
      onRemoved?.();
      push({ message: 'Категория перемещена в корзину', type: 'danger', at: new Date().toISOString() });
      onDone();
    } catch (failure) { setError(apiError(failure)); }
  }
  return <MenuDialog title="Удалить категорию" dismissible={!remove.isPending} onClose={() => { if (!remove.isPending) onDone(); }} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={onDone} style={styles.flex} />
    <Button title={strategy === 'move' ? 'Перенести и удалить категорию' : 'Переместить в корзину'} variant="danger" fontWeight="600"
      disabled={!canDelete} loading={remove.isPending} onPress={() => void run()} style={styles.flex} />
  </DialogButtons>}>
    <Text style={styles.secondaryText}>{t('Удалить категорию')} «{category.name}»?</Text>
    <Text style={styles.mutedText} translate>Восстановить категорию из корзины можно в течение 30 дней.</Text>
    <Text style={styles.secondaryText}>{strategy === 'delete' ? `Позиций в корзину: ${archivedPositions}. Подкатегорий: ${archivedIds.size - 1}.`
      : `Позиций для переноса: ${category._count.dishes}. В корзину попадёт только выбранная категория.`}</Text>
    {strategy === 'move' && archivedIds.size > 1 ? <Text style={styles.secondaryText}>
      Подкатегории со своими позициями переместятся в «{categories.find((item) => item.id === category.parentId)?.name ?? 'Главный экран'}».</Text> : null}
    {hasDishes ? <>
      <Text style={styles.mutedText} translate>История заказов и чеки сохранятся.</Text>
      <View accessibilityRole="radiogroup" style={styles.radios}>
        <Text style={styles.legend} translate>Что сделать с позициями?</Text>
        <RadioRow checked={strategy === 'move'} label="Перенести в другую категорию" disabled={remove.isPending} onPress={() => setStrategy('move')} />
        {strategy === 'move' ? <AnchoredSelectScope><Select title="Категория для переноса" value={targetId} onChange={setTargetId} searchable
          placeholder="Выберите категорию" disabled={remove.isPending}
          options={[{ value: '__main_screen__', label: 'Главный экран' }, ...moveOptions.map((option) => ({ ...option, translate: false }))]} /></AnchoredSelectScope> : null}
        <RadioRow checked={strategy === 'delete'} label="Переместить категорию и её позиции в корзину" disabled={remove.isPending} onPress={() => setStrategy('delete')} />
      </View>
    </> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </MenuDialog>;
}

// ---------- Категории ингредиентов ----------
const ingredientLabels = { name: 'Категория', count: 'Кол-во ингредиентов', stock: 'Остатки на всех складах', value: 'Учётная стоимость остатков',
  withVat: 'Стоимость остатков с НДС' };
type IngredientColumn = keyof typeof ingredientLabels;
const ingredientWidths: Record<IngredientColumn, number> = { name: 200, count: 130, stock: 190, value: 170, withVat: 170 };
const stockUnits = { kg: 'кг', l: 'л', pcs: 'шт.' };

function stockText(stock?: IngredientCategory['stockByUnit']) {
  return (Object.keys(stockUnits) as Array<keyof typeof stockUnits>).flatMap((key) =>
    stock?.[key] ? [balanceQuantity(stock[key], stockUnits[key])] : []).join(' · ') || '—';
}
function compareValues(a: number | null | undefined, b: number | null | undefined, direction: number) {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  return (a - b) * direction;
}

export function IngredientCategoriesPage({ search, toolbar, onOpenCategory }: {
  search: string; toolbar?: React.ReactNode; onOpenCategory?: (filter: string) => void;
}) {
  const t = useT();
  const query = useIngredientCategories(true, true);
  const { save: rename, remove } = useIngredientCategoryMutations();
  const { canAction } = usePermissions();
  const push = useNotifications((state) => state.push);
  const wide = useWindowDimensions().width >= 768;
  const canManage = canAction('warehouseSettings');
  const canSeeCosts = canAction('warehouseCosts');
  // PWA: «Стоимость остатков с НДС» by default, the book value «Учётная стоимость остатков» optional.
  const defaults: IngredientColumn[] = canSeeCosts ? ['name', 'count', 'stock', 'withVat', 'value'] : ['name', 'count', 'stock'];
  const resetColumns = defaults.filter((column) => column !== 'value');
  const [savedColumns, saveColumns] = useColumnPreference<IngredientColumn>('ingredient-categories', []);
  const columns = visibleColumns(savedColumns, resetColumns, defaults);
  const [inputVat, setInputVat] = useState(false);
  const [sortBy, setSortBy] = useState<IngredientColumn>('name');
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');
  // A category is edited by its id: two may share a name. A name alone (an older server) that matches several asks which one.
  const [editing, setEditing] = useState<{ id?: string; name: string } | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<IngredientCategory | null>(null);
  const [removeIngredients, setRemoveIngredients] = useState(false);
  const sortColumn = (sortBy === 'count' || sortBy === 'value' || sortBy === 'withVat') && columns.includes(sortBy) ? sortBy : 'name';
  const direction = sort === 'desc' ? -1 : 1;
  const searchText = search.trim().toLocaleLowerCase('ru');
  const rows = (query.data ?? []).filter(({ name: value }) => value.toLocaleLowerCase('ru').includes(searchText)).sort((a, b) => {
    const byName = a.name.localeCompare(b.name, 'ru');
    if (sortColumn === 'name') return byName * direction;
    if (sortColumn === 'count') return (a.count - b.count) * direction || byName;
    if (sortColumn === 'withVat') return compareValues(a.stockValueWithVat, b.stockValueWithVat, direction) || byName;
    return compareValues(a.stockValue, b.stockValue, direction) || byName;
  });
  const totalCount = rows.reduce((sum, row) => sum + row.count, 0);
  const totalValue = rows.every(({ stockValue }) => stockValue != null) ? rows.reduce((sum, row) => sum + (row.stockValue ?? 0), 0) : null;
  const moneyText = (value: number | null | undefined) => value == null ? 'Не рассчитана' : balanceMoney(value);
  const labelById = new Map(ingredientCategoryOptions(query.data ?? []).map((option) => [option.value, option.label]));
  const labelOf = (row: IngredientCategory) => labelById.get(row.id ?? row.name) ?? row.name;
  const open = (row: IngredientCategory) => onOpenCategory?.(row.id ? balanceCategoryKey('id', row.id) : balanceCategoryKey('legacy', row.name));
  const edit = (row: IngredientCategory) => { rename.reset(); setNameError(false); setName(row.name); setEditing({ id: row.id, name: row.name }); };
  const cellText = (row: IngredientCategory, column: IngredientColumn) => column === 'name' ? labelOf(row) : column === 'count' ? String(row.count)
    : column === 'stock' ? stockText(row.stockByUnit)
      : column === 'withVat' ? row.stockValueWithVat == null ? 'Требует сверки' : moneyText(row.stockValueWithVat) : moneyText(row.stockValue);
  const totalText = (column: IngredientColumn) => column === 'name' ? 'Итого' : column === 'count' ? String(totalCount)
    : column === 'stock' ? '—' : column === 'withVat'
      ? rows.some((row) => row.stockValueWithVat == null) ? 'Требует сверки' : moneyText(rows.reduce((sum, row) => sum + (row.stockValueWithVat ?? 0), 0))
      : moneyText(totalValue);
  const minWidth = columns.reduce((sum, column) => sum + ingredientWidths[column], 32 + (canManage ? 90 : 0));
  // Phones: blocks instead of the table scrolled sideways.
  const { cards, stretch, onLayout } = useTableRoom(minWidth);
  const widthOf = (column: IngredientColumn) => ingredientWidths[column] + (column === 'name' ? stretch : 0);
  async function report(print: boolean) {
    const title = 'Категории ингредиентов';
    const headings = columns.map((column) => ingredientLabels[column]);
    const data = [...rows.map((row) => columns.map((column) => cellText(row, column))), columns.map(totalText)];
    try {
      if (print) await printTableReport(title, '', headings, data);
      else await shareCsv(title, [headings, ...data]);
    } catch (failure) { push({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
  }
  if (inputVat && canSeeCosts && canAction('warehouseReports')) return <WarehouseInputVatReconciliation onClose={() => setInputVat(false)} />;
  // PWA IngredientCategoriesPage: an open editor whose rights were revoked shows «Нет доступа».
  if (editing !== null && !canManage) return <WarehouseWorkspace title="Нет доступа" onClose={() => setEditing(null)}>
    <View style={styles.pageContent}><Text accessibilityRole="alert" style={styles.secondaryText} translate>У вас нет доступа к редактированию категорий ингредиентов.</Text></View>
  </WarehouseWorkspace>;
  if (editing !== null && canManage) {
    const matches = (query.data ?? []).filter((row) => editing.id ? row.id === editing.id : row.name === editing.name);
    if (matches.length > 1) return <WarehouseWorkspace title="Выберите категорию ингредиентов" onClose={() => setEditing(null)}>
      <View style={styles.pageContent}>
        <Text accessibilityRole="alert" style={styles.secondaryText} translate>По этой ссылке найдено несколько одноимённых категорий. Выберите нужный номер.</Text>
        {matches.map((row, index) => <FastPressable key={row.id ?? index} accessibilityRole="button" onPress={() => edit(row)}>
          <Text style={styles.link}>{labelOf(row)}</Text></FastPressable>)}
      </View>
    </WarehouseWorkspace>;
    if (query.isSuccess && !rename.isPending && !matches.length) return <WarehouseWorkspace title="Категория не найдена" onClose={() => setEditing(null)}>
      <View style={styles.pageContent}><Text style={styles.secondaryText} translate>Категория по этой ссылке не найдена. Вернитесь к списку категорий.</Text></View>
    </WarehouseWorkspace>;
    return <WarehouseWorkspace title="Редактирование категории ингредиентов" onClose={() => { if (!rename.isPending) setEditing(null); }}
      footer={<View style={styles.formActions}><Button title="Сохранить" size="md" loading={rename.isPending} onPress={() => {
        if (!name.trim()) { setNameError(true); return; }
        rename.mutate({ name: name.trim(), from: editing.name, id: editing.id }, { onSuccess: () => setEditing(null) });
      }} /></View>}>
      <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled">
        <WarehouseDirectoryField label="Название" wide={wide}>
          <TextInput style={[styles.input, nameError && styles.inputInvalid]} accessibilityLabel={t('Название категории')} value={name} maxLength={120}
            placeholder={t('Например, «Овощи» или «Мясо»')} placeholderTextColor={colors.textLight} editable={!rename.isPending}
            onChangeText={(value) => { setName(value); setNameError(false); rename.reset(); }} />
        </WarehouseDirectoryField>
        {nameError ? <Text accessibilityRole="alert" style={styles.error} translate>Поле «Название» обязательно для заполнения.</Text>
          : rename.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(rename.error)}</Text> : null}
      </ScrollView>
    </WarehouseWorkspace>;
  }
  return <View style={styles.flex}>
    <WorkspaceHeaderCount count={query.data?.length} />
    <WorkspaceHeaderActions><View style={styles.headerActions}>
            {canSeeCosts && canAction('warehouseReports') ? <ToolTextButton label="Сверка входного НДС" onPress={() => setInputVat(true)} /> : null}
            <ColumnSettingsButton columns={columns} available={defaults} resetColumns={resetColumns} label={(column) => ingredientLabels[column]}
              onChange={(selected, reset) => {
                saveColumns(reset ? [] : selected);
                if (!selected.includes(sortColumn)) { setSortBy('name'); setSort('asc'); }
              }} />
            {canAction('exportReports') ? <ToolIconButton icon="export" label="Экспорт CSV" disabled={!rows.length} onPress={() => void report(false)} /> : null}
            <ToolIconButton icon="adminPrinter" label="Печать" disabled={!rows.length} onPress={() => void report(true)} />
            {canManage ? <AddButton onPress={() => setCreating(true)} /> : null}
    </View></WorkspaceHeaderActions>
    <SheetScrollView contentContainerStyle={surfaceStyles.page} keyboardShouldPersistTaps="handled">
      <View style={surfaceStyles.surface} onLayout={onLayout}>
        {toolbar}
        {query.isPending ? <AdminLoadingSkeleton /> : query.isError ? <View style={styles.inset}>
          <ListLoadError error={query.error} onRetry={() => void query.refetch()} pending={query.isFetching} /></View>
          : cards ? <View>
            {rows.length ? <RecordSort columns={columns.filter((column) => column !== 'stock').map((key) => ({ key, label: ingredientLabels[key] }))}
              active={sortColumn} descending={direction !== 1}
              onSort={(column) => { setSortBy(column); setSort(column === sortColumn && direction === 1 ? 'desc' : 'asc'); }} /> : null}
            {rows.map((row) => <RecordCard key={row.id ?? row.name}
              title={<FastPressable accessibilityRole="button" onPress={() => open(row)} disabled={!onOpenCategory}>
                <Text style={styles.link}>{labelOf(row)}</Text></FastPressable>}
              trailing={canManage ? <>
                <RowIconButton label={`${t('Редактировать категорию')}: ${labelOf(row)}`} onPress={() => edit(row)} />
                <RowActionMenu label={labelOf(row)} title={labelOf(row)} actions={[{ value: 'delete', label: 'Удалить' }]}
                  onAction={() => { remove.reset(); setRemoveIngredients(false); setRemoving(row); }} />
              </> : undefined}>
              {columns.filter((column) => column !== 'name').map((column) => <RecordMetric key={column} label={ingredientLabels[column]} value={cellText(row, column)} />)}
            </RecordCard>)}
            {!rows.length ? <Text style={[styles.emptyText, styles.emptyPad]} translate>{search ? 'Категории не найдены' : 'Категории пока не добавлены.'}</Text> : null}
            {rows.length ? <RecordCard title={totalText('name')}>
              {columns.filter((column) => column !== 'name' && totalText(column)).map((column) => <RecordMetric key={column} label={ingredientLabels[column]} value={totalText(column)} />)}
            </RecordCard> : null}
          </View>
          : <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ width: minWidth + stretch }}>
              <View style={styles.headRow}>
                {columns.map((column) => <View key={column} style={{ width: widthOf(column) }}>
                  {column === 'stock' ? <Text style={[styles.heading, styles.right]} translate>{ingredientLabels[column]}</Text>
                    : <FastPressable accessibilityRole="button" onPress={() => {
                      setSortBy(column); setSort(column === sortColumn && direction === 1 ? 'desc' : 'asc');
                    }}><Text style={[styles.heading, column !== 'name' && styles.right]} translate>
                      {ingredientLabels[column]}{column === sortColumn ? direction === 1 ? ' ↑' : ' ↓' : ''}</Text></FastPressable>}
                </View>)}
                {canManage ? <View style={{ width: 90 }} /> : null}
              </View>
              {rows.map((row) => <View key={row.id ?? row.name} style={styles.row}>
                {columns.map((column) => <View key={column} style={{ width: widthOf(column) }}>
                  {column === 'name' ? <FastPressable accessibilityRole="button" onPress={() => open(row)} disabled={!onOpenCategory}>
                    <Text style={styles.link} numberOfLines={1}>{labelOf(row)}</Text></FastPressable>
                    : <Text style={[styles.cellText, styles.right]}>{cellText(row, column)}</Text>}
                </View>)}
                {canManage ? <View style={[styles.actions, { width: 90 }]}>
                  <RowIconButton label={`${t('Редактировать категорию')}: ${labelOf(row)}`} onPress={() => edit(row)} />
                  <RowActionMenu label={labelOf(row)} title={labelOf(row)} actions={[{ value: 'delete', label: 'Удалить' }]}
                    onAction={() => { remove.reset(); setRemoveIngredients(false); setRemoving(row); }} />
                </View> : null}
              </View>)}
              {!rows.length ? <Text style={[styles.emptyText, styles.emptyPad]} translate>{search ? 'Категории не найдены' : 'Категории пока не добавлены.'}</Text> : null}
              {rows.length ? <View style={[styles.row, styles.footRow]}>
                {columns.map((column) => <Text key={column} style={[styles.cellText, styles.strong, column !== 'name' && styles.right, { width: widthOf(column) }]}>{totalText(column)}</Text>)}
              </View> : null}
            </View>
          </ScrollView>}
      </View>
    </SheetScrollView>
    {creating ? <NewIngredientCategory onClose={() => setCreating(false)} /> : null}
    {removing ? <MenuDialog title="Удалить категорию ингредиентов?" dismissible={!remove.isPending} onClose={() => setRemoving(null)} footer={<DialogButtons>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={() => setRemoving(null)} style={styles.flex} />
      <Button title="Удалить" variant="danger" loading={remove.isPending} style={styles.flex}
        onPress={() => remove.mutate({ name: removing.name, id: removing.id, removeIngredients }, { onSuccess: () => setRemoving(null) })} />
    </DialogButtons>}>
      <Text style={styles.secondaryText}>{t('Категория')} «{labelOf(removing)}» {t('будет удалена.')}</Text>
      {removing.count > 0 ? <View accessibilityRole="radiogroup" style={styles.radios}>
        <Text style={styles.legend} translate>Что сделать с ингредиентами?</Text>
        <RadioRow checked={!removeIngredients} label="Оставить без категории" disabled={remove.isPending} onPress={() => setRemoveIngredients(false)} />
        <RadioRow checked={removeIngredients} label="Удалить из каталога" disabled={remove.isPending} onPress={() => setRemoveIngredients(true)} />
        {removeIngredients ? <Text style={styles.mutedText} translate>Удаление целиком остановится, если у ингредиента есть остаток на складе или он используется в действующей техкарте.</Text> : null}
      </View> : null}
      {remove.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(remove.error)}</Text> : null}
    </MenuDialog> : null}
  </View>;
}

export function NewIngredientCategory({ onClose, onSaved }: { onClose: () => void; onSaved?: (category: IngredientCategory) => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const { save } = useIngredientCategoryMutations();
  const saving = React.useRef(false);
  const guarded = useGuardedEditorClose(!!name.trim(), onClose);
  const close = () => { if (!saving.current) guarded.close(); };
  async function submit(closeAfter = true): Promise<boolean> {
    if (!name.trim() || saving.current) return false;
    saving.current = true;
    try {
      const category = await save.mutateAsync({ name });
      guarded.markSaved();
      onSaved?.(category);
      if (closeAfter) onClose();
      return true;
    } catch {
      return false;
    } finally {
      saving.current = false;
    }
  }
  return <MenuDialog title="Новая категория ингредиентов" dismissible={!save.isPending} onClose={close} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" disabled={save.isPending} onPress={close} style={styles.flex} />
    <Button title={save.isPending ? 'Сохранение…' : 'Добавить'} size="md" disabled={save.isPending || !name.trim()} onPress={() => void submit()} style={styles.flex} />
  </DialogButtons>}>
    <ModalField label="Название">
      <TextInput style={styles.input} accessibilityLabel={t('Название категории')} autoFocus value={name} maxLength={120}
        placeholder={t('Например, «Овощи» или «Мясо»')} placeholderTextColor={colors.textLight}
        editable={!save.isPending} onChangeText={setName} onSubmitEditing={() => void submit()} />
    </ModalField>
    {save.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(save.error)}</Text> : null}
  </MenuDialog>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  back: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, minHeight: 36, justifyContent: 'center' },
  pageContent: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  formPage: { paddingHorizontal: spacing.lg, paddingTop: 28, paddingBottom: spacing.xxl, gap: spacing.md },
  formActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  inset: { paddingHorizontal: 16 },
  headRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border },
  heading: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16, paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  footRow: { borderBottomWidth: 0 },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  cellText: { fontSize: 14, color: colors.textSecondary },
  strong: { fontWeight: '600', color: colors.textPrimary },
  right: { textAlign: 'right' },
  name: { fontSize: 14, color: colors.textPrimary },
  link: { fontSize: 14, color: colors.primary },
  muted: { fontSize: 12, color: colors.textMuted },
  mutedText: { fontSize: 14, color: colors.textMuted },
  secondaryText: { fontSize: 14, color: colors.textSecondary },
  error: { fontSize: 14, color: colors.danger },
  empty: { paddingVertical: 48, alignItems: 'center', gap: spacing.md },
  emptyText: { textAlign: 'center', fontSize: 14, color: colors.textMuted },
  emptyPad: { paddingVertical: 32 },
  trashTail: { width: '100%', alignItems: 'flex-end' },
  form: { gap: spacing.lg },
  inputInvalid: { borderColor: colors.danger },
  field: { gap: 6 },
  fieldLabel: { fontSize: 14, color: colors.textSecondary },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  positionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  positionInput: { width: 96 },
  radios: { gap: 2 },
  legend: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
});
