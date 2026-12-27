import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiError } from '@/lib/api';
import { exportCsv } from '@/lib/report-output';
import { usePermissions } from '@/hooks/usePermissions';
import { Modal } from '@/components/Modal';
import { EditorPage } from './EditorPage';
import { balanceMoney, balanceQuantity } from './balance-format';
import { unitLabel, type UnitCode } from './units';
import { QueryState } from './WarehouseUi';

type Stock = {
  ingredientId: string; name: string; warehouse: string; warehouseKey: string; unit: UnitCode; quantity: number;
  knownNet: number; knownVat: number; gross: number | null; unconfirmedQuantity: number;
};
type Movement = { id: string; name: string; date: string; kind: string; sourceType: string; sourceId: string | null;
  warehouse: string; unit: UnitCode; quantity: number; knownNet: number; knownVat: number; invoiceTax: number | null; gross: number | null };
type Origin = {
  ingredientId: string; name: string; warehouseKey: string; warehouse: string; sourceKey: string;
  kind: string; date: string | null; quantity: number; baseQuantity: number; unit: UnitCode; bookAmount: number | null; bookKnown: boolean;
  confirmed: boolean; revision: number; documentRef: string; netAmount: number | null; vatAmount: number | null;
  confirmedBy: string | null; confirmedAt: string | null;
};

const key = ['admin', 'warehouse', 'input-vat'];
const kinds: Record<string, string> = { purchase: 'Поставка', manual: 'Начальный остаток', opening: 'Начальный остаток',
  inventory: 'Инвентаризация', correction: 'Корректировка', transfer: 'Перемещение', production: 'Производство', processing: 'Переработка',
  sale: 'Продажа', supplier_return: 'Возврат поставщику', correction_balance: 'Остаток после исторического исправления', writeoff: 'Списание', cancel: 'Сторно', return: 'Возврат' };
const headers = ['Позиция', 'Склад', 'Остаток', 'Подтверждено без НДС', 'Входной НДС', 'Стоимость с НДС', 'Количество без подтверждения'];
const displayQty = (value: number, unit: UnitCode) => balanceQuantity(value, unitLabel(unit));
const dateText = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('ru') : '—';

export function InputVatReconciliation({ onClose }: { onClose: () => void }) {
  const permissions = usePermissions();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [journalOpen, setJournalOpen] = useState(false);
  const [editing, setEditing] = useState<Origin>();
  const report = useQuery({ queryKey: key,
    queryFn: () => api.get<{ balances: Stock[]; origins: Origin[]; movements: Movement[] }>('/admin/warehouse/input-vat').then(({ data }) => data) });
  const matches = (row: { name: string; warehouse: string }) =>
    (row.name + ' ' + row.warehouse).toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru'));
  const balances = (report.data?.balances ?? []).filter(matches);
  const origins = (report.data?.origins ?? []).filter(matches);
  const journalHeaders = ['Дата', 'Позиция', 'Склад', 'Операция', 'Документ', 'Количество', 'Подтверждено без НДС', 'Входной НДС в движении', 'НДС по документу', 'Остаток с НДС'];
  const movements = (report.data?.movements ?? []).filter(matches);
  const journalCells = (m: Movement) => [dateText(m.date), m.name, m.warehouse, kinds[m.kind] ?? m.kind, m.sourceId ?? '—',
    displayQty(m.quantity, m.unit), balanceMoney(m.knownNet), balanceMoney(m.knownVat), m.invoiceTax == null ? '—' : balanceMoney(m.invoiceTax), m.gross == null ? 'Требует сверки' : balanceMoney(m.gross)];
  const rows = balances.map((row) => [row.name, row.warehouse, displayQty(row.quantity, row.unit),
    balanceMoney(row.knownNet), balanceMoney(row.knownVat), row.gross == null ? 'Требует сверки' : balanceMoney(row.gross),
    displayQty(row.unconfirmedQuantity, row.unit)]);
  return <EditorPage title="Сверка входного НДС" onClose={onClose}>
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <input className="input w-full sm:w-72" type="search" aria-label="Найти позицию или склад" placeholder="Позиция или склад" value={search}
        onChange={(e) => setSearch(e.target.value)} />
      {permissions.can('actions.exportReports') && <button type="button" className="btn-secondary btn-md" disabled={!rows.length && !origins.length}
        onClick={() => exportCsv('Сверка входного НДС', headers, [...rows, [], ['Исходные операции', 'Склад', 'Дата', 'Количество', 'Учётная стоимость', 'Документ', 'Без НДС', 'НДС', 'Подтвердил'],
          ...origins.map((o) => [o.name, o.warehouse, dateText(o.date), displayQty(o.quantity, o.unit),
            o.bookAmount == null ? '' : balanceMoney(o.bookAmount), o.documentRef, o.netAmount == null ? '' : balanceMoney(o.netAmount),
            o.vatAmount == null ? '' : balanceMoney(o.vatAmount), o.confirmedBy ?? '']), [], journalHeaders, ...movements.map(journalCells)])}>Экспорт CSV</button>}
    </div>
    <QueryState pending={report.isPending} error={report.error}>
      <div className="overflow-x-auto"><table className="poster-table w-full text-left text-sm">
        <thead><tr>{headers.map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((cells, i) => <tr key={balances[i].ingredientId + ':' + balances[i].warehouseKey}>
          {cells.map((v,j) => <td key={headers[j]}>{v}</td>)}</tr>)}</tbody>
      </table></div>
      {!rows.length && <p className="py-3 text-text-muted">Остатков по выбранным позициям нет.</p>}
      <details className="mt-6" onToggle={(event) => setJournalOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-primary">Журнал движений НДС ({movements.length})</summary>
        {journalOpen && <div className="mt-2 overflow-x-auto"><table className="poster-table w-full text-left text-sm">
          <thead><tr>{journalHeaders.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{movements.map((m) => <tr key={m.id}>{journalCells(m).map((cell,i) => <td key={journalHeaders[i]}>{cell}</td>)}</tr>)}</tbody>
        </table></div>}
      </details>
      <h2 className="mt-7 mb-3 text-base font-semibold">Сверка исходных операций</h2>
      <div className="overflow-x-auto"><table className="poster-table w-full text-left text-sm">
        <thead><tr>{['Позиция', 'Склад', 'Основание', 'Дата', 'Количество', 'Учётная стоимость', 'Документ', 'Статус'].map((h) => <th key={h}>{h}</th>)}<th /></tr></thead>
        <tbody>{origins.map((row) => <tr key={row.ingredientId + ':' + row.warehouseKey + ':' + row.sourceKey}>
          <td>{row.name}</td><td>{row.warehouse}</td><td>{kinds[row.kind] ?? 'Приход'}</td><td>{dateText(row.date)}</td>
          <td>{displayQty(row.quantity, row.unit)}</td><td>{row.bookKnown && row.bookAmount != null ? balanceMoney(row.bookAmount) : 'Не подтверждена'}</td>
          <td>{row.documentRef || '—'}</td><td>{row.confirmed ? 'Подтверждено' : 'Требует сверки'}</td>
          <td>{permissions.can('actions.warehouseApprove') && row.bookAmount != null && <button type="button" className="text-primary"
            onClick={() => setEditing(row)}>{row.confirmed ? 'Исправить' : 'Сверить'}</button>}</td>
        </tr>)}</tbody>
      </table></div>
      {!origins.length && <p className="py-3 text-text-muted">Операций для ручной сверки нет.</p>}
    </QueryState>
    {editing && <Confirmation origin={editing} onClose={() => setEditing(undefined)} onSaved={async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ['admin'] }),
        qc.invalidateQueries({ queryKey: ['warehouse'] })]); setEditing(undefined);
    }} />}
  </EditorPage>;
}

function Confirmation({ origin, onClose, onSaved }: { origin: Origin; onClose: () => void; onSaved: () => Promise<void> }) {
  const [documentRef, setDocument] = useState(origin.documentRef);
  const [net, setNet] = useState(origin.netAmount?.toString() ?? '');
  const [vat, setVat] = useState(origin.vatAmount?.toString() ?? '');
  const parse = (value: string) => /^\d+(?:[.,]\d{1,2})?$/.test(value.trim()) ? Number(value.replace(',', '.')) : NaN;
  const netAmount = parse(net), vatAmount = parse(vat);
  const mutation = useMutation({ mutationFn: () => api.post('/admin/warehouse/input-vat/confirm', {
    sourceKey: origin.sourceKey, warehouseKey: origin.warehouseKey, ingredientId: origin.ingredientId,
    expectedQuantity: origin.baseQuantity, expectedBookAmount: origin.bookAmount, expectedRevision: origin.revision, documentRef, netAmount, vatAmount,
  }), onSuccess: onSaved });
  return <Modal open kind="screen" title="Подтверждение входного НДС" onClose={mutation.isPending ? () => {} : onClose}
    footer={<><button className="btn-secondary btn-md" type="button" disabled={mutation.isPending} onClick={onClose}>Отмена</button>
      <button className="btn-primary btn-md" type="submit" form="confirm-input-vat" disabled={mutation.isPending || !documentRef.trim() || !Number.isFinite(netAmount) || !Number.isFinite(vatAmount)}>Подтвердить</button></>}>
    <p className="mb-3 text-sm">{origin.name} · {origin.warehouse} · {displayQty(origin.quantity, origin.unit)} · {origin.bookKnown ? balanceMoney(origin.bookAmount ?? 0) : 'Учётная стоимость не подтверждена'}</p>
    <form id="confirm-input-vat" className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (!mutation.isPending) mutation.mutate(); }}>
      <label>Номер и дата документа<input className="input" required maxLength={240} value={documentRef} onChange={(e) => setDocument(e.target.value)} /></label>
      <label>Сумма без НДС<input className="input" required inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} /></label>
      <label>Входной НДС<input className="input" required inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} /></label>
      {mutation.isError && <p role="alert" className="text-sm text-danger">{apiError(mutation.error)}</p>}
    </form>
  </Modal>;
}
