import { View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import { isDemo, usePurchase, type FiscalReceipt, type Purchase, type PurchaseDetails } from '@/api';
import { Icon } from '@/components/icons';
import { LoadState, Note, Section, Tile } from '@/components/parts';
import { GlassButton } from '@/components/Press';
import { QrCode } from '@/components/QrCode';
import { ScrollScreen } from '@/components/Screen';
import { FactBones } from '@/components/Skeleton';
import { T } from '@/components/Text';
import { day, signed, som, time } from '@/lib/format';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';

/** One visit: what was bought, how it was paid for, and the fiscal receipt of the till. */
export function PurchaseScreen({ navigation, route }: StackScreenProps<StackParams, 'Purchase'>) {
  const styles = useStyles();
  const t = useStrings();
  // The row that was tapped already knows the restaurant and the sum; the rest arrives a moment later.
  const { purchase } = route.params;
  const details = usePurchase(purchase.id);
  const { data } = details;

  return (
    <View style={styles.screen}>
      <ScrollScreen
        tabs={false}
        header={
          <>
            <GlassButton radius={layout.headerHeight / 2} label={t.back} onPress={() => navigation.goBack()} style={styles.round}>
              <Icon name="back" size={22} weight={2} />
            </GlassButton>
            <T variant="title" accessibilityRole="header" style={styles.title}>{t.purchase}</T>
            <View style={styles.round} />
          </>
        }
      >
        <View style={styles.hero}>
          <Tile name={purchase.restaurantName} logo={purchase.restaurantLogo} />
          <T variant="strong" style={[styles.center, styles.name]}>{purchase.restaurantName}</T>
          {data?.restaurantAddress ? <T variant="small" soft style={styles.center}>{data.restaurantAddress}</T> : null}
          <T variant="amount" adjustsFontSizeToFit numberOfLines={1} style={styles.amount}>{som(purchase.total)}</T>
          <T variant="small" soft style={styles.center}>
            {day(purchase.createdAt, t)}, {time(purchase.createdAt)}{data ? ` · ${t.order(data.orderNumber)}` : ''}
          </T>
        </View>
        {data ? (
          <>
            <Bought purchase={data} />
            <Paid purchase={data} />
            <Section title={t.receipt.title}>
              {data.receipt ? <Receipt receipt={data.receipt} /> : <Note text={t.receipt.none} />}
            </Section>
          </>
        ) : <Section title={t.bought}><LoadState failed={details.isError} onRetry={() => void details.refetch()}><FactBones count={5} /></LoadState></Section>}
      </ScrollScreen>
    </View>
  );
}

function Bought({ purchase: p }: { purchase: PurchaseDetails }) {
  const t = useStrings();
  return (
    <Section title={t.bought}>
      {p.items.map((item, i) => (
        <Fact
          key={i}
          first={i === 0}
          label={item.name}
          under={item.quantity === 1 ? undefined : `${item.quantity} × ${som(item.price)}`}
          value={som(item.price * item.quantity)}
        />
      ))}
      {p.extras.map(({ kind, amount }) => <Fact key={kind} soft label={t.extras[kind]} value={signed(amount)} />)}
      <Fact strong label={t.total} value={som(p.total)} />
    </Section>
  );
}

function Paid({ purchase: p }: { purchase: PurchaseDetails }) {
  const t = useStrings();
  const rest = p.total - p.spent;
  return (
    <Section title={t.payment}>
      {rest > 0 ? <Fact first label={p.paidBy ? t.paidBy[p.paidBy] : t.paid} value={som(rest)} /> : null}
      {p.spent ? <Fact first={rest <= 0} label={t.paidWithCashback} value={som(p.spent)} /> : null}
      {p.earned ? <Fact label={t.earned} value={signed(p.earned)} /> : null}
    </Section>
  );
}

/** What the till got back from the tax service. In the demo it is a sample and says so. */
function Receipt({ receipt: r }: { receipt: FiscalReceipt }) {
  const styles = useStyles();
  const t = useStrings();
  return (
    <>
      {isDemo() ? <T variant="small" soft style={styles.sample}>{t.receipt.sample}</T> : null}
      <Fact first={!isDemo()} label={t.receipt.number} value={r.number} />
      {r.sign ? <Fact label={t.receipt.sign} value={r.sign} /> : null}
      {r.inn ? <Fact label={t.receipt.inn} value={r.inn} /> : null}
      <Fact label={t.receipt.issued} value={`${day(r.issuedAt, t)}, ${time(r.issuedAt)}`} />
      {r.qr ? (
        <View style={styles.code}>
          <View style={styles.line} />
          <QrCode value={r.qr} size={176} radius={16} label={t.receipt.qr} />
          <T variant="small" soft style={styles.center}>{t.receipt.qrHint}</T>
        </View>
      ) : null}
    </>
  );
}

function Fact({ label, under, value, first, strong, soft }: {
  label: string;
  under?: string;
  value: string;
  first?: boolean;
  strong?: boolean;
  soft?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.fact}>
      <View style={styles.label}>
        <T variant={strong ? 'strong' : 'body'} soft={soft}>{label}</T>
        {under ? <T variant="small" soft>{under}</T> : null}
      </View>
      <T variant={strong ? 'strong' : 'body'} soft={soft} selectable style={styles.value}>{value}</T>
      {first ? null : <View style={styles.line} />}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  round: { width: layout.headerHeight, height: layout.headerHeight },
  title: { flex: 1, textAlign: 'center' },
  hero: { alignItems: 'center' },
  center: { textAlign: 'center' },
  name: { marginTop: 10 },
  amount: { marginTop: 8 },
  fact: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 4, paddingVertical: 10 },
  label: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 1 },
  value: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  line: { position: 'absolute', top: 0, left: 4, right: 4, height: 1, backgroundColor: colors.line },
  sample: { paddingHorizontal: 4, paddingVertical: 14 },
  code: { alignItems: 'center', gap: 10, paddingVertical: 18, paddingHorizontal: 16 },
}));
