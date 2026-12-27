import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import React from 'react';
import { Animated, Easing, StyleSheet, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import { colors, radius, spacing, fontSize, cardShadow, useTillBlock, useTillFooter, waiterLayout } from '@/theme';
import { PwaIcon, type PwaIconName } from './PwaIcon';
import { FastPressable } from './FastPressable';

type ButtonVariant = 'primary' | 'secondary' | 'danger';
type ButtonSize = 'lg' | 'md';

/** Кнопка — повторяет .btn-primary/.btn-secondary/.btn-danger + btn-lg/btn-md из PWA. */
export function Button({
  title,
  accessibilityLabel = title,
  onPress,
  variant = 'primary',
  size = 'lg',
  fontWeight = '500',
  loading,
  disabled,
  danger,
  icon,
  lines,
  style,
}: {
  title: string;
  accessibilityLabel?: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fontWeight?: TextStyle['fontWeight'];
  loading?: boolean;
  disabled?: boolean;
  /** Вторичная кнопка с красным текстом (как «Выйти»). */
  danger?: boolean;
  icon?: PwaIconName;
  /** PWA truncate: a long title is cut instead of wrapping. */
  lines?: number;
  style?: ViewStyle;
}) {
  const till = useTillBlock();
  const shared = useTillFooter();
  const isDisabled = disabled || loading;
  const height = size === 'lg' ? 48 : 40;
  const bg =
    variant === 'primary' ? till?.accent ?? colors.primary : variant === 'danger' ? till?.red ?? colors.danger : till?.tile ?? colors.white;
  const fg =
    variant === 'secondary' ? (danger ? colors.danger : till?.ink ?? colors.textPrimary) : colors.white;

  return (
    <FastPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      onPress={onPress}
      disabled={isDisabled}
      style={[
        styles.btn,
        { height, paddingHorizontal: size === 'lg' ? 20 : 16, backgroundColor: bg, opacity: isDisabled ? 0.5 : 1 },
        variant === 'secondary' && styles.btnSecondary,
        style,
        till && styles.btnTill,
        till && shared && styles.btnShared,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <PwaIcon name={icon} size={20} color={fg} />}
          <Text
            numberOfLines={lines}
            style={[
              styles.btnText,
              (!!icon || !!lines) && styles.btnIconText,
              { color: fg, fontSize: size === 'lg' ? fontSize.base : fontSize.sm, fontWeight },
              till && styles.btnTillText,
            ]}
            translate
          >
            {title}
          </Text>
        </>
      )}
    </FastPressable>
  );
}

/** Карточка — .card: bg-white rounded-2xl border border-border shadow-card. */
export function Card({
  children,
  style,
  onPress,
  highlighted,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  /** Подсветка как у заказов «требующих внимания» (border-primary/40 bg-primary/5). */
  highlighted?: boolean;
}) {
  const till = useTillBlock();
  const content = [
    styles.card,
    // Opaque primary/5 over white prevents Android elevation showing through the padding.
    highlighted && { borderColor: 'rgba(0,91,255,0.4)', backgroundColor: '#F2F7FF' },
    style,
    till && [styles.cardTill, { backgroundColor: till.dark }, onPress && styles.cardTillButton],
  ];
  if (onPress) {
    return (
      <FastPressable
        onPress={onPress}
        style={content}
      >
        {children}
      </FastPressable>
    );
  }
  return <View style={content}>{children}</View>;
}

/** What a dialog says or asks in words (PWA p.text-sm); on the till larger, as on its other screens. */
export function DialogNote({ children, strong = false, style }: { children: string; strong?: boolean; style?: StyleProp<TextStyle> }) {
  const till = useTillBlock();
  return <Text translate style={[styles.note, strong && styles.noteStrong, till && [styles.noteTill, { color: till.soft }], style]}>{children}</Text>;
}

/** Поле ввода — .input: h-11 rounded-xl border. С опциональной меткой PWA. */
export function Field({
  label,
  error,
  rightSlot,
  containerStyle,
  style,
  onFocus,
  onBlur,
  ...props
}: TextInputProps & {
  label?: string;
  error?: string;
  rightSlot?: React.ReactNode;
  containerStyle?: ViewStyle;
}) {
  const [focused, setFocused] = React.useState(false);
  const till = useTillBlock();
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {label ? <Text style={styles.label} translate>{label}</Text> : null}
      <View>
        <TextInput
          {...props}
          placeholderTextColor={colors.textLight}
          style={[
            styles.input,
            props.multiline ? styles.inputMultiline : null,
            focused && { borderColor: colors.primary },
            error ? { borderColor: colors.danger } : null,
            rightSlot ? { paddingRight: 44 } : null,
            till && !props.multiline && styles.inputTill,
            till && styles.inputTillShape,
            style,
          ]}
          onFocus={(event) => { setFocused(true); onFocus?.(event); }}
          onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        />
        {rightSlot ? <View style={styles.inputRight}>{rightSlot}</View> : null}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

export function Loading({ text }: { text?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
      {text ? <Text style={styles.muted} translate>{text}</Text> : null}
    </View>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <View style={styles.center}>
      <Text style={styles.muted} translate>{text}</Text>
    </View>
  );
}

/** Горизонтальные «пилюли»-табы (залы, категории) — bg-primary активный. */
export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  style,
}: {
  items: { key: T; label: string; translate?: boolean; leading?: React.ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (key: T) => void;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.pillOuter, style]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
        {items.map((it) => {
          const active = it.key === value;
          return (
            <FastPressable
              key={it.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active, disabled: it.disabled }}
              disabled={it.disabled}
              onPress={() => onChange(it.key)}
              style={[styles.pill, active && styles.pillActive, it.disabled && styles.disabledPill]}
            >
              {it.leading}
              <Text style={[styles.pillText, active && styles.pillTextActive]} translate={it.translate !== false}>{it.label}</Text>
            </FastPressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Сегмент-табы кухни (rounded-lg, активный bg-primary, со счётчиком). */
export function SegmentTabs<T extends string>({
  items,
  value,
  onChange,
  count,
  counts,
}: {
  items: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  count?: number;
  counts?: Partial<Record<T, number>>;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.segmentRow}
    >
      {items.map((it) => {
        const active = it.key === value;
        const visibleCount = counts?.[it.key] ?? (active ? count : undefined);
        return (
          <FastPressable
            key={it.key}
            onPress={() => onChange(it.key)}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]} translate>{it.label}</Text>
            {visibleCount != null && visibleCount > 0 ? (
              <View style={[styles.segmentCount, active && styles.segmentCountActive]}>
                <Text style={[styles.segmentCountText, active && styles.segmentCountTextActive]}>{visibleCount}</Text>
              </View>
            ) : null}
          </FastPressable>
        );
      })}
    </ScrollView>
  );
}

/** Тумблер — повторяет PWA Toggle (track 44×24, анимированный бегунок). */
export function Toggle({ checked, onChange, accessibilityLabel, disabled = false }: {
  checked: boolean;
  onChange: (value: boolean) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const progress = React.useRef(new Animated.Value(checked ? 1 : 0)).current;

  React.useEffect(() => {
    Animated.timing(progress, {
      toValue: checked ? 1 : 0,
      duration: 180,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: true,
    }).start();
  }, [checked, progress]);

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [2, 22] });
  return (
    <FastPressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      hitSlop={8}
      style={[styles.toggle, disabled && { opacity: 0.6 }]}
    >
      <View style={[styles.toggleTrack, { backgroundColor: checked ? colors.primary : colors.slate300 }]}>
        <Animated.View style={[styles.toggleThumb, { transform: [{ translateX }] }]} />
      </View>
    </FastPressable>
  );
}

/** Круглая кнопка ±, как в корзине PWA (dec красная, inc синяя). */
export function RoundBtn({ kind, onPress, disabled = false, label, large = false }: {
  kind: 'inc' | 'dec'; onPress: () => void; disabled?: boolean;
  /** What it counts, when several counters share the screen. */
  label?: string;
  /** PWA RoundBtn large: a full 44 touch target, where the counter is the main thing on the screen. */
  large?: boolean;
}) {
  const isDec = kind === 'dec';
  return (
    <FastPressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label ?? (kind === 'inc' ? 'Увеличить количество' : 'Уменьшить количество')}
      accessibilityState={{ disabled }}
      style={[
        styles.roundBtn,
        large && styles.roundBtnLarge,
        disabled && { opacity: large ? 0.35 : 0.4 },
        { borderColor: isDec ? colors.red400 : colors.primary },
      ]}
    >
      <PwaIcon name={isDec ? 'minus' : 'plus'} size={large ? 20 : 14} heavy={large} color={isDec ? colors.red500 : colors.primary} />
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  btnSecondary: { borderWidth: 1, borderColor: colors.border },
  btnText: { fontWeight: '500' },
  // pos.css: --pos-bar high, 6 round, 16 medium. The text may take two lines, so the height only has a least value.
  note: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  noteStrong: { fontWeight: '500' },
  noteTill: { fontSize: 15, lineHeight: 21 },
  btnTill: { height: undefined, minHeight: 52, borderWidth: 0, borderRadius: 6 },
  btnShared: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  btnTillText: { fontSize: 16, fontWeight: '500', textAlign: 'center', flexShrink: 1 },
  btnIconText: { flexShrink: 1, textAlign: 'center' },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  cardTill: { borderWidth: 0, borderRadius: 6 },
  cardTillButton: { minHeight: 76 },
  label: { fontSize: fontSize.sm, color: colors.textSecondary, fontWeight: '500' },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: fontSize.base,
    color: colors.textPrimary,
    backgroundColor: colors.white,
  },
  // A textarea sizes from its text (one empty line is still 44): with the fixed input height
  // Android drew the grown EditText past its box, over whatever followed it in the sheet.
  inputMultiline: { height: undefined, minHeight: 44, maxHeight: 160, paddingVertical: 10, textAlignVertical: 'top' },
  inputTill: { height: 48 },
  inputTillShape: { borderRadius: 6, fontSize: 16 },
  inputRight: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 44, alignItems: 'center', justifyContent: 'center' },
  errorText: { fontSize: fontSize.sm, color: colors.danger },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  muted: { color: colors.textMuted, fontSize: fontSize.base, textAlign: 'center' },

  pillOuter: { height: waiterLayout.pillHeight, flexGrow: 0, flexShrink: 0 },
  pillRow: { gap: spacing.sm },
  pill: {
    flexDirection: 'row',
    gap: 6,
    height: waiterLayout.pillHeight,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: waiterLayout.pillRadius,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  disabledPill: { opacity: 0.5 },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: fontSize.tab, color: colors.textSecondary, fontWeight: '500' },
  pillTextActive: { color: colors.white },

  segmentRow: { gap: spacing.sm, paddingVertical: 2 },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontSize: fontSize.base, color: colors.textSecondary, fontWeight: '500' },
  segmentTextActive: { color: colors.white },
  segmentCount: { minWidth: 20, minHeight: 20, paddingHorizontal: 5, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.border, borderRadius: radius.pill },
  segmentCountActive: { backgroundColor: 'rgba(255,255,255,0.25)' },
  segmentCountText: { color: colors.textPrimary, fontSize: fontSize.xs },
  segmentCountTextActive: { color: colors.white },

  toggle: { width: 44, height: 24 },
  toggleTrack: { width: 44, height: 24, borderRadius: 12, justifyContent: 'center' },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.white,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
    elevation: 2,
  },
  roundBtn: {
    width: waiterLayout.roundButton,
    height: waiterLayout.roundButton,
    borderRadius: waiterLayout.roundButton / 2,
    borderWidth: 1,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnLarge: { width: 44, height: 44, borderRadius: 22 },
});
