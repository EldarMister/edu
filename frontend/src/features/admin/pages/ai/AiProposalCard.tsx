import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { DatePicker } from '@/components/DatePicker';
import { Select } from '@/components/Select';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import {
  aiNumber, UNIT_LABEL, UNITS_BY_TYPE, useAiIngredientOptions, useAiProposalMutations,
  type ActionField, type ActionPayload, type ActionPreview, type ActionValue, type AiLink, type AiProposal, type AiUnit, type FinanceBatchPayload, type IngredientOption, type InvoicePayload, type InvoicePreview, type InvoiceRow,
  type MenuBulkPayload, type MenuImportPayload, type MenuItemPayload, type MenuItemPreview, type RecipeBatchPayload, type RecipeChangePayload, type RecipeChangePreview, type StockItemPayload, type StockItemPreview,
} from './ai-api';
import { ALL_UNITS, Composition, CostLine, Field, NumberField, Output, Tag } from './AiFields';
import { FinanceBatchBody, MenuBulkBody, MenuImportBody, RecipeBatchBody } from './AiBatchCards';

const KIND_LABEL: Record<AiProposal['kind'], string> = { menu_item: 'Новая позиция меню', recipe_change: 'Изменение техкарты', stock_item: 'Новая карточка склада', invoice: 'Накладная', action: 'Действие',
  menu_import: 'Меню', menu_bulk: 'Изменения в меню', recipe_batch: 'Техкарты', finance_batch: 'Финансы' };
const STOCK_KIND: Record<StockItemPayload['kind'], string> = { ingredient: 'Ингредиент', package: 'Фасовка', packaging: 'Упаковка', preparation: 'Полуфабрикат' };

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
export function AiProposalCard({ proposal, conversationId, onAsk }: { proposal: AiProposal; conversationId: string; onAsk?: (text: string) => void }) {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const notify = (message: string, type: 'success' | 'error' | 'info') => push({ message, type, at: new Date().toISOString() });
  const { update, confirm, cancel, refresh } = useAiProposalMutations(conversationId);
  const readOnly = proposal.status !== 'pending';
  const ingredients = useAiIngredientOptions(!readOnly && !['action', 'menu_import', 'menu_bulk', 'finance_batch'].includes(proposal.kind));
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
  const next = proposal.result?.next ?? [];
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

      {proposal.kind === 'menu_import' && <MenuImportBody payload={payload as MenuImportPayload} preview={proposal.preview} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'menu_bulk' && <MenuBulkBody payload={payload as MenuBulkPayload} preview={proposal.preview} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'recipe_batch' && <RecipeBatchBody payload={payload as RecipeBatchPayload} preview={proposal.preview} ingredients={options} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'finance_batch' && <FinanceBatchBody payload={payload as FinanceBatchPayload} preview={proposal.preview} readOnly={readOnly} edit={edit} />}
      {proposal.kind === 'action' && <ActionBody payload={payload as ActionPayload} preview={proposal.preview} readOnly={readOnly} edit={edit} />}

      {proposal.kind !== 'invoice' && proposal.kind !== 'action' && proposal.preview.creates.length > 0 && !readOnly && (
        <p className="ai-note">
          {t('Вместе с этим будут созданы карточки ингредиентов')}: {proposal.preview.creates.map((item) => `${item.name} (${t(item.unit)})`).join(', ')}.
        </p>
      )}
      {proposal.kind !== 'invoice' && proposal.kind !== 'action' && proposal.preview.estimated && !readOnly && (
        <p className="ai-note ai-note--warn">{t(proposal.kind === 'menu_bulk' ? 'Тексты и цены предложил помощник. Проверьте их перед сохранением.' : 'Нормы и цены предложил помощник. Проверьте их перед сохранением.')}</p>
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
      {/* Что обычно делают следом: после меню — техкарты и описания. */}
      {proposal.status === 'applied' && onAsk && next.length > 0 && (
        <div className="ai-choices">{next.map((text) => <button key={text} type="button" onClick={() => onAsk(t(text))}>{t(text)}</button>)}</div>
      )}
    </section>
  );
}
