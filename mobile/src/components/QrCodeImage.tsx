import React from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';

/** Downloads the code ahead of the payment screen, so it shows at once when the waiter picks QR. */
export function prefetchQrCode(uri: string | null | undefined) {
  if (uri?.startsWith('http')) void Image.prefetch(uri).catch(() => undefined);
}

/**
 * The payment QR on its white tile. Android shows a network image at full size unless told to resize it, and
 * a large upload (a 4000 px scan or a phone photo) then stays a blank white square: the code is decoded at the
 * tile's size instead. While it loads there is a spinner; when it fails the tile says so and retries on a tap.
 */
export function QrCodeImage({ uri, label = 'QR-код для оплаты' }: { uri: string; label?: string }) {
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = React.useState(0);

  React.useEffect(() => {
    setState('loading');
    setRetry(0);
  }, [uri]);

  // A retry asks again past any cached failure; a data URL has nothing to fetch again.
  const source = React.useMemo(() => ({
    uri: retry > 0 && uri.startsWith('http') ? `${uri}${uri.includes('?') ? '&' : '?'}retry=${retry}` : uri,
  }), [retry, uri]);

  return (
    <View style={styles.box}>
      <Image
        key={retry}
        source={source}
        style={styles.image}
        resizeMode="contain"
        resizeMethod="resize"
        fadeDuration={120}
        accessibilityLabel={label}
        onLoad={() => setState('ready')}
        onError={() => setState('error')}
      />
      {state === 'loading' ? <ActivityIndicator color="#6B7280" /> : null}
      {state === 'error' ? (
        <FastPressable
          accessibilityRole="button"
          style={styles.error}
          onPress={() => {
            setState('loading');
            setRetry((value) => value + 1);
          }}
        >
          <Text style={styles.errorTitle} translate>Не удалось показать QR-код</Text>
          <Text style={styles.errorHint} translate>Нажмите, чтобы повторить</Text>
        </FastPressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  image: { ...StyleSheet.absoluteFillObject },
  // The tile is white in both themes, so the text keeps dark colours.
  error: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 12, backgroundColor: '#FFFFFF' },
  errorTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: '#111827', textAlign: 'center' },
  errorHint: { marginTop: 4, fontSize: 13, lineHeight: 18, color: '#6B7280', textAlign: 'center' },
});
