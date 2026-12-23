import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, Pressable, TextInput, View, type TextInputProps } from 'react-native';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import type { CustomerName } from '@/api';
import { makeStyles, useColors, useSettings } from '@/settings';
import { fonts } from '@/theme';
import { BirthdayPicker, birthdayName } from './BirthdayPicker';
import { Glass } from './Glass';
import { Icon } from './icons';
import { Overlay } from './Overlay';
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
  /** The field to start with, as soon as it is given: the caret goes there, or the calendar opens. */
  focus?: keyof CustomerName;
  onSave: (name: CustomerName) => void;
}) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const [firstName, setFirstName] = useState(start.firstName);
  const [lastName, setLastName] = useState(start.lastName);
  const [born, setBorn] = useState<string | null>(null);
  const [calendar, setCalendar] = useState(false);
  const first = useRef<Input>(null);
  const last = useRef<Input>(null);
  const openCalendar = () => { Keyboard.dismiss(); setCalendar(true); };
  const closeCalendar = useCallback(() => setCalendar(false), []);
  useEffect(() => {
    if (focus === 'birthday') setCalendar(true);
    else if (focus) ({ firstName: first, lastName: last })[focus].current?.focus();
  }, [focus]);

  const name = { firstName: firstName.trim(), lastName: lastName.trim(), ...(born ? { birthday: born } : null) };
  const ready = !busy && name.firstName !== '' && name.lastName !== ''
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
        returnKeyType="done"
        // Without a birthday there is one more thing to look at before saving.
        onSubmitEditing={was.birthday ? save : undefined}
      />
      {was.birthday ? null : (
        <>
          <Shell glass={glass}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={born ? `${t.birthday}: ${birthdayName(born, t)}` : t.birthday}
              onPress={openCalendar}
              style={({ pressed }) => [styles.date, pressed ? styles.pressed : null]}
            >
              <T color={born ? undefined : colors.soft} numberOfLines={1} style={styles.dateText} maxFontSizeMultiplier={1.3}>
                {born ? birthdayName(born, t) : t.birthday}
              </T>
              {born ? null : <Icon name="calendar" size={22} color={colors.soft} />}
            </Pressable>
            {born ? <Erase label={t.birthday} onPress={() => setBorn(null)} /> : null}
          </Shell>
          <T variant="small" soft style={styles.error}>{t.birthdayHint}</T>
          <Overlay>{calendar ? <BirthdayPicker value={born} onPick={setBorn} onClose={closeCalendar} /> : null}</Overlay>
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

/** What a field looks like. */
function Shell({ glass, children }: { glass: boolean; children: ReactNode }) {
  const styles = useStyles();
  return glass ? <Glass radius={27} style={styles.field}>{children}</Glass> : <View style={[styles.field, styles.plain]}>{children}</View>;
}

/** The cross that empties a field. */
function Erase({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  return (
    <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(120)} style={styles.erase}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t.erase}: ${label}`} {...KEEP_FOCUS} onPress={onPress} style={styles.eraseTouch}>
        <View style={styles.cross}><Icon name="close" size={16} weight={2.4} color={colors.text} /></View>
      </Pressable>
    </Animated.View>
  );
}

/** While it is being filled in, a field with text in it has a cross. */
export function Field({ label, glass = false, ref, ...input }: { label: string; glass?: boolean; ref?: React.Ref<Input> } & TextInputProps) {
  const styles = useStyles();
  const { soft } = useColors();
  const [focused, setFocused] = useState(false);
  const erasable = focused && !!input.value;
  return (
    <Shell glass={glass}>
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
      {erasable ? <Erase label={label} onPress={() => input.onChangeText?.('')} /> : null}
    </Shell>
  );
}

const useStyles = makeStyles((colors) => ({
  form: { gap: 12 },
  field: { height: 54 },
  plain: { borderRadius: 27, backgroundColor: colors.card },
  input: {
    ...fonts.regular, flexGrow: 1, height: 54, paddingVertical: 0, paddingLeft: 22, paddingRight: 54, fontSize: 17, color: colors.text,
    outlineStyle: 'none' as never,
  },
  date: { flexGrow: 1, height: 54, flexDirection: 'row', alignItems: 'center', paddingLeft: 22, paddingRight: 18 },
  dateText: { flex: 1, fontSize: 17 },
  pressed: { opacity: 0.55 },
  erase: { position: 'absolute', right: 0, top: 0 },
  eraseTouch: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  cross: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.drop },
  error: { paddingHorizontal: 22 },
  next: { marginTop: 8 },
  button: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text },
  off: { backgroundColor: colors.line },
}));
