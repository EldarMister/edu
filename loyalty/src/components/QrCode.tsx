import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { qrPath } from '@/lib/qr-path';

const INK = '#181818';
/** White modules on each side, as the standard asks. */
const QUIET = 4;

/** Always black on white, in the dark theme too: a scanner needs plain contrast. */
export function QrCode({ value, size, radius = 0, label }: {
  value: string;
  size: number;
  radius?: number;
  label: string;
}) {
  const { size: count, path } = useMemo(() => qrPath(value), [value]);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ width: size, height: size, borderRadius: radius, backgroundColor: '#FFFFFF' }}
    >
      <Svg width={size} height={size} viewBox={`${-QUIET} ${-QUIET} ${count + QUIET * 2} ${count + QUIET * 2}`}>
        <Path d={path} fill={INK} />
      </Svg>
    </View>
  );
}
