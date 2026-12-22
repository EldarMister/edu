import { View } from 'react-native';
import { isDemo, useCard, useHistory, useRestaurants } from '@/api';
import { Icon, Mark } from '@/components/icons';
import { EntryRow, LoadState, Note, Row, Section } from '@/components/parts';
import { GlassButton, Press } from '@/components/Press';
import { QrCode } from '@/components/QrCode';
import { ScrollScreen } from '@/components/Screen';
import { T } from '@/components/Text';
import { day, monthKey, number, som } from '@/lib/format';
import { useOpenQr } from '@/navigation/qr';
import type { TabScreenProps } from '@/navigation/types';
import { makeStyles, useStrings } from '@/settings';
import { layout } from '@/theme';

export function HomeScreen({ navigation }: TabScreenProps<'Home'>) {
  const styles = useStyles();
  const t = useStrings();
  const card = useCard();
  const restaurants = useRestaurants();
  const history = useHistory(monthKey(new Date()));
  const openQr = useOpenQr();

  const mine = restaurants.data?.filter((r) => r.joined);
  const recent = history.data?.items.slice(0, 3);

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
      <View style={styles.hero}>
        <T variant="small" soft>{t.yourCashback}</T>
        <T variant="amount" adjustsFontSizeToFit numberOfLines={1}>{card.data ? som(card.data.balance) : ' '}</T>
      </View>

      {card.data ? (
        <Press by={-0.03} accessibilityLabel={t.openQr} onPress={openQr} style={[styles.card, styles.cardRow]}>
          <QrCode value={card.data.qr} size={116} radius={16} />
          <View style={styles.cardText}>
            <View>
              <T variant="strong">{t.card}</T>
              <T variant="small" soft>{t.cardHint}</T>
            </View>
            <View style={styles.show}><T variant="smallStrong" style={styles.showText}>{t.showQr}</T></View>
          </View>
        </Press>
      ) : (
        <View style={styles.card}><LoadState failed={card.isError} onRetry={() => void card.refetch()} /></View>
      )}

      <Section title={t.myRestaurants} action={t.choose} onAction={() => navigation.navigate('Restaurants', { view: 'list' })}>
        {!mine ? <LoadState failed={restaurants.isError} onRetry={() => void restaurants.refetch()} /> : null}
        {mine?.length === 0 ? (
          <Note
            text={t.chooseHint}
            action={t.chooseRestaurants}
            onAction={() => navigation.navigate('Restaurants', { view: 'list' })}
          />
        ) : null}
        {mine?.map((r, i) => (
          <Row
            key={r.id}
            name={r.name}
            logo={r.logo}
            first={i === 0}
            hint={t.showOnMap}
            onPress={() => navigation.navigate('Restaurants', { view: 'map', id: r.id })}
            right={<T variant="strong" style={styles.money}>{som(r.balance)}</T>}
          >
            <T variant="small" soft>{t.percent(number(r.cashbackPercent))}</T>
          </Row>
        ))}
      </Section>

      <Section title={t.thisMonth} action={t.allHistory} onAction={() => navigation.navigate('History')}>
        {!recent ? <LoadState failed={history.isError} onRetry={() => void history.refetch()} /> : null}
        {recent?.length === 0 ? <Note text={t.nothingYet} /> : null}
        {recent?.map((entry, i) => <EntryRow key={entry.id} entry={entry} first={i === 0} when={day(entry.createdAt, t)} />)}
      </Section>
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
