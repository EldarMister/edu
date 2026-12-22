import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import { useCard, useDeleteAccount, useSetName, type LoyaltyCard } from '@/api';
import { Confirm } from '@/components/Confirm';
import { Icon, type IconName } from '@/components/icons';
import { Menu, type MenuState } from '@/components/Menu';
import { LoadState, Section } from '@/components/parts';
import { GlassButton, Press } from '@/components/Press';
import { ScrollScreen } from '@/components/Screen';
import { T } from '@/components/Text';
import { LANG_NAMES, type Lang } from '@/lib/strings';
import { tileOf } from '@/lib/tile';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useColors, useSettings, useStrings, type ThemeChoice } from '@/settings';
import { fonts, layout } from '@/theme';

type Box = ComponentRef<typeof View>;

export function ProfileScreen({ navigation }: StackScreenProps<StackParams, 'Profile'>) {
  const styles = useStyles();
  const { t, theme, lang, setTheme, setLang } = useSettings();
  const colors = useColors();
  const card = useCard();
  const remove = useDeleteAccount();
  const screen = useRef<Box>(null);
  const [menu, setMenu] = useState<{ of: 'theme' | 'lang'; row: MenuState['row'] } | null>(null);
  const [asking, setAsking] = useState(false);

  /** The row says where it is in the window; the menu needs its place on this screen. */
  const openMenu = useCallback((of: 'theme' | 'lang', row: Box | null) => {
    screen.current?.measureInWindow((x0, y0) => row?.measureInWindow((x, y, width, height) => {
      setMenu({ of, row: { x: x - x0, y: y - y0, width, height } });
    }));
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeQuestion = useCallback(() => setAsking(false), []);

  const themes = (['system', 'light', 'dark'] as const).map((key) => ({ key, label: t.themes[key] }));
  const langs = (Object.keys(LANG_NAMES) as Lang[]).map((key) => ({ key, label: LANG_NAMES[key] }));

  return (
    <View ref={screen} style={styles.screen} collapsable={false}>
      <ScrollScreen
        tabs={false}
        header={
          <>
            <GlassButton radius={layout.headerHeight / 2} label={t.back} onPress={() => navigation.goBack()} style={styles.round}>
              <Icon name="back" size={22} weight={2} />
            </GlassButton>
            <T variant="title" accessibilityRole="header" style={styles.title}>{t.profile}</T>
            <View style={styles.round} />
          </>
        }
      >
        {card.data ? <Person card={card.data} /> : <LoadState failed={card.isError} onRetry={() => void card.refetch()} />}

        <Section title={t.general}>
          <ChoiceRow first icon="palette" label={t.theme} value={t.themes[theme]} onOpen={(row) => openMenu('theme', row)} />
          <ChoiceRow icon="globe" label={t.language} value={LANG_NAMES[lang]} onOpen={(row) => openMenu('lang', row)} />
        </Section>

        <Section title={t.dangerZone}>
          <Pressable
            accessibilityRole="button"
            onPress={() => { remove.reset(); setAsking(true); }}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
          >
            <Icon name="removeUser" size={23} color={colors.danger} />
            <T color={colors.danger}>{t.deleteAccount}</T>
          </Pressable>
        </Section>
      </ScrollScreen>

      {menu ? (
        <Menu
          menu={menu.of === 'theme'
            ? { row: menu.row, label: t.theme, options: themes, value: theme, onPick: (key) => setTheme(key as ThemeChoice) }
            : { row: menu.row, label: t.language, options: langs, value: lang, onPick: (key) => setLang(key as Lang) }}
          onClose={closeMenu}
        />
      ) : null}
      {asking ? (
        <Confirm
          title={t.deleteTitle}
          text={t.deleteText}
          action={t.delete}
          busy={remove.isPending}
          error={remove.isError ? t.deleteFailed : undefined}
          onClose={closeQuestion}
          onConfirm={() => remove.mutate(undefined, { onSuccess: () => navigation.reset({ index: 0, routes: [{ name: 'Deleted' }] }) })}
        />
      ) : null}
    </View>
  );
}

/** The name is edited right in its rows and saved when the field is left. */
function Person({ card }: { card: LoyaltyCard }) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const { mutate, isError } = useSetName();
  const [firstName, setFirstName] = useState(card.firstName);
  const [lastName, setLastName] = useState(card.lastName);

  const save = () => {
    const next = { firstName: firstName.trim(), lastName: lastName.trim() };
    if (next.firstName !== card.firstName || next.lastName !== card.lastName) mutate(next);
  };
  // Going back does not always take the focus away first.
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => latest.current(), []);

  // The colour comes from the card, so it does not jump while the name is typed.
  const tile = tileOf(card.number, colors.dark);
  const initials = [firstName, lastName].map((name) => name.trim().charAt(0)).join('').toUpperCase();

  return (
    <>
      <View style={[styles.avatar, { backgroundColor: tile.back }]} aria-hidden>
        <T style={styles.initials} color={tile.front} maxFontSizeMultiplier={1}>{initials || '+'}</T>
      </View>
      <Section>
        <NameRow first label={t.firstName} value={firstName} onChangeText={setFirstName} onBlur={save} autoComplete="given-name" />
        <NameRow label={t.lastName} value={lastName} onChangeText={setLastName} onBlur={save} autoComplete="family-name" />
        <View style={styles.row}>
          <T style={styles.label}>{t.cardNumber}</T>
          <T soft selectable style={styles.number}>{card.number}</T>
          <Line />
        </View>
      </Section>
      {isError ? <T variant="small" color={colors.danger} style={styles.error} accessibilityLiveRegion="polite">{t.nameFailed}</T> : null}
    </>
  );
}

function NameRow({ label, first, ...input }: { label: string; first?: boolean } & TextInputProps) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <Pressable style={styles.row} onPress={() => field.current?.focus()} accessible={false}>
      <T style={styles.label}>{label}</T>
      <TextInput
        ref={field}
        accessibilityLabel={label}
        placeholder={t.notSet}
        placeholderTextColor={colors.soft}
        selectionColor={colors.soft}
        maxLength={40}
        maxFontSizeMultiplier={1.3}
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="done"
        style={styles.input}
        {...input}
      />
      {first ? null : <Line />}
    </Pressable>
  );
}

function ChoiceRow({ icon, label, value, first, onOpen }: {
  icon: IconName;
  label: string;
  value: string;
  first?: boolean;
  onOpen: (row: Box | null) => void;
}) {
  const styles = useStyles();
  const { soft } = useColors();
  const row = useRef<Box>(null);
  return (
    <Pressable
      ref={row}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={() => onOpen(row.current)}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      <Icon name={icon} size={23} />
      <T style={styles.label}>{label}</T>
      <T soft>{value}</T>
      <Icon name="updown" size={18} color={soft} />
      {first ? null : <Line inset />}
    </Pressable>
  );
}

function Line({ inset }: { inset?: boolean }) {
  const styles = useStyles();
  return <View style={[styles.line, inset ? styles.lineInset : null]} />;
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  round: { width: layout.headerHeight, height: layout.headerHeight },
  title: { flex: 1, textAlign: 'center' },
  avatar: { width: 104, height: 104, borderRadius: 52, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  initials: { ...fonts.medium, fontSize: 38, lineHeight: 46 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  label: { flexGrow: 1 },
  number: { fontVariant: ['tabular-nums'] },
  input: {
    ...fonts.regular, flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 52, padding: 0, fontSize: 16, color: colors.soft,
    textAlign: 'right', outlineStyle: 'none' as never,
  },
  line: { position: 'absolute', top: 0, left: 4, right: 4, height: 1, backgroundColor: colors.line },
  lineInset: { left: 39 },
  error: { marginTop: 8, paddingHorizontal: 12 },
  pressed: { opacity: 0.55 },
}));

/** What is left after the account is deleted. There is no sign-in yet, so the only way on is to start again. */
export function DeletedScreen({ navigation }: StackScreenProps<StackParams, 'Deleted'>) {
  const t = useStrings();
  const styles = useDeletedStyles();
  return (
    <View style={styles.screen}>
      <T variant="title" accessibilityRole="header">{t.deleted}</T>
      <T soft style={styles.text}>{t.deletedText}</T>
      <Press onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] })} style={styles.button}>
        <T variant="strong" style={styles.buttonText}>{t.startAgain}</T>
      </Press>
    </View>
  );
}

const useDeletedStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 24 },
  text: { textAlign: 'center' },
  button: { height: 50, borderRadius: 25, paddingHorizontal: 28, justifyContent: 'center', backgroundColor: colors.text, marginTop: 18 },
  buttonText: { color: colors.page },
}));
