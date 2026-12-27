import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Modal, Platform, StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HandTargetModal } from '@/features/hand-control/targets';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { colors, radius } from '@/theme';
import { anchoredFitPosition, anchoredSelectPosition, anchoredSidePosition, type SelectAnchor } from '@/utils/anchoredSelect';
import { FastPressable } from './FastPressable';
import { View } from './themed';

type Viewport = { width: number; height: number };

type Props = {
  label?: string;
  disabled?: boolean;
  buttonStyle: StyleProp<ViewStyle>;
  /** Trigger style while the popup is open; a primary border by default. */
  openStyle?: StyleProp<ViewStyle>;
  width: number;
  height: number;
  /**
   * Size to the content (up to `height`); the popup stays hidden until its height is measured and may grow
   * into the room left on its side of the trigger when the content changes.
   */
  fit?: boolean;
  placement?: 'below' | 'right';
  /** `center` is for a popup below or above the trigger. */
  align?: 'start' | 'center' | 'end';
  /** Space between the trigger and a popup below or above it (PWA Select: 6, mt-2: 8). */
  offset?: number;
  /** A fixed frame instead of the anchored position, e.g. PWA max-sm:fixed max-sm:inset-x-4 max-sm:top-32. */
  frame?: (viewport: Viewport) => { left: number; top: number; width: number } | undefined;
  popupStyle?: StyleProp<ViewStyle>;
  /** Opens once the trigger is laid out, like a PWA field with autoFocus. */
  autoOpen?: boolean;
  /** Called each time the popup is asked to open (from the trigger, autoOpen or the handle). */
  onOpen?: () => void;
  trigger: (open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
};

export type AnchoredDropdownHandle = { open: () => void; close: () => void };

export const AnchoredDropdown = forwardRef<AnchoredDropdownHandle, Props>(function AnchoredDropdown({
  label, disabled = false, buttonStyle, openStyle, width, height, fit = false, placement = 'below', align = 'start', offset = 6,
  frame, popupStyle, autoOpen = false, onOpen, trigger, children,
}, ref) {
  const button = useRef<View>(null);
  const popup = useRef<View>(null);
  const dimensions = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [viewport, setViewport] = useState<Viewport>({ width: dimensions.width, height: dimensions.height });
  const [anchor, setAnchor] = useState<SelectAnchor | null>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const visible = !!anchor && !disabled;
  const request = useRef(0);
  const autoOpened = useRef(false);
  useRadioOverlayBlocker(visible);

  function close() {
    request.current += 1;
    Keyboard.dismiss();
    setAnchor(null);
    setContentHeight(null);
  }

  function measure() {
    const id = ++request.current;
    button.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      if (request.current === id && measuredWidth > 0 && measuredHeight > 0) {
        setAnchor({ x, y, width: measuredWidth, height: measuredHeight });
      }
    });
  }

  function open() {
    if (disabled) return;
    onOpen?.();
    Keyboard.dismiss();
    measure();
  }

  useImperativeHandle(ref, () => ({ open, close }));
  useEffect(() => () => { request.current += 1; }, []);
  useEffect(() => {
    if (disabled) {
      request.current += 1;
      setAnchor(null);
    }
  }, [disabled]);

  const safe = {
    top: Platform.OS === 'ios' ? insets.top : 0,
    bottom: Platform.OS === 'ios' ? insets.bottom : 0,
    left: insets.left,
    right: insets.right,
  };
  const desired = { width, height: fit && contentHeight ? Math.min(contentHeight, height) : height };
  const bottomEdge = viewport.height - safe.bottom - 8;
  let position: ViewStyle | null = null;
  const fixed = anchor ? frame?.(viewport) : undefined;
  if (anchor && fixed) {
    const room = Math.max(1, Math.min(height, bottomEdge - fixed.top));
    position = { left: fixed.left, top: fixed.top, width: fixed.width, ...(fit ? { maxHeight: room } : { height: room }) };
  } else if (anchor && placement === 'right') {
    const side = anchoredSidePosition(anchor, viewport, desired, safe, align === 'end' ? 'end' : 'start');
    position = fit ? { left: side.left, top: side.top, width: side.width, maxHeight: side.height } : side;
  } else if (anchor) {
    const spare = anchor.width - Math.max(anchor.width, width);
    const aligned = align === 'start' ? anchor : { ...anchor, x: anchor.x + (align === 'end' ? spare : spare / 2) };
    // A measured popup may still grow (a filter field was chosen), as the PWA popups sized by their content do.
    position = fit ? anchoredFitPosition(aligned, viewport, { width, maxHeight: height, contentHeight }, safe, offset)
      : anchoredSelectPosition(aligned, viewport, desired, safe, offset);
  }

  return <>
    <FastPressable ref={button} collapsable={false} accessibilityRole="button"
      accessibilityLabel={label} accessibilityState={{ disabled, expanded: visible }} disabled={disabled}
      style={[buttonStyle, visible && (openStyle ?? styles.focus), disabled && styles.disabled]}
      onLayout={autoOpen ? () => {
        if (autoOpened.current) return;
        autoOpened.current = true;
        open();
      } : undefined}
      onPress={() => visible ? close() : open()}>
      {trigger(visible)}
    </FastPressable>
    {visible && position && <Modal transparent hardwareAccelerated animationType="none" onRequestClose={close} onShow={measure}>
      <HandTargetModal>
        <View style={styles.viewport} accessibilityViewIsModal onAccessibilityEscape={close} onLayout={({ nativeEvent }) => {
          const { width: nextWidth, height: nextHeight } = nativeEvent.layout;
          setViewport((current) => current.width === nextWidth && current.height === nextHeight ? current : { width: nextWidth, height: nextHeight });
          measure();
        }}>
          <FastPressable style={StyleSheet.absoluteFill} accessibilityLabel="Закрыть список" accessibilityRole="button"
            onPress={close} handExclude={popup} />
          <View ref={popup} collapsable={false}
            style={[styles.popup, popupStyle, position, fit && !contentHeight && styles.measuring]}
            onLayout={fit ? ({ nativeEvent }) => {
              const next = Math.ceil(nativeEvent.layout.height);
              setContentHeight((current) => current === next ? current : next);
            } : undefined}>
            {children(close)}
          </View>
        </View>
      </HandTargetModal>
    </Modal>}
  </>;
});

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  focus: { borderColor: colors.primary },
  disabled: { opacity: 0.5 },
  measuring: { opacity: 0 },
  popup: {
    position: 'absolute', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
    borderRadius: radius.md, padding: 4, elevation: 12, shadowColor: '#000',
    shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 5 },
  },
});
