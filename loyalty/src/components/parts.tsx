import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import type { Purchase } from '@/api';
import { signed, som, time } from '@/lib/format';
import type { CashbackLine } from '@/lib/history';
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

/** The logo of a restaurant; if there is none or it does not load, the restaurant's own colour and letter. */
export function Tile({ name, logo, round }: {
  name: string;
  logo: string | null;
  /** Across, for a round one. */
  round?: number;
}) {
  const styles = useStyles();
  const colors = useColors();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const lettered = !logo || state === 'failed';
  const { letter, back, front } = tileOf(name, colors.dark);
  return (
    <View
      style={[styles.tile, round ? { width: round, height: round, borderRadius: round / 2 } : null, { backgroundColor: lettered ? back : colors.drop }]}
      aria-hidden
    >
      {lettered ? <T variant="title" color={front} maxFontSizeMultiplier={1}>{letter}</T> : (
        <Image
          source={{ uri: logo }}
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
          style={[styles.logo, state === 'ready' ? null : styles.unseen]}
        />
      )}
    </View>
  );
}

export function Row({ name, logo, first, onPress, hint, right, whole, children }: {
  /** The restaurant of the row. */
  name: string;
  logo: string | null;
  first?: boolean;
  onPress?: () => void;
  hint?: string;
  right?: ReactNode;
  /** The right side is not a button of its own, so a tap on it opens the row too. */
  whole?: boolean;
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
        {whole ? right : null}
      </Pressable>
      {whole ? null : right}
      {first ? null : <View style={styles.line} />}
    </View>
  );
}

/** A check: how much it was, and the cashback it brought. */
export function PurchaseRow({ purchase: p, first, onOpen }: { purchase: Purchase; first?: boolean; onOpen: (purchase: Purchase) => void }) {
  const styles = useStyles();
  const t = useStrings();
  return (
    <Row
      name={p.restaurantName}
      logo={p.restaurantLogo}
      first={first}
      whole
      hint={t.openPurchase}
      onPress={() => onOpen(p)}
      right={
        <View style={styles.sums}>
          <T variant="strong" style={styles.sum}>{som(p.total)}</T>
          {p.earned ? <T variant="small" soft style={styles.sum}>{signed(p.earned)}</T> : null}
        </View>
      }
    >
      <T variant="small" soft numberOfLines={1}>{time(p.createdAt)}{p.spent ? ` · ${t.spentHere(som(p.spent))}` : ''}</T>
    </Row>
  );
}

/** Cashback that came or went. `when` — the day, if the list around it does not say it: it takes the place of the check. */
export function CashbackRow({ line: { purchase: p, amount }, first, when, onOpen }: {
  line: CashbackLine;
  first?: boolean;
  when?: string;
  onOpen: (purchase: Purchase) => void;
}) {
  const styles = useStyles();
  const t = useStrings();
  return (
    <Row
      name={p.restaurantName}
      logo={p.restaurantLogo}
      first={first}
      whole
      hint={t.openPurchase}
      onPress={() => onOpen(p)}
      right={<T variant="strong" style={styles.sum}>{signed(amount)}</T>}
    >
      <T variant="small" soft numberOfLines={1}>
        {when ? `${when}, ` : ''}{time(p.createdAt)}
        {amount < 0 ? ` · ${t.spending}` : when ? '' : ` · ${t.check(som(p.total))}`}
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
  sums: { alignItems: 'flex-end', gap: 1 },
  sum: { fontVariant: ['tabular-nums'] },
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
  pillOn: { backgroundColor: colors.drop, paddingLeft: 10, paddingRight: 13 },
  pressed: { opacity: 0.55 },
}));
