import { useEffect, useRef, useState } from 'react';
import { api, apiError } from '@/lib/api';
import { IconImport } from '../../components/icons';
import { invoiceFileIds, type InvoicePreview } from './invoice-import-values';

export function PurchaseInvoiceImport({ focusOnOpen, disabled, appliedFiles, supplierId, onBusy, onRead }: {
  focusOnOpen: boolean;
  /** Выбранный поставщик: для него сервер вспоминает подтверждённые ранее названия товаров. */
  supplierId?: string;
  disabled: boolean;
  appliedFiles: ReadonlySet<string>;
  onBusy: (busy: boolean) => void;
  onRead: (preview: InvoicePreview, filename: string, fileIds: string[]) => void;
}) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (focusOnOpen && !disabled && !focused.current) {
      focused.current = true;
      trigger.current?.focus();
    }
  }, [focusOnOpen, disabled]);

  async function read(files: File[]) {
    if (!files.length || request.current || disabled) return;
    setError('');
    if (files.length > 2 || (files.length > 1 && files.some(file => !/\.(jpe?g|png)$/i.test(file.name)))) {
      setError('Выберите одну таблицу, один PDF или до двух фотографий одной накладной.');
      return;
    }
    if (files.some(file => file.size > 12 * 1024 * 1024)) {
      setError('Размер каждого файла должен быть до 12 МБ.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setReading(true);
    onBusy(true);
    try {
      const fileIds = await invoiceFileIds(files);
      if (controller.signal.aborted) return;
      if (new Set(fileIds).size !== fileIds.length || fileIds.some(id => appliedFiles.has(id))) {
        setError('Этот файл накладной уже выбран или добавлен в текущую поставку.');
        return;
      }
      const body = new FormData();
      files.forEach(file => body.append('files', file));
      const result = await api.post<InvoicePreview>('/admin/warehouse/purchases/import/preview', body, { signal: controller.signal, params: supplierId ? { supplierId } : undefined });
      if (!controller.signal.aborted) {
        onRead(result.data, files.map(file => file.name).join(', '), fileIds);
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(apiError(err));
    } finally {
      request.current = undefined;
      setReading(false);
      onBusy(false);
    }
  }
  return <section className="supply-import" aria-label="Импорт накладной"
    onDragOver={(event) => event.preventDefault()}
    onDrop={(event) => { event.preventDefault(); void read(Array.from(event.dataTransfer.files)); }}>
    <input ref={input} type="file" multiple accept=".jpg,.jpeg,.png,.pdf,.xls,.xlsx,.csv" aria-label="Файл накладной" className="sr-only" tabIndex={-1}
      onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; void read(files); }} />
    <button ref={trigger} type="button" disabled={disabled || reading} className="supply-import-target"
      onClick={() => input.current?.click()}>
      <IconImport aria-hidden="true" />
      <span>
        <strong>Импорт поставки</strong>
        <span>{reading ? 'Распознаём накладную и сверяем суммы…' : 'Нажмите для выбора файла или перетащите таблицу CSV, XLS, XLSX, PDF или фото накладной.'}</span>
      </span>
    </button>
    {reading && <button type="button" className="mt-2 text-sm text-primary" onClick={() => request.current?.abort()}>Отменить распознавание</button>}
    {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
  </section>;
}
