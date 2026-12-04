import { useState } from 'react';
import { resolveApiImage } from '@/lib/image';
import { Select } from '@/components/Select';
import { MenuEntryPhoto } from './MenuEntryPhoto';
import { CategoryColors } from './MenuCategoryColors';
import { menuCategoryOptions } from '@/lib/menu-category-scope';
import { MenuTaxSelect } from '../../settings/MenuTaxSelect';
import { useAdminCategories, type AdminCategory, type MenuCategoryInput } from '../api';
import { DocumentField } from './warehouse/WarehouseUi';

export function useMenuCategoryDraft(category?: AdminCategory) {
  const initialTax = !category || category.taxMode === 'inherit' ? '' : category.taxId ?? 'exempt';
  const [parentId, setParentId] = useState(category?.parentId ?? '');
  const [tax, setTax] = useState(initialTax);
  const [coverColor, setCoverColor] = useState(category?.coverColor ?? '#a1a1a1');
  const [newImage, setImage] = useState<string>();
  const [uploading, setUploading] = useState(false);
  function input(): Omit<MenuCategoryInput, 'name'> {
    const fields: Omit<MenuCategoryInput, 'name'> = {};
    if (coverColor !== (category?.coverColor ?? '#a1a1a1')) fields.coverColor = coverColor;
    if (!category || parentId !== (category.parentId ?? '')) fields.parentId = parentId || null;
    if (!category || tax !== initialTax) {
      fields.taxMode = tax === '' ? 'inherit' : tax === 'exempt' ? 'none' : 'explicit';
      if (fields.taxMode === 'explicit') fields.taxId = tax;
    }
    if (newImage !== undefined) fields.imageUrl = newImage;
    return fields;
  }
  return { coverColor, setCoverColor, parentId, setParentId, tax, setTax, image: newImage ?? category?.imageUrl, setImage,
    uploading, setUploading, input };
}

export function MenuCategoryFields({ draft, editingId, disabled, directory = false, children, name = '' }: {
  draft: ReturnType<typeof useMenuCategoryDraft>; editingId?: string; disabled: boolean; directory?: boolean; children?: React.ReactNode; name?: string;
}) {
  const categories = useAdminCategories();
  const items = categories.data ?? [];
  const parent = draft.parentId ? items.find((category) => category.id === draft.parentId)
    : items.find((category) => category.id.startsWith('menu-root:'));
  const cover = disabled && !draft.uploading ? <div className="h-12 w-16 rounded" style={{ backgroundColor: draft.coverColor }}>
    {draft.image && <img alt="Обложка категории" src={resolveApiImage(draft.image) ?? undefined} className="h-full w-full rounded object-cover" />}
  </div> : <MenuEntryPhoto name={name} imageUrl={draft.image ?? ''} loading={draft.uploading} onImage={draft.setImage}
    onBusy={draft.setUploading} categoryCover={{ color: draft.coverColor, palette: <CategoryColors value={draft.coverColor} onChange={draft.setCoverColor} /> }} />;
  const parentSelect = <Select ariaLabel="Родительская категория" className="w-full" value={draft.parentId} onChange={draft.setParentId}
    disabled={disabled || categories.isPending || categories.isError}
    options={[{ value: '', label: 'Главный экран' }, ...menuCategoryOptions(items, { excludeId: editingId })]} />;
  const options = <>
    <MenuTaxSelect ariaLabel="Налог категории" value={draft.tax} onChange={draft.setTax} inherit parentCategory
      categoryTaxId={parent?.taxId} disabled={disabled} />
    <div className="flex flex-wrap items-center gap-3">
      {children && <div className="w-full space-y-4">{children}</div>}
      {!directory && cover}
    </div>
  </>;
  return <>
    {directory ? <DocumentField label="Категория">{parentSelect}</DocumentField> : parentSelect}
    {categories.isError && <button type="button" className="text-sm text-primary" onClick={() => void categories.refetch()}>Загрузить категории повторно</button>}
    {directory && <DocumentField label="Обложка">{cover}</DocumentField>}
    {directory ? <details className="menu-category-options"><summary className="cursor-pointer text-primary">Дополнительные параметры</summary>
      <div className="mt-4 space-y-4">{options}</div>
    </details> : options}
  </>;
}
