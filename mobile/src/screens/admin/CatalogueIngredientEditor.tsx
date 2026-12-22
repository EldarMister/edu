import React, { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useEditorDirty, type LeavePrompt } from '@/components/EditorNavigationGuard';
import { Button, Field, Toggle } from '@/components/ui';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useIngredientMutations, useWarehouseLocations, useWarehouseSuppliers, type Ingredient,
  type IngredientInput, type PreparationProcessingMethod, type WarehouseItemKind, type WarehouseLocation } from '@/services/api/warehouse';
import { useIngredientCategories, useIngredientDetails, type IngredientDetails } from '@/services/api/menuWorkspace';
import { UNIT_OPTIONS, unitConversionFactor, unitLabel, unitsForType, unitTypeOf, type UnitCode } from '@/services/api/warehouseUnits';
import { balanceMoney, stockQuantity } from '@/utils/warehouseBalance';
import { ingredientCategoryOptions } from '@/utils/warehouseBalanceColumns';
import { colors, spacing } from '@/theme';
import { IngredientUsageTable, type UsageTarget } from './MenuCatalogueDetails';
import { CatalogueUsageEditor } from './CatalogueUsageEditor';
import { NewIngredientCategory } from './MenuCategoriesWorkspace';
import { ListLoadError, MenuDialog } from './MenuWorkspaceUi';
import { WarehouseDirectoryField, WarehouseDirectorySection } from './WarehouseDirectoryTable';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { PIECE_SIZE_UNITS, parsePieceSize, pieceSizeField, type PieceSizeUnit } from './menuRecipeDraft';

type Props = {
  item: Ingredient | null;
  warehouse?: WarehouseLocation;
  initialName?: string;
  defaultKind?: WarehouseItemKind;
  compact?: boolean;
  onClose: () => void;
  onSaved?: (item: Ingredient) => void;
  onHistory?: (id: string) => void;
};

export function CatalogueIngredientEditor({ item, ...props }: Props) {
  const id = item?.id ?? null;
  const query = useIngredientDetails(id);
  const packaging = (query.data?.kind ?? item?.kind ?? props.defaultKind) === 'packaging';
  const title = id ? packaging ? 'Редактирование упаковки' : 'Редактирование ингредиента'
    : props.defaultKind === 'goods' ? 'Добавление товара' : packaging ? 'Добавление упаковки' : 'Добавление ингредиента';
  if (id && !query.data) return <WarehouseWorkspace title={title} onClose={props.onClose} pending={query.isPending}>
    {query.isError ? <View style={styles.content}><ListLoadError error={query.error} pending={query.isFetching}
      onRetry={() => void query.refetch()} /></View> : null}
  </WarehouseWorkspace>;
  return <IngredientForm {...props} key={id ?? 'new'} title={title} details={query.data} />;
}

const lossFields: [PreparationProcessingMethod, string][] = [
  ['cleaning', '% потерь при очистке'], ['boiling', '% потерь при варке'], ['frying', '% потерь при жарке'],
  ['stewing', '% потерь при тушении'], ['baking', '% потерь при запекании'],
];
const leavePrompt = (packaging: boolean): LeavePrompt => ({ title: 'Есть несохранённые изменения', save: 'Сохранить и выйти',
  question: packaging ? 'Сохранить изменения в карточке упаковки перед выходом?' : 'Сохранить изменения в карточке ингредиента перед выходом?' });
const amount = (value: string) => Number(value.trim().replace(',', '.'));
const displayAmount = (value: number) => String(Number(value.toPrecision(15)));

function IngredientForm({ title, details: item, warehouse, initialName, defaultKind, compact = false, onClose, onSaved, onHistory }:
  Omit<Props, 'item'> & { title: string; details?: IngredientDetails }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = !compact && width >= 768;
  const { canAction } = usePermissions();
  const editable = canAction(item ? 'warehouseSettings' : 'warehouseReceive');
  const costs = canAction('warehouseCosts');
  const mutations = useIngredientMutations();
  const save = item ? mutations.update : mutations.create;
  const pending = save.isPending;
  const saving = useRef(false);
  const [name, setName] = useState(item?.name ?? initialName ?? '');
  // PWA: a consumable (foil, gloves, napkins) is written off by the recipe but stays out of the dish's weight.
  const baseKind: WarehouseItemKind = item?.kind ?? defaultKind ?? 'raw';
  const canBeConsumable = baseKind === 'raw' || baseKind === 'consumable';
  const [consumable, setConsumable] = useState(baseKind === 'consumable');
  const kind: WarehouseItemKind = canBeConsumable ? (consumable ? 'consumable' : 'raw') : baseKind;
  const [unit, setUnit] = useState<UnitCode>(item?.displayUnit ?? (defaultKind === 'goods' || defaultKind === 'packaging' ? 'pcs' : 'kg'));
  const [category, setCategory] = useState(item?.category ?? '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? '');
  const [supplier, setSupplier] = useState(item?.supplier ?? '');
  const [mode, setMode] = useState(item?.preparationMode ?? 'stocked');
  const [threshold, setThreshold] = useState(String(item?.lowStockThreshold ?? 0));
  const [pieceWeight, setPieceWeight] = useState(() => pieceSizeField(item).text);
  const [pieceUnit, setPieceUnit] = useState<PieceSizeUnit>(() => pieceSizeField(item).unit);
  // A bottle used by the glass must not write off whole: new piece ingredients are exact unless rounding is chosen.
  const [roundPieceWriteoff, setRoundPieceWriteoff] = useState(item?.roundPieceWriteoff === true);
  const [losses, setLosses] = useState(() => Object.fromEntries(lossFields.map(([method]) =>
    [method, String(item?.processingLosses?.[method] ?? 0)])));
  const [packages, setPackages] = useState(() => {
    const units = item?.purchaseUnits?.length ? item.purchaseUnits : item?.purchaseUnit && item.purchaseFactor
      ? [{ name: item.purchaseUnit, factor: item.purchaseFactor }] : [];
    return units.map(({ name, factor }) => ({ key: randomUUID(), name, factor: String(factor) }));
  });
  const [advanced, setAdvanced] = useState(false);
  const [balancesOpen, setBalancesOpen] = useState(false);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [usage, setUsage] = useState<UsageTarget>();
  const [error, setError] = useState('');
  const ingredientKind = kind === 'raw' || kind === 'consumable' || kind === 'packaging';
  // PWA ItemCard: a packaging is counted in whole pieces and has its own order and price options.
  const packagingKind = kind === 'packaging';
  const [leftoverPacking, setLeftoverPacking] = useState(item?.leftoverPacking ?? true);
  const [orderPacking, setOrderPacking] = useState(String(item?.orderPacking ?? 0));
  const [charged, setCharged] = useState(item?.chargePrice != null);
  const [chargePrice, setChargePrice] = useState(item?.chargePrice == null ? '' : String(item.chargePrice));
  const chargeValue = /^\d{1,8}([.,]\d{1,2})?$/.test(chargePrice.trim()) ? Number(chargePrice.trim().replace(',', '.')) : undefined;
  const chargeInvalid = packagingKind && charged && chargeValue === undefined;
  const orderPackingCount = /^\d{1,3}$/.test(orderPacking.trim()) && Number(orderPacking) <= 100 ? Number(orderPacking) : undefined;
  const prepared = kind === 'preparation' || kind === 'prepared_dish';
  const mass = unitTypeOf(unit) === 'mass';
  const pieces = unitTypeOf(unit) === 'count';
  const roundable = pieces && canBeConsumable;
  // A bottle or a pack is sized by volume, a sausage or a loaf by weight: one field, the unit says which.
  const pieceSize = parsePieceSize(pieceWeight, pieceUnit);
  const unitOptions = packagingKind ? UNIT_OPTIONS.filter((option) => option.value === 'pcs') : item ? unitsForType(item.unitType) : UNIT_OPTIONS;
  const catalogue = useIngredientCategories();
  const categoryOptions = ingredientCategoryOptions(catalogue.data ?? []);
  const ownCategory = categoryId || category;
  const suppliers = useWarehouseSuppliers(editable);
  const supplierOptions = [...new Set([...(suppliers.data ?? []).map(({ name }) => name), ...(supplier ? [supplier] : [])])];
  const showOpening = !item && !compact && !onSaved && !prepared && editable && costs && canAction('warehouseApprove');
  const locations = useWarehouseLocations(showOpening);
  const warehouses = locations.data?.locations ?? [];
  const [warehouseId, setWarehouseId] = useState('');
  const openingWarehouse = warehouseId || warehouse?.id || (warehouses.find(({ isDefault }) => isDefault) ?? warehouses[0])?.id || '';
  const [openingQuantity, setOpeningQuantity] = useState('');
  const [openingPrice, setOpeningPrice] = useState('');
  const [openingNotice, setOpeningNotice] = useState('');
  const [openingOpen, setOpeningOpen] = useState(true);
  const [requestKey] = useState(randomUUID);
  const signature = JSON.stringify([name, kind, unit, category, categoryId, supplier, threshold, mode, losses, pieceWeight, pieceUnit,
    roundable && roundPieceWriteoff, packages, warehouseId, openingQuantity, openingPrice,
    packagingKind && leftoverPacking, packagingKind && orderPacking, packagingKind && charged && chargePrice]);
  const initial = useRef(signature);
  const dirty = editable && signature !== initial.current;
  const saveBlocked = pending || (pieces && !packagingKind && pieceSize === undefined)
    || (packagingKind && orderPackingCount === undefined) || chargeInvalid;
  const { markSaved, confirmClose } = useEditorDirty(dirty, saveBlocked ? undefined : () => submit(false), leavePrompt(packagingKind));
  const purchaseUnitsEdited = useRef(false);
  const locked = !editable || pending;
  const requestClose = () => {
    if (!saving.current && !pending) confirmClose(onClose);
  };

  function changeUnit(next: UnitCode) {
    if (next === unit) return;
    const factor = unitConversionFactor(unit, next);
    setUnit(next);
    setOpeningNotice('');
    setThreshold(factor == null ? '0' : (threshold.trim() ? displayAmount(amount(threshold) * factor) : threshold));
    setPackages((current) => current.map((entry) => ({
      ...entry, factor: entry.factor.trim() && factor != null ? displayAmount(amount(entry.factor) * factor) : '',
    })));
    if (!openingQuantity && !openingPrice) return;
    const quantity = amount(openingQuantity) * (factor ?? 0);
    const preciseQuantity = Math.round(quantity * 1000) / 1000;
    if (factor == null || (openingQuantity && (quantity < 0.001 || displayAmount(quantity) !== displayAmount(preciseQuantity)))) {
      setOpeningQuantity('');
      setOpeningPrice('');
      setOpeningNotice('Единица изменилась. Укажите количество и цену для начальной поставки.');
      return;
    }
    if (openingQuantity) setOpeningQuantity(String(preciseQuantity));
    if (openingPrice) setOpeningPrice(displayAmount(amount(openingPrice) / factor));
  }

  async function submit(closeAfter = true): Promise<boolean> {
    if (locked || saving.current) return false;
    if (!name.trim()) {
      setError('Поле «Название» обязательно для заполнения.');
      return false;
    }
    const minimum = amount(threshold);
    if (!Number.isFinite(minimum) || minimum < 0) {
      setError('Укажите минимальный остаток больше или равный нулю.');
      setAdvanced(true);
      return false;
    }
    if (pieces && !packagingKind && pieceSize === undefined) return false;
    if (packagingKind && (orderPackingCount === undefined || chargeInvalid)) return false;
    const processingLosses = Object.fromEntries(lossFields.map(([method]) => [method, amount(losses[method])]));
    if (mass && Object.values(processingLosses).some((value) =>
      !Number.isFinite(value) || value < -999.99 || value > 99.99 || value !== Number(value.toFixed(2)))) {
      setError('Укажите потери при обработке от −999,99 до 99,99%.');
      setAdvanced(true);
      return false;
    }
    const purchaseUnits = packages.map((entry) => ({ name: entry.name.trim(), factor: amount(entry.factor) }));
    const distinctNames = new Set(purchaseUnits.map((entry) => entry.name.toLocaleLowerCase()));
    if (purchaseUnitsEdited.current && (distinctNames.size !== purchaseUnits.length || purchaseUnits.some((entry) => !entry.name))) {
      setError('Укажите разные названия закупочных единиц');
      setAdvanced(true);
      return false;
    }
    if (purchaseUnitsEdited.current && purchaseUnits.some(({ factor }) => !Number.isFinite(factor) || factor <= 0 || factor >= 100_000_000)) {
      setError('Коэффициент упаковки должен быть больше нуля');
      setAdvanced(true);
      return false;
    }
    const hasOpening = showOpening && !!(openingQuantity.trim() || openingPrice.trim());
    const quantity = amount(openingQuantity);
    const unitPrice = amount(openingPrice);
    if (hasOpening && (!openingWarehouse || !Number.isFinite(quantity) || quantity < 0.001
      || Number(quantity.toFixed(3)) !== quantity || !openingPrice.trim() || !Number.isFinite(unitPrice) || unitPrice < 0)) {
      setOpeningOpen(true);
      setError('Для начальной поставки укажите количество, цену за единицу и склад.');
      return false;
    }
    saving.current = true;
    setError('');
    try {
      const body: IngredientInput = {
        name: name.trim(), kind, unit, category: category.trim() || null,
        ...(ingredientKind && (categoryId || (item?.categoryId && !category)) ? { categoryId: categoryId || null } : {}),
        supplier: supplier.trim() || null,
        supplierId: supplier.trim() === item?.supplier ? item.supplierId ?? null
          : suppliers.data?.find((entry) => entry.name === supplier.trim())?.id ?? null,
        preparationMode: mode, lowStockThreshold: minimum,
        ...(mass && { processingLosses }),
        // The volume is sent only when there is one to set or clear: a server without the field rejects unknown properties.
        ...(pieces && !packagingKind && pieceSize && { pieceWeightGrams: pieceSize.pieceWeightGrams,
          ...((pieceSize.pieceVolumeMl != null || item?.pieceVolumeMl != null) && { pieceVolumeMl: pieceSize.pieceVolumeMl }) }),
        ...(roundable && { roundPieceWriteoff }),
        ...(packagingKind && { leftoverPacking, orderPacking: orderPackingCount ?? 0, chargePrice: charged ? chargeValue ?? null : null }),
        ...(purchaseUnitsEdited.current && { purchaseUnits }),
      };
      const saved = item ? await mutations.update.mutateAsync({ ...body, id: item.id })
        : await mutations.create.mutateAsync({ ...body, ...(hasOpening && {
          initialSupply: { quantity, unitPrice, warehouseId: openingWarehouse, requestKey },
        }) });
      markSaved();
      if (closeAfter) onClose();
      onSaved?.(saved);
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    } finally {
      saving.current = false;
    }
  }

  const row = (label: string, children: ReactNode, options: { translate?: boolean; hint?: string[] } = {}) =>
    <WarehouseDirectoryField label={label} wide={wide} translate={options.translate} hint={options.hint}>{children}</WarehouseDirectoryField>;
  const numeric = (label: string, value: string, onChangeText: (value: string) => void, suffix?: string, maxLength?: number) =>
    <View style={styles.number}>
      <Field accessibilityLabel={label} value={value} onChangeText={onChangeText}
        keyboardType={suffix === '%' ? 'numeric' : 'decimal-pad'} editable={!locked} maxLength={maxLength} containerStyle={styles.flex} />
      {suffix ? <Text style={styles.muted}>{suffix}</Text> : null}
    </View>;

  const content = <AnchoredSelectScope><View style={styles.stack}>
    {row('Название', <Field accessibilityLabel={t(packagingKind ? 'Название упаковки' : 'Название ингредиента')} value={name} onChangeText={setName} maxLength={120} editable={!locked} />)}
    {ingredientKind ? row('Категория', <>
      <View style={styles.row}>
        <View style={styles.flex}><Select title={packagingKind ? 'Категория упаковки' : 'Категория ингредиента'} value={ownCategory} onChange={(value) => {
          const chosen = categoryOptions.find((option) => option.value === value);
          setCategoryId(chosen?.id ?? '');
          setCategory(chosen?.name ?? value);
        }} disabled={locked || catalogue.isPending || catalogue.isError} searchable
          options={[{ value: '', label: 'Без категории' }, ...categoryOptions.map(({ value, label }) => ({ value, label, translate: false })),
            ...(category && !categoryOptions.some(({ value }) => value === ownCategory) ? [{ value: ownCategory, label: category, translate: false }] : [])]} /></View>
        {canAction('warehouseSettings') ? <Button title="Добавить категорию" size="md" variant="secondary" disabled={locked}
          onPress={() => setCreatingCategory(true)} /> : null}
      </View>
      {catalogue.isError ? <Text accessibilityRole="alert" style={styles.error}>
        {t('Не удалось загрузить категории.')}{' '}<Text style={styles.link} onPress={() => void catalogue.refetch()} translate>Повторить</Text>
      </Text> : null}
    </>) : null}
    {row('Ед. измерения', unitOptions.length > 1 ? <Select title="Единица измерения" value={unit} options={unitOptions}
      onChange={changeUnit} disabled={locked} style={styles.unit} /> : <Text style={styles.value}>{unitLabel(unit)}</Text>)}
    {packagingKind ? <>
      {row('Для остатков', <View style={styles.stackSm}>
        <View style={styles.row}>
          <Toggle checked={leftoverPacking} onChange={setLeftoverPacking} disabled={locked} accessibilityLabel={t('Использовать для упаковки остатков')} />
          <Text style={styles.secondary} translate>{leftoverPacking ? 'У любого блюда' : 'Только по техкарте'}</Text>
        </View>
      </View>, { hint: ['Включено — официант видит эту упаковку в «Упаковать» у любого блюда, в техкарты добавлять не нужно.',
        'Выключено — списывается только по техкарте (например, коробка для доставки) и видна в «Упаковать» лишь у блюд, в техкарте которых она есть.'] })}
      {row('На каждый заказ', <View style={styles.stackSm}>
        {numeric('Сколько штук добавлять к каждому заказу на доставку и самовывоз', orderPacking, setOrderPacking, 'шт', 3)}
        {orderPackingCount === undefined ? <Text style={styles.error} accessibilityRole="alert" translate>Укажите целое число от 0 до 100.</Text> : null}
      </View>, { hint: ['Добавляется к каждому заказу на доставку и самовывоз — например, внешний пакет. 0 — не добавлять. Кассир может изменить в заказе.'] })}
      {row('Включать в цену', <View style={styles.stackSm}>
        <View style={styles.row}>
          <Toggle checked={charged} onChange={setCharged} disabled={locked} accessibilityLabel={t('Включать упаковку в цену чека')} />
          <Text style={styles.secondary} translate>{charged ? 'Платно для гостя' : 'Бесплатно для гостя'}</Text>
        </View>
        {charged ? <>
          {numeric('Цена упаковки за штуку', chargePrice, setChargePrice, 'с/шт', 11)}
          {chargeInvalid ? <Text style={styles.error} accessibilityRole="alert" translate>Укажите цену, например 20 или 15,50.</Text> : null}
        </> : null}
      </View>, { hint: ['Включено — гость платит за упаковку: она добавляется в чек отдельной строкой по цене за штуку.',
        'Выключено — упаковка бесплатна для гостя и только списывается со склада.'] })}
    </> : null}
    {canBeConsumable ? row('Расходник', <View style={styles.row}>
      <Toggle checked={consumable} onChange={setConsumable} disabled={locked} accessibilityLabel={t('Расходник')} />
      <Text style={styles.secondary} translate>{consumable ? 'Не входит в вес блюда' : 'Входит в вес блюда'}</Text>
    </View>, { hint: ['Фольга, перчатки, салфетки, пергамент: списывается по техкарте с каждой продажей, но не входит в вес и выход блюда.'] }) : null}
    {pieces && !packagingKind ? row('Вес или объём одной штуки', <>
      <View style={styles.pieceRow}>
        <Field accessibilityLabel="Вес или объём одной штуки" value={pieceWeight} onChangeText={setPieceWeight}
          keyboardType="decimal-pad" editable={!locked} maxLength={15} containerStyle={styles.flex} />
        <Select title="Единица веса или объёма штуки" value={pieceUnit} onChange={setPieceUnit} disabled={locked} style={styles.pieceUnit}
          options={PIECE_SIZE_UNITS.map(({ value, label }) => ({ value, label }))} />
      </View>
      {pieceSize === undefined ? <Text style={styles.error} accessibilityRole="alert" translate>
        Укажите положительное число: до трёх знаков после запятой в граммах или миллилитрах.
      </Text> : null}
    </>, { hint: ['Для колбасы или батона укажите вес, для бутылки, пакета или банки — объём. В составе техкарты брутто можно будет вводить в граммах или миллилитрах, а склад считает штуки.'] }) : null}
    {roundable ? row('Списание со склада', <Select title="Списание со склада" disabled={locked}
      value={roundPieceWriteoff ? 'round' : 'exact'} onChange={(value) => setRoundPieceWriteoff(value === 'round')}
      options={[{ value: 'round', label: 'Округлять' }, { value: 'exact', label: 'Без округления' }]} />) : null}
    <View style={styles.disclosure}>
      <WarehouseDirectorySection label="Дополнительно" expanded={advanced} onPress={() => setAdvanced(!advanced)} />
      {advanced ? <View style={styles.stack}>
        {!ingredientKind ? row('Категория', <Field accessibilityLabel="Категория складской позиции" value={category}
          maxLength={120} onChangeText={setCategory} editable={!locked} />) : null}
        {mass ? <>
          {lossFields.map(([method, label]) => <React.Fragment key={method}>{row(label, numeric(label, losses[method],
            (value) => setLosses((previous) => ({ ...previous, [method]: value })), '%'))}</React.Fragment>)}
          <Text style={styles.muted} translate>Отрицательный процент обозначает увеличение веса после обработки.</Text>
        </> : null}
        {row('Минимальный остаток', numeric('Минимальный остаток', threshold, setThreshold, unitLabel(unit)))}
        {row('Основной поставщик', <Select title="Основной поставщик" value={supplier} onChange={setSupplier} disabled={locked}
          options={[{ value: '', label: 'Не выбран' }, ...supplierOptions.map((entry) => ({ value: entry, label: entry, translate: false }))]} />)}
        {/* The PWA card has no such field any more: only an item that already has such units shows them, to be corrected. */}
        {item?.purchaseUnits?.length ? row('Закупочные единицы', <View style={styles.compactStack}>
          {packages.map((entry) => <View style={styles.row} key={entry.key}>
            <Field accessibilityLabel="Название закупочной единицы" value={entry.name} maxLength={40} editable={!locked}
              containerStyle={styles.flex} onChangeText={(name) => {
                purchaseUnitsEdited.current = true;
                setPackages((current) => current.map((value) => value.key === entry.key ? { ...value, name } : value));
              }} />
            <View style={styles.packageFactor}>{numeric('Коэффициент упаковки', entry.factor, (factor) => {
              purchaseUnitsEdited.current = true;
              setPackages((current) => current.map((value) => value.key === entry.key ? { ...value, factor } : value));
            }, unitLabel(unit))}</View>
            {!locked ? <Button title="Удалить" size="md" variant="secondary" onPress={() => {
              purchaseUnitsEdited.current = true;
              setPackages((current) => current.filter(({ key }) => key !== entry.key));
            }} /> : null}
          </View>)}
          {!locked ? <Button title="Добавить закупочную единицу" size="md" variant="secondary" disabled={packages.length >= 30}
            onPress={() => {
              purchaseUnitsEdited.current = true;
              setPackages((current) => [...current, { key: randomUUID(), name: '', factor: '' }]);
            }} /> : null}
          {locked && !packages.length ? <Text style={styles.muted}>—</Text> : null}
        </View>) : null}
        {prepared ? row('Использование полуфабриката', <Select title="Использование полуфабриката" value={mode} disabled={locked}
          onChange={setMode} options={[{ value: 'stocked', label: 'Производить и хранить на складе' },
            { value: 'virtual', label: 'Списывать состав при продаже' }]} />) : null}
      </View> : null}
    </View>
    {showOpening ? <View style={styles.disclosure}>
      <WarehouseDirectorySection label="Складской учёт" expanded={openingOpen} onPress={() => setOpeningOpen(!openingOpen)} />
      {openingOpen ? <View style={styles.stack}>
        <Text style={styles.secondary} translate>{packagingKind
          ? 'Если упаковка уже есть в наличии, укажите количество, цену и склад. При сохранении будет проведена поставка.'
          : 'Если ингредиент уже есть в наличии, укажите количество, цену и склад. При сохранении будет проведена поставка.'}</Text>
        {openingNotice ? <Text style={styles.secondary} translate>{openingNotice}</Text> : null}
        {row('Количество в наличии', numeric('Количество в наличии', openingQuantity, setOpeningQuantity, unitLabel(unit)))}
        {row(t('Цена за') + ' ' + unitLabel(unit), numeric(t('Цена за') + ' ' + unitLabel(unit), openingPrice, setOpeningPrice, 'с'), { translate: false })}
        {row('Склад', <Select title="Склад начальной поставки" value={openingWarehouse} onChange={setWarehouseId}
          disabled={locked || !warehouses.length} options={warehouses.map(({ id: value, name: label }) => ({ value, label, translate: false }))} />)}
        {locations.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(locations.error)}</Text> : null}
      </View> : null}
    </View> : null}
    {item ? <View style={styles.disclosure}>
      <WarehouseDirectorySection label="Остатки и использование" expanded={balancesOpen} onPress={() => setBalancesOpen(!balancesOpen)} />
      {balancesOpen ? <View style={styles.stack}>
        <View style={styles.balance}>
          <View style={styles.balanceRow}>
            <Text style={[styles.flex, styles.muted]} translate>Склад</Text>
            <Text style={[styles.balanceValue, styles.muted]} translate>Остаток</Text>
            {costs ? <Text style={[styles.balanceValue, styles.muted]} translate>Себестоимость</Text> : null}
          </View>
          {item.balances?.length ? item.balances.map((balance) => <View key={balance.warehouseId} style={styles.balanceRow}>
            <Text style={styles.flex}>{balance.warehouseName}</Text>
            <Text style={styles.balanceValue}>{stockQuantity(balance.stock, item)}</Text>
            {costs ? <Text style={styles.balanceValue}>{(balance.avgCost == null ? t('Неизвестно') : balanceMoney(balance.avgCost)) + ' / ' + item.unit}</Text> : null}
          </View>) : <Text style={styles.muted} translate>Остатков по складам пока нет.</Text>}
        </View>
        {costs ? <Text style={styles.muted}>{t('Последняя закупочная цена:')}{' '}
          {item.lastPurchasePrice == null ? t('ещё нет закупок') : balanceMoney(item.lastPurchasePrice) + ' / ' + item.unit}</Text> : null}
        <IngredientUsageTable item={item} costs={costs} onOpen={setUsage} />
        {onHistory && costs && canAction('warehouseReports') ? <Button title="История операций" size="md" variant="secondary"
          onPress={() => onHistory(item.id)} /> : null}
        {prepared ? <Button title="Рецептура и выход" size="md" variant="secondary"
          onPress={() => setUsage({ id: item.id, kind: 'preparation' })} /> : null}
      </View> : null}
    </View> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
  </View></AnchoredSelectScope>;
  const footer = <View style={styles.actions}>
    <Button title={editable ? 'Отмена' : 'Закрыть'} size="md" variant="secondary" disabled={pending} onPress={requestClose} />
    {editable ? <Button title={pending ? 'Сохранение…' : 'Сохранить'} size="md"
      disabled={saveBlocked} loading={pending} onPress={() => void submit()} /> : null}
  </View>;

  return <>
    {compact ? <MenuDialog title={title} onClose={requestClose} footer={footer} tall>{content}</MenuDialog>
      : <WarehouseWorkspace title={title} onClose={requestClose} footer={footer}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{content}</ScrollView>
      </WarehouseWorkspace>}
    {creatingCategory ? <NewIngredientCategory onClose={() => setCreatingCategory(false)} onSaved={(created) => {
      setCategory(created.name);
      setCategoryId(created.id ?? '');
    }} /> : null}
    {usage ? <CatalogueUsageEditor target={usage} warehouseId={warehouse?.id} onClose={() => setUsage(undefined)} /> : null}
  </>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  stack: { gap: spacing.lg },
  stackSm: { gap: spacing.sm },
  compactStack: { gap: spacing.sm, alignItems: 'flex-start' },
  flex: { flex: 1, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, width: '100%' },
  number: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: 136, maxWidth: '100%' },
  packageFactor: { maxWidth: 108 },
  unit: { width: 136, maxWidth: '100%' },
  pieceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: 232, maxWidth: '100%' },
  pieceUnit: { width: 88 },
  value: { paddingVertical: spacing.sm, color: colors.textPrimary },
  disclosure: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: spacing.md, gap: spacing.md },
  balance: { maxWidth: 720, gap: spacing.sm },
  balanceRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  balanceValue: { flex: 1, textAlign: 'right' },
  muted: { fontSize: 12, color: colors.textMuted },
  secondary: { fontSize: 14, color: colors.textSecondary },
  error: { fontSize: 12, color: colors.danger },
  link: { textDecorationLine: 'underline' },
});
