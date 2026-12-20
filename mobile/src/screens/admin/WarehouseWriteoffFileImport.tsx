import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { chooseFileSource, pickPhotos } from '@/lib/photoPicker';
import type { WriteoffFileLine } from '@/services/api/stockDocuments';
import { unitLabel } from '@/services/api/warehouseUnits';
import { colors, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import type { DraftWriteoffLine } from '@/utils/warehouseWriteoffForm';
import { shareCsv } from './print';

export type PickedFile = { uri: string; name: string; mimeType?: string | null; size?: number | null };

/** CSV of the document rows; amounts are included only for viewers who may see costs. */
export function exportWriteoffLines(rows: DraftWriteoffLine[], amounts?: ReadonlyMap<string, number | null>) {
  void shareCsv('Позиции списания', [
    ['Наименование', 'Количество', 'Единица', ...(amounts ? ['Сумма'] : []), 'Детали'],
    ...rows.filter((row) => row.sourceId).map((row) => {
      const amount = amounts?.get(row.sourceLineId);
      const unit = row.kind === 'dish' && row.unit === 'pcs' ? 'порц.' : unitLabel(row.unit);
      return [row.name ?? '', row.quantity, row.packageName ?? unit, ...(amounts ? [amount == null ? '' : balanceMoney(amount)] : []), row.details ?? ''];
    }),
  ]).catch((error) => Alert.alert('Экспорт CSV', apiError(error)));
}

/** Document picker rules shared by write-off and invoice recognition. */
export function pickedFilesError(files: PickedFile[], maxBytes = 12 * 1024 * 1024) {
  if (files.length > 2 || (files.length > 1 && files.some((file) => !/\.(jpe?g|png)$/iu.test(file.name)))) {
    return 'Выберите один PDF, одну таблицу или до двух фото одного документа.';
  }
  if (files.some((file) => file.size != null && (!file.size || file.size > maxBytes))) return 'Размер файла должен быть больше нуля и до 12 МБ.';
  return '';
}

export async function pickDocumentFiles(types: string[]): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true, type: types });
  if (result.canceled) return [];
  return result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size }));
}

/**
 * PWA file input with images among its types: on a phone the photo can also be taken with the camera or picked from the
 * gallery (up to `photoLimit` images); other types open the files directly.
 */
export async function pickFiles(types: string[], title: string, photoLimit = 2): Promise<PickedFile[]> {
  if (!types.some((type) => type.startsWith('image/'))) return pickDocumentFiles(types);
  const source = await chooseFileSource(title);
  if (!source) return [];
  return source === 'files' ? pickDocumentFiles(types) : pickPhotos(source, photoLimit);
}

export function filesForm(files: PickedFile[]) {
  const body = new FormData();
  files.forEach((file) => body.append('files', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob));
  return body;
}

const writeoffTypes = ['image/jpeg', 'image/png', 'application/pdf', 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

/** PWA WriteoffFileImport: recognized names and quantities are added as rows to check. */
export function WarehouseWriteoffFileImport({ disabled, onBusy, onRead }: {
  disabled: boolean; onBusy: (busy: boolean) => void; onRead: (lines: WriteoffFileLine[]) => boolean;
}) {
  const active = useRef<AbortController | undefined>(undefined);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ count: number; warnings: string[] }>();
  useEffect(() => () => active.current?.abort(), []);
  async function read() {
    if (disabled || active.current) return;
    const files = await pickFiles(writeoffTypes, 'Файл списания');
    if (!files.length) return;
    setResult(undefined);
    setError('');
    const invalid = pickedFilesError(files);
    if (invalid) { setError(invalid); return; }
    const controller = new AbortController();
    active.current = controller;
    setReading(true);
    onBusy(true);
    try {
      const { data } = await api.post<{ lines: WriteoffFileLine[]; warnings: string[] }>('/admin/warehouse/documents/writeoff-import/preview',
        filesForm(files), { signal: controller.signal, timeout: 125_000, headers: { 'Content-Type': 'multipart/form-data' } });
      if (controller.signal.aborted) return;
      if (!onRead(data.lines)) { setError('В одном списании может быть до 200 позиций.'); return; }
      setResult({ count: data.lines.length, warnings: data.warnings });
    } catch (failure) {
      if (!controller.signal.aborted) setError(apiError(failure));
    } finally {
      active.current = undefined;
      setReading(false);
      onBusy(false);
    }
  }
  return <View style={styles.box} accessibilityLabel="Заполнение из файла">
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.title} translate>Заполнить из файла</Text>
        <Text style={styles.muted} translate>Выберите фото, PDF или таблицу с наименованиями и количеством.</Text>
      </View>
      <View style={styles.actions}>
        <Button title={reading ? 'Распознавание…' : 'Выбрать файл'} accessibilityLabel="Файл списания" size="md" variant="secondary" disabled={disabled || reading} onPress={() => void read()} />
        {reading ? <FastPressable accessibilityRole="button" onPress={() => active.current?.abort()} style={styles.cancel}>
          <Text style={styles.link} translate>Отменить</Text>
        </FastPressable> : null}
      </View>
    </View>
    {result ? <Text accessibilityRole="text" style={styles.status}>Добавлено строк: {result.count}. Сверьте позиции и количества с документом.</Text> : null}
    {result?.warnings.map((warning, index) => <Text key={index} style={styles.muted}>• {warning}</Text>)}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 14, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, backgroundColor: colors.background },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  flex: { flexGrow: 1, flexShrink: 1, minWidth: 180, gap: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  muted: { fontSize: 12, color: colors.textMuted },
  status: { fontSize: 14, color: colors.textPrimary },
  link: { fontSize: 14, color: colors.primary },
  cancel: { minHeight: 32, justifyContent: 'center' },
  error: { fontSize: 14, color: colors.danger },
});
