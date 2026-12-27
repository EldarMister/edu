import { ScrollView, View } from '@/components/themed';
import React from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontSize, spacing, TillBlock, useThemedStyle, useTillBlock } from '@/theme';
import { TillDialogsContext, TillSurfaceContext, useThemeVariant } from '@/theme/runtime';
import { AfterLaunch } from '@/features/splash/SplashHold';
import { Text } from './typography';
import { FastPressable } from './FastPressable';
import { PwaIcon } from './PwaIcon';
import { SheetPortal, useSheetPortalViewportHeight } from './SheetPortal';
import { HandPointer } from '@/features/hand-control/HandPointer';
import { HandTargetModal } from '@/features/hand-control/targets';
import { PanelCloseContext, type PanelController } from './bottom-panel/context';
import { PanelMotionContext, PanelScrollView, PanelFlatList } from './bottom-panel/scroll';
import { keyboardEasing, panelEasing, useBottomPanel, useBottomPanelPan } from './bottom-panel/useBottomPanel';
import { remainingKeyboardOverlap, STEP_DURATION } from './bottom-panel/geometry';

export { PanelScrollView, PanelFlatList } from './bottom-panel/scroll';
export { useBottomPanelClose, useBottomPanelHistory, useBottomPanelController, PanelScreenBoundary } from './bottom-panel/context';
export { useBottomPanel } from './bottom-panel/useBottomPanel';

export type BottomPanelProps = {
  visible: boolean; onClose: () => void; onDismiss?: () => void;
  canClose?: () => boolean;
  controller?: PanelController;
  closeActions?: readonly (() => void)[];
  children: React.ReactNode; title?: string; headerContent?: React.ReactNode; footer?: React.ReactNode; overlay?: React.ReactNode;
  expanded?: boolean; fullScreen?: boolean; dismissible?: boolean; persistent?: boolean; containerHeight?: number;
  handlePlacement?: 'outside' | 'inside'; hideHeader?: boolean; hideHandle?: boolean; draggable?: boolean; bodyDraggable?: boolean;
  inline?: boolean; contentKey?: string; presentation?: 'bottom' | 'center' | 'dialog';
  centerInViewport?: boolean;
  /**
   * PWA Modal width (max-w-*): a bottom sheet below `dialogFrom` (sm, 640) and a centred dialog with all corners
   * rounded and no handle from it. Terminal dialogs pass `dialogFrom={768}` (md).
   */
  modal?: number; dialogFrom?: number;
  /** pos.css .receipt-modal, .packaging-modal: on the cash desk this dialog is a flat dark block with the till's buttons. */
  till?: boolean;
  /** Space below the safe top edge for a top-aligned modal dialog. */
  modalTopInset?: number;
  ownerKey?: string;
  bodyStyle?: ViewStyle; panelStyle?: ViewStyle; footerStyle?: ViewStyle;
  maxHeight?: ViewStyle['maxHeight']; bottomInset?: number; paddingBottomInset?: number;
  /** Compatibility flags; expanded is preferred for new panels. */
  fillBody?: boolean; sheet?: boolean; backdropColor?: string;
  openingMotion?: 'radio';
};

function containsScroller(node: React.ReactNode): boolean {
  return React.Children.toArray(node).some(child => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return false;
    const type = child.type as { displayName?: string; name?: string };
    return child.type === ScrollView || child.type === PanelScrollView || child.type === PanelFlatList || /ScrollView|FlatList|SectionList|VirtualizedList/.test(type.displayName ?? type.name ?? '') || containsScroller(child.props.children);
  });
}

/** Each completed dismissal releases native modal/gesture state for the next visit. */
export function BottomPanel(props: BottomPanelProps) {
  const [presence, setPresence] = React.useState({ retained: props.visible, generation: 0 });
  React.useLayoutEffect(() => {
    if (props.visible) setPresence(old => old.retained ? old : { ...old, retained: true });
  }, [props.visible]);
  const onDismiss = React.useCallback(() => {
    setPresence(old => ({ retained: false, generation: old.generation + 1 }));
    props.onDismiss?.();
  }, [props.onDismiss]);
  return props.visible || presence.retained
    ? <BottomPanelSession key={presence.generation} {...props} onDismiss={onDismiss} /> : null;
}

function BottomPanelSession({ visible, onClose, onDismiss, inline = false, persistent = false, expanded,
  fillBody = false, draggable = true, handlePlacement = 'inside', containerHeight, controller, ...current }: BottomPanelProps) {
  const id = React.useId();
  const parent = React.useContext(PanelCloseContext);
  const insets = useSafeAreaInsets();
  const dimensions = useWindowDimensions();
  const portalHeight = useSheetPortalViewportHeight();
  const rootRef = React.useRef<View>(null), handPanelRef = React.useRef<View>(null);
  const [container, setContainer] = React.useState({ y: 0, height: dimensions.height });
  const [keyboardY, setKeyboardY] = React.useState<number | null>(null);
  const snapshot = React.useRef(current);
  if (visible) snapshot.current = current;
  const content = visible ? current : snapshot.current;
  const full = content.fullScreen || (expanded ?? fillBody);
  const tillSurface = React.useContext(TillSurfaceContext);
  // The dialogs opened from the till's profile are flat as the profile itself (.pos-profile .card).
  const insideBlock = !!useTillBlock();
  // PWA Modal onTill(): any dialog of the cash desk; a full-screen window and the radio keep their own look.
  const tillDialog = React.useContext(TillDialogsContext) && !content.fullScreen && !persistent && content.openingMotion !== 'radio';
  const flat = (content.till || insideBlock || tillDialog) && tillSurface ? { backgroundColor: tillSurface.dark } : null;
  // pos.css darkens what lies under a dialog of the black till more than the app's .modal-backdrop.
  const dim = useThemeVariant() === 'till' ? 0.72 : 0.4;
  const dismissible = content.dismissible !== false;
  const modalDialog = content.modal != null && dimensions.width >= (content.dialogFrom ?? 640);
  const modalTopInset = modalDialog ? content.modalTopInset : undefined;
  const centered = modalDialog || content.presentation === 'center' || content.presentation === 'dialog';
  const hideHandle = content.hideHandle || modalDialog;
  const local = inline || persistent;
  const { rendered, active, interactive, measure, motion } = useBottomPanel({ id, parent: parent?.id, visible,
    persistent, inline: local, draggable: draggable && !centered && !content.fullScreen && dismissible, dismissible, onClose,
    canClose: content.canClose, onDismiss, ownerKey: current.ownerKey, openingMotion: current.openingMotion });
  const headerPan = useBottomPanelPan(motion);
  const handlePan = useBottomPanelPan(motion);
  const close = React.useCallback(() => motion.close(), [motion.close]);
  React.useLayoutEffect(() => {
    if (!controller) return;
    controller.request.current = close;
    return () => { controller.request.current = null; };
  }, [close, controller?.request]);
  const closeContext = React.useMemo(() => ({ id, onClose, close, closeActions: content.closeActions }), [close, content.closeActions, id, onClose]);
  const measureContainer = React.useCallback(() => {
    const view = rootRef.current;
    view?.measureInWindow((_x, y, _width, height) => {
      if (rootRef.current !== view) return;
      if (height > 0) setContainer(old => old.y === y && old.height === height ? old : { y, height });
    });
  }, []);
  React.useEffect(() => {
    if (!rendered) return;
    setKeyboardY(Keyboard.metrics()?.screenY ?? null);
    const show = Keyboard.addListener('keyboardDidShow', event => { setKeyboardY(event.endCoordinates.screenY); measureContainer(); });
    const hide = Keyboard.addListener('keyboardDidHide', () => { setKeyboardY(null); measureContainer(); });
    return () => { show.remove(); hide.remove(); };
  }, [measureContainer, rendered]);

  const overlap = Platform.OS === 'android' && keyboardY !== null ? remainingKeyboardOverlap(container.y, container.height, keyboardY) : 0;
  const actualHeight = containerHeight ?? (inline && portalHeight > 0 ? portalHeight : container.height);
  // A centred dialog keeps 16 above and below (PWA Modal sm:p-4; terminal-dialog max-height: calc(100dvh - 2rem)).
  // modalTopInset pins the dialog to the top with that inset instead (finance dialogs).
  const safeTop = Math.max(0, insets.top - container.y);
  const dialogGap = modalDialog && modalTopInset === undefined ? 16 : 0;
  const edgeGap = modalDialog ? 16 : 24;
  const topGap = content.fullScreen ? safeTop
    : modalTopInset !== undefined ? safeTop + modalTopInset
    : Math.max(edgeGap, insets.top + edgeGap - container.y);
  const outsideHandle = !hideHandle && handlePlacement === 'outside';
  const available = Math.max(1, actualHeight - topGap - dialogGap - (content.bottomInset ?? 0) - overlap);
  const requestedHeight = typeof content.maxHeight === 'number' ? content.maxHeight
    : typeof content.maxHeight === 'string' && content.maxHeight.endsWith('%') ? actualHeight * parseFloat(content.maxHeight) / 100 : available;
  // The map's persistent compact card alone has a 52% cap.
  const maximum = Math.min(available, persistent ? actualHeight * 0.52 : requestedHeight);
  // A centred dialog does not reach the edge of the screen: 12 below its body or its buttons, as in the PWA.
  const bottomPadding = modalDialog ? content.paddingBottomInset ?? (content.footer ? 4 : 0)
    : Math.max(content.paddingBottomInset ?? insets.bottom, content.fullScreen ? 0 : 10);
  const radioMotion = content.openingMotion === 'radio';
  // The keyboard lifts the panel in a glide instead of one jump: the panel's height changes at once, its position
  // follows in the keyboard's rhythm. A centred dialog rises by half (it stays centred above the keyboard), a
  // top-aligned one only gets shorter.
  const liftShare = modalTopInset !== undefined ? 0 : centered && (content.centerInViewport || modalDialog) ? 0.5 : 1;
  const liftTarget = overlap * liftShare;
  const lift = useSharedValue(liftTarget);
  React.useEffect(() => {
    lift.value = motion.reduceMotion ? liftTarget
      : withTiming(liftTarget, { duration: liftTarget > lift.value ? 260 : 220, easing: keyboardEasing });
  }, [lift, liftTarget, motion.reduceMotion]);
  const liftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  const animation = useAnimatedStyle(() => {
    const translateY = motion.offset.value;
    if (!radioMotion || motion.closing.value || motion.reduceMotion) {
      return { opacity: motion.measured.value ? 1 : 0, transform: [{ translateY }] };
    }
    const distance = Math.max(1, motion.travel.value - 24);
    const scaleX = interpolate(translateY, [0, distance], [1, 0.96], Extrapolation.CLAMP);
    const scaleY = interpolate(translateY, [-6, 0, distance], [1.015, 1, 0.92], Extrapolation.CLAMP);
    // Reanimated sends these transforms directly to the native view. Offset the
    // scale around its center so the radio's bottom edge stays at its origin.
    const bottomAlignedY = translateY + distance * (1 - scaleY) / 2;
    return { opacity: motion.measured.value ? 1 : 0,
      transform: [{ translateY: bottomAlignedY }, { scaleX }, { scaleY }] };
  });
  const backdrop = useAnimatedStyle(() => ({
    opacity: persistent ? 0 : dim * (1 - Math.min(1, Math.max(0, motion.offset.value / motion.travel.value))),
  }));

  const step = useSharedValue(0);
  const lastStep = React.useRef(content.contentKey ?? content.title);
  React.useEffect(() => {
    const key = content.contentKey ?? content.title;
    if (lastStep.current !== key) {
      lastStep.current = key; cancelAnimation(step);
      step.value = motion.reduceMotion ? 0 : 32;
      if (!motion.reduceMotion) step.value = withTiming(0, { duration: STEP_DURATION, easing: panelEasing });
    }
  }, [content.contentKey, content.title, motion.reduceMotion, step]);
  const stepStyle = useAnimatedStyle(() => ({ transform: [{ translateY: step.value }] }));
  const bodyStyle = useThemedStyle(content.bodyStyle);
  if (!rendered) return null;

  // PWA Modal: a full-screen window has no grab bar.
  const handle = hideHandle || content.fullScreen ? null : (
    <GestureDetector gesture={handlePan}>
      <View collapsable={false} style={styles.handleBand}>
        <FastPressable testID="bottom-panel-handle" onPress={close} accessibilityRole="button" accessibilityLabel="Закрыть панель" style={styles.handleTouch}>
          <View style={styles.handle} />
        </FastPressable>
      </View>
    </GestureDetector>
  );
  const header = content.headerContent ?? (content.title ? <View style={styles.header}>
    <Text style={styles.title} translate>{content.title}</Text>
    <FastPressable onPress={close} disabled={!dismissible} accessibilityLabel="Закрыть" hitSlop={12} style={styles.close}>
      <PwaIcon name="close" size={20} color={colors.textLight} />
    </FastPressable>
  </View> : null);
  const body = containsScroller(content.children) ? content.children : <PanelScrollView style={styles.scroll}
    keyboardShouldPersistTaps="handled">{content.children}</PanelScrollView>;
  const bodyMotion = content.bodyDraggable === false ? { ...motion, draggable: false } : motion;
  const { width: panelWidth, maxWidth, alignSelf, height: _height, maxHeight: _maxHeight, ...surfaceStyle } = content.panelStyle ?? {};
  const hasOverlay = !!content.overlay;

  const panel = <HandTargetModal><PanelCloseContext.Provider value={closeContext}><PanelMotionContext.Provider value={bodyMotion}>
    <GestureHandlerRootView style={styles.root} pointerEvents={interactive ? 'box-none' : 'none'}
      accessibilityElementsHidden={!interactive} importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}>
      <View ref={rootRef} collapsable={false} style={styles.root} pointerEvents={hasOverlay ? 'none' : 'box-none'}
        accessibilityElementsHidden={hasOverlay} importantForAccessibility={hasOverlay ? 'no-hide-descendants' : 'auto'} onLayout={measureContainer}>
        {!persistent ? <Animated.View pointerEvents={active ? 'auto' : 'none'} style={[styles.backdrop, backdrop]}>
          <FastPressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Закрыть панель" handExclude={handPanelRef} />
        </Animated.View> : null}
        <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, liftStyle]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={container.y}
          pointerEvents="box-none" style={[styles.viewport, centered && (content.centerInViewport || modalDialog) && styles.centered,
            modalTopInset !== undefined && styles.topAligned,
            { bottom: (content.bottomInset ?? 0) + (liftShare === 0 ? overlap : 0), paddingTop: topGap, paddingBottom: dialogGap }]}>
          <Animated.View ref={handPanelRef} collapsable={false} accessibilityViewIsModal={!persistent && active}
            accessibilityElementsHidden={!active} importantForAccessibility={active ? 'yes' : 'no-hide-descendants'}
            pointerEvents={active ? 'auto' : 'none'} onLayout={event => measure(event.nativeEvent.layout.height)}
            style={[styles.panel, { maxHeight: maximum, width: panelWidth ?? (content.fullScreen ? '100%'
              // PWA Modal keeps px-4 beside a dialog at every width, also when dialogFrom drops below 600.
              : modalDialog ? Math.min(dimensions.width - 32, content.modal ?? 720)
              : dimensions.width >= 600 ? Math.min(dimensions.width - 32, Math.max(720, content.modal ?? 0)) : '100%'), maxWidth: maxWidth ?? content.modal, alignSelf: alignSelf ?? 'center' },
              full && { height: maximum }, content.presentation === 'center' && { maxWidth: 300 }, animation]}>
            {outsideHandle ? handle : null}
            {/* PWA Modal: .card rounded-2xl (16) with the bottom corners square; a panel style may still override it. */}
            <View style={[styles.surface, { borderTopLeftRadius: content.fullScreen ? 0 : 16, borderTopRightRadius: content.fullScreen ? 0 : 16 },
              modalDialog && styles.dialogSurface, surfaceStyle, flat && [styles.tillSurface, flat], { flexShrink: 1, minHeight: 0 }, full && styles.fill]}>
              <TillBlock active={!!flat}>
              {handlePlacement === 'inside' ? handle : null}
              {!content.hideHeader ? <GestureDetector gesture={headerPan}><View collapsable={false}>
                {header}
              </View></GestureDetector> : null}
              <Animated.View style={[styles.body, full && styles.fill, bodyStyle, stepStyle]}>{body}</Animated.View>
              {content.footer ? <View style={[styles.footer, content.footerStyle, flat]}><TillBlock active={!!flat} footer>{content.footer}</TillBlock></View> : null}
              <View style={{ height: bottomPadding, flexShrink: 0 }} />
              </TillBlock>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
        </Animated.View>
      </View>
      {content.overlay}
      <HandPointer />
    </GestureHandlerRootView>
  </PanelMotionContext.Provider></PanelCloseContext.Provider></HandTargetModal>;
  if (persistent) return <View style={StyleSheet.absoluteFill} pointerEvents="box-none">{panel}</View>;
  if (inline) return <SheetPortal>{panel}</SheetPortal>;
  // A native window would open above the launch animation: such a panel shows up once it is gone.
  return <AfterLaunch><Modal visible transparent animationType="none" statusBarTranslucent hardwareAccelerated
    supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
    onRequestClose={close}>{panel}</Modal></AfterLaunch>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  viewport: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', alignItems: 'center', overflow: 'hidden' },
  centered: { justifyContent: 'center' },
  topAligned: { justifyContent: 'flex-start' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  panel: { alignSelf: 'center', flexShrink: 1 },
  surface: { backgroundColor: colors.card, overflow: 'hidden' },
  // .card rounded-2xl border border-border.
  dialogSurface: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16, borderWidth: 1, borderColor: colors.border },
  tillSurface: { borderWidth: 0, borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 },
  fill: { flex: 1, minHeight: 0 },
  handleBand: { height: 28, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  handleTouch: { width: 88, height: '100%', alignItems: 'center', justifyContent: 'center' },
  handle: { width: 34, height: 4, borderRadius: 2, backgroundColor: colors.slate300 },
  // PWA Modal title bar: border-b px-5 py-3, text-base font-semibold, 20px close icon.
  header: { paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  // The icon's own size keeps the bar 49 high; hitSlop makes the touch target 44.
  close: { width: 20, height: 24, alignItems: 'center', justifyContent: 'center' },
  body: { flexShrink: 1, minHeight: 0, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  scroll: { flexShrink: 1, minHeight: 0 },
  footer: { backgroundColor: colors.card, zIndex: 1, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
});
