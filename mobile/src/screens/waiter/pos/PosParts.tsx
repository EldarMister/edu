import React from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, View, type StyleProp, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { remainingKeyboardOverlap } from '@/components/bottom-panel/geometry';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Text, TextInput } from '@/components/typography';
import { useThemeColors } from '@/theme';
import { posLayout, usePos, type PosPalette } from '@/theme/pos';
import { gridPages, gridShape, pressDigit } from './posModel';
import { Chevron, IconBackspace, IconClose } from './PosIcons';

/** The parts the wide cash desk is built of (PWA pos/PosParts.tsx and pos.css): flat tiles in Poster's style. */

export type TileKind = 'plain' | 'dark' | 'accent' | 'green' | 'red' | 'save';

function tileColors(c: PosPalette, kind: TileKind, disabled: boolean, grow: boolean): { fill: string; ink: string } {
  switch (kind) {
    // The step of an order («Вынес гостям») while it waits or counts down fades; a chosen tile keeps its blue.
    case 'accent': return disabled ? grow ? { fill: c.accentOff, ink: c.accentOffInk } : { fill: c.accent, ink: c.off } : { fill: c.accent, ink: c.onColor };
    case 'green': return disabled ? { fill: c.greenOff, ink: c.greenOffInk } : { fill: c.green, ink: c.onColor };
    case 'red': return { fill: c.red, ink: disabled ? 'rgba(255, 255, 255, 0.45)' : c.onColor };
    case 'save': return { fill: c.tile, ink: disabled ? c.saveOff : c.green };
    case 'dark': return { fill: c.dark, ink: disabled ? c.off : c.ink };
    default: return { fill: c.tile, ink: disabled ? c.off : c.ink };
  }
}

export type TileProps = {
  /** A plain string is written as a label; a function gets the ink colour of the tile. */
  children?: React.ReactNode | ((ink: string) => React.ReactNode);
  kind?: TileKind;
  /** A status or a category fill instead of the kind's own colour, with white text. */
  fill?: string;
  onPress?: () => void;
  disabled?: boolean;
  /** A tile that is one of a choice: announced as selected. */
  pressed?: boolean;
  /** What the tile says when it shows only an icon. */
  label?: string;
  fixed?: boolean;
  grow?: boolean;
  action?: boolean;
  /** Inside a joined block: no corners of its own. */
  square?: boolean;
  busy?: boolean;
  translate?: boolean;
  lines?: number;
  minHeight?: number;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export function Tile({ children, kind = 'plain', fill, onPress, disabled = false, pressed, label, fixed, grow, action, square, busy,
  translate = true, lines = 2, minHeight = posLayout.bar, style, textStyle }: TileProps) {
  const c = usePos();
  const colors = tileColors(c, kind, disabled, !!grow);
  const ink = fill ? c.onColor : colors.ink;
  const background = fill ?? colors.fill;
  const base: ViewStyle = { minHeight, backgroundColor: background, borderRadius: square ? 0 : posLayout.radius };
  const { justifyContent, flexDirection } = StyleSheet.flatten(style) ?? {};
  const content = busy ? <ActivityIndicator color={ink} />
    : typeof children === 'function' ? children(ink)
    : typeof children === 'string' || typeof children === 'number'
      // It grows to the tile: a label of its own width loses the last word when a screen of density 1 rounds it down. A width of 100%
      // would stretch a tile that has no width of its own over the whole row.
      ? <Text translate={translate} numberOfLines={lines} style={[styles.tileText, flexDirection === 'column' ? styles.tileLabelColumn : styles.tileLabel,
        justifyContent === 'flex-start' && styles.tileLabelStart, { color: ink }, textStyle]}>{children}</Text>
      : children;
  const layout: StyleProp<ViewStyle> = [styles.tile, base, fixed && styles.fixed, grow && styles.grow, action && styles.action, style];
  if (!onPress) return <View style={layout} accessible={!!label} accessibilityLabel={label}>{content}</View>;
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || !!busy, selected: pressed }}
      disabled={disabled || busy} onPress={onPress}
      style={(state) => [layout, state.pressed && (fill || (kind !== 'plain' && kind !== 'dark' && kind !== 'save') ? styles.held : { backgroundColor: c.press })]}>
      {content}
    </FastPressable>
  );
}

/** The label style of a tile, for tiles that draw their own content. */
export const tileText = (ink: string): TextStyle => ({ ...styles.tileText, color: ink } as TextStyle);

/** How many things wait for an answer behind a tile; nothing is drawn for none. */
export function PosBadge({ count, label }: { count?: number; label?: string }) {
  const c = usePos();
  if (!count) return null;
  return <View accessible={!!label} accessibilityLabel={label && `${label}: ${count}`} style={[styles.badge, { backgroundColor: c.red }]}>
    <Text style={[styles.badgeText, { color: c.onColor }]}>{count}</Text>
  </View>;
}

/** Tiles joined into one block with hairline gaps and common corners. */
export function Joined({ children, style, label }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; label?: string }) {
  return <View style={[styles.joined, style]} accessibilityLabel={label}>{children}</View>;
}

/** A few tiles in one block, the chosen one blue. */
export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return <Joined label={label}>
    {options.map((option) => <Tile key={option.value} grow square kind={option.value === value ? 'accent' : 'plain'} pressed={option.value === value}
      onPress={() => onChange(option.value)}>{option.label}</Tile>)}
  </Joined>;
}

export const PosRow = ({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) =>
  <View style={[styles.row, style]}>{children}</View>;

/** The surface of a till screen. With `keyboard` it gives the system keyboard its room, so nothing typed or found hides under it. */
export function PosScreen({ children, keyboard = false }: { children: React.ReactNode; keyboard?: boolean }) {
  const c = usePos();
  const root = React.useRef<ViewInstance>(null);
  const [overlap, setOverlap] = React.useState(0);
  React.useEffect(() => {
    if (!keyboard) { setOverlap(0); return; }
    const measure = (keyboardY: number) => root.current?.measureInWindow((_x, y, _width, height) =>
      setOverlap(height > 0 ? remainingKeyboardOverlap(y, height, keyboardY) : 0));
    const shown = Keyboard.metrics()?.screenY;
    if (shown) measure(shown);
    const show = Keyboard.addListener('keyboardDidShow', (event) => measure(event.endCoordinates.screenY));
    const hide = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => { show.remove(); hide.remove(); };
  }, [keyboard]);
  return <View ref={root} collapsable={false} style={[styles.screen, { backgroundColor: c.bg, paddingBottom: posLayout.gap + overlap }]}>{children}</View>;
}

/** The title of a screen with short facts under it. */
export function PosInfo({ title, aside, facts = [], style }: { title: string; aside?: string; facts?: string[]; style?: StyleProp<ViewStyle> }) {
  const c = usePos();
  return (
    <View style={[styles.info, { backgroundColor: c.tile }, style]}>
      <View style={styles.infoLine}>
        <Text numberOfLines={1} style={[styles.infoTitle, { color: c.ink }]}>{title}</Text>
        {aside ? <Text style={[styles.infoSub, { color: c.muted }]}>{aside}</Text> : null}
      </View>
      {facts.length > 0 ? <Text numberOfLines={1} style={[styles.infoSub, { color: c.muted }]}>{facts.join('    ')}</Text> : null}
    </View>
  );
}

export function PosHead({ children, dark = false }: { children: string; dark?: boolean }) {
  const c = usePos();
  return <View style={[styles.head, { backgroundColor: dark ? c.dark : c.tile }]}>
    <Text numberOfLines={1} style={[styles.tileText, { color: c.ink }]}>{children}</Text>
  </View>;
}

export type GridCell = { key: string; render: (box: { width: number; height: number }) => React.ReactNode };

/**
 * A grid of tiles that never scrolls: it shows as many rows as fit and pages the rest with arrow tiles, as the
 * terminal does for orders, categories and dishes.
 */
export function PagedGrid({ cells, columns: wanted, minRow = 92, pairedArrows = false, free = false, fit = false, resetKey, label }: {
  cells: GridCell[];
  columns: number;
  minRow?: number;
  /** Always keep both arrows in the last two cells (the orders board); otherwise only the ones that lead somewhere. */
  pairedArrows?: boolean;
  /** Separate rounded tiles with wide gaps instead of one joined block. */
  free?: boolean;
  /** When everything fits one page, use fewer columns and rows so the tiles grow to fill the screen (the tables). */
  fit?: boolean;
  /** Returns to the first page when this changes. */
  resetKey?: unknown;
  label?: string;
}) {
  const [area, setArea] = React.useState({ width: 0, height: 0 });
  const [page, setPage] = React.useState(0);
  const [shownKey, setShownKey] = React.useState(resetKey);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    if (page !== 0) setPage(0);
  }
  const gap = free ? posLayout.gap : posLayout.joined;
  const { width, height } = area;
  const { columns, rows } = gridShape({ count: cells.length, width, height, columns: wanted, minRow, gap, fit });
  const pages = gridPages(cells.length, rows * columns, pairedArrows);
  const current = Math.min(page, pages.length - 1);
  const [start, end] = pages[current];
  const paged = pages.length > 1;
  const up = paged && (pairedArrows || current > 0);
  const down = paged && (pairedArrows || current < pages.length - 1);
  const cell = { width: (width - gap * (columns - 1)) / columns, height: (height - gap * (rows - 1)) / rows };
  const at = (row: number, column: number): ViewStyle => ({
    position: 'absolute', left: column * (cell.width + gap), top: row * (cell.height + gap), ...cell,
  });
  return (
    <View accessibilityLabel={label} style={[styles.grid, !free && styles.gridJoined]} onLayout={(event) => {
      const next = { width: Math.floor(event.nativeEvent.layout.width), height: Math.floor(event.nativeEvent.layout.height) };
      setArea((old) => old.width === next.width && old.height === next.height ? old : next);
    }}>
      {height > 0 && width > 0 ? <>
        {cells.slice(start, end).map(({ key, render }, index) =>
          <View key={key} style={at(Math.floor(index / columns), index % columns)}>{render(cell)}</View>)}
        {up ? <View key="up" style={at(rows - 1, down && columns > 1 ? columns - 2 : columns - 1)}>
          <Tile kind="dark" square={!free} label="Предыдущая страница" disabled={current === 0} onPress={() => setPage(current - 1)} style={styles.fillCell}>
            {(ink) => <Chevron direction="up" color={ink} />}
          </Tile>
        </View> : null}
        {down ? <View key="down" style={at(rows - 1, columns - 1)}>
          <Tile square={!free} label="Следующая страница" disabled={current === pages.length - 1} onPress={() => setPage(current + 1)} style={styles.fillCell}>
            {(ink) => <Chevron direction="down" color={ink} />}
          </Tile>
        </View> : null}
      </> : null}
    </View>
  );
}

/** A plain block of equal tiles that fills its place (the actions of an order, the tiles of a dish). */
export function TileBlock({ children, columns }: { children: React.ReactNode; columns: number }) {
  const cells = React.Children.toArray(children);
  return <View style={[styles.grid, styles.gridJoined, styles.block]}>
    {Array.from({ length: Math.ceil(cells.length / columns) }, (_, row) => <View key={row} style={styles.blockRow}>
      {/* A box of its own for each cell: padding of a flex child counts on top of its share, and the columns would differ. */}
      {cells.slice(row * columns, (row + 1) * columns).map((cell, index) => <View key={index} style={styles.blockCell}>{cell}</View>)}
    </View>)}
  </View>;
}

/** The next step of an order: one wide blue tile (green is kept for taking the money). */
export function StepTile({ title, loading, disabled, onPress }: { title: string; loading?: boolean; disabled?: boolean; onPress: () => void }) {
  return <Tile grow kind="accent" busy={loading} disabled={disabled} onPress={onPress}>{title}</Tile>;
}
/** The state of an order while there is no step to take. */
export const StateTile = ({ children }: { children: string }) => <Tile grow>{children}</Tile>;

const DIGITS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0'];

/** The number pad of the till: portions, money, a PIN. */
export function PosNumberPad({ value, onChange, decimal = false, maxLength = 4 }: {
  value: string; onChange: (value: string) => void; decimal?: boolean; maxLength?: number;
}) {
  const c = usePos();
  const untouched = React.useRef(true);
  const press = (digit: string) => {
    const next = pressDigit(value, digit, { untouched: untouched.current, maxLength });
    untouched.current = false;
    if (next !== null) onChange(next);
  };
  const erase = (next: string) => { untouched.current = false; onChange(next); };
  const key = (label: string, onPress: () => void, content: TileProps['children'] = label) => <Tile key={label} grow square kind="dark"
    minHeight={0} translate={false} lines={1} label={label} textStyle={styles.digit} onPress={onPress}>{content}</Tile>;
  return <>
    <View style={[styles.display, { backgroundColor: c.display }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit accessibilityLiveRegion="polite" style={[styles.displayText, { color: c.ink }]}>{value || '0'}</Text>
    </View>
    <View style={styles.pad}><TileBlock columns={3}>
      {DIGITS.map((digit) => key(digit, () => press(digit)))}
      {decimal ? key('Запятая', () => press(','), ',') : key('Стереть всё', () => erase(''), 'C')}
      {key('Стереть цифру', () => erase(value.slice(0, -1)), (ink) => <IconBackspace color={ink} />)}
    </TileBlock></View>
  </>;
}

/** The touch field of the till: green frame. The system keyboard stays closed, PosKeyboard types into it. */
export const PosField = React.forwardRef<TextInput, React.ComponentProps<typeof TextInput>>(function PosField({ style, ...props }, ref) {
  const c = usePos();
  return <TextInput ref={ref} autoFocus showSoftInputOnFocus={false} spellCheck={false} placeholderTextColor={c.muted} selectionColor={c.green} {...props}
    style={[styles.field, { borderColor: c.green, backgroundColor: c.panel, color: c.ink }, style]} />;
});

/** The header row while something is searched or written: the field, «Очистить» and the way out. */
export function PosSearchRow({ value, onChange, placeholder, onClose }: { value: string; onChange: (value: string) => void; placeholder: string; onClose: () => void }) {
  return <PosRow>
    <PosField value={value} onChangeText={onChange} placeholder={placeholder} accessibilityLabel="Поиск" maxLength={60} returnKeyType="search" />
    <Tile fixed onPress={() => onChange('')}>Очистить</Tile>
    <Tile fixed label="Закрыть поиск" onPress={onClose}>{(ink) => <IconClose color={ink} />}</Tile>
  </PosRow>;
}

export function PosNotice({ children, action, onAction, hint = false }: { children: React.ReactNode; action?: string; onAction?: () => void; hint?: boolean }) {
  const c = usePos();
  return <View style={[styles.notice, { backgroundColor: hint ? c.tile : c.notice }]}>
    <Text translate style={[styles.noticeText, { color: hint ? c.muted : c.noticeInk }]}>{children}</Text>
    {action && onAction ? <FastPressable accessibilityRole="button" onPress={onAction} hitSlop={10}>
      <Text translate style={[styles.noticeAction, { color: c.ink }]}>{action}</Text>
    </FastPressable> : null}
  </View>;
}

export function PosEmpty({ children }: { children: string }) {
  const c = usePos();
  return <View style={styles.emptyBox}><Text translate style={[styles.empty, { color: c.muted }]}>{children}</Text></View>;
}

/** A block for a screen of the app inside the tile layout. */
export function PosPanel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = usePos();
  return <View style={[styles.panel, { backgroundColor: c.panel }, style]}>{children}</View>;
}

/** A screen of the app (the profile, the order register) with the till's own header. */
export function PosPage({ title, onBack, actions, children }: { title: string; onBack: () => void; actions?: React.ReactNode; children: React.ReactNode }) {
  return <PosScreen>
    <PosRow>
      <Tile fixed onPress={onBack}>Назад</Tile>
      <PosInfo title={title} />
      {actions}
    </PosRow>
    <PosPanel style={styles.page}>{children}</PosPanel>
  </PosScreen>;
}

/** A dialog of the till: a flat block in the middle of the screen (PWA .receipt-modal). */
export function PosDialog({ title, onClose, onDismiss, visible = true, width = 448, footer, children, translate = true, dismissible }: {
  title: string; onClose: () => void; onDismiss?: () => void; visible?: boolean; width?: number; footer?: React.ReactNode; children: React.ReactNode;
  /** false — the title is a name, not a phrase of the interface. */
  translate?: boolean;
  dismissible?: boolean;
}) {
  const c = usePos();
  const { border, textLight } = useThemeColors();
  return <BottomSheet visible={visible} onClose={onClose} onDismiss={onDismiss} modal={width} dialogFrom={0} dismissible={dismissible} till
    headerContent={<View style={[styles.dialogHead, { borderBottomColor: border }]}>
      <Text translate={translate} style={[styles.dialogTitle, { color: c.ink }]}>{title}</Text>
      {dismissible === false ? null : <FastPressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={12} style={styles.dialogClose}>
        <IconClose color={textLight} size={20} />
      </FastPressable>}
    </View>} footer={footer}>
    <SheetScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialogBody}>{children}</SheetScrollView>
  </BottomSheet>;
}

/** One block of choices under each other, text to the left. */
export function DialogList({ children }: { children: React.ReactNode }) {
  return <View style={styles.dialogList}>{children}</View>;
}
export const dialogListTile: ViewStyle = { justifyContent: 'flex-start' };

/** A checkbox of the till: a box for a finger with its text. */
export function PosCheckbox({ checked, onChange, disabled = false, label, children, style }: {
  checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; label?: string; children: React.ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const c = usePos();
  return <FastPressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled}
    onPress={() => onChange(!checked)} style={[styles.checkRow, style]}>
    <View style={[styles.checkBox, checked ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: c.muted }]}>
      {checked ? <PwaIcon name="check" size={16} strokeWidth={3} color={c.onColor} /> : null}
    </View>
    {children}
  </FastPressable>;
}

/** Tiles of at least 170 points in as many columns as fit, joined into one block (the functions, the sizes of a dish). */
export function TileGrid({ children, minWidth = 170 }: { children: React.ReactNode; minWidth?: number }) {
  const [width, setWidth] = React.useState(0);
  const cells = React.Children.toArray(children);
  const columns = Math.max(1, Math.floor((width + 2) / (minWidth + 2)));
  const size = Math.floor(((width - 2 * (columns - 1)) / columns) * 100) / 100;
  return <View style={styles.tileGrid} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
    {width > 0 ? cells.map((cell, index) => <View key={React.isValidElement(cell) && cell.key != null ? cell.key : index} style={{ width: size }}>{cell}</View>) : null}
  </View>;
}

/** A line with buttons of its own at its end (pos.css .pos-option--split): tiles side by side, as large as a finger. */
export function SplitLine({ chosen = false, faded = false, onPress, children, actions }: {
  chosen?: boolean;
  faded?: boolean;
  onPress?: () => void;
  children: (ink: string) => React.ReactNode;
  actions: { label: string; ink?: string; content?: (ink: string) => React.ReactNode; onPress: () => void }[];
}) {
  const c = usePos();
  const fill = { backgroundColor: chosen ? c.accent : c.tile };
  const ink = chosen ? c.onColor : c.ink;
  return <View style={[styles.split, faded && styles.splitFaded]}>
    {onPress ? <FastPressable accessibilityRole="radio" accessibilityState={{ checked: chosen }} onPress={onPress} style={[styles.splitMain, fill]}>{children(ink)}</FastPressable>
      : <View style={[styles.splitMain, fill]}>{children(ink)}</View>}
    {actions.map((action) => <FastPressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress}
      style={({ pressed }) => [styles.splitAction, fill, pressed && !chosen && { backgroundColor: c.press }]}>
      {action.content ? action.content(ink) : <Text translate style={[styles.splitText, { color: chosen ? ink : action.ink ?? c.link }]}>{action.label}</Text>}
    </FastPressable>)}
  </View>;
}

/** A question in the middle of the screen with large buttons under each other. */
export function PosConfirm({ title, onClose, children, actions }: { title: string; onClose: () => void; children: React.ReactNode; actions: React.ReactNode }) {
  const c = usePos();
  return <PosDialog title={title} onClose={onClose} width={448}>
    <Text style={[styles.confirmText, { color: c.ink }]}>{children}</Text>
    <View style={styles.confirmActions}>{actions}</View>
  </PosDialog>;
}
/** A button of PosConfirm; without a kind it is the quiet one, a blue frame. */
export function ConfirmButton({ children, kind, onPress, disabled }: { children: string; kind?: 'red' | 'accent'; onPress: () => void; disabled?: boolean }) {
  const c = usePos();
  return <Tile kind={kind ?? 'plain'} minHeight={60} onPress={onPress} disabled={disabled}
    style={kind ? undefined : { backgroundColor: 'transparent', borderWidth: 2, borderColor: c.accent }}
    textStyle={[styles.confirmButton, !kind && { color: c.link }]}>{children}</Tile>;
}

const styles = StyleSheet.create({
  tile: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  held: { opacity: 0.85 },
  split: { flexDirection: 'row', alignItems: 'stretch', gap: posLayout.joined, minHeight: 56, borderRadius: posLayout.radius, overflow: 'hidden' },
  splitFaded: { opacity: 0.6 },
  splitMain: { flex: 1, minWidth: 0, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 14 },
  splitAction: { minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  splitText: { fontSize: 16, fontWeight: '500' },
  badge: { minWidth: 22, height: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 11 },
  badgeText: { fontSize: 14, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tileText: { flexShrink: 1, fontSize: 15, fontWeight: '500', textAlign: 'center' },
  tileLabel: { flexGrow: 1, flexShrink: 1 },
  tileLabelColumn: { alignSelf: 'stretch' },
  tileLabelStart: { textAlign: 'left' },
  fixed: { width: 116, paddingHorizontal: 8 },
  grow: { flex: 1, minWidth: 0 },
  action: { width: 118, paddingHorizontal: 8 },
  fillCell: { flex: 1, minHeight: 0 },
  joined: { flexDirection: 'row', gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden', minWidth: 0 },
  row: { flexDirection: 'row', gap: posLayout.gap, minHeight: posLayout.bar, flexShrink: 0 },
  screen: { flex: 1, minHeight: 0, gap: posLayout.gap, padding: posLayout.gap },
  info: { flex: 1, justifyContent: 'center', gap: 2, minWidth: 0, minHeight: posLayout.bar, paddingHorizontal: 12, borderRadius: posLayout.radius },
  infoLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  infoTitle: { flexShrink: 1, fontSize: 15, fontWeight: '500', lineHeight: 20 },
  infoSub: { fontSize: 14, lineHeight: 18 },
  head: { minHeight: posLayout.bar, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderTopLeftRadius: 6, borderTopRightRadius: 6, flexShrink: 0 },
  grid: { flex: 1, minHeight: 0, overflow: 'hidden' },
  gridJoined: { borderBottomLeftRadius: posLayout.radius, borderBottomRightRadius: posLayout.radius },
  block: { gap: posLayout.joined },
  blockCell: { flex: 1, minWidth: 0, minHeight: 0 },
  blockRow: { flex: 1, flexDirection: 'row', gap: posLayout.joined, minHeight: 0 },
  display: { flex: 1.2, minHeight: 0, justifyContent: 'center', paddingHorizontal: 18 },
  displayText: { textAlign: 'right', fontSize: 54, lineHeight: 62, fontWeight: '300' },
  pad: { flex: 4, minHeight: 0 },
  digit: { fontSize: 44, lineHeight: 52, fontWeight: '300' },
  field: { flex: 1, minWidth: 0, minHeight: posLayout.bar, paddingHorizontal: 14, paddingVertical: 0, borderWidth: 2, borderRadius: posLayout.radius, fontSize: 16 },
  notice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 40, paddingVertical: 6, paddingHorizontal: 12, borderRadius: posLayout.radius, flexShrink: 0 },
  noticeText: { flexShrink: 1, fontSize: 14 },
  noticeAction: { fontSize: 14, fontWeight: '500', textDecorationLine: 'underline' },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  empty: { fontSize: 15, textAlign: 'center' },
  panel: { flex: 1, minHeight: 0, paddingVertical: 10, paddingHorizontal: 12, borderRadius: posLayout.radius },
  page: { padding: 0, paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  dialogHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 20, paddingRight: 10, paddingVertical: 4, borderBottomWidth: 1 },
  dialogTitle: { flex: 1, fontSize: 16, fontWeight: '600' },
  dialogClose: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  dialogBody: { gap: 12 },
  dialogList: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkBox: { width: 24, height: 24, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  confirmText: { fontSize: 17, lineHeight: 24, marginBottom: 4 },
  confirmActions: { gap: posLayout.gap },
  confirmButton: { fontSize: 18 },
});
