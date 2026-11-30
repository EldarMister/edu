import type { ReactNode } from 'react';

/** Poster counts an unpriced ingredient as 0. We show that sum too, marked with * and the names it leaves out. */
export function partialCostHint(missing: readonly string[]) {
  return missing.length ? 'Без учёта: ' + missing.join(', ') : 'Посчитано не по всем позициям';
}

/** The one look for an incomplete cost: warning colour, * and the reason on hover. */
export function PartialCostMark({ hint, children }: { hint: string; children: ReactNode }) {
  return <span className="cursor-help text-warning" data-tooltip={hint} aria-description={hint}>
    {children}<span aria-hidden="true">*</span></span>;
}

export function PartialCost({ value, missing, format }: { value: number; missing: readonly string[]; format: (value: number) => string }) {
  return <PartialCostMark hint={partialCostHint(missing)}>{format(value)}</PartialCostMark>;
}
