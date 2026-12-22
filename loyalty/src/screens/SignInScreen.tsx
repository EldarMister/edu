import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSignIn } from '@/api';
import { Dialog } from '@/components/Dialog';
import { GoogleSign, Mark } from '@/components/icons';
import { GlassButton, Press } from '@/components/Press';
import { T } from '@/components/Text';
import { Waves } from '@/components/Waves';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';

/** As large as on the splash screen of the phone (see app.json): the first screen takes over from it unnoticed. */
const SIGN = 108;

/** Water comes up from below, and the sign of the app floats above it. */
export function SignInScreen({ navigation }: StackScreenProps<StackParams, 'SignIn'>) {
  const styles = useStyles();
  const t = useStrings();
  const insets = useSafeAreaInsets();
  const [paper, setPaper] = useState<'terms' | 'privacy' | null>(null);
  const signIn = useSignIn();

  // It sets off from exactly where the splash screen left it.
  const still = useReducedMotion();
  const swim = useSharedValue(0);
  useEffect(() => {
    if (!still) swim.value = withRepeat(withTiming(-10, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [still, swim]);
  const floating = useAnimatedStyle(() => ({ transform: [{ translateY: swim.value }] }));

  const enter = () => signIn.mutate(undefined, { onSuccess: (next) => { if (next) navigation.reset({ index: 0, routes: [{ name: next }] }); } });

  return (
    <View style={styles.screen}>
      <Waves level={0.62} />
      <Animated.View style={[styles.middle, floating]} accessible accessibilityRole="header" accessibilityLabel="ordo +">
        <View style={styles.sign}><Mark size={SIGN} /></View>
      </Animated.View>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
        {signIn.isError ? <T variant="small" style={styles.center} accessibilityLiveRegion="polite">{t.signInFailed}</T> : null}
        <GlassButton radius={27} label={t.withGoogle} onPress={enter} disabled={signIn.isPending} style={styles.button} contentStyle={styles.buttonRow}>
          <GoogleSign size={20} />
          <T variant="strong">{t.withGoogle}</T>
        </GlassButton>
        <T variant="small" style={[styles.center, styles.legal]}>
          {t.legal.before}
          <T variant="small" accessibilityRole="link" style={styles.link} onPress={() => setPaper('terms')}>{t.legal.terms}</T>
          {t.legal.and}
          <T variant="small" accessibilityRole="link" style={styles.link} onPress={() => setPaper('privacy')}>{t.legal.privacy}</T>
          {t.legal.after}
        </T>
      </View>

      {paper ? (
        <Dialog label={t.papers[paper]} onClose={() => setPaper(null)}>
          <T variant="title" style={styles.center}>{t.papers[paper]}</T>
          <T variant="small" soft style={styles.center}>{t.papersSoon}</T>
          <Press onPress={() => setPaper(null)} style={styles.ok}><T variant="strong">{t.clear}</T></Press>
        </Dialog>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
  bottom: {
    marginTop: 'auto', width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.margin, gap: 20,
  },
  button: { height: 54 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  center: { textAlign: 'center' },
  /** Not the soft colour: the water behind it is coloured. */
  legal: { opacity: 0.74 },
  link: { textDecorationLine: 'underline' },
  // The middle of the drawing is not the middle of its box: the same shift is in scripts/make-assets.mjs.
  sign: { transform: [{ translateX: (-0.85 / 24) * SIGN }, { translateY: (0.6 / 24) * SIGN }] },
  ok: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.drop, marginTop: 12 },
}));
