import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { answerNotifications } from '@/api';
import { Fade } from '@/components/Fade';
import { Icon, Mark } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/Text';
import { Toggle } from '@/components/Toggle';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useSettings } from '@/settings';
import { fonts, layout } from '@/theme';

/** The row comes out of the phone, and then its switch goes over. */
const LIFT_AT = 350;
const SWITCH_AT = 850;

/** Shown once after the sign-in, before the phone itself asks: a guest who knows what for says yes more often. */
export function NotifyScreen({ navigation }: StackScreenProps<StackParams, 'Notify'>) {
  const styles = useStyles();
  const { t, colors, lang } = useSettings();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const answer = async (allow: boolean) => {
    if (busy) return;
    setBusy(true);
    await answerNotifications(allow, t.notificationsName, lang);
    navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 28, paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
      <View style={styles.sign} aria-hidden><Mark size={48} /></View>
      <Phone />
      <View style={styles.words}>
        <T style={styles.title} accessibilityRole="header">{t.notifyTitle}</T>
        <T soft style={styles.text}>{t.notifyText}</T>
      </View>
      <View style={styles.buttons}>
        <Press onPress={() => void answer(true)} disabled={busy} style={styles.button}>
          <T variant="strong" color={colors.page}>{t.notifyAllow}</T>
        </Press>
        <Pressable accessibilityRole="button" onPress={() => void answer(false)} disabled={busy} style={({ pressed }) => [styles.later, pressed ? styles.pressed : null]}>
          <T variant="strong" soft>{t.notifyLater}</T>
        </Pressable>
      </View>
    </View>
  );
}

/** The settings of a phone, without words except for the ones that matter. */
function Phone() {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const [on, setOn] = useState(false);
  const lift = useSharedValue(0);
  useEffect(() => {
    lift.value = withDelay(LIFT_AT, withSpring(1, { damping: 16, stiffness: 160, mass: 0.8, reduceMotion: ReduceMotion.System }));
    const timer = setTimeout(() => setOn(true), SWITCH_AT);
    return () => clearTimeout(timer);
  }, [lift]);
  const shown = useSharedValue(0);
  useEffect(() => { shown.value = withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) }); }, [shown]);
  const rising = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * 28 }] }));
  const lifted = useAnimatedStyle(() => ({
    opacity: shown.value, transform: [{ translateY: (1 - shown.value) * 28 }, { scale: 0.92 + lift.value * 0.08 }],
  }));

  return (
    <View style={styles.stage} aria-hidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.phone, rising]}>
        <View style={styles.frame}>
          <Bones width="58%" />
          <View style={styles.gap} />
          <Bones width="66%" toggle />
          <Bones width="52%" toggle />
          <Bones width="60%" toggle />
          <Bones width="48%" toggle />
        </View>
      </Animated.View>
      <View style={styles.end}><Fade edge="bottom" height={190} solid={14} strength={1 / 0.96} /></View>
      {/* Over the fade: on a short screen it reaches this row. */}
      <Animated.View style={[styles.lifted, lifted]}>
        <View style={styles.bell}><Icon name="bell" size={22} color={colors.page} /></View>
        <T variant="strong" numberOfLines={1} style={styles.label}>{t.notifications}</T>
        <Toggle on={on} />
      </Animated.View>
    </View>
  );
}

function Bones({ width, toggle }: { width: `${number}%`; toggle?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.tile} />
      <View style={styles.lineBox}><View style={[styles.line, { width }]} /></View>
      {toggle ? <View style={styles.off}><View style={styles.knob} /></View> : null}
    </View>
  );
}

const SIDE = 34;
const FRAME = 14;
const ROW = 58;
const LIFTED = 76;
const TOP = 26;

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page, alignItems: 'center' },
  // The middle of the drawing is not the middle of its box, as on the sign-in screen.
  sign: { transform: [{ translateX: (-0.85 / 24) * 48 }] },

  stage: { flex: 1, width: '100%', maxWidth: 372, marginTop: 28, paddingHorizontal: SIDE, overflow: 'hidden' },
  phone: { flexGrow: 1 },
  /** A little below the edge and dense there, or the cut end of the phone would show as a line. */
  end: { position: 'absolute', left: 0, right: 0, bottom: -2, height: 190 },
  /** Taller than there is room for: its lower end is lost in the fade. */
  frame: {
    minHeight: 520, paddingTop: TOP, paddingHorizontal: 16, borderWidth: FRAME, borderBottomWidth: 0, borderColor: colors.line,
    borderTopLeftRadius: 54, borderTopRightRadius: 54,
  },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 14 },
  tile: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.card },
  lineBox: { flex: 1 },
  line: { height: 14, borderRadius: 7, backgroundColor: colors.card },
  off: { width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: colors.card },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.page },
  gap: { height: LIFTED + 8 },
  /** Wider than the phone: it has come out of it. */
  lifted: {
    position: 'absolute', left: SIDE - 12, right: SIDE - 12, top: FRAME + TOP + ROW + 4, height: LIFTED, borderRadius: 24, paddingHorizontal: 18,
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.dark ? colors.card : colors.page, boxShadow: colors.glassShadow,
  },
  bell: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text },
  label: { flex: 1 },

  words: { width: '100%', maxWidth: layout.maxWidth, paddingHorizontal: 32, gap: 10, marginTop: 20 },
  title: { ...fonts.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, textAlign: 'center' },
  text: { textAlign: 'center' },
  buttons: { width: '100%', maxWidth: layout.maxWidth, paddingHorizontal: layout.margin, marginTop: 28, gap: 4 },
  button: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text },
  later: { height: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.55 },
}));
