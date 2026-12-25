import { useMemo, useState } from 'react';
import type { Category, Dish, DishVariant } from '@/types';
import { useT } from '@/lib/i18n';
import { menuCategoryScope } from '@/lib/menu-category-scope';
import { PosCategoryTile, PosDishTile, usePosTones } from './PosDish';
import { PosKeyboard } from './PosKeyboard';
import { IconClose, IconSearch, PagedGrid } from './PosParts';
import { PosOneVariant } from './PosPick';

/** What goes into a set instead of its dish: the menu of the order screen over the whole till, one touch takes a dish. */
export function PosReplaceDish({ instead, dishes, categories, onBack, onPick }: {
  /** The dish of the set that is being replaced. */
  instead?: string;
  dishes: Dish[];
  categories: Category[];
  onBack: () => void;
  onPick: (dish: Dish, variant?: DishVariant) => void;
}) {
  const t = useT();
  const [category, setCategory] = useState('all');
  /** null — the categories are shown, not the search. */
  const [search, setSearch] = useState<string | null>(null);
  const [sized, setSized] = useState<Dish | null>(null);
  const tones = usePosTones(categories);
  const offered = useMemo(() => dishes.filter((dish) => dish.isAvailable), [dishes]);
  const shownCategories = useMemo(() => categories.filter(({ id }) => {
    const scope = menuCategoryScope(categories, id);
    return offered.some((dish) => scope.has(dish.categoryId));
  }), [categories, offered]);
  const active = shownCategories.find(({ id }) => id === category);
  const query = search?.trim().toLowerCase() ?? '';
  const scope = search === null && active ? menuCategoryScope(categories, active.id) : null;
  const shown = offered.filter((dish) => (!scope || scope.has(dish.categoryId)) && (!query || dish.name.toLowerCase().includes(query)));
  const grid = (resetKey: string) => <PagedGrid columns={5} resetKey={resetKey} label={t('Блюда')} cells={shown.map((dish) =>
    <PosDishTile key={dish.id} dish={dish} tone={tones.get(dish.categoryId)} onClick={() => dish.variants.length > 0 ? setSized(dish) : onPick(dish)} />)} />;

  return (
    <div data-radio-blocking className="fixed inset-0 z-[80] flex flex-col">
      <div className="pos">
        <div className="pos-row">
          <button type="button" className="pos-tile pos-tile--fixed" onClick={search === null ? onBack : () => setSearch(null)}>{t('Назад')}</button>
          <div className="pos-info" style={search === null ? undefined : { flex: '0 1 240px' }}>
            <span className="pos-info-title">{t('Выберите замену')}</span>
            {instead && <div className="pos-info-sub"><span>{t('вместо')}: {instead}</span></div>}
          </div>
          {search === null
            ? <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Поиск блюда')} onClick={() => setSearch('')}><IconSearch /></button>
            : <>
              <input className="pos-search" autoFocus value={search} maxLength={60} placeholder={t('Поиск блюда')} aria-label={t('Поиск блюда')}
                onChange={(event) => setSearch(event.target.value)} />
              <button type="button" className="pos-tile pos-tile--fixed" onClick={() => setSearch('')}>{t('Очистить')}</button>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Закрыть поиск')} onClick={() => setSearch(null)}><IconClose /></button>
            </>}
        </div>
        {search !== null ? <>
          {shown.length ? grid(query) : <p className="pos-empty">{t('Ничего не найдено')}</p>}
          <PosKeyboard onKey={(key) => setSearch(search + key)} onBackspace={() => setSearch(search.slice(0, -1))} />
        </> : (
          <div className="pos-body">
            <div className="pos-col pos-col--side">
              <div className="pos-head"><span>{t('Меню')}</span></div>
              <PagedGrid columns={2} label={t('Категории')} cells={[
                <PosCategoryTile key="all" name={t('Все блюда')} active={!active} onClick={() => setCategory('all')} />,
                ...shownCategories.map(({ id, name, pathLabel }) =>
                  <PosCategoryTile key={id} name={pathLabel || name} active={active?.id === id} onClick={() => setCategory(id)} />),
              ]} />
            </div>
            <div className="pos-col pos-col--wide" style={{ gap: 2 }}>
              <div className="pos-head pos-head--dark"><span>{active ? active.pathLabel || active.name : t('Все блюда')}</span></div>
              {shown.length ? grid(category) : <p className="pos-empty">{t('В этой категории пока нет блюд')}</p>}
            </div>
          </div>
        )}
      </div>
      {sized && <PosOneVariant dish={sized} onClose={() => setSized(null)} onPick={(variant) => { setSized(null); onPick(sized, variant); }} />}
    </div>
  );
}
