// Port of PWA features/admin/pages/qr/QrMenuContentPage.tsx: rows are dragged by their grip, as in the PWA (RowDrag.tsx).
import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button, Toggle } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { money } from '@/utils/format';
import { useQrMenuContent, useQrMenuContentMutations, type QrAdminCategory, type QrAdminDish } from '@/services/api/qrMenu';
import { resolveApiImage } from '../menuImage';
import { QrCategoryEditor, QrDishEditor } from './QrMenuEditors';
import { PhotoGlyph, QrEmpty } from './qrUi';
import { DragRow, RowGrip, useRowDrag } from './RowDrag';
import { inOrder } from './rowOrder';
import { useQrEditable, useQrNotify } from './useQrSettingsDraft';

type StateFilter = '' | 'shown' | 'hidden' | 'noPhoto' | 'noDescription';

const STATE_FILTERS: { value: StateFilter; label: string }[] = [
  { value: '', label: 'Все позиции' },
  { value: 'shown', label: 'Показываются' },
  { value: 'hidden', label: 'Скрытые' },
  { value: 'noPhoto', label: 'Без фото' },
  { value: 'noDescription', label: 'Без описания' },
];

const CATEGORY_GROUP = 'categories';
const dishGroup = (categoryId: string) => `dishes:${categoryId}`;

function moved(ids: string[], id: string, delta: number): string[] | null {
  const index = ids.indexOf(id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= ids.length) return null;
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** «Меню»: что показывать гостю, в каком порядке и с какими фото и описаниями. Устроено как «Меню» в Poster QR. */
export function QrMenuContentPage() {
  const t = useT();
  const editable = useQrEditable();
  const query = useQrMenuContent();
  const mutations = useQrMenuContentMutations();
  const notify = useQrNotify();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stateFilter, setStateFilter] = useState<StateFilter>('');
  // null — меню ещё грузится; после загрузки раскрыта первая категория.
  const [opened, setOpened] = useState<Set<string> | null>(null);
  const [dishEditor, setDishEditor] = useState<string | null>(null);
  const [categoryEditor, setCategoryEditor] = useState<string | null>(null);
  // PWA: the filters stand in one row and the dish photos are larger from 641 px.
  const wide = useWindowDimensions().width > 640;

  const saveOrder = (group: string, ids: string[]) => {
    const request = group === CATEGORY_GROUP ? mutations.orderCategories : mutations.orderDishes;
    request.mutate(ids, { onError: notify.error, onSettled: () => drag.settled(ids) });
  };
  const drag = useRowDrag(saveOrder);
  const dropped = drag.order;

  const dishesByCategory = useMemo(() => {
    const map = new Map<string, QrAdminDish[]>();
    for (const dish of query.data?.dishes ?? []) {
      const list = map.get(dish.categoryId);
      if (list) list.push(dish);
      else map.set(dish.categoryId, [dish]);
    }
    for (const [categoryId, list] of map) {
      if (dropped?.group === dishGroup(categoryId)) map.set(categoryId, inOrder(list, dropped.ids));
    }
    return map;
  }, [query.data, dropped]);
  const categories = useMemo(() => {
    const list = (query.data?.categories ?? []).filter((category) => dishesByCategory.has(category.id));
    return dropped?.group === CATEGORY_GROUP ? inOrder(list, dropped.ids) : list;
  }, [query.data, dishesByCategory, dropped]);

  // Раскрытую категорию запоминаем сразу: иначе при перестановке раскрылась бы другая, вставшая первой.
  const firstCategoryId = categories[0]?.id;
  useEffect(() => {
    if (firstCategoryId) setOpened((current) => current ?? new Set([firstCategoryId]));
  }, [firstCategoryId]);

  const needle = search.trim().toLowerCase();
  const filtering = !!(needle || categoryFilter || stateFilter);
  const sortable = editable && !filtering;

  const fits = (dish: QrAdminDish, category: QrAdminCategory) => {
    const shown = dish.qrVisible && category.qrVisible;
    if (stateFilter === 'shown' && !shown) return false;
    if (stateFilter === 'hidden' && shown) return false;
    if (stateFilter === 'noPhoto' && dish.imageUrl) return false;
    if (stateFilter === 'noDescription' && dish.description?.trim()) return false;
    if (!needle) return true;
    return dish.name.toLowerCase().includes(needle) || (category.pathLabel || category.name).toLowerCase().includes(needle);
  };

  const groups = categories
    .filter((category) => !categoryFilter || category.id === categoryFilter)
    .map((category) => {
      const all = dishesByCategory.get(category.id) ?? [];
      return { category, all, dishes: filtering ? all.filter((dish) => fits(dish, category)) : all };
    })
    .filter((group) => !filtering || group.dishes.length > 0);

  const isOpen = (id: string) => filtering || (opened ? opened.has(id) : id === firstCategoryId);
  const toggleOpen = (id: string) => {
    const next = new Set(opened ?? (firstCategoryId ? [firstCategoryId] : []));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpened(next);
  };
  const reset = () => {
    setSearch('');
    setCategoryFilter('');
    setStateFilter('');
  };

  const editedDish = dishEditor ? query.data?.dishes.find((dish) => dish.id === dishEditor) : undefined;
  const editedCategory = categoryEditor ? categories.find((category) => category.id === categoryEditor) : undefined;

  return (
    <SettingsGate query={query}>
      {() => {
        if (categories.length === 0) {
          return <View style={styles.page}>
            <QrEmpty title="В меню пока нет блюд" text="Добавьте товары и техкарты в разделе «Меню» — они появятся здесь." />
          </View>;
        }
        const categoryIds = categories.map((category) => category.id);
        return (
          <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" {...drag.scrollProps}>
            <View style={[styles.filters, wide && styles.filtersWide]}>
              <View style={[styles.search, wide && styles.searchWide]}>
                <PwaIcon name="search" size={15} color={colors.textMuted} />
                <TextInput accessibilityLabel="Быстрый поиск" value={search} onChangeText={setSearch} placeholder="Быстрый поиск"
                  style={styles.searchInput} returnKeyType="search" autoCorrect={false} />
                {search ? <FastPressable accessibilityRole="button" accessibilityLabel="Очистить поиск" hitSlop={8} onPress={() => setSearch('')}>
                  <PwaIcon name="close" size={14} color={colors.textMuted} strokeWidth={2} />
                </FastPressable> : null}
              </View>
              <View style={styles.selects}>
                <Select
                  style={wide ? styles.selectWide : styles.select}
                  textStyle={styles.selectText}
                  title="Категория"
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  options={[{ value: '', label: 'Все категории' },
                    ...categories.map((category) => ({ value: category.id, label: category.pathLabel || category.name, translate: false }))]}
                />
                <Select<StateFilter>
                  style={wide ? styles.selectWide : styles.select}
                  textStyle={styles.selectText}
                  title="Фильтры"
                  value={stateFilter}
                  placeholder="Фильтры"
                  onChange={setStateFilter}
                  // Пока фильтр не выбран, в поле стоит подпись «Фильтры», а пункт «Все позиции» не нужен.
                  options={STATE_FILTERS.filter((option) => option.value || stateFilter)}
                />
              </View>
              <Button title="Сбросить фильтры" variant="secondary" size="md" disabled={!filtering} onPress={reset} style={styles.reset} />
            </View>

            <View style={styles.treeHead}>
              <Text style={styles.treeHeadText} translate>Категории и продукты</Text>
              <Text style={styles.treeHeadText} translate>Показывать</Text>
            </View>

            {groups.length === 0 ? (
              <QrEmpty title="Ничего не найдено" text="Измените запрос или сбросьте фильтры." />
            ) : (
              <View style={styles.tree}>
                {groups.map(({ category, all, dishes }) => {
                  const title = category.pathLabel || category.name;
                  const expanded = isOpen(category.id);
                  const dishIds = all.map((dish) => dish.id);
                  const position = categoryIds.indexOf(category.id);
                  return (
                    <DragRow key={category.id} rows={drag.controller} group={CATEGORY_GROUP} id={category.id} position={position}>
                    <View style={[styles.group, position > 0 && styles.groupBorder]}>
                      <View style={styles.categoryRow}>
                        <RowGrip rows={drag.controller} group={CATEGORY_GROUP} ids={categoryIds} id={category.id} label={title} hidden={!sortable}
                          onNudge={(delta) => {
                            const next = moved(categoryIds, category.id, delta);
                            if (next) saveOrder(CATEGORY_GROUP, next);
                          }} />
                        <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Изменить')}: ${title}`} hitSlop={4} style={styles.edit}
                          onPress={() => setCategoryEditor(category.id)}>
                          <PwaIcon name="pencil" size={18} color={colors.textSecondary} />
                        </FastPressable>
                        <FastPressable accessibilityRole="button" accessibilityState={{ expanded }} style={[styles.fold, !category.qrVisible && styles.hidden]}
                          onPress={() => toggleOpen(category.id)}>
                          <View style={expanded ? styles.foldOpen : undefined}><PwaIcon name="chevronRight" size={16} color={colors.textPrimary} strokeWidth={2.4} /></View>
                          <Text style={styles.categoryName}>{title}</Text>
                        </FastPressable>
                        <Toggle
                          checked={category.qrVisible}
                          disabled={!editable}
                          accessibilityLabel={`${t('Показывать гостю')}: ${title}`}
                          onChange={(visible) => mutations.showCategory.mutate({ id: category.id, visible }, { onError: notify.error })}
                        />
                      </View>
                      {expanded ? dishes.map((dish, dishIndex) => {
                        const image = resolveApiImage(dish.imageUrl);
                        // У блюда с вариантами своей цены нет — показываем самую низкую из вариантов.
                        const price = dish.variants.length > 0
                          ? `${t('от')} ${money(Math.min(...dish.variants.map((variant) => Number(variant.price))))}`
                          : money(dish.price);
                        const note = dish.isSet ? t('Сет — гостю не показывается') : !dish.isAvailable ? t('В стоп-листе') : null;
                        const index = dishIds.indexOf(dish.id);
                        return (
                          <DragRow key={dish.id} rows={drag.controller} group={dishGroup(category.id)} id={dish.id} position={index}>
                          <View style={styles.dishRow}>
                            <View pointerEvents="none" style={[styles.branch, wide && styles.branchWide, dishIndex === dishes.length - 1 && styles.branchLast]} />
                            <View pointerEvents="none" style={[styles.twig, wide && styles.branchWide]} />
                            <RowGrip rows={drag.controller} group={dishGroup(category.id)} ids={dishIds} id={dish.id} label={dish.name} hidden={!sortable}
                              onNudge={(delta) => {
                                const next = moved(dishIds, dish.id, delta);
                                if (next) saveOrder(dishGroup(category.id), next);
                              }} />
                            <FastPressable accessibilityRole="button" disabled={dish.isSet}
                              style={[styles.dish, wide && styles.dishWide, (!dish.qrVisible || !category.qrVisible) && styles.hidden]} onPress={() => setDishEditor(dish.id)}>
                              {image ? <Image source={{ uri: image }} style={[styles.thumb, wide && styles.thumbWide]} />
                                : <View style={[styles.thumb, wide && styles.thumbWide]}><PhotoGlyph /></View>}
                              <View style={styles.dishText}>
                                <Text style={styles.dishName}>{dish.name}</Text>
                                <Text style={styles.dishMeta}>{[price, note].filter(Boolean).join(' · ')}</Text>
                              </View>
                            </FastPressable>
                            <Toggle
                              checked={dish.qrVisible}
                              disabled={!editable}
                              accessibilityLabel={`${t('Показывать гостю')}: ${dish.name}`}
                              onChange={(visible) => mutations.showDish.mutate({ id: dish.id, visible }, { onError: notify.error })}
                            />
                          </View>
                          </DragRow>
                        );
                      }) : null}
                    </View>
                    </DragRow>
                  );
                })}
              </View>
            )}
            {editedDish ? <QrDishEditor key={editedDish.id} dish={editedDish} editable={editable} onClose={() => setDishEditor(null)} /> : null}
            {editedCategory ? <QrCategoryEditor key={editedCategory.id} category={editedCategory} editable={editable} onClose={() => setCategoryEditor(null)} /> : null}
          </ScrollView>
        );
      }}
    </SettingsGate>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 12, paddingBottom: 32 },
  filters: { gap: 12, padding: 12, borderRadius: 8, backgroundColor: colors.background },
  filtersWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', padding: 16 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border,
    borderRadius: 8, backgroundColor: colors.card },
  searchWide: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 160, maxWidth: 500 },
  searchInput: { flex: 1, minWidth: 0, height: 34, paddingVertical: 0, fontSize: 14, color: colors.textPrimary },
  selects: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  select: { flexGrow: 1, flexShrink: 1, flexBasis: 140, height: 36, borderRadius: 8, paddingHorizontal: 10, backgroundColor: colors.card },
  selectWide: { width: 190, height: 36, borderRadius: 8, paddingHorizontal: 10, backgroundColor: colors.card },
  selectText: { fontSize: 14 },
  reset: { height: 36, borderRadius: 8 },
  treeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 20, paddingHorizontal: 16, paddingBottom: 10 },
  treeHeadText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  tree: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' },
  group: { backgroundColor: colors.card },
  groupBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingLeft: 8, paddingRight: 16, backgroundColor: colors.card },
  fold: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  foldOpen: { transform: [{ rotate: '90deg' }] },
  categoryName: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  edit: { width: 32, height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0.45 },
  dishRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 78, paddingLeft: 8, paddingRight: 16, borderTopWidth: 1, borderTopColor: colors.border,
    backgroundColor: colors.card },
  // PWA: the dishes hang on a «branch» of their category.
  branch: { position: 'absolute', left: 44, top: -1, bottom: 0, width: 1, backgroundColor: colors.border },
  branchWide: { left: 80 },
  branchLast: { bottom: '50%' },
  twig: { position: 'absolute', left: 44, top: '50%', width: 14, height: 1, backgroundColor: colors.border },
  dish: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 30 },
  dishWide: { gap: 16, paddingLeft: 68 },
  thumb: { width: 48, height: 48, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  thumbWide: { width: 60, height: 60 },
  dishText: { flex: 1, minWidth: 0 },
  dishName: { color: colors.textPrimary, fontSize: 15, lineHeight: 21 },
  dishMeta: { marginTop: 2, color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
});
