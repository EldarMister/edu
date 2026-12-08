import { ChoiceFilter, ConditionFilter } from '../../components/FilterDropdown';
import { usePageFilters } from './workspace-route';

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
const valueless = presence.map(({ value }) => value);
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

export function useDirectoryConditions<Row>(fields: DirectoryField<Row>[], archive?: boolean) {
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
  const controls = <>
    {conditions.map(({ key, label, kind, opKey, valueKey, options, op, value }) => <ConditionFilter key={key} label={label}
      operator={op} value={value} operators={options} valueless={valueless} numeric={kind === 'number'}
      onChange={(nextOp, nextValue) => update({ [opKey]: nextOp, [valueKey]: nextValue })} />)}
    {archive && <ChoiceFilter label="Архив" value={archived} onChange={(next) => update({ archived: next })}
      options={[{ value: 'only', label: 'В архиве' }, { value: 'all', label: 'Все поставщики' }]} />}
  </>;
  return {
    archived, active: Boolean(archived || conditions.some(({ op }) => op)),
    activeKeys: conditions.filter(({ op }) => op).map(({ key }) => key),
    accepts: (row: Row) => conditions.every(field => !field.op || matches(field.read(row), field.kind, field.op, field.value)),
    controls,
  };
}
