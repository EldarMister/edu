import { useState } from 'react';
import { useSetName, type LoyaltyCard } from '@/api';
import { makeStyles, useSettings } from '@/settings';
import { Dialog } from './Dialog';
import { Field } from './NameForm';
import { Press } from './Press';
import { T } from './Text';

/** One of the two names, changed without leaving the profile. */
export function NameDialog({ card, field, onClose }: { card: LoyaltyCard; field: 'firstName' | 'lastName'; onClose: () => void }) {
  const styles = useStyles();
  const { t, lang, colors } = useSettings();
  const { mutate, isPending, isError } = useSetName(lang);
  // The card shows a new name before the server has agreed to it, so what it was is remembered here.
  const [{ firstName, lastName }] = useState(card);
  const was = { firstName, lastName };
  const [text, setText] = useState(was[field]);
  const name = text.trim();
  const ready = !isPending && name !== '' && name !== was[field];
  const save = () => { if (ready) mutate({ ...was, [field]: name }, { onSuccess: onClose }); };

  return (
    <Dialog label={t[field]} busy={isPending} onClose={onClose}>
      <T variant="title" style={styles.title}>{t[field]}</T>
      <Field
        autoFocus
        label={t[field]}
        value={text}
        onChangeText={setText}
        autoComplete={field === 'firstName' ? 'given-name' : 'family-name'}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      {isError ? <T variant="small" color={colors.danger} style={styles.title} accessibilityLiveRegion="polite">{t.nameFailed}</T> : null}
      <Press onPress={save} disabled={!ready} box={styles.save} style={[styles.button, ready ? styles.ready : styles.quiet]}>
        <T variant="strong" color={ready ? colors.page : colors.soft}>{t.save}</T>
      </Press>
      <Press onPress={onClose} disabled={isPending} style={[styles.button, styles.quiet]}>
        <T variant="strong">{t.cancel}</T>
      </Press>
    </Dialog>
  );
}

const useStyles = makeStyles((colors) => ({
  title: { textAlign: 'center' },
  save: { marginTop: 4 },
  button: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ready: { backgroundColor: colors.text },
  quiet: { backgroundColor: colors.drop },
}));
