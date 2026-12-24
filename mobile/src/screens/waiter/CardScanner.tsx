import React from 'react';
import { StyleSheet } from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { colors, fontSize, radius, spacing } from '@/theme';

/** The camera that reads the QR code of a guest's ordo + card (PWA CheckoutClient CardScanner): eight digits, nothing else. */
export function CardScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const [allowed, setAllowed] = React.useState<boolean>();
  const read = React.useRef(false);
  React.useEffect(() => {
    let mounted = true;
    void Camera.requestCameraPermissionsAsync().then(({ granted }) => granted, () => false).then((granted) => { if (mounted) setAllowed(granted); });
    return () => { mounted = false; };
  }, []);
  return <View style={styles.box}>
    {allowed === false ? <Text translate accessibilityRole="alert" style={styles.failed}>Камера недоступна. Введите номер под QR-кодом.</Text>
      : <View style={styles.frame}>
        {allowed ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onMountError={() => setAllowed(false)}
          onBarcodeScanned={({ data }) => {
            const code = data.trim();
            if (read.current || !/^\d{8}$/.test(code)) return;
            read.current = true;
            onCode(code);
          }} /> : null}
      </View>}
    <Button title="Закрыть камеру" variant="secondary" size="md" onPress={onClose} />
  </View>;
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  // PWA: aspect-[4/3] rounded-xl bg-black.
  frame: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000000' },
  failed: { fontSize: fontSize.sm, color: colors.danger },
});
