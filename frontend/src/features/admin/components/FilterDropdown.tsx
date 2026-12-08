import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './filter-dropdown.css';

export type FilterOption = { value: string; label: string };

/** A multi-choice filter keeps its selection in the URL as a JSON array; older links hold one plain value. */
export function multiFilterValues(value: string): string[] {
  if (!value) return [];
  if (value.startsWith('[')) {
    try {
      const values: unknown = JSON.parse(value);
      if (Array.isArray(values) && values.every((item) => typeof item === 'string')) return values;
    } catch { /* Older links contain a single plain-text selection. */ }
  }
  return [value];
}

/**
 * Every register filter looks the same: a «Поставщик ▾» button, a × to clear it, and a panel under the button.
 * `summary` is a count of chosen items or the chosen value itself.
 */
export function FilterDropdown({ label, summary, active, onClear, children }: {
  label: string;
  summary?: string | number;
  active: boolean;
  onClear?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 280, maxHeight: 320 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const text = typeof summary === 'string' && summary ? summary : null;
  const count = typeof summary === 'number' && summary > 0 ? summary : null;

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const width = Math.min(280, window.innerWidth - 24);
    const roomBelow = window.innerHeight - rect.bottom - 16;
    const below = roomBelow >= 220 || roomBelow >= rect.top - 16;
    const height = Math.min(340, below ? roomBelow : rect.top - 16);
    setPosition({ width, left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
      top: below ? rect.bottom + 6 : Math.max(12, rect.top - height - 6),
      maxHeight: Math.max(80, height) });
    const root = panel.current;
    (root?.querySelector<HTMLElement>('[data-autofocus]') ?? root?.querySelector<HTMLElement>('input'))?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (trigger.current?.contains(event.target as Node) || panel.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const dismiss = (event: Event) => {
      if (panel.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [open]);

  return <div className="poster-balance-filter" data-active={active ? 'true' : undefined}>
    <button ref={trigger} type="button" className="poster-balance-filter-trigger" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined}
      aria-label={count ? `${label}: выбрано ${count}` : text ? `${label}: ${text}` : label}
      onClick={() => setOpen(!open)}>
      {label}
      {text && <span className="poster-balance-filter-value">{text}</span>}
      {count && <span className="poster-balance-filter-count">{count}</span>}
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="m2 4 4 4 4-4Z" /></svg>
    </button>
    {active && onClear && <button type="button" className="poster-balance-filter-clear" aria-label={`Очистить фильтр «${label}»`}
      onClick={onClear}>×</button>}
    {open && createPortal(<div ref={panel} id={id} className="poster-balance-filter-panel" role="dialog" aria-label={`Фильтр: ${label}`}
      style={position} onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      }} onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && !trigger.current?.contains(event.relatedTarget as Node)) setOpen(false);
      }}>
      {children(close)}
    </div>, document.body)}
  </div>;
}

function OptionList({ label, options, type, name, isSelected, onToggle, commands, searchable, focusSelected = !searchable }: {
  label: string;
  options: FilterOption[];
  type: 'checkbox' | 'radio';
  name?: string;
  isSelected: (value: string) => boolean;
  onToggle: (value: string, checked: boolean) => void;
  commands: ReactNode;
  searchable: boolean;
  focusSelected?: boolean;
}) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase('ru');
  const visible = query ? options.filter((option) => option.label.toLocaleLowerCase('ru').includes(query)) : options;
  return <>
    {commands && <div className="poster-balance-filter-commands">{commands}</div>}
    {searchable && <input className="input" type="search" aria-label={`Поиск: ${label}`} placeholder="Поиск" value={search}
      onChange={(event) => setSearch(event.target.value)} />}
    <div className="poster-balance-filter-options" role={type === 'radio' ? 'radiogroup' : 'group'} aria-label={label}>
      {visible.map((option) => <label key={option.value} data-selected={isSelected(option.value) ? 'true' : undefined}>
        <input type={type} name={name} checked={isSelected(option.value)} data-autofocus={focusSelected && isSelected(option.value) || undefined}
          onChange={(event) => onToggle(option.value, event.target.checked)} />
        <span>{option.label}</span>
      </label>)}
      {!visible.length && <p>Ничего не найдено</p>}
    </div>
  </>;
}

/** Several values at once: «Выбрать все», «Очистить», search and checkboxes. */
export function MultiChoiceFilter({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
}) {
  const selected = multiFilterValues(value);
  const choose = (values: string[]) => onChange(values.length ? JSON.stringify(values) : '');
  return <FilterDropdown label={label} summary={selected.length} active={selected.length > 0} onClear={() => choose([])}>
    {() => <OptionList label={label} options={options} type="checkbox" searchable isSelected={(item) => selected.includes(item)}
      onToggle={(item, checked) => choose(checked ? [...selected, item] : selected.filter((entry) => entry !== item))}
      commands={<>
        <button type="button" onClick={() => choose(options.map((option) => option.value))}>Выбрать все</button>
        <button type="button" onClick={() => choose([])}>Очистить</button>
      </>} />}
  </FilterDropdown>;
}

/**
 * One value, such as a document status or a warehouse. The empty «all» entry of a former select is the
 * cleared filter. A `required` filter (a register shown per warehouse) always keeps one value.
 */
export function ChoiceFilter({ label, value, options, onChange, required = false }: {
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const name = useId();
  const choices = options.filter((option) => option.value !== '');
  const selected = choices.find((option) => option.value === value);
  return <FilterDropdown label={label} summary={selected?.label} active={!required && !!selected}
    onClear={required ? undefined : () => onChange('')}>
    {(close) => <OptionList label={label} options={choices} type="radio" name={name} searchable={choices.length > 7}
      isSelected={(item) => item === value} onToggle={(item) => { onChange(item); close(); }}
      commands={required ? null : <button type="button" onClick={() => { onChange(''); close(); }}>Очистить</button>} />}
  </FilterDropdown>;
}

/** Free text, such as a comment. */
export function TextFilter({ label, value, onChange, placeholder }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const typed = value.trim();
  return <FilterDropdown label={label} summary={typed} active={!!typed} onClear={() => onChange('')}>
    {(close) => <div className="poster-balance-filter-fields">
      <input className="input" aria-label={label} placeholder={placeholder ?? label} value={value} maxLength={160}
        onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') close(); }} />
    </div>}
  </FilterDropdown>;
}

/** A sum from–to. Either bound may stay empty. */
export function RangeFilter({ label, from, to, onChange }: {
  label: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const summary = from && to ? `${from} – ${to}` : from ? `от ${from}` : to ? `до ${to}` : '';
  return <FilterDropdown label={label} summary={summary} active={!!summary} onClear={() => onChange('', '')}>
    {(close) => <fieldset className="poster-balance-filter-fields poster-balance-filter-range"
      onKeyDown={(event) => { if (event.key === 'Enter') close(); }}>
      <legend className="sr-only">{label}</legend>
      <input className="input" aria-label={`${label} от`} placeholder="От" type="number" min="0" step="any" value={from}
        onChange={(event) => onChange(event.target.value, to)} />
      <input className="input" aria-label={`${label} до`} placeholder="До" type="number" min="0" step="any" value={to}
        onChange={(event) => onChange(from, event.target.value)} />
    </fieldset>}
  </FilterDropdown>;
}

/** A condition on a field: «Содержит молоко», «Больше 100», «Пусто». Conditions in `valueless` need no value. */
export function ConditionFilter({ label, operator, value, operators, valueless, numeric = false, onChange }: {
  label: string;
  operator: string;
  value: string;
  operators: FilterOption[];
  valueless: readonly string[];
  numeric?: boolean;
  onChange: (operator: string, value: string) => void;
}) {
  const name = useId();
  const chosen = operators.find((option) => option.value === operator);
  const needsValue = !!chosen && !valueless.includes(chosen.value);
  const summary = chosen ? (needsValue && value.trim() ? `${chosen.label.toLocaleLowerCase('ru')} ${value.trim()}` : chosen.label) : '';
  return <FilterDropdown label={label} summary={summary} active={!!chosen} onClear={() => onChange('', '')}>
    {(close) => <>
      <OptionList label={`${label}, условие`} options={operators} type="radio" name={name} searchable={false} focusSelected={!needsValue}
        isSelected={(item) => item === operator}
        onToggle={(item) => {
          const keepsValue = !valueless.includes(item);
          onChange(item, keepsValue ? value : '');
          if (!keepsValue) close();
        }}
        commands={<button type="button" onClick={() => { onChange('', ''); close(); }}>Очистить</button>} />
      {needsValue && <div className="poster-balance-filter-fields poster-balance-filter-value-field">
        {/* Remounted per condition, so choosing «Содержит» puts the cursor straight into the value. */}
        <input key={operator} autoFocus className="input" data-autofocus aria-label={`${label}, значение`} placeholder={label} maxLength={160}
          inputMode={numeric ? 'decimal' : 'text'} value={value} onChange={(event) => onChange(operator, event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') close(); }} />
      </div>}
    </>}
  </FilterDropdown>;
}
