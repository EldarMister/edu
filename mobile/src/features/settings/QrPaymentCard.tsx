import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { QrCodeImage } from '@/components/QrCodeImage';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PaperView, View } from '@/components/themed';
import { PwaIcon } from '@/components/PwaIcon';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { resolveQrSrc, useUpdateSettings } from '@/services/api/settings';
import { colors } from '@/theme';
import { SettingsHint, settingsStyles } from './SettingsLayout';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024; // 2 МБ

/** PWA QrPaymentCard: a panel under the payment methods (beside them on a wide screen), saved at once without «Сохранить». */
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
  return <View style={styles.panel}>
    <Text accessibilityRole="header" style={styles.title} translate>QR-код для оплаты</Text>
    {hasQr ? <PaperView style={styles.preview}>
      <QrCodeImage uri={resolveQrSrc(qrImageUrl) ?? ''} label="QR" />
    </PaperView> : <PwaIcon name="qr" size={40} color={colors.textMuted} />}
    <View style={[styles.badge, { backgroundColor: hasQr ? colors.successSoft : colors.background }]}>
      <Text style={[styles.badgeText, { color: hasQr ? colors.success : colors.textMuted }]}>
        {t(hasQr ? 'QR-код загружен' : 'Не загружен')}
      </Text>
    </View>
    <View style={[settingsStyles.buttons, styles.buttons]}>
      <Button size="md" title={hasQr ? 'Изменить' : 'Загрузить QR-код'} variant={hasQr ? 'secondary' : 'primary'}
        loading={busy} style={settingsStyles.button} onPress={() => void pick()} />
      {hasQr ? <Button size="md" icon="trash" title="Удалить" variant="danger" disabled={busy}
        style={settingsStyles.button} onPress={() => void remove()} /> : null}
    </View>
    <SettingsHint style={styles.hint}>
      {hasQr ? 'Этот QR-код увидят официанты на экране оплаты.' : 'Загрузите QR-код для приёма оплаты. PNG, JPG или WEBP до 2 МБ.'}
    </SettingsHint>
  </View>;
}

const styles = StyleSheet.create({
  panel: {
    maxWidth: 590, marginTop: 8, padding: 16, alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    backgroundColor: colors.card,
  },
  title: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  preview: { width: 144, height: 144, borderRadius: 5, overflow: 'hidden' },
  buttons: { justifyContent: 'center' },
  hint: { marginTop: 0, textAlign: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '500' },
});
