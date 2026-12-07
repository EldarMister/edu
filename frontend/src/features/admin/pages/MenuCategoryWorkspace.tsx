import { Navigate, useSearchParams } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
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
  // Product and ingredient categories are two menu entries, so the page needs no switch of its own.
  const page = showIngredients ? <IngredientCategoriesPage search={search} />
    : <MenuCategoriesPage search={search} clearSearch={() => update({ search: '' })} />;
  if (editor) return page;
  return <div className="poster-directory-surface">
    <div className="poster-toolbar">
      <WorkspaceSearch label="Поиск категорий" value={search} onChange={(value) => update({ search: value })} />
    </div>
    {page}
  </div>;
}
