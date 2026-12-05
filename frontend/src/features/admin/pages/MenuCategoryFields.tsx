import { useState } from 'react';
import { CategoryOrderSourceFields } from './MenuOrderSourceFields';
import { Select } from '@/components/Select';
import { menuCategoryOptions } from '@/lib/menu-category-scope';
import { MenuTaxSelect } from '../../settings/MenuTaxSelect';
import { useAdminCategories, type AdminCategory, type MenuCategoryInput } from '../api';

import { DocumentField } from './warehouse/WarehouseUi';

export function useMenuCategoryDraft(category?: AdminCategory) {
  const initialTax = !category || category.taxMode === 'inherit' ? '' : category.taxId ?? 'exempt';
  const [parentId, setParentId] = useState(category?.parentId ?? '');
  const [tax, setTax] = useState(initialTax);
  const [sourceVisibility, setSourceVisibility] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((category?.sourceRules ?? []).map(({ sourceId, visible }) => [sourceId, !visible])));
  function input(): Omit<MenuCategoryInput, 'name'> {
    const fields: Omit<MenuCategoryInput, 'name'> = {};
    if (!category || parentId !== (category.parentId ?? '')) fields.parentId = parentId || null;
    if (!category || tax !== initialTax) {
      fields.taxMode = tax === '' ? 'inherit' : tax === 'exempt' ? 'none' : 'explicit';
      if (fields.taxMode === 'explicit') fields.taxId = tax;
    }
    const sourceRules = Object.entries(sourceVisibility).flatMap(([sourceId, hidden]) => {
      const visible = category?.sourceRules?.find((rule) => rule.sourceId === sourceId)?.visible ?? true;
      return visible === !hidden ? [] : [{ sourceId, visible: !hidden }];
    });
    if (sourceRules.length) fields.sourceRules = sourceRules;
    return fields;
  }
  return { parentId, setParentId, tax, setTax, sourceVisibility, setSourceVisibility, input };
}

export function MenuCategoryFields({ draft, editingId, disabled, directory = false, children }: {
  draft: ReturnType<typeof useMenuCategoryDraft>; editingId?: string; disabled: boolean; directory?: boolean;
  children?: React.ReactNode;
}) {
  const categories = useAdminCategories();
  const items = categories.data ?? [];
  const parent = draft.parentId ? items.find((category) => category.id === draft.parentId)
    : items.find((category) => category.id.startsWith('menu-root:'));
  const parentSelect = <Select ariaLabel="Родительская категория" className="w-full" value={draft.parentId} onChange={draft.setParentId}
    disabled={disabled || categories.isPending || categories.isError}
    options={[{ value: '', label: 'Главный экран' }, ...menuCategoryOptions(items, { excludeId: editingId })]} />;
  const options = <>
    <MenuTaxSelect ariaLabel="Налог категории" value={draft.tax} onChange={draft.setTax} inherit parentCategory
      categoryTaxId={parent?.taxId} disabled={disabled} />
    <CategoryOrderSourceFields disabled={disabled} hidden={draft.sourceVisibility}
      onChange={(sourceId, visible) => draft.setSourceVisibility((current) => ({ ...current, [sourceId]: !visible }))} />
    {children && <div className="w-full space-y-4">{children}</div>}
  </>;
  return <>
    {directory ? <DocumentField label="Категория">{parentSelect}</DocumentField> : parentSelect}
    {categories.isError && <button type="button" className="text-sm text-primary" onClick={() => void categories.refetch()}>Загрузить категории повторно</button>}
    {directory ? <details className="menu-category-options"><summary className="cursor-pointer text-primary">Дополнительные параметры</summary>
      <div className="mt-4 space-y-4">{options}</div>
    </details> : options}
  </>;
}
