import * as React from 'react';
import { Text } from 'react-native-web';
import glyphs from 'edu:ionicons-glyphs';
type Props = { name: string; size?: number; color?: string; style?: object } & Record<string, unknown>;
const Ionicons = Object.assign(React.forwardRef<unknown, Props>(function Ionicons({ name, size = 12, color, style, ...props }, ref) {
  const code = (glyphs as Record<string, number>)[name];
  return <Text ref={ref} selectable={false} {...props} style={[{ fontFamily: 'ionicons', fontSize: size, lineHeight: size, color, fontWeight: 'normal' }, style]}>{code ? String.fromCodePoint(code) : ''}</Text>;
}), { glyphMap: glyphs, font: {}, loadFont: async () => undefined });
export { Ionicons };
export default Ionicons;
