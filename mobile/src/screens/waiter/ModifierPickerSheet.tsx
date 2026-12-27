import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT, type TFunc } from '@/lib/i18n';
import { resolveApiImage } from '@/screens/admin/menuImage';
import { defaultSelections, dishModifiersQuery, isSingleChoice, type ModifierGroup, type ModifierOption } from '@/services/api/dishModifiers';
import { linePrice, portionsLeft, type CartModifiers } from '@/store/cart';
import { colors, fontSize, radius, spacing } from '@/theme';
import { usePos, usePosPalette } from '@/theme/pos';
import type { CartLine, DishVariant } from '@/types';
import { money } from '@/utils/format';
import { PickCounter, PickFooter, PickOpening, PickOutOfStock, PickRow, PickSheet, PickTotal, type PickWindow } from './PickSheet';
import { PosDialog, TileGrid } from './pos/PosParts';
import { PosPickCount, PosPickFooter, PosPickRemove, PosPickTile } from './pos/PosPick';
import { variantPrice } from './VariantPickerSheet';

type PickerProps = {
  editing?: boolean;
  /** Several portions with the same choice can be added at once. */
  portions?: boolean;
  onClose: () => void;
  onConfirm: (modifiers: CartModifiers, variant: DishVariant | undefined, quantity: number) => void;
};
type OpenPickerProps = PickerProps & PickWindow & { line: CartLine };

/** PWA ModifierPicker, the size, additions and composition of a dish: a sheet of lines on a phone, a window of tiles on the cash desk. */
export function ModifierPickerSheet({ line, ...props }: PickerProps & { line: CartLine | null }) {
  const Picker = usePosPalette() ? ModifierTiles : ModifierRows;
  return <PickOpening item={line}>{(shown, sheet) => <Picker line={shown} {...sheet} {...props} />}</PickOpening>;
}

// A size changes the stock recipe and identity of the serving. Existing order lines keep that size.
const canChooseVariant = ({ orderItemId, set, dish }: CartLine) => !orderItemId && !set && !dish.isWeighted && dish.variants.length > 0;

function useModifierChoice(line: CartLine, { editing, portions, onConfirm }: PickerProps) {
  const t = useT();
  const { dish } = line;
  const choosesVariant = canChooseVariant(line);
  const [variant, setVariant] = useState(line.variant);
  const [quantity, setQuantity] = useState(1);
  // Until the waiter changes something, a new dish shows what its sets choose at once.
  const [picked, setPicked] = useState<Record<string, number> | null>(() => editing || line.modifierSelections ? Object.fromEntries(
    (line.modifierSelections ?? []).map((option) => [option.optionId, option.quantity]),
  ) : null);
  const [excluded, setExcluded] = useState<string[]>(line.excludedIngredientIds ?? []);
  const variantReady = !choosesVariant || !!variant;
  // Another size asks the server again: until it answers, the previous additions stay on screen.
  const query = useQuery({ ...dishModifiersQuery(dish.id, variant?.id), enabled: variantReady, placeholderData: (previous) => previous });
  const data = query.data;
  const selected = picked ?? defaultSelections(data?.groups ?? []);
  const setSelected = (change: (previous: Record<string, number>) => Record<string, number>) =>
    setPicked((previous) => change(previous ?? selected));
  const ingredients = [...new Map(data?.excludableIngredients.map((ingredient) => [ingredient.id, ingredient])).values()];
  const count = (group: ModifierGroup) => group.options.reduce((sum, option) => sum + (selected[option.id] ?? 0), 0);
  const groupsValid = data?.groups.every((group) => group.options.every((option) => (selected[option.id] ?? 0) <= option.maxQuantity)
    && count(group) >= group.minSelections && (group.maxSelections == null || count(group) <= group.maxSelections));
  const choices = data?.groups.flatMap((group) => group.options.filter((option) => selected[option.id] > 0)
    .map((option) => ({ optionId: option.id, name: option.name, quantity: selected[option.id], price: option.price,
      replacesIngredientName: option.replacesIngredientName }))) ?? [];
  const removed = ingredients.filter(({ id }) => excluded.includes(id));
  const modifiers: CartModifiers = { modifierSelections: choices, excludedIngredientIds: removed.map(({ id }) => id),
    excludedIngredientNames: removed.map(({ name }) => name) };
  const outOfStock = (option: DishVariant) => portionsLeft(dish, option) === 0;
  const left = portions && variant ? portionsLeft(dish, variant) ?? Infinity : Infinity;
  const canConfirm = !!data && !!groupsValid && !query.isFetching && !query.isError
    && (!choosesVariant || (!!variant && !outOfStock(variant))) && quantity <= left;
  const missingGroup = data?.groups.find((group) => count(group) < group.minSelections);

  // Two replacements of the same ingredient exclude each other.
  function conflicts(option: ModifierOption, skipIds: readonly string[] = []) {
    return !!option.replacesIngredientId && !!data?.groups.some((group) => group.options.some((candidate) =>
      candidate.id !== option.id && !skipIds.includes(candidate.id) && selected[candidate.id] > 0
      && candidate.replacesIngredientId === option.replacesIngredientId));
  }

  return {
    query, data, variant, variantReady, choosesVariant, canConfirm, excluded, ingredients, outOfStock, editing, portions, quantity,
    quantityFull: quantity >= left,
    total: data ? linePrice({ ...line, ...(portions && { quantity }), variant, ...modifiers }) : null,
    /** What the waiter still has to choose; the button says it instead of just being off. */
    missing: !variantReady ? t('Выберите размер') : missingGroup && !query.isFetching ? `${t('Выберите')}: ${missingGroup.name}` : null,
    groups: data?.groups.filter((group) => group.options.length > 0 || group.minSelections > 0).map((group) => {
      const single = isSingleChoice(group);
      const full = group.maxSelections != null && count(group) >= group.maxSelections;
      return {
        id: group.id, name: group.name, hint: groupHint(group, t),
        options: group.options.map((option) => {
          const picked = selected[option.id] ?? 0;
          const once = single || option.maxQuantity === 1;
          return {
            id: option.id, picked, once, price: option.price, photo: resolveApiImage(option.imageUrl ?? null),
            name: option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : option.name,
            full: full || picked >= option.maxQuantity,
            disabled: !picked && (single ? conflicts(option, group.options.map(({ id }) => id)) : conflicts(option) || full),
            change: (delta: 1 | -1) => {
              if (!single) return setSelected((previous) => ({ ...previous, [option.id]: Math.max(0, (previous[option.id] ?? 0) + delta) }));
              // The only choice of a required group cannot be taken back, just replaced by another.
              if (delta < 0 && group.minSelections > 0) return;
              setSelected((previous) => ({ ...previous, ...Object.fromEntries(
                group.options.map(({ id }) => [id, Number(id === option.id && delta > 0)]),
              ) }));
            },
          };
        }),
      };
    }) ?? [],
    chooseVariant: (option: DishVariant) => {
      setVariant(option);
      setQuantity((current) => Math.max(1, Math.min(current, portionsLeft(dish, option) ?? current)));
    },
    changeQuantity: (delta: 1 | -1) => setQuantity((current) => Math.max(1, current + delta)),
    toggleExcluded: (id: string) => setExcluded((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]),
    confirm: () => { if (canConfirm) onConfirm(modifiers, variant, quantity); },
  };
}

type Choice = ReturnType<typeof useModifierChoice>;

function groupHint(group: ModifierGroup, t: TFunc) {
  if (isSingleChoice(group)) return group.minSelections > 0 ? t('Выберите один вариант') : t('По желанию');
  const from = group.minSelections > 0 ? `${t('Не менее')} ${group.minSelections}` : t('По желанию');
  return group.maxSelections == null ? from : `${from}, ${t('не более')} ${group.maxSelections}`;
}

function QueryState({ choice: { query, variantReady } }: { choice: Choice }) {
  if (!variantReady) return <Text style={styles.muted} translate>Выберите размер, чтобы настроить добавки.</Text>;
  if (query.isPending) return <Text accessibilityLiveRegion="polite" style={styles.muted} translate>Загружаем добавки…</Text>;
  if (!query.isError) return null;
  return (
    <View accessibilityRole="alert" style={styles.errorBox}>
      <Text style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" style={styles.retry} onPress={() => void query.refetch()} />
    </View>
  );
}

/* ---------- Phone ---------- */

function ModifierRows({ line, visible, onDismiss, ...props }: OpenPickerProps) {
  const t = useT();
  const choice = useModifierChoice(line, props);
  const { dish } = line;
  return (
    <PickSheet visible={visible} onDismiss={onDismiss} onClose={props.onClose} title={dish.name} label={t('Модификаторы')}
      hint={choice.choosesVariant ? t('Выберите размер и добавки') : line.variant ? `${t('Размер')}: ${line.variant.name}` : t('Модификаторы')}
      footer={<PickFooter disabled={!choice.canConfirm} onConfirm={choice.confirm}
        start={choice.portions ? !choice.missing && <PickCounter name={t('Порций')} count={choice.quantity} min={1} full={choice.quantityFull} onChange={choice.changeQuantity} />
          : <PickTotal value={choice.total ?? 0} />}
        label={choice.missing ?? (choice.editing ? t('Сохранить')
          : `${t('Добавить')}${choice.portions && choice.total != null ? ` · ${money(choice.total)}` : ''}`)} />}>
      {choice.choosesVariant && dish.variants.map((option) => {
        const unavailable = choice.outOfStock(option);
        return <PickRow key={option.id} once name={option.name} count={option.id === choice.variant?.id ? 1 : 0} disabled={unavailable}
          price={variantPrice(dish, option)} note={unavailable ? <PickOutOfStock /> : null} onChange={() => choice.chooseVariant(option)} />;
      })}
      <QueryState choice={choice} />
      {choice.groups.map((group) => (
        <View key={group.id} accessibilityLabel={group.name} style={styles.section}>
          <View style={styles.groupHead}>
            <Text accessibilityRole="header" style={[styles.groupName, styles.groupNameBeside]}>{group.name}</Text>
            <Text style={styles.groupHint}>{group.hint}</Text>
          </View>
          <View style={styles.group}>
            {!group.options.length && <Text style={[styles.muted, styles.groupEmpty]} translate>Нет доступных модификаторов</Text>}
            {group.options.map((option, index) => (
              <View key={option.id} style={index > 0 && styles.divided}>
                <PickRow plain once={option.once} name={option.name} photo={option.photo}
                  price={option.price > 0 ? `+${money(option.price)}` : undefined}
                  detail={option.price > 0 ? `+${money(option.price * option.picked)}` : undefined}
                  count={option.picked} full={option.full} disabled={option.disabled} onChange={option.change} />
              </View>
            ))}
          </View>
        </View>
      ))}
      {choice.ingredients.length > 0 && (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.groupName, styles.removeTitle]} translate>Убрать из блюда</Text>
          <View style={styles.removeList}>
            {choice.ingredients.map(({ id, name }) => {
              const removed = choice.excluded.includes(id);
              return (
                <FastPressable key={id} accessibilityRole="button" accessibilityState={{ selected: removed }} onPress={() => choice.toggleExcluded(id)}
                  style={[styles.remove, removed && styles.removed]}>
                  <Text style={[styles.removeText, removed && styles.removedText]}>{name}</Text>
                </FastPressable>
              );
            })}
          </View>
        </View>
      )}
    </PickSheet>
  );
}

/* ---------- Cash desk ---------- */

function ModifierTiles({ line, visible, onDismiss, ...props }: OpenPickerProps) {
  const t = useT();
  const c = usePos();
  const choice = useModifierChoice(line, props);
  const { dish } = line;
  const title = [styles.tillTitle, { color: c.ink }];
  const muted = [styles.tillText, { color: c.muted }];
  return (
    <PosDialog visible={visible} onDismiss={onDismiss} onClose={props.onClose} title={`${dish.name} — ${t('модификаторы')}`} translate={false} width={672}
      footer={<PosPickFooter total={choice.total} disabled={!choice.canConfirm} onCancel={props.onClose} onConfirm={choice.confirm}
        label={choice.missing ?? (choice.editing ? t('Сохранить') : t('Добавить'))}>
        {choice.portions && !choice.missing ? <PosPickCount free name={t('Порций')} count={choice.quantity} min={1} full={choice.quantityFull}
          onChange={choice.changeQuantity} labels={[t('Уменьшить количество'), t('Увеличить количество')]} /> : null}
      </PosPickFooter>}>
      <View style={styles.tillSections}>
        {choice.choosesVariant ? (
          <View style={styles.tillSection}>
            <Text accessibilityRole="header" style={title} translate>Размер</Text>
            <TileGrid>
              {dish.variants.map((option) => {
                const unavailable = choice.outOfStock(option);
                return <PosPickTile key={option.id} once name={option.name} count={option.id === choice.variant?.id ? 1 : 0} disabled={unavailable}
                  note={unavailable ? t('Нет в наличии') : variantPrice(dish, option)} onChange={() => choice.chooseVariant(option)} />;
              })}
            </TileGrid>
          </View>
        ) : choice.variant ? <Text style={[styles.tillText, { color: c.soft }]}>{t('Размер')}: {choice.variant.name}</Text> : null}
        <QueryState choice={choice} />
        {choice.groups.map((group) => {
          const counted = group.options.some(({ once }) => !once);
          return (
            <View key={group.id} accessibilityLabel={group.name} style={styles.tillSection}>
              <View>
                <Text accessibilityRole="header" style={title}>{group.name}</Text>
                <Text style={muted}>{group.hint}</Text>
              </View>
              {!group.options.length && <Text style={muted} translate>Нет доступных модификаторов</Text>}
              <TileGrid>
                {group.options.map((option) => <PosPickTile key={option.id} name={option.name} photo={option.photo}
                  note={option.price > 0 ? `+${money(option.price * Math.max(1, option.picked))}` : undefined}
                  count={option.picked} once={option.once} counted={counted} full={option.full} disabled={option.disabled} onChange={option.change} />)}
              </TileGrid>
            </View>
          );
        })}
        {choice.ingredients.length > 0 && (
          <View style={styles.tillSection}>
            <Text accessibilityRole="header" style={title} translate>Убрать из блюда</Text>
            <TileGrid>
              {choice.ingredients.map(({ id, name }) => <PosPickRemove key={id} name={name} removed={choice.excluded.includes(id)}
                onPress={() => choice.toggleExcluded(id)} />)}
            </TileGrid>
          </View>
        )}
      </View>
    </PosDialog>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  errorBox: { gap: spacing.sm },
  error: { color: colors.danger },
  retry: { alignSelf: 'flex-start' },
  // PWA RowGroup: pt-3, the name and its hint on one baseline, the options in one rounded-xl block with hairlines.
  section: { paddingTop: spacing.md },
  groupHead: { marginBottom: spacing.sm, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  groupName: { fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },
  groupNameBeside: { flexShrink: 1 },
  groupHint: { flexShrink: 0, fontSize: 13, color: colors.textMuted },
  group: { paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  groupEmpty: { paddingVertical: spacing.md },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  removeTitle: { marginBottom: spacing.sm },
  removeList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // min-h-11 max-w-full rounded-xl border px-4 py-2; removed border-red-400 bg-red-50 text-red-500 line-through.
  remove: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  removed: { borderColor: colors.red400, backgroundColor: '#FFF1F1' },
  removeText: { fontSize: fontSize.base, color: colors.textPrimary },
  removedText: { color: colors.red500, textDecorationLine: 'line-through' },
  // PWA ModifierTiles: space-y-5, h4 font-semibold, text-sm.
  tillSections: { gap: 20 },
  tillSection: { gap: spacing.sm },
  tillTitle: { fontSize: fontSize.base, fontWeight: '600' },
  tillText: { fontSize: fontSize.sm },
});
