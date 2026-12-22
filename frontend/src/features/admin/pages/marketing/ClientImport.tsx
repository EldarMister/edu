import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { exportCsv } from '@/lib/report-output';
import { financeMoney } from '../finance/finance-format';
import { cardText, failure, useImportClients, type ClientGroup } from './loyalty-api';
import { clientRows } from './loyalty-values';

const LIMIT = 2000;

async function readTable(file: File): Promise<unknown[][]> {
  const { read, utils } = await import('xlsx');
  const bytes = await file.arrayBuffer();
  let book;
  if (/\.csv$/i.test(file.name)) {
    // Excel in Russian saves tables in the old encoding.
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1251').decode(bytes); }
    book = read(text, { type: 'string', raw: true });
  } else book = read(bytes, { type: 'array' });
  return utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1, defval: '', blankrows: true });
}

export function ClientImport({ groups, onClose }: { groups: ClientGroup[]; onClose: () => void }) {
  const [parsed, setParsed] = useState<ReturnType<typeof clientRows> | null>(null);
  const [error, setError] = useState('');
  const save = useImportClients();
  const names = new Set(groups.map(({ name }) => name.toLowerCase()));
  const unknown = [...new Set((parsed?.rows ?? []).flatMap(({ group }) => group && !names.has(group.toLowerCase()) ? [group] : []))];
  const newcomers = groups.find(({ isDefault }) => isDefault)?.name;
  async function pick(file?: File) {
    setParsed(null);
    setError('');
    save.reset();
    if (!file) return;
    try {
      const result = clientRows(await readTable(file));
      if (result.rows.length > LIMIT) return setError(`В таблице ${result.rows.length} клиентов. Загрузите её частями, до ${LIMIT} за раз`);
      if (!result.rows.length && !result.errors.length) return setError('В таблице нет клиентов');
      setParsed(result);
    } catch {
      setError('Не удалось прочитать файл. Подойдёт таблица CSV, XLS или XLSX');
    }
  }
  const problem = error || failure(save.error);
  return <Modal open manageFocus title="Импорт клиентов" panelClassName="max-w-2xl" onClose={() => { if (!save.isPending) onClose(); }}
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" disabled={save.isPending} onClick={onClose}>Отмена</button>
      <button type="button" className="btn-primary btn-md" disabled={save.isPending || !parsed?.rows.length || !!parsed.errors.length || !!unknown.length}
        onClick={() => parsed && save.mutate(parsed.rows, { onSuccess: onClose })}>
        {save.isPending ? 'Загружаем…' : parsed?.rows.length ? `Добавить: ${parsed.rows.length}` : 'Добавить'}</button>
    </div>}>
    <div className="space-y-4 text-sm">
      <label className="block">Таблица CSV, XLS или XLSX
        <input className="mt-2 block w-full" type="file" accept=".csv,.xls,.xlsx" disabled={save.isPending} onChange={(event) => void pick(event.target.files?.[0])} />
      </label>
      <button type="button" className="text-primary hover:underline" onClick={() => exportCsv('Шаблон клиентов', ['ФИО', 'Номер карты', 'Телефон', 'Группа', 'Бонусы'],
        [['Асанова Айгуль', '100245', '0555 123 456', newcomers ?? '', '150']])}>Скачать шаблон</button>
      <p className="text-text-secondary">Нужен столбец «ФИО», остальные — по желанию. Без группы клиент попадёт в «{newcomers}».
        Клиенты с уже известной картой или телефоном пропускаются, поэтому список можно загрузить повторно.</p>
      {parsed && parsed.errors.length > 0 && <ul role="alert" className="max-h-32 space-y-1 overflow-auto text-danger">
        {parsed.errors.map(({ row, message }) => <li key={row}>Строка {row}: {message}</li>)}</ul>}
      {unknown.length > 0 && <p role="alert" className="text-danger">Нет таких групп: {unknown.join(', ')}. Создайте их в «Группах клиентов» или исправьте таблицу.</p>}
      {parsed && parsed.rows.length > 0 && <div className="max-h-64 overflow-auto"><table className="poster-table w-full min-w-[480px]">
        <thead><tr><th>ФИО</th><th>Номер карты</th><th>Телефон</th><th>Группа</th><th className="text-right">Бонусы</th></tr></thead>
        <tbody>{parsed.rows.slice(0, 50).map((row, index) => <tr key={index}><td>{row.name}</td><td>{cardText(row.cardNumber ?? null) || '—'}</td><td>{row.phone ?? '—'}</td>
          <td>{row.group ?? newcomers}</td><td className="text-right">{financeMoney(row.balance ?? 0)}</td></tr>)}</tbody>
      </table>{parsed.rows.length > 50 && <p className="py-2 text-text-muted">…и ещё {parsed.rows.length - 50}</p>}</div>}
      {problem && <p role="alert" className="text-danger">{problem}</p>}
    </div>
  </Modal>;
}
