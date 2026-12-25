import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { Select } from '@/components/Select';
import { useT } from '@/lib/i18n';
import {
  aiNumber, UNIT_LABEL,
  type FinanceBatchPayload, type FinanceBatchPreview, type FinanceBatchRow, type IngredientOption, type MenuBulkPayload, type MenuBulkPreview, type MenuBulkRow,
  type MenuImportCategory, type MenuImportPayload, type MenuImportPreview, type MenuImportRow, type RecipeBatchPayload, type RecipeBatchPreview, type RecipeChangePayload,
} from './ai-api';
import { Composition, CostLine, Field, NumberField, Output, Tag } from './AiFields';

/** С какого числа строк появляется отбор «Только то, что нужно проверить». */
const LONG_LIST = 10;

/** Правка строки, не меняющая функцию при каждом вводе: иначе список из сотен позиций перерисовывался бы целиком. */
function useRowPatch<R extends { key: string }, P extends { rows: R[] }>(payload: P, edit: (payload: P) => void) {
  const latest = useRef({ payload, edit });
  latest.current = { payload, edit };
  return useCallback((key: string, change: Partial<R>) => {
    const now = latest.current;
    now.edit({ ...now.payload, rows: now.payload.rows.map((row) => (row.key === key ? { ...row, ...change } : row)) });
  }, []);
}

/** Отбор запоминает строки в момент включения: исправленная строка не исчезает из-под рук. */
function useOnly<R extends { key: string }>(rows: R[], needsLook: (row: R) => boolean) {
  const [keys, setKeys] = useState<ReadonlySet<string> | null>(null);
  const attention = rows.filter(needsLook);
  return { only: keys !== null, attention: attention.length, shows: (row: R) => !keys || keys.has(row.key), setOnly: (on: boolean) => setKeys(on ? new Set(attention.map((row) => row.key)) : null) };
}

function Check({ checked, mixed = false, disabled, label, onChange }: { checked: boolean; mixed?: boolean; disabled?: boolean; label: string; onChange: (checked: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (input.current) input.current.indeterminate = mixed; }, [mixed]);
  return <input ref={input} type="checkbox" className="checkbox ai-check" checked={checked} disabled={disabled} aria-label={label} onChange={(event) => onChange(event.target.checked)} />;
}

/** «Отметить все» и отбор строк, на которые стоит посмотреть. */
function ListTools({ total, chosen, attention, only, onOnly, onAll }: { total: number; chosen: number; attention: number; only: boolean; onOnly: (only: boolean) => void; onAll: (include: boolean) => void }) {
  const t = useT();
  return (
    <div className="ai-list-tools">
      <label className="ai-toggle"><Check checked={chosen > 0 && chosen === total} mixed={chosen > 0 && chosen < total} label={t('Отметить все')} onChange={onAll} /><span>{t('Отмечено')} {chosen} {t('из')} {total}</span></label>
      {(only || (total > LONG_LIST && attention > 0)) && (
        <label className="ai-toggle"><Check checked={only} label={t('Только то, что нужно проверить')} onChange={onOnly} /><span>{t('Только то, что нужно проверить')} ({attention})</span></label>
      )}
    </div>
  );
}

function OpenButton({ open, label, controls, onClick }: { open: boolean; label: string; controls: string; onClick: () => void }) {
  return (
    <button type="button" className="ai-icon-btn ai-item-open" aria-expanded={open} aria-controls={controls} aria-label={label} title={label} onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
    </button>
  );
}

// ---------- Меню с фото ----------

type ImportView = MenuImportPreview['rows'][number];

const MenuImportItem = memo(function MenuImportItem({ row, view, categories, readOnly, onChange }: {
  row: MenuImportRow; view: ImportView | undefined; categories: { value: string; label: string }[]; readOnly: boolean; onChange: (key: string, change: Partial<MenuImportRow>) => void;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const same = view?.action === 'same';
  const set = (change: Partial<MenuImportRow>) => onChange(row.key, change);
  const price = (key: string, value: number | null) => set({ variants: row.variants.map((variant) => (variant.key === key ? { ...variant, price: value } : variant)) });
  return (
    <li className={`ai-item${row.include && !same ? '' : ' ai-item--off'}`}>
      {!readOnly && <Check checked={row.include && !same} disabled={same} label={`${t('Добавить')}: ${row.name}`} onChange={(include) => set({ include })} />}
      <div className="ai-item-main">
        {readOnly || same ? <span className="ai-item-name">{row.name}</span>
          : <input className="input" value={row.name} aria-label={t('Название')} aria-invalid={!row.name.trim() || undefined} onChange={(event) => set({ name: event.target.value })} />}
        {row.description && !open && <p className="ai-item-note">{row.description}</p>}
        <div className="ai-marks">
          {view?.action === 'price' && <Tag tone="warn">{t('Новая цена, было')} {view.was}</Tag>}
          {same && <Tag>{t('Уже в меню')}</Tag>}
          {row.type === 'goods' && <Tag>{t('Товар')}</Tag>}
          {row.unclear && !readOnly && <Tag tone="warn">{t('Прочитано неуверенно')}</Tag>}
          {view?.problem && !readOnly && row.include && <Tag tone="bad">{t(view.problem)}</Tag>}
        </div>
        {view?.hint && !readOnly && <p className="ai-review">{t(view.hint)}</p>}
      </div>
      <div className="ai-item-side">
        {row.variants.length ? row.variants.map((variant) => (
          <div key={variant.key} className="ai-size">
            <span>{variant.name}</span>
            {readOnly || same ? <b>{aiNumber(variant.price)}</b> : <NumberField value={variant.price} label={`${t('Цена')}: ${variant.name}`} unit={t('сом')} invalid={!variant.price} onChange={(value) => price(variant.key, value)} />}
          </div>
        )) : readOnly || same ? <b>{aiNumber(row.price)} {t('сом')}</b> : <NumberField value={row.price} label={t('Цена')} unit={t('сом')} invalid={!row.price} onChange={(value) => set({ price: value })} />}
      </div>
      {!readOnly && !same && <OpenButton open={open} controls={id} label={t(open ? 'Свернуть' : 'Описание, категория и тип')} onClick={() => setOpen(!open)} />}
      {open && !readOnly && !same && (
        <div id={id} className="ai-item-more ai-fields">
          <Field label={t('Описание')}><textarea className="input ai-textarea ai-textarea--short" value={row.description} maxLength={300} aria-label={t('Описание')} onChange={(event) => set({ description: event.target.value })} /></Field>
          <Field label={t('Категория')}><Select value={row.categoryKey} onChange={(categoryKey) => set({ categoryKey })} searchable={categories.length > 8} ariaLabel={t('Категория')} options={categories} /></Field>
          {row.variants.length > 0 && (
            <Field label={t('Размеры')}>
              <div className="ai-sizes">{row.variants.map((variant) => (
                <input key={variant.key} className="input" value={variant.name} aria-label={t('Размер')} onChange={(event) => set({ variants: row.variants.map((item) => (item.key === variant.key ? { ...item, name: event.target.value } : item)) })} />
              ))}</div>
            </Field>
          )}
          <Field label={t('Тип')}>
            <div className="ai-radios" role="radiogroup" aria-label={t('Тип')}>
              {([['dish', 'Блюдо'], ['goods', 'Товар']] as const).map(([type, label]) => (
                <label key={type}><input type="radio" className="accent-primary" name={id} checked={row.type === type} onChange={() => set({ type })} />{t(label)}</label>
              ))}
            </div>
            {row.type === 'goods' && <small className="ai-field-hint">{t('Готовый товар со склада: продаётся после первой поставки.')}</small>}
          </Field>
        </div>
      )}
    </li>
  );
});

/** Меню с фото, из PDF или таблицы: разделы документа стали категориями. Любую строку можно поправить или снять с неё отметку. */
export function MenuImportBody({ payload, preview, readOnly, edit }: { payload: MenuImportPayload; preview: MenuImportPreview; readOnly: boolean; edit: (payload: MenuImportPayload) => void }) {
  const t = useT();
  const views = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const patch = useRowPatch<MenuImportRow, MenuImportPayload>(payload, edit);
  const setCategory = (key: string, change: Partial<MenuImportCategory>) => edit({ ...payload, categories: payload.categories.map((item) => (item.key === key ? { ...item, ...change } : item)) });
  const canTake = (row: MenuImportRow) => views.get(row.key)?.action !== 'same';
  const includeAll = (include: boolean, key?: string) => edit({ ...payload, rows: payload.rows.map((row) => (canTake(row) && (!key || row.categoryKey === key) ? { ...row, include } : row)) });
  const needsLook = (row: MenuImportRow) => { const view = views.get(row.key); return canTake(row) && (!!view?.problem || !!view?.hint || row.unclear); };
  const look = useOnly(payload.rows, needsLook);
  const nameOf = useCallback((category: MenuImportCategory) => { const view = preview.categories.find((item) => item.key === category.key); return category.categoryId ? preview.options.categories.find((item) => item.id === category.categoryId)?.name ?? view?.name ?? category.name : category.name; }, [preview]);
  // Список меняется, только когда меняются сами названия: иначе ввод цены перерисовывал бы все строки.
  const names = payload.categories.map((category) => `${category.key}\t${nameOf(category)}`).join('\n');
  const categoryOptions = useMemo(() => names.split('\n').map((line) => { const [value, label] = line.split('\t'); return { value, label }; }), [names]);
  const taking = payload.rows.filter(canTake);
  const chosen = taking.filter((row) => row.include).length;
  const { counts } = preview;
  const ownOptions = [{ value: '', label: t('Новая категория'), alwaysVisible: true }, ...preview.options.categories.map((item) => ({ value: item.id, label: item.name }))];
  return (
    <>
      <div className="ai-summary">
        <div><span>{t('Новых позиций')}</span><b>{counts.create}</b></div>
        {counts.price > 0 && <div><span>{t('Новых цен')}</span><b>{counts.price}</b></div>}
        {counts.same > 0 && <div><span>{t('Уже в меню')}</span><b>{counts.same}</b></div>}
        {counts.categories > 0 && <div><span>{t('Новых категорий')}</span><b>{counts.categories}</b></div>}
      </div>
      {!readOnly && taking.length > 1 && <ListTools total={taking.length} chosen={chosen} attention={look.attention} only={look.only} onOnly={look.setOnly} onAll={(include) => includeAll(include)} />}
      <div className="ai-groups">
        {payload.categories.map((category) => {
          const all = payload.rows.filter((row) => row.categoryKey === category.key);
          const rows = all.filter((row) => (readOnly ? row.include && canTake(row) : look.shows(row)));
          if (!rows.length) return null;
          const own = all.filter(canTake), marked = own.filter((row) => row.include).length;
          const view = preview.categories.find((item) => item.key === category.key);
          const fresh = view ? view.isNew : !category.categoryId;
          return (
            <section key={category.key} className="ai-group" aria-label={nameOf(category)}>
              <header>
                {!readOnly && <Check checked={marked > 0 && marked === own.length} mixed={marked > 0 && marked < own.length} disabled={!own.length} label={`${t('Отметить раздел')}: ${nameOf(category)}`} onChange={(include) => includeAll(include, category.key)} />}
                {readOnly ? <h4>{nameOf(category)}</h4> : category.categoryId ? <h4>{nameOf(category)}</h4>
                  : <input className="input" value={category.name} maxLength={60} aria-label={t('Название категории')} aria-invalid={!category.name.trim() || undefined} onChange={(event) => setCategory(category.key, { name: event.target.value })} />}
                {fresh && <Tag tone="ok">{t('Новая')}</Tag>}
                {!readOnly && (
                  <div className="ai-group-set">
                    <Select value={category.categoryId ?? ''} onChange={(categoryId) => setCategory(category.key, { categoryId: categoryId || null })} searchable={ownOptions.length > 8} ariaLabel={t('Куда добавить')} options={ownOptions} />
                    {fresh && preview.options.stations.length > 1 && (
                      <Select value={category.station ?? ''} onChange={(station) => setCategory(category.key, { station: station || null })} ariaLabel={t('Где готовят')} placeholder={t('Где готовят')}
                        options={preview.options.stations.map((item) => ({ value: item.id, label: item.name }))} />
                    )}
                  </div>
                )}
              </header>
              <ul className="ai-list">
                {rows.map((row) => <MenuImportItem key={row.key} row={row} view={views.get(row.key)} categories={categoryOptions} readOnly={readOnly} onChange={patch} />)}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

// ---------- Одно изменение у многих позиций ----------

type BulkView = MenuBulkPreview['rows'][number];

const MenuBulkItem = memo(function MenuBulkItem({ row, view, categories, readOnly, onChange }: {
  row: MenuBulkRow; view: BulkView; categories: { id: string; name: string }[]; readOnly: boolean; onChange: (key: string, change: Partial<MenuBulkRow>) => void;
}) {
  const t = useT();
  const set = (change: Partial<MenuBulkRow>) => onChange(row.key, change);
  const was = (value: ReactNode) => <small className="ai-was">{t('было')} {value}</small>;
  return (
    <li className={`ai-item ai-item--bulk${row.include ? '' : ' ai-item--off'}`}>
      {!readOnly && <Check checked={row.include} disabled={view.missing} label={`${t('Изменить')}: ${view.name}`} onChange={(include) => set({ include })} />}
      <div className="ai-item-main">
        <span className="ai-item-name">{view.name}{view.category && <small>{view.category}</small>}</span>
        {row.name !== null && (readOnly ? view.changes.includes('name') && <p className="ai-item-note">→ {row.name}</p>
          : <input className="input" value={row.name} maxLength={120} aria-label={t('Новое название')} onChange={(event) => set({ name: event.target.value })} />)}
        {row.description !== null && (readOnly ? <p className="ai-item-note">{row.description || '—'}</p>
          : <textarea className="input ai-textarea ai-textarea--short" value={row.description} maxLength={300} aria-label={`${t('Описание')}: ${view.name}`} onChange={(event) => set({ description: event.target.value })} />)}
        {row.description !== null && view.description && view.description !== row.description && <small className="ai-was">{t('было')}: {view.description}</small>}
        {row.categoryId !== null && (readOnly ? <p className="ai-item-note">→ {categories.find((item) => item.id === row.categoryId)?.name}</p>
          : <Select value={row.categoryId} onChange={(categoryId) => set({ categoryId })} searchable={categories.length > 8} ariaLabel={`${t('Категория')}: ${view.name}`} options={categories.map((item) => ({ value: item.id, label: item.name }))} />)}
        <div className="ai-marks">
          {view.changes.includes('stopList') && <Tag tone="warn">{t(row.inStopList ? 'В стоп-лист' : 'Вернуть в продажу')}</Tag>}
          {view.changes.includes('hidden') && <Tag tone="warn">{t(row.hidden ? 'Скрыть из меню' : 'Показать в меню')}</Tag>}
          {!view.changes.length && !view.missing && <Tag>{t('Без изменений')}</Tag>}
          {view.problem && row.include && !readOnly && <Tag tone="bad">{t(view.problem)}</Tag>}
        </div>
      </div>
      {(row.price !== null || row.variants.length > 0) && (
        <div className="ai-item-side">
          {row.price !== null && view.price !== null && (
            <div className="ai-size">{was(aiNumber(view.price))}{readOnly ? <b>{aiNumber(row.price)} {t('сом')}</b>
              : <NumberField value={row.price || null} label={`${t('Новая цена')}: ${view.name}`} unit={t('сом')} invalid={!row.price} onChange={(price) => set({ price: price ?? 0 })} />}</div>
          )}
          {row.variants.map((variant) => {
            const own = view.variants.find((item) => item.id === variant.id);
            if (!own) return null;
            return (
              <div key={variant.id} className="ai-size"><span>{own.name}</span>{was(aiNumber(own.price))}{readOnly ? <b>{aiNumber(variant.price)}</b>
                : <NumberField value={variant.price} label={`${t('Новая цена')}: ${view.name}, ${own.name}`} unit={t('сом')} invalid={!variant.price}
                  onChange={(price) => set({ include: true, variants: row.variants.map((item) => (item.id === variant.id ? { ...item, price } : item)) })} />}</div>
            );
          })}
        </div>
      )}
    </li>
  );
});

export function MenuBulkBody({ payload, preview, readOnly, edit }: { payload: MenuBulkPayload; preview: MenuBulkPreview; readOnly: boolean; edit: (payload: MenuBulkPayload) => void }) {
  const views = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const patch = useRowPatch<MenuBulkRow, MenuBulkPayload>(payload, edit);
  const shown = payload.rows.flatMap((row) => { const view = views.get(row.key); return view ? [{ row, view }] : []; });
  const look = useOnly(payload.rows, (row) => !!views.get(row.key)?.problem || !row.include);
  const visible = shown.filter(({ row, view }) => (readOnly ? row.include && view.changes.length > 0 : look.shows(row)));
  return (
    <>
      {!readOnly && shown.length > 1 && <ListTools total={shown.length} chosen={shown.filter(({ row }) => row.include).length} attention={look.attention} only={look.only} onOnly={look.setOnly}
        onAll={(include) => edit({ ...payload, rows: payload.rows.map((row) => ({ ...row, include })) })} />}
      <ul className="ai-list ai-list--scroll">
        {visible.map(({ row, view }) => <MenuBulkItem key={row.key} row={row} view={view} categories={preview.options.categories} readOnly={readOnly} onChange={patch} />)}
      </ul>
    </>
  );
}

// ---------- Несколько техкарт ----------

export function RecipeBatchBody({ payload, preview, ingredients, readOnly, edit }: {
  payload: RecipeBatchPayload; preview: RecipeBatchPreview; ingredients: IngredientOption[]; readOnly: boolean; edit: (payload: RecipeBatchPayload) => void;
}) {
  const t = useT();
  const id = useId();
  // Единственную техкарту показываем сразу раскрытой.
  const [opened, setOpened] = useState<string | null>(payload.entries.length === 1 ? payload.entries[0].key : null);
  const views = useMemo(() => new Map(preview.entries.map((entry) => [entry.key, entry])), [preview.entries]);
  const set = (key: string, change: { include?: boolean; recipe?: RecipeChangePayload }) => edit({ ...payload, entries: payload.entries.map((entry) => (entry.key === key ? { ...entry, ...change } : entry)) });
  const free = payload.entries.filter((entry) => !entry.saved);
  return (
    <>
      {!readOnly && free.length > 1 && <ListTools total={free.length} chosen={free.filter((entry) => entry.include).length} attention={0} only={false} onOnly={() => undefined}
        onAll={(include) => edit({ ...payload, entries: payload.entries.map((entry) => (entry.saved ? entry : { ...entry, include })) })} />}
      <ul className="ai-list">
        {payload.entries.map((entry) => {
          const view = views.get(entry.key);
          if (!view || (readOnly && !entry.include && !entry.saved)) return null;
          const open = opened === entry.key;
          const locked = readOnly || entry.saved;
          const recipe = entry.recipe;
          const change = (next: Partial<RecipeChangePayload>) => set(entry.key, { recipe: { ...recipe, ...next } });
          return (
            <li key={entry.key} className={`ai-item ai-item--recipe${entry.include ? '' : ' ai-item--off'}`}>
              {!readOnly && <Check checked={entry.include || entry.saved} disabled={entry.saved} label={`${t('Сохранить техкарту')}: ${view.dishName}`} onChange={(include) => set(entry.key, { include })} />}
              <div className="ai-item-main">
                <button type="button" className="ai-item-title" aria-expanded={open} aria-controls={`${id}-${entry.key}`} onClick={() => setOpened(open ? null : entry.key)}>{view.dishName}</button>
                <p className="ai-item-note">{recipe.items.length ? recipe.items.map((item) => `${item.name} ${aiNumber(item.gross, 3)} ${t(UNIT_LABEL[item.unit])}`).join(', ') : t('Состав пуст')}</p>
                <div className="ai-marks">
                  {entry.saved && !readOnly && <Tag tone="ok">{t('Сохранено')}</Tag>}
                  {!readOnly && entry.include && view.problems.map((problem) => <Tag key={problem} tone="bad">{t(problem)}</Tag>)}
                </div>
              </div>
              {preview.costsVisible && view.foodCost != null && (
                <div className="ai-item-side"><b>{aiNumber(view.foodCost)} {t('сом')}</b>{view.foodCostPercent != null && <small className="ai-was">{t('Фудкост')} {aiNumber(view.foodCostPercent, 1)}%</small>}</div>
              )}
              <OpenButton open={open} controls={`${id}-${entry.key}`} label={`${t(open ? 'Свернуть' : 'Открыть состав')}: ${view.dishName}`} onClick={() => setOpened(open ? null : entry.key)} />
              {open && (
                <div id={`${id}-${entry.key}`} className="ai-item-more">
                  <Composition items={recipe.items} rows={view.rows} ingredients={ingredients} costsVisible={preview.costsVisible} readOnly={locked} onChange={(items) => change({ items })} />
                  <div className="ai-fields">
                    <Field label={t('Выход порции')}>
                      {recipe.outputQuantity != null || !locked ? <Output quantity={recipe.outputQuantity} unit={recipe.outputUnit} readOnly={locked} onChange={change} />
                        : <span>{view.output ? `${aiNumber(view.output.amount, 3)} ${t(view.output.unit)}` : '—'}</span>}
                    </Field>
                    {recipe.instructions != null && (
                      <Field label={t('Технология приготовления')}>
                        {locked ? <span className="ai-text-block">{recipe.instructions || '—'}</span>
                          : <textarea className="input ai-textarea" value={recipe.instructions} aria-label={t('Технология приготовления')} onChange={(event) => change({ instructions: event.target.value })} />}
                      </Field>
                    )}
                  </div>
                  <CostLine preview={{ foodCost: view.foodCost, foodCostPercent: view.foodCostPercent, costsVisible: preview.costsVisible }} price={view.price} before={view.before} />
                  {!locked && view.notes.map((note) => <p key={note} className="ai-note">{note}</p>)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ---------- Несколько финансовых операций ----------

const FinanceItem = memo(function FinanceItem({ row, view, categories, readOnly, onChange }: {
  row: FinanceBatchRow; view: FinanceBatchPreview['rows'][number] | undefined; categories: FinanceBatchPreview['options']['categories']; readOnly: boolean; onChange: (key: string, change: Partial<FinanceBatchRow>) => void;
}) {
  const t = useT();
  const set = (change: Partial<FinanceBatchRow>) => onChange(row.key, change);
  const own = categories.filter((category) => category.kind === 'both' || category.kind === row.kind);
  if (readOnly) {
    return (
      <li className="ai-item ai-item--finance">
        <div className="ai-item-main"><span className="ai-item-name">{row.note || t(row.kind === 'income' ? 'Доход' : 'Расход')}</span>
          <p className="ai-item-note">{[row.date?.split('-').reverse().join('.'), categories.find((item) => item.id === row.categoryId)?.name].filter(Boolean).join(' · ')}</p></div>
        <div className="ai-item-side"><b>{row.kind === 'income' ? '+' : '−'}{aiNumber(row.amount)} {t('сом')}</b></div>
      </li>
    );
  }
  return (
    <li className={`ai-item ai-item--finance${row.include ? '' : ' ai-item--off'}`}>
      <Check checked={row.include} label={`${t('Записать')}: ${row.note || aiNumber(row.amount)}`} onChange={(include) => set({ include })} />
      <div className="ai-money-row">
        <DatePicker value={row.date ?? ''} onChange={(date) => set({ date: date || null })} aria-label={t('Дата')} />
        <Select value={row.kind} ariaLabel={t('Доход или расход')} options={[{ value: 'expense', label: t('Расход') }, { value: 'income', label: t('Доход') }]}
          onChange={(kind) => set({ kind: kind as FinanceBatchRow['kind'], ...(categories.some((item) => item.id === row.categoryId && item.kind !== 'both' && item.kind !== kind) ? { categoryId: null } : {}) })} />
        <NumberField value={row.amount} label={t('Сумма')} unit={t('сом')} invalid={!row.amount} onChange={(amount) => set({ amount })} />
        <Select value={row.categoryId ?? ''} onChange={(categoryId) => set({ categoryId: categoryId || null })} searchable={own.length > 8} ariaLabel={t('Категория')} placeholder={t('Без категории')}
          options={[{ value: '', label: t('Без категории') }, ...own.map((item) => ({ value: item.id, label: item.name }))]} />
        <input className="input" value={row.note} maxLength={500} placeholder={t('Комментарий')} aria-label={t('Комментарий')} onChange={(event) => set({ note: event.target.value })} />
        {(view?.repeated || (view?.problem && row.include)) && (
          <div className="ai-marks">{view.repeated && <Tag tone="warn">{t('Похоже, уже записано')}</Tag>}{view.problem && row.include && <Tag tone="bad">{t(view.problem)}</Tag>}</div>
        )}
      </div>
    </li>
  );
});

export function FinanceBatchBody({ payload, preview, readOnly, edit }: { payload: FinanceBatchPayload; preview: FinanceBatchPreview; readOnly: boolean; edit: (payload: FinanceBatchPayload) => void }) {
  const t = useT();
  const views = useMemo(() => new Map(preview.rows.map((row) => [row.key, row])), [preview.rows]);
  const patch = useRowPatch<FinanceBatchRow, FinanceBatchPayload>(payload, edit);
  const look = useOnly(payload.rows, (row) => { const view = views.get(row.key); return !!view?.problem || !!view?.repeated || !row.categoryId; });
  const rows = payload.rows.filter((row) => (readOnly ? row.include : look.shows(row)));
  return (
    <>
      <div className="ai-fields">
        <Field label={t('Счёт')}>
          {readOnly ? preview.options.accounts.find((item) => item.id === payload.accountId)?.name ?? '—'
            : <Select value={payload.accountId ?? ''} onChange={(accountId) => edit({ ...payload, accountId })} ariaLabel={t('Счёт')} placeholder={t('Выберите')} options={preview.options.accounts.map((item) => ({ value: item.id, label: item.name }))} />}
        </Field>
      </div>
      {!readOnly && payload.rows.length > 1 && <ListTools total={payload.rows.length} chosen={payload.rows.filter((row) => row.include).length} attention={look.attention} only={look.only} onOnly={look.setOnly}
        onAll={(include) => edit({ ...payload, rows: payload.rows.map((row) => ({ ...row, include })) })} />}
      <ul className="ai-list">
        {rows.map((row) => <FinanceItem key={row.key} row={row} view={views.get(row.key)} categories={preview.options.categories} readOnly={readOnly} onChange={patch} />)}
      </ul>
      <div className="ai-summary">
        <div><span>{t('Расходы')}</span><b>{aiNumber(preview.expense)} {t('сом')}</b></div>
        <div><span>{t('Доходы')}</span><b>{aiNumber(preview.income)} {t('сом')}</b></div>
      </div>
    </>
  );
}
