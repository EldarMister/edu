import { useVatEnabled } from '@/features/settings/api';
import { apiError } from '@/lib/api';
import { money, taxRateLabel } from '@/lib/format';
import { qty } from './api';
import { PartialCost } from './PartialCost';
import type { RecipeCostEstimate, RecipePreview } from './recipe-preview-api';
import { unitLabel } from './units';

export function RecipeStockBasis({ stockItem }: { stockItem: NonNullable<RecipePreview['stockItem']> }) {
  return <p className="text-sm text-text-secondary">
    При продаже списывается <strong className="text-text-primary">{stockItem.name}</strong>
    {' · '}{qty(stockItem.amount, unitLabel(stockItem.unit))}
    {stockItem.warehouseName ? ' · ' + stockItem.warehouseName : ''}
  </p>;
}

export function RecipeCostSummary({ preview, showCosts, showPriceMetrics = true, showMissing = true, showError = true }: {
  preview: {
    data?: RecipeCostEstimate & Partial<Pick<RecipePreview, 'stockItem' | 'productionMissingCosts'>>;
    pending: boolean;
    error: unknown;
    retry: () => Promise<unknown>;
  };
  showCosts: boolean;
  showPriceMetrics?: boolean;
  showMissing?: boolean;
  showError?: boolean;
}) {
  const vat = useVatEnabled();
  const match = preview.data;
  const stockItem = match?.stockItem;
  const missing = stockItem ? match?.productionMissingCosts ?? match?.missingCosts : match?.missingCosts;
  const partial = match?.partialFoodCost ?? null;
  const incomplete = match?.foodCost == null && partial != null;
  const metrics = match && (showPriceMetrics || incomplete) ? [
    { key: 'food', label: 'Фудкост', value: match.foodCostPercent, format: taxRateLabel },
    { key: 'markup', label: 'Наценка', value: match.markupPercent, format: taxRateLabel },
    { key: 'margin', label: 'Маржа', value: match.marginAmount, format: money },
  ].filter(({ key, value }) => incomplete ? key !== 'margin' : value != null && Number.isFinite(value)) : [];
  if (!showCosts && !stockItem) return null;
  return <div className="space-y-2 text-sm">
    {showCosts && <dl className="flex flex-wrap gap-x-5 gap-y-2" aria-live="polite">
      <div data-recipe-metric="cost"><dt className="text-text-muted">{vat ? 'Учётная себестоимость' : stockItem ? 'Себестоимость по складу' : 'Себестоимость'}</dt>
        <dd className="font-medium tabular-nums">{match?.foodCost == null
          ? preview.pending ? 'Расчёт…' : partial != null ? <PartialCost value={partial} missing={missing ?? []} format={money} />
          : match && !match.accountingConfigured ? 'Не настроена' : 'Не рассчитана'
          : money(match.foodCost)}</dd></div>
      {vat && match?.accountingConfigured && <div data-recipe-metric="net-cost"><dt className="text-text-muted">Себестоимость без НДС</dt>
        <dd className="font-medium tabular-nums">{match.foodCostExcludingVat == null ? '—' : money(match.foodCostExcludingVat)}</dd></div>}
      {metrics.map(({ key, label, value, format }) => <div key={key} data-recipe-metric={key}>
        <dt className="text-text-muted">{label}</dt><dd className="font-medium tabular-nums">{incomplete || value == null ? '—' : format(value)}</dd>
      </div>)}
    </dl>}
    {stockItem && <RecipeStockBasis stockItem={stockItem} />}
    {showCosts && showMissing && !!missing?.length && <p className="text-text-secondary" role="status">
      {partial != null && match?.foodCost == null
        ? <>* Посчитано без учёта: {missing.join(', ')} — по ним нет данных о себестоимости.</>
        : <>Калькуляция неполная. Нет данных о себестоимости для {missing.join(', ')}.</>}
    </p>}
    {showError && !!preview.error && <p role="alert" className="text-danger">{apiError(preview.error)}{' '}
      <button type="button" className="underline" onClick={() => void preview.retry()}>Повторить расчёт</button></p>}
  </div>;
}
