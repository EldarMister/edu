import { useState } from 'react';
import { useSignIn } from '@/api';
import { makeStyles, useSettings } from '@/settings';
import { Dialog } from './Dialog';
import { Field } from './NameForm';
import { Press } from './Press';
import { T } from './Text';

/** Those who check the app in the stores come in by a password: the codes of Google never reach them. */
export function ReviewDialog({ onClose, onDone }: { onClose: () => void; onDone: (next: 'Name' | 'Notify' | 'Tabs') => void }) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const { mutate, isPending, isError } = useSignIn();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const pass = { login: login.trim(), password: password.trim() };
  const ready = !isPending && pass.login !== '' && pass.password !== '';
  const enter = () => { if (ready) mutate(pass, { onSuccess: (next) => { if (next) onDone(next); } }); };

  return (
    <Dialog label={t.review.title} busy={isPending} onClose={onClose}>
      <T variant="title" style={styles.title}>{t.review.title}</T>
      <Field autoFocus label={t.review.login} value={login} onChangeText={setLogin} maxLength={100} autoCapitalize="none" autoComplete="username" returnKeyType="next" />
      <Field label={t.review.password} value={password} onChangeText={setPassword} maxLength={200} autoCapitalize="none" autoComplete="current-password" secureTextEntry returnKeyType="done" onSubmitEditing={enter} />
      {isError ? <T variant="small" color={colors.danger} style={styles.title} accessibilityLiveRegion="polite">{t.review.failed}</T> : null}
      <Press onPress={enter} disabled={!ready} box={styles.enter} style={[styles.button, ready ? styles.ready : styles.quiet]}>
        <T variant="strong" color={ready ? colors.page : colors.soft}>{t.review.enter}</T>
      </Press>
      <Press onPress={onClose} disabled={isPending} style={[styles.button, styles.quiet]}>
        <T variant="strong">{t.cancel}</T>
      </Press>
    </Dialog>
  );
}

const useStyles = makeStyles((colors) => ({
  title: { textAlign: 'center' },
  enter: { marginTop: 4 },
  button: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ready: { backgroundColor: colors.text },
  quiet: { backgroundColor: colors.drop },
}));
