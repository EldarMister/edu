import { PaperView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { colors, fontSize } from '@/theme';
import React from 'react';
import { StyleSheet } from 'react-native';
import { QrCodeImage } from '@/components/QrCodeImage';
import { money } from '@/utils/format';
import { PosDialog, Tile } from './pos/PosParts';

/**
 * PWA PaymentQrPreview. On the phone «Показать QR-код для оплаты» unfolds a 192 px code in place; on the till (`modal`) it
 * opens it large in the middle of the screen, with the amount to pay, so the guest can scan it.
 */
export function PaymentQrPreview({ url, modal = false, amount }: { url: string; modal?: boolean; amount?: number }) {
  const [open, setOpen] = React.useState(false);
  if (modal) return <>
    <FastPressable accessibilityRole="button" onPress={() => setOpen(true)} hitSlop={8} style={styles.link}>
      <Text style={styles.summary} translate>Показать QR-код для оплаты</Text>
    </FastPressable>
    {open ? <PosDialog title="QR-код для оплаты" width={448} onClose={() => setOpen(false)} footer={<Tile onPress={() => setOpen(false)}>Закрыть</Tile>}>
      {amount != null && amount > 0 ? <Text style={styles.amount}>{money(amount)}</Text> : null}
      <PaperView style={styles.large}><QrCodeImage uri={url} /></PaperView>
    </PosDialog> : null}
  </>;
  return (
    <View style={styles.box}>
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)}>
        <Text style={styles.summary} translate>Показать QR-код для оплаты</Text>
      </FastPressable>
      {open ? <PaperView style={styles.tile}>
        <QrCodeImage uri={url} />
      </PaperView> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // mt-3 rounded-lg border px-3 py-2; the image mx-auto mt-3 size-48 rounded-md bg-paper p-2.
  box: { marginTop: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  summary: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', color: colors.primary },
  link: { paddingVertical: 8 },
  amount: { textAlign: 'center', fontSize: 30, lineHeight: 36, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  large: { alignSelf: 'center', width: '100%', maxWidth: 352, aspectRatio: 1, borderRadius: 12, padding: 12, backgroundColor: '#FFFFFF' },
  tile: { alignSelf: 'center', width: 192, maxWidth: '100%', height: 192, marginTop: 12, borderRadius: 6, padding: 8, backgroundColor: '#FFFFFF' },
});
