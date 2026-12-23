import { createContext, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export interface GlassProps {
  radius: number;
  /** Where the glass lies and how large it is. */
  style?: StyleProp<ViewStyle>;
  /** How its contents are laid out. */
  contentStyle?: StyleProp<ViewStyle>;
  /** For long lists and questions: denser glass, so that they read over anything. */
  calm?: boolean;
  /** For a box in the middle of the screen: denser still, or a black button under it lies across the words as a band. */
  dense?: boolean;
  /** The bar with the tabs and its drop. */
  bar?: boolean;
  children?: ReactNode;
}

/**
 * True while the map is on screen. On Android glass takes a software copy of what lies under it, and the map, drawn by
 * the GPU, is not in that copy: there the glass turns almost solid for the time being.
 */
export const OverMap = createContext<{ overMap: boolean; setOverMap: (value: boolean) => void }>({
  overMap: false,
  setOverMap: () => {},
});
