import { StaffShiftCard } from '@/components/StaffShiftGate';
import { ScrollView, View } from '@/components/themed';
import React, { useRef, useState } from 'react';
import { PanResponder, StyleSheet, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Text } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button, Card } from '@/components/ui';
import { Toggle } from '@/components/ui';
import { colors, fontSize, radius, spacing } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { Joined, PosDialog, Tile } from '@/screens/waiter/pos/PosParts';
import { kitchenVoice } from '@/services/kitchenVoice';
import { KitchenHandControlSetting } from '@/features/hand-control/KitchenHandControl';
import {
  KITCHEN_SPEAKERS,
  KITCHEN_SPEECH_RATES,
  KITCHEN_VOICE_TEST_SCENARIOS,
  WAITER_VOICE_TEST_SCENARIOS,
  getKitchenVoiceSettings,
  useKitchenVoiceSettings,
  type KitchenSpeechRate,
  type KitchenVoiceSettings,
} from '@/services/kitchenVoiceSettings';
import { defaultWaiterVoice, useWaiterVoiceSettings } from '@/services/waiterVoiceSettings';
import { waiterVoice } from '@/services/waiterVoice';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { KitchenTapFeedbackSetting } from './KitchenTapFeedback';

type VoiceSettingsValue = Pick<KitchenVoiceSettings, 'speaker' | 'speechRate'> & Partial<Pick<KitchenVoiceSettings, 'notificationsEnabled' | 'voiceEnabled'>>;

/** Настройки озвучки кухни в нижнем листе (оставлено для совместимости). */
export function KitchenVoiceSettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const settings = useKitchenVoiceSettings();
  return (
    <VoiceSettingsSheet visible={visible} onClose={onClose} settings={settings}
      patchSettings={settings.patch} getPreviewSettings={getKitchenVoiceSettings} />
  );
}

export function WaiterVoiceSettingsSheet({ visible, onClose, userId }: {
  visible: boolean;
  onClose: () => void;
  userId: string;
}) {
  const preference = useWaiterVoiceSettings((state) => state.byUser[userId] ?? defaultWaiterVoice);
  const patch = useWaiterVoiceSettings((state) => state.patch);
  return (
    <VoiceSettingsSheet
      visible={visible}
      onClose={onClose}
      settings={{ ...defaultWaiterVoice, ...preference }}
      patchSettings={(next) => {
        patch(userId, next);
        if (next.voiceEnabled === false) void waiterVoice.clear();
      }}
      getPreviewSettings={() => ({
        ...defaultWaiterVoice,
        ...useWaiterVoiceSettings.getState().byUser[userId],
        preferredModel: 'v5_2_ru',
        fallbackModel: 'v4_ru',
      })}
      waiter
    />
  );
}

/**
 * Раздел «Настройки» кухни/бара — как PWA KitchenVoiceSettings без waiterId:
 * слева смена, управление рукой, тема, «Показывать нажатия» и «Выйти», справа карточка «Озвучка».
 * Two columns from a small tablet (PWA md 2fr:3fr), the voice card grows on a wide one (lg 1fr:2fr).
 * Без права менять заказы озвучка и рука не показываются (PWA `!canChangeOrders`).
 */
export function KitchenSettingsPanel({ voice, onLogout }: { voice: boolean; onLogout: () => void }) {
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const large = width >= 1024;
  const settings = useKitchenVoiceSettings();
  const test = useVoiceTest(getKitchenVoiceSettings, false);
  const left = (
    <View style={styles.column}>
      <StaffShiftCard />
      {voice ? <KitchenHandControlCard /> : null}
      <Card style={StyleSheet.flatten([styles.settingCard, { paddingHorizontal: width >= 640 ? 24 : 16 }])}><ThemeSwitch /></Card>
      <KitchenTapFeedbackSetting />
      {/* PWA KitchenLogoutButton: the bar above has no room for it. */}
      <Button title="Выйти" variant="secondary" danger icon="logout" onPress={onLogout} />
    </View>
  );
  return (
    <ScrollView style={styles.flex} contentContainerStyle={[styles.panel, { padding: width >= 640 ? 24 : 16 }]}>
      {voice ? (
        <View style={[styles.panelInner, wide && styles.panelWide, large && styles.panelLarge]}>
          <View style={wide ? { flex: large ? 1 : 2, minWidth: 0 } : undefined}>{left}</View>
          <Card style={StyleSheet.flatten([styles.voiceCard, { paddingHorizontal: width >= 640 ? 24 : 16 }, wide && { flex: large ? 2 : 3, minWidth: 0 }])}>
            <Text style={styles.voiceTitle} translate>Озвучка</Text>
            <VoiceControls settings={settings} patch={(next) => {
              settings.patch(next);
              test.setTestMessage('');
            }} />
            <View style={styles.section}>
              <VoicePreview getPreviewSettings={getKitchenVoiceSettings} test={test} />
            </View>
          </Card>
        </View>
      ) : (
        <View style={[styles.panelInner, { maxWidth: 672 }]}>{left}</View>
      )}
    </ScrollView>
  );
}

function KitchenHandControlCard() {
  // PWA KitchenVoiceSettings cards: px-4 sm:px-6.
  const { width } = useWindowDimensions();
  return <Card style={StyleSheet.flatten([styles.settingCard, { paddingHorizontal: width >= 640 ? 24 : 16 }])}><KitchenHandControlSetting bare /></Card>;
}

function useVoiceTest(getPreviewSettings: () => KitchenVoiceSettings, waiter: boolean) {
  const [testing, setTesting] = useState(false);
  const [waiterScenarioIndex, setWaiterScenarioIndex] = useState(0);
  const [testMessage, setTestMessage] = useState('');
  const test = async () => {
    setTesting(true);
    setTestMessage('');
    const scenario = waiter
      ? WAITER_VOICE_TEST_SCENARIOS[waiterScenarioIndex]
      : KITCHEN_VOICE_TEST_SCENARIOS[Math.floor(Math.random() * KITCHEN_VOICE_TEST_SCENARIOS.length)];
    try {
      await kitchenVoice.testScenario(scenario, getPreviewSettings());
      if (waiter) setWaiterScenarioIndex((index) => (index + 1) % WAITER_VOICE_TEST_SCENARIOS.length);
      setTestMessage('Тест озвучки завершён');
    } catch (err) {
      console.error('[kitchen-tts] тест озвучки не удался:', err);
      setTestMessage('Не удалось воспроизвести тест');
    } finally {
      setTesting(false);
    }
  };
  return { testing, testMessage, setTestMessage, test };
}

function VoicePreview({ getPreviewSettings, waiter = false, test: external }: {
  getPreviewSettings: () => KitchenVoiceSettings;
  waiter?: boolean;
  test?: ReturnType<typeof useVoiceTest>;
}) {
  const own = useVoiceTest(getPreviewSettings, waiter);
  const { testing, testMessage, test } = external ?? own;
  return (
    <View>
      <Button title={testing ? 'Тестируем...' : 'Тестировать'} fontWeight="600" disabled={testing} onPress={() => void test()} size="md" style={{ borderRadius: 8, paddingHorizontal: 12 }} />
      {testMessage ? (
        <Text style={[styles.testMessage, { color: testMessage.includes('Не удалось') ? colors.danger : colors.success }]} translate>
          {testMessage}
        </Text>
      ) : null}
    </View>
  );
}

function VoiceControls({ settings, patch, waiter = false, flush = false }: {
  settings: VoiceSettingsValue;
  patch: (next: Partial<KitchenVoiceSettings>) => void;
  waiter?: boolean;
  /** In a sheet the title bar already draws the line above «Голос». */
  flush?: boolean;
}) {
  const { width } = useWindowDimensions();
  const twoColumns = !waiter && width >= 640;
  return (
    <>
      <View style={flush ? styles.firstSection : styles.section}>
        <Text style={styles.sectionTitle} translate>Голос</Text>
        <View style={styles.speakerGrid}>
          {Array.from({ length: Math.ceil(KITCHEN_SPEAKERS.length / 3) }, (_, row) => KITCHEN_SPEAKERS.slice(row * 3, row * 3 + 3)).map((row) => (
            <View key={row[0].value} style={styles.speakerGridRow}>
              {row.map((speaker) => {
                const active = settings.speaker === speaker.value;
                return (
                  <FastPressable
                    key={speaker.value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => patch({ speaker: speaker.value })}
                    style={[styles.speakerRow, active && styles.speakerRowActive]}
                  >
                    <View style={[styles.radio, active && { borderColor: colors.primary }]}>
                      {active ? <View style={styles.radioDot} /> : null}
                    </View>
                    <Text style={[styles.speakerName, active && { color: colors.primary }]} numberOfLines={1} translate>{speaker.label}</Text>
                  </FastPressable>
                );
              })}
              {Array.from({ length: 3 - row.length }, (_, index) => <View key={index} style={styles.speakerCell} />)}
            </View>
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <View style={twoColumns ? styles.toggleGrid : undefined}>
          <View style={[styles.settingRow, twoColumns && styles.toggleCell]}>
            <Text style={styles.settingLabel} translate>{waiter ? 'Звук уведомлений' : 'Уведомления'}</Text>
            <Toggle checked={!!settings.notificationsEnabled} onChange={(value) => patch({ notificationsEnabled: value })}
              accessibilityLabel={waiter ? 'Звук уведомлений' : 'Уведомления'} />
          </View>
          <View style={[styles.settingRow, twoColumns && styles.toggleCell]}>
            <Text style={styles.settingLabel} translate>Голосовая озвучка</Text>
            <Toggle checked={!!settings.voiceEnabled} onChange={(value) => patch({ voiceEnabled: value })} accessibilityLabel="Голосовая озвучка" />
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle} translate>Скорость озвучки</Text>
        <SpeedSlider rates={KITCHEN_SPEECH_RATES} value={settings.speechRate} onChange={(rate) => patch({ speechRate: rate })} />
      </View>
    </>
  );
}

function VoiceSettingsSheet({ visible, onClose, settings, patchSettings, getPreviewSettings, waiter = false }: {
  visible: boolean;
  onClose: () => void;
  settings: VoiceSettingsValue;
  patchSettings: (next: Partial<KitchenVoiceSettings>) => void;
  getPreviewSettings: () => KitchenVoiceSettings;
  waiter?: boolean;
}) {
  const till = usePosPalette();
  const test = useVoiceTest(getPreviewSettings, waiter);
  const patch = (next: Partial<KitchenVoiceSettings>) => {
    patchSettings(next);
    test.setTestMessage('');
  };
  if (till && waiter) {
    return (
      <PosDialog visible={visible} onClose={onClose} title="Настройки озвучки" width={576} footer={<>
        <Button size="lg" title={test.testing ? 'Тестируем...' : 'Тестировать'} disabled={test.testing} onPress={() => void test.test()} />
        {test.testMessage ? <Text accessibilityLiveRegion="polite" style={[styles.tillTestMessage, {
          color: test.testMessage.includes('Не удалось') ? colors.danger : colors.success }]} translate>{test.testMessage}</Text> : null}
      </>}>
        <TillVoiceChoices settings={settings} onChange={patch} muted={till.muted} />
      </PosDialog>
    );
  }
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Настройки озвучки" maxHeight="88%" panelStyle={{ maxWidth: 576 }}
      footer={<View style={{ paddingBottom: spacing.md }}><VoicePreview getPreviewSettings={getPreviewSettings} waiter={waiter} test={test} /></View>}>
      <VoiceControls settings={settings} patch={patch} waiter={waiter} flush />
    </BottomSheet>
  );
}

const SPEED_TILES = KITCHEN_SPEECH_RATES.map((rate) => ({ value: rate, label: `${rate.toFixed(1)}x` }));

/** One setting of the till: its name and the tiles of its values, joined into one block (PWA pos-menu-group + Choice). */
function TillChoice<T extends string | number>({ label, value, options, onChange, muted, half = false }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  muted: string;
  half?: boolean;
}) {
  return (
    <View style={[styles.tillPart, half && styles.tillHalf]}>
      <Text accessibilityRole="header" style={[styles.tillGroup, { color: muted }]} translate>{label}</Text>
      <Joined label={label}>
        {options.map((option) => (
          <Tile key={option.value} grow square kind={option.value === value ? 'accent' : 'plain'} pressed={option.value === value}
            onPress={() => onChange(option.value)}>{option.label}</Tile>
        ))}
      </Joined>
    </View>
  );
}

/** The same settings in the tiles of the till (PWA TillVoiceChoices). */
function TillVoiceChoices({ settings, onChange, muted }: {
  settings: VoiceSettingsValue;
  onChange: (next: Partial<KitchenVoiceSettings>) => void;
  muted: string;
}) {
  const turn = (label: string, on: boolean | undefined, onLabel: string, offLabel: string, set: (value: boolean) => void) => (
    <TillChoice half muted={muted} label={label} value={on ? 'on' : 'off'} onChange={(value) => set(value === 'on')}
      options={[{ value: 'on', label: onLabel }, { value: 'off', label: offLabel }]} />
  );
  return (
    <View style={styles.tillParts}>
      <TillChoice muted={muted} label="Голос" value={settings.speaker} options={KITCHEN_SPEAKERS} onChange={(speaker) => onChange({ speaker })} />
      <TillChoice muted={muted} label="Скорость озвучки" value={settings.speechRate} options={SPEED_TILES} onChange={(speechRate) => onChange({ speechRate })} />
      <View style={styles.tillPair}>
        {turn('Звук уведомлений', settings.notificationsEnabled, 'Включён', 'Выключен', (notificationsEnabled) => onChange({ notificationsEnabled }))}
        {turn('Голосовая озвучка', settings.voiceEnabled, 'Включена', 'Выключена', (voiceEnabled) => onChange({ voiceEnabled }))}
      </View>
    </View>
  );
}

/** Дискретный ползунок скорости — PWA SpeedSlider: пружинящий ползунок, вспышка пройденных
 *  остановок, «сплющивание» на каждой новой остановке и пузырь со значением при удержании. */
function SpeedSlider({ rates, value, onChange }: {
  rates: KitchenSpeechRate[];
  value: KitchenSpeechRate;
  onChange: (rate: KitchenSpeechRate) => void;
}) {
  const reduceMotion = useReducedMotion();
  const n = rates.length;
  const index = Math.max(0, rates.indexOf(value));
  const posOf = (i: number) => (n > 1 ? i / (n - 1) : 0);

  const trackRef = useRef<View>(null);
  const widthRef = useRef(0);
  const pageXRef = useRef(0);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const ratesRef = useRef(rates);
  ratesRef.current = rates;
  const [trackWidth, setTrackWidth] = useState(0);
  const [dragging, setDragging] = useState(false);

  const position = useSharedValue(posOf(index));
  const squashX = useSharedValue(1);
  const squashY = useSharedValue(1);
  const nudge = useSharedValue(0);
  const held = useSharedValue(0);
  const previous = useRef<number | null>(null);
  const [flash, setFlash] = useState<{ from: number; to: number; id: number } | null>(null);

  React.useEffect(() => {
    const from = previous.current;
    previous.current = index;
    const target = posOf(index);
    if (reduceMotion || from === null) { position.value = target; return; }
    position.value = withSpring(target, { damping: 14, stiffness: 260, mass: 0.8 });
    if (from === index) return;
    const direction = index > from ? 1 : -1;
    const timing = (duration: number) => ({ duration, easing: Easing.bezier(0.3, 0.7, 0.4, 1) });
    squashX.value = withSequence(withTiming(1.35, timing(1)), withTiming(0.9, timing(205)), withTiming(1.05, timing(140)), withTiming(1, timing(115)));
    squashY.value = withSequence(withTiming(0.78, timing(1)), withTiming(1.14, timing(205)), withTiming(0.97, timing(140)), withTiming(1, timing(115)));
    nudge.value = withSequence(withTiming(-6 * direction, timing(1)), withTiming(2 * direction, timing(205)), withTiming(0, timing(255)));
    setFlash({ from: Math.min(from, index), to: Math.max(from, index), id: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, reduceMotion]);

  React.useEffect(() => {
    held.value = reduceMotion ? (dragging ? 1 : 0) : withTiming(dragging ? 1 : 0, { duration: 200 });
  }, [dragging, held, reduceMotion]);

  const setFromX = (absX: number) => {
    const w = widthRef.current;
    if (w <= 0) return;
    const rts = ratesRef.current;
    const ratio = Math.min(1, Math.max(0, (absX - pageXRef.current) / w));
    const next = rts[Math.round(ratio * (rts.length - 1))];
    if (next !== valueRef.current) onChangeRef.current(next);
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const pageX = e.nativeEvent.pageX;
        setDragging(true);
        trackRef.current?.measureInWindow((x, _y, w) => {
          pageXRef.current = x;
          if (w > 0) widthRef.current = w;
          setFromX(pageX);
        });
      },
      onPanResponderMove: (e) => setFromX(e.nativeEvent.pageX),
      onPanResponderRelease: () => setDragging(false),
      onPanResponderTerminate: () => setDragging(false),
    }),
  ).current;

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setTrackWidth(e.nativeEvent.layout.width);
  };

  const fillStyle = useAnimatedStyle(() => ({ width: position.value * trackWidth }));
  const thumbHost = useAnimatedStyle(() => ({ transform: [{ translateX: position.value * trackWidth - 10 }] }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: nudge.value }, { scale: 1 + held.value * 0.3 }, { scaleX: squashX.value }, { scaleY: squashY.value }],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: held.value, transform: [{ scale: 0.6 + held.value * 0.4 }] }));
  const bubbleStyle = useAnimatedStyle(() => ({
    opacity: held.value,
    transform: [{ translateY: (1 - held.value) * 6 }, { scale: 0.75 + held.value * 0.25 }],
  }));

  return (
    <View style={styles.sliderWrap}>
      <View ref={trackRef} onLayout={onLayout} style={styles.sliderTrack} {...pan.panHandlers}
        accessible accessibilityRole="adjustable" accessibilityLabel="Скорость озвучки" accessibilityValue={{ text: `${value.toFixed(1)}x` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment' && index < n - 1) onChange(rates[index + 1]);
          if (event.nativeEvent.actionName === 'decrement' && index > 0) onChange(rates[index - 1]);
        }}>
        <View style={styles.sliderRail} />
        <Animated.View style={[styles.sliderFill, fillStyle]} />
        {rates.map((r, i) => (
          <SliderDot key={r} on={i <= index} left={posOf(i) * trackWidth}
            flashDelay={flash && i >= flash.from && i <= flash.to ? Math.abs(i - (index === flash.to ? flash.from : flash.to)) * 45 : null}
            flashId={flash?.id ?? 0} reduceMotion={reduceMotion} />
        ))}
        <Animated.View pointerEvents="none" style={[styles.thumbHost, thumbHost]}>
          <Animated.View style={[styles.bubble, bubbleStyle]}>
            <Text style={styles.bubbleText}>{value.toFixed(1)}x</Text>
          </Animated.View>
          <Animated.View style={[styles.thumbGlow, glowStyle]} />
          <Animated.View style={[styles.sliderThumb, thumbStyle]} />
        </Animated.View>
      </View>
      <View style={styles.sliderLabels}>
        {rates.map((r, i) => (
          <FastPressable key={r} onPress={() => onChange(r)} style={[styles.sliderLabelHit, { left: posOf(i) * trackWidth - 22 }]}>
            <Text style={[styles.sliderLabel, r === value && styles.sliderLabelActive]}>{r.toFixed(1)}x</Text>
          </FastPressable>
        ))}
      </View>
    </View>
  );
}

function SliderDot({ on, left, flashDelay, flashId, reduceMotion }: {
  on: boolean;
  left: number;
  flashDelay: number | null;
  flashId: number;
  reduceMotion: boolean;
}) {
  const scale = useSharedValue(1);
  React.useEffect(() => {
    if (flashDelay === null || reduceMotion) return;
    scale.value = withDelay(flashDelay, withSequence(
      withTiming(2.1, { duration: 152, easing: Easing.out(Easing.ease) }),
      withTiming(1, { duration: 228, easing: Easing.out(Easing.ease) }),
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashId]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={[styles.sliderDot, { left: left - 4 }, on ? styles.sliderDotOn : styles.sliderDotOff, animated]} />;
}

const styles = StyleSheet.create({
  tillParts: { gap: 16, paddingVertical: 8 },
  tillPart: { gap: 8 },
  tillPair: { flexDirection: 'row', gap: 10 },
  tillHalf: { flex: 1, minWidth: 0 },
  tillGroup: { fontSize: 14, fontWeight: '500' },
  tillTestMessage: { marginTop: 8, textAlign: 'center', fontSize: 14 },
  flex: { flex: 1 },
  panel: { flexGrow: 1 },
  panelInner: { width: '100%', maxWidth: 1152, alignSelf: 'center', gap: spacing.lg },
  panelWide: { flexDirection: 'row', alignItems: 'flex-start' },
  panelLarge: { gap: spacing.xl },
  column: { gap: spacing.lg },
  settingCard: { paddingVertical: spacing.md },
  voiceCard: { paddingVertical: spacing.lg },
  voiceTitle: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  section: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg, marginTop: spacing.lg },
  firstSection: { paddingTop: spacing.xs },
  sectionTitle: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary, marginBottom: spacing.md },
  speakerGrid: { gap: 6 },
  speakerGridRow: { flexDirection: 'row', gap: 6 },
  speakerCell: { flex: 1, minWidth: 0 },
  speakerRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.sm,
    paddingHorizontal: 4,
    paddingVertical: spacing.sm,
  },
  speakerRowActive: { backgroundColor: colors.primarySoft },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  speakerName: { flexShrink: 1, fontSize: fontSize.base, fontWeight: '500', color: colors.textSecondary },
  toggleGrid: { flexDirection: 'row', columnGap: 32 },
  toggleCell: { flex: 1 },
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg, paddingVertical: spacing.sm },
  settingLabel: { flex: 1, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  sliderWrap: { paddingHorizontal: 10 },
  sliderTrack: { height: 28, justifyContent: 'center' },
  sliderRail: { position: 'absolute', left: 0, right: 0, top: 11, height: 6, borderRadius: 999, backgroundColor: colors.background },
  sliderFill: { position: 'absolute', left: 0, top: 11, height: 6, borderRadius: 999, backgroundColor: colors.primary },
  sliderDot: { position: 'absolute', top: 10, width: 8, height: 8, borderRadius: 4 },
  sliderDotOn: { backgroundColor: colors.primary },
  sliderDotOff: { backgroundColor: colors.slate300 },
  thumbHost: { position: 'absolute', left: 0, top: 4, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  thumbGlow: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,91,255,0.18)' },
  sliderThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.card,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  bubble: { position: 'absolute', bottom: 30, minWidth: 40, alignItems: 'center', borderRadius: 999, backgroundColor: colors.primary, paddingHorizontal: 8, paddingVertical: 2, elevation: 4, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  bubbleText: { fontSize: 11, fontWeight: '600', color: colors.white },
  // PWA: the stop labels sit in an mt-2 h-4 row. The row keeps that footprint (8 above, 16 tall) through negative
  // margins but is 44 tall, so each label keeps a 44×44 touch target centred on its text.
  sliderLabels: { position: 'relative', marginTop: spacing.sm - 14, marginBottom: -14, height: 44 },
  sliderLabelHit: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sliderLabel: { fontSize: fontSize.xs, fontWeight: '600', color: colors.textMuted },
  sliderLabelActive: { color: colors.primary, transform: [{ scale: 1.15 }] },
  testMessage: { marginTop: spacing.sm, fontSize: fontSize.xs, textAlign: 'center' },
});
