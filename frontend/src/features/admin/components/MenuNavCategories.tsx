import { useMemo } from 'react';
import { menuCategoryTree, type MenuCategoryRow } from '@/lib/menu-category-scope';
import { useAdminCategories, useAdminDishes } from '../api';
import { multiFilterValues } from './FilterDropdown';

export type MenuListView = 'goods' | 'recipes';
export const isMenuListView = (view: string): view is MenuListView => view === 'goods' || view === 'recipes';

/** Categories of the goods and of the tech cards: each list has only the ones its own entries are in. */
export function useMenuNavCategories(enabled: boolean): Record<MenuListView, MenuCategoryRow[]> {
  const categories = useAdminCategories(enabled).data;
  const dishes = useAdminDishes('', '', enabled).data;
  return useMemo(() => {
    const of = (goods: boolean) => menuCategoryTree(categories ?? [], (dishes ?? [])
      .filter((dish) => ((dish.catalogKind ?? (dish.hasDirectStock ? 'goods' : 'recipe')) === 'goods') === goods)
      .map((dish) => dish.categoryId));
    return { goods: of(true), recipes: of(false) };
  }, [categories, dishes]);
}

/** The row whose categories are exactly the ones the list is filtered by. */
export function menuCategoryOf(rows: MenuCategoryRow[], filter: string | null) {
  const chosen = new Set(multiFilterValues(filter ?? ''));
  return rows.find(({ scope }) => scope.length === chosen.size && scope.every((id) => chosen.has(id)))?.id;
}

/** The pressed row stays where it is while a long list above it folds away. */
export function keepMenuRowInPlace(row: HTMLElement) {
  const nav = row.closest<HTMLElement>('.workspace-nav');
  if (!nav) return;
  const top = row.getBoundingClientRect().top;
  const start = performance.now();
  let moved = start;
  let frame = 0;
  // The browser's own scroll anchoring would correct the same shift a second time.
  nav.style.overflowAnchor = 'none';
  const stop = () => {
    cancelAnimationFrame(frame);
    nav.style.overflowAnchor = '';
    nav.removeEventListener('wheel', stop);
    nav.removeEventListener('touchstart', stop);
  };
  const step = (now: number) => {
    const shift = row.getBoundingClientRect().top - top;
    if (Math.abs(shift) >= 1) {
      moved = now;
      nav.scrollTop += shift;
    }
    // The page may take a while to open; the list is still once nothing has moved for a moment.
    if (now - moved > 300 || now - start > 1500) stop();
    else frame = requestAnimationFrame(step);
  };
  nav.addEventListener('wheel', stop, { passive: true });
  nav.addEventListener('touchstart', stop, { passive: true });
  frame = requestAnimationFrame(step);
}

/** Opens and closes the list under a menu row; lies over the row's right end. */
export function MenuNavFold({ expanded, controls, label, onPrimary, tabIndex, onToggle }: {
  expanded: boolean; controls: string; label: string; onPrimary: boolean; tabIndex?: number; onToggle: () => void;
}) {
  return <button type="button" aria-label={label} aria-expanded={expanded} aria-controls={controls} tabIndex={tabIndex} onClick={onToggle}
    className={`workspace-nav-fold absolute inset-y-0 right-0 grid w-9 place-items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 ${onPrimary
      ? 'text-white focus-visible:outline-white' : 'text-text-muted hover:text-text-primary focus-visible:outline-primary'}`}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}><path d="m6 9 6 6 6-6" /></svg>
  </button>;
}

export function MenuNavCategories({ id, label, rows, expanded, selected, flyout = false, onOpen }: {
  id: string; label: string; rows: MenuCategoryRow[]; expanded: boolean; selected?: string; flyout?: boolean; onOpen: (row: MenuCategoryRow) => void;
}) {
  const chosen = flyout ? 'bg-primary/10 font-medium text-primary' : 'bg-primary font-medium text-white';
  return <div id={id} role="group" aria-label={label} className="workspace-nav-collapse" data-expanded={expanded} aria-hidden={!expanded}>
    <div className="min-h-0 overflow-hidden">
      <div className="space-y-0.5 pt-0.5">
        {rows.map((row) => <button key={row.id} type="button" tabIndex={expanded ? undefined : -1}
          aria-current={row.id === selected ? 'page' : undefined} onClick={(event) => { keepMenuRowInPlace(event.currentTarget); onOpen(row); }}
          style={{ paddingLeft: (flyout ? 24 : 46) + Math.min(row.depth, 3) * 12 }}
          className={`workspace-nav-child flex w-full items-center rounded-lg py-2 pr-2 text-left text-[13px] leading-[18px] transition-colors lg:py-1.5 ${row.id === selected
            ? chosen : 'text-text-secondary hover:bg-background hover:text-text-primary'}`}>
          <span className="workspace-nav-label min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
        </button>)}
      </div>
    </div>
  </div>;
}
