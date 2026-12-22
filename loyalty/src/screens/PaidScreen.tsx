import { useEffect, useState } from 'react';
import { AccessibilityInfo, ScrollView, useWindowDimensions, View } from 'react-native';
import type { StackScreenProps } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bill } from '@/components/Bill';
import { Fade } from '@/components/Fade';
import { Tile } from '@/components/parts';
import { Press } from '@/components/Press';
import { CountUp, Printed, Rise, Tick, TICK_AFTER } from '@/components/Success';
import { T } from '@/components/Text';
import { useChime } from '@/lib/chime';
import { signed, som } from '@/lib/format';
import type { StackParams } from '@/navigation/types';
import { makeStyles, useColors, useStrings } from '@/settings';
import { fonts, layout } from '@/theme';

/** When each part begins, in ms. At first the open card is still sliding away. */
const START = 180;
const TICK = START + TICK_AFTER;
const BONUS = TICK + 200;
const PAPER = TICK + 620;

/** The cashier has closed the check: a tick with a sound, the cashback, and the check being printed below. */
export function PaidScreen({ navigation, route }: StackScreenProps<StackParams, 'Paid'>) {
  const { purchase: p } = route.params;
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const paper = Math.min(width - layout.margin * 4, 360);
  const bottom = Math.max(insets.bottom, 14) + 6;
  const [printed, setPrinted] = useState(false);

  const chime = useChime();
  useEffect(() => {
    const timer = setTimeout(() => {
      chime();
      AccessibilityInfo.announceForAccessibility([p.restaurantName, t.paidTitle, p.earned ? `${t.earned} ${signed(p.earned)}` : som(p.total)].join('. '));
    }, TICK);
    return () => clearTimeout(timer);
    // Once: the sound must not come again with the language or anything else.
  }, []);

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 14, paddingBottom: bottom + BUTTON + 30 }]}
      >
        <View style={styles.place}>
          <Tile name={p.restaurantName} logo={p.restaurantLogo} round={36} />
          <T variant="title" numberOfLines={1} style={styles.name}>{p.restaurantName}</T>
        </View>
        <Tick delay={START} />
        <Rise delay={BONUS - 120}>
          <T style={styles.title} accessibilityRole="header">{t.paidTitle}</T>
        </Rise>
        <Rise delay={BONUS}>
          {p.earned ? (
            <>
              <CountUp value={p.earned} delay={BONUS} />
              <T variant="small" soft style={styles.center}>{t.cashbackAdded}</T>
            </>
          ) : <T variant="amount" style={styles.center}>{som(p.total)}</T>}
        </Rise>
        <View style={styles.bill}>
          <Printed delay={PAPER} width={paper} onDone={() => setPrinted(true)}><Bill purchase={p} width={paper} /></Printed>
        </View>
        <View style={styles.after}>
          {printed ? (
            <Rise delay={0}>
              <Press
                by={-0.04}
                onPress={() => navigation.replace('Purchase', { purchase: p })}
                hitSlop={8}
                style={styles.more}
              >
                <T variant="smallStrong">{t.openPurchase}</T>
              </Press>
            </Rise>
          ) : null}
        </View>
      </ScrollView>
      <Fade edge="bottom" height={bottom + BUTTON + 26} solid={bottom + BUTTON / 2} />
      <View style={[styles.under, { height: bottom + BUTTON / 2 }]} />
      <View style={[styles.foot, { bottom }]}>
        <Press by={-0.03} onPress={() => navigation.goBack()} box={styles.wide} style={styles.done}>
          <T variant="strong" color={colors.page}>{t.done}</T>
        </Press>
      </View>
    </View>
  );
}

const BUTTON = 54;

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.page },
  page: { alignItems: 'center', paddingHorizontal: layout.margin },
  place: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: '100%', marginBottom: 26 },
  name: { flexShrink: 1 },
  center: { textAlign: 'center' },
  title: { ...fonts.medium, marginTop: 14, fontSize: 19, lineHeight: 24, textAlign: 'center' },
  bill: { marginTop: 22 },
  after: { height: 36, marginTop: 12 },
  more: { height: 36, paddingHorizontal: 15, borderRadius: 18, justifyContent: 'center' },
  // Nothing of the check may show below the button.
  under: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.page },
  foot: { position: 'absolute', left: layout.margin, right: layout.margin, alignItems: 'center' },
  wide: { width: '100%', maxWidth: 380 },
  done: { height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text },
}));
