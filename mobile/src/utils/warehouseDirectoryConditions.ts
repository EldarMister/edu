/** PWA warehouse/DirectoryConditions.tsx (dev c815864f): per-field conditions of the directory registers. */

export type DirectoryFieldKind = 'text' | 'number';
export type DirectoryField<Row> = { key: string; label: string; kind: DirectoryFieldKind; read: (row: Row) => string | number | null | undefined };
export type DirectoryCondition = { op: string; value: string };

const common = [{ value: 'eq', label: 'Равно' }, { value: 'ne', label: 'Не равно' }];
const presence = [{ value: 'empty', label: 'Пусто' }, { value: 'present', label: 'Не пусто' }];
export const directoryValueless = presence.map(({ value }) => value);
export const directoryOperators: Record<DirectoryFieldKind, { value: string; label: string }[]> = {
  text: [...common, { value: 'contains', label: 'Содержит' }, { value: 'excludes', label: 'Не содержит' }, ...presence],
  number: [...common, { value: 'gt', label: 'Больше' }, { value: 'ge', label: 'Больше или равно' },
    { value: 'lt', label: 'Меньше' }, { value: 'le', label: 'Меньше или равно' }, ...presence],
};

export function directoryConditionMatches(actual: string | number | null | undefined, kind: DirectoryFieldKind, operator: string, raw: string) {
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

/** Whether a row passes every chosen condition; unknown operators are ignored, as the PWA does. */
export function directoryAccepts<Row>(row: Row, fields: DirectoryField<Row>[], conditions: Record<string, DirectoryCondition>) {
  return fields.every((field) => {
    const condition = conditions[field.key];
    const op = directoryOperators[field.kind].find((option) => option.value === condition?.op)?.value;
    return !op || directoryConditionMatches(field.read(row), field.kind, op, condition.value);
  });
}

/** PWA ConditionFilter summary: «содержит молоко», or the operator alone when it needs no value. */
export function directoryConditionSummary(kind: DirectoryFieldKind, condition: DirectoryCondition | undefined, translate = (text: string) => text) {
  const chosen = directoryOperators[kind].find((option) => option.value === condition?.op);
  if (!chosen || !condition) return '';
  const needsValue = !directoryValueless.includes(chosen.value);
  return needsValue && condition.value.trim() ? `${translate(chosen.label).toLocaleLowerCase('ru')} ${condition.value.trim()}` : translate(chosen.label);
}
