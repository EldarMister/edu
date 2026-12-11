import { useId, useRef, useState, type ReactNode } from 'react';
import { Select } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { routingOptions, type PreparationStation } from '@/features/kitchen/stations';
import { useVatEnabled } from '@/features/settings/api';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useNotifications } from '@/store/notifications';
import { dishTaxInput, dishTaxValue, MenuTaxSelect } from '../../settings/MenuTaxSelect';
import { useAdminDishes, useSetMutations, type AdminDish, type SetComponentInput, type SetInput } from '../api';
import { IconMenu } from '../components/icons';
import { DocumentProductPicker, type ProductChoice } from './warehouse/DocumentProductPicker';
import { EditorPage } from './warehouse/EditorPage';
import { PartialCost } from './warehouse/PartialCost';
import { RecipeCostSummary } from './warehouse/RecipeCostSummary';
import { salePrice } from './menu-sale-price';
import { useSetCostPreview } from './set-preview-api';
import './warehouse/recipe-poster-layout.css';
import './recipe-poster-form.css';
import './set-editor.css';

type SetComponentRef = Pick<SetComponentInput, 'dishId' | 'dishVariantId'>;
type SetComponentDraft = SetComponentRef & {
  uid: string;
  name: string;
  quantity: number;
  removable: boolean;
  replaceable: boolean;
};

const componentKey = ({ dishId, dishVariantId }: SetComponentRef) => JSON.stringify([dishId, dishVariantId ?? null]);

export function SetEditorPage({ set, stations, onClose }: {
  set: AdminDish | null;
  stations: PreparationStation[];
  onClose: () => void;
}) {
  const { can, canEditSection } = usePermissions();
  const editable = canEditSection('menu') && can('actions.editMenu');
  const showCosts = can('sections.warehouse') && can('actions.warehouseCosts');
  const vatEnabled = useVatEnabled();
  const { create, update } = useSetMutations();
  const push = useNotifications((state) => state.push);
  const [name, setName] = useState(set?.name ?? '');
  const [price, setPrice] = useState(set ? String(Number(set.price)) : '');
  const initialTax = dishTaxValue(set ?? undefined);
  const [tax, setTax] = useState(initialTax);
  const [prepStation, setPrepStation] = useState(set?.prepStation ?? '');
  const [components, setComponents] = useState<SetComponentDraft[]>(() => (set?.setComponents ?? []).map((item) => ({
    uid: item.id,
    dishId: item.dish.id,
    dishVariantId: item.dishVariant?.id ?? item.dishVariantId ?? undefined,
    name: item.dishVariant ? `${item.dish.name} ${item.dishVariant.name}` : item.dish.name,
    quantity: item.quantity,
    removable: item.removable,
    replaceable: item.replaceable,
  })));
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const submission = useRef(false);
  const pending = create.isPending || update.isPending;
  const dishes = useAdminDishes('', '', editable && adding);
  const priceNumber = salePrice(price);
  const validPrice = priceNumber != null && priceNumber >= 0.01;
  const validQuantities = components.every(({ quantity }) => Number.isSafeInteger(quantity) && quantity >= 1);
  const snapshot = JSON.stringify([name, price, tax, prepStation, components]);
  const [baseline] = useState(snapshot);
  const { markSaved } = useEditorDirty(editable && snapshot !== baseline, () => save(false));
  const preview = useSetCostPreview(showCosts && validQuantities && components.length > 0 ? {
    dishId: set?.id,
    price: validPrice ? priceNumber : null,
    ...dishTaxInput(tax),
    prepStation: prepStation || null,
    components: components.map(({ dishId, dishVariantId, quantity }) => ({ dishId, dishVariantId, quantity })),
  } : null);
  const costBasis = preview.data?.costBasis;
  const showComponentCosts = showCosts && (!costBasis || costBasis === 'components');
  const costLabel = vatEnabled ? 'Учётная себестоимость' : 'Себестоимость';
  const existing = new Set(components.map(componentKey));
  const candidates: (ProductChoice & SetComponentRef)[] = (dishes.data ?? []).filter((dish) => dish.isActive && !dish.isSet)
    .flatMap((dish) => (dish.variants.length ? dish.variants : [undefined]).map((variant) => {
      const component = { dishId: dish.id, dishVariantId: variant?.id };
      return { ...component, id: componentKey(component), name: variant ? `${dish.name} ${variant.name}` : dish.name };
    })).filter(({ id }) => !existing.has(id));

  function patch(uid: string, changes: Partial<SetComponentDraft>) {
    setComponents((current) => current.map((item) => item.uid === uid ? { ...item, ...changes } : item));
  }

  function closePicker() {
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  }

  function addComponent(id: string) {
    const item = candidates.find((candidate) => candidate.id === id);
    if (!item) return;
    const { dishId, dishVariantId, name } = item;
    const uid = crypto.randomUUID();
    setComponents((current) => current.some((component) => componentKey(component) === id) ? current : [
      ...current, { uid, dishId, dishVariantId, name, quantity: 1, removable: true, replaceable: true },
    ]);
    closePicker();
  }

  async function save(close: boolean) {
    if (!editable || submission.current) return false;
    setError('');
    if (!name.trim()) { setError('Укажите название сета'); return false; }
    if (!validPrice) { setError('Укажите цену сета от 0,01 с с точностью до двух знаков после запятой'); return false; }
    if (!components.length) { setError('Добавьте блюда в состав сета'); return false; }
    if (!validQuantities) { setError('Количество каждой позиции должно быть целым числом от 1'); return false; }
    const body: SetInput = {
      name: name.trim(),
      price: priceNumber,
      ...(tax !== initialTax && dishTaxInput(tax)),
      prepStation: prepStation || null,
      components: components.map(({ uid: _uid, name: _name, ...component }) => component),
    };
    submission.current = true;
    try {
      if (set) await update.mutateAsync({ id: set.id, ...body });
      else await create.mutateAsync(body);
      markSaved();
      push({ message: set ? 'Сет обновлён' : 'Сет создан', type: 'success', at: new Date().toISOString() });
      if (close) onClose();
      return true;
    } catch (err) {
      setError(apiError(err));
      return false;
    } finally {
      submission.current = false;
    }
  }

  const closeEditor = () => { if (!submission.current) onClose(); };
  const addPosition = <button type="button" ref={addButton}
    className={components.length ? 'recipe-link set-editor-add' : 'recipe-empty-add'}
    disabled={pending} onClick={() => setAdding(true)}>
    <span aria-hidden="true">+</span> Добавить позицию
  </button>;
  const picker = <div className="flex min-w-0 items-center gap-1.5">
    <div className="min-w-0 flex-1">
      <DocumentProductPicker value="" label="Позиция для сета" placeholder="Найдите блюдо или вариант…"
        options={candidates} onChange={addComponent} autoFocus disabled={pending}
        loading={dishes.isPending} loadError={dishes.isError ? apiError(dishes.error) : undefined}
        onRetry={() => void dishes.refetch()} />
    </div>
    <button type="button" className="recipe-remove shrink-0" aria-label="Отменить добавление позиции" onClick={closePicker}>×</button>
  </div>;

  return <EditorPage title={set ? editable ? 'Редактирование сета' : set.name : 'Добавление сета'}
    className="poster-techcard set-editor" onClose={closeEditor} footer={
    <div className="poster-techcard-footer flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="poster-techcard-footer-actions flex flex-wrap gap-2">
        {editable && <button type="submit" form={formId} className="btn-primary btn-md" disabled={pending}>
          {pending ? <Spinner /> : 'Сохранить'}
        </button>}
        <button type="button" className="btn-ghost btn-md" disabled={pending} onClick={closeEditor}>
          {editable ? 'Отмена' : 'Закрыть'}
        </button>
      </div>
      {error && <p role="alert" className="min-w-0 grow text-sm text-danger">{error}</p>}
    </div>
  }>
    <form id={formId} className="recipe-editor min-w-0 space-y-5 pt-1 sm:space-y-6 sm:pt-2" noValidate
      onSubmit={(event) => { event.preventDefault(); void save(true); }}>
      <fieldset aria-label="Основные параметры" className="poster-techcard-top menu-entry-fields grid min-w-0 max-w-[40rem] gap-4"
        disabled={!editable || pending}>
        <SetField label="Название" htmlFor={formId + '-name'}>
          <input id={formId + '-name'} className="input" value={name} maxLength={120} required
            placeholder="Например, обеденный сет" onChange={(event) => setName(event.target.value)} />
        </SetField>
        <SetField label="Категория">
          <p className="set-editor-readonly">{set?.category.name ?? 'Сеты'}</p>
        </SetField>
        <SetField label="Цех приготовления">
          <Select ariaLabel="Цех приготовления" className="w-full" value={prepStation} onChange={setPrepStation}
            disabled={!editable || pending} options={[{ value: '', label: 'По категории' }, ...routingOptions(stations, prepStation)]} />
        </SetField>
        <SetField label="Налог">
          <MenuTaxSelect value={tax} onChange={setTax} inherit disabled={!editable || pending} categoryTaxId={set?.category.taxId} />
        </SetField>
      </fieldset>
      <div className="poster-techcard-price min-w-0">
        <SetField label="Цена" htmlFor={formId + '-price'}>
          <div className="poster-techcard-price-content flex flex-wrap items-start">
            <div className="poster-techcard-price-input max-w-full">
              <div className="poster-number-unit">
                <input id={formId + '-price'} className="input min-w-0" inputMode="decimal" value={price}
                  onChange={(event) => setPrice(event.target.value)} disabled={!editable || pending} />
                <span aria-hidden="true">с</span>
              </div>
            </div>
            {showCosts && components.length > 0 && <div className="space-y-2">
              <RecipeCostSummary preview={preview} showCosts showPriceMetrics={validPrice} />
              {costBasis === 'recipe' && <p className="text-sm text-text-muted">Себестоимость по собственной техкарте сета.</p>}
            </div>}
          </div>
        </SetField>
      </div>
      <section aria-labelledby={formId + '-composition'}>
        <h2 id={formId + '-composition'} className="recipe-section-title">Состав сета</h2>
        <p className="recipe-section-subtitle">Блюда и варианты, которые входят в одну порцию сета</p>
        {!components.length && !adding ? <div className="recipe-panel recipe-editor-panel recipe-composition-empty">
          <IconMenu aria-hidden="true" className="recipe-empty-art" />
          <div>
            <p className="font-semibold">{editable ? 'Добавьте блюда в состав' : 'Состав сета не задан'}</p>
            {editable && <div className="mt-2">{addPosition}</div>}
          </div>
        </div> : <div className="recipe-panel recipe-editor-panel recipe-composition-panel set-editor-composition">
          <table data-record-cards="off" className="recipe-composition set-editor-table w-full table-fixed text-sm" role="table">
            <thead className="max-md:sr-only" role="rowgroup"><tr role="row">
              <th scope="col">Позиция</th>
              <th scope="col" className="set-editor-quantity">Количество</th>
              <th scope="col" className="set-editor-option">Можно убрать</th>
              <th scope="col" className="set-editor-option">Можно заменить</th>
              {showComponentCosts && <th scope="col" className="set-editor-cost text-right">{costLabel}</th>}
              {editable && <th scope="col" className="set-editor-remove"><span className="sr-only">Удалить</span></th>}
            </tr></thead>
            <tbody role="rowgroup">
              {components.map((item, index) => {
                const quote = preview.data?.components[index];
                const cost = quote?.dishId === item.dishId && quote.variantId === (item.dishVariantId ?? null)
                  && quote.quantity === item.quantity ? quote.foodCost : null;
                return <tr key={item.uid} role="row">
                  <td role="cell" className="set-editor-position break-words font-medium">{item.name}</td>
                  <td role="cell">
                    <label className="set-editor-quantity-field">
                      <span className="text-xs text-text-muted md:sr-only">Количество</span>
                      <input aria-label={`Количество: ${item.name}`} className="input" type="number" min={1} step={1}
                        inputMode="numeric" disabled={!editable || pending} value={item.quantity || ''}
                        onChange={(event) => patch(item.uid, { quantity: Number(event.target.value) })} />
                    </label>
                  </td>
                  <td role="cell">
                    <label className="set-editor-row-option">
                      <input type="checkbox" aria-label={`Можно убрать: ${item.name}`} checked={item.removable}
                        disabled={!editable || pending} onChange={(event) => patch(item.uid, { removable: event.target.checked })} />
                      <span className="md:sr-only">Можно убрать</span>
                    </label>
                  </td>
                  <td role="cell">
                    <label className="set-editor-row-option">
                      <input type="checkbox" aria-label={`Можно заменить: ${item.name}`} checked={item.replaceable}
                        disabled={!editable || pending} onChange={(event) => patch(item.uid, { replaceable: event.target.checked })} />
                      <span className="md:sr-only">Можно заменить</span>
                    </label>
                  </td>
                  {showComponentCosts && <td role="cell" className="set-editor-line-cost md:text-right">
                    <span className="text-xs text-text-muted md:hidden">{costLabel} </span>
                    <span className="tabular-nums">{cost != null ? money(cost) : preview.pending ? 'Расчёт…' : '—'}</span>
                  </td>}
                  {editable && <td role="cell" className="set-editor-delete-action text-right">
                    <button type="button" className="recipe-remove" aria-label={`Убрать из состава: ${item.name}`}
                      disabled={pending} onClick={() => setComponents((current) => current.filter((row) => row.uid !== item.uid))}>×</button>
                  </td>}
                </tr>;
              })}
              {adding && <tr role="row" className="set-editor-picker-row">
                <td role="cell" colSpan={showComponentCosts ? 6 : 5}>{picker}</td>
              </tr>}
            </tbody>
          </table>
          <div className="set-editor-composition-footer">
            {editable && !adding && addPosition}
            {showCosts && components.length > 0 && <div className="set-editor-composition-total" aria-live="polite">
              Итого: <span className="tabular-nums">{preview.data?.foodCost != null ? money(preview.data.foodCost)
                : preview.data?.partialFoodCost != null ? <PartialCost value={preview.data.partialFoodCost}
                  missing={preview.data.missingCosts ?? []} format={money} />
                  : preview.pending ? 'Расчёт…' : '—'}</span>
            </div>}
          </div>
        </div>}
      </section>
    </form>
  </EditorPage>;
}

function SetField({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return <div className="menu-entry-row grid min-w-0 gap-1.5 sm:grid-cols-[minmax(8rem,10rem)_minmax(0,1fr)]">
    {htmlFor ? <label htmlFor={htmlFor} className="menu-entry-label">{label}</label> : <span className="menu-entry-label">{label}</span>}
    <div className="min-w-0">{children}</div>
  </div>;
}
