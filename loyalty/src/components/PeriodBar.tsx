import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { hasLater, KINDS, periodName, periodOf, stepPeriod, type Kind, type Period } from '@/lib/period';
import { makeStyles, useStrings } from '@/settings';
import { Icon } from './icons';
import { Menu, placeOf, type MenuState } from './Menu';
import { Words } from './Moving';
import { Overlay } from './Overlay';
import { DatesPicker, MonthPicker } from './PeriodPicker';
import { Press } from './Press';

type Box = ComponentRef<typeof View>;

/** «Покупки за ‹ Этот месяц ›»: the arrows step to the period before and after, the name opens all the periods. */
export function PeriodBar({ caption, period, hasEarlier, onChange }: {
  caption: string;
  period: Period;
  hasEarlier: boolean;
  onChange: (period: Period) => void;
}) {
  const styles = useStyles();
  const t = useStrings();
  const [open, setOpen] = useState<MenuState['row'] | 'month' | 'dates' | null>(null);
  /** The last dates picked in the calendar stay in the menu. */
  const [custom, setCustom] = useState<Period | null>(null);
  const screen = useRef<Box>(null);
  const bar = useRef<Box>(null);
  const close = useCallback(() => setOpen(null), []);
  const openMenu = () => placeOf(bar.current, screen.current, setOpen);

  const name = periodName(period, t);
  const later = hasLater(period);
  const pick = (key: string) => {
    if (key === 'toMonth') setOpen('month');
    else if (key === 'toDates') setOpen('dates');
    else if (key === 'custom') onChange(custom!);
    else onChange(periodOf(key === 'now' ? 'month' : (key as Kind)));
  };

  return (
    <View style={styles.row}>
      <Words variant="small" soft>{caption}</Words>
      <View ref={bar} collapsable={false} style={styles.bar}>
        <View style={styles.pill}>
          <Press
            by={0.3}
            accessibilityLabel={t.period.earlier}
            disabled={!hasEarlier}
            onPress={() => onChange(stepPeriod(period, -1))}
            hitSlop={ARROW_SLOP}
            style={[styles.arrow, hasEarlier ? null : styles.off]}
          >
            <Icon name="back" size={18} weight={2} />
          </Press>
          <Press accessibilityLabel={`${t.period.choose}: ${name}`} onPress={openMenu} style={styles.name}>
            <Words variant="strong" style={styles.nameText}>{name}</Words>
          </Press>
          <Press
            by={0.3}
            accessibilityLabel={t.period.later}
            disabled={!later}
            onPress={() => onChange(stepPeriod(period, 1))}
            hitSlop={ARROW_SLOP}
            style={[styles.arrow, later ? null : styles.off]}
          >
            <Icon name="next" size={18} weight={2} />
          </Press>
        </View>
        <Press by={0.2} accessibilityLabel={t.period.choose} onPress={openMenu} hitSlop={6} style={styles.more}>
          <Icon name="period" size={21} />
        </Press>
      </View>

      <Overlay>
        <View style={[StyleSheet.absoluteFill, styles.through]} ref={screen} collapsable={false}>
          {open && typeof open === 'object' ? (
            <Menu
              onClose={close}
              menu={{
                row: open,
                label: t.period.choose,
                value: period.kind,
                onPick: pick,
                groups: [
                  { items: [{ key: 'toMonth', label: t.period.toMonth, action: true }, { key: 'now', label: t.period.current.month, action: true }] },
                  { items: KINDS.map((key) => ({ key, label: t.period.kinds[key] })) },
                  {
                    title: t.period.custom,
                    items: [
                      ...(custom ? [{ key: 'custom', label: periodName(custom, t) }] : []),
                      { key: 'toDates', label: t.period.pickDates, action: true, icon: 'plus' as const },
                    ],
                  },
                ],
              }}
            />
          ) : null}
          {open === 'month' ? <MonthPicker current={period} onPick={onChange} onClose={close} /> : null}
          {open === 'dates' ? <DatesPicker current={custom ?? period} onPick={(next) => { setCustom(next); onChange(next); }} onClose={close} /> : null}
        </View>
      </Overlay>
    </View>
  );
}

const ARROW_SLOP = { top: 6, bottom: 6, left: 6 };

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 4 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  pill: { height: 38, borderRadius: 19, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center' },
  arrow: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.22 },
  name: { height: 38, justifyContent: 'center' },
  nameText: { fontSize: 15 },
  more: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  through: { pointerEvents: 'box-none' },
}));
