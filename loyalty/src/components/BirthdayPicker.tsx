import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, { FadeIn, LayoutAnimationConfig } from 'react-native-reanimated';
import { monthKey, monthName } from '@/lib/format';
import { dateOf, dayKey, periodName } from '@/lib/period';
import { makeStyles, useColors, useStrings } from '@/settings';
import { Dialog } from './Dialog';
import { Days, DAYS_HEIGHT, Months, Turner } from './PeriodPicker';
import { Press } from './Press';
import { T } from './Text';

const YEARS = 100;
/** Where the list of the years opens: most guests are near it. */
const NEAR = 28;
const COLUMNS = 4;
const ROW = 48;

/** The year, the month, the day: three taps and no turning of months back to the childhood. */
export function BirthdayPicker({ value, onPick, onClose }: { value: string | null; onPick: (day: string) => void; onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useStrings();
  const now = new Date();
  const thisYear = now.getFullYear();
  const [day, setDay] = useState(value);
  const [step, setStep] = useState<'year' | 'month' | 'day'>(value ? 'day' : 'year');
  const [month, setMonth] = useState(() => {
    const d = value ? dateOf(value) : new Date(thisYear - NEAR, 0, 1);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const year = month.getFullYear();
  const go = (y: number, m: number) => setMonth(new Date(y, m, 1));
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const first = thisYear - YEARS + 1;
  const ready = step === 'day' && day !== null;

  return (
    <Dialog label={t.birthday} onClose={onClose}>
      {step === 'year' ? <T variant="title" style={styles.title}>{t.birthday}</T> : (
        <Turner
          title={step === 'day' ? `${t.months[month.getMonth()]} ${year}` : String(year)}
          first={step === 'day' ? year === first && month.getMonth() === 0 : year === first}
          last={step === 'day' ? monthKey(month) >= monthKey(now) : year >= thisYear}
          onTurn={(by) => (step === 'day' ? go(year, month.getMonth() + by) : go(year + by, month.getMonth()))}
          onTitle={() => setStep('year')}
        />
      )}
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={step} entering={FadeIn.duration(180)} style={styles.body}>
          {step === 'year' ? (
            <ScrollView
              ref={list}
              showsVerticalScrollIndicator={false}
              onLayout={() => list.current?.scrollTo({ y: (Math.floor((year - first) / COLUMNS) - 2) * ROW, animated: false })}
              contentContainerStyle={styles.years}
            >
              {Array.from({ length: YEARS }, (_, i) => {
                const y = first + i;
                const on = day !== null && y === year;
                return (
                  <Pressable
                    key={y}
                    accessibilityRole="button"
                    aria-selected={on}
                    onPress={() => { go(y, month.getMonth()); setStep('month'); }}
                    style={({ pressed }) => [styles.year, pressed ? styles.pressed : null]}
                  >
                    <View style={[styles.pill, on ? styles.on : null]}>
                      <T variant="smallStrong" color={on ? colors.page : undefined} maxFontSizeMultiplier={1.1}>{y}</T>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : step === 'month' ? (
            <Months year={year} chosen={day?.slice(0, 7) ?? null} onPick={(picked) => { setMonth(picked); setStep('day'); }} />
          ) : (
            <Days month={month} from={day} to={day} onTap={setDay} />
          )}
        </Animated.View>
      </LayoutAnimationConfig>
      <Press
        disabled={!ready}
        onPress={() => { if (day) { onClose(); onPick(day); } }}
        style={[styles.button, ready ? null : styles.off]}
      >
        <T variant="strong" color={ready ? colors.page : colors.soft}>
          {ready ? `${t.choose}: ${birthdayName(day, t)}` : t.birthdaySteps[step]}
        </T>
      </Press>
    </Dialog>
  );
}

/** «31 мая 2001». */
export const birthdayName = (day: string, t: ReturnType<typeof useStrings>) => periodName({ kind: 'custom', from: day, to: day }, t);

const useStyles = makeStyles((colors) => ({
  title: { height: 40, lineHeight: 40, textAlign: 'center' },
  // One height for all three, so that the box does not jump under the finger.
  body: { height: DAYS_HEIGHT, justifyContent: 'center' },
  years: { flexDirection: 'row', flexWrap: 'wrap' },
  year: { width: `${100 / COLUMNS}%`, height: ROW, alignItems: 'center', justifyContent: 'center' },
  pill: { height: 38, borderRadius: 19, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.text },
  pressed: { opacity: 0.5 },
  button: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text, marginTop: 4 },
  off: { backgroundColor: colors.drop },
}));
