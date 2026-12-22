// Shared pieces of the «EDU AI» section: PWA pages/ai/ai.css classes (.ai-tag, .ai-note, .ai-summary, .ai-table, .ai-field,
// NumberField, AiLinkButton) drawn with the same colours, 36px fields and radii as the warehouse and menu.
import React, { createContext, useContext, useState, type ReactNode } from 'react';
import { ScrollView as NativeScrollView, StyleSheet, useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing, useThemeColor, useThemeColors, useThemeMode } from '@/theme';
import { aiParseNumber } from '@/utils/eduAi';
import type { AiLink } from '@/services/api/ai';

/** PWA Sparkle: the EDU AI mark. */
export function Sparkle({ size = 22, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <Path d="M11 3c.5 4.2 3.8 7.5 8 8-4.2.5-7.5 3.8-8 8-.5-4.2-3.8-7.5-8-8 4.2-.5 7.5-3.8 8-8Z" />
    <Path d="M19 2c.2 1.6 1.4 2.8 3 3-1.6.2-2.8 1.4-3 3-.2-1.6-1.4-2.8-3-3 1.6-.2 2.8-1.4 3-3Z" opacity={0.7} />
  </Svg>;
}

/** PWA AiComposer Icon: a 24-box outline; the colour is a theme token. */
export function AiIcon({ d, size = 20, width = 1.9, color = colors.textPrimary }: { d: string; size?: number; width?: number; color?: string }) {
  const mapColor = useThemeColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={mapColor(color)} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
    <Path d={d} />
  </Svg>;
}
export const AI_ICON = {
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  close: 'M6 6l12 12M18 6 6 18',
  send: 'M12 19V5M6 11l6-6 6 6',
  done: 'm5 12.5 4.5 4.5L19 7.5',
  chevronRight: 'm9 5 7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3',
  invoice: 'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  history: 'M3.5 12a8.5 8.5 0 1 0 2.7-6.2L3.5 8.5M3.5 4v4.5H8M12 7.5V12l3.2 2',
  compose: 'M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M18.4 2.9a1.9 1.9 0 0 1 2.7 2.7L13 13.7 9.5 14.5l.8-3.5z',
  copy: 'M11.5 9h6a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 9 17.5v-6A2.5 2.5 0 0 1 11.5 9zM5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5',
  share: 'M12 15V4M8 7.5 12 3.5l4 4M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6',
};

/** .ai-hero-mark: a round mark on the primary → violet gradient. */
export function AiMark({ size, icon }: { size: number; icon: number }) {
  const palette = useThemeColors();
  const id = `ai-mark-${size}`;
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={palette.primary} />
          <Stop offset="1" stopColor="#7A5AF8" />
        </LinearGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
    </Svg>
    <Sparkle size={icon} />
  </View>;
}

export type TagTone = 'muted' | 'ok' | 'warn' | 'bad';

/** .ai-tag: a small pill; the light/dark text colours are the PWA light-dark() pairs. */
export function Tag({ tone = 'muted', children }: { tone?: TagTone; children: ReactNode }) {
  const dark = useThemeMode() === 'dark';
  const color = tone === 'ok' ? (dark ? '#5FD69A' : '#0B7A43') : tone === 'warn' ? (dark ? '#F0C060' : '#8A5A00')
    : tone === 'bad' ? colors.danger : colors.textSecondary;
  return <View style={[styles.tag, TAG_SURFACE[tone]]}>
    <Text style={[styles.tagText, { color }]} numberOfLines={1}>{children}</Text>
  </View>;
}
const TAG_SURFACE: Record<TagTone, ViewStyle> = {
  muted: { backgroundColor: colors.background },
  ok: { backgroundColor: 'rgba(22, 163, 74, 0.13)' },
  warn: { backgroundColor: 'rgba(245, 158, 11, 0.18)' },
  bad: { backgroundColor: 'rgba(239, 68, 68, 0.12)' },
};

/** .ai-note with its --warn / --bad variants. */
export function Note({ tone, children, style }: { tone?: 'warn' | 'bad'; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.note, tone === 'warn' && styles.noteWarn, tone === 'bad' && styles.noteBad, style]}
    accessibilityRole={tone === 'bad' ? 'alert' : undefined}>
    {inline(children)
      ? <Text style={[styles.noteText, tone === 'warn' && styles.noteTextWarn, tone === 'bad' && styles.noteTextBad]}>{children}</Text>
      : children}
  </View>;
}
/** Text and inline Text spans go into one paragraph; blocks (buttons, views) are laid out as they are. */
function inline(children: ReactNode) {
  return React.Children.toArray(children).every((child) => !React.isValidElement(child) || child.type === Text);
}

/** .ai-summary: label/value pairs on the background surface. */
export function Summary({ children }: { children: ReactNode }) {
  return <View style={styles.summary}>{children}</View>;
}
export function SummaryItem({ label, value, extra }: { label: string; value: ReactNode; extra?: ReactNode }) {
  return <View style={styles.summaryItem}>
    <Text style={styles.summaryLabel}>{label}</Text>
    {typeof value === 'string' ? <Text style={styles.summaryValue}>{value}</Text> : value}
    {extra}
  </View>;
}
export function SummarySmall({ children }: { children: ReactNode }) {
  return <Text style={styles.summarySmall}>{children}</Text>;
}

/** .ai-field: the label beside the control from 640px (170px column), above it on a phone. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const wide = width >= 640;
  return <View style={[styles.field, wide && styles.fieldWide]} accessibilityLabel={label}>
    <Text style={[styles.fieldLabel, wide && styles.fieldLabelWide]}>{label}</Text>
    <View style={[styles.fieldControl, wide && styles.fieldControlWide]}>
      {typeof children === 'string' || typeof children === 'number' ? <Text style={styles.fieldText}>{children}</Text> : children}
    </View>
  </View>;
}

export function Subtitle({ children }: { children: ReactNode }) {
  return <Text style={styles.subtitle}>{children}</Text>;
}

/** .input inside a proposal: 36px high, 8px radius; multiline is the 84px textarea. */
export function AiInput({ value, onChange, label, multiline = false, short = false, placeholder, style }: {
  value: string; onChange: (value: string) => void; label: string; multiline?: boolean; short?: boolean; placeholder?: string;
  style?: StyleProp<TextStyle>;
}) {
  const [focused, setFocused] = useState(false);
  return <TextInput value={value} onChangeText={onChange} accessibilityLabel={label} placeholder={placeholder} multiline={multiline}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} textAlignVertical={multiline ? 'top' : 'center'}
    style={[styles.input, multiline && styles.textarea, multiline && short && styles.textareaShort, focused && styles.inputFocused, style]} />;
}

/** PWA NumberField: while focused the field shows what was typed («0,» does not turn into «0»). */
export function NumberField({ value, onChange, disabled, placeholder, label, invalid, unit, width = 92 }: {
  value: number | null; onChange: (value: number | null) => void; disabled?: boolean; placeholder?: string; label: string;
  invalid?: boolean; unit?: string; width?: number;
}) {
  const [text, setText] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shown = text ?? (value == null ? '' : String(value).replace('.', ','));
  const input = <TextInput value={shown} editable={!disabled} placeholder={placeholder} accessibilityLabel={label} keyboardType="decimal-pad"
    onFocus={() => { setFocused(true); setText(shown); }} onBlur={() => { setFocused(false); setText(null); }}
    onChangeText={(raw) => {
      const next = aiParseNumber(raw);
      setText(next.text);
      onChange(next.value);
    }}
    style={[styles.input, styles.number, { width: unit ? 100 : width }, unit && styles.numberWithUnit, focused && styles.inputFocused,
      invalid && styles.inputInvalid, disabled && styles.disabled]} />;
  if (!unit) return input;
  return <View style={styles.numberUnit}>
    {input}
    <View style={styles.unitBox}><Text style={styles.unitText}>{unit}</Text></View>
  </View>;
}

/** Links of the assistant open screens of this workspace; the section passes how. */
export const AiLinkContext = createContext<(link: AiLink) => void>(() => undefined);

/** PWA AiLinkButton: btn-primary / btn-secondary btn-md with an arrow. */
export function AiLinkButton({ link, primary = false }: { link: AiLink; primary?: boolean }) {
  const t = useT();
  const open = useContext(AiLinkContext);
  const fg = primary ? colors.white : colors.textPrimary;
  return <FastPressable accessibilityRole="link" accessibilityLabel={t(link.label)} onPress={() => open(link)}
    style={[styles.button, primary ? styles.buttonPrimary : styles.buttonSecondary]}>
    <Text style={[styles.buttonText, { color: fg }]} numberOfLines={1}>{t(link.label)}</Text>
    <Arrow color={fg} />
  </FastPressable>;
}

function Arrow({ color }: { color: string }) {
  const mapColor = useThemeColor();
  return <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={mapColor(color)} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>;
}

/** btn-* btn-md: secondary, primary, danger and ghost. */
export function AiButton({ title, onPress, variant = 'secondary', disabled, accessibilityLabel }: {
  title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; accessibilityLabel?: string;
}) {
  const t = useT();
  const fg = variant === 'primary' || variant === 'danger' ? colors.white : variant === 'ghost' ? colors.textSecondary : colors.textPrimary;
  return <FastPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? t(title)} accessibilityState={{ disabled: !!disabled }}
    disabled={disabled} onPress={onPress}
    style={[styles.button, variant === 'primary' ? styles.buttonPrimary : variant === 'danger' ? styles.buttonDanger
      : variant === 'ghost' ? styles.buttonGhost : styles.buttonSecondary, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, { color: fg }]} numberOfLines={1}>{t(title)}</Text>
  </FastPressable>;
}

/** .ai-text-btn: a link-coloured text action. */
export function TextButton({ title, onPress }: { title: string; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={styles.textButton}>
    <Text style={styles.textButtonText} translate>{title}</Text>
  </FastPressable>;
}

export type AiColumn = { key: string; label?: string; width: number; numeric?: boolean; grow?: boolean };
export type AiRowTone = 'added' | 'changed' | 'removed';
export type AiTableRow = { key: string; tone?: AiRowTone; cells: Record<string, ReactNode> };

/**
 * .ai-table-wrap + .ai-table: a table that scrolls sideways when it does not fit (the invoice is 860px wide);
 * a growing column takes the room left when it does.
 */
export function AiTable({ columns, rows, empty, footer, cellStyle }: {
  columns: AiColumn[]; rows: AiTableRow[]; empty?: string; footer?: ReactNode; cellStyle?: StyleProp<ViewStyle>;
}) {
  const [available, setAvailable] = useState(0);
  const base = columns.reduce((sum, column) => sum + column.width, 0);
  const extra = Math.max(0, available - base);
  const growing = columns.filter((column) => column.grow).length || 1;
  const width = (column: AiColumn, index: number) => column.width + (column.grow || (!columns.some((item) => item.grow) && index === 0) ? extra / growing : 0);
  const cell = (column: AiColumn, index: number) => [styles.cell, index === 0 && styles.firstCell, { width: width(column, index) },
    column.numeric && styles.numericCell];
  return <View onLayout={(event) => setAvailable(Math.floor(event.nativeEvent.layout.width))}>
    <NativeScrollView horizontal showsHorizontalScrollIndicator={base > available} bounces={false} keyboardShouldPersistTaps="handled"
      nestedScrollEnabled>
      <View style={{ width: Math.max(base, available) }}>
        <View style={styles.headRow}>
          {columns.map((column, index) => <View key={column.key} style={[styles.headCell, index === 0 && styles.firstCell, { width: width(column, index) },
            column.numeric && styles.numericCell]}>
            {column.label ? <Text style={[styles.headText, column.numeric && styles.numericText]} numberOfLines={1}>{column.label}</Text> : null}
          </View>)}
        </View>
        {rows.map((row, rowIndex) => <View key={row.key} style={[styles.row, rowIndex === rows.length - 1 && styles.lastRow,
          row.tone === 'added' && styles.rowAdded, row.tone === 'changed' && styles.rowChanged]}>
          {columns.map((column, index) => <View key={column.key} style={[cell(column, index), cellStyle]}>
            {wrapText(row.cells[column.key], column.numeric, row.tone === 'removed')}
          </View>)}
        </View>)}
        {!rows.length && empty ? <Text style={styles.empty}>{empty}</Text> : null}
      </View>
    </NativeScrollView>
    {footer}
  </View>;
}

function wrapText(content: ReactNode, numeric?: boolean, removed?: boolean) {
  if (content == null || content === false) return null;
  if (typeof content === 'string' || typeof content === 'number') {
    return <Text style={[styles.cellText, numeric && styles.numericText, removed && styles.removedText]}>{content}</Text>;
  }
  return content;
}

/** .ai-marks: the tags under a row's name. */
export function Marks({ children }: { children: ReactNode }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return items.length ? <View style={styles.marks}>{items}</View> : null;
}

export const aiStyles = StyleSheet.create({
  muted: { color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  cellName: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  cellNameEditable: { paddingTop: 8 },
  removedName: { color: colors.textMuted, textDecorationLine: 'line-through' },
  cellCost: { paddingTop: 8 },
  cellMuted: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  textBlock: { fontSize: 14, lineHeight: 21, color: colors.textPrimary },
  review: { marginTop: 4, fontSize: 12, lineHeight: 17 },
  problem: { marginTop: 4, fontSize: 12, lineHeight: 17, color: colors.danger },
  sourceText: { marginTop: 4, fontSize: 12, lineHeight: 17, color: colors.textMuted, fontFamily: 'monospace' },
  hint: { marginTop: 3, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  fieldWas: { marginTop: 4, fontSize: 12, lineHeight: 16, color: colors.textSecondary },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unit: { width: 76, height: 36 },
  unitWide: { width: 140, height: 36 },
  select: { height: 36, borderRadius: radius.sm },
  stack: { gap: 6 },
});

const styles = StyleSheet.create({
  tag: { flexShrink: 0, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 1 },
  tagText: { fontSize: 12, lineHeight: 18, fontWeight: '500' },
  note: { borderRadius: 10, backgroundColor: colors.background, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  noteWarn: { backgroundColor: 'rgba(245, 158, 11, 0.12)' },
  noteBad: { backgroundColor: 'rgba(239, 68, 68, 0.08)' },
  noteText: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  noteTextWarn: { color: colors.textPrimary },
  noteTextBad: { color: colors.danger },
  summary: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 8, borderRadius: 10, backgroundColor: colors.background,
    paddingHorizontal: spacing.md, paddingVertical: 10 },
  summaryItem: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  summaryLabel: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
  summaryValue: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  summarySmall: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  field: { gap: 4 },
  fieldWide: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  fieldLabel: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  fieldLabelWide: { width: 170 },
  fieldControl: { minWidth: 0, maxWidth: 420 },
  fieldControlWide: { flex: 1 },
  fieldText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  subtitle: { marginTop: 2, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  input: { height: 36, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 0,
    fontSize: 14, color: colors.textPrimary, backgroundColor: colors.white },
  inputFocused: { borderColor: colors.primary },
  inputInvalid: { borderColor: colors.danger },
  textarea: { height: undefined, minHeight: 84, paddingVertical: 8, lineHeight: 20 },
  textareaShort: { minHeight: 64 },
  number: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  numberWithUnit: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  numberUnit: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  unitBox: { height: 36, minWidth: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderLeftWidth: 0,
    borderColor: colors.border, borderTopRightRadius: radius.sm, borderBottomRightRadius: radius.sm, backgroundColor: '#F1F5F9' },
  unitText: { fontSize: 13, color: colors.textSecondary },
  disabled: { opacity: 0.5 },
  button: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md,
    paddingHorizontal: spacing.lg, alignSelf: 'flex-start', maxWidth: '100%' },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  buttonDanger: { backgroundColor: colors.danger },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonText: { flexShrink: 1, fontSize: 14, fontWeight: '500' },
  textButton: { alignSelf: 'flex-start', marginTop: 4 },
  textButtonText: { fontSize: 13, lineHeight: 20, color: colors.primary },
  headRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  headCell: { paddingHorizontal: 8, paddingVertical: 6, justifyContent: 'flex-end' },
  headText: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textMuted },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: 'rgba(226, 232, 240, 0.7)' },
  lastRow: { borderBottomWidth: 0 },
  rowAdded: { backgroundColor: 'rgba(22, 163, 74, 0.06)' },
  rowChanged: { backgroundColor: 'rgba(245, 158, 11, 0.08)' },
  cell: { padding: 8 },
  firstCell: { paddingLeft: 4 },
  numericCell: { alignItems: 'flex-end' },
  cellText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  numericText: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  removedText: { color: colors.textMuted },
  empty: { paddingHorizontal: 4, paddingVertical: 14, fontSize: 14, color: colors.textMuted },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 5 },
});
