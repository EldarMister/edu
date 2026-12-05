import { Navigate, useSearchParams } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { SlidingTabs } from '@/components/SlidingTabs';
import { IngredientCategoriesPage } from './IngredientCategoriesPage';
import { MenuCategoriesPage } from './MenuPage';
import { WorkspaceSearch } from './WorkspaceSearch';
import { useEditorRoute, usePageFilters } from './warehouse/workspace-route';

export const productCategoriesNav = { key: 'categories', label: 'Категории товаров и тех. карт' } as const;
export const ingredientCategoriesNav = { key: 'ingredientCategories', label: 'Категории ингредиентов' } as const;

export function selectedCategoryNav(params: URLSearchParams, canViewIngredients: boolean) {
  const editor = params.get('editor');
  const ingredients = params.get('view') === ingredientCategoriesNav.key
    || params.get('categoryType') === 'ingredients' || editor === 'ingredientCategory';
  return canViewIngredients && editor !== 'categoryTrash' && ingredients ? ingredientCategoriesNav : productCategoriesNav;
}

export function MenuCategoryWorkspace() {
  const [params] = useSearchParams();
  const { canSection } = usePermissions();
  const [{ search }, update] = usePageFilters({ categoryType: 'menu', search: '', sort: 'asc' });
  const { editor } = useEditorRoute();
  const canViewIngredients = canSection('warehouse');
  if (params.get('view') === 'ingredientCategories') {
    const next = new URLSearchParams(params);
    next.set('view', 'categories');
    if (canViewIngredients) next.set('categoryType', 'ingredients');
    return <Navigate replace to={{ search: next.toString() }} />;
  }
  const showIngredients = selectedCategoryNav(params, canViewIngredients) === ingredientCategoriesNav;
  return <>
    {!editor && <div className="mb-4 flex flex-wrap items-center gap-2">
      <WorkspaceSearch className="min-w-28 !w-auto flex-1 sm:!w-60 sm:flex-none [&>.input]:h-9"
        label="Поиск категорий" value={search} onChange={(value) => update({ search: value })} />
      {canViewIngredients && <SlidingTabs label="Типы категорий" pressed
        items={[{ key: 'menu', label: 'Товары и блюда' }, { key: 'ingredients', label: 'Ингредиенты' }] as const}
        value={showIngredients ? 'ingredients' : 'menu'}
        onChange={(categoryType) => update({ categoryType, search: '', sort: 'asc' })}
        className="flex flex-wrap gap-2" pillClassName="rounded-lg bg-primary"
        itemClassName={(active) => `inline-flex h-9 items-center justify-center rounded-lg border px-4 text-[14px] font-medium motion-safe:transition-colors max-sm:px-2 max-sm:text-xs ${active
          ? 'border-transparent text-white' : 'border-border text-text-primary hover:bg-background'}`} />}
    </div>}
    {showIngredients ? <IngredientCategoriesPage search={search} /> : <MenuCategoriesPage search={search} clearSearch={() => update({ search: '' })} />}
  </>;
}
