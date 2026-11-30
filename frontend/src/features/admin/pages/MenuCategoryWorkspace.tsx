import { Navigate, useSearchParams } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { SlidingTabs } from '@/components/SlidingTabs';
import { IngredientCategoriesPage } from './IngredientCategoriesPage';
import { MenuCategoriesPage } from './MenuPage';
import { WorkspaceSearch } from './WorkspaceSearch';
import { useEditorRoute, usePageFilters } from './warehouse/workspace-route';

export function MenuCategoryWorkspace() {
  const [params] = useSearchParams();
  const { canSection } = usePermissions();
  const [{ categoryType, search }, update] = usePageFilters({ categoryType: 'menu', search: '', sort: 'asc' });
  const { editor } = useEditorRoute();
  const canViewIngredients = canSection('warehouse');
  if (params.get('view') === 'ingredientCategories') {
    const next = new URLSearchParams(params);
    next.set('view', 'categories');
    if (canViewIngredients) next.set('categoryType', 'ingredients');
    return <Navigate replace to={{ search: next.toString() }} />;
  }
  const showIngredients = canViewIngredients && editor?.type !== 'categoryTrash'
    && (categoryType === 'ingredients' || editor?.type === 'ingredientCategory');
  return <>
    {!editor && <div className="mb-4 flex flex-wrap items-center gap-2">
      <WorkspaceSearch className="min-w-28 !w-auto flex-1 sm:!w-60 sm:flex-none [&>.input]:h-10"
        label="Поиск категорий" value={search} onChange={(value) => update({ search: value })} />
      {canViewIngredients && <SlidingTabs label="Типы категорий" pressed
        items={[{ key: 'menu', label: 'Товары и блюда' }, { key: 'ingredients', label: 'Ингредиенты' }] as const}
        value={showIngredients ? 'ingredients' : 'menu'}
        onChange={(categoryType) => update({ categoryType, search: '', sort: 'asc' })}
        className="flex flex-wrap gap-2" pillClassName="rounded-xl bg-primary"
        itemClassName={(active) => `inline-flex h-10 items-center justify-center rounded-xl border px-4 text-[14px] font-medium motion-safe:transition-colors max-sm:px-2 max-sm:text-xs ${active
          ? 'border-transparent text-white' : 'border-border text-text-primary hover:bg-background'}`} />}
    </div>}
    {showIngredients ? <IngredientCategoriesPage search={search} /> : <MenuCategoriesPage search={search} clearSearch={() => update({ search: '' })} />}
  </>;
}
