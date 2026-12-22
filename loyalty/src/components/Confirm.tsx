import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { makeStyles, useColors, useStrings } from '@/settings';
import { layout } from '@/theme';
import { Press } from './Press';
import { T } from './Text';

/** A question about something that cannot be undone. */
export function Confirm({ title, text, action, busy, error, onConfirm, onClose }: {
  title: string;
  text: string;
  action: string;
  busy: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) onClose(); return true; });
    return () => back.remove();
  }, [busy, onClose]);
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={styles.scrim}>
      <Pressable accessibilityLabel={t.cancel} accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} disabled={busy} />
      <Animated.View entering={ZoomIn.springify().damping(24).stiffness(320)} style={styles.box} role="alertdialog" aria-label={title} accessibilityViewIsModal>
        <T variant="title" style={styles.center}>{title}</T>
        <T variant="small" soft style={styles.center}>{text}</T>
        {error ? <T variant="small" color={colors.danger} style={styles.center} accessibilityLiveRegion="polite">{error}</T> : null}
        <Press onPress={onConfirm} disabled={busy} style={[styles.button, styles.danger, busy ? styles.busy : null]}>
          <T variant="strong" color={colors.page}>{action}</T>
        </Press>
        <Press onPress={onClose} disabled={busy} style={[styles.button, styles.quiet]}>
          <T variant="strong">{t.cancel}</T>
        </Press>
      </Animated.View>
    </Animated.View>
  );
}

const useStyles = makeStyles((colors) => ({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, justifyContent: 'center', alignItems: 'center', padding: 24 },
  box: { width: '100%', maxWidth: 340, backgroundColor: colors.dark ? colors.card : colors.page, borderRadius: 28, padding: 20, gap: 8 },
  center: { textAlign: 'center' },
  button: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  danger: { backgroundColor: colors.danger, marginTop: 12 },
  quiet: { backgroundColor: colors.badge },
  busy: { opacity: 0.55 },
}));
