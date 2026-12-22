/** What a register filter button shows after its label (PWA components/FilterDropdown). */

export type FilterCondition = { value: string; label: string };

/** «5 – 10», «от 5», «до 10»; empty when neither bound is set. */
export function rangeFilterSummary(from: string, to: string) {
  const low = from.trim();
  const high = to.trim();
  return low && high ? `${low} – ${high}` : low ? `от ${low}` : high ? `до ${high}` : '';
}

/** A condition that still waits for its value shows only its name: «Содержит». */
export function conditionNeedsValue(operator: string, operators: readonly FilterCondition[], valueless: readonly string[]) {
  return operators.some(({ value }) => value === operator) && !valueless.includes(operator);
}

/** «содержит молоко», «Пусто»; empty without a condition. `translate` puts the condition name in the reader's language. */
export function conditionFilterSummary(operator: string, value: string, operators: readonly FilterCondition[], valueless: readonly string[],
  translate: (label: string) => string = (label) => label) {
  const chosen = operators.find((option) => option.value === operator);
  if (!chosen) return '';
  const name = translate(chosen.label);
  const typed = value.trim();
  return conditionNeedsValue(operator, operators, valueless) && typed ? `${name.toLocaleLowerCase('ru')} ${typed}` : name;
}
