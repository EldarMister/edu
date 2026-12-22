// The arithmetic of the «EDU AI» tab for a server that still counts actions (before the percentage limit).
import type { AiLegacyOverview, AiModelPrice, AiTariffUpdate } from '@/services/api/platform';

export type AiPriceForm = Record<keyof AiModelPrice, string>;
export interface AiForm {
  usdRate: string;
  marginPercent: string;
  actionsPerMonth: string;
  trialActions: string;
  actionCostUsd: string;
  autoPrice: boolean;
  autoRates: boolean;
  proActions: string;
  proPrice: string;
  prices: Record<string, AiPriceForm>;
}

const num = (value: string) => Number(value.replace(',', '.'));
/** Rounds a price up to tens; the tiny step back keeps an exact 1 200 from becoming 1 210. */
export const ceil10 = (value: number) => Math.ceil(value / 10 - 1e-9) * 10;

export function aiForm(data: AiLegacyOverview): AiForm {
  const { tariff } = data;
  return {
    usdRate: String(tariff.usdRate),
    marginPercent: String(tariff.marginPercent),
    actionsPerMonth: String(tariff.actionsPerMonth),
    trialActions: String(tariff.trialActions),
    actionCostUsd: String(tariff.actionCostUsd),
    autoPrice: tariff.autoPrice,
    autoRates: data.rates?.auto ?? false,
    proActions: String(tariff.proActionsPerMonth ?? data.pro?.actionsPerMonth ?? 300),
    proPrice: String(data.pro?.price ?? ''),
    prices: Object.fromEntries(Object.entries(tariff.modelPrices).map(([model, price]) => [model, {
      input: String(price.input),
      cachedInput: String(price.cachedInput),
      // OpenAI bills a cache write at 1.25 of the input price.
      cacheWrite: String(price.cacheWrite ?? Math.round(price.input * 12_500) / 10_000),
      output: String(price.output),
    }])),
  };
}

export interface AiPlanNumbers {
  actions: number;
  costUsd: number;
  costSom: number;
  /** By the formula: the month's cost ÷ (1 − margin), rounded up to tens. */
  recommended: number;
  /** What the cafe pays: the calculated price or the one typed by hand. */
  price: number;
  /** What stays with the platform at least. */
  keeps: number;
  /** The most the platform spends on one cafe a month. */
  capUsd: number;
}

export function aiNumbers(form: AiForm, catalogPrice: string) {
  const rate = num(form.usdRate);
  const margin = num(form.marginPercent);
  const cost = num(form.actionCostUsd);
  const share = 1 - margin / 100;
  const valid = rate > 0 && margin >= 0 && margin <= 95 && num(form.actionsPerMonth) >= 1 && cost > 0 && num(form.trialActions) >= 0
    && num(form.proActions) >= 1 && (form.autoPrice || num(form.proPrice) >= 0)
    && Object.values(form.prices).every((price) => num(price.input) > 0 && num(price.output) > 0 && num(price.cachedInput) >= 0 && num(price.cacheWrite) >= 0);
  const plan = (actions: number, manualPrice: number): AiPlanNumbers => {
    const costUsd = actions * cost;
    const recommended = valid ? ceil10(costUsd * rate / share) : 0;
    const price = form.autoPrice ? recommended : manualPrice;
    return { actions, costUsd, costSom: costUsd * rate, recommended, price, keeps: price * margin / 100, capUsd: price * share / rate };
  };
  return {
    valid, margin, cost,
    trialCapUsd: num(form.trialActions) * cost,
    base: plan(num(form.actionsPerMonth), Number(catalogPrice)),
    pro: plan(num(form.proActions), num(form.proPrice)),
  };
}

/** With automatic rates the server keeps its own rate and model prices, so they are not sent. */
export function aiTariffBody(form: AiForm): AiTariffUpdate {
  const common: AiTariffUpdate = {
    proActionsPerMonth: num(form.proActions),
    proPriceMonthly: form.autoPrice ? null : num(form.proPrice),
    marginPercent: num(form.marginPercent),
    actionsPerMonth: num(form.actionsPerMonth),
    trialActions: num(form.trialActions),
    actionCostUsd: num(form.actionCostUsd),
    autoPrice: form.autoPrice,
    autoRates: form.autoRates,
  };
  if (form.autoRates) return common;
  return {
    ...common,
    usdRate: num(form.usdRate),
    modelPrices: Object.fromEntries(Object.entries(form.prices).map(([model, price]) => [model, {
      input: num(price.input), cachedInput: num(price.cachedInput), cacheWrite: num(price.cacheWrite), output: num(price.output),
    }])),
  };
}
