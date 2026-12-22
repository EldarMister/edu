import React from 'react';
import { ReorderableColumnMenu } from './ColumnPopover';

/** PWA ColumnButton + WarehouseColumnSettings: checkboxes, a ⠿ grip for checked columns, «Сбросить»; the first column is required. */
export function WarehouseColumnButton<Key extends string>({ columns, available, resetColumns, label, onChange, onReset }: {
  columns: Key[]; available: Key[]; resetColumns: Key[]; label: (key: Key) => string; onChange: (columns: Key[]) => void; onReset?: () => void;
}) {
  return <ReorderableColumnMenu columns={columns} available={available} defaults={resetColumns} label={label}
    onChange={(next, reset) => { onChange(next); if (reset) onReset?.(); }} />;
}

/** Saved column order/visibility restricted to what the viewer may see. */
export function visibleWarehouseColumns<Key extends string>(saved: Key[] | undefined, defaults: Key[], available = defaults) {
  if (!saved?.length) return defaults;
  const [required] = available;
  return [required, ...saved.filter((key) => key !== required && available.includes(key))];
}
