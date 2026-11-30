import React from 'react';
import { Modal, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { sheetTiming } from '@/components/motion';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { useT } from '@/lib/i18n';
import { colors, useThemeColor, useThemedStyle } from '@/theme';
import { AdminIcon, type AdminIconName } from './adminIcons';
import { ToolButton } from './WorkspaceHeader';

type Anchor = { x: number; y: number; width: number; height: number };

/**
 * PWA ColumnPopover + ColumnButton/FilterVisibility trigger: an icon tool button that opens a 270px
 * checkbox panel under it with a title and a «Сбросить» footer.
 */
export function ColumnMenu({ label = 'Столбцы', title = 'Отображать столбцы', icon = 'columns', align = 'end', onReset, children, trigger }: {
  label?: string;
  title?: string;
  icon?: AdminIconName;
  align?: 'start' | 'end';
  onReset?: () => void;
  children: React.ReactNode;
  /** Custom trigger (filter visibility uses a bordered square); receives the open handler. */
  trigger?: (open: () => void, expanded: boolean) => React.ReactNode;
}) {
  const t = useT();
  const screen = useWindowDimensions();
  const surface = useThemedStyle(styles.panel);
  const anchorRef = React.useRef<View>(null);
  const [anchor, setAnchor] = React.useState<Anchor | null>(null);
  const [open, setOpen] = React.useState(false);
  useRadioOverlayBlocker(open);
  const show = () => {
    anchorRef.current?.measureInWindow((x, y, width, height) => { setAnchor({ x, y, width, height }); setOpen(true); });
  };
  const gap = 10;
  const width = Math.min(270, screen.width - 2 * gap);
  const left = anchor ? Math.max(gap, Math.min(align === 'start' ? anchor.x : anchor.x + anchor.width - width, screen.width - width - gap)) : gap;
  const below = anchor ? screen.height - anchor.y - anchor.height - 2 * gap : 0;
  const above = anchor ? anchor.y - 2 * gap : 0;
  const openAbove = below < 320 && above > below;
  const pointer = anchor ? Math.min(width - 16, Math.max(16, anchor.x + anchor.width / 2 - left)) : 16;

  return <>
    <View ref={anchorRef} collapsable={false}>
      {trigger ? trigger(() => open ? setOpen(false) : show(), open)
        : <ToolButton icon={<AdminIcon name={icon} size={20} color={colors.primary} />} label={label} disclosure expanded={open}
          onPress={() => open ? setOpen(false) : show()} />}
    </View>
    <Modal visible={open && !!anchor} transparent animationType="none" onRequestClose={() => setOpen(false)}>
      <FastPressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Закрыть" />
      {anchor ? <Animated.View entering={FadeIn.duration(sheetTiming.enterMs)} accessibilityViewIsModal accessibilityLabel={t(title)}
        style={[surface, { width, left, maxHeight: Math.max(160, openAbove ? above : below) },
          openAbove ? { bottom: screen.height - anchor.y + gap } : { top: anchor.y + anchor.height + gap }]}>
        <View style={[styles.pointer, openAbove ? styles.pointerBelow : styles.pointerAbove, { left: pointer - 5 }]} />
        <Text style={styles.title} accessibilityRole="header" translate>{title}</Text>
        <ScrollView style={styles.options} contentContainerStyle={styles.optionsContent} bounces={false}>{children}</ScrollView>
        {onReset ? <View style={styles.footer}>
          <FastPressable style={styles.reset} accessibilityRole="button" onPress={onReset}>
            <ResetIcon />
            <Text style={styles.resetText} translate>Сбросить</Text>
          </FastPressable>
        </View> : null}
      </Animated.View> : null}
    </Modal>
  </>;
}

function ResetIcon() {
  const mapColor = useThemeColor();
  return <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
    <Path d="M7 8a7 7 0 1 1-1.5 8M7 4v4h4" stroke={mapColor(colors.primary)} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}

export function ColumnCheckbox({ checked, disabled, onChange, children }: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  children: string;
}) {
  return <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled: !!disabled }} disabled={disabled}
    onPress={() => onChange(!checked)} style={styles.checkbox}>
    <View style={[styles.box, checked && styles.boxChecked, checked && disabled && styles.boxDisabled]}>
      {checked ? <View style={[styles.tick, disabled && styles.tickDisabled]} /> : null}
    </View>
    <Text style={styles.checkboxText} translate>{children}</Text>
  </FastPressable>;
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10,
    backgroundColor: colors.card, shadowColor: '#0F172A', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  pointer: { position: 'absolute', width: 10, height: 10, backgroundColor: colors.card, borderColor: colors.border,
    borderLeftWidth: 1, borderTopWidth: 1, transform: [{ rotate: '45deg' }] },
  pointerAbove: { top: -6 },
  pointerBelow: { bottom: -6, transform: [{ rotate: '225deg' }] },
  title: { paddingTop: 13, paddingBottom: 12, paddingHorizontal: 1, borderBottomWidth: 1, borderBottomColor: colors.border,
    fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  options: { flexGrow: 0 },
  optionsContent: { paddingVertical: 5 },
  footer: { alignItems: 'center', paddingVertical: 7, borderTopWidth: 1, borderTopColor: colors.border },
  reset: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 6, paddingHorizontal: 10 },
  resetText: { fontSize: 14, fontWeight: '500', color: colors.primary },
  checkbox: { minHeight: 37, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 2 },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
    alignItems: 'center', justifyContent: 'center' },
  boxChecked: { borderColor: 'transparent', backgroundColor: colors.primary },
  boxDisabled: { borderColor: colors.border, backgroundColor: 'rgba(100, 116, 139, 0.24)' },
  tick: { width: 5, height: 9, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.white, transform: [{ translateY: -1 }, { rotate: '45deg' }] },
  tickDisabled: { borderColor: colors.textMuted },
  checkboxText: { flex: 1, fontSize: 14, lineHeight: 19, color: colors.textPrimary },
});
