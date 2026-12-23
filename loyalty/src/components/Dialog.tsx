import { useEffect, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { makeStyles, useStrings } from '@/settings';
import { Glass } from './Glass';

/** A glass box in the middle of a dimmed screen; a tap beside it closes it unless it is `busy`. */
export function Dialog({ label, alert, busy = false, onClose, children }: {
  label: string;
  alert?: boolean;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const t = useStrings();
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) onClose(); return true; });
    return () => back.remove();
  }, [busy, onClose]);
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={styles.scrim}>
      <Pressable accessibilityLabel={t.cancel} accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} disabled={busy} />
      <Animated.View
        entering={ZoomIn.springify().damping(24).stiffness(320)}
        style={styles.box}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-label={label}
        accessibilityViewIsModal
      >
        <Glass dense radius={28} contentStyle={styles.content}>{children}</Glass>
      </Animated.View>
    </Animated.View>
  );
}

const useStyles = makeStyles((colors) => ({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, justifyContent: 'center', alignItems: 'center', padding: 24 },
  box: { width: '100%', maxWidth: 340 },
  content: { padding: 20, gap: 8 },
}));
