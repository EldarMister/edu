// Port of PWA features/admin/pages/MenuProductPrice.tsx: the price of a product as Poster shows it —
// Себестоимость + Наценка (editable) = [Цена без налога + Налог =] Итого, then Маржа and the stock basis.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import type { RecipePreviewState } from '@/services/api/menuWorkspace';
import { salePrice } from './menuRecipeDraft';
import { RecipeStockBasis } from './MenuRecipeComposition';
import { taxRateLabel } from './MenuTaxSelect';
import { PartialCostText } from './MenuWorkspaceUi';

/** A markup typed as «25», «25,5» or «-10 %» (PWA InlineMenuPrice markupValue). */
export function markupValue(draft: string): number | null {
  const normalized = draft.trim().replace(/\s*%$/, '').replace(',', '.');
  if (!/^-?\d{1,6}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value > -100 ? value : null;
}

export function ProductPriceDetails({ preview, showCosts, bindingPending, vatEnabled, total, displayLabel, editable, onPriceChange }: {
  preview: RecipePreviewState;
  showCosts: boolean;
  bindingPending: boolean;
  vatEnabled: boolean;
  total: ReactNode;
  displayLabel: string;
  editable: boolean;
  onPriceChange: (value: string) => void;
}) {
  const [markupDraft, setMarkupDraft] = useState<string>();
  const [markupError, setMarkupError] = useState('');
  const quote = preview.data;
  const missing = quote?.productionMissingCosts ?? quote?.missingCosts ?? [];
  const partialCost = quote?.partialFoodCost;
  const cost = quote?.foodCost;
  const markup = quote?.markupPercent;
  const margin = quote?.marginAmount;
  const tax = quote?.taxAmount;
  const price = quote?.price;
  const netPrice = tax != null && price != null ? price - tax : null;
  const showTax = showCosts && netPrice != null && !!tax;
  const taxFactor = netPrice != null && netPrice > 0 && price != null ? price / netPrice : null;
  const canEditMarkup = editable && cost != null && cost > 0 && taxFactor != null && markup != null;
  const inputMarkup = canEditMarkup || markupDraft !== undefined;
  const costLabel = vatEnabled && cost != null && quote?.foodCostExcludingVat === cost ? 'Себестоимость без НДС' : 'Себестоимость';

  function changeMarkup() {
    const draft = markupDraft;
    setMarkupDraft(undefined);
    if (draft === undefined) return;
    const value = markupValue(draft);
    if (value === markup) return;
    if (value == null || cost == null || taxFactor == null) {
      setMarkupError('Укажите наценку больше −100% с точностью до двух знаков после запятой.');
      return;
    }
    const next = Math.round(cost * (1 + value / 100) * taxFactor * 100) / 100;
    if (next <= 0 || salePrice(String(next)) == null) {
      setMarkupError('Цена с такой наценкой выходит за допустимый диапазон.');
      return;
    }
    onPriceChange(String(next));
  }

  return <View style={styles.stack}>
    <View style={styles.formula}>
      {showCosts ? <>
        <Readout label={costLabel}>
          {cost != null ? <Text style={styles.value}>{money(cost)}</Text>
            : preview.pending ? <Text style={styles.value} translate>Расчёт…</Text>
            : partialCost != null ? <PartialCostText style={styles.value} missing={missing}>{money(partialCost)}</PartialCostText>
            : <Text style={styles.value}>—</Text>}
        </Readout>
        <Text style={styles.sign}>+</Text>
        {inputMarkup ? <View style={styles.readout}>
          <Text style={styles.label} translate>Наценка</Text>
          <View style={styles.markupBox}>
            <TextInput accessibilityLabel="Наценка" keyboardType="numbers-and-punctuation" style={[styles.markupInput, markupError && styles.invalid]}
              value={markupDraft ?? String(markup).replace('.', ',')}
              onFocus={() => { setMarkupDraft(String(markup).replace('.', ',')); setMarkupError(''); }}
              onChangeText={(text) => { setMarkupDraft(text); setMarkupError(''); }}
              onBlur={changeMarkup} onSubmitEditing={changeMarkup} />
            <Text style={styles.unit}>%</Text>
          </View>
        </View> : <Readout label="Наценка"><Text style={styles.value}>{markup == null ? '—' : taxRateLabel(markup)}</Text></Readout>}
        <Text style={styles.sign}>=</Text>
      </> : null}
      {showTax ? <>
        <Readout label="Цена без налога"><Text style={styles.value}>{money(netPrice!)}</Text></Readout>
        <Text style={styles.sign}>+</Text>
        <Readout label="Налог"><Text style={styles.value}>{money(tax!)}</Text></Readout>
        <Text style={styles.sign}>=</Text>
      </> : null}
      <View style={styles.total}>
        <Text style={styles.label} translate>{displayLabel}</Text>
        {total}
      </View>
    </View>
    {markupError ? <Text accessibilityRole="alert" style={styles.error} translate>{markupError}</Text> : null}
    {showCosts && (margin != null || (vatEnabled && quote?.accountingConfigured)) ? <View style={styles.metrics}>
      {vatEnabled && quote?.accountingConfigured ? <View>
        <Text style={styles.metricLabel} translate>Себестоимость без НДС</Text>
        <Text style={styles.metricValue}>{quote.foodCostExcludingVat == null ? '—' : money(quote.foodCostExcludingVat)}</Text>
      </View> : null}
      {margin != null ? <View>
        <Text style={styles.metricLabel} translate>Маржа</Text><Text style={styles.metricValue}>{money(margin)}</Text>
      </View> : null}
    </View> : null}
    {bindingPending ? <Text style={styles.secondary} translate>Складская привязка появится после сохранения.</Text>
      : quote?.stockItem ? <RecipeStockBasis stockItem={quote.stockItem} /> : null}
    {showCosts && missing.length ? <Text style={styles.secondary}>Нет данных о себестоимости для {missing.join(', ')}.</Text> : null}
    {preview.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(preview.error)}{' '}
      <Text style={styles.underline} onPress={() => void preview.retry()} translate>Повторить расчёт</Text></Text> : null}
  </View>;
}

function Readout({ label, children }: { label: string; children: ReactNode }) {
  return <View style={styles.readout} accessibilityLabel={label}>
    <Text style={styles.label} translate>{label}</Text>
    {children}
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  formula: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: spacing.sm, rowGap: spacing.sm },
  readout: { gap: 4, minWidth: 72 },
  total: { gap: 4, width: 150, maxWidth: '100%' },
  label: { fontSize: 12, color: colors.textMuted },
  value: { fontSize: 15, color: colors.textPrimary, minHeight: 40, paddingTop: 10 },
  sign: { fontSize: 15, color: colors.textMuted, paddingBottom: 10 },
  markupBox: { flexDirection: 'row', alignItems: 'center', width: 96, height: 40, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, backgroundColor: colors.white, paddingRight: 8 },
  markupInput: { flex: 1, minWidth: 0, height: 38, paddingHorizontal: 10, fontSize: 14, color: colors.textPrimary },
  unit: { fontSize: 13, color: colors.textMuted },
  invalid: { color: colors.danger },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8 },
  metricLabel: { fontSize: 13, color: colors.textMuted },
  metricValue: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  error: { fontSize: 14, color: colors.danger },
  underline: { textDecorationLine: 'underline' },
});
