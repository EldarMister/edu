import { useMemo, useState, type ReactNode } from 'react';
import { Select } from '@/components/Select';
import { useT } from '@/lib/i18n';
import { aiNumber, UNIT_LABEL, UNITS_BY_TYPE, unitTypeOf, type AiUnit, type CompositionRow, type IngredientOption, type PreviewRow } from './ai-api';

export const ALL_UNITS: AiUnit[] = ['g', 'kg', 'ml', 'l', 'pcs'];

/** Число в форме: пока поле в фокусе, показывается то, что набрал пользователь («0,» не превращается в «0»). */
export function NumberField({ value, onChange, disabled, placeholder, label, invalid, unit }: {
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

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ai-field" role="group" aria-label={label}>
      <span className="ai-field-label">{label}</span>
      <div className="ai-field-control">{children}</div>
    </div>
  );
}

export function Tag({ tone = 'muted', children }: { tone?: 'muted' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  return <span className={`ai-tag ai-tag--${tone}`}>{children}</span>;
}

/** Состав: ингредиент, брутто, нетто, себестоимость строки. У техкарты — отметки «добавлено / было …». */
export function Composition({ items, rows, ingredients, costsVisible, readOnly, onChange }: {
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

export function Output({ quantity, unit, readOnly, onChange }: {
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

export function CostLine({ preview, price, before }: { preview: { foodCost: number | null; foodCostPercent?: number | null; costsVisible: boolean }; price: number | null;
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
