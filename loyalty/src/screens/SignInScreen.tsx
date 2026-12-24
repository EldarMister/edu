import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSignIn } from '@/api';
import { apple } from '@/apple';
import { AppleSign, GoogleSign, Mark } from '@/components/icons';
import { Overlay } from '@/components/Overlay';
import { GlassButton } from '@/components/Press';
import { ReviewDialog } from '@/components/ReviewDialog';
import { T } from '@/components/Text';
import { Waves } from '@/components/Waves';
import { PAPERS } from '@/lib/papers';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';

/** As large as on the splash screen of the phone (see app.json): the first screen takes over from it unnoticed. */
const SIGN = 108;
/** Held this long, the sign opens the way in of the store reviewers. They are told of it in the notes for the review. */
const HOLD_MS = 2000;

/** Water comes up from below, and the sign of the app floats above it. */
export function SignInScreen({ navigation }: StackScreenProps<StackParams, 'SignIn'>) {
  const styles = useStyles();
  const t = useStrings();
  const insets = useSafeAreaInsets();
  const signIn = useSignIn();

  // It sets off from exactly where the splash screen left it.
  const still = useReducedMotion();
  const swim = useSharedValue(0);
  useEffect(() => {
    if (!still) swim.value = withRepeat(withTiming(-10, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [still, swim]);
  const floating = useAnimatedStyle(() => ({ transform: [{ translateY: swim.value }] }));

  const go = (next: 'Name' | 'Notify' | 'Tabs') => navigation.reset({ index: 0, routes: [{ name: next }] });
  const enter = (by: 'google' | 'apple') => signIn.mutate(by, { onSuccess: (next) => { if (next) go(next); } });
  const [review, setReview] = useState(false);
  const closeReview = useCallback(() => setReview(false), []);

  return (
    <View style={styles.screen}>
      <Waves level={0.62} />
      <Animated.View style={[styles.middle, floating]}>
        <Pressable style={styles.sign} accessibilityRole="header" accessibilityLabel="ordo +" delayLongPress={HOLD_MS} onLongPress={() => setReview(true)}>
          <Mark size={SIGN} />
        </Pressable>
      </Animated.View>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
        {signIn.isError ? <T variant="small" style={styles.center} accessibilityLiveRegion="polite">{t.signInFailed}</T> : null}
        <View style={styles.buttons}>
          {apple.ready ? (
            <GlassButton radius={27} label={t.withApple} onPress={() => enter('apple')} disabled={signIn.isPending} style={styles.button} contentStyle={styles.buttonRow}>
              <AppleSign size={20} />
              <T variant="strong">{t.withApple}</T>
            </GlassButton>
          ) : null}
          <GlassButton radius={27} label={t.withGoogle} onPress={() => enter('google')} disabled={signIn.isPending} style={styles.button} contentStyle={styles.buttonRow}>
            <GoogleSign size={20} />
            <T variant="strong">{t.withGoogle}</T>
          </GlassButton>
        </View>
        <T variant="small" style={[styles.center, styles.legal]}>
          {t.legal.before}
          <T variant="small" accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(PAPERS.terms)}>{t.legal.terms}</T>
          {t.legal.and}
          <T variant="small" accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(PAPERS.privacy)}>{t.legal.privacy}</T>
          {t.legal.after}
        </T>
      </View>
      <Overlay>{review ? <ReviewDialog onClose={closeReview} onDone={(next) => { closeReview(); go(next); }} /> : null}</Overlay>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', pointerEvents: 'box-none' },
  bottom: {
    marginTop: 'auto', width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.margin, gap: 20,
  },
  buttons: { gap: 12 },
  button: { height: 54 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  center: { textAlign: 'center' },
  /** Not the soft colour: the water behind it is coloured. */
  legal: { opacity: 0.74 },
  link: { textDecorationLine: 'underline' },
  // The middle of the drawing is not the middle of its box: the same shift is in scripts/make-assets.mjs.
  sign: { transform: [{ translateX: (-0.85 / 24) * SIGN }, { translateY: (0.6 / 24) * SIGN }] },
}));
