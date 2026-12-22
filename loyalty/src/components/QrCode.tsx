import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { qrPath } from '@/lib/qr-path';
import { useStrings } from '@/settings';

/** Always black on white, in the dark theme too: a scanner needs plain contrast. */
export function QrCode({ value, size, radius = 0 }: { value: string; size: number; radius?: number }) {
  const t = useStrings();
  const { size: count, path } = useMemo(() => qrPath(value), [value]);
  // Four light modules on each side, as the standard asks.
  const quiet = 4;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t.qrCode}
      style={{ width: size, height: size, borderRadius: radius, backgroundColor: '#FFFFFF' }}
    >
      <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${count + quiet * 2} ${count + quiet * 2}`}>
        <Path d={path} fill="#181818" />
      </Svg>
    </View>
  );
}
