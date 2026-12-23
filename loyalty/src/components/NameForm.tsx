import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import type { CustomerName } from '@/api';
import { makeStyles, useSettings } from '@/settings';
import { birthdayMask, birthdayOf } from '@/lib/birthday';
import { fonts } from '@/theme';
import { Glass } from './Glass';
import { Icon } from './icons';
import { Press } from './Press';
import { T } from './Text';

type Input = ComponentRef<typeof TextInput>;

/**
 * Both names, the birthday if it has not been given yet, and the button under them. The button waits until both names are
 * there and something is new.
 */
export function NameForm({ was = { firstName: '', lastName: '' }, start = was, action, glass = false, busy, failed, focus, onSave }: {
  was?: CustomerName;
  /** What the fields say to begin with, when it is not saved yet. */
  start?: CustomerName;
  action: string;
  /** Something lies under the fields that glass can show. */
  glass?: boolean;
  busy: boolean;
  failed: boolean;
  /** The field to put the caret in, as soon as it is given. */
  focus?: keyof CustomerName;
  onSave: (name: CustomerName) => void;
}) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const [firstName, setFirstName] = useState(start.firstName);
  const [lastName, setLastName] = useState(start.lastName);
  const [date, setDate] = useState('');
  const born = birthdayOf(date);
  const first = useRef<Input>(null);
  const last = useRef<Input>(null);
  const birthday = useRef<Input>(null);
  useEffect(() => { if (focus) ({ firstName: first, lastName: last, birthday })[focus].current?.focus(); }, [focus]);

  const name = { firstName: firstName.trim(), lastName: lastName.trim(), ...(born ? { birthday: born } : null) };
  const ready = !busy && name.firstName !== '' && name.lastName !== '' && (date === '' || born !== null)
    && (name.firstName !== was.firstName || name.lastName !== was.lastName || born !== null);
  const save = () => { if (ready) onSave(name); };

  return (
    <View style={styles.form}>
      <Field
        ref={first}
        glass={glass}
        label={t.firstName}
        value={firstName}
        onChangeText={setFirstName}
        autoComplete="given-name"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => last.current?.focus()}
      />
      <Field
        ref={last}
        glass={glass}
        label={t.lastName}
        value={lastName}
        onChangeText={setLastName}
        autoComplete="family-name"
        returnKeyType={was.birthday ? 'done' : 'next'}
        submitBehavior={was.birthday ? 'blurAndSubmit' : 'submit'}
        onSubmitEditing={was.birthday ? save : () => birthday.current?.focus()}
      />
      {was.birthday ? null : (
        <>
          <Field
            ref={birthday}
            glass={glass}
            label={t.birthdayField}
            value={date}
            onChangeText={(typed) => setDate(birthdayMask(typed))}
            keyboardType="number-pad"
            autoComplete="birthdate-full"
            maxLength={10}
            returnKeyType="done"
            onSubmitEditing={save}
          />
          <T variant="small" color={date.length === 10 && !born ? colors.danger : colors.soft} style={styles.error} accessibilityLiveRegion="polite">
            {date.length === 10 && !born ? t.birthdayWrong : t.birthdayHint}
          </T>
        </>
      )}
      {failed ? <T variant="small" color={colors.danger} style={styles.error} accessibilityLiveRegion="polite">{t.nameFailed}</T> : null}
      <Press onPress={save} disabled={!ready} box={styles.next} style={[styles.button, ready ? null : styles.off]}>
        <T variant="strong" color={ready ? colors.page : colors.soft}>{action}</T>
      </Press>
    </View>
  );
}

/** The keyboard and the caret stay where they are when the cross is clicked with a mouse; phones know no such event. */
const KEEP_FOCUS: object = { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() };

/** While it is being filled in, a field with text in it has a cross that empties it. */
function Field({ label, glass, ref, ...input }: { label: string; glass: boolean; ref?: React.Ref<Input> } & TextInputProps) {
  const styles = useStyles();
  const { t, colors: { soft, text } } = useSettings();
  const [focused, setFocused] = useState(false);
  const erasable = focused && !!input.value;
  const inside = (
    <>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={soft}
        selectionColor={soft}
        maxLength={40}
        maxFontSizeMultiplier={1.3}
        autoCapitalize="words"
        autoCorrect={false}
        style={styles.input}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...input}
      />
      {erasable ? (
        <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(120)} style={styles.erase}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t.erase}: ${label}`}
            {...KEEP_FOCUS}
            onPress={() => input.onChangeText?.('')}
            style={styles.eraseTouch}
          >
            <View style={styles.cross}><Icon name="close" size={16} weight={2.4} color={text} /></View>
          </Pressable>
        </Animated.View>
      ) : null}
    </>
  );
  return glass ? <Glass radius={27} style={styles.field}>{inside}</Glass> : <View style={[styles.field, styles.plain]}>{inside}</View>;
}

const useStyles = makeStyles((colors) => ({
  form: { gap: 12 },
  field: { height: 54 },
  plain: { borderRadius: 27, backgroundColor: colors.card },
  input: {
    ...fonts.regular, flexGrow: 1, height: 54, paddingVertical: 0, paddingLeft: 22, paddingRight: 54, fontSize: 17, color: colors.text,
    outlineStyle: 'none' as never,
  },
  erase: { position: 'absolute', right: 0, top: 0 },
  eraseTouch: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  cross: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.drop },
  error: { paddingHorizontal: 22 },
  next: { marginTop: 8 },
  button: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text },
  off: { backgroundColor: colors.line },
}));
