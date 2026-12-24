// Port of PWA features/admin/pages/marketing/LoyaltyExclusionsPage.tsx: what bonuses do not pay for and the client's discount does not lower.
import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { FormCheckbox } from '@/components/FormCheckbox';
import { PwaIcon } from '@/components/PwaIcon';
import { Button } from '@/components/ui';
import { FinanceScroll } from '@/features/finance/components';
import { financeMoney } from '@/features/finance/format';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { DialogButtons, MenuDialog } from '@/screens/admin/MenuWorkspaceUi';
import { WorkspaceSearch } from '@/screens/admin/WorkspaceSearch';
import { useMenuCostRows } from '@/services/api/menuWorkspace';
import { failure, useExclusions, useSaveExclusions, type Exclusions } from '@/services/api/loyalty';
import { colors, radius, spacing } from '@/theme';
import { DataTable } from './DataTable';
import { dialogStyles, formStyles, PageState } from './formParts';
import { exclusionChoices, insideCategory, type ExclusionItem } from './loyaltyRules';

export function LoyaltyExclusionsPage() {
  const query = useExclusions();
  if (!query.data) return <PageState query={query} />;
  return <ExclusionsLists data={query.data} />;
}

function ExclusionsLists({ data }: { data: Exclusions }) {
  const t = useT();
  const { canEditSection, canSection, canAction } = usePermissions();
  const editable = canEditSection('marketing');
  const save = useSaveExclusions();
  const [adding, setAdding] = useState<'categories' | 'dishes' | null>(null);
  const seeCosts = canSection('warehouse') && canAction('warehouseCosts');
  // The PWA asks for 100 rows at once, but the server refuses more than 50: here they come 30 at a time.
  const costs = useMenuCostRows(data.dishIds, seeCosts);
  const costOf = new Map(costs.rows.filter(({ variantId }) => !variantId).map((row) => [row.dishId, row.foodCost]));

  const categories = useMemo(() => new Map(data.categories.map((category) => [category.id, category])), [data.categories]);
  const dishes = useMemo(() => new Map(data.dishes.map((dish) => [dish.id, dish])), [data.dishes]);
  const change = (patch: Partial<Pick<Exclusions, 'categoryIds' | 'dishIds'>>, done?: () => void) =>
    save.mutate({ categoryIds: data.categoryIds, dishIds: data.dishIds, ...patch }, { onSuccess: done });

  const remove = (kind: 'categoryIds' | 'dishIds', id: string, name: string) => editable ? <FastPressable accessibilityRole="button"
    accessibilityLabel={t('Убрать из исключений') + ': ' + name} disabled={save.isPending} hitSlop={4} style={[styles.remove, save.isPending && styles.disabled]}
    onPress={() => change({ [kind]: data[kind].filter((entry) => entry !== id) })}>
    <PwaIcon name="close" size={18} color={colors.textMuted} />
  </FastPressable> : undefined;
  const marked = data.dishes.filter(({ excludeFromDiscounts }) => excludeFromDiscounts).length;
  const head = (title: string, count: number, kind: 'categories' | 'dishes') => <View style={styles.head}>
    <Text accessibilityRole="header" style={styles.title}><Text translate>{title}</Text> <Text style={styles.count}>{count}</Text></Text>
    {editable ? <Button title="Добавить" variant="secondary" size="md" style={styles.add} onPress={() => { save.reset(); setAdding(kind); }} /> : null}
  </View>;

  return <FinanceScroll form>
    <Text style={[formStyles.muted, styles.about]}>
      <Text translate>За эти категории и блюда бонусы не начисляются, ими нельзя расплатиться и скидка клиента на них не действует. Акции применяются как обычно.</Text>
      {marked ? ' ' + t('Блюда с отметкой «Не участвует в скидках» в карточке исключены и без этого списка: {count}.').replace('{count}', String(marked)) : ''}
    </Text>
    <View style={styles.section}>
      {head('Категории-исключения', data.categoryIds.length, 'categories')}
      <View style={styles.surface}><DataTable empty="Категорий-исключений нет" columns={[{ key: 'name', label: 'Категория' }, { key: 'inside', label: 'Подкатегории', flex: 1.6 }]}
        rows={data.categoryIds.map((id) => {
          const name = categories.get(id)?.name ?? t('Категория удалена');
          return { id, action: remove('categoryIds', id, name), cells: { name: <Text style={styles.name}>{name}</Text>,
            inside: <Text style={styles.secondary}>{insideCategory(data.categories, id).join(', ') || '—'}</Text> } };
        })} /></View>
    </View>
    <View style={styles.section}>
      {head('Товары-исключения', data.dishIds.length, 'dishes')}
      <View style={styles.surface}><DataTable empty="Товаров-исключений нет" columns={[{ key: 'name', label: 'Товар', flex: 1.6 }, { key: 'category', label: 'Категория', flex: 1.2 },
        { key: 'price', label: 'Цена', numeric: true }, ...(seeCosts ? [{ key: 'cost', label: 'Себест.', numeric: true }] : [])]}
        rows={data.dishIds.map((id) => {
          const dish = dishes.get(id), name = dish?.name ?? t('Товар удалён');
          return { id, action: remove('dishIds', id, name), cells: { name: <Text style={styles.name}>{name}</Text>,
            category: <Text style={styles.secondary}>{categories.get(dish?.categoryId ?? '')?.name ?? '—'}</Text>,
            price: financeMoney(dish?.price), cost: <Text style={styles.secondary}>{financeMoney(costOf.get(id))}</Text> } };
        })} /></View>
    </View>
    {!adding && save.error ? <Text accessibilityRole="alert" style={formStyles.error}>{failure(save.error)}</Text> : null}
    {adding ? <PickItems title={adding === 'categories' ? 'Категории-исключения' : 'Товары-исключения'} items={exclusionChoices(data, adding)} pending={save.isPending}
      note={adding === 'categories' ? 'Вместе с категорией исключаются все её подкатегории.' : undefined} error={failure(save.error)} onClose={() => setAdding(null)}
      onPick={(ids) => change(adding === 'categories' ? { categoryIds: [...data.categoryIds, ...ids] } : { dishIds: [...data.dishIds, ...ids] }, () => setAdding(null))} /> : null}
  </FinanceScroll>;
}

/** Rows drawn at once, as in the PWA: the rest are found by the search. */
const SHOWN = 200;

function PickItems({ title, items, note, pending, error, onClose, onPick }: {
  title: string; items: ExclusionItem[]; note?: string; pending: boolean; error: string; onClose: () => void; onPick: (ids: string[]) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const text = search.trim().toLocaleLowerCase('ru');
  const found = items.filter(({ name, note: place }) => `${name} ${place ?? ''}`.toLocaleLowerCase('ru').includes(text));
  function toggle(id: string) {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  }
  return <MenuDialog title={title} tall dismissible={!pending} onClose={() => { if (!pending) onClose(); }} footer={<View style={dialogStyles.footer}>
    {error ? <Text accessibilityRole="alert" style={[formStyles.error, styles.footerError]}>{error}</Text> : null}
    <DialogButtons>
      <Button title="Отмена" variant="secondary" size="md" disabled={pending} onPress={onClose} />
      <Button title={pending ? 'Сохраняем…' : picked.size ? t('Добавить') + ': ' + picked.size : 'Добавить'} size="md" disabled={pending || !picked.size}
        onPress={() => onPick([...picked])} />
    </DialogButtons>
  </View>}>
    <WorkspaceSearch value={search} onChange={setSearch} label="Поиск" style={styles.search} />
    {note ? <Text style={formStyles.muted} translate>{note}</Text> : null}
    <View>
      {found.slice(0, SHOWN).map((item) => <FormCheckbox key={item.id} accessibilityLabel={item.name} checked={picked.has(item.id)} gap={12} style={styles.item}
        onChange={() => toggle(item.id)}>
        <View style={styles.itemText}>
          <Text style={styles.itemName}>{item.name}</Text>
          {item.note ? <Text style={styles.itemNote}>{item.note}</Text> : null}
        </View>
      </FormCheckbox>)}
    </View>
    {found.length > SHOWN ? <Text style={formStyles.muted}>{t('Показаны первые {count}. Уточните поиск.').replace('{count}', String(SHOWN))}</Text> : null}
    {!found.length ? <Text style={styles.empty} translate>{items.length ? 'Ничего не найдено' : 'Больше добавить нечего'}</Text> : null}
  </MenuDialog>;
}

const styles = StyleSheet.create({
  about: { maxWidth: 672 },
  section: { marginTop: spacing.md, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flexShrink: 1, fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  count: { fontWeight: '400', color: colors.textMuted },
  add: { height: 36 },
  surface: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, overflow: 'hidden' },
  name: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  secondary: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  footerError: { alignSelf: 'flex-start', marginBottom: spacing.sm },
  search: { width: '100%' },
  item: { minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.border },
  itemText: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemName: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  itemNote: { flexShrink: 0, maxWidth: '45%', fontSize: 12, color: colors.textMuted },
  empty: { paddingVertical: 32, textAlign: 'center', fontSize: 14, color: colors.textMuted },
});
