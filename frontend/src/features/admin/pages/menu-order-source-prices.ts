import { salePrice } from './menu-sale-price';

export type SourceVisibility = { sourceId: string; visible: boolean };
export type StoredSourcePrice = { sourceId: string; price: string | number | null };
export type StoredSourceRule = SourceVisibility & StoredSourcePrice;
export type SourceRuleDraft = { visible: boolean; price: string | null };
export type RuleDrafts = Record<string, SourceRuleDraft>;
export type PriceDrafts = Record<string, string | null>;

export function ruleDrafts(rules: StoredSourceRule[] = []): RuleDrafts {
  return Object.fromEntries(rules.map(({ sourceId, price, visible }) => [sourceId, { price: price === null ? null : String(price), visible }]));
}

export function priceDrafts(prices: StoredSourcePrice[] = []): PriceDrafts {
  return Object.fromEntries(prices.map(({ sourceId, price }) => [sourceId, price === null ? null : String(price)]));
}

function sourcePrice(value: string | null) {
  return value === null ? null : value.trim() ? salePrice(value) : 0;
}

export function validSourcePrice(value: string | null) {
  return value === null || !value.trim() || salePrice(value) !== null;
}

export function changedSourceRules(draft: RuleDrafts, initial: RuleDrafts) {
  return Object.entries(draft).flatMap(([sourceId, { price, visible }]) => {
    const old = initial[sourceId] ?? { visible: true, price: null };
    if (old.visible === visible && sourcePrice(old.price) === sourcePrice(price)) return [];
    return [{ sourceId, visible, price: sourcePrice(price) }];
  });
}

export function changedSourcePrices(draft: PriceDrafts, initial: PriceDrafts) {
  return Object.entries(draft).flatMap(([sourceId, value]) => {
    const price = sourcePrice(value);
    return price === sourcePrice(initial[sourceId] ?? null) ? [] : [{ sourceId, price }];
  });
}
