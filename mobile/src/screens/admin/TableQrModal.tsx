import { View, PaperView } from '@/components/themed';
import React from 'react';
import { Clipboard, StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import QRCode from 'react-native-qrcode-svg';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { colors, fontSize, radius, spacing } from '@/theme';
import { WEB_URL } from '@/config/env';
import type { AdminTableItem } from '@/services/api/admin';
import type Svg from 'react-native-svg';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { waitForNativePrintReturn } from './nativePrintLifecycle';

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** QR-код меню стола для владельца (порт PWA TableQrModal): просмотр, скачивание и печать. */
export function TableQrModal({
  table,
  hallName,
  onClose,
}: {
  table: AdminTableItem;
  hallName: string;
  onClose: () => void;
}) {
  const t = useT();
  const menuUrl = `${WEB_URL}/menu/${table.qrToken ?? ''}`;
  const qrRef = React.useRef<Svg | null>(null);
  const [busy, setBusy] = React.useState(false);
  const push = useNotifications((s) => s.push);
  const reportError = (error: unknown) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() });

  async function qrAction(action: 'download' | 'print') {
    if (!qrRef.current || !FileSystem.cacheDirectory) return;
    setBusy(true);
    try {
      const base64 = await new Promise<string>((resolve) => qrRef.current!.toDataURL(resolve, { width: 640, height: 640 }));
      if (action === 'download') {
        // PWA downloads qr-stol-N.png; natively the PNG goes to the system share/save sheet.
        if (!(await Sharing.isAvailableAsync())) throw new Error('Сохранение файлов недоступно');
        const uri = `${FileSystem.cacheDirectory}qr-stol-${table.number}.png`;
        await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
        await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('Скачать') });
      } else {
        await waitForNativePrintReturn(() => Print.printAsync({ html: `<!doctype html><html><head><meta charset="utf-8"><title>Стол ${table.number}</title>
          <style>
            @page { margin: 0; }
            body { font-family: 'Inter', sans-serif; text-align: center; padding: 28px 20px; color: #0F172A; }
            h1 { font-size: 26px; margin: 0 0 4px; }
            .sub { color: #64748B; font-size: 14px; margin-bottom: 18px; }
            img { width: 300px; height: 300px; }
            .hint { margin-top: 16px; font-size: 15px; font-weight: 600; }
            .hall { color: #64748B; font-size: 13px; margin-top: 4px; }
          </style></head><body>
            <h1>Стол ${table.number}</h1>
            <div class="sub">${escapeHtml(hallName)}</div>
            <img src="data:image/png;base64,${base64}" alt="QR" />
            <div class="hint">Отсканируйте — меню стола</div>
            <div class="hall">Закажите со своего телефона</div>
          </body></html>` }));
      }
    } catch (error) { reportError(error); }
    finally { setBusy(false); }
  }

  function copy() {
    try {
      Clipboard.setString(menuUrl);
      push({ message: t('Ссылка скопирована'), type: 'success', at: new Date().toISOString() });
    } catch {
      push({ message: t('Не удалось скопировать'), type: 'error', at: new Date().toISOString() });
    }
  }

  return (
    <BottomSheet modal={448} visible onClose={onClose} title={`${t('QR-код')} · ${t('Стол')} ${table.number}`}>
      <View style={styles.wrap}>
        <PaperView style={styles.qrBox} accessible accessibilityRole="image" accessibilityLabel={`${t('QR стола')} ${table.number}`}>
          <QRCode value={menuUrl} size={220} quietZone={16} ecl="M" getRef={(ref: Svg) => { qrRef.current = ref; }} />
        </PaperView>
        <Text style={styles.caption}>{hallName} · {t('Стол')} {table.number}</Text>
        <FastPressable onPress={copy} accessibilityRole="button" accessibilityLabel={t('Скопировать ссылку')} accessibilityHint={menuUrl}>
          <Text style={styles.url}>{menuUrl}</Text>
        </FastPressable>
        <View style={styles.actions}>
          <Button title="Скачать" variant="secondary" size="md" disabled={busy} onPress={() => void qrAction('download')} style={styles.action} />
          <Button icon="adminPrinter" title="Печать" size="md" disabled={busy} onPress={() => void qrAction('print')} style={styles.action} />
        </View>
        <Text style={styles.hint} translate>
          Распечатайте и поставьте на стол — гости отсканируют и откроют меню этого стола.
        </Text>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: spacing.sm },
  qrBox: {
    width: 256,
    height: 256,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    padding: 12,
  },
  caption: { marginTop: 12, textAlign: 'center', fontSize: fontSize.xs, color: colors.textMuted },
  url: { marginTop: spacing.sm, maxWidth: 320, textAlign: 'center', fontSize: fontSize.xs, color: colors.primary },
  actions: { marginTop: 20, flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  action: { flex: 1 },
  hint: { marginTop: 12, textAlign: 'center', fontSize: fontSize.xs, color: colors.textMuted },
});
