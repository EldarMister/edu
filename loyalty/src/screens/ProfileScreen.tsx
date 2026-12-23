import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Linking, Pressable, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import { useCard, useDeleteAccount, useNotificationSwitch, useSignOut, type CustomerName, type LoyaltyCard } from '@/api';
import { Confirm } from '@/components/Confirm';
import { Icon, type IconName } from '@/components/icons';
import { Menu, placeOf, type MenuState } from '@/components/Menu';
import { NameDialog } from '@/components/NameDialog';
import { LoadState, Section } from '@/components/parts';
import { GlassButton, Press } from '@/components/Press';
import { ScrollScreen } from '@/components/Screen';
import { FaceBones, FactBones } from '@/components/Skeleton';
import { T } from '@/components/Text';
import { Toggle } from '@/components/Toggle';
import { birthdayText } from '@/lib/birthday';
import { PAPERS } from '@/lib/papers';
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
  const signOut = useSignOut();
  const { on: told, turn } = useNotificationSwitch(lang);
  const screen = useRef<Box>(null);
  const [menu, setMenu] = useState<{ of: 'theme' | 'lang'; row: MenuState['row'] } | null>(null);
  const [asking, setAsking] = useState(false);
  const [renaming, setRenaming] = useState<'firstName' | 'lastName' | null>(null);

  const openMenu = useCallback((of: 'theme' | 'lang', row: Box | null) => {
    placeOf(row, screen.current, (place) => setMenu({ of, row: place }));
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeQuestion = useCallback(() => setAsking(false), []);
  const closeName = useCallback(() => setRenaming(null), []);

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
        {card.data ? <Person card={card.data} onRename={setRenaming} onEdit={(field) => navigation.navigate('EditName', { field })} /> : (
          <>
            {card.isError ? null : <FaceBones />}
            <Section><LoadState failed={card.isError} onRetry={() => void card.refetch()}><FactBones count={3} /></LoadState></Section>
          </>
        )}

        <Section title={t.general}>
          <ChoiceRow first icon="palette" label={t.theme} value={t.themes[theme]} onOpen={(row) => openMenu('theme', row)} />
          <ChoiceRow icon="globe" label={t.language} value={LANG_NAMES[lang]} onOpen={(row) => openMenu('lang', row)} />
          {told === null ? null : (
            <Pressable accessibilityRole="switch" accessibilityLabel={t.notifications} accessibilityState={{ checked: told }} onPress={() => void turn(!told)} style={styles.row}>
              <Icon name="bell" size={23} />
              <T style={styles.label}>{t.notifications}</T>
              <Toggle on={told} />
              <Line inset />
            </Pressable>
          )}
        </Section>

        <Section>
          {(['terms', 'privacy'] as const).map((paper, i) => (
            <Pressable
              key={paper}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(PAPERS[paper])}
              style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
            >
              <Icon name={paper === 'terms' ? 'paper' : 'shield'} size={23} />
              <T style={styles.label}>{t.papers[paper]}</T>
              <Icon name="next" size={16} color={colors.soft} />
              {i ? <Line inset /> : null}
            </Pressable>
          ))}
        </Section>

        <Section>
          <Pressable
            accessibilityRole="button"
            disabled={signOut.isPending}
            onPress={() => signOut.mutate(undefined, { onSuccess: () => navigation.reset({ index: 0, routes: [{ name: 'SignIn' }] }) })}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
          >
            <Icon name="signOut" size={23} />
            <T>{t.signOut}</T>
          </Pressable>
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
            ? { row: menu.row, label: t.theme, groups: [{ items: themes }], value: theme, onPick: (key) => setTheme(key as ThemeChoice) }
            : { row: menu.row, label: t.language, groups: [{ items: langs }], value: lang, onPick: (key) => setLang(key as Lang) }}
          onClose={closeMenu}
        />
      ) : null}
      {renaming && card.data ? <NameDialog card={card.data} field={renaming} onClose={closeName} /> : null}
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

/** A tap on a name changes that name in place, the button opens the page with everything about the guest. */
function Person({ card, onRename, onEdit }: {
  card: LoyaltyCard;
  onRename: (field: 'firstName' | 'lastName') => void;
  onEdit: (field: keyof CustomerName) => void;
}) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  // The colour comes from the card, so a new name does not change it.
  const tile = tileOf(card.number, colors.dark);
  const initials = [card.firstName, card.lastName].map((name) => name.trim().charAt(0)).join('').toUpperCase();
  return (
    <>
      <View style={[styles.avatar, { backgroundColor: tile.back }]} aria-hidden>
        <T style={styles.initials} color={tile.front} maxFontSizeMultiplier={1}>{initials || '+'}</T>
      </View>
      <Press onPress={() => onEdit('firstName')} accessibilityLabel={`${t.change}: ${t.fullName}`} hitSlop={8} box={styles.changeBox} style={styles.change}>
        <T variant="smallStrong">{t.change}</T>
      </Press>
      <Section>
        <NameRow first label={t.firstName} value={card.firstName} onPress={() => onRename('firstName')} />
        <NameRow label={t.lastName} value={card.lastName} onPress={() => onRename('lastName')} />
        {card.birthday ? (
          <View style={styles.row}>
            <T style={styles.label}>{t.birthday}</T>
            <T soft numberOfLines={1} style={styles.number}>{birthdayText(card.birthday)}</T>
            <Line />
          </View>
        ) : <NameRow label={t.birthday} value="" onPress={() => onEdit('birthday')} />}
        <View style={styles.row}>
          <T style={styles.label}>{t.cardNumber}</T>
          <T soft selectable numberOfLines={1} style={styles.number}>{card.number}</T>
          <Line />
        </View>
      </Section>
    </>
  );
}

function NameRow({ label, value, first, onPress }: { label: string; value: string; first?: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { t, colors } = useSettings();
  const shown = value || t.notSet;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${shown}`}
      accessibilityHint={t.change}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      <T>{label}</T>
      <T soft numberOfLines={1} style={styles.name}>{shown}</T>
      <Icon name="next" size={16} color={colors.soft} />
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
  changeBox: { alignSelf: 'center', marginTop: 14 },
  change: { height: 34, borderRadius: 17, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.card },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  label: { flexGrow: 1, flexShrink: 1 },
  number: { fontVariant: ['tabular-nums'], flexShrink: 0 },
  name: { flex: 1, textAlign: 'right' },
  line: { position: 'absolute', top: 0, left: 4, right: 4, height: 1, backgroundColor: colors.line },
  lineInset: { left: 39 },
  pressed: { opacity: 0.55 },
}));

/** What is left after the account is deleted. */
export function DeletedScreen({ navigation }: StackScreenProps<StackParams, 'Deleted'>) {
  const t = useStrings();
  const styles = useDeletedStyles();
  return (
    <View style={styles.screen}>
      <T variant="title" accessibilityRole="header">{t.deleted}</T>
      <T soft style={styles.text}>{t.deletedText}</T>
      <Press onPress={() => navigation.reset({ index: 0, routes: [{ name: 'SignIn' }] })} style={styles.button}>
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
