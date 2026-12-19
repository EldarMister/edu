import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DatePicker } from '@/components/DatePicker';
import { Select } from '@/components/Select';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import {
  aiNumber, UNIT_LABEL, UNITS_BY_TYPE, unitTypeOf, useAiIngredientOptions, useAiProposalMutations,
  type ActionField, type ActionPayload, type ActionPreview, type ActionValue, type AiLink, type AiProposal, type AiUnit, type CompositionRow, type IngredientOption, type InvoicePayload, type InvoicePreview, type InvoiceRow,
  type MenuItemPayload, type MenuItemPreview, type PreviewRow, type RecipeChangePayload, type RecipeChangePreview, type StockItemPayload, type StockItemPreview,
} from './ai-api';

const ALL_UNITS: AiUnit[] = ['g', 'kg', 'ml', 'l', 'pcs'];
const KIND_LABEL: Record<AiProposal['kind'], string> = { menu_item: 'Новая позиция меню', recipe_change: 'Изменение техкарты', stock_item: 'Новая карточка склада', invoice: 'Накладная', action: 'Действие' };
const STOCK_KIND: Record<StockItemPayload['kind'], string> = { ingredient: 'Ингредиент', package: 'Фасовка', packaging: 'Упаковка', preparation: 'Полуфабрикат' };

/** Число в форме: пока поле в фокусе, показывается то, что набрал пользователь («0,» не превращается в «0»). */
function NumberField({ value, onChange, disabled, placeholder, label, invalid, unit }: {
  value: number | null; onChange: (value: number | null) => void; disabled?: boolean; placeholder?: string; label: string; invalid?: boolean; unit?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value == null ? '' : String(value).replace('.', ','));
  const input = (
    <input
      className="input ai-number" inputMode="decimal" value={shown} disabled={disabled} placeholder={placeholder} aria-label={label} aria-invalid={invalid || undefined}
      onFocus={() => setText(shown)}
      onBlur={() => setText(null)}
      onChange={(event) => {
        const next = event.target.value.replace(/[^\d.,]/g, '');
        setText(next);
        const number = Number(next.replace(',', '.'));
        onChange(next.trim() === '' || !Number.isFinite(number) ? null : number);
      }}
    />
  );
  return unit ? <span className="poster-number-unit ai-number-unit">{input}<span>{unit}</span></span> : input;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ai-field" role="group" aria-label={label}>
      <span className="ai-field-label">{label}</span>
      <div className="ai-field-control">{children}</div>
    </div>
  );
}

function Tag({ tone = 'muted', children }: { tone?: 'muted' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  return <span className={`ai-tag ai-tag--${tone}`}>{children}</span>;
}

/** Ссылка на экран EDU POS: строка запроса открывается в текущем рабочем месте (/owner или /admin). */
export function AiLinkButton({ link, primary = false }: { link: AiLink; primary?: boolean }) {
  const t = useT();
  return (
    <Link to={link.href} className={`${primary ? 'btn-primary' : 'btn-secondary'} btn-md`}>
      {t(link.label)}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    </Link>
  );
}

/** Состав: ингредиент, брутто, нетто, себестоимость строки. У техкарты — отметки «добавлено / было …». */
function Composition({ items, rows, ingredients, costsVisible, readOnly, onChange }: {
  items: CompositionRow[]; rows: PreviewRow[]; ingredients: IngredientOption[]; costsVisible: boolean; readOnly: boolean;
  onChange: (items: CompositionRow[]) => void;
}) {
  const t = useT();
  const byKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
  const byId = useMemo(() => new Map(ingredients.map((item) => [item.id, item])), [ingredients]);
  const options = useMemo(() => ingredients.map((item) => ({ value: item.id, label: `${item.name}, ${item.unitLabel}` })), [ingredients]);
  const removed = rows.filter((row) => row.change === 'removed');
  const patch = (key: string, change: Partial<CompositionRow>) => onChange(items.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const pick = (key: string, id: string) => {
    const item = byId.get(id);
    if (!item) return;
    const row = items.find((entry) => entry.key === key);
    // Единица строки остаётся, если она подходит к выбранному ингредиенту.
    const unit = row && unitTypeOf(row.unit) === item.unitType ? row.unit : UNITS_BY_TYPE[item.unitType][0];
    patch(key, { ingredientId: item.id, name: item.name, isNew: false, unit });
  };
  const add = (id: string) => {
    const item = byId.get(id);
    if (!item) return;
    onChange([...items, { key: `new:${Date.now()}`, ingredientId: item.id, name: item.name, isNew: false, gross: 0, net: null, unit: UNITS_BY_TYPE[item.unitType][0] }]);
  };
  return (
    <div className="ai-table-wrap">
      <table className="ai-table">
        <thead>
          <tr>
            <th>{t('Ингредиент')}</th>
            <th className="ai-col-num">{t('Брутто')}</th>
            <th className="ai-col-num">{t('Нетто')}</th>
            {costsVisible && <th className="ai-col-num">{t('Себестоимость')}</th>}
            {!readOnly && <th aria-label={t('Действия')} />}
          </tr>
        </thead>
        <tbody>
          {items.map((row) => {
            const view = byKey.get(row.key);
            const item = row.ingredientId ? byId.get(row.ingredientId) : undefined;
            const units = item ? UNITS_BY_TYPE[item.unitType] : row.isNew ? ALL_UNITS : UNITS_BY_TYPE[unitTypeOf(row.unit)];
            return (
              <tr key={row.key} className={view?.change === 'added' ? 'ai-row--added' : view?.change === 'changed' ? 'ai-row--changed' : undefined}>
                <td>
                  {readOnly ? <span className="ai-cell-name">{row.name}</span> : row.isNew ? (
                    <div className="ai-new-item">
                      <input className="input" value={row.name} aria-label={t('Название нового ингредиента')} onChange={(event) => patch(row.key, { name: event.target.value })} />
                      <Select value="" onChange={(id) => pick(row.key, id)} options={options} searchable placeholder={t('или выберите со склада')} ariaLabel={t('Выбрать ингредиент со склада')} />
                    </div>
                  ) : (
                    <Select value={row.ingredientId ?? ''} onChange={(id) => pick(row.key, id)} searchable ariaLabel={t('Ингредиент')} placeholder={row.name}
                      options={item ? options : [{ value: row.ingredientId ?? '', label: row.name }, ...options]} />
                  )}
                  <div className="ai-marks">
                    {row.isNew && <Tag tone="warn">{t('Новая карточка')}</Tag>}
                    {view?.change === 'added' && <Tag tone="ok">{t('Добавлено')}</Tag>}
                    {view?.change === 'changed' && view.before && <Tag tone="warn">{t('Было')}: {aiNumber(view.before.gross, 3)} {view.before.unitLabel}</Tag>}
                    {view?.estimated && <Tag tone="warn">{t('Проверьте норму')}</Tag>}
                    {view?.problem && <Tag tone="bad">{t(view.problem)}</Tag>}
                  </div>
                </td>
                <td className="ai-col-num">
                  {readOnly ? `${aiNumber(row.gross, 3)} ${UNIT_LABEL[row.unit]}` : (
                    <div className="ai-amount">
                      <NumberField value={row.gross || null} label={t('Брутто')} invalid={!(row.gross > 0)} onChange={(gross) => patch(row.key, { gross: gross ?? 0 })} />
                      <Select value={row.unit} onChange={(unit) => patch(row.key, { unit: unit as AiUnit })} ariaLabel={t('Единица')} className="ai-unit"
                        options={units.map((unit) => ({ value: unit, label: t(UNIT_LABEL[unit]) }))} />
                    </div>
                  )}
                </td>
                <td className="ai-col-num">
                  {readOnly ? (view?.net != null ? `${aiNumber(view.net, 3)} ${UNIT_LABEL[row.unit]}` : '—')
                    : <NumberField value={row.net} label={t('Нетто')} placeholder={view?.net != null ? String(view.net).replace('.', ',') : row.gross != null ? String(row.gross).replace('.', ',') : t('авто')} onChange={(net) => patch(row.key, { net })} />}
                </td>
                {costsVisible && <td className="ai-col-num ai-cell-cost">{view?.lineCost != null ? aiNumber(view.lineCost) : '—'}</td>}
                {!readOnly && (
                  <td className="ai-col-act">
                    <button type="button" className="ai-icon-btn" aria-label={`${t('Убрать')}: ${row.name}`} title={t('Убрать')} onClick={() => onChange(items.filter((entry) => entry.key !== row.key))}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
          {removed.map((row) => (
            <tr key={row.key} className="ai-row--removed">
              <td><span className="ai-cell-name">{row.name}</span><div className="ai-marks"><Tag tone="bad">{t('Убрано')}</Tag></div></td>
              <td className="ai-col-num">{row.before ? `${aiNumber(row.before.gross, 3)} ${row.before.unitLabel}` : ''}</td>
              <td className="ai-col-num" />
              {costsVisible && <td />}
              {!readOnly && (
                <td className="ai-col-act">
                  <button type="button" className="ai-text-btn" onClick={() => row.before && onChange([...items, { key: row.key, ingredientId: row.ingredientId, name: row.name, isNew: false,
                    gross: row.before.gross, net: row.before.net, unit: row.before.unit }])}>{t('Вернуть')}</button>
                </td>
              )}
            </tr>
          ))}
          {!items.length && !removed.length && <tr><td colSpan={5} className="ai-empty">{t('Состав пуст')}</td></tr>}
        </tbody>
      </table>
      {!readOnly && (
        <div className="ai-add-row">
          <Select value="" onChange={add} options={options} searchable placeholder={t('Добавить ингредиент')} ariaLabel={t('Добавить ингредиент')} />
        </div>
      )}
    </div>
  );
}

function Output({ quantity, unit, readOnly, onChange }: {
  quantity: number | null; unit: AiUnit | null; readOnly: boolean; onChange: (change: { outputQuantity?: number | null; outputUnit?: AiUnit | null }) => void;
}) {
  const t = useT();
  if (readOnly) return <span>{quantity ? `${aiNumber(quantity, 3)} ${unit ? t(UNIT_LABEL[unit]) : ''}` : '—'}</span>;
  return (
    <div className="ai-amount">
      <NumberField value={quantity} label={t('Выход')} placeholder={t('авто')} onChange={(outputQuantity) => onChange({ outputQuantity, ...(outputQuantity != null && !unit ? { outputUnit: 'g' } : {}) })} />
      <Select value={unit ?? 'g'} onChange={(next) => onChange({ outputUnit: next as AiUnit })} ariaLabel={t('Единица выхода')} className="ai-unit"
        options={ALL_UNITS.map((code) => ({ value: code, label: t(UNIT_LABEL[code]) }))} />
    </div>
  );
}

function CostLine({ preview, price, before }: { preview: { foodCost: number | null; foodCostPercent?: number | null; costsVisible: boolean }; price: number | null;
  before?: { foodCost: number | null; foodCostPercent: number | null } }) {
  const t = useT();
  if (!preview.costsVisible) return null;
  return (
    <div className="ai-summary">
      {price != null && <div><span>{t('Цена продажи')}</span><b>{aiNumber(price)} {t('сом')}</b></div>}
      <div>
        <span>{t('Расчётная себестоимость')}</span>
        <b>{preview.foodCost != null ? `${aiNumber(preview.foodCost)} ${t('сом')}` : '—'}</b>
        {before?.foodCost != null && before.foodCost !== preview.foodCost && <small>{t('было')} {aiNumber(before.foodCost)}</small>}
      </div>
      {preview.foodCostPercent !== undefined && (
        <div>
          <span>{t('Фудкост')}</span>
          <b>{preview.foodCostPercent != null ? `${aiNumber(preview.foodCostPercent, 1)}%` : '—'}</b>
          {before?.foodCostPercent != null && before.foodCostPercent !== preview.foodCostPercent && <small>{t('было')} {aiNumber(before.foodCostPercent, 1)}%</small>}
        </div>
      )}
    </div>
  );
}

function MenuItemBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: MenuItemPayload; preview: MenuItemPreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: MenuItemPayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<MenuItemPayload>) => edit({ ...payload, ...change });
  return (
    <>
      <div className="ai-fields">
        <Field label={t('Название')}>{readOnly ? payload.name : <input className="input" value={payload.name} aria-label={t('Название')} onChange={(event) => set({ name: event.target.value })} />}</Field>
        <Field label={t('Категория')}>
          {readOnly ? preview.categoryName ?? '—' : (
            <Select value={payload.categoryId ?? ''} onChange={(categoryId) => set({ categoryId })} searchable ariaLabel={t('Категория')} placeholder={t('Выберите категорию')}
              options={preview.options.categories.map((category) => ({ value: category.id, label: category.name }))} />
          )}
        </Field>
        <Field label={t('Цена продажи')}>
          {readOnly ? `${aiNumber(payload.price)} ${t('сом')}` : <NumberField value={payload.price} label={t('Цена продажи')} unit={t('сом')} invalid={payload.price == null} onChange={(price) => set({ price })} />}
        </Field>
        {payload.kind === 'dish' && <Field label={t('Выход порции')}><Output quantity={payload.outputQuantity} unit={payload.outputUnit} readOnly={readOnly} onChange={set} /></Field>}
      </div>
      {payload.kind === 'dish' && (
        <>
          <h4 className="ai-subtitle">{t('Состав')}</h4>
          <Composition items={payload.items} rows={preview.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={readOnly} onChange={(items) => set({ items })} />
          <CostLine preview={preview} price={payload.price} />
          <h4 className="ai-subtitle">{t('Технология приготовления')}</h4>
          {readOnly ? <p className="ai-text-block">{payload.instructions || '—'}</p>
            : <textarea className="input ai-textarea" value={payload.instructions} aria-label={t('Технология приготовления')} onChange={(event) => set({ instructions: event.target.value })} />}
        </>
      )}
    </>
  );
}

function RecipeChangeBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: RecipeChangePayload; preview: RecipeChangePreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: RecipeChangePayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<RecipeChangePayload>) => edit({ ...payload, ...change });
  return (
    <>
      <h4 className="ai-subtitle">{t('Состав')}</h4>
      <Composition items={payload.items} rows={preview.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={readOnly} onChange={(items) => set({ items })} />
      <div className="ai-fields">
        <Field label={t('Выход порции')}>
          {payload.outputQuantity != null || !readOnly
            ? <Output quantity={payload.outputQuantity} unit={payload.outputUnit} readOnly={readOnly} onChange={set} />
            : <span>{preview.output ? `${aiNumber(preview.output.amount, 3)} ${t(preview.output.unit)}` : '—'}</span>}
        </Field>
      </div>
      <CostLine preview={preview} price={preview.price} before={preview.before} />
      {payload.instructions != null && (
        <>
          <h4 className="ai-subtitle">{t('Технология приготовления')}</h4>
          {readOnly ? <p className="ai-text-block">{payload.instructions || '—'}</p>
            : <textarea className="input ai-textarea" value={payload.instructions} aria-label={t('Технология приготовления')} onChange={(event) => set({ instructions: event.target.value })} />}
        </>
      )}
    </>
  );
}

function StockItemBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: StockItemPayload; preview: StockItemPreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: StockItemPayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<StockItemPayload>) => edit({ ...payload, ...change });
  return (
    <>
      <div className="ai-fields">
        <Field label={t('Тип')}>{t(STOCK_KIND[payload.kind])}</Field>
        <Field label={t('Название')}>{readOnly ? payload.name : <input className="input" value={payload.name} aria-label={t('Название')} onChange={(event) => set({ name: event.target.value })} />}</Field>
        {payload.kind === 'package' ? (
          <Field label={t('В одной фасовке')}>
            {readOnly ? `${aiNumber(payload.packageQuantity, 3)} ${t(UNIT_LABEL[payload.unit])}` : (
              <div className="ai-amount">
                <NumberField value={payload.packageQuantity} label={t('В одной фасовке')} invalid={!(payload.packageQuantity && payload.packageQuantity > 0)} onChange={(packageQuantity) => set({ packageQuantity })} />
                <Select value={payload.unit} onChange={(unit) => set({ unit: unit as AiUnit })} ariaLabel={t('Единица')} className="ai-unit" options={ALL_UNITS.map((code) => ({ value: code, label: t(UNIT_LABEL[code]) }))} />
              </div>
            )}
          </Field>
        ) : payload.kind === 'packaging' ? (
          <>
            <Field label={t('Единица учёта')}>{t('шт')}</Field>
            <Field label={t('Цена для гостя')}>
              {readOnly ? (payload.chargePrice ? `${aiNumber(payload.chargePrice)} ${t('сом')}` : t('Бесплатная'))
                : <NumberField value={payload.chargePrice ?? null} label={t('Цена для гостя')} unit={t('сом')} placeholder={t('бесплатно')} onChange={(chargePrice) => set({ chargePrice })} />}
            </Field>
          </>
        ) : (
          <>
            <Field label={t('Единица учёта')}>
              {readOnly ? t(preview.unitLabel) : <Select value={payload.unit} onChange={(unit) => set({ unit: unit as AiUnit })} ariaLabel={t('Единица учёта')} className="ai-unit-wide"
                options={ALL_UNITS.map((code) => ({ value: code, label: t(UNIT_LABEL[code]) }))} />}
            </Field>
            <Field label={t('Категория')}>{readOnly ? payload.category || '—' : <input className="input" value={payload.category} aria-label={t('Категория')} onChange={(event) => set({ category: event.target.value })} />}</Field>
          </>
        )}
        {payload.kind === 'preparation' && <Field label={t('Выход')}><Output quantity={payload.outputQuantity} unit={payload.outputUnit} readOnly={readOnly} onChange={set} /></Field>}
      </div>
      {payload.kind === 'preparation' && (
        <>
          <h4 className="ai-subtitle">{t('Состав')}</h4>
          <Composition items={payload.items} rows={preview.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={readOnly} onChange={(items) => set({ items })} />
          <CostLine preview={preview} price={null} />
          <h4 className="ai-subtitle">{t('Технология приготовления')}</h4>
          {readOnly ? <p className="ai-text-block">{payload.instructions || '—'}</p>
            : <textarea className="input ai-textarea" value={payload.instructions} aria-label={t('Технология приготовления')} onChange={(event) => set({ instructions: event.target.value })} />}
        </>
      )}
    </>
  );
}

/** Форма действия: поля и подписи собирает сервер, здесь они только рисуются. */
function ActionBody({ payload, preview, readOnly, edit }: { payload: ActionPayload; preview: ActionPreview; readOnly: boolean; edit: (payload: ActionPayload) => void }) {
  const t = useT();
  const set = (key: string, value: ActionValue) => edit({ ...payload, values: { ...payload.values, [key]: value } });
  const shown = (field: ActionField, value: ActionValue) => {
    if (field.type === 'static') return field.text ?? '—';
    if (field.type === 'toggle') return t(value ? 'Да' : 'Нет');
    if (field.type === 'select') return field.options?.find((option) => option.value === value)?.label ?? '—';
    if (value == null || value === '') return '—';
    if (field.type === 'date' && typeof value === 'string') return value.split('-').reverse().join('.');
    if (field.type === 'number') return `${aiNumber(value as number, 3)}${field.unit ? ` ${t(field.unit)}` : ''}`;
    return String(value);
  };
  return (
    <div className="ai-fields">
      {preview.fields.map((field) => {
        const value = payload.values[field.key] ?? null;
        const label = t(field.label);
        return (
          <Field key={field.key} label={label}>
            {readOnly || field.type === 'static' ? <span className={field.type === 'textarea' ? 'ai-text-block' : undefined}>{shown(field, value)}</span>
              : field.type === 'number' ? <NumberField value={typeof value === 'number' ? value : null} label={label} unit={field.unit ? t(field.unit) : undefined} onChange={(next) => set(field.key, next)} />
                : field.type === 'select' ? <Select value={typeof value === 'string' ? value : ''} onChange={(next) => set(field.key, next || null)} searchable={(field.options?.length ?? 0) > 8} ariaLabel={label}
                  placeholder={t('Выберите')} options={(field.options ?? []).map((option) => ({ value: option.value, label: t(option.label) }))} />
                  : field.type === 'date' ? <DatePicker value={typeof value === 'string' ? value : ''} onChange={(next) => set(field.key, next || null)} aria-label={label} />
                    : field.type === 'toggle' ? (
                      <label className="ai-toggle">
                        <input type="checkbox" className="checkbox h-4 w-4 accent-primary" checked={value === true} onChange={(event) => set(field.key, event.target.checked)} />
                        <span>{t(value ? 'Да' : 'Нет')}</span>
                      </label>
                    ) : field.type === 'textarea' ? <textarea className="input ai-textarea ai-textarea--short" value={typeof value === 'string' ? value : ''} aria-label={label} onChange={(event) => set(field.key, event.target.value)} />
                      : <input className="input" value={typeof value === 'string' ? value : ''} aria-label={label} onChange={(event) => set(field.key, event.target.value)} />}
            {field.was !== undefined && <small className="ai-field-was">{t('было')}: {t(field.was)}</small>}
            {field.hint && !readOnly && <small className="ai-field-hint">{t(field.hint)}</small>}
          </Field>
        );
      })}
    </div>
  );
}

const REVIEW_FIELD: Record<InvoiceRow['review'][number]['field'], string> = { name: 'Название', quantity: 'Количество', unit: 'Единица', price: 'Цена', total: 'Сумма', match: 'Товар' };

function InvoiceBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: InvoicePayload; preview: InvoicePreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: InvoicePayload) => void;
}) {
  const t = useT();
  const set = (change: Partial<InvoicePayload>) => edit({ ...payload, ...change });
  const patch = (key: string, change: Partial<InvoiceRow>) => set({ rows: payload.rows.map((row) => (row.key === key ? { ...row, ...change } : row)) });
  const byKey = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const byId = useMemo(() => new Map(ingredients.map((item) => [item.id, item])), [ingredients]);
  // В поставку принимается только то, что учитывается на складе.
  const stocked = useMemo(() => ingredients.filter((item) => !item.virtual), [ingredients]);
  const supplier = preview.options.suppliers.find((item) => item.id === payload.supplierId);
  const warehouse = preview.options.warehouses.find((item) => item.id === payload.warehouseId) ?? preview.options.warehouses.find((item) => item.isDefault);
  const marked = (row: InvoiceRow, field: InvoiceRow['review'][number]['field']) => row.review.some((mark) => mark.field === field);
  return (
    <>
      <div className="ai-fields">
        <Field label={t('Поставщик')}>
          {readOnly ? supplier?.name ?? (payload.supplierName || '—') : (
            <>
              <Select value={payload.supplierId ?? ''} onChange={(supplierId) => set({ supplierId: supplierId || null })} searchable ariaLabel={t('Поставщик')} placeholder={t('Без поставщика')}
                options={[{ value: '', label: t('Без поставщика') }, ...preview.options.suppliers.map((item) => ({ value: item.id, label: item.name }))]} />
              {payload.supplierName && !supplier && <small className="ai-hint">{t('В накладной')}: {payload.supplierName}</small>}
            </>
          )}
        </Field>
        <Field label={t('Номер накладной')}>{readOnly ? payload.number || '—' : <input className="input" value={payload.number} aria-label={t('Номер накладной')} onChange={(event) => set({ number: event.target.value })} />}</Field>
        <Field label={t('Дата')}>{readOnly ? (payload.date ? payload.date.split('-').reverse().join('.') : '—') : <DatePicker value={payload.date} onChange={(date) => set({ date })} aria-label={t('Дата')} />}</Field>
        <Field label={t('Склад')}>
          {readOnly || preview.options.warehouses.length < 2 ? warehouse?.name ?? '—' : (
            <Select value={payload.warehouseId ?? warehouse?.id ?? ''} onChange={(warehouseId) => set({ warehouseId })} ariaLabel={t('Склад')}
              options={preview.options.warehouses.map((item) => ({ value: item.id, label: item.name }))} />
          )}
        </Field>
      </div>

      {payload.fallback.length > 0 && (
        <p className="ai-note">
          {t('Повторно прочитаны страницы')}: {payload.fallback.map((page) => `${page.page} — ${t(page.reason)}`).join('; ')}. {t('Такие строки отмечены, спорные поля нужно проверить.')}
        </p>
      )}
      {preview.duplicates.map((duplicate) => (
        <p key={duplicate.reason} className="ai-note ai-note--warn">
          {duplicate.reason}{' '}
          {duplicate.link && <Link to={duplicate.link.href} className="ai-inline-link">{t(duplicate.link.label)}</Link>}
        </p>
      ))}

      <div className="ai-table-wrap">
        <table className="ai-table ai-table--invoice">
          <thead>
            <tr>
              <th>{t('В накладной')}</th>
              <th>{t('Товар на складе')}</th>
              <th className="ai-col-num">{t('Количество')}</th>
              <th>{t('Фасовка / единица')}</th>
              <th className="ai-col-num">{t('Цена')}</th>
              <th className="ai-col-num">{t('Сумма')}</th>
              {!readOnly && <th aria-label={t('Действия')} />}
            </tr>
          </thead>
          <tbody>
            {payload.rows.map((row) => {
              const view = byKey.get(row.key);
              const item = row.ingredientId ? byId.get(row.ingredientId) : undefined;
              const first = row.candidates.filter((candidate) => stocked.some((entry) => entry.id === candidate.id));
              const firstIds = new Set(first.map((candidate) => candidate.id));
              const productOptions = [
                ...first.map((candidate) => ({ value: candidate.id, label: `${candidate.name} — ${t('похожее')}`, alwaysVisible: true })),
                ...stocked.filter((entry) => !firstIds.has(entry.id)).map((entry) => ({ value: entry.id, label: `${entry.name}, ${entry.unitLabel}` })),
              ];
              const unitOptions = [
                ...(item ? UNITS_BY_TYPE[item.unitType] : ALL_UNITS).map((code) => ({ value: code as string, label: t(UNIT_LABEL[code]) })),
                ...preview.options.packages.filter((pack) => !item || pack.unitType === item.unitType).map((pack) => ({ value: `package:${pack.id}`, label: pack.name })),
              ];
              return (
                <tr key={row.key} className={row.review.length ? 'ai-row--changed' : undefined}>
                  <td className="ai-cell-source">
                    <span className="ai-cell-name">{row.sourceName || '—'}</span>
                    <div className="ai-marks">
                      {row.page != null && payload.fileNames.length + payload.fallback.length > 0 && <Tag>{t('стр.')} {row.page}</Tag>}
                      {row.readBy === 'fallback' && <Tag tone="warn">{t('Прочитано повторно')}</Tag>}
                      {row.matchSource === 'ai' && <Tag tone="warn">{t('Товар подобран — проверьте')}</Tag>}
                    </div>
                    {row.review.map((mark) => <p key={mark.field + mark.reason} className="ai-review">{t(REVIEW_FIELD[mark.field])}: {mark.reason}</p>)}
                    {row.review.length > 0 && row.sourceText && <p className="ai-source-text" title={t('Исходный фрагмент')}>«{row.sourceText}»</p>}
                    {view?.problems.map((problem) => <p key={problem} className="ai-problem">{t(problem)}</p>)}
                    {!readOnly && row.review.length > 0 && <button type="button" className="ai-text-btn" onClick={() => patch(row.key, { reviewed: true, review: [] })}>{t('Проверено, всё верно')}</button>}
                  </td>
                  <td>
                    {readOnly ? view?.ingredientName ?? '—' : (
                      <Select value={row.ingredientId ?? ''} searchable ariaLabel={t('Товар на складе')} placeholder={t('Выберите товар')} ariaInvalid={!row.ingredientId || marked(row, 'match')}
                        options={productOptions}
                        onChange={(id) => {
                          const next = byId.get(id);
                          // Единица остаётся, если подходит к выбранному товару.
                          const keep = next && row.unit && !row.unit.startsWith('package:') && UNITS_BY_TYPE[next.unitType].includes(row.unit as AiUnit);
                          patch(row.key, { ingredientId: id, unit: next && !keep ? next.unit : row.unit });
                        }} />
                    )}
                  </td>
                  <td className="ai-col-num">
                    {readOnly ? aiNumber(row.quantity, 3) : <NumberField value={row.quantity} label={t('Количество')} invalid={row.quantity == null || marked(row, 'quantity')} onChange={(quantity) => patch(row.key, { quantity })} />}
                  </td>
                  <td>
                    {readOnly ? t(view?.unitLabel ?? '') : <Select value={row.unit} onChange={(unit) => patch(row.key, { unit })} ariaLabel={t('Фасовка / единица')} placeholder={t('Выберите')} ariaInvalid={!row.unit || marked(row, 'unit')} options={unitOptions} />}
                  </td>
                  <td className="ai-col-num">
                    {readOnly ? aiNumber(row.price) : <NumberField value={row.price} label={t('Цена')} invalid={marked(row, 'price')} onChange={(price) => patch(row.key, { price })} />}
                  </td>
                  <td className="ai-col-num">
                    {readOnly ? aiNumber(view?.total ?? row.total) : <NumberField value={row.total} label={t('Сумма')} placeholder={view?.total != null ? String(view.total).replace('.', ',') : ''}
                      invalid={marked(row, 'total') || (row.total == null && row.price == null)} onChange={(total) => patch(row.key, { total })} />}
                  </td>
                  {!readOnly && (
                    <td className="ai-col-act">
                      <button type="button" className="ai-icon-btn" aria-label={`${t('Убрать')}: ${row.sourceName}`} title={t('Убрать строку')} onClick={() => set({ rows: payload.rows.filter((entry) => entry.key !== row.key) })}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
            {!payload.rows.length && <tr><td colSpan={7} className="ai-empty">{t('Позиции не найдены')}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="ai-summary">
        <div><span>{t('Позиций')}</span><b>{payload.rows.length}</b><small>{t('готово')}: {preview.readyRows}</small></div>
        <div><span>{t('Сумма позиций')}</span><b>{aiNumber(preview.rowsTotal)} {t('сом')}</b></div>
        <div>
          <span>{t('Итог в накладной')}</span>
          {readOnly ? <b>{payload.total != null ? `${aiNumber(payload.total)} ${t('сом')}` : '—'}</b>
            : <NumberField value={payload.total} label={t('Итог в накладной')} unit={t('сом')} onChange={(total) => set({ total })} />}
          {preview.totalMatches === true && <Tag tone="ok">{t('Суммы сходятся')}</Tag>}
          {preview.totalMatches === false && <Tag tone="bad">{t('Суммы не сходятся')}</Tag>}
        </div>
      </div>
    </>
  );
}

/**
 * Превью изменения, которое подготовил EDU AI. Его можно поправить: сервер пересчитывает себестоимость и проверки.
 * В карточки и документы оно попадает только после «Подтвердить», а об успехе сообщается, когда сервер подтвердил запись.
 */
export function AiProposalCard({ proposal, conversationId }: { proposal: AiProposal; conversationId: string }) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const notify = (message: string, type: 'success' | 'error' | 'info') => push({ message, type, at: new Date().toISOString() });
  const { update, confirm, cancel, refresh } = useAiProposalMutations(conversationId);
  const readOnly = proposal.status !== 'pending';
  const ingredients = useAiIngredientOptions(!readOnly);
  const [payload, setPayload] = useState<AiProposal['payload']>(proposal.payload);
  const latest = useRef(payload);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [saving, setSaving] = useState(false);

  // Ответ сервера заменяет черновик, если пользователь с тех пор ничего не менял.
  useEffect(() => {
    if (dirty.current) return;
    latest.current = proposal.payload;
    setPayload(proposal.payload);
  }, [proposal.payload]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function save() {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!dirty.current) return chain.current;
    const sent = latest.current;
    setSaving(true);
    chain.current = chain.current.then(() => update.mutateAsync({ id: proposal.id, payload: sent })).then((saved) => {
      if (latest.current !== sent) return;
      dirty.current = false;
      latest.current = saved.payload;
      setPayload(saved.payload);
    }).catch((error) => {
      dirty.current = false;
      notify(apiError(error), 'error');
      return refresh();
    }).finally(() => setSaving(false));
    return chain.current;
  }

  function edit(next: AiProposal['payload']) {
    latest.current = next;
    dirty.current = true;
    setPayload(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 600);
  }

  async function onConfirm() {
    await save();
    if (dirty.current) return;
    try {
      const result = await confirm.mutateAsync(proposal.id);
      notify(result.message, result.outcome === 'applied' ? 'success' : 'info');
    } catch (error) {
      notify(apiError(error), 'error');
      void refresh();
    }
  }

  const preview = proposal.preview;
  const problems = preview.problems ?? [];
  const busy = saving || confirm.isPending || cancel.isPending || proposal.status === 'applying';
  const links = proposal.result?.links ?? [];
  const options = ingredients.data ?? [];
  const blocked = problems.length > 0 || (proposal.kind === 'invoice' && (proposal.preview.readyRows < proposal.payload.rows.length || proposal.preview.reviewRows > 0));

  return (
    <section className={`ai-proposal ai-proposal--${proposal.status}`} aria-label={proposal.title}>
      <header className="ai-proposal-head">
        <div>
          {proposal.kind === 'action' ? <span className="ai-proposal-kind">{t(proposal.preview.actionLabel)}</span>
            : !proposal.title.startsWith(KIND_LABEL[proposal.kind]) && <span className="ai-proposal-kind">{t(KIND_LABEL[proposal.kind])}</span>}
          <h3>{proposal.title}</h3>
        </div>
        {proposal.status === 'applied' ? <Tag tone="ok">{t('Сохранено')}</Tag>
          : proposal.status === 'cancelled' ? <Tag>{t('Отменено')}</Tag>
            : proposal.status === 'applying' ? <Tag tone="warn">{t('Сохраняется…')}</Tag> : <Tag tone="warn">{t('Ждёт подтверждения')}</Tag>}
      </header>

      {proposal.kind === 'menu_item' && <MenuItemBody payload={payload as MenuItemPayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'recipe_change' && <RecipeChangeBody payload={payload as RecipeChangePayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'stock_item' && <StockItemBody payload={payload as StockItemPayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'invoice' && <InvoiceBody payload={payload as InvoicePayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}

      {proposal.kind === 'action' && <ActionBody payload={payload as ActionPayload} preview={proposal.preview} readOnly={readOnly} edit={edit} />}

      {proposal.kind !== 'invoice' && proposal.kind !== 'action' && proposal.preview.creates.length > 0 && !readOnly && (
        <p className="ai-note">
          {t('Вместе с этим будут созданы карточки ингредиентов')}: {proposal.preview.creates.map((item) => `${item.name} (${t(item.unit)})`).join(', ')}.
        </p>
      )}
      {proposal.kind !== 'invoice' && proposal.kind !== 'action' && proposal.preview.estimated && !readOnly && (
        <p className="ai-note ai-note--warn">{t('Нормы и цены предложил помощник. Проверьте их перед сохранением.')}</p>
      )}
      {!readOnly && preview.notes.map((note) => <p key={note} className="ai-note">{note}</p>)}
      {!readOnly && problems.map((problem) => <p key={problem} className="ai-note ai-note--bad" role="alert">{problem}</p>)}
      {proposal.error && !readOnly && <p className="ai-note ai-note--bad" role="alert">{proposal.error}</p>}

      <footer className="ai-proposal-foot">
        {proposal.status === 'applied' ? (
          <>
            <span className="ai-saved">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              {t(proposal.kind === 'invoice' ? 'Черновик поставки сохранён. Проведите его в разделе «Поставки».' : 'Сохранено')}
            </span>
            {links.map((link, index) => <AiLinkButton key={link.href} link={link} primary={index === 0} />)}
          </>
        ) : proposal.status === 'cancelled' ? <span className="ai-muted">{t('Изменение отменено, ничего не сохранено.')}</span> : (
          <>
            <button type="button" className={`${proposal.kind === 'action' && proposal.preview.danger ? 'btn-danger' : 'btn-primary'} btn-md`} disabled={busy || blocked} onClick={() => void onConfirm()}>
              {t(confirm.isPending || proposal.status === 'applying' ? 'Сохраняем…' : proposal.kind === 'invoice' ? 'Сохранить черновик поставки' : proposal.kind === 'action' ? proposal.preview.confirmLabel : 'Подтвердить')}
            </button>
            <button type="button" className="btn-ghost btn-md" disabled={busy} onClick={() => cancel.mutate(proposal.id, { onError: (error) => notify(apiError(error), 'error') })}>{t('Отменить')}</button>
            {saving && <span className="ai-muted">{t('Пересчитываем…')}</span>}
            {!saving && blocked && proposal.kind === 'invoice' && <span className="ai-muted">{t('Заполните и проверьте отмеченные строки')}</span>}
          </>
        )}
      </footer>
    </section>
  );
}
