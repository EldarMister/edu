import { makeStyles, useColors, useStrings } from '@/settings';
import { Dialog } from './Dialog';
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
  return (
    <Dialog alert label={title} busy={busy} onClose={onClose}>
      <T variant="title" style={styles.center}>{title}</T>
      <T variant="small" soft style={styles.center}>{text}</T>
      {error ? <T variant="small" color={colors.danger} style={styles.center} accessibilityLiveRegion="polite">{error}</T> : null}
      <Press onPress={onConfirm} disabled={busy} style={[styles.button, styles.danger, busy ? styles.busy : null]}>
        <T variant="strong" color={colors.page}>{action}</T>
      </Press>
      <Press onPress={onClose} disabled={busy} style={[styles.button, styles.quiet]}>
        <T variant="strong">{t.cancel}</T>
      </Press>
    </Dialog>
  );
}

const useStyles = makeStyles((colors) => ({
  center: { textAlign: 'center' },
  button: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  danger: { backgroundColor: colors.danger, marginTop: 12 },
  quiet: { backgroundColor: colors.drop },
  busy: { opacity: 0.55 },
}));
