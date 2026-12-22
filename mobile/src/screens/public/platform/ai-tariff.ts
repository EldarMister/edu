// The arithmetic of the «EDU AI» tab (PWA features/platform/PlatformAiPage.tsx). The formulas are the server's own
// (ai-pricing.ts), so the calculation is seen before it is saved.
import type { AiModelPrice, AiOverview, AiTariffUpdate } from '@/services/api/platform';

export type AiPriceForm = Record<keyof AiModelPrice, string>;
export interface AiTariffForm {
  /** The price is counted from the limit; otherwise the limit from the price typed by hand. */
  autoPrice: boolean;
  autoRates: boolean;
  usdRate: string;
  fee: string;
  margin: string;
  speech: string;
  budget: string;
  proBudget: string;
  trial: string;
  price: string;
  proPrice: string;
  prices: Record<string, AiPriceForm>;
}

/** An empty field is not a zero. */
const num = (value: string) => (value.trim() === '' ? NaN : Number(value.replace(',', '.')));

/** The month's limit in som ÷ (1 − margin), rounded up to tens; the tiny step back keeps an exact 1 200 from becoming 1 210. */
export const priceFor = (budgetUsd: number, somPerUsd: number, margin: number) => Math.ceil(budgetUsd * somPerUsd / (1 - margin / 100) / 10 - 1e-9) * 10;
/** What a cafe may spend on OpenAI for its price, so that the margin always stays. */
export const capFor = (price: number, somPerUsd: number, margin: number) => Math.floor(price * (1 - margin / 100) / somPerUsd * 10_000 + 1e-6) / 10_000;

export function tariffForm(data: AiOverview): AiTariffForm {
  const { tariff } = data;
  return {
    autoPrice: tariff.autoPrice,
    autoRates: data.rates?.auto ?? false,
    usdRate: String(tariff.usdRate),
    fee: String(tariff.feePercent),
    margin: String(tariff.marginPercent),
    speech: String(tariff.speechMinuteUsd),
    budget: String(tariff.budgetUsd),
    proBudget: String(tariff.proBudgetUsd),
    trial: String(tariff.trialBudgetUsd),
    price: String(Number(data.product.price)),
    proPrice: String(data.calculation.pro.price),
    prices: Object.fromEntries(Object.entries(tariff.modelPrices).map(([model, price]) => [model, {
      input: String(price.input), cachedInput: String(price.cachedInput), cacheWrite: String(price.cacheWrite ?? ''), output: String(price.output),
    }])),
  };
}

export interface AiPlanView {
  ok: boolean;
  /** What the cafe pays, som. */
  price: number;
  /** Its limit on OpenAI, $. */
  cap: number;
  /** The whole limit in som. */
  cost: number;
  /** What stays with the platform at least, som. */
  profit: number;
}

export function tariffNumbers(form: AiTariffForm) {
  const rate = num(form.usdRate), fee = num(form.fee), margin = num(form.margin), trial = num(form.trial);
  const pricesOk = num(form.speech) > 0
    && Object.values(form.prices).every((price) => num(price.input) > 0 && num(price.output) > 0 && num(price.cachedInput) >= 0 && num(price.cacheWrite) >= 0);
  const ratesOk = rate > 0 && fee >= 0 && fee <= 100 && margin >= 0 && margin <= 95;
  const somPerUsd = rate * (1 + fee / 100);
  const plan = (budget: string, manual: string): AiPlanView => {
    const limit = num(budget), fixed = num(manual);
    const ok = ratesOk && (form.autoPrice ? limit >= 0.01 : fixed >= 0);
    const price = ok ? (form.autoPrice ? priceFor(limit, somPerUsd, margin) : fixed) : 0;
    const cap = !ok ? 0 : price > 0 ? capFor(price, somPerUsd, margin) : num(form.budget);
    return { ok, price, cap, cost: cap * somPerUsd, profit: price - cap * somPerUsd };
  };
  const basic = plan(form.budget, form.price), pro = plan(form.proBudget, form.proPrice);
  return { rate, fee, margin, trial, somPerUsd, ratesOk, basic, pro, budget: num(form.budget), valid: ratesOk && pricesOk && basic.ok && pro.ok && trial >= 0 };
}
export type AiTariffNumbers = ReturnType<typeof tariffNumbers>;

/** Changing how the prices are set carries what is counted now into the fields that open. */
export function switchPriceMode(form: AiTariffForm, { basic, pro }: Pick<AiTariffNumbers, 'basic' | 'pro'>, autoPrice: boolean): Partial<AiTariffForm> {
  return { autoPrice, ...(autoPrice
    ? { budget: basic.ok && basic.price > 0 ? String(basic.cap) : form.budget, proBudget: pro.ok && pro.price > 0 ? String(pro.cap) : form.proBudget }
    : { price: basic.ok ? String(basic.price) : form.price, proPrice: pro.ok ? String(pro.price) : form.proPrice }) };
}

/** The platform's share of a price in percent, cut down to a tenth: «60%» is not shown for 59.96. */
export const sharePercent = (profit: number, price: number) => Math.floor(profit / price * 1000 + 1e-6) / 10;

/** How many answers of one price fit into a limit and what part of it one takes, %. */
export const capacityOf = (cap: number, usd: number) => ({ times: Math.floor(cap / usd), percent: Math.min(100, usd / cap * 100) });

/** Models of earlier versions stay in the saved tariff; shown are those that work now or were in the month's spending. */
export function shownModels(prices: AiTariffForm['prices'], data: Pick<AiOverview, 'models' | 'last30Days'>) {
  const inUse = [data.models.main, data.models.smart, data.models.invoiceFallback, ...data.last30Days.models.map((row) => row.model)];
  return Object.entries(prices).filter(([model]) => inUse.some((name) => name.startsWith(model)));
}

export function tariffBody(form: AiTariffForm, numbers: AiTariffNumbers): AiTariffUpdate {
  return {
    autoRates: form.autoRates, autoPrice: form.autoPrice, feePercent: numbers.fee, marginPercent: numbers.margin, trialBudgetUsd: numbers.trial,
    ...(form.autoPrice ? { budgetUsd: num(form.budget), proBudgetUsd: num(form.proBudget), proPriceMonthly: null }
      : { priceMonthly: numbers.basic.price, proPriceMonthly: numbers.pro.price }),
    // With automatic rates the server keeps the rate and the prices: the form does not send them, not to bring the old ones back.
    ...(form.autoRates ? {} : {
      usdRate: numbers.rate, speechMinuteUsd: num(form.speech),
      modelPrices: Object.fromEntries(Object.entries(form.prices).map(([model, price]) => [model, {
        input: num(price.input), cachedInput: num(price.cachedInput), cacheWrite: num(price.cacheWrite), output: num(price.output),
      }])),
    }),
  };
}
