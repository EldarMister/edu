import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '../WorkspaceHeader';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { IconEllipsis } from '../../components/icons';
import { RowIconButton } from '../../components/RowIconButton';
import { DirectoryRegisterTable } from './DirectoryRegisterTable';
import { useDirectoryConditions as usePackageConditions } from './DirectoryConditions';
import { createPortal } from 'react-dom';
import { usePageFilter, useEditorRoute } from './workspace-route';
import { EditorPage, useEditorDirty } from './EditorPage';
import { Modal } from '@/components/Modal';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { Select } from '@/components/Select';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useSuppliers, useSupplierMutations, useSupplierSettlements, useWarehouseLocationValuation, type Supplier } from './settings-api';
import { useWarehouseLocationMutations, type WarehouseLocations, type WarehouseLocation } from './api';
import { usePackages, usePackageMutations, type PackageUnit } from './extended-api';
import { UNIT_OPTIONS, unitLabel, type UnitCode } from './units';
import './location-directory.css';
import { DocumentField, DocumentFooter, QueryState } from './WarehouseUi';
import { balanceMoney } from './balance-format';
import { SupplierForm } from './SupplierForm';
import { useDirectoryConditions, type DirectoryField } from './DirectoryConditions';

function DirectoryNameHeader({ ascending, onToggle, children = 'Название' }: {
  ascending: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return <th aria-sort={ascending ? 'ascending' : 'descending'}>
    <button type="button" className="inline-flex items-center gap-2 text-left" onClick={onToggle}
      aria-label={`Сортировать по названию: ${ascending ? 'от Я до А' : 'от А до Я'}`}>
      {children}<span aria-hidden="true">{ascending ? '↑' : '↓'}</span>
    </button>
  </th>;
}

function DirectoryActions({
  onEdit,
  onArchive,
  pending,
  label,
}: {
  onEdit: () => void;
  onArchive?: () => void;
  pending?: boolean;
  label: string;
}) {
  const menuId = useId();
  const permissions = usePermissions();
  const editable = permissions.canEditSection('warehouse') && permissions.canAction('warehouseSettings');
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!position) return;
    popup.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const close = () => setPosition(null);
    const outside = (event: MouseEvent) => {
      if (!trigger.current?.contains(event.target as Node) && !popup.current?.contains(event.target as Node))
        close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [position]);
  return (
    <div className="poster-row-actions justify-end">
      {editable ? <RowIconButton icon="edit" label={`Редактировать: ${label}`} onClick={onEdit} />
        : <button type="button" aria-label={`Открыть: ${label}`} onClick={onEdit}>Открыть</button>}
      {editable && onArchive && (
        <>
          <button
            type="button"
            ref={trigger}
            className="row-action-icon"
            aria-label={`Другие действия: ${label}`}
            aria-haspopup="menu"
            aria-expanded={!!position}
            aria-controls={position ? menuId : undefined}
            onClick={() => {
              const rect = trigger.current?.getBoundingClientRect();
              if (!rect || position) {
                setPosition(null);
                return;
              }
              setPosition({
                top: rect.bottom + 52 > window.innerHeight ? Math.max(8, rect.top - 48) : rect.bottom + 4,
                left: Math.max(8, Math.min(window.innerWidth - 168, rect.right - 160)),
              });
            }}
          >
            <IconEllipsis className="h-4 w-4" aria-hidden="true" />
          </button>
          {position &&
            createPortal(
              <div
                ref={popup}
                id={menuId}
                role="menu"
                aria-label={`Действия: ${label}`}
                style={position}
                className="fixed z-[70] w-40 border border-border bg-white p-1 text-sm shadow-md"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="w-full px-3 py-2 text-left text-text-primary hover:bg-background"
                  disabled={pending}
                  onClick={() => {
                    setPosition(null);
                    onArchive();
                  }}
                >
                  В архив
                </button>
              </div>,
              document.body,
            )}
        </>
      )}
    </div>
  );
}
function MissingDirectoryItem({
  children,
  onClose,
  title,
}: {
  children: ReactNode;
  onClose: () => void;
  title: string;
}) {
  return (
    <EditorPage title={title} onClose={onClose}>
      {children}
    </EditorPage>
  );
}

export function SuppliersPage() {
  const permissions = usePermissions();
  const editable = permissions.canEditSection('warehouse') && permissions.canAction('warehouseSettings');
  const canReadCosts = permissions.canAction('warehouseCosts');
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const settlement = useSupplierSettlements(canReadCosts);
  const totals = new Map(settlement.data?.map((row) => [row.supplierId, row]));
  const fields: DirectoryField<Supplier>[] = [
    { key: 'supplierName', label: 'Имя', kind: 'text', read: row => row.name },
    { key: 'phone', label: 'Телефон', kind: 'text', read: row => row.phone },
    { key: 'address', label: 'Адрес', kind: 'text', read: row => row.address },
    { key: 'taxId', label: 'ИНН', kind: 'text', read: row => row.taxId },
    { key: 'note', label: 'Комментарий', kind: 'text', read: row => row.note },
    { key: 'purchaseCount', label: 'Количество поставок', kind: 'number', read: row => row.purchaseCount },
  ];
  if (canReadCosts) fields.push(
    { key: 'total', label: 'Сумма поставок', kind: 'number', read: row => totals.get(row.id)?.purchaseTotal },
    { key: 'net', label: 'Сумма поставок без НДС', kind: 'number', read: row => totals.get(row.id)?.purchaseTotalWithoutTax },
    { key: 'debt', label: 'Сумма задолженности', kind: 'number', read: row => {
      const amount = totals.get(row.id);
      return amount?.missingSettlementCount ? null : amount?.knownDebt;
    } },
  );
  const conditions = useDirectoryConditions('suppliers', fields, true);
  const [archiveTarget, setArchiveTarget] = useState<Supplier>();
  const needsAmounts = conditions.activeKeys.some(key => ['total', 'net', 'debt'].includes(key));
  const q = useSuppliers(true, !!conditions.archived || !!editor?.id);
  const mutations = useSupplierMutations();
  const [search, setSearch] = usePageFilter('search');
  const [sort, setSort] = usePageFilter('sort', 'asc');
  const [error, setError] = useState('');
  const rows = (q.data ?? []).filter((s) =>
    (conditions.archived !== 'only' || !s.isActive) && conditions.accepts(s) &&
    `${s.name} ${s.phone ?? ''} ${s.address ?? ''} ${s.note ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ).sort((a, b) => a.name.localeCompare(b.name, 'ru') * (sort === 'desc' ? -1 : 1));
  async function archive(supplier: Supplier) {
    if (mutations.archive.isPending) return;
    setError('');
    try {
      await mutations.archive.mutateAsync(supplier.id);
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setArchiveTarget(undefined);
    }
  }
  const supplier = editor?.type === 'supplier' && editor.id ? q.data?.find((item) => item.id === editor.id) : undefined;
  if (editor?.type === 'supplier') {
    if (editor.id && !supplier) return <EditorPage title="Поставщик" onClose={closeEditor}>
      <QueryState pending={q.isPending} error={q.error}><p>Поставщик не найден.</p></QueryState>
    </EditorPage>;
    return <SupplierForm key={editor.id ?? 'new'} page supplier={supplier} onClose={closeEditor} />;
  }
  const footer = rows.reduce((sum, supplier) => {
    const amounts = totals.get(supplier.id);
    return {
      purchaseCount: sum.purchaseCount + (supplier.purchaseCount ?? 0),
      purchaseTotal: sum.purchaseTotal + (amounts?.purchaseTotal ?? 0),
      knownDebt: sum.knownDebt + (amounts?.knownDebt ?? 0),
      missingSettlementCount: sum.missingSettlementCount + (amounts?.missingSettlementCount ?? 0),
    };
  }, { purchaseCount: 0, purchaseTotal: 0, knownDebt: 0, missingSettlementCount: 0 });
  return (
    <div className="poster-directory-surface">
      <WorkspaceHeaderCount count={rows.length} />
      {editable && <WorkspaceHeaderActions>
        <button type="button" className="btn-primary btn-md" onClick={() => openEditor({ type: 'supplier' })}>Добавить</button>
      </WorkspaceHeaderActions>}
      <div className="poster-toolbar">
        {conditions.controls}
        <WorkspaceSearch value={search} onChange={setSearch} label="Поиск поставщика" placeholder="Быстрый поиск" />
      </div>
      {error && (
        <p role="alert" className="py-3 text-danger">
          {error}
        </p>
      )}
      {canReadCosts && settlement.isError && <p role="alert" className="py-3 text-danger">Не удалось загрузить взаиморасчёты. <button type="button" className="text-primary" onClick={() => void settlement.refetch()}>Повторить</button></p>}
      <QueryState pending={q.isPending || (needsAmounts && settlement.isPending)} error={q.error || (needsAmounts && settlement.error)}>
        <div className="relative overflow-x-auto">
          <table className={`poster-table poster-directory-table poster-directory-table--suppliers w-full ${canReadCosts ? 'min-w-[1030px]' : 'min-w-[870px]'}`}>
        <DirectoryRegisterTable view="suppliers" ids={rows.map(row => row.id)} extra={(key, i) => {
          const row = rows[i];
          if (key === 'net') {
            const net = (id: string) => totals.get(id)?.purchaseTotalWithoutTax ?? null;
            if (row) {
              const amount = net(row.id);
              return amount == null ? '—' : balanceMoney(amount);
            }
            const values = rows.map(item => net(item.id));
            return values.every((v): v is number => v != null) ? balanceMoney(values.reduce((a, b) => a + b, 0)) : '—';
          }
          if (!row) return null;
          return (key === 'number' ? row.number : key === 'registration' ? row.registrationCode : row.taxId) ?? '—';
        }}>
            <thead>
              <tr>
                <DirectoryNameHeader ascending={sort !== 'desc'} onToggle={() => setSort(sort === 'desc' ? 'asc' : 'desc')}>Имя</DirectoryNameHeader>
                <th>Телефон</th>
                <th>Адрес</th>
                <th>Комментарий</th>
                <th className="text-right">Количество поставок</th>
                {canReadCosts && <><th className="text-right">Сумма поставок</th><th className="text-right">Сумма задолженности</th></>}
                <th><span className="sr-only">Действия</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((supplier) => {
                const result = totals.get(supplier.id);
                return (
                <tr key={supplier.id}>
                  <td>
                    <button
                      type="button"
                      className="block max-w-full truncate text-left text-primary"
                      title={supplier.name}
                      onClick={() => openEditor({ type: 'supplier', id: supplier.id })}
                    >
                      {supplier.name}
                    </button>
                    {!supplier.isActive && <span className="text-xs text-text-muted">В архиве</span>}
                  </td>
                  <td><span className="block truncate" title={supplier.phone || undefined}>{supplier.phone || '—'}</span></td>
                  <td><span className="block truncate" title={supplier.address || undefined}>{supplier.address || '—'}</span></td>
                  <td><span className="block truncate" title={supplier.note || undefined}>{supplier.note || '—'}</span></td>
                  <td className="text-right tabular-nums">{supplier.purchaseCount ?? '—'}</td>
                  {canReadCosts && <>
                    <td className="text-right tabular-nums">{result ? balanceMoney(result.purchaseTotal) : '—'}</td>
                    <td className="text-right tabular-nums">
                      {result ? balanceMoney(result.knownDebt) : '—'}
                      {!!result?.missingSettlementCount && <span className="block text-xs text-text-muted">По сверенным. Требуют сверки: {result.missingSettlementCount}</span>}
                    </td>
                  </>}
                  <td>
                    <DirectoryActions
                      label={supplier.name}
                      onEdit={() => openEditor({ type: 'supplier', id: supplier.id })}
                      onArchive={supplier.isActive ? () => setArchiveTarget(supplier) : undefined}
                      pending={mutations.archive.isPending}
                    />
                  </td>
                </tr>
                );
              })}
              {!rows.length && (
                <tr>
                  <td colSpan={canReadCosts ? 8 : 6} className="poster-directory-empty text-center text-text-muted">
                    {search || conditions.active ? 'Поставщики не найдены' : 'Здесь будут ваши поставщики'}
                  </td>
                </tr>
              )}
            </tbody>
            {!!rows.length && <tfoot><tr>
              <td colSpan={4} className="font-medium">Итого</td>
              <td className="text-right tabular-nums">{rows.every((supplier) => supplier.purchaseCount != null) ? footer.purchaseCount : '—'}</td>
              {canReadCosts && <>
                <td className="text-right tabular-nums">{settlement.data ? balanceMoney(footer.purchaseTotal) : '—'}</td>
                <td className="text-right tabular-nums">
                  {settlement.data ? balanceMoney(footer.knownDebt) : '—'}
                  {!!footer.missingSettlementCount && <span className="block text-xs text-text-muted">По сверенным. Требуют сверки: {footer.missingSettlementCount}</span>}
                </td>
              </>}
              <td />
            </tr></tfoot>}
        </DirectoryRegisterTable>
          </table>
        </div>
      </QueryState>
      {archiveTarget && <Modal open title="Архивировать поставщика?" manageFocus
        onClose={() => { if (!mutations.archive.isPending) setArchiveTarget(undefined); }}
        footer={<div className="flex justify-end gap-2">
          <button className="btn-secondary btn-md" type="button" disabled={mutations.archive.isPending}
            onClick={() => setArchiveTarget(undefined)}>Отмена</button>
          <button className="btn-primary btn-md" type="button" disabled={mutations.archive.isPending}
            onClick={() => void archive(archiveTarget)}>В архив</button>
        </div>}>
        <p>Поставщик «{archiveTarget.name}» будет перемещён в архив. История поставок сохранится.</p>
      </Modal>}
    </div>
  );
}
export function LocationsPage({ data }: { data: WarehouseLocations }) {
  const permissions = usePermissions();
  const editable = permissions.canEditSection('warehouse') && permissions.canAction('warehouseSettings');
  const canReadCosts = permissions.canAction('warehouseCosts');
  const valuation = useWarehouseLocationValuation(canReadCosts);
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const [search, setSearch] = usePageFilter('search');
  const [sort, setSort] = usePageFilter('sort', 'numberAsc');
  const [error, setError] = useState('');
  const { setRoute } = useWarehouseLocationMutations();
  const valuationByWarehouse = new Map(valuation.data?.map((row) => [row.warehouseId, row]));
  const hasInputVat = valuation.data?.some(row => row.inputVatKnown !== undefined) ?? false;
  const fields: DirectoryField<WarehouseLocation>[] = [
    { key: 'locationNumber', label: '#', kind: 'number', read: row => row.number },
    { key: 'locationName', label: 'Название', kind: 'text', read: row => row.name },
    { key: 'address', label: 'Адрес', kind: 'text', read: row => row.address },
  ];
  if (canReadCosts) fields.push({ key: 'locationTotal', label: 'Сумма', kind: 'number', read: row => {
    const value = valuationByWarehouse.get(row.id);
    return hasInputVat ? value?.stockValueWithVat : value?.unknownCount ? null : value?.stockValue;
  } });
  if (canReadCosts && hasInputVat) fields.push({
    key: 'locationNet', label: 'Сумма без НДС', kind: 'number', read: row => valuationByWarehouse.get(row.id)?.stockValueWithoutVat,
  });
  const conditions = useDirectoryConditions('locations', fields);
  const sortByName = sort === 'asc' || sort === 'desc';
  const descending = sort === 'desc' || sort === 'numberDesc';
  const term = search.trim().toLocaleLowerCase('ru');
  const rows = data.locations.filter(item => conditions.accepts(item) &&
    `${item.name} ${item.address ?? ''}`.toLocaleLowerCase('ru').includes(term),
  ).sort((a, b) => {
    const order = sortByName ? a.name.localeCompare(b.name, 'ru') : (a.number ?? Infinity) - (b.number ?? Infinity);
    return descending ? -order : order;
  });
  const visibleValuations = rows.flatMap(({ id }) => {
    const row = valuationByWarehouse.get(id);
    return row ? [row] : [];
  });
  const stockValue = visibleValuations.reduce((value, row) =>
    value + (hasInputVat ? row.knownStockValueWithVat ?? 0 : row.stockValue), 0);
  const incompleteVat = visibleValuations.filter(row => row.inputVatKnown === false).length;
  const unknownCount = visibleValuations.reduce((count, row) => count + row.unknownCount, 0);
  async function assign(stationId: string, warehouseId: string) {
    try {
      await setRoute.mutateAsync({ stationId, warehouseId: warehouseId || null });
    } catch (failure) {
      setError(apiError(failure));
    }
  }
  const location = editor?.type === 'location' && editor.id ? data.locations.find((item) => item.id === editor.id) : undefined;
  if (editor?.type === 'location') {
    if (editor.id && !location) return <MissingDirectoryItem title="Склад" onClose={closeEditor}>Склад не найден.</MissingDirectoryItem>;
    return <LocationForm key={editor.id ?? 'new'} location={location} onClose={closeEditor} />;
  }
  return (
    <div className="poster-directory-surface">
      <WorkspaceHeaderCount count={rows.length} />
      {editable && <WorkspaceHeaderActions>
        <button type="button" className="btn-primary btn-md" onClick={() => openEditor({ type: 'location' })}>Добавить</button>
      </WorkspaceHeaderActions>}
      <div className="poster-toolbar">
        {conditions.controls}
        <WorkspaceSearch label="Поиск склада" value={search} onChange={setSearch} placeholder="Быстрый поиск" />
      </div>
      {canReadCosts && valuation.isError && <p role="alert" className="px-4 py-3 text-danger">Не удалось загрузить стоимость остатков. <button type="button" className="text-primary" onClick={() => void valuation.refetch()}>Повторить</button></p>}
      <div className="relative overflow-x-auto">
      <table className={`poster-table poster-directory-table poster-directory-table--locations w-full ${canReadCosts ? 'min-w-[740px]' : 'min-w-[580px]'}`}>
      <DirectoryRegisterTable view="locations" ids={rows.map(row => row.id)} extra={(key, i) => {
        if (key !== 'net') return null;
        const net = (id: string) => {
          const v = valuationByWarehouse.get(id);
          if (v && 'stockValueWithoutVat' in v) return typeof v.stockValueWithoutVat === 'number' ? v.stockValueWithoutVat : null;
          return v && !v.unknownCount ? v.stockValue : null;
        };
        if (i >= 0) {
          const amount = net(rows[i].id);
          return amount == null ? '—' : balanceMoney(amount);
        }
        const values = rows.map(row => net(row.id));
        return values.every((v): v is number => v != null) ? balanceMoney(values.reduce((a, b) => a + b, 0)) : '—';
      }}>
        <colgroup><col style={{ width: 68 }} /><col style={{ width: '34%' }} /><col />
          {canReadCosts && <col style={{ width: 180 }} />}<col style={{ width: 96 }} /></colgroup>
        <thead>
          <tr>
            <th className="w-16" aria-sort={sortByName ? 'none' : descending ? 'descending' : 'ascending'}>
              <button type="button" aria-label="Сортировать по номеру склада" onClick={() => setSort(!sortByName && !descending ? 'numberDesc' : 'numberAsc')}>
                # {!sortByName && <span aria-hidden="true">{descending ? '↓' : '↑'}</span>}
              </button>
            </th>
            <th aria-sort={sortByName ? descending ? 'descending' : 'ascending' : 'none'}>
              <button type="button" onClick={() => setSort(sort === 'asc' ? 'desc' : 'asc')}>
                Название {sortByName && <span aria-hidden="true">{descending ? '↓' : '↑'}</span>}
              </button>
            </th>
            <th>Адрес</th>
            {canReadCosts && <th className="text-right" title="Сумма остатков">Сумма</th>}
            <th><span className="sr-only">Действия</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((location) => {
            const value = valuationByWarehouse.get(location.id);
            return (
            <tr key={location.id}>
              <td>{location.number ?? '—'}</td>
              <td>
                <button
                  type="button"
                  className="max-w-full truncate text-left text-primary"
                  title={location.name}
                  onClick={() => openEditor({ type: 'location', id: location.id })}
                >
                  {location.name}
                </button>
                {location.isDefault && <span className="ml-2 text-xs text-text-muted">По умолчанию</span>}
              </td>
              <td><span className="block truncate" title={location.address || undefined}>{location.address || '—'}</span></td>
              {canReadCosts && <td className="text-right tabular-nums">
                {value ? balanceMoney(hasInputVat ? value.knownStockValueWithVat ?? 0 : value.stockValue) : '—'}
                {value?.inputVatKnown === false && <span className="block text-xs text-text-muted">По сверенным остаткам</span>}
                {!!value?.unknownCount && <span className="block text-xs text-text-muted">Без оценки: {value.unknownCount}</span>}
              </td>}
              <td>
                <DirectoryActions
                  label={location.name}
                  onEdit={() => openEditor({ type: 'location', id: location.id })}
                />
              </td>
            </tr>
            );
          })}
          {!rows.length && (
            <tr>
              <td colSpan={canReadCosts ? 5 : 4} className="poster-directory-empty text-center text-text-muted">
                Склады не найдены
              </td>
            </tr>
          )}
        </tbody>
        {canReadCosts && !!rows.length && <tfoot><tr>
          <td colSpan={3} className="font-medium">{unknownCount || incompleteVat ? 'Известная стоимость' : 'Итого'}</td>
          <td className="text-right tabular-nums">
            {visibleValuations.length === rows.length ? balanceMoney(stockValue) : '—'}
            {!!unknownCount && <span className="block text-xs text-text-muted">Без оценки: {unknownCount}</span>}
          </td>
          <td />
        </tr></tfoot>}
      </DirectoryRegisterTable>
      </table>
      </div>
      <details className="poster-advanced mt-6">
        <summary>Склады для цехов</summary>
        <div className="poster-form poster-form--directory space-y-4 pt-5">
          {data.stationRoutes.map((station) => (
            <DocumentField key={station.stationId} label={station.stationName}>
              <Select
                ariaLabel={`Склад станции ${station.stationName}`}
                className="h-10 w-full"
                value={station.warehouseId ?? ''}
                disabled={!editable || setRoute.isPending}
                onChange={(value) => void assign(station.stationId, value)}
                options={[
                  { value: '', label: 'Склад по умолчанию' },
                  ...data.locations.map((location) => ({ value: location.id, label: location.name })),
                ]}
              />
            </DocumentField>
          ))}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
function LocationForm({ location, onClose }: { location?: WarehouseLocation; onClose: () => void }) {
  const permissions = usePermissions();
  const editable = permissions.canEditSection('warehouse') && permissions.canAction('warehouseSettings');
  const formId = useId();
  const [name, setName] = useState(location?.name ?? '');
  const [address, setAddress] = useState(location?.address ?? '');
  const dirty = editable && (name !== (location?.name ?? '') || address !== (location?.address ?? ''));
  const { markSaved } = useEditorDirty(dirty);
  const [error, setError] = useState('');
  const { save } = useWarehouseLocationMutations();
  function close() {
    if (save.isPending || dirty && !confirm('Закрыть форму и отменить изменения?')) return;
    markSaved();
    onClose();
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editable || save.isPending || !name.trim()) return;
    try {
      await save.mutateAsync({ id: location?.id, name: name.trim(), address });
      markSaved();
      onClose();
    } catch (err) {
      setError(apiError(err));
    }
  }
  return (
    <EditorPage
      onClose={close}
      title={location ? editable ? 'Редактирование склада' : 'Склад' : 'Новый склад'}
      footer={editable && <div className="flex flex-wrap gap-2">
        <button type="submit" form={formId} className="btn-primary btn-md" disabled={save.isPending || !name.trim()}>Сохранить</button>
        <button type="button" className="btn-secondary btn-md" onClick={close} disabled={save.isPending}>Отмена</button>
      </div>}
    >
      <form id={formId} className="location-form poster-form poster-form--directory poster-document--modern" onSubmit={submit}>
        <fieldset disabled={!editable || save.isPending} className="min-w-0">
        <div className="poster-document-panel">
        <DocumentField label="Название">
          <input className="input w-full" required autoFocus={editable} value={name} onChange={(e) => setName(e.target.value)} />
        </DocumentField>
        <DocumentField label="Адрес">
          <textarea
            className="input h-16 w-full py-2"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </DocumentField>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        </div>
        </fieldset>
      </form>
    </EditorPage>
  );
}

export function PackagesPage() {
  const editable = usePermissions().can('actions.warehouseSettings');
  const q = usePackages();
  const mutations = usePackageMutations();
  const [search, setSearch] = usePageFilter('search');
  const [unit, setUnit] = usePageFilter('unit');
  const conditions = usePackageConditions<PackageUnit>('packages', [
    { key: 'packageNumber', label: '#', kind: 'number', read: row => row.number },
    { key: 'packageName', label: 'Название', kind: 'text', read: row => row.name },
  ]);
  const filtered = Boolean(search || unit || conditions.active);
  const [sort, setSort] = usePageFilter('sort', 'asc');
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const [error, setError] = useState('');
  const rows = (q.data ?? []).filter(
    (item) =>
      conditions.accepts(item) && (!unit || item.unit === unit) && item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ).sort((a, b) => a.name.localeCompare(b.name, 'ru') * (sort === 'desc' ? -1 : 1));
  async function archive(item: PackageUnit) {
    if (!confirm(`Архивировать фасовку «${item.name}»? Сохранённые поставки не изменятся.`)) return;
    try {
      await mutations.archive.mutateAsync(item.id);
    } catch (failure) {
      setError(apiError(failure));
    }
  }
  if (editor?.type === 'package') {
    const item = q.data?.find((row) => row.id === editor.id);
    if (editor.id && !item)
      return (
        <MissingDirectoryItem onClose={closeEditor} title="Фасовка недоступна">
          <QueryState pending={q.isPending} error={q.error}>
            <p className="text-sm text-text-secondary">
              Фасовка не найдена или находится в архиве. Вернитесь к списку фасовок.
            </p>
          </QueryState>
        </MissingDirectoryItem>
      );
    return <PackageForm key={editor.id ?? 'new'} item={item} onClose={closeEditor} />;
  }
  return (
    <div className="poster-directory-surface">
      <WorkspaceHeaderCount count={rows.length} />
      {editable && <WorkspaceHeaderActions>
        <button type="button" className="btn-primary btn-md" onClick={() => openEditor({ type: 'package' })}>Добавить</button>
      </WorkspaceHeaderActions>}
      <div className="poster-toolbar">
        {conditions.controls}
        <Select ariaLabel="Единица фасовки" className="poster-filter w-44" value={unit}
          onChange={setUnit} options={[{ value: '', label: 'Ед. измерения' }, ...UNIT_OPTIONS]} />
        <WorkspaceSearch label="Поиск фасовок" value={search} onChange={setSearch} placeholder="Быстрый поиск" />
      </div>
      {error && (
        <p role="alert" className="py-3 text-danger">
          {error}
        </p>
      )}
      <QueryState pending={q.isPending} error={q.error}>
        <div className="relative overflow-x-auto">
        <table className="poster-table poster-directory-table poster-directory-table--packages w-full min-w-[540px]">
        <DirectoryRegisterTable view="packages" ids={rows.map(row => row.id)} extra={(key, i) => key === 'number' ? rows[i]?.number ?? '—' : null}>
          <colgroup><col style={{ width: '34%' }} /><col style={{ width: '28%' }} /><col /><col style={{ width: 110 }} /></colgroup>
          <thead>
            <tr>
              <DirectoryNameHeader ascending={sort !== 'desc'} onToggle={() => setSort(sort === 'desc' ? 'asc' : 'desc')} />
              <th>Ед. измерения</th>
              <th>Количество</th>
              <th><span className="sr-only">Действия</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.id}>
                <td>
                  <button
                    type="button"
                    className="block max-w-full truncate text-left text-primary"
                    title={item.name}
                    onClick={() => openEditor({ type: 'package', id: item.id })}
                  >
                    {item.name}
                  </button>
                </td>
                <td>{unitLabel(item.unit)}</td>
                <td className="tabular-nums">{Number(item.quantity).toLocaleString('ru-RU', { maximumFractionDigits: 6 })}</td>
                <td>
                  <DirectoryActions
                    label={item.name}
                    onEdit={() => openEditor({ type: 'package', id: item.id })}
                    onArchive={() => void archive(item)}
                    pending={mutations.archive.isPending}
                  />
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={4} className="poster-directory-empty text-center">
                  <p className="font-semibold">
                    {filtered ? 'Фасовки не найдены' : 'Здесь будут ваши фасовки'}
                  </p>
                  {!filtered && (
                    <p className="mt-2 text-sm text-text-muted">
                      Фасовки позволяют оформлять поставки упаковками — например, коробками по 12 штук.
                    </p>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </DirectoryRegisterTable>
        </table>
        </div>
      </QueryState>
    </div>
  );
}
function PackageForm({ item, onClose }: { item?: PackageUnit; onClose: () => void }) {
  const editable = usePermissions().can('actions.warehouseSettings');
  const formId = useId();
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState<UnitCode>(item?.unit ?? 'kg');
  const [quantity, setQuantity] = useState(item?.quantity ? String(item.quantity) : '');
  const [error, setError] = useState('');
  const { save } = usePackageMutations();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editable || save.isPending || !name.trim() || !Number.isFinite(Number(quantity)) || !(Number(quantity) > 0)) return;
    try {
      await save.mutateAsync({ id: item?.id, name: name.trim(), unit, quantity: Number(quantity) });
      onClose();
    } catch (err) {
      setError(apiError(err));
    }
  }
  return (
    <EditorPage
      open
      onClose={onClose}
      title={item ? editable ? 'Редактирование фасовки' : 'Фасовка' : 'Новая фасовка'}
    >
      <form id={formId} className="poster-form poster-form--directory poster-document--modern" onSubmit={submit}>
        <fieldset disabled={!editable} className="min-w-0">
        <div className="poster-document-panel">
        <DocumentField label="Название">
          <input
            className="input w-full"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, коробка 12 шт."
          />
        </DocumentField>
        <DocumentField label="Единица измерения">
          <Select
            ariaLabel="Единица фасовки"
            className="h-11 w-full"
            value={unit}
            onChange={(v) => setUnit(v as UnitCode)}
            options={UNIT_OPTIONS}
          />
        </DocumentField>
        <DocumentField label="Количество">
          <input
            className="input w-[208px] max-w-full"
            required
            type="number"
            step="any"
            min="0.000001"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </DocumentField>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        </div>
        {editable && <DocumentFooter>
          <button
            type="submit"
            form={formId}
            className="btn-primary btn-md"
            disabled={save.isPending || !name.trim() || !(Number(quantity) > 0)}
          >
            Сохранить
          </button>
        </DocumentFooter>}
        </fieldset>
      </form>
    </EditorPage>
  );
}
