// Port of PWA features/admin/pages/MenuOrderSourceFields.tsx: where a menu position is shown and at which price,
// per order source (the cafe itself, delivery services…), folded under «Настройки цен и отображение для заведений».
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import type { PriceDrafts, RuleDrafts, SourceRuleDraft } from './menuRecipeDraft';

type Source = { id: string; name: string; visibleOnPos: boolean };

export function useCatalogOrderSources() {
  return useQuery({
    queryKey: ['admin', 'order-source-catalog'],
    queryFn: async () => (await api.get<Source[]>('/order-sources/catalog')).data,
  });
}

function LoadSourcesAgain({ retry }: { retry: () => void }) {
  return <FastPressable accessibilityRole="button" onPress={retry} style={styles.retry}>
    <Text style={styles.link} translate>Загрузить источники заказа повторно</Text>
  </FastPressable>;
}

/** PWA CategoryOrderSourceFields: a category is shown in every source unless it is unticked there. */
export function CategoryOrderSourceFields({ hidden, onChange, disabled }: {
  hidden: Record<string, boolean>; onChange: (sourceId: string, visible: boolean) => void; disabled: boolean;
}) {
  const sources = useCatalogOrderSources();
  if (sources.isError) return <LoadSourcesAgain retry={() => void sources.refetch()} />;
  if (!sources.data?.length) return null;
  return <View style={styles.categoryBox}>
    <Text style={styles.legend} translate>Показывать категорию в источниках заказа</Text>
    {sources.data.map((source) => {
      const checked = !hidden[source.id];
      return <FastPressable key={source.id} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} disabled={disabled}
        onPress={() => onChange(source.id, !checked)} style={styles.checkRow}>
        <View style={[styles.checkbox, checked && styles.checkboxOn]}>{checked ? <Text style={styles.checkMark}>✓</Text> : null}</View>
        <Text style={styles.text}>{source.name}</Text>
      </FastPressable>;
    })}
  </View>;
}

type VariantPrices = { key: string; name: string; price: string; sourcePrices?: PriceDrafts };

export function MenuOrderSourceFields({ rules, changeRule, variants, changeVariantPrice, basePrice, priceBasis, disabled }: {
  rules: RuleDrafts; changeRule: (sourceId: string, update: Partial<SourceRuleDraft>) => void;
  variants: VariantPrices[]; changeVariantPrice: (variantKey: string, sourceId: string, price: string | null) => void;
  basePrice: string; priceBasis?: string; disabled: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const sources = useCatalogOrderSources();
  if (sources.isError) return <LoadSourcesAgain retry={() => void sources.refetch()} />;
  if (!sources.data?.length) return null;
  const priceLabel = priceBasis ? t('Цена за') + ' ' + priceBasis : t('Цена');
  return <View style={styles.root}>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.summary}>
      <Text style={styles.link} translate>Настройки цен и отображение для заведений</Text>
    </FastPressable>
    {open ? <View style={styles.box} accessibilityLabel={t('Источники заказов')} pointerEvents={disabled ? 'none' : 'auto'}>
      <Text style={styles.muted} translate>Источники заказов</Text>
      {sources.data.map(({ id, name }) => {
        const rule = rules[id] ?? { visible: true, price: null };
        return <View key={id} style={styles.source}>
          <View style={styles.row}>
            <Toggle checked={rule.visible} disabled={disabled} accessibilityLabel={t('Показывать в') + ' ' + name}
              onChange={(visible) => changeRule(id, { visible })} />
            <Text style={[styles.text, styles.grow]}>{name}</Text>
            {!variants.length ? <SourcePriceField label={priceLabel + ' · ' + name} price={rule.price} fallback={basePrice}
              disabled={!rule.visible || disabled} onChange={(price) => changeRule(id, { price })} /> : null}
          </View>
          {rule.visible ? variants.map((variant) => <View key={variant.key} style={[styles.row, styles.variantRow]}>
            <Text style={[styles.text, styles.grow]}>{variant.name || t('Вариант')}</Text>
            <SourcePriceField label={priceLabel + ' ' + (variant.name || t('Вариант')) + ' · ' + name}
              price={variant.sourcePrices?.[id] ?? null} fallback={variant.price} disabled={disabled}
              onChange={(price) => changeVariantPrice(variant.key, id, price)} />
          </View>) : null}
        </View>;
      })}
    </View> : null}
  </View>;
}

function SourcePriceField({ label, price, fallback, disabled, onChange }: {
  label: string; price: string | null; fallback: string; disabled: boolean; onChange: (value: string | null) => void;
}) {
  const t = useT();
  const reset = disabled || price === null;
  return <View style={styles.priceField}>
    <View style={styles.priceBox}>
      <TextInput style={[styles.input, disabled && styles.disabled]} keyboardType="decimal-pad" accessibilityLabel={label} editable={!disabled}
        value={price ?? fallback} onChangeText={onChange} />
      <Text style={styles.currency} pointerEvents="none">с</Text>
    </View>
    <FastPressable accessibilityRole="button" accessibilityLabel={t('Вернуть основную цену') + ': ' + label} disabled={reset}
      onPress={() => onChange(null)} style={[styles.reset, reset && styles.resetOff]}>
      <Text style={styles.resetText}>×</Text>
    </FastPressable>
  </View>;
}

const styles = StyleSheet.create({
  root: { maxWidth: 768 },
  summary: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  retry: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  box: { marginTop: spacing.sm, gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.background, padding: spacing.md, maxWidth: 640 },
  source: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  variantRow: { paddingLeft: spacing.xl },
  grow: { flex: 1, minWidth: 0 },
  link: { fontSize: 14, color: colors.primary },
  muted: { fontSize: 14, color: colors.textMuted },
  text: { fontSize: 14, color: colors.textPrimary },
  legend: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, marginBottom: spacing.xs },
  priceField: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  priceBox: { width: 104, justifyContent: 'center' },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingLeft: spacing.sm, paddingRight: 24,
    textAlign: 'right', fontSize: 14, color: colors.textPrimary, backgroundColor: colors.card },
  disabled: { opacity: 0.5 },
  currency: { position: 'absolute', right: 10, fontSize: 14, color: colors.textMuted },
  reset: { width: 28, height: 36, alignItems: 'center', justifyContent: 'center' },
  resetOff: { opacity: 0.3 },
  resetText: { fontSize: 18, color: colors.textMuted },
  categoryBox: { gap: spacing.sm },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { color: '#fff', fontSize: 12, lineHeight: 14, fontWeight: '700' },
});
