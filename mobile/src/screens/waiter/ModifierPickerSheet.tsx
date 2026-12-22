import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Image, StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { resolveApiImage } from '@/screens/admin/menuImage';
import { dishModifiersQuery, type ModifierGroup as Group, type ModifierOption as Option } from '@/services/api/dishModifiers';
import { linePrice, type CartModifiers } from '@/store/cart';
import { colors, radius } from '@/theme';
import { posLayout, usePosPalette } from '@/theme/pos';
import type { CartLine, DishVariant } from '@/types';
import { dishUnitPrice, money } from '@/utils/format';
import { Tile, TileGrid as TillGrid } from './pos/PosParts';

function countSelected(group: Group, quantities: Record<string, number>) {
  return group.options.reduce((sum, option) => sum + (quantities[option.id] ?? 0), 0);
}

export function ModifierPickerSheet({ line, editing = false, onClose, onConfirm }: {
  line: CartLine;
  editing?: boolean;
  onClose: () => void;
  onConfirm: (modifiers: CartModifiers, variant?: DishVariant) => void;
}) {
  const t = useT();
  // PWA ModifierPicker: grid-cols-2 sm:grid-cols-3 tiles; from sm the footer is one row.
  const wide = useWindowDimensions().width >= 640;
  const till = usePosPalette();
  const { dish } = line;
  // A size changes the stock recipe and identity of the serving. Existing order lines keep that size.
  const canChooseVariant = !line.orderItemId && !line.set && !dish.isWeighted && dish.variants.length > 0;
  const [variant, setVariant] = useState(line.variant);
  const variantReady = !canChooseVariant || !!variant;
  const outOfStock = (option: DishVariant) => !!dish.trackInventory && typeof option.stock === 'number' && option.stock <= 0;
  // PWA dishModifiersQuery: состав добавок зависит от размера блюда (variantId) и ждёт выбранный размер.
  const query = useQuery({ ...dishModifiersQuery(dish.id, variant?.id), enabled: variantReady });
  const [quantities, setQuantities] = useState<Record<string, number>>(() => Object.fromEntries(
    (line.modifierSelections ?? []).map(({ optionId, quantity }) => [optionId, quantity]),
  ));
  const [excluded, setExcluded] = useState<string[]>(line.excludedIngredientIds ?? []);
  const config = query.data;
  const ingredients = [...new Map(config?.excludableIngredients.map((ingredient) => [ingredient.id, ingredient])).values()];
  const valid = config?.groups.every((group) => {
    const count = countSelected(group, quantities);
    return group.options.every((option) => (quantities[option.id] ?? 0) <= option.maxQuantity)
      && count >= group.minSelections && (group.maxSelections == null || count <= group.maxSelections);
  });
  const selection = config?.groups.flatMap(({ options }) => options.filter(({ id }) => quantities[id] > 0)
    .map(({ id, name, price, replacesIngredientName }) => ({ optionId: id, name, quantity: quantities[id], price, replacesIngredientName }))) ?? [];
  const removed = ingredients.filter(({ id }) => excluded.includes(id));
  const modifiers: CartModifiers = { modifierSelections: selection, excludedIngredientIds: removed.map(({ id }) => id),
    excludedIngredientNames: removed.map(({ name }) => name) };
  const canConfirm = !!config && !!valid && !query.isFetching && !query.isError
    && (!canChooseVariant || (!!variant && !outOfStock(variant)));
  // PWA «Итого»: the line total with the chosen size and additions (cartLineAmounts().final).
  const total = config ? linePrice({ ...line, variant, ...modifiers }) : null;

  // Две замены одного ингредиента взаимоисключающие (PWA ModifierPicker.conflicts).
  const conflicts = (option: Option, skipIds: readonly string[] = []) => !!option.replacesIngredientId && !!config?.groups.some((group) => group.options.some((candidate) =>
    candidate.id !== option.id && !skipIds.includes(candidate.id) && (quantities[candidate.id] ?? 0) > 0
    && candidate.replacesIngredientId === option.replacesIngredientId));

  function changeQuantity(group: Group, option: Option, delta: number) {
    setQuantities((current) => {
      const next = Math.max(0, (current[option.id] ?? 0) + delta);
      if (delta > 0 && (next > option.maxQuantity || (group.maxSelections != null && countSelected(group, current) >= group.maxSelections))) return current;
      return { ...current, [option.id]: next };
    });
  }

  return (
    <BottomSheet visible title={`${dish.name} — ${t('модификаторы')}`} onClose={onClose} modal={672} maxHeight="85%"
      footer={<View style={[styles.footer, wide && styles.footerWide]}>
        <Text style={styles.totalLabel}>
          <Text translate>Итого</Text>{' '}
          <Text style={styles.totalValue} accessibilityLiveRegion="polite">{total == null ? '—' : money(total)}</Text>
        </Text>
        <View style={styles.actions}>
          {till ? <>
            <Tile kind="red" style={styles.tillButton} onPress={onClose}>Отменить</Tile>
            <Tile kind="green" style={styles.tillButton} disabled={!canConfirm} onPress={() => { if (canConfirm) onConfirm(modifiers, variant); }}>
              {editing ? 'Сохранить' : 'Добавить в чек'}</Tile>
          </> : <>
            <Button title="Отменить" variant="secondary" onPress={onClose} />
            <Button title={editing ? 'Сохранить' : 'Добавить в чек'} fontWeight="600" disabled={!canConfirm}
              style={wide ? undefined : styles.confirm} onPress={() => { if (canConfirm) onConfirm(modifiers, variant); }} />
          </>}
        </View>
      </View>}>
      <SheetScrollView contentContainerStyle={styles.content}>
        {canChooseVariant ? (
          <View accessibilityRole="radiogroup" accessibilityLabel={t('Размер')}>
            <Text accessibilityRole="header" style={[styles.title, styles.titleGap]} translate>Размер</Text>
            <TileGrid wide={wide}>
              {dish.variants.map((option) => {
                const unavailable = outOfStock(option);
                return <ChoiceTile key={option.id} label={option.name} checked={option.id === variant?.id}
                  description={unavailable ? t('Нет в наличии') : money(dishUnitPrice(option.price, dish.discountType, dish.discountValue))}
                  disabled={unavailable} onSelect={() => setVariant(option)} />;
              })}
            </TileGrid>
          </View>
        ) : variant ? <Text style={styles.size}><Text translate>Размер</Text>: {variant.name}</Text> : null}
        {!variantReady ? <Text style={styles.hint} translate>Выберите размер, чтобы настроить добавки.</Text> : null}
        {variantReady && query.isPending ? <Loading text="Загружаем добавки…" /> : null}
        {query.isError ? (
          <View accessibilityRole="alert" style={styles.errorBox}>
            <Text style={styles.error}>{apiError(query.error)}</Text>
            <Button title="Повторить" size="md" variant="secondary" style={styles.retry} onPress={() => void query.refetch()} />
          </View>
        ) : null}
        {config?.groups.filter((group) => group.options.length > 0 || group.minSelections > 0).map((group) => {
          const count = countSelected(group, quantities);
          // A group's own selection mode decides radio tiles; older configurations fall back to «exactly one».
          const single = group.selectionMode ? group.selectionMode === 'single' : group.minSelections === 1 && group.maxSelections === 1;
          const hint = single ? t('Выберите один вариант')
            : `${group.minSelections > 0 ? `${t('Не менее')} ${group.minSelections}` : t('По желанию')}${group.maxSelections == null ? '' : `, ${t('не более')} ${group.maxSelections}`}`;
          const groupIds = group.options.map(({ id }) => id);
          return (
            <View key={group.id} accessibilityRole={single ? 'radiogroup' : undefined} accessibilityLabel={group.name}>
              <Text accessibilityRole="header" style={styles.title}>{group.name}</Text>
              <Text style={[styles.hint, styles.titleGap]}>{hint}</Text>
              {!group.options.length ? <Text style={styles.hint} translate>Нет доступных модификаторов</Text> : (
                <TileGrid wide={wide}>{group.options.map((option) => {
                  const label = option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : option.name;
                  const price = option.price > 0 ? `+${money(option.price)}` : undefined;
                  const photo = resolveApiImage(option.imageUrl ?? null);
                  const quantity = quantities[option.id] ?? 0;
                  if (single) return <ChoiceTile key={option.id} label={label} description={price} photo={photo}
                    checked={quantity === 1} disabled={conflicts(option, groupIds)}
                    onSelect={() => setQuantities((current) => ({
                      ...current,
                      ...Object.fromEntries(groupIds.map((id) => [id, Number(id === option.id)])),
                    }))} />;

                  // Several choices: a tap on the tile adds a portion, the red «−» takes one back.
                  const disabled = conflicts(option) || quantity >= option.maxQuantity || (group.maxSelections != null && count >= group.maxSelections);
                  return (
                    <View key={option.id} style={styles.fill}>
                      <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Добавить')} ${option.name}`}
                        accessibilityState={{ disabled }} disabled={disabled} onPress={() => changeQuantity(group, option, 1)}
                        style={[styles.tile, till ? [styles.tillTile, { backgroundColor: quantity > 0 ? till.accent : till.tile }] : quantity > 0 && styles.tileSelected,
                          !quantity && disabled && styles.disabled]}>
                        <TileContents label={label} description={price} photo={photo} quantity={quantity} selected={quantity > 0} />
                      </FastPressable>
                      {quantity > 0 ? (
                        <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Убрать')} ${option.name}`}
                          onPress={() => changeQuantity(group, option, -1)} style={[styles.remove, till && { borderRadius: posLayout.radius, backgroundColor: till.red }]}>
                          <PwaIcon name="minus" color={colors.white} size={18} strokeWidth={2.4} />
                        </FastPressable>
                      ) : null}
                    </View>
                  );
                })}</TileGrid>
              )}
            </View>
          );
        })}
        {ingredients.length ? (
          <View>
            <Text accessibilityRole="header" style={[styles.title, styles.titleGap]} translate>Убрать из блюда</Text>
            {till ? <TillGrid>{ingredients.map(({ id, name }) => {
              const checked = excluded.includes(id);
              return <Tile key={id} square minHeight={60} kind={checked ? 'red' : 'plain'} pressed={checked} translate={false}
                onPress={() => setExcluded((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}>{`${t('Без')} ${name}`}</Tile>;
            })}</TillGrid> : <View style={styles.exclusions}>{ingredients.map(({ id, name }) => {
              const checked = excluded.includes(id);
              return (
                <FastPressable key={id} accessibilityRole="checkbox" accessibilityState={{ checked }} style={styles.exclusion}
                  onPress={() => setExcluded((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}>
                  <View style={[styles.checkbox, checked && styles.checked]}>
                    {checked ? <PwaIcon name="check" color={colors.white} size={12} strokeWidth={3} /> : null}
                  </View>
                  <Text style={styles.name}><Text translate>Без</Text> {name}</Text>
                </FastPressable>
              );
            })}</View>}
          </View>
        ) : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

/** PWA `grid grid-cols-2 gap-2 sm:grid-cols-3`: the tiles of one row share its height. */
function TileGrid({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  const till = usePosPalette();
  if (till) return <TillGrid>{children}</TillGrid>;
  const width = wide ? '33.3333%' : '50%';
  return (
    <View style={styles.grid}>
      {React.Children.map(children, (child) => child ? <View style={[styles.cell, { width }]}>{child}</View> : null)}
    </View>
  );
}

/** PWA ChoiceTile: a radio drawn as a tile. */
function ChoiceTile({ label, description, photo, checked, disabled = false, onSelect }: {
  label: string; description?: string; photo?: string | null; checked: boolean; disabled?: boolean; onSelect: () => void;
}) {
  const till = usePosPalette();
  return (
    <FastPressable accessibilityRole="radio" accessibilityLabel={description ? `${label}, ${description}` : label}
      accessibilityState={{ checked, disabled }} disabled={disabled} onPress={onSelect}
      style={[styles.tile, till ? [styles.tillTile, { backgroundColor: checked ? till.accent : till.tile }] : checked && styles.tileSelected, disabled && styles.disabled]}>
      <TileContents label={label} description={description} photo={photo} selected={checked} />
    </FastPressable>
  );
}

function TileContents({ label, description, photo, quantity = 0, selected }: {
  label: string; description?: string; photo?: string | null; quantity?: number; selected: boolean;
}) {
  const till = usePosPalette();
  const badge = quantity > 0 ? (
    <View style={[styles.badge, photo ? styles.badgeOnPhoto : till && styles.tillBadge, till && { backgroundColor: '#000000' }]}>
      <Text style={styles.badgeText}>×{quantity}</Text>
    </View>
  ) : null;
  return (
    <>
      {photo ? <Image source={{ uri: photo }} resizeMode="cover" style={styles.photo} /> : null}
      <View style={[styles.tileText, quantity > 0 && !photo && styles.tileTextBadge]}>
        <Text style={[styles.tileLabel, till && [styles.tillLabel, { color: selected ? till.onColor : till.ink }]]}>{label}</Text>
        {description ? <Text style={[styles.tileDescription, till && { textAlign: 'center', color: selected ? 'rgba(255, 255, 255, 0.72)' : till.muted }]}>{description}</Text> : null}
        {photo ? null : badge}
      </View>
      {photo ? badge : null}
    </>
  );
}

const styles = StyleSheet.create({
  // PWA ModifierPicker: space-y-5 sections, legend font-semibold, hint text-sm text-muted mb-2.
  content: { gap: 20 },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  titleGap: { marginBottom: 8 },
  name: { color: colors.textPrimary, fontSize: 15 },
  hint: { color: colors.textMuted, fontSize: 14 },
  size: { color: colors.textSecondary, fontSize: 14 },
  errorBox: { gap: 8 },
  error: { color: colors.danger },
  retry: { alignSelf: 'flex-start' },
  // gap-2: half the gap on each side of a cell, the full gap between rows.
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, rowGap: 8 },
  cell: { paddingHorizontal: 4 },
  fill: { flex: 1 },
  // tileClass: relative flex min-h-14 flex-col overflow-hidden rounded-xl border; selected border-primary bg-primary/5.
  tile: { flex: 1, minHeight: 56, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.card, overflow: 'hidden' },
  tileSelected: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  disabled: { opacity: 0.5 },
  photo: { height: 80, width: '100%' },
  // TileContents: flex-1 flex-col justify-center gap-0.5 px-3 py-2 text-sm; pr-11 leaves room for the «−» button.
  tileText: { flex: 1, justifyContent: 'center', gap: 2, paddingHorizontal: 12, paddingVertical: 8 },
  tileTextBadge: { paddingRight: 44 },
  tileLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '500' },
  tileDescription: { color: colors.textMuted, fontSize: 12 },
  // w-fit rounded-md bg-primary px-1.5 py-0.5 text-sm font-semibold text-white; over a photo absolute left-2 top-2.
  badge: { alignSelf: 'flex-start', borderRadius: 6, backgroundColor: colors.primary, paddingHorizontal: 6, paddingVertical: 2 },
  badgeOnPhoto: { position: 'absolute', left: 8, top: 8 },
  badgeText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  // btn-danger absolute right-1 top-1 z-10 size-9 rounded-full.
  remove: { position: 'absolute', right: 4, top: 4, zIndex: 10, height: 36, width: 36, borderRadius: 18,
    backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  // «Убрать из блюда»: space-y-1, rows min-h-10 gap-3 py-1.
  exclusions: { gap: 4 },
  exclusion: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  checkbox: { height: 16, width: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
  // Footer: grid gap-2 pb-4 on phones; from sm one row, «Итого» on the left and the buttons on the right.
  footer: { gap: 8, paddingBottom: 16 },
  footerWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 0 },
  totalLabel: { color: colors.textSecondary, fontSize: 14, fontWeight: '500' },
  totalValue: { color: colors.textPrimary, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8 },
  confirm: { flex: 1 },
  // pos.css .modifier-tile, .modifier-cancel, .modifier-confirm: the flat tiles of the menu, blue when chosen.
  tillTile: { minHeight: 76, borderWidth: 0, borderRadius: 0 },
  tillLabel: { fontSize: 15, textAlign: 'center' },
  tillBadge: { alignSelf: 'center' },
  tillButton: { minWidth: 150 },
});
