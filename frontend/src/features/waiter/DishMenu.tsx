import { useMemo, useRef, useState } from 'react';
import type { Category, CartSetComponent, Dish, DishVariant } from '@/types';
import { money, dishUnitPrice, minDishUnitPrice, variantNamesLine } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { SlidingTabs } from '@/components/SlidingTabs';
import { SwipeSwitch } from '@/components/SwipeSwitch';
import { swipeTarget } from '@/lib/swipe';
import { menuCategoryScope } from '@/lib/menu-category-scope';
import { SetPickerSheet, SetConfigSheet, defaultSetComponents } from './SetSheets';
import { VariantPickerSheet, VariantQuantitySheet, type VariantPick } from './VariantPickerSheet';
import { WeightPickerSheet } from './WeightPickerSheet';
import { SearchClearButton } from './SearchClearButton';

export function DishMenu({
  categories,
  dishes,
  quantities,
  lineCounts,
  onAdd,
  onAddVariants,
  onAddSet,
  onDec,
  disabled,
  tableSlot,
  guestSlot,
}: {
  categories: Category[];
  dishes: Dish[];
  /** Количество каждого блюда в текущей корзине (dishId → qty). */
  quantities: Record<string, number>;
  /** Число разных строк корзины у блюда (dishId → count): 1 — можно показать «минус». */
  lineCounts?: Record<string, number>;
  onAdd: (dish: Dish, variant?: DishVariant, weightGrams?: number) => void;
  /** Several sizes and portions at once. Not given while a rejected dish is replaced: one size takes its place. */
  onAddVariants?: (dish: Dish, picks: VariantPick[]) => void;
  onAddSet: (set: Dish, components: CartSetComponent[]) => void;
  onDec: (dish: Dish) => void;
  disabled?: boolean;
  /** Селект выбранного стола слева от поиска (экран меню). */
  tableSlot?: React.ReactNode;
  /** Гости стола под поиском: кому записываются блюда. */
  guestSlot?: React.ReactNode;
}) {
  const t = useT();
  const [activeCat, setActiveCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const [variantDish, setVariantDish] = useState<Dish | null>(null);
  const [weightDish, setWeightDish] = useState<Dish | null>(null);
  const [setPickerOpen, setSetPickerOpen] = useState(false);
  const [configSet, setConfigSet] = useState<Dish | null>(null);

  // Сеты не показываем как обычные карточки — они открываются через лист «Сеты».
  const sets = useMemo(() => dishes.filter((d) => d.isSet), [dishes]);
  const setsCategoryIds = useMemo(() => new Set(sets.map((s) => s.categoryId)), [sets]);
  const menuDishes = useMemo(() => dishes.filter((d) => !d.isSet), [dishes]);
  // A long swipe across the dishes switches the category, as in the app: left to right goes to the next one.
  // Set categories open the set picker on a tap, so a swipe skips them.
  const swipeCategories = useMemo(
    () => ['all', ...categories.filter(({ id }) => !setsCategoryIds.has(id)).map(({ id }) => id)],
    [categories, setsCategoryIds],
  );
  const swipeCategory = (direction: 1 | -1) => {
    const next = swipeTarget(swipeCategories, activeCat, direction);
    if (next) setActiveCat(next);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const scope = activeCat === 'all' ? null : menuCategoryScope(categories, activeCat);
    const matching = menuDishes.filter((d) => {
      const byCat = !scope || scope.has(d.categoryId);
      const byQ = !q || d.name.toLowerCase().includes(q);
      return byCat && byQ;
    });

    return [
      ...matching.filter((d) => d.isAvailable),
      ...matching.filter((d) => !d.isAvailable),
    ];
  }, [menuDishes, categories, activeCat, search]);

  return (
    <div className="flex h-full flex-col">
      {/* Выбранный стол слева, поиск блюда справа. */}
      <div className="mb-3 flex items-center gap-2">
        {tableSlot}
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-light">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3-3" />
            </svg>
          </span>
          <input
            ref={searchInput}
            className="input pl-9 pr-10"
            placeholder={t('Поиск блюда')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <SearchClearButton value={search} onClear={() => setSearch('')} inputRef={searchInput} />
        </div>
      </div>

      {guestSlot}

      {/* Категории */}
      {/* The selected category slides like the halls and can be dragged (SlidingTabs). A swipe on the other
          categories still scrolls the row sideways. */}
      <div className="no-scrollbar mb-3 overflow-x-auto">
        <SlidingTabs
          label={t('Категории')}
          items={[
            { key: 'all', label: t('Все') },
            ...categories.map((c) => ({
              key: c.id,
              label: c.pathLabel || c.name,
            })),
          ]}
          value={setsCategoryIds.has(activeCat) ? null : activeCat}
          onChange={(key) => {
            if (!setsCategoryIds.has(key)) setActiveCat(key);
            else if (!disabled) setSetPickerOpen(true);
          }}
          pressed
          draggable
          className="flex w-max gap-2"
          pillClassName="rounded-lg bg-primary"
          itemClassName={(active) => `inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium motion-safe:transition-colors ${
            active ? 'border-transparent text-white' : 'border-border text-text-secondary hover:bg-background'}`}
        />
      </div>

      {/* Блюда */}
      <SwipeSwitch onSwipe={swipeCategory} enabled={swipeCategories.length > 1} className="flex min-h-0 flex-1 flex-col">
      <div className="no-scrollbar grid min-h-0 flex-1 grid-cols-2 content-start gap-2.5 overflow-y-auto xl:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] 2xl:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
        {filtered.map((d) => {
          const hasVariants = d.variants.length > 0;
          const hasDiscount = !hasVariants && d.discountType !== 'none' && Number(d.discountValue) > 0;
          const finalUnit = hasVariants ? minDishUnitPrice(d) : dishUnitPrice(d.price, d.discountType, d.discountValue);
          const qty = quantities[d.id] ?? 0;
          const active = qty > 0;
          // «Минус» доступен, когда уменьшение однозначно: обычное блюдо или
          // в корзине ровно один выбранный размер. Несколько размеров — счётчик.
          const canDecrement = (!hasVariants && !d.isWeighted) || (lineCounts?.[d.id] ?? 0) === 1;
          const isOutOfStock = d.trackInventory && (hasVariants
            ? d.variants.every((v) => typeof v.stock === 'number' && v.stock <= 0)
            : typeof d.stock === 'number' && d.stock <= 0);
          const isDishDisabled = disabled || !d.isAvailable || isOutOfStock;
          return (
            <button
              key={d.id}
              disabled={isDishDisabled}
              onClick={() => {
                if (d.isWeighted) setWeightDish(d);
                else if (hasVariants && !d.hasModifiers && !d.allowIngredientExclusions) setVariantDish(d);
                else onAdd(d);
              }}
              className={`relative flex h-[100px] flex-col rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-white hover:border-primary/40'
              }`}
            >
              {!d.isAvailable ? (
                <span className="absolute right-2 top-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
                  {t('Недоступно')}
                </span>
              ) : isOutOfStock ? (
                <span className="absolute right-2 top-2 rounded-md bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-600">
                  {t('Нет в наличии')}
                </span>
              ) : null}
              <span
                className={`line-clamp-2 text-[15px] font-medium leading-snug text-text-primary ${
                  (!d.isAvailable || isOutOfStock) ? 'pr-20' : ''
                }`}
              >
                {d.name}
              </span>
              {hasVariants ? (
                <span className="mt-0.5 line-clamp-1 text-xs text-text-muted">{variantNamesLine(d.variants)}</span>
              ) : d.isWeighted ? (
                <span className="mt-0.5 line-clamp-1 text-xs font-medium text-primary">{t('Весовое')}</span>
              ) : null}
              <div className="mt-auto flex items-end justify-between pt-2">
                <span className="text-[15px] font-semibold text-text-primary">
                  {hasVariants ? `${t('от')} ${money(finalUnit)}` : money(finalUnit)}
                  {hasDiscount && (
                    <span className="ml-1.5 text-xs font-normal text-text-light line-through">
                      {money(d.price)}
                    </span>
                  )}
                </span>
                {active && canDecrement && (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={t('Уменьшить количество')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDec(d);
                    }}
                    className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border border-red-400 bg-white px-2.5 text-[14px] font-semibold text-red-500 transition-colors hover:bg-red-50"
                  >
                    {qty}
                  </span>
                )}
                {active && !canDecrement && (
                  <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 px-2 text-[13px] font-semibold text-primary">
                    {qty}
                  </span>
                )}
              </div>
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="col-span-full py-8 text-center text-sm text-text-muted">{t('Ничего не найдено')}</p>
        )}
      </div>
      </SwipeSwitch>

      {onAddVariants ? <VariantQuantitySheet
        dish={variantDish}
        inCart={quantities}
        onClose={() => setVariantDish(null)}
        onAdd={(picks) => {
          if (!variantDish) return;
          onAddVariants(variantDish, picks);
          setVariantDish(null);
        }}
      /> : <VariantPickerSheet
        dish={variantDish}
        onClose={() => setVariantDish(null)}
        onAdd={(variant) => {
          if (!variantDish) return;
          onAdd(variantDish, variant);
          setVariantDish(null);
        }}
      />}

      <WeightPickerSheet
        dish={weightDish}
        onClose={() => setWeightDish(null)}
        onAdd={(weightGrams) => {
          if (!weightDish) return;
          onAdd(weightDish, undefined, weightGrams);
          setWeightDish(null);
        }}
      />

      <SetPickerSheet
        open={setPickerOpen}
        sets={sets}
        onClose={() => setSetPickerOpen(false)}
        onPick={(set) => {
          onAddSet(set, defaultSetComponents(set));
          setSetPickerOpen(false);
        }}
        onConfigure={(set) => {
          setSetPickerOpen(false);
          setConfigSet(set);
        }}
      />

      <SetConfigSheet
        open={!!configSet}
        set={configSet}
        menuDishes={menuDishes}
        categories={categories}
        onClose={() => setConfigSet(null)}
        onAdd={(components) => {
          if (!configSet) return;
          onAddSet(configSet, components);
          setConfigSet(null);
        }}
      />

    </div>
  );
}
