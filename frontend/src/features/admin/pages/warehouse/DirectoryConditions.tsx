import { Select } from '@/components/Select';
import { WarehouseFilters } from './WarehouseFilters';
import { usePageFilters } from './workspace-route';
import './directory-conditions.css';

export type DirectoryField<Row> = {
  key: string;
  label: string;
  kind: 'text' | 'number';
  read: (row: Row) => string | number | null | undefined;
};

const common = [
  { value: 'eq', label: 'Равно' }, { value: 'ne', label: 'Не равно' },
];
const presence = [
  { value: 'empty', label: 'Пусто' }, { value: 'present', label: 'Не пусто' },
];
const operators = {
  text: [...common, { value: 'contains', label: 'Содержит' }, { value: 'excludes', label: 'Не содержит' }, ...presence],
  number: [...common, { value: 'gt', label: 'Больше' }, { value: 'ge', label: 'Больше или равно' },
    { value: 'lt', label: 'Меньше' }, { value: 'le', label: 'Меньше или равно' }, ...presence],
};

function matches(actual: string | number | null | undefined, kind: 'text' | 'number', operator: string, raw: string) {
  const empty = actual == null || (typeof actual === 'string' && !actual.trim());
  if (operator === 'empty') return empty;
  if (operator === 'present') return !empty;
  if (!raw.trim()) return true;
  if (empty) return false;
  if (kind === 'text') {
    const value = String(actual).trim().toLocaleLowerCase('ru');
    const target = raw.trim().toLocaleLowerCase('ru');
    switch (operator) {
      case 'eq': return value === target;
      case 'ne': return value !== target;
      case 'contains': return value.includes(target);
      case 'excludes': return !value.includes(target);
      default: return true;
    }
  }
  const target = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(target) || typeof actual !== 'number') return false;
  switch (operator) {
    case 'eq': return actual === target;
    case 'ne': return actual !== target;
    case 'gt': return actual > target;
    case 'ge': return actual >= target;
    case 'lt': return actual < target;
    case 'le': return actual <= target;
    default: return true;
  }
}

export function useDirectoryConditions<Row>(view: string, fields: DirectoryField<Row>[], archive?: boolean) {
  const defaults: Record<string, string> = archive ? { archived: '' } : {};
  for (const { key } of fields) {
    defaults[key + 'Op'] = '';
    defaults[key + 'Value'] = '';
  }
  const [values, update] = usePageFilters(defaults);
  const conditions = fields.map(field => {
    const opKey = field.key + 'Op', valueKey = field.key + 'Value';
    const options = operators[field.kind];
    const op = options.find(option => option.value === values[opKey])?.value ?? '';
    return { ...field, opKey, valueKey, options, op, value: values[valueKey] };
  });
  const archived = archive && ['only', 'all'].includes(values.archived) ? values.archived : '';
  const filters = conditions.map(({ key, label, kind, opKey, valueKey, options, op, value }) => ({
    key, label, clear: op || value ? { [opKey]: '', [valueKey]: '' } : undefined,
    control: <div className="poster-movement-name-filter directory-condition">
      {op && <span className="text-sm text-text-secondary">{label}</span>}
      <Select ariaLabel={label + ', условие'} value={op} options={[{ value: '', label }, ...options]}
        onChange={next => update({ [opKey]: next, ...(!next || next === 'empty' || next === 'present' ? { [valueKey]: '' } : {}) })} />
      {op && op !== 'empty' && op !== 'present' &&
        <input className="input" aria-label={label + ', значение'} placeholder={label}
          inputMode={kind === 'number' ? 'decimal' : 'text'} value={value}
          onChange={event => update({ [valueKey]: event.target.value })} />}
    </div>,
  }));
  if (archive) filters.push({
    key: 'archived', label: 'Архив', clear: archived ? { archived: '' } : undefined,
    control: <Select ariaLabel="Архив поставщиков" value={archived}
      options={[{ value: '', label: 'Действующие' }, { value: 'only', label: 'В архиве' }, { value: 'all', label: 'Все поставщики' }]}
      onChange={next => update({ archived: next })} />,
  });
  return {
    archived, active: Boolean(archived || conditions.some(({ op }) => op)),
    activeKeys: conditions.filter(({ op }) => op).map(({ key }) => key),
    accepts: (row: Row) => conditions.every(field => !field.op || matches(field.read(row), field.kind, field.op, field.value)),
    controls: <WarehouseFilters view={view} filters={filters} onClear={update} />,
  };
}
