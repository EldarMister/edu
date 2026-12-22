import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { posLayout, usePosPalette } from '@/theme/pos';
import { money } from '@/utils/format';
import { useItemsPackaging, type PackagingChoice } from '@/services/api/waiter';
import type { OrderItem } from '@/types';

type Option = { id: string; name: string; unit: string };

/** Не больше 10 упаковок на одно блюдо (при упаковке вместе — на каждое отмеченное). */
export const PACKAGING_PER_ITEM = 10;

/** Целые штуки: упаковку не делят. */
export function stepCount(current: Record<string, number>, id: string, delta: number) {
  return { ...current, [id]: Math.max(0, Math.round((current[id] ?? 0) + delta)) };
}

function itemName(item: OrderItem) {
  return item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot;
}

/** Список упаковок со счётчиками −/+. maxTotal — предел суммы по всем упаковкам. */
export function PackagingSteppers({ options, counts, disabled, maxTotal, onChange }: {
  options: Option[];
  counts: Record<string, number>;
  disabled?: boolean;
  maxTotal?: number;
  onChange: (id: string, delta: number) => void;
}) {
  const t = useT();
  const till = usePosPalette();
  const step = (off: boolean, add = false) => till ? [styles.tillStep, { backgroundColor: add && !off ? till.accent : till.dark }] : [styles.stepperButton, off && styles.off];
  const sign = (off: boolean, add = false) => till ? [styles.tillSign, { color: off ? till.off : add ? till.onColor : till.ink }] : add ? styles.stepperPlus : styles.stepperMinus;
  const full = maxTotal !== undefined && Object.values(counts).reduce((sum, value) => sum + value, 0) >= maxTotal;
  return (
    <View style={styles.steppers} accessibilityRole="list" accessibilityLabel={t('Упаковки')}>
      {options.map((option) => {
        const count = counts[option.id] ?? 0;
        const least = count <= 0 || !!disabled;
        const most = !!disabled || full;
        return (
          <View key={option.id} style={till ? [styles.stepperRow, styles.tillRow, { backgroundColor: till.tile, borderColor: count > 0 ? till.accent : till.tile }]
            : [styles.stepperRow, count > 0 && styles.stepperRowActive]}>
            <Text style={[styles.stepperName, till && { fontSize: 16, color: till.ink }]} numberOfLines={1}>{option.name}</Text>
            <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Убрать')}: ${option.name}`}
              disabled={least} onPress={() => onChange(option.id, -1)} style={step(least)}>
              <Text style={sign(least)}>−</Text>
            </FastPressable>
            <Text style={styles.stepperCount}>
              {count} <Text style={styles.stepperUnit}>{option.unit}</Text>
            </Text>
            <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Добавить')}: ${option.name}`}
              disabled={most} onPress={() => onChange(option.id, 1)} style={step(most, true)}>
              <Text style={sign(most, true)}>+</Text>
            </FastPressable>
          </View>
        );
      })}
    </View>
  );
}

/**
 * «Упаковать»: официант выбирает одну или несколько упаковок (разные размеры контейнеров, пакеты, коробки)
 * и их количество. Предзаполнено прежним выбором или упаковками из техкарт. Выбранное списывается со склада.
 * Несколько блюд — в одну упаковку: выбранное спишется один раз на все отмеченные блюда.
 */
export function PackagingSheet({ orderId, items, submitting, onClose, onSubmit }: {
  orderId: string;
  items: OrderItem[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (items: OrderItem[], patch: { packed: boolean; packaging?: PackagingChoice[] }) => void;
}) {
  const t = useT();
  const query = useItemsPackaging(orderId, items.map((item) => item.id));
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!query.data) return;
    setCounts(Object.fromEntries(query.data.selected.map(({ ingredientId, quantity }) => [ingredientId, quantity])));
  }, [query.data]);

  const options = query.data?.options ?? [];
  const chosen = options.flatMap(({ id }) => (counts[id] ?? 0) > 0 ? [{ ingredientId: id, quantity: counts[id] }] : []);
  const change = (id: string, delta: number) => setCounts((current) => stepCount(current, id, delta));
  const limit = PACKAGING_PER_ITEM * items.length;
  const total = chosen.reduce((sum, { quantity }) => sum + quantity, 0);

  return (
    <BottomSheet
      visible={items.length > 0}
      // PWA PackagingModal: Modal max-w-md.
      modal={448}
      till
      panelStyle={{ maxWidth: 448 }}
      onClose={onClose}
      dismissible={!submitting}
      title={items.length > 1 ? 'Упаковать вместе' : 'Упаковать'}
      footer={items.length > 0 ? <Button title="Упаковать" fontWeight="600" loading={submitting}
        disabled={query.isPending || total > limit} onPress={() => onSubmit(items, { packed: true, packaging: chosen })} /> : null}
    >
      {items.length > 0 ? <View style={styles.body}>
        <View style={styles.selected}>
          {items.map((item) => <View key={item.id} style={styles.selectedRow}>
            <Text style={styles.selectedName} numberOfLines={1}>{itemName(item)}</Text>
            <Text style={styles.selectedMeta}>×{item.quantity} · {money(item.finalPrice)}</Text>
          </View>)}
        </View>
        {query.isPending ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /></View>
          : query.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
            : !options.length ? <Text style={styles.empty} translate>
              Упаковки не заведены. Добавьте их в админке: Меню → Упаковки. Блюдо будет отмечено упакованным без списания.
            </Text>
              : <View style={styles.choices}>
                <PackagingSteppers options={options} counts={counts} disabled={submitting} maxTotal={limit} onChange={change} />
                {total >= limit ? <Text style={[styles.limit, total > limit && styles.limitOver]}>
                  {t('Не больше')} {limit} {t(items.length > 1 ? 'упаковок на отмеченные блюда' : 'упаковок на блюдо')}
                </Text> : null}
              </View>}
      </View> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  // PWA: rounded-xl border bg-background px-3 py-2, rows text-sm.
  selected: { gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.background,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  selectedRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  selectedName: { flexShrink: 1, minWidth: 0, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  selectedMeta: { flexShrink: 0, fontSize: fontSize.sm, color: colors.textMuted },
  loading: { alignItems: 'center', paddingVertical: spacing.xl },
  error: { fontSize: fontSize.sm, color: colors.danger },
  empty: { borderRadius: 12, backgroundColor: colors.background, paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    fontSize: fontSize.sm, color: colors.textSecondary },
  choices: { gap: spacing.sm },
  steppers: { gap: spacing.sm },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderColor: colors.border,
    borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  stepperRowActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  stepperName: { flex: 1, minWidth: 0, fontSize: 15, color: colors.textPrimary },
  stepperButton: { width: 36, height: 36, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border },
  stepperMinus: { fontSize: 18, color: colors.textSecondary },
  stepperPlus: { fontSize: 18, color: colors.primary },
  stepperCount: { width: 56, flexShrink: 0, textAlign: 'center', fontSize: 15, fontWeight: '500', color: colors.textPrimary,
    fontVariant: ['tabular-nums'] },
  stepperUnit: { fontSize: 12, fontWeight: '400', color: colors.textMuted },
  off: { opacity: 0.4 },
  // pos.css .packaging-row, .packaging-step.
  tillRow: { minHeight: 60, paddingVertical: 2, paddingRight: 2, paddingLeft: 12, borderWidth: 2, borderRadius: posLayout.radius },
  tillStep: { width: 52, height: 52, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: posLayout.radius },
  tillSign: { fontSize: 26, lineHeight: 30 },
  limit: { fontSize: 12, color: colors.textMuted },
  limitOver: { color: colors.danger },
});
