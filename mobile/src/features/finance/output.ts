import { useEffect, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { apiError } from '@/lib/api';
import { waitForNativePrintReturn } from '@/screens/admin/nativePrintLifecycle';

/** The share sheet stands in for the browser download of a finance workbook. */
export async function shareFinanceWorkbook(base64: string, filename: string) {
  const directory = FileSystem.cacheDirectory;
  if (!directory || !(await Sharing.isAvailableAsync())) throw new Error('Экспорт файлов недоступен на этом устройстве');
  const path = directory + filename.replace(/[\\/:*?"<>|]/g, '_');
  await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(path, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    UTI: 'org.openxmlformats.spreadsheetml.sheet', dialogTitle: 'Экспорт отчёта',
  });
}

/** One export or print at a time; the error stays on the page until the next try. */
export function useReportOutput() {
  const [busy, setBusy] = useState<'export' | 'print' | null>(null);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function run(kind: 'export' | 'print', action: (signal: AbortSignal) => Promise<unknown>) {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setBusy(kind);
    setError('');
    try {
      await action(current.signal);
    } catch (cause) {
      if (!current.signal.aborted) setError(apiError(cause));
    } finally {
      controller.current = null;
      if (!current.signal.aborted) setBusy(null);
    }
  }

  return {
    busy, error,
    exportFile: (action: () => Promise<unknown>) => void run('export', action),
    print: (html: string, landscape = false) => void run('print', (signal) => waitForNativePrintReturn(() => Print.printAsync({
      html, orientation: landscape ? Print.Orientation.landscape : Print.Orientation.portrait,
    }), signal)),
  };
}
