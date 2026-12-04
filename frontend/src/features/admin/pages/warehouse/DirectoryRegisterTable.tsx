import { Children, cloneElement, Fragment, isValidElement, useState, type ReactElement, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { ColumnButton } from '../../components/ColumnControl';
import { IconExport } from '../../components/icons';
import { ToolButton } from '../../components/ToolButton';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { downloadWarehouseWorkbook } from './stock-documents-api';

type View = 'suppliers' | 'locations' | 'packages';
type Field = { key: string; label: string; extra?: boolean; cost?: boolean };
const number: Field = { key: 'number', label: '#', extra: true };
const name: Field = { key: 'name', label: 'Название' };
const address: Field = { key: 'address', label: 'Адрес' };
const fields: Record<View, Field[]> = {
  suppliers: [number, { ...name, label: 'Имя' }, { key: 'phone', label: 'Телефон' }, address,
    { key: 'registration', label: 'ЕГРПОУ', extra: true }, { key: 'taxId', label: 'Номер налогоплательщика', extra: true },
    { key: 'comment', label: 'Комментарий' }, { key: 'count', label: 'Количество поставок' },
    { key: 'gross', label: 'Сумма поставок', cost: true }, { key: 'net', label: 'Сумма поставок без НДС', extra: true, cost: true },
    { key: 'debt', label: 'Сумма задолженности', cost: true }],
  locations: [{ ...number, extra: false }, name, address, { key: 'gross', label: 'Сумма', cost: true },
    { key: 'net', label: 'Сумма без НДС', cost: true, extra: true }],
  packages: [number, name, { key: 'unit', label: 'Ед. измерения' }, { key: 'quantity', label: 'Количество' }],
};
const titles: Record<View, string> = { suppliers: 'Поставщики', locations: 'Склады', packages: 'Фасовки' };
type CellProps = { children?: ReactNode; colSpan?: number; className?: string; scope?: string };
type Element = ReactElement<CellProps>;

function elements(children: ReactNode): Element[] {
  return Children.toArray(children).flatMap((child) => !isValidElement<CellProps>(child) ? [] :
    child.type === Fragment ? elements(child.props.children) : [child]);
}

/** Project existing cells, including sort buttons and row actions, onto the user's chosen columns. */
function directoryTable(table: Element, fields: Field[], selected: Field[], extra: (key: string, index: number) => ReactNode) {
  const existing = fields.filter((field) => !field.extra).map((field) => field.key);
  function project(row: Element, group: 'head' | 'body' | 'foot' | 'width', index: number) {
    const cells = elements(row.props.children);
    if (group === 'body' && cells.length === 1 && (cells[0].props.colSpan ?? 1) > 1)
      return cloneElement(row, {}, cloneElement(cells[0], { colSpan: selected.length + 1 }));
    const slots = cells.flatMap((cell) => [cell, ...Array<Element | null>((cell.props.colSpan ?? 1) - 1).fill(null)]);
    const trailing = slots[existing.length];
    const projected = selected.map(({key, label, cost}) => {
      const position = existing.indexOf(key);
      const cell = position < 0 ? null : slots[position];
      if (group === 'width') return cell ? cloneElement(cell, {key}) : <col key={key}/>;
      if (group === 'head') return cell ? cloneElement(cell, {key}, typeof cell.props.children === 'string' ? label : cell.props.children)
        : <th scope="col" key={key} className={cost ? 'text-right' : undefined}>{label}</th>;
      if (group === 'foot' && (cells[0]?.props.colSpan ?? 1) > 1) {
        const labelPosition = selected.findIndex(f => !f.cost && f.key !== 'count');
        if (selected[labelPosition]?.key === key) return cloneElement(cells[0], {key, colSpan: 1});
        if (position >= 0 && position < cells[0].props.colSpan!) return <td key={key}/>;
      }
      if (cell) return cloneElement(cell, {key, colSpan: 1});
      return <td key={key} className={cost ? 'text-right tabular-nums' : undefined}>{extra(key, group === 'foot' ? -1 : index)}</td>;
    });
    return cloneElement(row, {}, [...projected, trailing && cloneElement(trailing, {key: 'actions'})]);
  }
  return cloneElement(table, {}, elements(table.props.children).map(section => {
    if (section.type === 'colgroup') return project(section, 'width', -1);
    const group = section.type === 'thead' ? 'head' : section.type === 'tfoot' ? 'foot' : 'body';
    return cloneElement(section, {}, elements(section.props.children).map((row, index) => project(row, group, index)));
  }));
}

export function DirectoryRegisterTable({view, ids, extra, children}: {
  view: View; ids: string[]; extra: (key: string, index: number) => ReactNode; children: Element;
}) {
  const {can} = usePermissions();
  const available = fields[view].filter(field => !field.cost || can('actions.warehouseCosts'));
  const defaults = available.filter(field => !field.extra).map(field => field.key);
  const [preference, save] = useColumnPreference('warehouse-directory-' + view);
  const selected = available.filter(field => (preference ? preference.split(',') : defaults).includes(field.key));
  const [draft, setDraft] = useState<string[] | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  async function exportFile() {
    setExporting(true); setError('');
    try {
      const response = await api.post<Blob>(`/admin/warehouse/directories/${view}/export.xlsx`, { ids, columns: selected.map(f => f.key) }, { responseType: 'blob' });
      downloadWarehouseWorkbook(response.data, titles[view] + '.xlsx');
    } catch (e) { setError(apiError(e)); }
    finally { setExporting(false); }
  }
  const table = children.type === 'table' ? children : elements(children.props.children).find(child => child.type === 'table');
  const displayed = table && directoryTable(table, available, selected, extra);
  return <>
    <WorkspaceHeaderActions>
      <ColumnButton expanded={!!draft} onClick={() => setDraft(selected.map(field => field.key))}/>
      {can('actions.exportReports') && <ToolButton icon={<IconExport aria-hidden="true"/>} label="Экспорт"
        onClick={() => void exportFile()} disabled={exporting || !ids.length}/>}
    </WorkspaceHeaderActions>
    {draft && <Modal open title="Столбцы" onClose={() => setDraft(null)} footer={<div className="flex w-full justify-between gap-3">
      <button type="button" className="btn-secondary btn-md" onClick={() => setDraft(defaults)}>Сбросить по умолчанию</button>
      <button type="button" className="btn-primary btn-md" onClick={() => {
        const keys = available.filter(field => draft.includes(field.key)).map(field => field.key).join(',');
        save(keys === defaults.join(',') ? '' : keys || 'none'); setDraft(null);
      }}>Применить</button></div>}>
      {available.map(field => <label key={field.key} className="flex items-center gap-3 py-1.5 text-sm">
        <input type="checkbox" checked={draft.includes(field.key)} onChange={event => setDraft(event.target.checked
          ? [...draft, field.key] : draft.filter(key => key !== field.key))}/>{field.label}</label>)}
    </Modal>}
    {error && <p role="alert" className="py-2 text-sm text-danger">{error}</p>}
    {children.type === 'table' ? displayed : cloneElement(children, {}, displayed)}
  </>;
}
