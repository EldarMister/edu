import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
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
export function WarehousePurchaseInvoiceImport({ initialOpen, disabled, supplierId, appliedFiles, onBusy, onRead }: {
  initialOpen: boolean;
  disabled: boolean;
  /** The supplier chosen in the supply: its confirmed product names are tried first. */
  supplierId?: string;
  appliedFiles: ReadonlySet<string>;
  onBusy: (busy: boolean) => void;
  onRead: (preview: InvoicePreview, filename: string, fileIds: string[]) => void;
}) {
  const [open, setOpen] = useState(initialOpen);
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
        setOpen(false);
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
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open, disabled: reading }} disabled={reading}
      style={[styles.tool, open && styles.toolOpen]} onPress={() => setOpen(!open)}>
      <PwaIcon name="import" size={18} color={colors.textSecondary} />
      <Text style={styles.toolText} translate>{initialOpen ? 'Распознать накладную' : 'Импорт поставки'}</Text>
      <View style={open && styles.flipped}><PwaIcon name="chevronDown" size={14} color={colors.textMuted} /></View>
    </FastPressable>
    {open ? <View style={styles.box}>
      <Text style={styles.text} translate>Выберите фото, PDF или таблицу накладной. Распознанные позиции появятся в поставке для проверки.</Text>
      <Text style={styles.muted} translate>До двух фото JPEG или PNG, либо один PDF, CSV, XLS или XLSX. До 12 МБ на файл.</Text>
      <View style={styles.row}>
        <Button title={reading ? 'Распознаём и сверяем суммы…' : 'Выбрать файл'} size="md" variant="secondary" disabled={disabled || reading} onPress={() => void read()} />
        {reading ? <FastPressable accessibilityRole="button" style={styles.cancel} onPress={() => request.current?.abort()}>
          <Text style={styles.link} translate>Отменить распознавание</Text>
        </FastPressable> : null}
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  tool: { alignSelf: 'flex-start', minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  toolOpen: { borderColor: colors.primary },
  toolText: { fontSize: 14, color: colors.textPrimary },
  flipped: { transform: [{ rotate: '180deg' }] },
  box: { gap: 6, padding: 14, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: 6 },
  text: { fontSize: 14, color: colors.textPrimary },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  cancel: { minHeight: 32, justifyContent: 'center' },
  error: { fontSize: 14, color: colors.danger },
});
