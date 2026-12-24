import React from 'react';
import { Image, StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { NumberTicker } from '@/components/NumberTicker';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, RoundBtn } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';

/** What a window of a choice needs to slide away before it goes. */
export type PickWindow = { visible: boolean; onDismiss: () => void };

/** The item stays on screen while its window slides away; every opening starts with a clean choice. */
export function PickOpening<Item>({ item, children }: { item: Item | null; children: (item: Item, sheet: PickWindow) => React.ReactNode }) {
  const [state, setState] = React.useState({ item, shown: item, opening: 0, dismissed: -1 });
  if (state.item !== item) setState({ ...state, item, shown: item ?? state.shown, opening: state.opening + (item ? 1 : 0) });
  const onDismiss = React.useCallback(() => setState((current) => ({ ...current, dismissed: current.opening })), []);
  if (!state.shown || (!item && state.dismissed === state.opening)) return null;
  return <React.Fragment key={state.opening}>{children(state.shown, { visible: !!item, onDismiss })}</React.Fragment>;
}

/** PWA terminal-dialog title row: from md (768) the handle is hidden and an X closes the dialog. */
export function DialogTitleRow({ md, onClose, children }: { md: boolean; onClose: () => void; children: React.ReactNode }) {
  return <View style={styles.titleRow}>
    <View style={styles.titleBox}>{children}</View>
    {md ? <FastPressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Закрыть" style={styles.close}>
      <PwaIcon name="close" size={20} color={colors.textMuted} />
    </FastPressable> : null}
  </View>;
}

/** PWA PickSheet: the sheet of the waiter's phone where a dish is put together: its size, portions, additions. */
export function PickSheet({ visible, onDismiss, onClose, title, hint, label, footer, children }: PickWindow & {
  onClose: () => void; title: string; hint: string; label: string; footer: React.ReactNode; children: React.ReactNode;
}) {
  const md = useWindowDimensions().width >= 768;
  return (
    <BottomSheet visible={visible} onClose={onClose} onDismiss={onDismiss} sheet modal={448} dialogFrom={768} maxHeight={md ? undefined : '88%'}
      headerContent={<View style={[styles.header, md && styles.headerDialog]}>
        <DialogTitleRow md={md} onClose={onClose}><Text accessibilityRole="header" style={styles.title}>{title}</Text></DialogTitleRow>
        <Text style={styles.hint}>{hint}</Text>
      </View>}
      bodyStyle={styles.body} footerStyle={styles.footerBox} footer={footer}>
      <SheetScrollView style={styles.scroll} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false} accessibilityLabel={label}>
        {children}
      </SheetScrollView>
    </BottomSheet>
  );
}

export function PickCounter({ name, count, min = 0, full = false, onChange }: {
  name: string; count: number; min?: number; full?: boolean; onChange: (delta: 1 | -1) => void;
}) {
  const t = useT();
  return (
    <View style={styles.counter}>
      <RoundBtn large kind="dec" disabled={count <= min} onPress={() => onChange(-1)} label={`${t('Уменьшить количество')}: ${name}`} />
      <Text accessibilityLabel={`${name}: ${count}`} accessibilityLiveRegion="polite" numberOfLines={1} style={styles.count}>{count}</Text>
      <RoundBtn large kind="inc" disabled={full} onPress={() => onChange(1)} label={`${t('Увеличить количество')}: ${name}`} />
    </View>
  );
}

/**
 * PWA PickRow, a line to pick: a size or an addition. Until it is picked there is only its name and price, and a tap
 * picks it; then it shows its counter, or a tick when it is taken only once. Its height stays the same, so lines do not jump.
 */
export function PickRow({ name, photo, price, detail, note, count, once = false, full = false, disabled = false, plain = false, onChange }: {
  name: string;
  photo?: string | null;
  price?: string;
  /** Under the name of a picked line: its price or sum. */
  detail?: React.ReactNode;
  note?: React.ReactNode;
  count: number;
  once?: boolean;
  full?: boolean;
  disabled?: boolean;
  /** A line of a list instead of a card. */
  plain?: boolean;
  onChange: (delta: 1 | -1) => void;
}) {
  const picked = count > 0;
  const counter = picked && !once;
  const off = disabled || (counter && full);
  return (
    <View style={!plain && [styles.card, picked && styles.cardPicked]}>
      <View style={[styles.line, plain ? styles.linePlain : styles.lineCard, disabled && styles.off]}>
        <FastPressable accessibilityRole="button" accessibilityState={{ selected: picked, disabled: off }} disabled={off}
          onPress={() => onChange(once && picked ? -1 : 1)} style={[styles.hit, !plain && styles.hitCard]}>
          {photo ? <Image source={{ uri: photo }} resizeMode="cover" style={styles.photo} /> : null}
          <View style={styles.text}>
            <Text style={[styles.name, (picked || !plain) && styles.nameStrong]}>{name}</Text>
            {(counter && detail) || note ? <Text style={styles.second}>
              {counter ? detail : null}{counter && detail && note ? '  ' : null}{note}
            </Text> : null}
          </View>
          {price && !counter ? <Text style={plain ? styles.pricePlain : styles.price}>{price}</Text> : null}
          {once && picked ? <View style={styles.tick}><PwaIcon name="check" size={14} heavy color={colors.white} /></View> : null}
        </FastPressable>
        {counter ? <View style={styles.counterBox}><PickCounter name={name} count={count} full={full} onChange={onChange} /></View> : null}
      </View>
    </View>
  );
}

/** «Нет в наличии» under the name of a line. */
export function PickOutOfStock() {
  return <Text style={styles.outOfStock} translate>Нет в наличии</Text>;
}

export function PickTotal({ value }: { value: number }) {
  return (
    <View style={styles.total}>
      <Text style={styles.totalLabel} translate>Итого</Text>
      <NumberTicker value={value} style={styles.totalValue} />
    </View>
  );
}

export function PickFooter({ start, label, disabled, onConfirm }: { start?: React.ReactNode; label: string; disabled: boolean; onConfirm: () => void }) {
  return (
    <View style={styles.footer}>
      {start}
      <Button title={label} fontWeight="600" lines={1} disabled={disabled} onPress={onConfirm} style={styles.confirm} />
    </View>
  );
}

const styles = StyleSheet.create({
  // px-4 pb-2 right under the h-7 handle; md:pt-4 where the handle is hidden.
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  headerDialog: { paddingTop: spacing.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  titleBox: { flex: 1, minWidth: 0 },
  close: { padding: 4, borderRadius: radius.sm },
  title: { fontSize: fontSize.xl, fontWeight: '600', color: colors.textPrimary },
  hint: { marginTop: spacing.sm, fontSize: fontSize.base, fontWeight: '500', color: colors.textSecondary },
  body: { paddingVertical: 0 },
  scroll: { flexShrink: 1, minHeight: 0 },
  // PickList: space-y-2 px-4 pb-3 pt-1.
  list: { gap: spacing.sm, paddingTop: 4, paddingBottom: spacing.md },
  counter: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  count: { width: 40, textAlign: 'center', fontSize: 19, fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.textPrimary },
  card: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  cardPicked: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  line: { flexDirection: 'row', alignItems: 'center' },
  lineCard: { minHeight: 66, paddingRight: 14 },
  linePlain: { minHeight: 52 },
  off: { opacity: 0.5 },
  hit: { flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 6 },
  hitCard: { paddingLeft: 14 },
  photo: { width: 40, height: 40, flexShrink: 0, borderRadius: radius.sm },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: fontSize.md, lineHeight: 20, color: colors.textPrimary },
  nameStrong: { fontWeight: '500' },
  second: { marginTop: 2, fontSize: 13, lineHeight: 16, color: colors.textMuted },
  outOfStock: { fontWeight: '500', color: colors.red500 },
  price: { flexShrink: 0, fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },
  pricePlain: { flexShrink: 0, fontSize: fontSize.base, color: colors.textPrimary },
  tick: { width: 24, height: 24, flexShrink: 0, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  counterBox: { paddingLeft: spacing.sm },
  total: { minWidth: 88, flexShrink: 0 },
  totalLabel: { marginBottom: 4, fontSize: 13, lineHeight: 16, color: colors.textMuted },
  totalValue: { fontSize: fontSize.xl, fontWeight: '600', color: colors.textPrimary },
  // border-t px-4 pt-3, 1rem and the safe area below.
  footerBox: { paddingBottom: spacing.lg },
  footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  confirm: { flex: 1, minWidth: 0, borderRadius: radius.sm, paddingHorizontal: spacing.md },
});
