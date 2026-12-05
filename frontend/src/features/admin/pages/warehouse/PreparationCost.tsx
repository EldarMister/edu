import { balanceMoney } from './balance-format';
import { PartialCostMark } from './PartialCost';

export function PreparationCost({ value, known = 0 }: { value: number | null | undefined; known?: number | null }) {
  if (value != null) return <>{balanceMoney(value)}</>;
  return <PartialCostMark hint="Неполная себестоимость. Оформите поставку для ингредиентов без закупочной цены.">
    {balanceMoney(known ?? 0)}</PartialCostMark>;
}
