import { View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import type { PurchaseDetails } from '@/api';
import { day, signed, som, time } from '@/lib/format';
import { makeStyles, useColors, useStrings } from '@/settings';
import { layout } from '@/theme';
import { T } from './Text';

/** Width and depth of a tooth of the torn edges. */
const TOOTH = 12;
const DEPTH = 7;

/** The check as a strip of paper: what was bought, how much it came to and how it was paid. */
export function Bill({ purchase: p, width }: { purchase: PurchaseDetails; width: number }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  const rest = p.total - p.spent;
  const teeth = Math.round(width / TOOTH);
  const step = width / teeth;
  const torn = `M0 0H${width}V1${Array.from({ length: teeth }, (_, i) => `L${width - (i + 0.5) * step} ${DEPTH}L${width - (i + 1) * step} 1`).join('')}Z`;
  const edge = <Svg width={width} height={DEPTH}><Path d={torn} fill={colors.card} /></Svg>;
  return (
    <View>
      <View style={styles.upper}>{edge}</View>
      <View style={styles.paper}>
        <View style={styles.head}>
          <T variant="small" soft>{t.order(p.orderNumber).replace(/^./, (c) => c.toUpperCase())}</T>
          <T variant="small" soft>{day(p.createdAt, t)}, {time(p.createdAt)}</T>
        </View>
        <Cut />
        {p.items.map((item, i) => (
          <Entry
            key={i}
            label={item.name}
            under={item.quantity === 1 ? undefined : `${item.quantity} × ${som(item.price)}`}
            value={som(item.price * item.quantity)}
          />
        ))}
        {p.extras.map(({ kind, amount }) => <Entry key={kind} soft label={t.extras[kind]} value={signed(amount)} />)}
        <Cut />
        <Entry strong label={t.total} value={som(p.total)} />
        {p.spent ? <Entry soft label={t.paidWithCashback} value={som(p.spent)} /> : null}
        {rest > 0 ? <Entry soft label={p.paidBy ? t.paidBy[p.paidBy] : t.paid} value={som(rest)} /> : null}
      </View>
      <View style={styles.lower}>{edge}</View>
    </View>
  );
}

function Entry({ label, under, value, strong, soft }: { label: string; under?: string; value: string; strong?: boolean; soft?: boolean }) {
  const styles = useStyles();
  const variant = strong ? 'title' : 'body';
  return (
    <View style={styles.entry}>
      <View style={styles.label}>
        <T variant={variant} soft={soft}>{label}</T>
        {under ? <T variant="small" soft>{under}</T> : null}
      </View>
      <T variant={variant} soft={soft} style={styles.value}>{value}</T>
    </View>
  );
}

/** Drawn, because a dashed border of one side alone comes out solid on some phones. */
function Cut() {
  const { drop } = useColors();
  return <Svg width="100%" height={18}><Line x1={0} x2="100%" y1={9} y2={9} stroke={drop} strokeWidth={2} strokeDasharray="6 6" /></Svg>;
}

const useStyles = makeStyles((colors) => ({
  paper: { backgroundColor: colors.card, paddingTop: 18, paddingBottom: 12, paddingHorizontal: layout.margin + 4 },
  head: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  entry: { flexDirection: 'row', gap: 16, paddingVertical: 5 },
  label: { flex: 1, minWidth: 0, gap: 1 },
  value: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  // Under the outer pixel of the paper, or a light line would show between them.
  upper: { marginBottom: -1, transform: [{ scaleY: -1 }] },
  lower: { marginTop: -1 },
}));
