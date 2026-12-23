import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeIn, LayoutAnimationConfig } from 'react-native-reanimated';
import { monthKey, monthName } from '@/lib/format';
import { dateOf, dayKey, periodName, periodOf, type Period } from '@/lib/period';
import { makeStyles, useColors, useStrings } from '@/settings';
import { Dialog } from './Dialog';
import { Icon } from './icons';
import { Press } from './Press';
import { T } from './Text';

/** One month out of a year; months that have not come yet cannot be chosen. */
export function MonthPicker({ current, onPick, onClose }: { current: Period; onPick: (period: Period) => void; onClose: () => void }) {
  const t = useStrings();
  const now = new Date();
  const [year, setYear] = useState(current.from ? dateOf(current.from).getFullYear() : now.getFullYear());
  return (
    <Dialog label={t.period.toMonth} onClose={onClose}>
      <Turner title={String(year)} last={year >= now.getFullYear()} onTurn={(by) => setYear(year + by)} />
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={year} entering={FadeIn.duration(180)}>
          <Months
            year={year}
            chosen={current.kind === 'month' ? current.from!.slice(0, 7) : null}
            onPick={(first) => { onClose(); onPick(periodOf('month', first)); }}
          />
        </Animated.View>
      </LayoutAnimationConfig>
    </Dialog>
  );
}

/** The months of a year; `chosen` is a key like «2026-12», `onPick` gets the first day. */
export function Months({ year, chosen, onPick }: { year: number; chosen: string | null; onPick: (first: Date) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  const now = new Date();
  return (
    <View style={styles.grid}>
      {t.months.map((name, month) => {
        const first = new Date(year, month, 1);
        const on = monthKey(first) === chosen;
        const future = first > now;
        return (
          <Press
            key={name}
            box={styles.monthBox}
            style={[styles.month, on ? styles.on : null, future ? styles.off : null]}
            disabled={future}
            aria-selected={on}
            accessibilityLabel={`${name} ${year}`}
            onPress={() => onPick(first)}
          >
            <T variant="smallStrong" color={on ? colors.page : undefined}>{name}</T>
          </Press>
        );
      })}
    </View>
  );
}

/** The first and the last day on a calendar; the same day twice is a period of one day. */
export function DatesPicker({ current, onPick, onClose }: { current: Period; onPick: (period: Period) => void; onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  const today = dayKey(new Date());
  const [from, setFrom] = useState(current.kind === 'custom' ? current.from : null);
  const [to, setTo] = useState(current.kind === 'custom' ? current.to : null);
  const [month, setMonth] = useState(() => {
    const d = dateOf(to ?? today);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const tap = (day: string) => {
    if (!from || to) { setFrom(day); setTo(null); } else { setFrom(day < from ? day : from); setTo(day < from ? from : day); }
  };
  const picked: Period | null = from ? { kind: 'custom', from, to: to ?? from } : null;

  return (
    <Dialog label={t.period.pickDates} onClose={onClose}>
      <Turner
        title={monthName(monthKey(month), t)}
        last={monthKey(month) >= today.slice(0, 7)}
        onTurn={(by) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))}
      />
      <Days month={month} from={from} to={to} onTap={tap} />
      <Press
        disabled={!picked}
        onPress={() => { if (picked) { onClose(); onPick(picked); } }}
        style={[styles.show, picked ? null : styles.showOff]}
      >
        <T variant="strong" color={picked ? colors.page : colors.soft}>
          {picked ? `${t.period.show}: ${periodName(picked, t)}` : t.period.pickHint}
        </T>
      </Press>
    </Dialog>
  );
}

/** One month under the days of the week, with what lies between `from` and `to` marked; the future cannot be chosen. */
export function Days({ month, from, to, onTap }: { month: Date; from: string | null; to: string | null; onTap: (day: string) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  const today = dayKey(new Date());
  const blanks = (month.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <View style={styles.calendar}>
      <View style={styles.week} aria-hidden>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <T key={d} variant="tab" soft style={styles.weekday}>{t.weekdays[d]}</T>)}
      </View>
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={month.getTime()} entering={FadeIn.duration(180)} style={styles.days}>
          {Array.from({ length: blanks }, (_, i) => <View key={`blank${i}`} style={styles.day} />)}
          {Array.from({ length }, (_, i) => {
            const day = dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1));
            const end = day === from || day === to;
            const inside = from !== null && day >= from && day <= (to ?? from);
            const future = day > today;
            return (
              <Pressable
                key={day}
                disabled={future}
                accessibilityRole="button"
                aria-selected={inside}
                accessibilityLabel={periodName({ kind: 'custom', from: day, to: day }, t)}
                onPress={() => onTap(day)}
                style={styles.day}
              >
                {inside && from !== to && to ? (
                  <View style={[styles.band, day === from ? styles.bandStart : null, day === to ? styles.bandEnd : null]} />
                ) : null}
                {/* A circle of its own: a view that is given a background later loses its round corners on Android. */}
                <View style={[styles.dot, future ? styles.off : null]}>
                  {end ? <View style={[styles.circle, styles.on]} /> : null}
                  <T variant="small" color={end ? colors.page : undefined} maxFontSizeMultiplier={1.1}>{i + 1}</T>
                </View>
              </Pressable>
            );
          })}
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}

/** A title between two arrows; there is nothing before the `first` page and after the `last` one. A tap on the title — `onTitle`. */
export function Turner({ title, first = false, last, onTurn, onTitle }: {
  title: string;
  first?: boolean;
  last: boolean;
  onTurn: (by: 1 | -1) => void;
  onTitle?: () => void;
}) {
  const styles = useStyles();
  const t = useStrings();
  const name = <T variant="title" accessibilityLiveRegion="polite">{title}</T>;
  return (
    <View style={styles.turner}>
      <Press by={0.3} accessibilityLabel={t.period.earlier} disabled={first} onPress={() => onTurn(-1)} style={[styles.arrow, first ? styles.off : null]}>
        <Icon name="back" size={20} weight={2} />
      </Press>
      {onTitle ? (
        <Press onPress={onTitle} accessibilityLabel={`${title}. ${t.birthdaySteps.year}`} style={styles.title}>
          {name}
          <Icon name="updown" size={16} />
        </Press>
      ) : name}
      <Press by={0.3} accessibilityLabel={t.period.later} disabled={last} onPress={() => onTurn(1)} style={[styles.arrow, last ? styles.off : null]}>
        <Icon name="next" size={20} weight={2} />
      </Press>
    </View>
  );
}

const DAY = 40;
const WEEK = 16;
/** Six weeks at most: a box keeps its height from month to month. */
export const DAYS_HEIGHT = WEEK + 8 + DAY * 6;

const useStyles = makeStyles((colors) => ({
  turner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  monthBox: { width: '33.33%' },
  month: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.text },
  off: { opacity: 0.25 },
  title: { height: 40, borderRadius: 20, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  calendar: { height: DAYS_HEIGHT, gap: 8 },
  week: { height: WEEK, flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center' },
  days: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', height: DAY * 6 },
  day: { width: `${100 / 7}%`, height: DAY, alignItems: 'center', justifyContent: 'center' },
  band: { position: 'absolute', top: 3, bottom: 3, left: 0, right: 0, backgroundColor: colors.drop },
  bandStart: { left: '50%' },
  bandEnd: { right: '50%' },
  dot: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  circle: { position: 'absolute', width: 34, height: 34, borderRadius: 17 },
  show: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text, marginTop: 4 },
  showOff: { backgroundColor: colors.drop },
}));
