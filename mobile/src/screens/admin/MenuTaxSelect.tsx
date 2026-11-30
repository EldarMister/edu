import React from 'react';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { useMenuTaxOptions } from '@/services/api/taxes';
import type { MenuTax } from '@/types';

export function taxRateLabel(rate: string | number) {
  return `${Number(rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}

export function menuTaxLabel(tax: MenuTax) {
  return `${tax.name} · ${taxRateLabel(tax.rate)}`;
}

export function dishTaxValue(dish?: { taxId?: string | null; taxExempt?: boolean } | null) {
  return dish?.taxExempt ? 'exempt' : dish?.taxId ?? '';
}

export function dishTaxInput(value: string) {
  return { taxId: value && value !== 'exempt' ? value : null, taxExempt: value === 'exempt' };
}

export function effectiveMenuTaxId(item: { taxId?: string | null; taxExempt?: boolean; category: { taxId?: string | null } }) {
  return item.taxExempt ? null : item.taxId ?? item.category.taxId ?? null;
}

export function MenuTaxSelect({ value, onChange, inherit = false, parentCategory = false, categoryTaxId, disabled, title = 'Налог' }: {
  value: string; onChange: (value: string) => void; inherit?: boolean; parentCategory?: boolean;
  categoryTaxId?: string | null; disabled?: boolean; title?: string;
}) {
  const taxes = useMenuTaxOptions();
  const options = (taxes.data ?? []).map((tax) => ({ value: tax.id, label: menuTaxLabel(tax), translate: false }));
  const parent = options.find((tax) => tax.value === categoryTaxId);
  const inheritLabel = parentCategory ? `Налог родительской категории (${parent?.label ?? 'Налог не указан'})`
    : parent ? `По категории · ${parent.label}` : 'По категории';
  return <>
    <AnchoredSelectScope>
      <Select title={title} value={value} onChange={onChange} disabled={disabled || taxes.isPending || taxes.isError}
        options={[
          { value: '', label: inherit ? inheritLabel : 'Без налога' },
          ...(inherit ? [{ value: 'exempt', label: 'Без налога' }] : []),
          ...options,
        ]} />
    </AnchoredSelectScope>
    {taxes.isError ? <Button title="Загрузить ставки повторно" variant="secondary" size="md" onPress={() => void taxes.refetch()} /> : null}
  </>;
}
