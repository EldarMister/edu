import { useQuery } from '@tanstack/react-query';
import { useT } from '@/lib/i18n';
import { Toggle } from '@/components/Toggle';
import { api } from '@/lib/api';
import type { PriceDrafts, RuleDrafts, SourceRuleDraft } from './menu-order-source-prices';

type Source = { id: string; name: string; visibleOnPos: boolean };

function useCatalogOrderSources() {
  return useQuery({
    queryKey: ['admin', 'order-source-catalog'],
    queryFn: async () => (await api.get<Source[]>('/order-sources/catalog')).data,
  });
}

function LoadSourcesAgain({ retry }: { retry: () => void }) {
  const t = useT();
  return <button type="button" className="text-sm text-primary" onClick={retry}>{t('Загрузить источники заказа повторно')}</button>;
}

export function CategoryOrderSourceFields({ hidden, onChange, disabled }: {
  hidden: Record<string, boolean>; onChange: (sourceId: string, visible: boolean) => void; disabled: boolean;
}) {
  const t = useT();
  const sources = useCatalogOrderSources();
  if (sources.isError) return <LoadSourcesAgain retry={() => void sources.refetch()} />;
  if (!sources.data?.length) return null;
  return <fieldset disabled={disabled} className="grid gap-2">
    <legend className="mb-2 text-sm font-semibold">{t('Показывать категорию в источниках заказа')}</legend>
    {sources.data.map((source) => <label key={source.id} className="flex min-h-8 items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={!hidden[source.id]}
        onChange={(event) => onChange(source.id, event.target.checked)} />{source.name}
    </label>)}
  </fieldset>;
}

type VariantPrices = { key: string; name: string; price: string; sourcePrices?: PriceDrafts };

export function MenuOrderSourceFields({ rules, changeRule, variants, changeVariantPrice, basePrice, priceBasis, disabled, className = '' }: {
  rules: RuleDrafts; changeRule: (sourceId: string, update: Partial<SourceRuleDraft>) => void;
  variants: VariantPrices[]; changeVariantPrice: (variantKey: string, sourceId: string, price: string | null) => void;
  basePrice: string; priceBasis?: string; disabled: boolean; className?: string;
}) {
  const t = useT();
  const sources = useCatalogOrderSources();
  if (sources.isError) return <LoadSourcesAgain retry={() => void sources.refetch()} />;
  if (!sources.data?.length) return null;
  const priceLabel = priceBasis ? t('Цена за') + ' ' + priceBasis : t('Цена');
  return <details className={`max-w-3xl ${className}`}>
    <summary className="w-fit cursor-pointer py-2 text-sm text-primary">{t('Настройки цен и отображение для заведений')}</summary>
    <fieldset disabled={disabled} className="mt-2 max-w-[40rem] space-y-2 rounded-lg bg-background p-3">
      <legend className="sr-only">{t('Источники заказов')}</legend>
      <p className="text-sm text-text-muted" aria-hidden="true">{t('Источники заказов')}</p>
      {sources.data.map(({ id, name }) => {
        const rule = rules[id] ?? { visible: true, price: null };
        return <div key={id} className="grid gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <Toggle checked={rule.visible} disabled={disabled} ariaLabel={t('Показывать в') + ' ' + name}
              onChange={(visible) => changeRule(id, { visible })} />
            <span className="min-w-0 grow break-words text-sm">{name}</span>
            {!variants.length && <SourcePriceField ariaLabel={priceLabel + ' · ' + name} price={rule.price}
              fallback={basePrice} disabled={!rule.visible || disabled} onChange={(price) => changeRule(id, { price })} />}
          </div>
          {rule.visible && variants.map((variant) => <div key={variant.key} className="flex items-center justify-between gap-2 pl-6 sm:pl-14">
            <span className="min-w-0 grow break-words text-sm">{variant.name || t('Вариант')}</span>
            <SourcePriceField ariaLabel={priceLabel + ' ' + (variant.name || t('Вариант')) + ' · ' + name}
              price={variant.sourcePrices?.[id] ?? null} fallback={variant.price} disabled={disabled}
              onChange={(price) => changeVariantPrice(variant.key, id, price)} />
          </div>)}
        </div>;
      })}
    </fieldset>
  </details>;
}

function SourcePriceField({ ariaLabel, price, fallback, disabled, onChange }: {
  ariaLabel: string; price: string | null; fallback: string; disabled: boolean; onChange: (value: string | null) => void;
}) {
  const t = useT();
  return <span className="inline-flex shrink-0 items-center gap-1">
    <span className="relative w-20 sm:w-32">
    <input type="text" inputMode="decimal" className="input !pr-7 text-right" aria-label={ariaLabel} disabled={disabled}
      value={price ?? fallback} onChange={(event) => onChange(event.target.value)} />
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-text-muted">с</span>
    </span>
    <button type="button" className="grid h-9 w-7 place-items-center text-lg text-text-muted enabled:hover:text-primary disabled:opacity-30"
      aria-label={t('Вернуть основную цену') + ': ' + ariaLabel} title={t('Вернуть основную цену')} disabled={disabled || price === null}
      onClick={() => onChange(null)}>×</button>
  </span>;
}
