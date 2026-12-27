import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useT } from '@/lib/i18n';
import { posLayout } from '@/theme/pos';
import type { Category, Dish, DishVariant } from '@/types';
import { PosCategoryTile, PosDishTile, usePosTones } from './PosDish';
import { IconClose, IconSearch } from './PosIcons';
import { PosKeyboard } from './PosKeyboard';
import { menuCategoryScope, menuDishes } from './posModel';
import { PagedGrid, PosEmpty, PosField, PosHead, PosInfo, PosRow, PosScreen, Tile } from './PosParts';
import { PosOneVariant } from './PosVariants';

/** What goes into a set instead of its dish: the menu of the order screen over the whole till, one touch takes a dish (PWA PosReplaceDish). */
export function PosReplaceDish({ instead, dishes, categories, onBack, onPick }: {
  /** The dish of the set that is being replaced. */
  instead?: string;
  dishes: Dish[];
  categories: Category[];
  onBack: () => void;
  onPick: (dish: Dish, variant?: DishVariant) => void;
}) {
  const t = useT();
  const [category, setCategory] = React.useState('all');
  /** null — the categories are shown, not the search. */
  const [search, setSearch] = React.useState<string | null>(null);
  const [sized, setSized] = React.useState<Dish | null>(null);
  const tones = usePosTones(categories);
  const offered = React.useMemo(() => dishes.filter((dish) => dish.isAvailable), [dishes]);
  const shownCategories = React.useMemo(() => categories.filter(({ id }) => {
    const scope = menuCategoryScope(categories, id);
    return offered.some((dish) => scope.has(dish.categoryId));
  }), [categories, offered]);
  const active = shownCategories.find(({ id }) => id === category);
  const shown = search !== null ? menuDishes(offered, null, search) : menuDishes(offered, active ? menuCategoryScope(categories, active.id) : null, '');
  const grid = (columns: number, resetKey: string) => <PagedGrid columns={columns} resetKey={resetKey} label={t('Блюда')} cells={shown.map((dish) => ({
    key: dish.id, render: () => <PosDishTile dish={dish} tone={tones.get(dish.categoryId)}
      onPress={() => dish.variants.length > 0 ? setSized(dish) : onPick(dish)} />,
  }))} />;

  return <PosScreen keyboard>
    <PosRow>
      <Tile fixed onPress={search === null ? onBack : () => setSearch(null)}>Назад</Tile>
      <PosInfo title={t('Выберите замену')} facts={instead ? [`${t('вместо')}: ${instead}`] : []} style={search === null ? undefined : styles.searchInfo} />
      {search === null ? <Tile fixed label="Поиск блюда" onPress={() => setSearch('')}>{(ink) => <IconSearch color={ink} />}</Tile> : <>
        <PosField value={search} onChangeText={setSearch} maxLength={60} placeholder="Поиск блюда" accessibilityLabel={t('Поиск блюда')} returnKeyType="search" />
        <Tile fixed onPress={() => setSearch('')}>Очистить</Tile>
        <Tile fixed label="Закрыть поиск" onPress={() => setSearch(null)}>{(ink) => <IconClose color={ink} />}</Tile>
      </>}
    </PosRow>
    {search !== null ? <>
      {shown.length ? grid(5, search) : <PosEmpty>Ничего не найдено</PosEmpty>}
      <PosKeyboard onKey={(key) => setSearch((value) => ((value ?? '') + key).slice(0, 60))} onBackspace={() => setSearch((value) => (value ?? '').slice(0, -1))} />
    </> : <View style={styles.body}>
      <View style={styles.side}>
        <PosHead>{t('Меню')}</PosHead>
        <PagedGrid columns={2} label={t('Категории')} cells={[
          { key: 'all', render: () => <PosCategoryTile translate name="Все блюда" active={!active} onPress={() => setCategory('all')} /> },
          ...shownCategories.map(({ id, name, pathLabel }) => ({
            key: id, render: () => <PosCategoryTile name={pathLabel || name} active={active?.id === id} onPress={() => setCategory(id)} />,
          })),
        ]} />
      </View>
      <View style={styles.main}>
        <PosHead dark>{active ? active.pathLabel || active.name : t('Все блюда')}</PosHead>
        {shown.length ? grid(5, category) : <PosEmpty>В этой категории пока нет блюд</PosEmpty>}
      </View>
    </View>}
    <PosOneVariant dish={sized} onClose={() => setSized(null)} onPick={(variant) => { if (sized) onPick(sized, variant); setSized(null); }} />
  </PosScreen>;
}

const styles = StyleSheet.create({
  searchInfo: { flexGrow: 0, flexShrink: 1, flexBasis: 240 },
  body: { flex: 1, minHeight: 0, flexDirection: 'row', gap: posLayout.gap },
  side: { flex: 37, minWidth: 0, minHeight: 0, gap: posLayout.joined },
  main: { flex: 62.5, minWidth: 0, minHeight: 0, gap: posLayout.joined },
});
