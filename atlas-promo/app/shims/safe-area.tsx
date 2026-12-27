import * as React from 'react';
import { StyleSheet, View } from 'react-native-web';
// The simulated phone: a status bar with a camera cut-out above, a gesture bar below.
const insets = { top: 48, right: 0, bottom: 24, left: 0 };
export const SafeAreaInsetsContext = React.createContext(insets);
export const initialWindowMetrics = { insets, frame: { x: 0, y: 0, width: 390, height: 844 } };
export const SafeAreaProvider = ({ children, style }: { children: React.ReactNode; style?: object }) => <View style={[{ flex: 1 }, style]}>{children}</View>;
export const useSafeAreaInsets = () => insets;
export function useSafeAreaFrame() {
  const size = React.useSyncExternalStore(change => { addEventListener('resize', change); return () => removeEventListener('resize', change); }, () => `${innerWidth}x${innerHeight}`);
  return React.useMemo(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }), [size]);
}
type Edge = keyof typeof insets;
type Props = { edges?: Edge[] | Partial<Record<Edge, string>>; mode?: string; style?: object } & Record<string, unknown>;
export const SafeAreaView = React.forwardRef<unknown, Props>(function SafeAreaView({ edges, mode: _mode, style, ...props }, ref) {
  const on = (edge: Edge) => !edges || (Array.isArray(edges) ? edges.includes(edge) : !!edges[edge] && edges[edge] !== 'off');
  // As on a phone, the inset is added to the screen's own padding and does not replace it.
  const own = (StyleSheet.flatten(style) ?? {}) as Record<string, number | undefined>;
  const pad = (edge: 'Top' | 'Bottom') => own[`padding${edge}`] ?? own.paddingVertical ?? own.padding ?? 0;
  return <View {...props} ref={ref} style={[style, { paddingTop: pad('Top') + (on('top') ? insets.top : 0), paddingBottom: pad('Bottom') + (on('bottom') ? insets.bottom : 0) }]}/>;
});
