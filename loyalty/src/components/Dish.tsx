import { memo, useMemo, useState } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import type { Dish, Menu } from '@/api';
import { number, som } from '@/lib/format';
import { alsoLike, discountOf } from '@/lib/menu';
import { makeStyles, useColors, useStrings } from '@/settings';
import { fonts } from '@/theme';
import { Icon } from './icons';
import { Section } from './parts';
import { Press } from './Press';
import { Sheet } from './Sheet';
import { T } from './Text';

/** Line heights of a card: the menu counts by them where each of its rows is. */
export const CARD = { top: 8, price: 21, name: 18, description: 17 };

/** A dish of the menu: its photo, the price and the name under it. `small` — three in a row. */
export const DishCard = memo(function DishCard({ dish, small = false, onOpen }: { dish: Dish; small?: boolean; onOpen: (dish: Dish) => void }) {
  const styles = useStyles();
  return (
    <Press by={-0.03} box={small ? styles.third : styles.half} accessibilityLabel={dish.name} onPress={() => onOpen(dish)}>
      <Photo uri={dish.photo} mark={small ? 26 : 38} style={small ? styles.photoSmall : styles.photo} />
      <Off dish={dish} small={small} />
      <View style={styles.words}>
        <Price dish={dish} small={small} />
        <T numberOfLines={2} style={small ? styles.nameSmall : styles.name}>{dish.name}</T>
        {!small && dish.description ? <T soft numberOfLines={1} style={styles.description}>{dish.description}</T> : null}
      </View>
    </Press>
  );
});

function Price({ dish: { price, oldPrice, per, variants }, small = false, large = false }: { dish: Dish; small?: boolean; large?: boolean }) {
  const styles = useStyles();
  const t = useStrings();
  const different = variants.some((one) => one.price !== price);
  return (
    <View style={styles.price}>
      <T variant={small ? 'smallStrong' : 'strong'} numberOfLines={1} style={[styles.sum, large ? styles.sumLarge : null]}>{different ? t.priceFrom(som(price)) : som(price)}</T>
      {oldPrice === null || small ? null : <Old sum={oldPrice} />}
      {per && !small ? <T variant="small" soft numberOfLines={1} style={styles.rest}>{t.per(number(per.amount), per.unit)}</T> : null}
    </View>
  );
}

function Old({ sum }: { sum: number }) {
  const styles = useStyles();
  const t = useStrings();
  return <T variant="small" soft numberOfLines={1} accessibilityLabel={t.oldPrice(som(sum))} style={[styles.rest, styles.old]}>{som(sum)}</T>;
}

/** «−20%» over the photo. */
function Off({ dish, small }: { dish: Dish; small: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const percent = discountOf(dish);
  if (!percent) return null;
  return (
    <View style={[styles.off, small ? styles.offSmall : null]}>
      <T variant="smallStrong" color={colors.page} maxFontSizeMultiplier={1.1}>{`−${percent}%`}</T>
    </View>
  );
}

/** The photo comes in once loaded; where there is none, or it does not load, a bowl stands in for it. */
function Photo({ uri, mark, style }: { uri: string | null; mark: number; style: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  const { drop } = useColors();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const none = !uri || state === 'failed';
  return (
    <View style={[styles.frame, style]} aria-hidden>
      {none ? <Icon name="bowl" size={mark} color={drop} weight={1.5} /> : (
        <Image
          source={{ uri }}
          resizeMode="cover"
          // Android: photos are larger than the card, and a long menu would hold them all in memory whole.
          resizeMethod="resize"
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
          style={[styles.picture, state === 'ready' ? null : styles.unseen]}
        />
      )}
    </View>
  );
}

const MORE = 6;

/** All about a dish: a large photo, what it is made of, what each size costs, and what else to look at. */
export function DishSheet({ dish, menu, onOpen, onClose }: { dish: Dish; menu: Menu; onOpen: (dish: Dish) => void; onClose: () => void }) {
  const styles = useStyles();
  const t = useStrings();
  const more = useMemo(() => alsoLike(menu, dish, MORE), [menu, dish]);
  return (
    <Sheet label={dish.name} about={dish.id} onClose={onClose}>
      {dish.photo ? <Photo key={dish.id} uri={dish.photo} mark={48} style={[styles.large, dish.variants.length ? styles.lower : null]} /> : null}
      <View style={[styles.about, dish.photo ? null : styles.bare]}>
        <T accessibilityRole="header" style={styles.title}>{dish.name}</T>
        <Price dish={dish} large />
        {dish.description ? <T style={styles.told}>{dish.description}</T> : null}
        {dish.variants.length ? (
          <Section>
            {dish.variants.map((one, i) => (
              <View key={i} style={styles.variant}>
                <T style={styles.kind}>{one.name}</T>
                {one.oldPrice === null ? null : <Old sum={one.oldPrice} />}
                <T variant="strong" style={styles.sum}>{som(one.price)}</T>
                {i ? <View style={styles.line} /> : null}
              </View>
            ))}
          </Section>
        ) : null}
        {more.length ? (
          <>
            <T accessibilityRole="header" style={styles.heading}>{t.mayLike}</T>
            <View style={styles.more}>{more.map((one) => <DishCard key={one.id} dish={one} small onOpen={onOpen} />)}</View>
          </>
        ) : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  half: { flex: 1, minWidth: 0 },
  third: { width: '31.5%' },
  words: { paddingTop: CARD.top, paddingHorizontal: 4 },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  sum: { fontVariant: ['tabular-nums'] },
  sumLarge: { fontSize: 19, lineHeight: 26 },
  rest: { flexShrink: 1 },
  old: { textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  name: { fontSize: 14, lineHeight: CARD.name },
  nameSmall: { fontSize: 13, lineHeight: 16 },
  description: { fontSize: 13, lineHeight: CARD.description },
  off: { position: 'absolute', top: 10, left: 10, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: colors.text },
  offSmall: { top: 7, left: 7, paddingHorizontal: 6, paddingVertical: 1 },
  frame: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.card },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 22 },
  photoSmall: { width: '100%', aspectRatio: 1, borderRadius: 18 },
  picture: { position: 'absolute', width: '100%', height: '100%' },
  unseen: { opacity: 0 },
  large: { width: '100%', aspectRatio: 1.25 },
  lower: { aspectRatio: 1.5 },
  about: { paddingHorizontal: 18, paddingTop: 18 },
  /** Without a photo the name stands beside the cross. */
  bare: { paddingTop: 22 },
  title: { ...fonts.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, marginBottom: 4, paddingRight: 48 },
  told: { marginTop: 12, lineHeight: 22 },
  variant: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingVertical: 10, paddingHorizontal: 4 },
  kind: { flex: 1, minWidth: 0 },
  line: { position: 'absolute', top: 0, left: 4, right: 4, height: 1, backgroundColor: colors.line },
  heading: { ...fonts.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3, marginTop: 28, marginBottom: 12 },
  more: { flexDirection: 'row', flexWrap: 'wrap', columnGap: '2.75%', rowGap: 16 },
}));
