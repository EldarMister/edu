// Port of PWA features/admin/pages/MenuProductPrice.tsx: the price of a product as Poster shows it —
// Себестоимость + Наценка (editable) = [Цена без налога + Налог =] Итого, then Маржа and the stock basis.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { money } from '@/utils/format';
import type { RecipePreviewState } from '@/services/api/menuWorkspace';
import { salePrice } from './menuRecipeDraft';
import { RecipeStockBasis } from './MenuRecipeComposition';
import { taxRateLabel } from './MenuTaxSelect';
import { PartialCostText } from './MenuWorkspaceUi';
import { UnitInput } from './UnitInput';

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
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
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

  // PWA menu-goods-poster.css: below 640 px the signs of the formula are hidden.
  const sign = (mark: string) => wide ? <Text style={styles.sign}>{mark}</Text> : null;
  return <View style={styles.stack}>
    <View style={[styles.formula, !wide && styles.formulaPhone]}>
      {showCosts ? <>
        <Readout label={costLabel}>
          {cost != null ? <Text style={styles.value}>{money(cost)}</Text>
            : preview.pending ? <Text style={styles.value} translate>Расчёт…</Text>
            : partialCost != null ? <PartialCostText style={styles.value} missing={missing}>{money(partialCost)}</PartialCostText>
            : <Text style={styles.value}>—</Text>}
        </Readout>
        {sign('+')}
        {inputMarkup ? <View style={styles.markup}>
          <Text style={styles.label} translate>Наценка</Text>
          <UnitInput unit="%" accessibilityLabel="Наценка" keyboardType="numbers-and-punctuation" invalid={!!markupError}
            value={markupDraft ?? String(markup).replace('.', ',')}
            onFocus={() => { setMarkupDraft(String(markup).replace('.', ',')); setMarkupError(''); }}
            onChangeText={(text) => { setMarkupDraft(text); setMarkupError(''); }}
            onBlur={changeMarkup} onSubmitEditing={changeMarkup} />
        </View> : <Readout label="Наценка"><Text style={styles.value}>{markup == null ? '—' : taxRateLabel(markup)}</Text></Readout>}
        {sign('=')}
      </> : null}
      {showTax ? <>
        <Readout label="Цена без налога"><Text style={styles.value}>{money(netPrice!)}</Text></Readout>
        {sign('+')}
        <Readout label="Налог"><Text style={styles.value}>{money(tax!)}</Text></Readout>
        {sign('=')}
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
    {bindingPending ? <Text style={styles.secondary}>{t('После сохранения появится отдельная складская позиция.')}
        {showCosts ? ` ${t('Себестоимость и наценка посчитаются после её первой поставки.')}` : ''}</Text>
      : quote?.stockItem ? <RecipeStockBasis stockItem={quote.stockItem} /> : null}
    {showCosts && missing.length ? <Text style={styles.secondary}>Нет данных о себестоимости для {missing.join(', ')}.</Text> : null}
    {preview.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(preview.error)}{' '}
      <Text style={styles.underline} onPress={() => void preview.retry()} translate>Повторить расчёт</Text></Text> : null}
  </View>;
}

function Readout({ label, children }: { label: string; children: ReactNode }) {
  return <View style={styles.readout} accessibilityLabel={label}>
    <Text style={styles.label} translate>{label}</Text>
    <View style={styles.readoutBox}>{children}</View>
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  formula: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 12, rowGap: spacing.sm },
  formulaPhone: { columnGap: 10 },
  readout: { gap: 3 },
  readoutBox: { minWidth: 86, height: 40, justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 4,
    backgroundColor: colors.background },
  total: { gap: 3, width: 114, maxWidth: '100%' },
  markup: { gap: 3, width: 107, maxWidth: '100%' },
  label: { fontSize: 12, color: colors.textMuted },
  value: { fontSize: 14, color: colors.textPrimary },
  sign: { fontSize: 20, lineHeight: 40, color: colors.textMuted },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8 },
  metricLabel: { fontSize: 13, color: colors.textMuted },
  metricValue: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  error: { fontSize: 14, color: colors.danger },
  underline: { textDecorationLine: 'underline' },
});
