import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import type { CartModifiers } from '@/store/cart';
import { colors, radius } from '@/theme';
import type { CartLine } from '@/types';

type Option = { id: string; name: string; price: number; maxQuantity: number; replacesIngredientId?: string; replacesIngredientName?: string };
type Group = { id: string; name: string; minSelections: number; maxSelections: number | null; options: Option[] };
type ModifierConfig = { groups: Group[]; excludableIngredients: { id: string; name: string }[] };

function countSelected(group: Group, quantities: Record<string, number>) {
  return group.options.reduce((sum, option) => sum + (quantities[option.id] ?? 0), 0);
}

export function ModifierPickerSheet({ line, editing = false, onClose, onConfirm }: {
  line: CartLine;
  editing?: boolean;
  onClose: () => void;
  onConfirm: (modifiers: CartModifiers) => void;
}) {
  const t = useT();
  const tablet = useWindowDimensions().width >= 768;
  const dishId = line.dish.id;
  // PWA: состав добавок зависит от размера блюда (variantId).
  const variantId = line.variant?.id;
  const query = useQuery({
    queryKey: ['dishes', dishId, 'modifiers', variantId],
    queryFn: async ({ signal }) => (await api.get<ModifierConfig>(`/dishes/${dishId}/modifiers`, { signal, params: { variantId } })).data,
  });
  const [quantities, setQuantities] = useState<Record<string, number>>(() => Object.fromEntries(
    (line.modifierSelections ?? []).map(({ optionId, quantity }) => [optionId, quantity]),
  ));
  const [excluded, setExcluded] = useState<string[]>(line.excludedIngredientIds ?? []);
  const config = query.data;
  const ingredients = [...new Map(config?.excludableIngredients.map((ingredient) => [ingredient.id, ingredient])).values()];
  const valid = config?.groups.every((group) => {
    const count = countSelected(group, quantities);
    return count >= group.minSelections && (group.maxSelections == null || count <= group.maxSelections) &&
      group.options.every((option) => (quantities[option.id] ?? 0) <= option.maxQuantity);
  });
  const selection = config?.groups.flatMap(({ options }) => options.filter(({ id }) => quantities[id] > 0)
    .map(({ id, name, price, replacesIngredientName }) => ({ optionId: id, name, price, quantity: quantities[id], replacesIngredientName }))) ?? [];
  // Две замены одного ингредиента взаимоисключающие (PWA ModifierPicker.conflicts).
  const conflicts = (option: Option, skipIds: readonly string[] = []) => !!option.replacesIngredientId && !!config?.groups.some((group) => group.options.some((candidate) =>
    candidate.id !== option.id && !skipIds.includes(candidate.id) && (quantities[candidate.id] ?? 0) > 0
    && candidate.replacesIngredientId === option.replacesIngredientId));
  const extra = selection.reduce((sum, option) => sum + option.price * option.quantity, 0);
  const canConfirm = !!config && valid && !query.isFetching && !query.isError;

  function changeQuantity(group: Group, option: Option, delta: number) {
    setQuantities((current) => {
      const next = (current[option.id] ?? 0) + delta;
      if (next < 0 || next > option.maxQuantity) return current;
      if (delta > 0 && group.maxSelections != null && countSelected(group, current) >= group.maxSelections) return current;
      return { ...current, [option.id]: next };
    });
  }

  return (
    <BottomSheet visible title={line.dish.name} onClose={onClose}
      presentation={tablet ? 'dialog' : 'bottom'} maxHeight="85%" hideHandle={tablet}
      footer={<Button title={`${t(editing ? 'Сохранить' : 'Добавить')}${extra > 0 ? ` · +${extra.toLocaleString('ru-RU')}` : ''}`}
        disabled={!canConfirm} onPress={() => {
          if (!config || !canConfirm) return;
          const removed = ingredients.filter(({ id }) => excluded.includes(id));
          onConfirm({
            modifierSelections: selection,
            excludedIngredientIds: removed.map(({ id }) => id),
            excludedIngredientNames: removed.map(({ name }) => name),
          });
        }} />}>
      <SheetScrollView contentContainerStyle={styles.content}>
        {query.isPending ? <Loading text="Загружаем добавки…" /> : null}
        {query.isError ? (
          <View style={styles.content}>
            <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
            <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
          </View>
        ) : null}
        {config?.groups.map((group) => {
          const count = countSelected(group, quantities);
          // PWA ModifierPicker: a group with exactly one required choice is a radio list.
          if (group.minSelections === 1 && group.maxSelections === 1) {
            const groupIds = group.options.map(({ id }) => id);
            return (
              <View key={group.id} style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={group.name}>
                <Text accessibilityRole="header" style={styles.title}>{group.name}</Text>
                <Text style={styles.hint} translate>Выберите один вариант</Text>
                {group.options.map((option, index) => {
                  const checked = quantities[option.id] === 1;
                  const disabled = conflicts(option, groupIds);
                  const label = option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : option.name;
                  return (
                    <FastPressable key={option.id} accessibilityRole="radio" accessibilityLabel={label}
                      accessibilityState={{ checked, disabled }} disabled={disabled}
                      style={[styles.option, index > 0 && styles.divider, disabled && styles.disabled]}
                      onPress={() => setQuantities((current) => ({
                        ...current,
                        ...Object.fromEntries(groupIds.map((id) => [id, Number(id === option.id)])),
                      }))}>
                      <View style={[styles.radio, checked && styles.radioChecked]}>
                        {checked ? <View style={styles.radioDot} /> : null}
                      </View>
                      <Text style={[styles.name, styles.description]}>{label}</Text>
                      {option.price > 0 ? <Text style={styles.price}>+{option.price.toLocaleString('ru-RU')}</Text> : null}
                    </FastPressable>
                  );
                })}
              </View>
            );
          }
          return (
            <View key={group.id} style={styles.group}>
              <Text accessibilityRole="header" style={styles.title}>{group.name}</Text>
              <Text style={styles.hint}>
                {group.minSelections > 0 ? `${t('Не менее')} ${group.minSelections}` : t('По желанию')}
                {group.maxSelections != null ? `, ${t('не более')} ${group.maxSelections}` : ''}
              </Text>
              {group.options.map((option, index) => {
                const quantity = quantities[option.id] ?? 0;
                const label = option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : option.name;
                return (
                  <View key={option.id} style={[styles.option, index > 0 && styles.divider]}>
                    <View style={styles.description}>
                      {/* PWA: the price follows the name inline (ml-2 text-muted). */}
                      <Text style={styles.name}>{label}{option.price > 0 ? <Text style={styles.price}>{'  +'}{option.price.toLocaleString('ru-RU')}</Text> : null}</Text>
                    </View>
                    <QuantityButton icon="minus" label={`${t('Убрать')} ${option.name}`}
                      disabled={quantity === 0} onPress={() => changeQuantity(group, option, -1)} />
                    <Text style={styles.quantity} accessibilityLabel={`${option.name}, ${quantity}`}>{quantity}</Text>
                    <QuantityButton icon="plus" label={`${t('Добавить')} ${option.name}`}
                      disabled={conflicts(option) || quantity >= option.maxQuantity || (group.maxSelections != null && count >= group.maxSelections)}
                      onPress={() => changeQuantity(group, option, 1)} />
                  </View>
                );
              })}
            </View>
          );
        })}
        {ingredients.length ? (
          <View style={styles.group}>
            <Text accessibilityRole="header" style={[styles.title, styles.titleGap]} translate>Убрать из блюда</Text>
            <View style={styles.exclusions}>{ingredients.map(({ id, name }) => {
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
            })}</View>
          </View>
        ) : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

function QuantityButton({ icon, label, disabled, onPress }: {
  icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress: () => void;
}) {
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} style={[styles.step, disabled && styles.disabled]}>
      <PwaIcon name={icon} color={colors.textPrimary} size={16} strokeWidth={2.4} />
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  // PWA ModifierPicker: space-y-5 groups, legend font-semibold, hint text-sm mb-2, divide-y rows (min-h-11 py-2 gap-3),
  // btn-secondary h-9 w-9 steppers, «Убрать из блюда» checkboxes space-y-2 py-1.
  content: { gap: 20 },
  group: {},
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  titleGap: { marginBottom: 8 },
  name: { color: colors.textPrimary, fontSize: 15 },
  hint: { color: colors.textMuted, fontSize: 14, marginBottom: 8 },
  price: { color: colors.textMuted, fontSize: 15 },
  description: { flex: 1 },
  option: { minHeight: 44, paddingVertical: 8, gap: 12, flexDirection: 'row', alignItems: 'center' },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  step: { height: 36, width: 36, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.white },
  disabled: { opacity: 0.35 },
  quantity: { minWidth: 18, textAlign: 'center', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  exclusions: { gap: 8 },
  exclusion: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  checkbox: { height: 16, width: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
  radio: { height: 20, width: 20, borderRadius: 10, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  radioChecked: { borderColor: colors.primary },
  radioDot: { height: 10, width: 10, borderRadius: 5, backgroundColor: colors.primary },
  error: { color: colors.danger },
});
