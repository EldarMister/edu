import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import type { CashbackEntry } from '@/api';
import { signed, som, time } from '@/lib/format';
import { tileOf } from '@/lib/tile';
import { makeStyles, useColors, useStrings } from '@/settings';
import { layout } from '@/theme';
import { Icon } from './icons';
import { Press } from './Press';
import { T } from './Text';

/** A group of rows, usually with a grey caption over it. */
export function Section({ title, action, onAction, children }: {
  title?: string;
  action?: string;
  onAction?: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        {title ? <T variant="small" soft accessibilityRole="header">{title}</T> : null}
        {action ? (
          <Pressable accessibilityRole="button" onPress={onAction} hitSlop={14} style={({ pressed }) => (pressed ? styles.pressed : null)}>
            <T variant="smallStrong">{action}</T>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

/** The logo of a restaurant; until it loads, or if there is none, the restaurant's own colour and letter. */
export function Tile({ name, logo }: { name: string; logo: string | null }) {
  const styles = useStyles();
  const [loaded, setLoaded] = useState(false);
  const { letter, back, front } = tileOf(name, useColors().dark);
  return (
    <View style={[styles.tile, { backgroundColor: back }]} aria-hidden>
      <T variant="title" color={front} maxFontSizeMultiplier={1}>{letter}</T>
      {logo ? <Image source={{ uri: logo }} onLoad={() => setLoaded(true)} style={[styles.logo, loaded ? null : styles.unseen]} /> : null}
    </View>
  );
}

export function Row({ name, logo, first, onPress, hint, right, children }: {
  /** The restaurant of the row. */
  name: string;
  logo: string | null;
  first?: boolean;
  onPress?: () => void;
  hint?: string;
  right?: ReactNode;
  /** Lines under the name. */
  children?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.rowMain, pressed ? styles.pressed : null]}
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityHint={hint}
      >
        <Tile name={name} logo={logo} />
        <View style={styles.rowText}>
          <T variant="strong" numberOfLines={2}>{name}</T>
          {children}
        </View>
      </Pressable>
      {right}
      {first ? null : <View style={styles.line} />}
    </View>
  );
}

/** One line of the history. `when` — the day, if the list around it does not say it: it takes the place of the check. */
export function EntryRow({ entry, first, when }: { entry: CashbackEntry; first?: boolean; when?: string }) {
  const t = useStrings();
  return (
    <Row
      name={entry.restaurantName}
      logo={entry.restaurantLogo}
      first={first}
      right={<T variant="strong" style={{ fontVariant: ['tabular-nums'] }}>{signed(entry.amount)}</T>}
    >
      <T variant="small" soft numberOfLines={1}>
        {when ? `${when}, ` : ''}{time(entry.createdAt)}
        {entry.amount < 0 ? ` · ${t.spending}` : when ? '' : ` · ${t.check(som(entry.checkTotal))}`}
      </T>
    </Row>
  );
}

/** What a group shows while there is nothing to show. */
export function LoadState({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  if (!failed) return <ActivityIndicator color={colors.soft} style={styles.wait} accessibilityLabel={t.loading} />;
  return (
    <View style={styles.note}>
      <T variant="small" soft>{t.loadFailed}</T>
      <Pill label={t.retry} onPress={onRetry} />
    </View>
  );
}

/** Words in place of rows, with a button when there is something to do about it. */
export function Note({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.note}>
      <T variant="small" soft>{text}</T>
      {action && onAction ? <Pill label={action} onPress={onAction} /> : null}
    </View>
  );
}

/** A button in the colour of the text; once `on`, a quiet grey one with a tick. */
export function Pill({ label, onPress, on, accessibilityLabel }: {
  label: string;
  onPress: () => void;
  /** Set for a pill that switches something: chosen or not. */
  on?: boolean;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  const color = on ? colors.text : colors.page;
  return (
    <Press
      by={-0.07}
      accessibilityRole={on === undefined ? 'button' : 'switch'}
      aria-checked={on}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={6}
      style={[styles.pill, on ? styles.pillOn : null]}
    >
      {on ? <Icon name="check" size={15} color={color} weight={2.2} /> : null}
      <T variant="smallStrong" color={color}>{label}</T>
    </Press>
  );
}

const useStyles = makeStyles((colors) => ({
  section: { marginTop: 22 },
  head: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, marginBottom: 8 },
  group: { backgroundColor: colors.card, borderRadius: layout.radius, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  line: { position: 'absolute', top: 0, left: 54, right: 0, height: 1, backgroundColor: colors.line },
  tile: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logo: { position: 'absolute', width: '100%', height: '100%', backgroundColor: '#FFFFFF' },
  unseen: { opacity: 0 },
  wait: { paddingVertical: 24 },
  note: { alignItems: 'flex-start', gap: 12, paddingVertical: 16, paddingHorizontal: 4 },
  pill: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 36, paddingHorizontal: 15,
    borderRadius: 18, backgroundColor: colors.text,
  },
  pillOn: { backgroundColor: colors.badge, paddingLeft: 10, paddingRight: 13 },
  pressed: { opacity: 0.55 },
}));
