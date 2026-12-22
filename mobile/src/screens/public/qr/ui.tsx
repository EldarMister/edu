// Port of PWA features/qr/ui.tsx: the building blocks of the guest menu.
import React from 'react';
import {
  Image, StyleSheet, TextInput as NativeTextInput, View, useWindowDimensions,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { BrandMark } from '@/components/BrandLogo';
import { FastPressable } from '@/components/FastPressable';
import { NumberTicker } from '@/components/NumberTicker';
import { Text } from '@/components/typography';
import { PanelMotionContext } from '@/components/bottom-panel/scroll';
import { useBottomPanelPan } from '@/components/bottom-panel/useBottomPanel';
import { resolveApiImage } from '@/screens/admin/menuImage';
import { IconCheck, IconChevron, IconComment, IconCutlery, IconMinus, IconPlus } from './icons';
import { DISPLAY, knobShadow, useQr } from './theme';

/** PWA max-w-md: the guest pages are as wide as a phone on any screen. */
export const FRAME = 448;
export const useFrameWidth = () => Math.min(useWindowDimensions().width, FRAME);

/** PWA .qr-press: the element shrinks a little under the finger. */
export const press = (style: StyleProp<ViewStyle>, disabled = false) => ({ pressed }: { pressed: boolean }): StyleProp<ViewStyle> =>
  [style, pressed && ui.pressed, disabled && ui.disabled];

/** A heading in the display face. */
export function Display({ size, line, spacing = 0, style, children }: { size: number; line: number; spacing?: number; style?: StyleProp<TextStyle>; children: React.ReactNode }) {
  const { c } = useQr();
  return <Text accessibilityRole="header" style={[DISPLAY, { fontSize: size, lineHeight: line, letterSpacing: spacing, color: c.ink }, style]}>{children}</Text>;
}

/** Логотип заведения; пока кафе не загрузило свой — знак EDU POS. */
export function CafeLogo({ src, size = 40 }: { src: string | null; size?: number }) {
  const { c } = useQr();
  const resolved = resolveApiImage(src);
  const [failed, setFailed] = React.useState<string | null>(null);
  const round = { width: size, height: size, borderRadius: size / 2 };
  return resolved && failed !== resolved
    ? <Image source={{ uri: resolved }} onError={() => setFailed(resolved)} style={[round, { backgroundColor: c.soft }]} />
    : <View style={[round, ui.brand]}><BrandMark size={size * 0.5} /></View>;
}

/** Кнопка-иконка 44×44 в шапках экранов. */
export function IconButton({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={press(ui.iconButton)}>{children}</FastPressable>;
}

/** Основная кнопка в акцентном цвете кафе. */
export function AccentButton({ title, onPress, disabled = false, style }: { title: string; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useQr();
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={press([ui.button, { backgroundColor: c.accent }, style], disabled)}>
    <Text style={[ui.buttonText, { color: c.accentInk }]}>{title}</Text>
  </FastPressable>;
}

/** Вторая кнопка рядом с основной — серая. */
export function SoftButton({ title, onPress, style }: { title: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const { c } = useQr();
  return <FastPressable accessibilityRole="button" onPress={onPress} style={press([ui.button, { backgroundColor: c.pill }, style])}>
    <Text style={[ui.buttonText, { fontWeight: '500', color: c.ink }]}>{title}</Text>
  </FastPressable>;
}

const plainNumber = (value: number) => String(value);
const STEPPER = {
  /** Белый на фото карточки. */
  card: { height: 38, radius: 19, button: 32, icon: 22, size: 14, weight: '700' },
  /** Крупный серый в подвале шторки блюда. */
  footer: { height: 56, radius: 17, button: 40, icon: 23, size: 16, weight: '600' },
  /** Серый в строке корзины. */
  soft: { height: 34, radius: 12, button: 31, icon: 21, size: 13, weight: '600' },
} as const;

/** Счётчик количества; минус на единице убирает позицию, если есть `onRemove`. */
export function Stepper({ value, onChange, onRemove, max = 99, variant = 'soft', disabled = false, name, style }: {
  value: number; onChange: (value: number) => void; onRemove?: () => void; max?: number; variant?: keyof typeof STEPPER; disabled?: boolean; name?: string; style?: StyleProp<ViewStyle>;
}) {
  const { t, c } = useQr();
  const look = STEPPER[variant];
  const atMin = value <= 1;
  const suffix = name ? `: ${name}` : '';
  const lessOff = disabled || (atMin && !onRemove);
  const moreOff = disabled || value >= max;
  const button = [ui.stepperButton, { width: look.button }];
  return <View style={[ui.stepper, { height: look.height, borderRadius: look.radius, backgroundColor: variant === 'card' ? c.knob : c.pill },
    variant === 'card' && knobShadow, style]}>
    <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Уменьшить')}${suffix}`} accessibilityState={{ disabled: lessOff }} disabled={lessOff}
      hitSlop={6} onPress={() => (atMin ? onRemove?.() : onChange(value - 1))} style={press(button, lessOff)}>
      <IconMinus size={look.icon} color={c.ink} />
    </FastPressable>
    <View style={ui.stepperCount}><NumberTicker value={value} format={plainNumber} style={{ fontSize: look.size, fontWeight: look.weight, color: c.ink }} /></View>
    <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Увеличить')}${suffix}`} accessibilityState={{ disabled: moreOff }} disabled={moreOff}
      hitSlop={6} onPress={() => onChange(value + 1)} style={press(button, moreOff)}>
      <IconPlus size={look.icon} color={c.ink} />
    </FastPressable>
  </View>;
}

/** Круглая отметка выбора (вариант блюда) — слева от названия. */
export function RadioMark({ checked }: { checked: boolean }) {
  const { c } = useQr();
  return <View style={[ui.radio, { borderColor: checked ? c.accent : c.line, backgroundColor: checked ? c.accent : c.soft }]}>
    {checked ? <IconCheck size={16} strokeWidth={2.6} color={c.accentInk} /> : null}
  </View>;
}

/** Фото блюда; без фото или при ошибке загрузки — приборы на сером. */
export function DishPhoto({ src, name, style }: { src: string | null; name: string; style?: StyleProp<ViewStyle> }) {
  const { c } = useQr();
  const resolved = resolveApiImage(src);
  const [failed, setFailed] = React.useState<string | null>(null);
  return <View style={[ui.photo, { backgroundColor: c.soft }, style]}>
    {resolved && failed !== resolved
      ? <Image source={{ uri: resolved }} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" accessibilityLabel={name} onError={() => setFailed(resolved)} />
      : <IconCutlery size={28} strokeWidth={1.5} color={c.muted} />}
  </View>;
}

const BADGE = {
  card: { box: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4 }, text: { fontSize: 13, lineHeight: 17 } },
  small: { box: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 3 }, text: { fontSize: 12, lineHeight: 16 } },
  tag: { box: { borderRadius: 5, paddingHorizontal: 5, paddingVertical: 2 }, text: { fontSize: 12, lineHeight: 16 } },
  thumb: { box: { borderRadius: 5, paddingHorizontal: 4, paddingVertical: 1 }, text: { fontSize: 9, lineHeight: 12 } },
} as const;

/** Зелёный бейдж скидки. `size`: card — на фото карточки, small — в узкой карточке, tag — в шторке блюда. */
export function DiscountBadge({ percent, size = 'card', style }: { percent: number; size?: keyof typeof BADGE; style?: StyleProp<ViewStyle> }) {
  if (percent <= 0) return null;
  return <View style={[ui.badge, BADGE[size].box, style]}><Text style={[ui.badgeText, BADGE[size].text]}>−{percent}%</Text></View>;
}

/** Поле ввода без перевода приложения: язык подсказки выбирает кафе. */
export const GuestInput = React.forwardRef<React.ComponentRef<typeof NativeTextInput>, TextInputProps>(function GuestInput({ style, ...props }, ref) {
  const { c, theme } = useQr();
  return <NativeTextInput {...props} ref={ref} placeholderTextColor={c.muted} selectionColor={c.accent} keyboardAppearance={theme}
    style={[ui.input, { color: c.ink }, style]} />;
});

/**
 * Шторка гостя: выезжает снизу, ручка лежит поверх содержимого (на фото — светлая). `top` и `footer` не прокручиваются.
 * `surface` — цвет нижнего поля под системной полосой жестов.
 */
export function QrSheet({ open, onClose, onDismiss, tall = false, overPhoto = false, scrollKey, top, footer, overlay, children, bottomInset = 14 }: {
  open: boolean; onClose: () => void; onDismiss?: () => void;
  /** Высокая шторка (карточка блюда) — на 92% экрана. */
  tall?: boolean;
  overPhoto?: boolean;
  /** A new key scrolls the content back to its top. */
  scrollKey?: string;
  top?: React.ReactNode;
  footer?: React.ReactNode;
  /** A menu over the whole sheet. */
  overlay?: React.ReactNode;
  children?: React.ReactNode;
  bottomInset?: number;
}) {
  const { c } = useQr();
  const insets = useSafeAreaInsets();
  return <BottomSheet visible={open} onClose={onClose} onDismiss={onDismiss} hideHandle hideHeader expanded={tall} maxHeight={tall ? '92%' : '88%'}
    paddingBottomInset={Math.max(insets.bottom, bottomInset)} bodyStyle={ui.sheetBody}
    panelStyle={{ width: '100%', maxWidth: FRAME, alignSelf: 'center', borderTopLeftRadius: tall ? 28 : 26, borderTopRightRadius: tall ? 28 : 26, backgroundColor: c.surface }}>
    <View style={[ui.sheetContent, tall && ui.fill, { backgroundColor: c.bg }]}>
      {top}
      <SheetScrollView key={scrollKey} style={[ui.sheetScroll, tall && ui.fill]} contentContainerStyle={tall ? ui.grow : undefined}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</SheetScrollView>
      {footer}
      <SheetGrip onClose={onClose} color={overPhoto ? 'rgba(255,255,255,0.7)' : c.line} />
      {overlay}
    </View>
  </BottomSheet>;
}

/** Ручка занимает только середину верхнего края: кнопки в углах шторки остаются нажимаемыми. */
function SheetGrip({ onClose, color }: { onClose: () => void; color: string }) {
  const motion = React.useContext(PanelMotionContext);
  const { t } = useQr();
  const grip = <View collapsable={false} style={ui.grip}>
    <FastPressable accessibilityRole="button" accessibilityLabel={t('Закрыть')} onPress={onClose} style={ui.gripTouch}>
      <View style={[ui.gripBar, { backgroundColor: color }]} />
    </FastPressable>
  </View>;
  return motion ? <DraggableGrip motion={motion}>{grip}</DraggableGrip> : grip;
}
function DraggableGrip({ motion, children }: { motion: NonNullable<React.ContextType<typeof PanelMotionContext>>; children: React.ReactElement }) {
  return <GestureDetector gesture={useBottomPanelPan(motion)}>{children}</GestureDetector>;
}

/** Шторка комментария: одно поле с линией в цвет акцента и кнопка «Готово». */
export function CommentSheet({ open, label, value, maxLength = 200, onSave, onClose }: {
  open: boolean; label: string; value: string; maxLength?: number; onSave: (value: string) => void; onClose: () => void;
}) {
  const { t, c } = useQr();
  const [draft, setDraft] = React.useState(value);
  const input = React.useRef<React.ComponentRef<typeof NativeTextInput>>(null);
  React.useEffect(() => {
    if (!open) return;
    setDraft(value);
    // Фокус после начала выезда шторки: иначе клавиатура дёргает анимацию.
    const timer = setTimeout(() => input.current?.focus(), 120);
    return () => clearTimeout(timer);
    // Значение читаем только в момент открытия.
  }, [open]);
  const save = () => {
    onSave(draft.trim());
    onClose();
  };
  return <QrSheet open={open} onClose={onClose} bottomInset={10}>
    <View style={[ui.comment, { backgroundColor: c.surface }]}>
      <GuestInput ref={input} value={draft} maxLength={maxLength} accessibilityLabel={label} placeholder={label} returnKeyType="done"
        onChangeText={setDraft} onSubmitEditing={save} style={[ui.lineField, { borderBottomColor: c.accent }]} />
      <AccentButton title={t('Готово')} onPress={save} />
    </View>
  </QrSheet>;
}

/** Серая строка «Комментарий…», открывающая CommentSheet. */
export function CommentRow({ value, label, onPress }: { value: string; label: string; onPress: () => void }) {
  const { c } = useQr();
  return <FastPressable accessibilityRole="button" accessibilityLabel={value ? `${label}: ${value}` : label} onPress={onPress} style={press([ui.commentRow, { backgroundColor: c.pill }])}>
    <IconComment size={21} color={c.ink} />
    <View style={{ width: 1, height: 25, backgroundColor: c.line }} />
    <Text numberOfLines={2} style={[ui.commentText, { color: value ? c.ink : c.muted }]}>{value || label}</Text>
    <IconChevron size={18} color={c.ink} />
  </FastPressable>;
}

/** Центрированное подтверждение (отправка заказа, очистка своих позиций). */
export function ConfirmModal({ open, title, text, confirmLabel, busy = false, onCancel, onConfirm }: {
  open: boolean; title: string; text: string; confirmLabel?: string; busy?: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const { t, c } = useQr();
  const { width } = useWindowDimensions();
  return <BottomSheet visible={open} onClose={onCancel} presentation="dialog" centerInViewport hideHandle hideHeader paddingBottomInset={0} bodyStyle={ui.sheetBody}
    panelStyle={{ width: Math.min(width - 48, 384), borderRadius: 26, backgroundColor: c.surface }}>
    <View style={ui.confirm}>
      <Display size={25} line={32} spacing={-0.4}>{title}</Display>
      <Text style={[ui.confirmText, { color: c.inkSoft }]}>{text}</Text>
      <View style={ui.confirmButtons}>
        <SoftButton title={t('Отмена')} onPress={onCancel} style={ui.confirmButton} />
        <AccentButton title={confirmLabel ?? t('Отправить')} onPress={onConfirm} disabled={busy} style={ui.confirmButton} />
      </View>
    </View>
  </BottomSheet>;
}

/** Зелёный круг с галочкой: заказ отправлен, отзыв принят, визит завершён. */
export function DoneMark({ size = 64, icon = 32 }: { size?: number; icon?: number }) {
  const { c } = useQr();
  return <Animated.View entering={ZoomIn.duration(220).withInitialValues({ transform: [{ scale: 0.9 }] })}
    style={[ui.doneMark, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.offerSoft }]}>
    <IconCheck size={icon} strokeWidth={2.4} color={c.offer} />
  </Animated.View>;
}

/** Экран завершённого визита: стол закрыт официантом, заказывать нельзя. */
export function ClosedScreen({ busy = false, onNewOrder, onReview }: { busy?: boolean; onNewOrder: () => void; onReview?: () => void }) {
  const { t, c } = useQr();
  return <View style={[ui.closed, { backgroundColor: c.surface }]}>
    <DoneMark size={72} icon={34} />
    <View>
      <Display size={31} line={40} spacing={-0.6} style={ui.center}>{t('Заказ завершён')}</Display>
      <Text style={[ui.center, { marginTop: 8, fontSize: 15, lineHeight: 22, color: c.ink }]}>{t('Спасибо, что были у нас! Этот заказ закрыт.')}</Text>
      <Text style={[ui.center, { marginTop: 4, fontSize: 13, lineHeight: 20, color: c.muted }]}>{t('Чтобы заказать снова, начните новый заказ.')}</Text>
    </View>
    <View style={ui.closedButtons}>
      <AccentButton title={t('Сделать новый заказ')} onPress={onNewOrder} disabled={busy} />
      {onReview ? <SoftButton title={t('Оставить отзыв')} onPress={onReview} /> : null}
    </View>
  </View>;
}

/** Toast внизу экрана меню. */
export function GuestToast({ text }: { text: string }) {
  return <View pointerEvents="none" style={ui.toastHost}>
    <Animated.View key={text} entering={FadeIn.duration(200)} style={ui.toast}>
      <Text accessibilityRole="alert" style={ui.toastText}>{text}</Text>
    </Animated.View>
  </View>;
}

const ui = StyleSheet.create({
  pressed: { transform: [{ scale: 0.96 }] },
  disabled: { opacity: 0.5 },
  brand: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#090A0C' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  button: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 17, paddingHorizontal: 12 },
  buttonText: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 },
  stepperButton: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  stepperCount: { minWidth: 20, alignItems: 'center' },
  radio: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: 13, borderWidth: 1 },
  photo: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  badge: { alignSelf: 'flex-start', backgroundColor: '#009b59' },
  badgeText: { fontWeight: '600', color: '#ffffff' },
  input: { fontFamily: 'Inter', fontSize: 16, includeFontPadding: false },
  sheetBody: { paddingHorizontal: 0, paddingVertical: 0 },
  sheetContent: { flexShrink: 1, minHeight: 0 },
  sheetScroll: { flexShrink: 1, minHeight: 0 },
  fill: { flex: 1, minHeight: 0 },
  grow: { flexGrow: 1 },
  grip: { position: 'absolute', top: 0, left: '50%', marginLeft: -44, width: 88, height: 24, zIndex: 20 },
  gripTouch: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  gripBar: { width: 34, height: 4, borderRadius: 3 },
  comment: { paddingHorizontal: 16, paddingTop: 26 },
  lineField: { minHeight: 52, marginBottom: 20, borderBottomWidth: 2, paddingHorizontal: 0, paddingTop: 10, paddingBottom: 13 },
  commentRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 17, paddingHorizontal: 10, paddingVertical: 6 },
  commentText: { flex: 1, minWidth: 0, paddingLeft: 4, fontSize: 12, lineHeight: 15, fontWeight: '500' },
  confirm: { padding: 20, paddingBottom: 10 },
  confirmText: { marginTop: 8, fontSize: 15, lineHeight: 22 },
  confirmButtons: { marginTop: 20, flexDirection: 'row', gap: 8 },
  confirmButton: { flex: 1 },
  doneMark: { alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  closed: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingHorizontal: 28 },
  closedButtons: { width: '100%', maxWidth: 320, gap: 8 },
  toastHost: { position: 'absolute', left: 16, right: 16, bottom: 96, zIndex: 40, alignItems: 'center' },
  toast: { borderRadius: 14, backgroundColor: '#1f2024', paddingHorizontal: 16, paddingVertical: 12, elevation: 6 },
  toastText: { fontSize: 14, lineHeight: 20, textAlign: 'center', color: '#ffffff' },
});
