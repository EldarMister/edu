import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';

export type RadialAction = 'status' | 'pack' | 'move' | 'cancel';

type Props = {
  open: boolean;
  onClose: () => void;
  onAction: (action: RadialAction) => void;
  /** Действия, недоступные для выбранного блюда (кнопка видна, но приглушена). */
  disabled?: Partial<Record<RadialAction, boolean>>;
  /** Действия, которых в кафе нет совсем (упаковки не заведены): кнопок нет, остальные расходятся по дуге. */
  hidden?: Partial<Record<RadialAction, boolean>>;
  durationMs?: number;
  /** На сколько dp меню заходит ниже своей области (на блок итогов), чтобы стоять ниже. */
  overhang?: number;
};

// Первые 35% — вылетает X, остальное — расходятся четыре кнопки. Закрытие идёт по той же кривой назад.
const FIRST_STAGE = 0.35;
const READY_AT = 0.85;
// Позиции кнопок относительно центра X, в dp при ширине 350.
const ACTIONS: { id: RadialAction; x: number; y: number }[] = [
  { id: 'status', x: -104, y: -40 },
  { id: 'pack', x: -38, y: -94 },
  { id: 'move', x: 38, y: -94 },
  { id: 'cancel', x: 104, y: -40 },
];
// Three buttons on the same arc, when one of the four is not offered.
const ARC_OF_THREE = [{ x: -100, y: -48 }, { x: 0, y: -106 }, { x: 100, y: -48 }];
const ACTION_SIZE = 65;
const CLOSE_SIZE = 58;
const CENTER_BOTTOM = 36;
const FILL = 'rgba(53,53,53,0.78)';
const FILL_PRESSED = 'rgba(75,75,75,0.85)';
const INK = '#EEEEEE';
const INK_OFF = 'rgba(238,238,238,0.45)';

function clamp(v: number) {
  'worklet';
  return Math.max(0, Math.min(1, v));
}
function easeOutCubic(v: number) {
  'worklet';
  return 1 - Math.pow(1 - clamp(v), 3);
}

function Icon({ name, size, color, strokeWidth }: { name: RadialAction | 'close'; size: number; color: string; strokeWidth: number }) {
  const common = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {name === 'status' && <><Rect x={3} y={3} width={18} height={18} rx={3} {...common} /><Path d="m7 12 3.5 3.5L17 9" {...common} /></>}
    {name === 'pack' && <Path d="M5 7h14l2 14H3L5 7Z M8 9V6a4 4 0 0 1 8 0v3" {...common} />}
    {name === 'move' && <Path d="M4 8h13m-4-4 4 4-4 4M20 16H7m4-4-4 4 4 4" {...common} />}
    {(name === 'cancel' || name === 'close') && <Path d="m5 5 14 14M19 5 5 19" {...common} />}
  </Svg>;
}

/**
 * Радиальное меню блюда (порт PWA RadialMenu). Лежит поверх списка позиций (родитель — relative),
 * вне прокрутки, и остаётся смонтированным, пока обратная анимация не доиграет до конца.
 */
export function RadialMenu({ open, onClose, onAction, disabled, hidden, durationMs = 500, overhang = 0 }: Props) {
  const shown = ACTIONS.filter(({ id }) => !hidden?.[id]);
  const layout = shown.length === 3 ? shown.map((action, i) => ({ ...action, ...ARC_OF_THREE[i] })) : shown;
  const t = useT();
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const opening = useSharedValue(open);
  const [width, setWidth] = useState(0);
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(open);
  const unit = Math.min((width || 350) / 350, 1.15);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useEffect(() => {
    opening.value = open;
    if (!mounted) return;
    const target = open ? 1 : 0;
    // Быстрое повторное открытие с почти раскрытого меню не пересекает порог снова — кнопки готовы сразу.
    setReady(open && progress.value >= READY_AT);
    if (reduceMotion || durationMs <= 0 || progress.value === target) {
      progress.value = target;
      setReady(open);
      if (!open) setMounted(false);
      return;
    }
    // Продолжаем с текущей точки: закрытие посреди открытия не прыгает.
    progress.value = withTiming(target, { duration: Math.abs(target - progress.value) * durationMs, easing: Easing.linear },
      (finished) => { if (finished && target === 0) runOnJS(setMounted)(false); });
  }, [open, mounted, durationMs, reduceMotion, opening, progress]);

  // Кнопки почти на месте — нажатие уже принимается, чтобы не пропадали тапы в конце раскрытия.
  useAnimatedReaction(() => progress.value >= READY_AT, (now, previous) => {
    if (now && !previous && opening.value) runOnJS(setReady)(true);
  });

  // Системная «назад» (Android) закрывает меню, как Escape в PWA.
  useEffect(() => {
    if (!open) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onCloseRef.current(); return true; });
    return () => subscription.remove();
  }, [open]);

  const center = { x: width / 2, bottom: CENTER_BOTTOM * unit };
  const closeSize = CLOSE_SIZE * unit;
  const closeStyle = useAnimatedStyle(() => {
    const a = clamp(progress.value / FIRST_STAGE);
    const slide = easeOutCubic(a);
    // X стартует целиком за нижним краем области.
    const travel = CENTER_BOTTOM * unit + (CLOSE_SIZE * unit) / 2 + 8;
    return {
      opacity: Math.min(1, a * 4),
      transform: [{ translateY: (1 - slide) * travel }, { scale: 0.92 + 0.08 * slide }],
    };
  }, [unit]);

  const labels: Record<RadialAction, string> = {
    status: t('Поменять статус'),
    pack: t('Упаковать'),
    move: t('Перенести'),
    cancel: t('Отменить'),
  };

  return (
    <View pointerEvents="box-none" style={[styles.root, { bottom: -overhang }]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      {mounted && width > 0 ? <>
        {layout.map(({ id, x, y }) => (
          <ActionButton key={id} progress={progress} unit={unit} x={x} y={y} center={center}
            label={labels[id]} icon={id} off={!!disabled?.[id]} active={open && ready}
            onPress={() => { if (open && ready) onAction(id); }} />
        ))}
        <Animated.View pointerEvents={open ? 'auto' : 'none'}
          style={[styles.slot, { width: closeSize, height: closeSize, left: center.x - closeSize / 2, bottom: center.bottom - closeSize / 2 }, closeStyle]}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Закрыть меню')} onPress={onClose}
            style={({ pressed }) => [styles.circle, { borderRadius: closeSize / 2, backgroundColor: pressed ? FILL_PRESSED : FILL }]}>
            <Icon name="close" size={28 * unit} color={INK} strokeWidth={1.8} />
          </Pressable>
        </Animated.View>
      </> : null}
    </View>
  );
}

function ActionButton({ progress, unit, x, y, center, label, icon, off, active, onPress }: {
  progress: SharedValue<number>;
  unit: number;
  x: number;
  y: number;
  center: { x: number; bottom: number };
  label: string;
  icon: RadialAction;
  off: boolean;
  active: boolean;
  onPress: () => void;
}) {
  const size = ACTION_SIZE * unit;
  const style = useAnimatedStyle(() => {
    const b = clamp((progress.value - FIRST_STAGE) / (1 - FIRST_STAGE));
    const spread = easeOutCubic(b);
    return {
      opacity: Math.min(1, b * 3),
      transform: [{ translateX: x * unit * spread }, { translateY: y * unit * spread }, { scale: 0.48 + 0.52 * spread }],
    };
  }, [unit, x, y]);
  const ink = off ? INK_OFF : INK;
  return (
    <Animated.View pointerEvents={active ? 'auto' : 'none'}
      style={[styles.slot, { width: size, height: size, left: center.x - size / 2, bottom: center.bottom - size / 2 }, style]}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} onPress={onPress}
        style={({ pressed }) => [styles.circle, { borderRadius: size / 2, backgroundColor: pressed ? FILL_PRESSED : FILL }]}>
        <Icon name={icon} size={21 * unit} color={ink} strokeWidth={1.65} />
        <Text style={[styles.label, { color: ink, fontSize: 10.5 * unit, lineHeight: 12 * unit }]} numberOfLines={2}>
          {label.replace(' ', '\n')}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, overflow: 'hidden' },
  slot: { position: 'absolute' },
  circle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.035)',
  },
  label: { marginTop: 3, maxWidth: '90%', textAlign: 'center', fontWeight: '500' },
});
