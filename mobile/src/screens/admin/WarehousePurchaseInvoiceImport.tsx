import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import { previewPurchaseInvoice } from '@/services/api/warehousePurchasing';
import { colors, radius, spacing } from '@/theme';
import type { InvoicePreview } from '@/utils/warehouseInvoiceImport';
import { pickFiles, type PickedFile } from './WarehouseWriteoffFileImport';

const invoiceTypes = ['image/jpeg', 'image/png', 'application/pdf', 'text/csv', 'text/plain', 'text/comma-separated-values', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const supportedInvoiceExtension = /\.(jpe?g|png|pdf|csv|xlsx?)$/i;

/** A content hash identifies an invoice file so the same document is not added twice. */
async function invoiceFileIds(files: PickedFile[]) {
  return Promise.all(files.map(async (file) => {
    try {
      const content = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, content);
    } catch {
      return JSON.stringify([file.name, file.size]);
    }
  }));
}

/** PWA PurchaseInvoiceImport: recognized lines are added to the supply for checking. */
export function WarehousePurchaseInvoiceImport({ disabled, supplierId, appliedFiles, onBusy, onRead }: {
  disabled: boolean;
  /** The supplier chosen in the supply: its confirmed product names are tried first. */
  supplierId?: string;
  appliedFiles: ReadonlySet<string>;
  onBusy: (busy: boolean) => void;
  onRead: (preview: InvoicePreview, filename: string, fileIds: string[]) => void;
}) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => {
    const active = request.current;
    request.current = undefined;
    active?.abort();
  }, []);

  async function read() {
    if (request.current || disabled) return;
    const controller = new AbortController();
    request.current = controller;
    let readingFiles = false;
    try {
      const files = await pickFiles(invoiceTypes, 'Импорт накладной');
      if (!files.length || controller.signal.aborted) return;
      setError('');
      if (files.length > 2 || (files.length > 1 && files.some((file) => !/\.(jpe?g|png)$/i.test(file.name)))) {
        setError('Выберите одну таблицу, один PDF или до двух фотографий одной накладной.');
        return;
      }
      if (files.some((file) => !supportedInvoiceExtension.test(file.name))) {
        setError('Поддерживаются JPEG, PNG, PDF, CSV, XLS и XLSX.');
        return;
      }
      if (files.some((file) => (file.size ?? 0) > 12 * 1024 * 1024)) {
        setError('Размер каждого файла должен быть до 12 МБ.');
        return;
      }
      readingFiles = true;
      setReading(true);
      onBusy(true);
      const fileIds = await invoiceFileIds(files);
      if (controller.signal.aborted) return;
      if (new Set(fileIds).size !== fileIds.length || fileIds.some((id) => appliedFiles.has(id))) {
        setError('Этот файл накладной уже выбран или добавлен в текущую поставку.');
        return;
      }
      const preview = await previewPurchaseInvoice(files, controller.signal, supplierId === 'legacy-supplier' ? undefined : supplierId);
      if (!controller.signal.aborted) {
        onRead(preview, files.map((file) => file.name).join(', '), fileIds);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(apiError(failure));
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        if (readingFiles) {
          setReading(false);
          onBusy(false);
        }
      }
    }
  }

  return <View style={styles.section} accessibilityLabel="Импорт накладной">
    <FastPressable accessibilityRole="button" accessibilityLabel="Импорт поставки" disabled={disabled || reading} style={styles.target} onPress={() => void read()}>
      <PwaIcon name="import" size={30} color={colors.textMuted} />
      <View style={styles.body}>
        <Text style={styles.title} translate>Импорт поставки</Text>
        <Text style={styles.muted} translate>{reading ? 'Распознаём накладную и сверяем суммы…'
          : 'Нажмите для выбора файла: таблица CSV, XLS, XLSX, PDF или фото накладной.'}</Text>
      </View>
    </FastPressable>
    {reading ? <FastPressable accessibilityRole="button" style={styles.cancel} onPress={() => request.current?.abort()}>
      <Text style={styles.link} translate>Отменить распознавание</Text>
    </FastPressable> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  target: { minHeight: 92, flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: radius.sm,
    borderWidth: 2, borderStyle: 'dashed', borderColor: colors.border },
  body: { flex: 1, minWidth: 0, gap: 6 },
  title: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  muted: { fontSize: 13, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  cancel: { minHeight: 32, justifyContent: 'center' },
  error: { fontSize: 14, color: colors.danger },
});
