import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { isDemo, useCard, useHistory, usePlace, useRestaurants } from '@/api';
import { Icon, Mark } from '@/components/icons';
import { Amount, Words } from '@/components/Moving';
import { CashbackRow, LoadState, Note, Row, Section } from '@/components/parts';
import { GlassButton, Press } from '@/components/Press';
import { QrCode } from '@/components/QrCode';
import { ScrollScreen } from '@/components/Screen';
import { CardBones, SumBones } from '@/components/Skeleton';
import { Switcher } from '@/components/Switcher';
import { T } from '@/components/Text';
import { day, number, som } from '@/lib/format';
import { at, cashbackLines } from '@/lib/history';
import { periodOf } from '@/lib/period';
import { useOpenQr } from '@/navigation/qr';
import type { TabScreenProps } from '@/navigation/types';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';

export function HomeScreen({ navigation }: TabScreenProps<'Home'>) {
  const styles = useStyles();
  const t = useStrings();
  const card = useCard();
  const restaurants = useRestaurants();
  const history = useHistory(periodOf('month'));
  const openQr = useOpenQr();

  const { mine, place } = usePlace();
  const shown = place ? [place] : mine;
  const recent = history.data && cashbackLines(at(history.data.items, place?.id)).slice(0, 3);
  const balance = place ?? card.data;

  return (
    <ScrollScreen
      header={
        <>
          <GlassButton
            radius={layout.headerHeight / 2}
            label={t.profile}
            onPress={() => navigation.navigate('Profile')}
            style={styles.who}
            contentStyle={styles.whoRow}
          >
            <Mark size={26} />
            <View style={styles.shrink}>
              <T variant="smallStrong" numberOfLines={1}>{card.data?.firstName || t.profile}</T>
              <T variant="tab" soft>{isDemo ? t.demo : 'ordo +'}</T>
            </View>
          </GlassButton>
          <GlassButton
            radius={layout.headerHeight / 2}
            label={t.mapOfRestaurants}
            onPress={() => navigation.navigate('Restaurants', { view: 'map' })}
            style={styles.round}
          >
            <Icon name="map" size={23} />
          </GlassButton>
        </>
      }
    >
      <Switcher />
      <View style={styles.hero}>
        <Words variant="small" soft height={18}>{place ? (place.discountPercent ? t.discountIn : t.cashbackIn)(place.name) : t.yourCashback}</Words>
        {balance ? <Amount text={place?.discountPercent ? `${number(place.discountPercent)}%` : som(balance.balance)} /> : card.isError ? <T variant="amount">—</T> : <SumBones />}
      </View>

      {card.data ? (
        <Press by={-0.03} accessibilityLabel={t.openQr} onPress={openQr} style={[styles.card, styles.cardRow]}>
          <QrCode value={card.data.qr} size={116} radius={16} label={t.qrCode} />
          <View style={styles.cardText}>
            <View>
              <T variant="strong">{t.card}</T>
              <T variant="small" soft>{t.cardHint}</T>
            </View>
            <View style={styles.show}><T variant="smallStrong" style={styles.showText}>{t.showQr}</T></View>
          </View>
        </Press>
      ) : (
        <View style={styles.card}><LoadState failed={card.isError} onRetry={() => void card.refetch()}><CardBones /></LoadState></View>
      )}

      <Animated.View key={place?.id ?? 'all'} entering={FadeIn.duration(260)}>
        <Section title={t.myRestaurants} action={t.choose} onAction={() => navigation.navigate('Restaurants', { view: 'list' })}>
          {!mine ? <LoadState failed={restaurants.isError} onRetry={() => void restaurants.refetch()} /> : null}
          {mine?.length === 0 ? (
            <Note
              text={t.chooseHint}
              action={t.chooseRestaurants}
              onAction={() => navigation.navigate('Restaurants', { view: 'list' })}
            />
          ) : null}
          {shown?.map((r, i) => (
            <Row
              key={r.id}
              name={r.name}
              logo={r.logo}
              first={i === 0}
              whole
              hint={r.lat === null ? undefined : t.showOnMap}
              onPress={r.lat === null ? undefined : () => navigation.navigate('Restaurants', { view: 'map', id: r.id })}
              right={r.discountPercent ? undefined : <T variant="strong" style={styles.money}>{som(r.balance)}</T>}
            >
              <T variant="small" soft>
                {r.discountPercent ? t.discount(number(r.discountPercent)) : t.percent(number(r.cashbackPercent))}{place && r.address ? ` · ${r.address}` : ''}
              </T>
            </Row>
          ))}
        </Section>

        <Section title={t.thisMonth} action={t.allHistory} onAction={() => navigation.navigate('History')}>
          {!recent ? <LoadState failed={history.isError} onRetry={() => void history.refetch()} /> : null}
          {recent?.length === 0 ? <Note text={t.nothingYet} /> : null}
          {recent?.map((line, i) => (
            <CashbackRow
              key={line.id}
              line={line}
              first={i === 0}
              when={day(line.purchase.createdAt, t)}
              onOpen={(purchase) => navigation.navigate('Purchase', { purchase })}
            />
          ))}
        </Section>
      </Animated.View>
    </ScrollScreen>
  );
}

const useStyles = makeStyles((colors) => ({
  who: { height: layout.headerHeight, maxWidth: '70%', marginRight: 'auto' },
  whoRow: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 13, paddingRight: 20 },
  shrink: { flexShrink: 1 },
  round: { width: layout.headerHeight, height: layout.headerHeight },
  hero: { alignItems: 'center', marginBottom: 20 },
  card: { backgroundColor: colors.card, borderRadius: layout.radius, padding: 12 },
  cardRow: { flexDirection: 'row', gap: 14 },
  cardText: { flex: 1, minWidth: 0, justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4 },
  show: { height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: colors.text, justifyContent: 'center' },
  showText: { color: colors.page },
  money: { fontVariant: ['tabular-nums'] },
}));
