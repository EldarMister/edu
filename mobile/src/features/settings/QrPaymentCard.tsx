import React, { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { PaperView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { resolveQrSrc, useUpdateSettings } from '@/services/api/settings';
import { colors } from '@/theme';
import { SettingsRow, settingsStyles } from './SettingsLayout';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024; // 2 МБ

/** PWA QrPaymentCard: QR-код для оплаты сохраняется сразу, без кнопки «Сохранить». */
export function QrPaymentCard({ qrImageUrl }: { qrImageUrl: string | null }) {
  const t = useT();
  const update = useUpdateSettings();
  const push = useNotifications((state) => state.push);
  const [busy, setBusy] = useState(false);

  async function pick() {
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = result.assets[0];
      if (file.mimeType && !TYPES.includes(file.mimeType)) {
        push({ message: 'Поддерживаются только PNG, JPG или WEBP', type: 'error', at: new Date().toISOString() });
        return;
      }
      if (file.size && file.size > MAX_BYTES) {
        push({ message: 'Файл слишком большой (макс. 2 МБ)', type: 'error', at: new Date().toISOString() });
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      await update.mutateAsync({ qrImageUrl: `data:${file.mimeType || 'image/png'};base64,${base64}` });
      push({ message: 'QR-код сохранён', type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await update.mutateAsync({ qrImageUrl: '' });
      push({ message: 'QR-код удалён', type: 'danger', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    } finally {
      setBusy(false);
    }
  }

  const hasQr = !!qrImageUrl;
  return <SettingsRow label="QR-код" hint={hasQr
    ? 'Этот QR-код увидят официанты на экране оплаты.'
    : 'Загрузите QR-код для приёма оплаты. PNG, JPG или WEBP до 2 МБ.'}>
    <View style={styles.body}>
      {hasQr ? <PaperView style={styles.preview}>
        <Image accessibilityLabel="QR" source={{ uri: resolveQrSrc(qrImageUrl) ?? undefined }} resizeMode="contain" style={styles.image} />
      </PaperView> : null}
      <View style={styles.side}>
        <View style={[styles.badge, { backgroundColor: hasQr ? colors.successSoft : colors.background }]}>
          <Text style={[styles.badgeText, { color: hasQr ? colors.success : colors.textMuted }]}>
            {t(hasQr ? 'QR-код загружен' : 'Не загружен')}
          </Text>
        </View>
        <View style={settingsStyles.buttons}>
          <Button size="md" title={hasQr ? 'Изменить' : 'Загрузить QR-код'} variant={hasQr ? 'secondary' : 'primary'}
            loading={busy} style={settingsStyles.button} onPress={() => void pick()} />
          {hasQr ? <Button size="md" icon="trash" title="Удалить" variant="danger" disabled={busy}
            style={settingsStyles.button} onPress={() => void remove()} /> : null}
        </View>
      </View>
    </View>
  </SettingsRow>;
}

const styles = StyleSheet.create({
  body: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  preview: { width: 96, height: 96, padding: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  side: { minWidth: 0, alignItems: 'flex-start', gap: 8 },
  badge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '500' },
});
