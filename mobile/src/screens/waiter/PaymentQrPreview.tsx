import { PaperView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { colors, fontSize } from '@/theme';
import React from 'react';
import { StyleSheet } from 'react-native';
import { QrCodeImage } from '@/components/QrCodeImage';

/** PWA PaymentQrPreview: a collapsed «Показать QR-код для оплаты» with a 192 px code on a white tile. */
export function PaymentQrPreview({ url }: { url: string }) {
  const [open, setOpen] = React.useState(false);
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
  tile: { alignSelf: 'center', width: 192, maxWidth: '100%', height: 192, marginTop: 12, borderRadius: 6, padding: 8, backgroundColor: '#FFFFFF' },
});
