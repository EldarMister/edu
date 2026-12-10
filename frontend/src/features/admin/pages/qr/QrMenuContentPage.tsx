import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Select } from '@/components/Select';
import { Toggle } from '@/components/Toggle';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { resolveApiImage } from '@/lib/image';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { useQrMenuContent, useQrMenuContentMutations, type QrAdminCategory, type QrAdminDish } from './api';
import { PhotoGlyph, QrCategoryEditor, QrDishEditor } from './QrMenuEditors';
import { useRowDrag } from './useRowDrag';
import { useQrEditable, useQrNotify } from './useQrSettingsDraft';

type StateFilter = '' | 'shown' | 'hidden' | 'noPhoto' | 'noDescription';

const STATE_FILTERS: { value: StateFilter; label: string }[] = [
  { value: '', label: 'Все позиции' },
  { value: 'shown', label: 'Показываются' },
  { value: 'hidden', label: 'Скрытые' },
  { value: 'noPhoto', label: 'Без фото' },
  { value: 'noDescription', label: 'Без описания' },
];

const CATEGORY_GROUP = 'categories';
const dishGroup = (categoryId: string) => `dishes:${categoryId}`;

function moved(ids: string[], id: string, delta: number): string[] | null {
  const index = ids.indexOf(id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= ids.length) return null;
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function Grip({ label, drag, onNudge }: { label: string; drag: ReturnType<typeof useRowDrag>; onNudge: (delta: number) => void }) {
  const t = useT();
  const button = useRef<HTMLButtonElement>(null);
  const nudgedAt = useRef(0);
  // Строку переставили стрелкой: браузер снимает фокус с перемещённой строки — возвращаем его на ручку.
  useLayoutEffect(() => {
    if (performance.now() - nudgedAt.current > 1000) return;
    if (document.activeElement === document.body) button.current?.focus();
  });
  return (
    <button
      ref={button}
      type="button"
      className="qr-tree-grip"
      aria-label={`${t('Переместить')}: ${label}`}
      title={t('Перетащите, чтобы изменить порядок')}
      {...drag}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        nudgedAt.current = performance.now();
        onNudge(event.key === 'ArrowUp' ? -1 : 1);
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
        <circle cx="3" cy="5.5" r="1.3" /><circle cx="8" cy="5.5" r="1.3" /><circle cx="13" cy="5.5" r="1.3" />
        <circle cx="3" cy="10.5" r="1.3" /><circle cx="8" cy="10.5" r="1.3" /><circle cx="13" cy="10.5" r="1.3" />
      </svg>
    </button>
  );
}

/** «Меню»: что показывать гостю, в каком порядке и с какими фото и описаниями. Устроено как «Меню» в Poster QR. */
export function QrMenuContentPage() {
  const t = useT();
  const editable = useQrEditable();
  const query = useQrMenuContent();
  const mutations = useQrMenuContentMutations();
  const notify = useQrNotify();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stateFilter, setStateFilter] = useState<StateFilter>('');
  // null — меню ещё грузится; после загрузки раскрыта первая категория.
  const [opened, setOpened] = useState<Set<string> | null>(null);
  const [dishEditor, setDishEditor] = useState<string | null>(null);
  const [categoryEditor, setCategoryEditor] = useState<string | null>(null);

  const dishesByCategory = useMemo(() => {
    const map = new Map<string, QrAdminDish[]>();
    for (const dish of query.data?.dishes ?? []) {
      const list = map.get(dish.categoryId);
      if (list) list.push(dish);
      else map.set(dish.categoryId, [dish]);
    }
    return map;
  }, [query.data]);
  const categories = useMemo(
    () => (query.data?.categories ?? []).filter((category) => dishesByCategory.has(category.id)),
    [query.data, dishesByCategory],
  );

  // Раскрытую категорию запоминаем сразу: иначе при перестановке раскрылась бы другая, вставшая первой.
  const firstCategoryId = categories[0]?.id;
  useEffect(() => {
    if (firstCategoryId) setOpened((current) => current ?? new Set([firstCategoryId]));
  }, [firstCategoryId]);

  const needle = search.trim().toLowerCase();
  const filtering = !!(needle || categoryFilter || stateFilter);
  const drag = useRowDrag((group, ids) => {
    if (group === CATEGORY_GROUP) mutations.orderCategories.mutate(ids, { onError: notify.error });
    else mutations.orderDishes.mutate(ids, { onError: notify.error });
  });

  const fits = (dish: QrAdminDish, category: QrAdminCategory) => {
    const shown = dish.qrVisible && category.qrVisible;
    if (stateFilter === 'shown' && !shown) return false;
    if (stateFilter === 'hidden' && shown) return false;
    if (stateFilter === 'noPhoto' && dish.imageUrl) return false;
    if (stateFilter === 'noDescription' && dish.description?.trim()) return false;
    if (!needle) return true;
    return dish.name.toLowerCase().includes(needle) || (category.pathLabel || category.name).toLowerCase().includes(needle);
  };

  const groups = categories
    .filter((category) => !categoryFilter || category.id === categoryFilter)
    .map((category) => {
      const all = dishesByCategory.get(category.id) ?? [];
      return { category, all, dishes: filtering ? all.filter((dish) => fits(dish, category)) : all };
    })
    .filter((group) => !filtering || group.dishes.length > 0);

  const isOpen = (id: string) => filtering || (opened ? opened.has(id) : id === firstCategoryId);
  const toggleOpen = (id: string) => {
    const next = new Set(opened ?? (firstCategoryId ? [firstCategoryId] : []));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpened(next);
  };
  const reset = () => {
    setSearch('');
    setCategoryFilter('');
    setStateFilter('');
  };

  const editedDish = dishEditor ? query.data?.dishes.find((dish) => dish.id === dishEditor) : undefined;
  const editedCategory = categoryEditor ? categories.find((category) => category.id === categoryEditor) : undefined;

  return (
    <SettingsGate query={query}>
      {() => {
        if (categories.length === 0) {
          return (
            <p className="qr-empty">
              <b>{t('В меню пока нет блюд')}</b>
              {t('Добавьте товары и техкарты в разделе «Меню» — они появятся здесь.')}
            </p>
          );
        }
        const categoryIds = categories.map((category) => category.id);
        return (
          <div className="qr-menu">
            <div className="qr-filters">
              <WorkspaceSearch className="qr-filters-search" value={search} onChange={setSearch} label={t('Быстрый поиск')} placeholder={t('Быстрый поиск')} />
              <Select
                className="qr-filters-select h-9 text-sm"
                ariaLabel={t('Категория')}
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[{ value: '', label: t('Все категории') }, ...categories.map((category) => ({ value: category.id, label: category.pathLabel || category.name }))]}
              />
              <Select
                className="qr-filters-select h-9 text-sm"
                ariaLabel={t('Фильтры')}
                value={stateFilter}
                placeholder={t('Фильтры')}
                onChange={(value) => setStateFilter(value as StateFilter)}
                // Пока фильтр не выбран, в поле стоит подпись «Фильтры», а пункт «Все позиции» не нужен.
                options={STATE_FILTERS.filter((option) => option.value || stateFilter).map((option) => ({ value: option.value, label: t(option.label) }))}
              />
              <button type="button" className="btn-secondary btn-md" disabled={!filtering} onClick={reset}>{t('Сбросить фильтры')}</button>
            </div>

            <div className="qr-tree-head">
              <span>{t('Категории и продукты')}</span>
              <span>{t('Показывать')}</span>
            </div>

            {groups.length === 0 ? (
              <p className="qr-empty">
                <b>{t('Ничего не найдено')}</b>
                {t('Измените запрос или сбросьте фильтры.')}
              </p>
            ) : (
              <div className="qr-tree" data-sortable={editable && !filtering}>
                {groups.map(({ category, all, dishes }) => {
                  const title = category.pathLabel || category.name;
                  const expanded = isOpen(category.id);
                  const dishIds = all.map((dish) => dish.id);
                  return (
                    <div key={category.id} className="qr-tree-group" data-drag-group={CATEGORY_GROUP} data-drag-id={category.id}>
                      <div className="qr-tree-row qr-tree-row--category" data-hidden={!category.qrVisible}>
                        <Grip label={title} drag={drag} onNudge={(delta) => {
                          const next = moved(categoryIds, category.id, delta);
                          if (next) mutations.orderCategories.mutate(next, { onError: notify.error });
                        }} />
                        <button type="button" className="qr-tree-edit" aria-label={`${t('Изменить')}: ${title}`} title={t('Изменить')} onClick={() => setCategoryEditor(category.id)}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5 4 20z" /><path d="M14.5 6l3 3" />
                          </svg>
                        </button>
                        <button type="button" className="qr-tree-fold" aria-expanded={expanded} onClick={() => toggleOpen(category.id)}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="m9 6 6 6-6 6" />
                          </svg>
                          <span>{title}</span>
                        </button>
                        <Toggle
                          checked={category.qrVisible}
                          disabled={!editable}
                          ariaLabel={`${t('Показывать гостю')}: ${title}`}
                          onChange={(visible) => mutations.showCategory.mutate({ id: category.id, visible }, { onError: notify.error })}
                        />
                      </div>
                      {expanded && (
                        <div className="qr-tree-dishes">
                          {dishes.map((dish) => {
                            const image = resolveApiImage(dish.imageUrl);
                            // У блюда с вариантами своей цены нет — показываем самую низкую из вариантов.
                            const price = dish.variants.length > 0
                              ? `${t('от')} ${money(Math.min(...dish.variants.map((variant) => Number(variant.price))))}`
                              : money(dish.price);
                            const note = dish.isSet ? t('Сет — гостю не показывается') : !dish.isAvailable ? t('В стоп-листе') : null;
                            return (
                              <div
                                key={dish.id}
                                className="qr-tree-row qr-tree-row--dish"
                                data-drag-group={dishGroup(category.id)}
                                data-drag-id={dish.id}
                                data-hidden={!dish.qrVisible || !category.qrVisible}
                              >
                                <Grip label={dish.name} drag={drag} onNudge={(delta) => {
                                  const next = moved(dishIds, dish.id, delta);
                                  if (next) mutations.orderDishes.mutate(next, { onError: notify.error });
                                }} />
                                <button type="button" className="qr-tree-dish" disabled={dish.isSet} onClick={() => setDishEditor(dish.id)}>
                                  {image ? <img className="qr-tree-thumb" src={image} alt="" loading="lazy" /> : <span className="qr-tree-thumb"><PhotoGlyph /></span>}
                                  <span className="qr-tree-name">
                                    {dish.name}
                                    <small>{[price, note].filter(Boolean).join(' · ')}</small>
                                  </span>
                                </button>
                                <Toggle
                                  checked={dish.qrVisible}
                                  disabled={!editable}
                                  ariaLabel={`${t('Показывать гостю')}: ${dish.name}`}
                                  onChange={(visible) => mutations.showDish.mutate({ id: dish.id, visible }, { onError: notify.error })}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {editedDish && <QrDishEditor key={editedDish.id} dish={editedDish} editable={editable} onClose={() => setDishEditor(null)} />}
            {editedCategory && <QrCategoryEditor key={editedCategory.id} category={editedCategory} editable={editable} onClose={() => setCategoryEditor(null)} />}
          </div>
        );
      }}
    </SettingsGate>
  );
}
