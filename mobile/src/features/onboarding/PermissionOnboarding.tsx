import React from 'react';
import {
  Image, Pressable, ScrollView, StatusBar, StyleSheet, View, useWindowDimensions,
  type NativeSyntheticEvent, type TextLayoutEventData,
} from 'react-native';
import Animated, { useReducedMotion, withTiming, type EntryExitAnimationFunction } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { useLocale } from '@/store/locale';
import { ThemeScope } from '@/theme';
import { ONBOARDING_STEPS, type OnboardingStepId, type StepOutcome } from './model';
import { ONBOARDING_CONTENT } from './steps';
import {
  ONBOARDING_COLORS as C,
  ONBOARDING_EASING,
  SettingCard,
  SettingsPanel,
  StepIndicator,
  cardEntering,
  fadeExiting,
} from './OnboardingArt';
import { useOnboardingFlow } from './useOnboardingFlow';

const LOGO = require('../../../assets/onboarding/logo.png');
const LOGO_RATIO = 966 / 160;
/** The reference screens are 390 wide; narrower phones scale the picture down, wider ones keep it. */
const REF_WIDTH = 390;
const MAX_CONTENT_WIDTH = 480;
const TEXT_SCALE_LIMIT = 1.3;
/** The smallest the title and text may get before a line is cut. */
const MIN_FIT = 0.7;

/**
 * Vertical rhythm of the reference (dp below the status bar). On short screens the gaps and the
 * picture shrink first; below that the page scrolls.
 */
function verticalLayout(available: number, textHeight: number) {
  const layout = { headerTop: 28, artTop: 49, art: 282, titleTop: 31, hintGap: 51, bottom: 50 };
  let deficit = 28 + 27 + 49 + 282 + 31 + textHeight + 51 + 54 + 11 + 44 + 50 - available;
  const take = (key: keyof typeof layout, min: number) => {
    if (deficit <= 0) return;
    const cut = Math.min(deficit, layout[key] - min);
    layout[key] -= cut;
    deficit -= cut;
  };
  take('bottom', 20);
  take('artTop', 16);
  take('hintGap', 36);
  take('headerTop', 14);
  take('titleTop', 18);
  take('art', 196);
  return layout;
}

function textEntering(direction: 1 | -1, reduceMotion: boolean): EntryExitAnimationFunction | undefined {
  if (reduceMotion) return undefined;
  return () => {
    'worklet';
    const timing = { duration: 230, easing: ONBOARDING_EASING };
    return {
      initialValues: { opacity: 0, transform: [{ translateX: 13 * direction }] },
      animations: { opacity: withTiming(1, timing), transform: [{ translateX: withTiming(0, timing) }] },
    };
  };
}

/** First-run screens after sign-in: notifications, microphone, battery optimization. */
export function PermissionOnboarding({ onFinish }: { onFinish: (outcomes: Partial<Record<OnboardingStepId, StepOutcome>>) => void }) {
  const flow = useOnboardingFlow(onFinish);
  const t = useT();
  const locale = useLocale((state) => state.locale);
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [available, setAvailable] = React.useState(screen.height - insets.top - insets.bottom);
  // Android ignores lineHeight on text that sizes itself (adjustsFontSizeToFit), so the title and text
  // shrink here instead: with the width on narrow phones, then a step at a time while a line still wraps.
  const [fit, setFit] = React.useState<{ step: OnboardingStepId | null; value: number }>({ step: null, value: 1 });

  const contentWidth = Math.min(screen.width - insets.left - insets.right, MAX_CONTENT_WIDTH);
  const k = Math.min(1, contentWidth / REF_WIDTH);
  const textScale = Math.min(screen.fontScale, TEXT_SCALE_LIMIT);
  // Russian keeps the reference line breaks; a translation wraps by itself and may need a third line.
  const lines = locale === 'ru' ? 2 : 3;
  const textHeight = ((34 + 23) * lines * textScale + 16) * k;
  const v = verticalLayout(available, textHeight);
  const cardWidth = contentWidth - 56 * k;
  const panelWidth = cardWidth - 78 * k;
  const cardTop = 100 * (v.art / 282);

  if (flow.index === null || flow.step === null) {
    return <View style={[styles.root, { paddingTop: insets.top }]}><StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" /></View>;
  }
  const content = ONBOARDING_CONTENT[flow.step];
  const step = flow.step;
  const fitValue = fit.step === step ? fit.value : 1;
  const size = k * fitValue;
  const shrinkIfWrapped = (expected: number) => (event: NativeSyntheticEvent<TextLayoutEventData>) => {
    if (event.nativeEvent.lines.length > expected && fitValue > MIN_FIT) {
      setFit({ step, value: Math.max(MIN_FIT, fitValue - 0.06) });
    }
  };
  const cut = (count: number) => fitValue <= MIN_FIT ? count : undefined;
  const display = (parts: readonly string[]) => locale === 'ru' ? parts.join('\n') : t(parts.join(' '));
  const actionLabel = flow.opensSettings ? 'Открыть настройки' : content.action;

  return (
    <ThemeScope mode="light">
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        onLayout={(event) => setAvailable(Math.round(event.nativeEvent.layout.height - insets.top - insets.bottom))}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <View style={[styles.column, { width: contentWidth }]}>
            <View style={[styles.header, { marginTop: v.headerTop, paddingLeft: 25 * k, paddingRight: 20 * k }]}>
              <Image source={LOGO} accessibilityRole="image" accessibilityLabel="EDU POS"
                style={{ height: 23 * k, width: 23 * k * LOGO_RATIO }} resizeMode="contain" />
              <StepIndicator step={flow.index} count={ONBOARDING_STEPS.length} scale={k} reduceMotion={reduceMotion}
                label={t('Шаг {current} из {total}').replace('{current}', String(flow.index + 1)).replace('{total}', String(ONBOARDING_STEPS.length))} />
            </View>

            {/* Decorative: the switch shows the goal of the step, not the real permission. */}
            <View accessible={false} importantForAccessibility="no-hide-descendants"
              style={{ marginTop: v.artTop, height: v.art, alignItems: 'center' }}>
              <View style={{ width: panelWidth, height: v.art }}>
                <SettingsPanel width={panelWidth} height={v.art} cardTop={cardTop} scale={k} />
              </View>
              <View style={{ position: 'absolute', top: cardTop, width: cardWidth, height: 80 * k }}>
                <Animated.View key={flow.step} style={StyleSheet.absoluteFill}
                  entering={cardEntering(reduceMotion)} exiting={fadeExiting(reduceMotion)}>
                  <SettingCard content={content} width={cardWidth} scale={k} reduceMotion={reduceMotion} label={t(content.setting)} />
                </Animated.View>
              </View>
            </View>

            {/* Fixed height, so the button never moves between steps. */}
            <View style={{ marginTop: v.titleTop, height: textHeight, marginHorizontal: 24 * k }}>
              <Animated.View key={flow.step} style={StyleSheet.absoluteFill}
                entering={textEntering(flow.direction, reduceMotion)} exiting={fadeExiting(reduceMotion)}>
                <Text accessibilityRole="header" style={[styles.title, { fontSize: 28 * size, lineHeight: 34 * size }]}
                  numberOfLines={cut(lines)} onTextLayout={shrinkIfWrapped(lines)} maxFontSizeMultiplier={TEXT_SCALE_LIMIT}>
                  {display(content.title)}
                </Text>
                {locale === 'ru' ? (
                  // Android keeps Inter's own spacing for any lineHeight under ~1.36 em, so the reference's
                  // 23 px pitch is laid out one line per row.
                  <View accessible accessibilityLabel={content.text.join(' ')} style={{ marginTop: 16 * k }}>
                    {content.text.map((line) => (
                      <View key={line} style={{ height: 23 * size * textScale, justifyContent: 'center' }}>
                        <Text style={[styles.text, { fontSize: 17.4 * size }]} numberOfLines={cut(1)}
                          onTextLayout={shrinkIfWrapped(1)} maxFontSizeMultiplier={TEXT_SCALE_LIMIT}>{line}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={[styles.text, { marginTop: 16 * k, fontSize: 17.4 * size, lineHeight: 23 * size }]}
                    numberOfLines={cut(lines)} onTextLayout={shrinkIfWrapped(lines)} maxFontSizeMultiplier={TEXT_SCALE_LIMIT}>
                    {display(content.text)}
                  </Text>
                )}
              </Animated.View>
            </View>

            <View style={[styles.hintSlot, { minHeight: v.hintGap }]}>
              {flow.hint ? (
                <Text key={flow.hint} accessibilityLiveRegion="polite" style={styles.hint} maxFontSizeMultiplier={TEXT_SCALE_LIMIT} translate>
                  {flow.hint}
                </Text>
              ) : null}
            </View>

            <View style={[styles.footer, { paddingHorizontal: 21 * k, paddingBottom: v.bottom }]}>
              <Pressable accessibilityRole="button" accessibilityLabel={t(actionLabel)}
                accessibilityState={{ disabled: flow.busy, busy: flow.busy }} disabled={flow.busy} onPress={flow.onPrimary}
                style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, flow.busy && styles.busy]}>
                <Text style={styles.buttonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
                  maxFontSizeMultiplier={TEXT_SCALE_LIMIT}>{t(actionLabel)}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Не сейчас')} disabled={flow.busy} onPress={flow.onLater}
                hitSlop={{ left: 24, right: 24 }}
                style={({ pressed }) => [styles.later, pressed && styles.laterPressed]}>
                <Text style={styles.laterText} maxFontSizeMultiplier={TEXT_SCALE_LIMIT} translate>Не сейчас</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </ThemeScope>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  scroll: { flexGrow: 1, alignItems: 'center' },
  column: { flexGrow: 1 },
  header: { height: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontWeight: '700', color: C.ink, textAlign: 'center' },
  text: { color: C.muted, textAlign: 'center' },
  hintSlot: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 28 },
  hint: { fontSize: 14, lineHeight: 19, color: C.later, textAlign: 'center' },
  footer: { alignItems: 'stretch' },
  button: { height: 54, borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, backgroundColor: C.button },
  buttonPressed: { backgroundColor: C.buttonPressed, transform: [{ scale: 0.99 }] },
  busy: { opacity: 0.6 },
  buttonText: { fontSize: 17.4, lineHeight: 22, fontWeight: '500', letterSpacing: 0.2, color: C.ink },
  later: { marginTop: 11, height: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12 },
  laterPressed: { backgroundColor: '#F2F4F7' },
  laterText: { fontSize: 15, lineHeight: 20, color: C.later },
});
