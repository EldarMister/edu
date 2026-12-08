import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/Modal';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Select } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { Toggle } from '@/components/Toggle';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { costLabel } from './cost-format';
import { money } from '@/lib/format';
import {
  PROCESSING_METHODS,
  type ProcessingMethod,
  useIngredient,
  useIngredientCategories,
  useIngredientMutations,
  useWarehouseLocations,
  type Ingredient,
  type IngredientDetails,
  type ItemKind,
} from './api';
import { ingredientCategoryOptions } from './ingredient-category-options';
import { NewIngredientCategory } from './NewIngredientCategory';
import { useSuppliers } from './settings-api';
import { DocumentField } from './WarehouseUi';
import { UNIT_OPTIONS, unitConversionFactor, unitLabel, unitTypeOf, unitsForType, type UnitCode } from './units';
import { IngredientUsageTable } from './CatalogueDetails';
import { EditorPage } from './EditorPage';
import { parsePieceWeightGrams } from './recipe-draft-values';
import { stockQuantity } from './balance-format';

export function ItemCard({
  id,
  defaultKind,
  initialName,
  onClose,
  onSaved,
  onHistory,
  onRecipe,
  compact = false,
}: {
  compact?: boolean;
  id?: string;
  defaultKind?: ItemKind;
  initialName?: string;
  onClose: () => void;
  onSaved?: (item: Ingredient) => void;
  onHistory?: (id: string) => void;
  onRecipe?: (item: Ingredient) => void;
}) {
  const query = useIngredient(id ?? null);
  const mutations = useIngredientMutations();
  const pending = mutations.create.isPending || mutations.update.isPending;
  const packaging = (query.data?.kind ?? defaultKind) === 'packaging';
  const title = id
    ? packaging ? 'Редактирование упаковки' : 'Редактирование ингредиента'
    : defaultKind === 'goods'
      ? 'Добавление товара'
      : packaging ? 'Добавление упаковки' : 'Добавление ингредиента';
  const content = !id || query.data ? (
    <ItemForm key={id ?? 'new'} title={title} item={query.data} defaultKind={defaultKind} initialName={initialName}
      onClose={onClose} onSaved={onSaved} onHistory={onHistory} onRecipe={onRecipe} compact={compact}
      mutations={mutations} pending={pending} />
  ) : (
    <ItemFrame compact={compact} onClose={onClose} title={title}>
        {id && query.isPending && (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        )}
        {query.isError && (
          <p role="alert" className="text-sm text-danger">
            {apiError(query.error)}
          </p>
        )}
    </ItemFrame>
  );
  return compact ? createPortal(content, document.body) : content;
}

function ItemFrame({ compact, title, onClose, footer, children }: {
  compact: boolean;
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return compact ? <Modal open manageFocus title={title} onClose={onClose} panelClassName="max-w-lg" footer={footer}>
    {children}
  </Modal> : <EditorPage title={title} onClose={onClose} footer={footer}>
    {children}
  </EditorPage>;
}

function ItemForm({
  title,
  item,
  defaultKind,
  initialName,
  onClose,
  onSaved,
  onHistory,
  onRecipe,
  compact,
  mutations,
  pending,
}: {
  title: string;
  item?: IngredientDetails;
  defaultKind?: ItemKind;
  initialName?: string;
  onClose: () => void;
  onSaved?: (item: Ingredient) => void;
  onHistory?: (id: string) => void;
  onRecipe?: (item: Ingredient) => void;
  compact: boolean;
  mutations: ReturnType<typeof useIngredientMutations>;
  pending: boolean;
}) {
  const formId = useId();
  const pieceWeightErrorId = useId();
  const saving = useRef(false);
  const openingDetails = useRef<HTMLDetailsElement>(null);
  const { can } = usePermissions();
  const editable = can(item ? 'actions.warehouseSettings' : 'actions.warehouseReceive');
  const costs = can('actions.warehouseCosts');
  const categoriesId = useId();
  const [name, setName] = useState(item?.name ?? initialName ?? '');
  const baseKind: ItemKind = item?.kind ?? defaultKind ?? 'raw';
  // Расходник (фольга, перчатки, салфетки) списывается по техкарте, но не входит в вес и выход блюда.
  const [consumable, setConsumable] = useState(baseKind === 'consumable');
  const kind: ItemKind = baseKind === 'raw' || baseKind === 'consumable' ? (consumable ? 'consumable' : 'raw') : baseKind;
  const [unit, setUnit] = useState<UnitCode>(item?.displayUnit ?? (defaultKind === 'goods' || defaultKind === 'packaging' ? 'pcs' : 'kg'));
  const [category, setCategory] = useState(item?.category ?? '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? '');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const packagingKind = kind === 'packaging';
  const ingredientKind = kind === 'raw' || kind === 'consumable' || kind === 'packaging';
  const catalogue = useIngredientCategories();
  const options = ingredientCategoryOptions(catalogue.data ?? []);
  const categories = [...new Set([
    ...(catalogue.data ?? []).map(({ name }) => name),
    ...(category ? [category] : []),
  ])].sort((a, b) => a.localeCompare(b, 'ru'));
  const [supplier, setSupplier] = useState(item?.supplier ?? '');
  const [threshold, setThreshold] = useState(String(item?.lowStockThreshold ?? 0));
  const suppliers = useSuppliers(editable);
  const [mode, setMode] = useState<'stocked' | 'virtual'>(item?.preparationMode ?? 'stocked');
  const [losses, setLosses] = useState<Partial<Record<ProcessingMethod, number>>>(
    item?.processingLosses ?? {},
  );
  const [pieceWeight, setPieceWeight] = useState(item?.pieceWeightGrams == null ? '' : String(item.pieceWeightGrams));
  const [roundPieceWriteoff, setRoundPieceWriteoff] = useState(item ? item.roundPieceWriteoff === true : true);
  const [leftoverPacking, setLeftoverPacking] = useState(item?.leftoverPacking ?? true);
  const [orderPacking, setOrderPacking] = useState(String(item?.orderPacking ?? 0));
  const [charged, setCharged] = useState(item?.chargePrice != null);
  const [chargePrice, setChargePrice] = useState(item?.chargePrice == null ? '' : String(item.chargePrice));
  const chargeValue = /^\d{1,8}([.,]\d{1,2})?$/.test(chargePrice.trim()) ? Number(chargePrice.trim().replace(',', '.')) : undefined;
  const chargeInvalid = packagingKind && charged && chargeValue === undefined;
  const orderPackingCount = /^\d{1,3}$/.test(orderPacking.trim()) && Number(orderPacking) <= 100 ? Number(orderPacking) : undefined;
  // Рулон: пакеты — штук в рулоне, фольга/плёнка — метров; метры учитываются отрезами нужной длины.
  const [rolled, setRolled] = useState(!!item?.packagingRoll);
  const [rollUnit, setRollUnit] = useState<'pcs' | 'm'>(item?.packagingRoll?.unit ?? 'pcs');
  const [rollQuantity, setRollQuantity] = useState(item?.packagingRoll ? String(item.packagingRoll.quantity) : '');
  const [cutCm, setCutCm] = useState(item?.packagingRoll?.cutCm == null ? '' : String(item.packagingRoll.cutCm));
  const roll = packagingRollValue(rollUnit, rollQuantity, cutCm);
  const rollInvalid = packagingKind && rolled && !roll;
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const prepared = kind === 'preparation' || kind === 'prepared_dish';
  const showOpening = !item && !compact && !prepared && editable && costs && can('actions.warehouseApprove');
  const locations = useWarehouseLocations(showOpening);
  const warehouses = locations.data?.locations ?? [];
  const [warehouseId, setWarehouseId] = useState('');
  const openingWarehouse = warehouseId || (warehouses.find((location) => location.isDefault) ?? warehouses[0])?.id || '';
  const [openingQuantity, setOpeningQuantity] = useState('');
  const [openingPrice, setOpeningPrice] = useState('');
  const [openingNotice, setOpeningNotice] = useState('');
  const [openingRequestKey] = useState(() => crypto.randomUUID());
  const mass = unitTypeOf(unit) === 'mass';
  const pieces = unitTypeOf(unit) === 'count';
  // Упаковка — только штуки и всегда целыми: без веса штуки и без выбора округления.
  const canRoundPieces = pieces && (kind === 'raw' || kind === 'consumable');
  const pieceWeightGrams = parsePieceWeightGrams(pieceWeight);
  const unitOptions = packagingKind ? UNIT_OPTIONS.filter((option) => option.value === 'pcs')
    : item ? unitsForType(item.unitType) : UNIT_OPTIONS;
  const values = JSON.stringify([name, unit, category, categoryId, supplier, threshold, mode, losses, pieceWeight,
    canRoundPieces && roundPieceWriteoff, packagingKind && leftoverPacking, packagingKind && orderPacking, packagingKind && charged && chargePrice, packagingKind && rolled && [rollUnit, rollQuantity, cutCm], kind, warehouseId, openingQuantity, openingPrice]);
  const initialValues = useRef(values);
  const dirty = editable && initialValues.current !== values;
  const { markSaved } = useEditorDirty(dirty);

  function requestClose() {
    if (pending || saving.current) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function changeUnit(next: UnitCode) {
    if (next === unit) return;
    const factor = unitConversionFactor(unit, next);
    const quantity = Number(openingQuantity) * (factor ?? 0);
    const format = (value: number) => String(Number(value.toPrecision(15)));
    setUnit(next);
    setOpeningNotice('');
    if (factor == null) setThreshold('0');
    else if (threshold.trim()) setThreshold(format(Number(threshold) * factor));
    if (!openingQuantity && !openingPrice) return;
    const preciseQuantity = Math.round(quantity * 1000) / 1000;
    if (factor == null || (openingQuantity && (quantity < 0.001 || format(quantity) !== format(preciseQuantity)))) {
      setOpeningQuantity('');
      setOpeningPrice('');
      setOpeningNotice('Единица изменилась. Укажите количество и цену для начальной поставки.');
      return;
    }
    if (openingQuantity) setOpeningQuantity(String(preciseQuantity));
    if (openingPrice) setOpeningPrice(format(Number(openingPrice) / factor));
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (pending || saving.current || !editable) return;
    if (!name.trim()) {
      setError('Поле «Название» обязательно для заполнения.');
      (event.currentTarget.elements.namedItem('name') as HTMLInputElement).focus();
      return;
    }
    if (!event.currentTarget.reportValidity()) return;
    if (!Number.isFinite(Number(threshold)) || Number(threshold) < 0) {
      setError('Укажите минимальный остаток больше или равный нулю.');
      return;
    }
    if (pieces && !packagingKind && pieceWeightGrams === undefined) return;
    if (packagingKind && orderPackingCount === undefined) return;
    if (chargeInvalid || rollInvalid) return;
    const hasOpening = showOpening && (openingQuantity !== '' || openingPrice !== '');
    const quantity = Number(openingQuantity);
    const unitPrice = Number(openingPrice);
    if (hasOpening && (!Number.isFinite(quantity) || quantity < 0.001 || !openingPrice
      || !Number.isFinite(unitPrice) || unitPrice < 0 || !openingWarehouse)) {
      if (openingDetails.current) openingDetails.current.open = true;
      setError('Для начальной поставки укажите количество, цену за единицу и склад.');
      return;
    }
    setError('');
    saving.current = true;
    try {
      const body = {
        name: name.trim(),
        kind,
        unit,
        category: category.trim() || null,
        ...(ingredientKind && (categoryId || (item?.categoryId && !category)) ? { categoryId: categoryId || null } : {}),
        supplier: supplier.trim() || null,
        supplierId:
          supplier.trim() === item?.supplier
            ? (item.supplierId ?? null)
            : (suppliers.data?.find((s) => s.name === supplier.trim())?.id ?? null),
        lowStockThreshold: Number(threshold),
        preparationMode: mode,
        ...(mass ? { processingLosses: losses } : {}),
        ...(pieces && !packagingKind ? { pieceWeightGrams } : {}),
        ...(canRoundPieces ? { roundPieceWriteoff } : {}),
        ...(packagingKind ? { leftoverPacking, orderPacking: orderPackingCount ?? 0, chargePrice: charged ? chargeValue ?? null : null,
          packagingRoll: rolled && roll ? roll.value : null } : {}),
      };
      const saved = item
        ? await mutations.update.mutateAsync({ ...body, id: item.id })
        : await mutations.create.mutateAsync({
          ...body,
          ...(hasOpening && { initialSupply: { quantity, unitPrice, warehouseId: openingWarehouse, requestKey: openingRequestKey } }),
        });
      markSaved();
      onClose();
      onSaved?.(saved);
    } catch (err) {
      setError(apiError(err));
    } finally {
      saving.current = false;
    }
  }
  const lossLabels: Record<ProcessingMethod, string> = {
    cleaning: '% потерь при очистке',
    boiling: '% потерь при варке',
    frying: '% потерь при жарке',
    stewing: '% потерь при тушении',
    baking: '% потерь при запекании',
  };
  return (
    <>
    <ItemFrame compact={compact} onClose={requestClose} title={title}
      footer={<div className={`flex flex-wrap gap-2 ${compact ? 'justify-end' : ''}`}>
        <button type="button" className="btn-ghost btn-md" disabled={pending} onClick={requestClose}>
          {editable ? 'Отмена' : 'Закрыть'}
        </button>
        {editable && <button type="submit" form={formId} className="btn-primary btn-md"
          disabled={pending || (pieces && !packagingKind && pieceWeightGrams === undefined) || (packagingKind && orderPackingCount === undefined) || chargeInvalid || rollInvalid}>
          {pending ? 'Сохранение…' : 'Сохранить'}
        </button>}
      </div>}>
    <form id={formId} onSubmit={save} noValidate className="poster-form poster-form--ingredient">
      <fieldset disabled={!editable || pending} className="space-y-4">
        <DocumentField label="Название">
          <input
            name="name"
            aria-label={packagingKind ? 'Название упаковки' : 'Название ингредиента'}
            data-dialog-initial-focus
            className="input w-full"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            required
          />
        </DocumentField>
        {ingredientKind && <DocumentField label="Категория">
          <div className="flex flex-wrap items-center gap-2">
            <Select ariaLabel={packagingKind ? 'Категория упаковки' : 'Категория ингредиента'} className="h-10 min-w-[176px] flex-1" searchable
              value={categoryId || category} onChange={(value) => {
                const chosen = options.find((option) => option.value === value);
                setCategoryId(chosen?.id ?? '');
                setCategory(chosen?.name ?? value);
              }} disabled={!editable || pending || catalogue.isPending || catalogue.isError}
              options={[{ value: '', label: 'Без категории' }, ...options,
                ...(category && !options.some(({ value }) => value === (categoryId || category)) ? [{ value: categoryId || category, label: category }] : [])]} />
            {can('actions.warehouseSettings') && <button type="button" className="btn-ghost btn-md"
              onClick={() => setCreatingCategory(true)}>Добавить категорию</button>}
          </div>
          {catalogue.isError && <p role="alert" className="mt-1 text-xs text-danger">
            Не удалось загрузить категории. <button type="button" className="underline" onClick={() => void catalogue.refetch()}>Повторить</button>
          </p>}
        </DocumentField>}
        <DocumentField label="Ед. измерения">
          {unitOptions.length > 1 ? (
            <Select
              ariaLabel="Единица измерения"
              className="h-10 w-[136px]"
              value={unit}
              onChange={(v) => changeUnit(v as UnitCode)}
              options={unitOptions}
            />
          ) : <span className="block py-2.5 text-sm">{unitLabel(unit)}</span>}
        </DocumentField>
        {packagingKind && <DocumentField label="Для остатков" hint={<>
          <p><b>Включено</b> — официант видит эту упаковку в «Упаковать» у любого блюда, в техкарты добавлять не нужно.</p>
          <p className="mt-2"><b>Выключено</b> — списывается только по техкарте (например, коробка для доставки) и видна в «Упаковать» лишь у блюд, в техкарте которых она есть.</p>
        </>}>
          <div className="flex items-center gap-3 py-1.5">
            <Toggle checked={leftoverPacking} onChange={setLeftoverPacking} ariaLabel="Использовать для упаковки остатков" />
            <span className="text-sm text-text-secondary">{leftoverPacking ? 'У любого блюда' : 'Только по техкарте'}</span>
          </div>
        </DocumentField>}
        {packagingKind && <DocumentField label="На каждый заказ"
          hint="Добавляется к каждому заказу на доставку и самовывоз — например, внешний пакет. 0 — не добавлять. Кассир может изменить в заказе.">
          <div className="poster-number-unit w-[136px]">
            <input aria-label="Сколько штук добавлять к каждому заказу на доставку и самовывоз" className="input min-w-0 w-full"
              inputMode="numeric" maxLength={3} value={orderPacking} aria-invalid={orderPackingCount === undefined || undefined}
              onChange={(event) => setOrderPacking(event.target.value)} />
            <span>шт</span>
          </div>
        </DocumentField>}
        {packagingKind && <DocumentField label="Включать в цену" hint={<>
          <p><b>Включено</b> — гость платит за упаковку: она добавляется в чек отдельной строкой по цене за штуку.</p>
          <p className="mt-2"><b>Выключено</b> — упаковка бесплатна для гостя и только списывается со склада.</p>
        </>}>
          <div className="space-y-3 py-1.5">
            <div className="flex items-center gap-3">
              <Toggle checked={charged} onChange={setCharged} ariaLabel="Включать упаковку в цену чека" />
              <span className="text-sm text-text-secondary">{charged ? 'Платно для гостя' : 'Бесплатно для гостя'}</span>
            </div>
            {charged && <div>
              <div className="poster-number-unit w-[136px]">
                <input aria-label="Цена упаковки за штуку" className="input min-w-0 w-full" inputMode="decimal" maxLength={11}
                  placeholder="0" value={chargePrice} aria-invalid={chargeInvalid || undefined} onChange={(event) => setChargePrice(event.target.value)} />
                <span>с/шт</span>
              </div>
              {chargeInvalid && <span className="mt-1 block text-xs text-danger">Укажите цену, например 20 или 15,50.</span>}
            </div>}
          </div>
        </DocumentField>}
        {packagingKind && <DocumentField label="Рулон" hint={<>
          <p>Пакеты и фольга часто приходят рулонами. Склад ведёт их в штуках:</p>
          <p className="mt-2">• <b>пакеты</b> — поштучно, укажите, сколько штук в рулоне;</p>
          <p className="mt-1">• <b>фольга, плёнка</b> — отрезами: укажите длину рулона и сколько отрезают на одну упаковку. Рулон 80 м при отрезе 30 см = 266 отрезов.</p>
          <p className="mt-2">В приёмке выберите единицу «Рулон» — количество пересчитается само. В техкартах и в «Упаковать» указывайте штуки или отрезы.</p>
        </>}>
          <div className="space-y-3 py-1.5">
            <div className="flex items-center gap-3">
              <Toggle checked={rolled} onChange={setRolled} ariaLabel="Приходит рулоном" />
              <span className="text-sm text-text-secondary">{rolled ? 'Приходит рулоном' : 'Приходит штуками'}</span>
            </div>
            {rolled && <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-text-secondary">В рулоне</span>
              <input aria-label="Сколько в рулоне" className="input w-[104px]" inputMode="decimal" maxLength={9} placeholder="0"
                value={rollQuantity} aria-invalid={rollInvalid || undefined} onChange={(event) => setRollQuantity(event.target.value)} />
              <Select ariaLabel="Единица рулона" className="h-10 w-[88px]" value={rollUnit} onChange={(value) => setRollUnit(value as 'pcs' | 'm')}
                options={[{ value: 'pcs', label: 'шт' }, { value: 'm', label: 'м' }]} />
            </div>}
            {rolled && rollUnit === 'm' && <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-text-secondary">Отрез на одну упаковку</span>
              <div className="poster-number-unit w-[112px]">
                <input aria-label="Длина отреза, см" className="input min-w-0 w-full" inputMode="decimal" maxLength={7} placeholder="30"
                  value={cutCm} aria-invalid={rollInvalid || undefined} onChange={(event) => setCutCm(event.target.value)} />
                <span>см</span>
              </div>
            </div>}
            {rolled && (roll
              ? <p className="text-sm text-text-primary">1 рулон = {roll.pieces} {rollUnit === 'm' ? 'отр.' : 'шт'} В приёмке — единица «Рулон».</p>
              : <p className="text-xs text-danger">{rollUnit === 'm' ? 'Укажите длину рулона в метрах и отрез в сантиметрах.' : 'Укажите целое число штук в рулоне.'}</p>)}
          </div>
        </DocumentField>}
        {(baseKind === 'raw' || baseKind === 'consumable') && <DocumentField label="Расходник"
          hint="Фольга, перчатки, салфетки, пергамент: списывается по техкарте с каждой продажей, но не входит в вес и выход блюда.">
          <div className="flex items-center gap-3 py-1.5">
            <Toggle checked={consumable} onChange={setConsumable} ariaLabel="Расходник" />
            <span className="text-sm text-text-secondary">{consumable ? 'Не входит в вес блюда' : 'Входит в вес блюда'}</span>
          </div>
        </DocumentField>}
        {pieces && !packagingKind && <DocumentField label="Вес одной штуки">
          <div className="poster-number-unit w-[136px]">
            <input aria-label="Вес одной штуки, г" aria-invalid={pieceWeightGrams === undefined || undefined}
              aria-describedby={pieceWeightGrams === undefined ? pieceWeightErrorId : undefined}
              className="input min-w-0 w-full" inputMode="decimal" maxLength={15} placeholder="—"
              value={pieceWeight} onChange={(event) => setPieceWeight(event.target.value)} />
            <span>г</span>
          </div>
          {pieceWeightGrams === undefined && <span id={pieceWeightErrorId} className="mt-1 block text-xs text-danger">
            Укажите положительный вес с точностью до трёх знаков после запятой.
          </span>}
        </DocumentField>}
        {canRoundPieces && <DocumentField label="Списание со склада">
          <Select ariaLabel="Списание со склада" className="h-10 w-[170px]"
            value={roundPieceWriteoff ? 'round' : 'exact'} onChange={(value) => setRoundPieceWriteoff(value === 'round')}
            options={[{ value: 'round', label: 'Округлять' }, { value: 'exact', label: 'Без округления' }]} />
        </DocumentField>}
        <details className="poster-advanced">
          <summary>Дополнительно</summary>
          <div className="space-y-4 pt-5">
            {!ingredientKind && <DocumentField label="Категория">
              <input aria-label="Категория складской позиции" className="input w-full" list={categoriesId}
                value={category} onChange={(event) => setCategory(event.target.value)} />
              <datalist id={categoriesId}>{categories.map((entry) => <option key={entry} value={entry} />)}</datalist>
            </DocumentField>}
            {mass && PROCESSING_METHODS.map((method) => (
              <DocumentField key={method.value} label={lossLabels[method.value]}>
                <div className="poster-number-unit w-[136px]">
                  <input
                    aria-label={lossLabels[method.value]}
                    className="input min-w-0 w-full"
                    type="number"
                    min="-999.99"
                    max="99.99"
                    step="0.01"
                    value={losses[method.value] ?? 0}
                    onChange={(e) => setLosses({ ...losses, [method.value]: Number(e.target.value) })}
                  />
                  <span>%</span>
                </div>
              </DocumentField>
            ))}
            {mass && <p className="text-xs text-text-muted">Отрицательный процент обозначает увеличение веса после обработки.</p>}
            <DocumentField label="Минимальный остаток">
              <div className="poster-number-unit w-[220px]">
                <input
                  aria-label="Минимальный остаток"
                  className="input min-w-0 w-full"
                  type="number"
                  min="0"
                  step="any"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                />
                <span>{unitLabel(unit)}</span>
              </div>
            </DocumentField>
            <DocumentField label="Основной поставщик">
              <Select
                ariaLabel="Основной поставщик"
                className="h-10 w-full"
                value={supplier}
                onChange={setSupplier}
                options={[
                  { value: '', label: 'Не выбран' },
                  ...(supplier && !suppliers.data?.some((entry) => entry.name === supplier)
                    ? [{ value: supplier, label: supplier }]
                    : []),
                  ...(suppliers.data ?? []).map((entry) => ({ value: entry.name, label: entry.name })),
                ]}
              />
            </DocumentField>
            {prepared && (
              <DocumentField label="Использование полуфабриката">
                <Select
                  ariaLabel="Использование полуфабриката"
                  className="h-10 w-full"
                  value={mode}
                  onChange={(value) => setMode(value as typeof mode)}
                  options={[
                    { value: 'stocked', label: 'Производить и хранить на складе' },
                    { value: 'virtual', label: 'Списывать состав при продаже' },
                  ]}
                />
              </DocumentField>
            )}
          </div>
        </details>
        {showOpening && <details ref={openingDetails} open={!compact} className="border-t border-border pt-4">
          <summary className="cursor-pointer text-base font-semibold text-text-primary">Складской учёт</summary>
          <div className="mt-3 space-y-4">
          <p className="max-w-3xl text-sm text-text-secondary">
            {packagingKind ? 'Если упаковка уже есть в наличии' : 'Если ингредиент уже есть в наличии'}, укажите количество, цену и склад. При сохранении будет проведена поставка.
          </p>
          {openingNotice && <p role="status" className="text-sm text-text-secondary">{openingNotice}</p>}
          <DocumentField label="Количество в наличии">
            <div className="poster-number-unit w-52 max-w-full">
              <input aria-label="Количество в наличии" className="input" type="number" inputMode="decimal"
                min="0.001" step="0.001" value={openingQuantity} onChange={(event) => setOpeningQuantity(event.target.value)} />
              <span>{unitLabel(unit)}</span>
            </div>
          </DocumentField>
          <DocumentField label={`Цена за ${unitLabel(unit)}`}>
            <div className="poster-number-unit w-52 max-w-full">
              <input aria-label={`Цена за ${unitLabel(unit)}`} className="input" type="number" inputMode="decimal"
                min="0" step="any" value={openingPrice} onChange={(event) => setOpeningPrice(event.target.value)} />
              <span>с</span>
            </div>
          </DocumentField>
          <DocumentField label="Склад">
            <Select ariaLabel="Склад начальной поставки" className="h-10 w-52 max-w-full" value={openingWarehouse}
              onChange={setWarehouseId} disabled={pending || !warehouses.length}
              options={warehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))} />
          </DocumentField>
          {locations.isError && <p role="alert" className="text-sm text-danger">{apiError(locations.error)}</p>}
          </div>
        </details>}
      </fieldset>
      {item && (
        <details className="poster-advanced mt-5">
          <summary>Остатки и использование</summary>
          <div className="mt-4 max-w-[720px]">
            <table className="poster-table w-full">
              <thead>
                <tr>
                  <th>Склад</th>
                  <th className="text-right">Остаток</th>
                  {costs && <th className="text-right">Себестоимость</th>}
                </tr>
              </thead>
              <tbody>
                {(item.balances ?? []).map((balance) => (
                  <tr key={balance.warehouseId}>
                    <td>{balance.warehouseName}</td>
                    <td className="text-right">{stockQuantity(balance.stock, item)}</td>
                    {costs && (
                      <td className="text-right">
                        {costLabel(balance.avgCost)} / {item.unit}
                      </td>
                    )}
                  </tr>
                ))}
                {!item.balances?.length && (
                  <tr>
                    <td colSpan={costs ? 3 : 2} className="py-4 text-text-muted">
                      Остатков по складам пока нет.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {costs && (
              <p className="mt-3 text-xs text-text-muted">
                Последняя закупочная цена:{' '}
                {item.lastPurchasePrice == null
                  ? 'ещё нет закупок'
                  : `${money(item.lastPurchasePrice)} / ${item.unit}`}
              </p>
            )}
            <div className="mt-5"><IngredientUsageTable item={item} /></div>
            <div className="poster-row-actions mt-3">
              {onHistory && can('actions.warehouseReports') && costs && (
                <button type="button" onClick={() => onHistory(item.id)}>
                  История операций
                </button>
              )}
              {prepared && onRecipe && (
                <button type="button" onClick={() => onRecipe(item)}>
                  Рецептура и выход
                </button>
              )}
            </div>
          </div>
        </details>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
    </ItemFrame>
    {creatingCategory && <NewIngredientCategory onClose={() => setCreatingCategory(false)} onSaved={(created) => { setCategory(created.name); setCategoryId(created.id ?? ''); }} />}
    {confirmDiscard && createPortal(<Modal open manageFocus title="Есть несохранённые изменения" onClose={() => setConfirmDiscard(false)}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary btn-md" data-dialog-initial-focus
          onClick={() => setConfirmDiscard(false)}>Продолжить редактирование</button>
        <button type="button" className="btn-danger btn-md" onClick={() => { markSaved(); onClose(); }}>Выйти без сохранения</button>
      </div>}>
      <p className="text-sm text-text-secondary">Изменения в карточке {packagingKind ? 'упаковки' : 'ингредиента'} ещё не сохранены.</p>
    </Modal>, document.body)}
    </>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-xs font-medium text-text-secondary">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/** Рулон из полей карточки: штук (или отрезов) в одном рулоне; undefined — поля заполнены неверно. */
function packagingRollValue(unit: 'pcs' | 'm', quantityText: string, cutText: string) {
  const number = (text: string) => /^\d{1,6}([.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN;
  const quantity = number(quantityText);
  if (!(quantity > 0)) return undefined;
  if (unit === 'pcs') return Number.isInteger(quantity) ? { value: { quantity, unit } as const, pieces: quantity } : undefined;
  const cut = number(cutText);
  const pieces = cut > 0 ? Math.floor((quantity * 100) / cut + 1e-9) : 0;
  return pieces >= 1 ? { value: { quantity, unit, cutCm: cut } as const, pieces } : undefined;
}
