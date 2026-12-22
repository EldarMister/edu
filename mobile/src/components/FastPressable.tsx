import React from 'react';
import { Pressable, type ViewInstance, type PressableStateCallbackType } from 'react-native';
import { useT } from '@/lib/i18n';
import { useHandTarget, type HandPressableProps } from '@/features/hand-control/targets';
import { PanelCloseContext } from './bottom-panel/context';
import { useThemeVariant } from '@/theme/runtime';
import { themeStyle } from '@/theme/palette';

/**
 * Pressable without Android ripple/touch delay. Use for all app chrome,
 * popup rows, list actions and controls where the PWA has immediate taps.
 *
 * No `android_ripple` unless a caller asks for one: even a transparent ripple turns on
 * native press handling (hotspot and pressed state on every touch), which leaves a grey
 * press highlight on some Android skins and costs three native calls per tap.
 */
export const FastPressable = React.forwardRef<ViewInstance, HandPressableProps>(function FastPressable(
  { unstable_pressDelay, accessibilityLabel, accessibilityHint, handTargetKey, handExclude, ...props },
  ref,
) {
  const t = useT();
  const mode = useThemeVariant();
  const themedStyle = React.useMemo(() => {
    const style = props.style;
    return typeof style === 'function'
      ? (state: PressableStateCallbackType) => themeStyle(style(state), mode)
      : themeStyle(style, mode);
  }, [props.style, mode]);
  const panel = React.useContext(PanelCloseContext);
  const closeAction = props.onPress && panel?.closeActions?.includes(props.onPress as () => void);
  const onPress = panel && (props.onPress === panel.onClose || closeAction) ? panel.close : props.onPress;
  const targetRef = useHandTarget({ ...props, onPress, accessibilityLabel, handTargetKey, handExclude }, ref);
  return (
    <Pressable
      ref={targetRef}
      unstable_pressDelay={unstable_pressDelay ?? 0}
      {...props}
      style={themedStyle}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined}
      accessibilityHint={accessibilityHint ? t(accessibilityHint) : undefined}
    />
  );
});
