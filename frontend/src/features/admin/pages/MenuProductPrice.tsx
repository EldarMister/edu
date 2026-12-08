import { useId, useState, type ReactNode } from 'react';
import { apiError } from '@/lib/api';
import { money, taxRateLabel } from '@/lib/format';
import { PartialCost } from './warehouse/PartialCost';
import { RecipeStockBasis } from './warehouse/RecipeCostSummary';
import type { useRecipePreview } from './warehouse/recipe-preview-api';
import { markupValue } from './InlineMenuPrice';
import { salePrice } from './menu-sale-price';

export function ProductFormatOption({ name, checked, label, description, onSelect, disabled }: {
  name: string;
  checked: boolean;
  label: string;
  description: string;
  onSelect: () => void;
  disabled?: boolean;
}) {
  return <label className="poster-goods-mode-option">
    <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
    <span><strong>{label}</strong> <span className="text-text-muted">({description})</span></span>
  </label>;
}

export function ProductPriceDetails({ preview, showCosts, bindingPending, vatEnabled, total, displayLabel, editable, onPriceChange }: {
  preview: ReturnType<typeof useRecipePreview>;
  showCosts: boolean;
  bindingPending: boolean;
  vatEnabled: boolean;
  total: ReactNode;
  displayLabel: string;
  editable: boolean;
  onPriceChange: (value: string) => void;
}) {
  const errorId = useId();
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
    const price = Math.round(cost * (1 + value / 100) * taxFactor * 100) / 100;
    if (price <= 0 || salePrice(String(price)) == null) {
      setMarkupError('Цена с такой наценкой выходит за допустимый диапазон.');
      return;
    }
    onPriceChange(String(price));
  }

  return <>
    <div className="poster-goods-price-line">
      {showCosts && <>
        <PriceReadout label={costLabel}>
          {cost != null ? money(cost)
            : preview.pending ? 'Расчёт…'
              : partialCost != null ? <PartialCost value={partialCost} missing={missing} format={money} /> : '—'}
        </PriceReadout>
        <span className="poster-goods-formula-sign" aria-hidden="true">+</span>
        {inputMarkup ? <div className="poster-goods-price-readout poster-goods-markup">
          <span className="poster-goods-price-label">Наценка</span>
          <div className="poster-number-unit">
            <input type="text" inputMode="decimal" aria-label="Наценка" className="input min-w-0"
              value={markupDraft ?? String(markup).replace('.', ',')}
              aria-invalid={!!markupError} aria-describedby={markupError ? errorId : undefined}
              onFocus={() => { setMarkupDraft(String(markup).replace('.', ',')); setMarkupError(''); }}
              onChange={(event) => { setMarkupDraft(event.target.value); setMarkupError(''); }}
              onBlur={changeMarkup} onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                if (event.key === 'Escape') { event.preventDefault(); setMarkupDraft(undefined); setMarkupError(''); }
              }} />
            <span aria-hidden="true">%</span>
          </div>
        </div> : <PriceReadout label="Наценка">{markup == null ? '—' : taxRateLabel(markup)}</PriceReadout>}
        <span className="poster-goods-formula-sign" aria-hidden="true">=</span>
      </>}
      {showTax && <>
        <PriceReadout label="Цена без налога">{money(netPrice)}</PriceReadout>
        <span className="poster-goods-formula-sign" aria-hidden="true">+</span>
        <PriceReadout label="Налог">{money(tax)}</PriceReadout>
        <span className="poster-goods-formula-sign" aria-hidden="true">=</span>
      </>}
      <div className="poster-goods-price-total">
        <span className="poster-goods-price-label">{displayLabel}</span>
        {total}
      </div>
    </div>
    {markupError && <p id={errorId} role="alert" className="text-sm text-danger">{markupError}</p>}
    {showCosts && (margin != null || vatEnabled && quote?.accountingConfigured) && <details className="text-sm">
      <summary className="recipe-link w-fit cursor-pointer">Детали расчёта</summary>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
        {vatEnabled && quote?.accountingConfigured && <div>
          <dt className="text-text-muted">Себестоимость без НДС</dt>
          <dd className="tabular-nums">{quote.foodCostExcludingVat == null ? '—' : money(quote.foodCostExcludingVat)}</dd>
        </div>}
        {margin != null && <div>
          <dt className="text-text-muted">Маржа</dt><dd className="tabular-nums">{money(margin)}</dd>
        </div>}
      </dl>
    </details>}
    {bindingPending ? <p className="text-sm text-text-secondary">Складская привязка появится после сохранения.</p>
      : quote?.stockItem && <RecipeStockBasis stockItem={quote.stockItem} />}
    {showCosts && !!missing.length && <p role="status" className="text-sm text-text-secondary">
      Нет данных о себестоимости для {missing.join(', ')}.
    </p>}
    {preview.error && <p role="alert" className="text-sm text-danger">{apiError(preview.error)}{' '}
      <button type="button" className="underline" onClick={() => void preview.retry()}>Повторить расчёт</button>
    </p>}
  </>;
}

function PriceReadout({ label, children }: { label: string; children: ReactNode }) {
  return <div className="poster-goods-price-readout">
    <span className="poster-goods-price-label">{label}</span>
    <output aria-label={label}>{children}</output>
  </div>;
}
