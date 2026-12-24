// Port of PWA features/admin/pages/ai/AiComposer.tsx: the message field with files, the model picker and voice input.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, PanResponder, StyleSheet, useWindowDimensions, View as NativeView, type ViewInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ActivityIndicator, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { deleteTempFile } from '@/lib/ttsFile';
import { useLocale } from '@/store/locale';
import { colors, radius, useThemeColors, useThemeMode } from '@/theme';
import { AI_MODE_TEXT, aiClock, aiDictated, aiFileSize, aiModeName } from '@/utils/eduAi';
import { transcribeVoice, type AiFile, type AiMode, type AiStatus, type AiVoiceLanguage } from '@/services/api/ai';
import { aiAttachLabel, aiCanAttach, aiMostFiles } from './aiBatch';
import { AI_ICON, AiIcon } from './aiUi';
import { useVoiceRecorder, type VoiceProblem } from './useVoiceRecorder';

const LANGUAGES: { key: AiVoiceLanguage; label: string }[] = [{ key: 'auto', label: 'Авто' }, { key: 'ky', label: 'Кыргызча' }, { key: 'ru', label: 'Русский' }];
const LANGUAGE_KEYS = LANGUAGES.map(({ key }) => key);
/** The PWA speaks of the browser's settings; on the phone the microphone is allowed in the phone's own. */
const PROBLEMS: Record<VoiceProblem, string> = {
  denied: 'Доступ к микрофону запрещён. Разрешите его в настройках телефона.',
  short: 'Запись слишком короткая. Нажмите на микрофон и говорите.',
  failed: 'Не удалось включить микрофон. Попробуйте ещё раз.',
};

/** PWA useSaved: the choice is remembered on the device; until it is read, or when it cannot be, the usual one is used. */
export function useSaved<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState<T | null>(null);
  const choices = useRef(allowed);
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then((saved) => {
      if (active && saved && choices.current.includes(saved as T)) setValue((current) => current ?? saved as T);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [key]);
  const save = useCallback((next: T) => {
    setValue(next);
    void AsyncStorage.setItem(key, next).catch(() => undefined);
  }, [key]);
  return [value ?? fallback, save] as const;
}

export function FileChip({ file, onRemove, onCard }: { file: AiFile; onRemove?: () => void; onCard?: boolean }) {
  const t = useT();
  return <View style={[styles.file, onCard && styles.fileOnCard]}>
    <AiIcon d={AI_ICON.file} size={16} />
    <Text style={styles.fileName} numberOfLines={1}>{file.name}</Text>
    <Text style={styles.fileSize} numberOfLines={1}>{aiFileSize(file.size)}</Text>
    {onRemove ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Убрать файл')}: ${file.name}`} onPress={onRemove} hitSlop={6} style={styles.fileRemove}>
      <AiIcon d={AI_ICON.close} size={14} color={colors.textMuted} width={2.4} />
    </FastPressable> : null}
  </View>;
}

/** .ai-round: a 40px round button of the field. */
function Round({ icon, size = 20, stroke, label, tone, disabled, onPress, children }: {
  icon?: string; size?: number; stroke?: number; label: string; tone?: 'quiet' | 'send'; disabled?: boolean; onPress: () => void; children?: React.ReactNode;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={[styles.round, tone === 'quiet' && styles.roundQuiet, tone === 'send' && styles.roundSend, disabled && styles.roundDisabled]}>
    {children ?? <AiIcon d={icon!} size={size} width={stroke} color={tone === 'send' ? colors.white : colors.textPrimary} />}
  </FastPressable>;
}

type Modes = NonNullable<AiStatus['modes']>;

/** «GPT-5 Быстрый»: the model in bold, then the mode; «Авто» has no model of its own. */
function ModeTitle({ mode, style }: { mode: Modes[number]; style: object }) {
  const t = useT();
  return <Text style={style} numberOfLines={1}>
    {mode.model ? <><Text style={styles.strong}>{mode.model}</Text> {t(aiModeName(mode.mode))}</> : <Text style={styles.strong}>{t(aiModeName(mode.mode))}</Text>}
  </Text>;
}

/** --ai-size: the height of the track; the knob travels within it. */
const KNOB = 32;
const GLIDE = { duration: 180, easing: Easing.out(Easing.ease) };

/** .ai-slider: the track snaps to the modes; a tap or a drag chooses, the knob glides there. */
function ModeSlider({ count, at, valueText, onChange }: { count: number; at: number; valueText: string; onChange: (index: number) => void }) {
  const t = useT();
  const palette = useThemeColors();
  const dark = useThemeMode() === 'dark';
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const last = Math.max(1, count - 1);
  const share = useSharedValue(at / last);
  useEffect(() => { share.value = reduceMotion ? at / last : withTiming(at / last, GLIDE); }, [at, last, reduceMotion, share]);
  const live = useRef({ width, last, at, onChange });
  live.current = { width, last, at, onChange };
  const from = useRef(0);
  const responder = React.useMemo(() => {
    const choose = (x: number) => {
      const { width: track, last: end, at: now, onChange: pick } = live.current;
      if (track <= KNOB) return;
      const next = Math.round(Math.min(1, Math.max(0, (x - KNOB / 2) / (track - KNOB))) * end);
      if (next !== now) pick(next);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => { from.current = event.nativeEvent.locationX; choose(from.current); },
      onPanResponderMove: (_, gesture) => choose(from.current + gesture.dx),
      onPanResponderTerminationRequest: () => false,
    });
  }, []);
  const fill = useAnimatedStyle(() => ({ width: KNOB + (width - KNOB) * share.value }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: (width - KNOB) * share.value }] }));
  return <NativeView style={[styles.slider, { backgroundColor: dark ? '#3A3A3A' : '#E6EAF0' }]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    hitSlop={{ top: 8, bottom: 6 }} accessible accessibilityRole="adjustable" accessibilityLabel={t('Модель')} accessibilityValue={{ text: valueText }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={(event) => {
      const next = at + (event.nativeEvent.actionName === 'increment' ? 1 : -1);
      if (next >= 0 && next < count) onChange(next);
    }}
    {...responder.panHandlers}>
    {width > 0 ? <NativeView pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.sliderFill, fill]}>
        <Svg width="100%" height={KNOB} viewBox="0 0 100 32" preserveAspectRatio="none">
          <Defs><LinearGradient id="ai-slider-fill" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={palette.primary} />
            <Stop offset="1" stopColor="#3D8BFF" />
          </LinearGradient></Defs>
          <Rect width={100} height={32} fill="url(#ai-slider-fill)" />
        </Svg>
      </Animated.View>
      {Array.from({ length: count }, (_, index) => <NativeView key={index} style={[styles.sliderDot, { left: KNOB / 2 + (width - KNOB) * index / last - 2,
        backgroundColor: index <= at ? 'rgba(255, 255, 255, 0.7)' : palette.textLight }]} />)}
      <Animated.View style={[styles.sliderKnob, knob]} />
    </NativeView> : null}
  </NativeView>;
}

/** .ai-model-pop: which model answers, above the field. A tap outside it or «Назад» closes it. */
function ModelPopover({ modes, at, onChange, onClose }: { modes: Modes; at: number; onChange: (mode: AiMode) => void; onClose: () => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const panel = useRef<ViewInstance>(null);
  const shown = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => { shown.value = withTiming(1, { duration: reduceMotion ? 0 : 140, easing: Easing.out(Easing.ease) }); }, [reduceMotion, shown]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);
  const appear = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: 6 * (1 - shown.value) }] }));
  const current = modes[at];
  const name = t(aiModeName(current.mode));
  return <>
    <FastPressable accessibilityLabel={t('Закрыть')} onPress={onClose} style={styles.away} handExclude={panel} />
    <Animated.View ref={panel} style={[styles.popPlace, { width: width <= 640 ? 240 : 264 }, appear]}>
      <View style={styles.pop} accessibilityLabel={t('Модель')}>
        <ModeTitle mode={current} style={styles.popTitle} />
        <ModeSlider count={modes.length} at={at} valueText={`${current.model ?? ''} ${name}`.trim()} onChange={(index) => onChange(modes[index].mode)} />
        <View style={styles.popNames} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {modes.map(({ mode }) => <FastPressable key={mode} onPress={() => onChange(mode)} hitSlop={6} style={styles.popName}>
            <Text style={[styles.popNameText, mode === current.mode && styles.popNameOn]} numberOfLines={1}>{t(aiModeName(mode))}</Text>
          </FastPressable>)}
        </View>
        <Text style={styles.popAbout}>{t(AI_MODE_TEXT[current.mode]?.about ?? '')}</Text>
      </View>
    </Animated.View>
  </>;
}

const BARS = 40;
const SILENCE: number[] = Array(BARS).fill(0);

function WaveBar({ levels, index, color }: { levels: SharedValue<number[]>; index: number; color: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: 0.08 + (levels.value[index] ?? 0) * 0.92 }] }));
  return <Animated.View style={[styles.waveBar, { backgroundColor: color }, style]} />;
}

/**
 * Поле ввода. Пустое на главной — одна строка: «+», подсказка, модель и микрофон; при вводе и в диалоге
 * текст поднимается над кнопками. Во время записи вместо текста идёт волна.
 */
export function AiComposer({ status, busy, files, uploading, value, compact = false, mode, inputRef, onMode, onChange, onSend, onPick, onRemoveFile, onError }: {
  status: AiStatus; busy: boolean; files: AiFile[]; uploading: boolean; value: string; compact?: boolean; mode: AiMode; inputRef: React.RefObject<TextInput | null>;
  onMode: (mode: AiMode) => void; onChange: (value: string) => void; onSend: () => void; onPick: () => void; onRemoveFile: (id: string) => void; onError: (message: string) => void;
}) {
  const t = useT();
  const locale = useLocale((state) => state.locale);
  const palette = useThemeColors();
  const dark = useThemeMode() === 'dark';
  const { width } = useWindowDimensions();
  const draft = useRef(value);
  draft.current = value;
  const [focused, setFocused] = useState(false);
  const [picking, setPicking] = useState(false);
  const closePicker = useCallback(() => setPicking(false), []);
  const [endWidth, setEndWidth] = useState(0);
  const [language, setLanguage] = useSaved<AiVoiceLanguage>('edu-ai:voice', LANGUAGE_KEYS, locale === 'ky' ? 'ky' : 'auto');
  const [transcribing, setTranscribing] = useState(false);
  const history = useRef(SILENCE);
  const levels = useSharedValue<number[]>(SILENCE);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const voice = useVoiceRecorder({
    maxSeconds: status.voice?.maxSeconds ?? 120,
    onProblem: (problem) => { if (mounted.current) onError(t(PROBLEMS[problem])); },
    onLevel: (level) => {
      history.current = [...history.current.slice(1), level];
      levels.value = history.current;
    },
    onDone: async (recording) => {
      if (!mounted.current) { void deleteTempFile(recording.uri); return; }
      setTranscribing(true);
      try {
        const { text } = await transcribeVoice(recording, language);
        if (!mounted.current) return;
        // Распознанный текст попадает в поле, а не уходит сразу: его можно поправить.
        onChange(aiDictated(draft.current, text, status.limits.maxMessageChars));
        setTimeout(() => { if (mounted.current) inputRef.current?.focus(); }, 60);
      } catch (error) {
        if (mounted.current) onError(apiError(error));
      } finally {
        // Запись нигде не остаётся: на телефоне она лежала во временном файле.
        void deleteTempFile(recording.uri);
        if (mounted.current) setTranscribing(false);
      }
    },
  });
  const recording = voice.state !== 'idle';

  const surface = { backgroundColor: dark ? '#2B2B2B' : '#F1F3F6', borderColor: focused && !recording ? (dark ? '#565656' : '#C3CBD6') : dark ? '#3A3A3A' : '#E3E7ED' };
  const canSend = status.allowed && !busy && !uploading && !transcribing && (value.trim().length > 0 || files.length > 0);
  const canSpeak = !!status.voice?.enabled;
  const oneLine = compact && !focused && !value && !files.length && !recording && !transcribing;
  const modes = status.modes && status.modes.length > 1 ? status.modes : null;
  const modeAt = modes ? Math.max(0, modes.findIndex((item) => item.mode === mode)) : 0;

  if (recording) {
    return <View style={[styles.composer, styles.voice, surface]}>
      <View style={styles.voiceTop}>
        <Text style={styles.voiceStatus} accessibilityLiveRegion="polite">{voice.state === 'starting' ? t('Включаю микрофон…') : t('Говорите…')}</Text>
        <View style={styles.languages} accessibilityRole="radiogroup" accessibilityLabel={t('Язык речи')}>
          {LANGUAGES.map(({ key, label }) => <FastPressable key={key} accessibilityRole="radio" accessibilityState={{ checked: language === key }}
            onPress={() => setLanguage(key)} style={[styles.language, language === key && styles.languageOn]}>
            <Text style={[styles.languageText, language === key && styles.languageTextOn]} numberOfLines={1}>{key === 'auto' ? t(label) : label}</Text>
          </FastPressable>)}
        </View>
      </View>
      <View style={styles.voiceRow}>
        <Round tone="quiet" icon={AI_ICON.close} stroke={2.2} label={t('Отменить запись')} onPress={voice.cancel} />
        <View style={styles.wave} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {SILENCE.map((_, index) => <WaveBar key={index} levels={levels} index={index} color={palette.primary} />)}
        </View>
        <Text style={styles.clock} numberOfLines={1}>{aiClock(voice.seconds)}</Text>
        <Round tone="send" icon={AI_ICON.done} stroke={2.4} disabled={voice.state !== 'recording'} label={t('Закончить и распознать')} onPress={voice.stop} />
      </View>
    </View>;
  }

  const attachDisabled = !status.allowed || uploading || files.length >= aiMostFiles(status.limits);
  const canAttach = aiCanAttach(status);
  // Кнопки стоят поверх поля внизу, поэтому само поле остаётся тем же и не теряет фокус, когда раскладка меняется.
  return <View style={[styles.composer, surface]}>
    <FastPressable accessible={false} disabled={!status.allowed || transcribing} onPress={() => inputRef.current?.focus()} style={StyleSheet.absoluteFill} />
    {files.length > 0 ? <View style={[styles.files, styles.composerFiles]}>
      {files.map((file) => <FileChip key={file.id} file={file} onRemove={() => onRemoveFile(file.id)} />)}
    </View> : null}
    <View style={oneLine ? [styles.line, { marginLeft: canAttach ? 44 : 4, marginRight: endWidth + 4 }] : styles.stacked}>
      <TextInput ref={inputRef} value={value} editable={status.allowed && !transcribing} maxLength={status.limits.maxMessageChars} multiline
        accessibilityLabel={t('Сообщение для EDU AI')} submitBehavior="submit" returnKeyType="send" onSubmitEditing={() => { if (canSend) onSend(); }}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChangeText={onChange} style={[styles.textarea, oneLine && styles.textareaLine]} />
      {!value ? <Text pointerEvents="none" style={styles.placeholder} numberOfLines={1}>
        {transcribing ? t('Распознаю речь…') : t(status.allowed ? 'Спросить EDU AI' : 'Отправка недоступна')}
      </Text> : null}
    </View>
    <View style={styles.plus} pointerEvents="box-none">
      {canAttach ? <Round icon={AI_ICON.plus} size={24} disabled={attachDisabled} label={t(aiAttachLabel(status))} onPress={onPick}>
        {uploading ? <ActivityIndicator size="small" color={colors.textMuted} /> : undefined}
      </Round> : null}
    </View>
    <View style={styles.end} onLayout={(event) => setEndWidth(Math.ceil(event.nativeEvent.layout.width))}>
      {modes ? <View>
        {picking ? <ModelPopover modes={modes} at={modeAt} onChange={onMode} onClose={closePicker} /> : null}
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: picking, disabled: !status.allowed }} disabled={!status.allowed}
          accessibilityLabel={`${t('Модель')}: ${modes[modeAt].model ?? ''} ${t(aiModeName(modes[modeAt].mode))}`} onPress={() => setPicking(!picking)}
          style={[styles.modelLabel, { maxWidth: width * 0.46 }, picking && styles.modelLabelOpen, !status.allowed && styles.modelLabelOff]}>
          <ModeTitle mode={modes[modeAt]} style={styles.modelText} />
        </FastPressable>
      </View> : null}
      {canSpeak ? <Round icon={AI_ICON.mic} size={22} disabled={!status.allowed || transcribing} label={t('Сказать голосом')}
        onPress={() => {
          history.current = SILENCE;
          levels.value = SILENCE;
          setPicking(false);
          setFocused(false);
          voice.start();
        }}>
        {transcribing ? <ActivityIndicator size="small" color={colors.textMuted} /> : undefined}
      </Round> : null}
      {!canSpeak || value.trim() || files.length > 0 ? <Round tone="send" icon={AI_ICON.send} stroke={2.4} disabled={!canSend} label={t('Отправить')} onPress={onSend} /> : null}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  strong: { fontWeight: '600', color: colors.textPrimary },
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  file: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.background },
  fileOnCard: { backgroundColor: colors.card },
  fileName: { flexShrink: 1, maxWidth: 260, fontSize: 13, lineHeight: 20, color: colors.textPrimary },
  fileSize: { flexShrink: 0, fontSize: 13, lineHeight: 20, color: colors.textLight },
  fileRemove: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  composer: { borderWidth: 1, borderRadius: 28, padding: 8 },
  composerFiles: { paddingHorizontal: 6, paddingTop: 4, paddingBottom: 6 },
  line: { height: 40 },
  stacked: { marginBottom: 40 },
  textarea: { minHeight: 40, maxHeight: 200, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16, lineHeight: 24, color: colors.textPrimary, textAlignVertical: 'top' },
  textareaLine: { height: 40 },
  placeholder: { position: 'absolute', top: 8, left: 12, right: 12, fontSize: 16, lineHeight: 24, color: colors.textMuted },
  plus: { position: 'absolute', left: 8, bottom: 8 },
  end: { position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 2 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  roundQuiet: { backgroundColor: 'rgba(15, 23, 42, 0.08)' },
  roundSend: { marginLeft: 4, backgroundColor: colors.primary },
  roundDisabled: { opacity: 0.4 },

  modelLabel: { height: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: radius.pill },
  modelLabelOpen: { backgroundColor: 'rgba(15, 23, 42, 0.08)' },
  modelLabelOff: { opacity: 0.5 },
  modelText: { fontSize: 15, lineHeight: 20, color: colors.textMuted },
  // Поле невелико, а закрывает выбор нажатие в любом месте экрана.
  away: { position: 'absolute', top: -4000, right: -4000, bottom: -4000, left: -4000 },
  popPlace: { position: 'absolute', right: -44, bottom: 52, zIndex: 20 },
  pop: { padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.card, shadowColor: '#000000', shadowOpacity: 0.18,
    shadowRadius: 18, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
  popTitle: { marginBottom: 8, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },
  popNames: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  popName: { flexShrink: 1, paddingVertical: 2 },
  popNameText: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  popNameOn: { fontWeight: '600', color: colors.textPrimary },
  popAbout: { minHeight: 32, marginTop: 6, fontSize: 12, lineHeight: 16, color: colors.textMuted, textAlign: 'center' },
  slider: { height: KNOB, borderRadius: KNOB / 2, overflow: 'hidden' },
  sliderFill: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: KNOB / 2, overflow: 'hidden' },
  sliderDot: { position: 'absolute', top: 14, width: 4, height: 4, borderRadius: 2 },
  sliderKnob: { position: 'absolute', top: 4, left: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOpacity: 0.28,
    shadowRadius: 2.5, shadowOffset: { width: 0, height: 1 }, elevation: 3 },

  voice: { padding: 10 },
  voiceTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: 6, columnGap: 12, paddingTop: 2, paddingRight: 4,
    paddingBottom: 10, paddingLeft: 8 },
  voiceStatus: { fontSize: 15, lineHeight: 20, color: colors.textPrimary },
  languages: { flexDirection: 'row', gap: 2 },
  language: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: radius.pill },
  languageOn: { backgroundColor: 'rgba(15, 23, 42, 0.1)' },
  languageText: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  languageTextOn: { fontWeight: '600', color: colors.textPrimary },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wave: { flex: 1, minWidth: 0, height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' },
  waveBar: { width: 3, height: 32, borderRadius: 2 },
  clock: { minWidth: 34, textAlign: 'right', fontSize: 14, lineHeight: 20, color: colors.textMuted, fontVariant: ['tabular-nums'] },
});
