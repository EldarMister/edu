// Shared pieces of the PWA modifier panel (warehouse/ModifierDraftFields.tsx, modifier-poster-layout.css):
// the portion set and the modifier sets read as one table with the composition's metrics — 38px controls,
// 9px above and below, 12px between columns. On a tablet a set is that table (scrolled sideways when it does not fit,
// as the PWA's overflow-x); on a phone every row is a block, as the PWA record cards, without dragging: arrows move a row.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, type DimensionValue, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Alert, Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';

/** The wide table from a tablet on; below it the rows are blocks. */
export function useWideModifiers() {
  return useWindowDimensions().width >= 768;
}

export type ModifierColumn = {
  key: string;
  label: string;
  /** Hidden heading (the PWA sr-only «Действия»). */
  hidden?: boolean;
  width?: DimensionValue;
  align?: 'right';
  /** A «?» after the heading; a tap shows it, as the PWA tooltip. */
  hint?: string;
};

function columnStyle(column: ModifierColumn): ViewStyle {
  return column.width == null ? { flex: 1, minWidth: 0 } : { width: column.width };
}

/** The table of a set: headings and rows of fixed columns, wider than the panel only when it must be. */
export function ModifierTable({ label, columns, minWidth, children }: {
  label: string; columns: readonly ModifierColumn[]; minWidth: number; children: ReactNode;
}) {
  const t = useT();
  const [room, setRoom] = useState(0);
  const width = Math.max(room, minWidth);
  return <View accessibilityLabel={label} onLayout={(event) => setRoom(Math.round(event.nativeEvent.layout.width))}>
    <ScrollView horizontal scrollEnabled={room > 0 && width > room + 1} showsHorizontalScrollIndicator={width > room + 1}
      keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      <View style={{ width }}>
        <View style={styles.headRow}>
          {columns.map((column) => <View key={column.key} style={[styles.headCell, columnStyle(column), column.align === 'right' && styles.right]}>
            {column.hidden ? null : <View style={styles.headLabel}>
              <Text style={styles.th} translate>{column.label}</Text>
              {column.hint ? <FastPressable accessibilityRole="button" accessibilityLabel={t(column.hint)} hitSlop={8}
                onPress={() => Alert.alert(column.label, column.hint)} style={styles.hint}>
                <Text style={styles.hintText}>?</Text>
              </FastPressable> : null}
            </View>}
          </View>)}
        </View>
        {children}
      </View>
    </ScrollView>
  </View>;
}

export function ModifierTableRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export function ModifierCell({ column, faded = false, children, style }: {
  column: ModifierColumn; faded?: boolean; children?: ReactNode; style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.cell, columnStyle(column), column.align === 'right' && styles.right, faded && styles.hiddenFromSale, style]}>{children}</View>;
}

/** A row on a phone: a grey block like a composition row, its cells two in a line with their headings above. */
export function ModifierBlock({ label, actions, faded = false, children }: { label: string; actions: ReactNode; faded?: boolean; children: ReactNode }) {
  return <View style={styles.block}>
    <View style={styles.blockHead}>
      <Text style={[styles.blockLabel, styles.flex]} translate>{label}</Text>
      {actions}
    </View>
    {faded ? <View style={[styles.blockBody, styles.hiddenFromSale]}>{children}</View> : children}
  </View>;
}

export function ModifierBlockCell({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <View style={[styles.blockCell, wide && styles.blockCellWide]}>
    <Text style={styles.blockLabel} translate>{label}</Text>
    {children}
  </View>;
}

export function ModifierBlockGrid({ children }: { children: ReactNode }) {
  return <View style={styles.blockGrid}>{children}</View>;
}

/** A set heading: its name, how many can be chosen, «Редактировать» and, with several sets, the arrows that move this one. */
export function SetHeader({ name, label, onEdit, disabled, children }: {
  name: string; label: string; onEdit: () => void; disabled: boolean; children?: ReactNode;
}) {
  const t = useT();
  return <View style={styles.setHeading}>
    <Text style={styles.setName}>{name}</Text>
    <Text style={styles.setLabel}>({label})</Text>
    <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Редактировать набор')} «${name}»`} disabled={disabled} hitSlop={6}
      onPress={onEdit} style={[styles.setEdit, disabled && styles.dimmed]}>
      <Text style={styles.link} translate>Редактировать</Text>
    </FastPressable>
    {children ? <View style={styles.setReorder}>{children}</View> : null}
  </View>;
}

function RowButton({ text, label, hint, disabled, onPress, textStyle, compact = false }: {
  text: string; label: string; hint?: string; disabled: boolean; onPress: () => void; textStyle?: StyleProp<TextStyle>; compact?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} disabled={disabled} hitSlop={4}
    onPress={onPress} style={[styles.rowButton, compact && styles.rowButtonCompact]}>
    <Text style={[styles.rowButtonText, textStyle, disabled && styles.dimmed]}>{text}</Text>
  </FastPressable>;
}

/** The arrows that move a row or a whole set; `label` names it: «Лук» or набор «Соусы». */
export function MoveButtons({ index, count, label, disabled, onMove, compact }: {
  index: number; count: number; label: string; disabled: boolean; onMove: (from: number, to: number) => void; compact?: boolean;
}) {
  const t = useT();
  return <>
    <RowButton text="↑" label={`${t('Переместить')} ${label} ${t('выше')}`} disabled={disabled || index === 0} compact={compact}
      onPress={() => onMove(index, index - 1)} />
    <RowButton text="↓" label={`${t('Переместить')} ${label} ${t('ниже')}`} disabled={disabled || index === count - 1} compact={compact}
      onPress={() => onMove(index, index + 1)} />
  </>;
}

/** The row actions: arrows that move a row, the settings «⋯» and the remove «×». */
export function RowButtons({ index, count, label, disabled, onMove, onSettings, settingsLabel, removeHint, onRemove }: {
  index: number; count: number; label: string; disabled: boolean; onMove: (from: number, to: number) => void;
  onSettings?: () => void; settingsLabel?: string; removeHint: string; onRemove: () => void;
}) {
  const t = useT();
  return <View style={styles.rowButtons}>
    {count > 1 ? <MoveButtons index={index} count={count} label={`«${label}»`} disabled={disabled} onMove={onMove} /> : null}
    {onSettings ? <RowButton text="⋯" label={`${t('Настройки')}: ${label}`} hint={settingsLabel && t(settingsLabel)} disabled={disabled} onPress={onSettings} /> : null}
    <RowButton text="×" label={`${t('Удалить')} ${label}`} hint={t(removeHint)} disabled={disabled} onPress={onRemove} textStyle={styles.removeText} />
  </View>;
}

/** Number typed as text so «1,» or «0.» stay while typing; a comma works as the decimal point. */
export function NumberCell({ value, onChange, label, invalid, disabled, suffix, style }: {
  value: number | undefined | null; onChange: (value: number | undefined) => void; label: string;
  invalid?: boolean; disabled?: boolean; suffix?: string; style?: StyleProp<ViewStyle>;
}) {
  const [text, setText] = useState<string>();
  const shown = text ?? (value == null ? '' : String(value).replace('.', ','));
  return <View style={[styles.numberCell, style]}>
    <TextInput accessibilityLabel={label} keyboardType="decimal-pad" editable={!disabled} value={shown}
      style={[styles.control, styles.number, invalid && styles.invalid, disabled && styles.controlDisabled]}
      onBlur={() => setText(undefined)} onChangeText={(next) => {
        if (!/^\d{0,9}([,.]\d{0,3})?$/.test(next)) return;
        setText(next);
        const number = Number(next.replace(',', '.'));
        onChange(next !== '' && Number.isFinite(number) ? number : undefined);
      }} />
    {suffix ? <Text style={styles.suffix}>{suffix}</Text> : null}
  </View>;
}

/** Text controls of the table: 38px high, a 4px corner, 13px text. */
export const modifierControls = StyleSheet.create({
  control: { height: 38, minHeight: 38, borderWidth: 1, borderColor: colors.border, borderRadius: 4, paddingHorizontal: 10, fontSize: 13,
    color: colors.textPrimary, backgroundColor: colors.white },
  select: { height: 38, borderRadius: 4, paddingHorizontal: 10 },
  selectText: { fontSize: 13 },
  disabled: { opacity: 0.5 },
  invalid: { borderColor: colors.danger },
  note: { marginTop: 3, fontSize: 12, lineHeight: 15, color: colors.textMuted },
  unitText: { fontSize: 13, color: colors.textSecondary },
  muted: { fontSize: 13, color: colors.textMuted },
  link: { fontSize: 13, color: colors.primary },
});

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  right: { alignItems: 'flex-end' },
  headRow: { flexDirection: 'row', alignItems: 'center', minHeight: 35 },
  headCell: { paddingVertical: 8, paddingRight: 12 },
  headLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  th: { fontSize: 12, color: colors.textMuted },
  hint: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  hintText: { fontSize: 10, lineHeight: 12, color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: colors.border },
  cell: { paddingVertical: 9, paddingRight: 12, minWidth: 0 },
  // PWA max-md: a row is a grey block without a border, as the composition rows on a phone.
  block: { gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.background, padding: 10 },
  blockBody: { gap: spacing.sm },
  // PWA tr[data-hidden]: everything but the actions of a modifier that is not on sale.
  hiddenFromSale: { opacity: 0.55 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 28 },
  blockLabel: { fontSize: 12, color: colors.textMuted },
  blockGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.sm },
  blockCell: { flexBasis: '44%', flexGrow: 1, gap: 4, minWidth: 0 },
  blockCellWide: { flexBasis: '100%' },
  setHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8, minHeight: 28 },
  setName: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  setLabel: { fontSize: 13, color: colors.textSecondary },
  setEdit: { minHeight: 22, justifyContent: 'center' },
  setReorder: { flexDirection: 'row' },
  link: { fontSize: 13, color: colors.primary },
  dimmed: { opacity: 0.35 },
  rowButtons: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', minHeight: 38 },
  rowButton: { width: 24, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 3 },
  rowButtonCompact: { height: 28 },
  rowButtonText: { fontSize: 15, color: colors.textMuted },
  removeText: { fontSize: 22, lineHeight: 26, color: colors.textLight },
  numberCell: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  control: modifierControls.control,
  // PWA .modifier-amount: clamp(48px, 5.3vw, 77px).
  number: { flex: 1, minWidth: 44, maxWidth: 77 },
  controlDisabled: { opacity: 0.5 },
  invalid: { borderColor: colors.danger },
  suffix: { fontSize: 13, color: colors.textSecondary },
});
