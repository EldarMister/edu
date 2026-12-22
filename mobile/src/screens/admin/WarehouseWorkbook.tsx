import React, { useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Button } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { WarehouseTextTool, WarehouseToolButton } from './WarehouseUiKit';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeWorkbook(data: ArrayBuffer) {
  const bytes = new Uint8Array(data);
  const chunks: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const value = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    chunk += alphabet[value >>> 18] + alphabet[(value >>> 12) & 63] +
      (i + 1 < bytes.length ? alphabet[(value >>> 6) & 63] : '=') +
      (i + 2 < bytes.length ? alphabet[value & 63] : '=');
    if (chunk.length >= 8192) { chunks.push(chunk); chunk = ''; }
  }
  return chunks.join('') + chunk;
}

/** Downloads a server workbook (GET, or POST when a body is given) and opens the share sheet. */
export async function shareWarehouseWorkbook({ url, filename, body }: { url: string; filename: string; body?: unknown }) {
  const directory = FileSystem.cacheDirectory;
  if (!directory || !(await Sharing.isAvailableAsync())) throw new Error('Экспорт файлов недоступен на этом устройстве');
  const { data } = body === undefined
    ? await api.get<ArrayBuffer>(url, { responseType: 'arraybuffer' })
    : await api.post<ArrayBuffer>(url, body, { responseType: 'arraybuffer' });
  const path = directory + filename.replace(/[\\/:*?"<>|]/g, '_');
  await FileSystem.writeAsStringAsync(path, encodeWorkbook(data), { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(path, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    UTI: 'org.openxmlformats.spreadsheetml.sheet', dialogTitle: 'Экспорт отчёта',
  });
}

export function WarehouseWorkbook({ url, filename, disabled, body, label = 'Экспорт', iconOnly = false, tool = false }: {
  url: string; filename: string; disabled?: boolean; body?: unknown; label?: string;
  /** The header's export icon; `tool` is the labelled header tool. */
  iconOnly?: boolean; tool?: boolean;
}) {
  const push = useNotifications((state) => state.push);
  const inFlight = useRef(false);
  const [loading, setLoading] = useState(false);
  async function download() {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setLoading(true);
    try {
      await shareWarehouseWorkbook({ url, filename, body });
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }
  if (iconOnly) return <WarehouseToolButton icon="export" label={label} disabled={disabled} loading={loading} onPress={() => void download()} />;
  if (tool) return <WarehouseTextTool icon="export" label={label} disabled={disabled} loading={loading} onPress={() => void download()} />;
  return <Button icon="export" title={label} variant="secondary" size="md" disabled={disabled} loading={loading} onPress={() => void download()} />;
}
