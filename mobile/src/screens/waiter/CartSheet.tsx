import { View } from '@/components/themed';
import React from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import { tabletContentWidth } from '@/lib/layout';
import { Text, TextInput } from '@/components/typography';
import { useIsFocused } from '@react-navigation/native';
import { Button, RoundBtn } from '@/components/ui';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { NumberTicker } from '@/components/NumberTicker';
import { ModifierSummary } from '@/components/ModifierSummary';
import { colors, fontSize, radius, spacing } from '@/theme';
import { canIncreaseCartLine, cartLineKey, cartLineName, cartTotals, linePrice, useCart } from '@/store/cart';
import { tableLabel } from '@/utils/floorPlan';
import { useActiveOrders } from '@/services/api/waiter';
import { displayOrderNumber } from '@/utils/format';
import { money } from '@/utils/format';
import { useT } from '@/lib/i18n';
import { setChanged } from '@/utils/set';
import type { CartLine } from '@/types';
import { ModifierPickerSheet } from './ModifierPickerSheet';
import { AddGuestButton, GuestCartBar, lineGuestNumber, RemoveGuestSheet, type PhoneGuests } from './GuestParts';

/** Корзина как нижний лист поверх меню — повторяет PWA CartSheet. */
export function CartSheet({
  visible,
  onClose,
  onSubmit,
  submitting,
  submitLabel,
  delivery = false,
  typeControl,
  roundTotal = false,
  embedded = false,
  guests,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitting: boolean;
  submitLabel: string;
  delivery?: boolean;
  typeControl?: React.ReactNode;
  roundTotal?: boolean;
  embedded?: boolean;
  /** Гостевая система: блюда корзины по гостям (PWA GuestCartLines). */
  guests?: PhoneGuests;
}) {
  const t = useT();
  const panelPadding = useWindowDimensions().width >= tabletContentWidth ? 12 : 8;
  const focused = useIsFocused();
  const {
    lines,
    tableId,
    tableNumber,
    tableName,
    hallName,
    activeOrderId,
    editingOrderId,
    editingOrderNumber,
    comment,
    commentOpen,
    setQuantity,
    setLineModifiers,
    setTakeaway,
    setAllTakeaway,
    setOrderComment,
    setCommentOpen,
    clear,
  } =
    useCart();
  // PWA CartPanel «Добавление в №N» names the order the lines are added to.
  const activeOrders = useActiveOrders();
  const activeOrderNumber = activeOrders.data?.find((order) => order.id === activeOrderId)?.orderNumber ?? '';
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const [modifierTarget, setModifierTarget] = React.useState<{
    line: CartLine;
    tableId: string | null;
    activeOrderId: string | null;
    editingOrderId: string | null;
  } | null>(null);
  React.useEffect(() => setModifierTarget(null), [focused, visible, tableId, activeOrderId, editingOrderId]);
  const hasLines = lines.length > 0;
  const clearDisabled = submitting || lines.some((line) => line.editAllowed === false || line.cancelAllowed === false);
  const allTakeaway = hasLines && lines.every((l) => l.takeaway);
  const totals = cartTotals(lines, roundTotal);
  const [removingGuest, setRemovingGuest] = React.useState<number | null>(null);
  // The sheet closes by itself once its last dish is taken away (minus, a guest removed); an empty cart opened on
  // purpose (a delivery to start) stays open.
  const hadLines = React.useRef(hasLines);
  React.useEffect(() => {
    const emptied = hadLines.current && !hasLines;
    hadLines.current = hasLines;
    if (emptied && visible && !embedded) {
      setRemovingGuest(null);
      onClose();
    }
  }, [embedded, hasLines, onClose, visible]);
  // Guests with nothing new are left out, except the one the menu adds to now.
  const shownGuests = guests ? guests.list.filter((number) => number === guests.current || lines.some((line) => lineGuestNumber(line) === number)) : [];

  const footer = (
    <View style={[styles.footerContent, embedded && styles.panelFooter]}>
      {hasLines && commentOpen ? (
        <TextInput
          value={comment}
          editable={!submitting}
          onChangeText={setOrderComment}
          placeholder="Комментарий к заказу"
          placeholderTextColor={colors.textLight}
          style={styles.commentInput}
          autoFocus
        />
      ) : null}
      {/* PWA: one bordered block (space-y-1 border-t pt-3); the rounding row is text-sm muted. */}
      <View style={[styles.totals, embedded && styles.panelTotals]}>
        {totals.rounding > 0 ? (
          <View style={styles.totalRow}>
            <Text style={styles.roundingText} translate>Округление</Text>
            <Text style={styles.roundingText}>−{money(totals.rounding)}</Text>
          </View>
        ) : null}
        <View style={[styles.totalRow, embedded && styles.panelTotalRow]}>
          <Text style={styles.totalLabel} translate>Итого</Text>
          <NumberTicker value={totals.total} style={embedded ? styles.panelTotalValue : styles.totalValue} digitHeight={22} />
        </View>
      </View>
      <Button
        title={submitLabel}
        fontWeight="600"
        onPress={onSubmit}
        loading={submitting}
        disabled={!hasLines}
        style={embedded ? styles.panelSubmitButton : styles.submitButton}
      />
      {hasLines ? (
        <View style={styles.actionsRow}>
          <FastPressable disabled={clearDisabled} onPress={() => { clear(); onClose(); }} style={[styles.clearBtn, clearDisabled && { opacity: 0.4 }]}>
            <Text style={styles.clearText} translate>Очистить</Text>
          </FastPressable>
          <FastPressable disabled={submitting} onPress={() => setCommentOpen(!commentOpen)} style={styles.clearBtn}>
            <Text style={[styles.clearText, commentOpen && styles.commentToggleActive]} translate>
              {commentOpen ? 'Скрыть комментарий' : 'Комментарий'}
            </Text>
          </FastPressable>
        </View>
      ) : null}
    </View>
  );

  // PWA CartPanel (tablet): title with the «Стол · Зал» line on the left, controls capped at 60% on the right.
  const panelHeader = <View style={styles.panelHeader}>
    <View style={styles.panelTitleBlock}>
      <Text style={styles.panelTitle}>{editingOrderId ? `${t('Редактирование')} ${displayOrderNumber(editingOrderNumber ?? '')}`
        : activeOrderId ? `${t('Добавление в')} ${displayOrderNumber(activeOrderNumber)}` : t('Новый заказ')}</Text>
      {!delivery && tableId ? <Text style={styles.panelSubtitle} numberOfLines={1}>
        {tableLabel({ name: tableName, number: tableNumber ?? 0 }, t('Стол'))}{hallName ? ` · ${hallName}` : ''}
      </Text> : null}
    </View>
    <View style={styles.panelControls}>
      {typeControl}
      {hasLines && !delivery ? (
        <View style={styles.takeawayRow}>
          <Text style={styles.takeawayLabel} translate>С собой</Text>
          <TakeawaySwitch on={allTakeaway} disabled={submitting} onChange={setAllTakeaway} />
        </View>
      ) : null}
    </View>
  </View>;

  const header = embedded ? panelHeader : <View style={styles.header}>
    <View style={styles.headRow}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={1} translate>{typeControl ? 'Новый заказ' : 'Корзина'}</Text>
      </View>
      <View style={styles.headActions}>
        {typeControl}
        {hasLines && !delivery ? (
          <View style={styles.takeawayRow}>
            <Text style={styles.takeawayLabel} translate>С собой</Text>
            <TakeawaySwitch on={allTakeaway} disabled={submitting} onChange={setAllTakeaway} />
          </View>
        ) : null}
      </View>
    </View>
  </View>;

  /** One cart line; the guest system draws the lines guest by guest, so the index into the cart travels with it. */
  const renderLine = (l: CartLine, i: number, divided: boolean) => {
    const key = cartLineKey(l);
    const isSet = !!l.set;
    const open = !!expanded[key];
    const configurable = l.dish.hasModifiers || l.dish.allowIngredientExclusions || !!l.modifierSelections?.length || !!l.excludedIngredientIds?.length;
    const configurationLocked = submitting || l.editAllowed === false || l.cancelAllowed === false;
    const openModifiers = () => setModifierTarget({ line: l, tableId, activeOrderId, editingOrderId });
    // PWA be112f5: в узкой колонке название переносится на 2 строки, а не исчезает.
    const name = <Text style={styles.lineName} numberOfLines={2}>{cartLineName(l)}</Text>;
    return (
    <View
      key={key}
      style={[styles.line, divided && styles.lineBorder]}
    >
      <View style={styles.lineMain}>
      <View style={{ flex: 1, minWidth: 120 }}>
        {/* PWA CartItems: the name of a set opens its composition, of a configurable dish its modifier picker. */}
        {isSet || configurable ? (
          <FastPressable accessibilityRole="button" disabled={!isSet && configurationLocked}
            accessibilityState={isSet ? { expanded: open } : { disabled: configurationLocked }}
            onPress={() => isSet ? setExpanded((current) => ({ ...current, [key]: !open })) : openModifiers()}>
            {name}
            {l.set ? (
              <Text style={styles.lineSub}>
                {setChanged(l) ? t('Состав изменён') : `${l.set.components.length} ${t('блюд')}`}
                <Text style={styles.setToggle}>{open ? ' ▴' : ' ▾'}</Text>
              </Text>
            ) : null}
          </FastPressable>
        ) : name}
        {isSet && configurable ? (
          <FastPressable accessibilityRole="button" disabled={configurationLocked} onPress={openModifiers} style={styles.configure}>
            <Text style={styles.configureText} translate>Добавки и состав</Text>
          </FastPressable>
        ) : null}
        {l.repeatUnavailable ? <Text style={styles.lineSub} translate>Для новых порций выберите доступные добавки и состав.</Text> : null}
        <ModifierSummary details={l} />
        {l.takeaway && !delivery ? (
          <FastPressable disabled={submitting || l.editAllowed === false} onPress={() => setTakeaway(i, false)} style={styles.takeawayChip} hitSlop={6}
            accessibilityRole="button" accessibilityLabel={t('Снять «с собой»')}>
            <PwaIcon name="bag" size={12} color={colors.textSecondary} strokeWidth={2} />
            <Text style={styles.takeawayChipText} translate>С собой</Text>
          </FastPressable>
        ) : null}
      </View>
      <View style={styles.stepper}>
        <RoundBtn kind="dec" disabled={submitting || l.editAllowed === false || l.cancelAllowed === false} onPress={() => setQuantity(i, l.quantity - 1)} />
        <Text style={styles.qty}>{l.quantity}</Text>
        <RoundBtn kind="inc" disabled={submitting || !canIncreaseCartLine(l)} onPress={() => setQuantity(i, l.quantity + 1)} />
      </View>
      <View style={[styles.linePrice, embedded && styles.panelLinePrice]}>
        <NumberTicker value={linePrice(l)} style={styles.linePriceText} digitHeight={21} />
      </View>
      </View>
      {l.restrictionReason ? <Text style={{ marginTop: 4, fontSize: 12, color: '#B45309' }} translate>{l.restrictionReason}</Text> : null}
      {isSet && open ? (
        <View style={styles.setComponents}>
          {l.set!.components.map((component) => (
            <Text key={component.componentId} style={styles.setComponentText} numberOfLines={1}>
              {component.action === 'removed' ? (
                <Text style={styles.removedComponent}>{component.originalName}</Text>
              ) : component.action === 'replaced' ? (
                <><Text style={styles.removedComponent}>{component.originalName}</Text><Text style={styles.setToggle}> → {component.finalName}</Text></>
              ) : component.originalName}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
    );
  };

  const body = (<>
      <SheetScrollView style={embedded ? styles.embeddedLines : styles.lines} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {!hasLines ? (
          <View style={styles.emptyBox}>
            <Text style={styles.empty} translate>{!embedded ? 'Корзина пуста'
              : tableId || delivery ? 'Выберите блюда из меню, чтобы добавить в заказ' : 'Выберите стол, чтобы открыть заказ'}</Text>
          </View>
        ) : (
          guests ? <>
            {shownGuests.map((number) => {
              const own = lines.map((line, index) => ({ line, index })).filter(({ line }) => lineGuestNumber(line) === number);
              return <View key={number}>
                <GuestCartBar guests={guests} number={number} sum={own.reduce((sum, { line }) => sum + linePrice(line), 0)}
                  disabled={submitting} onRemove={setRemovingGuest} />
                {own.length ? own.map(({ line, index }, position) => renderLine(line, index, position > 0))
                  : <Text style={styles.guestEmpty} translate>Выберите блюда в меню — они будут записаны на этого гостя</Text>}
              </View>;
            })}
            <AddGuestButton guests={guests} disabled={submitting} />
          </> : lines.map((l, i) => renderLine(l, i, i > 0))
        )}
      </SheetScrollView>
      {guests ? <RemoveGuestSheet guests={guests} guest={removingGuest} lines={lines} onClose={() => setRemovingGuest(null)} /> : null}
      <ModifierPickerSheet editing onClose={() => setModifierTarget(null)}
        line={visible && focused && modifierTarget && modifierTarget.tableId === tableId && modifierTarget.activeOrderId === activeOrderId &&
          modifierTarget.editingOrderId === editingOrderId ? modifierTarget.line : null}
        onConfirm={(modifiers, variant) => {
          if (!modifierTarget) return;
          const current = useCart.getState();
          if (current.tableId === modifierTarget.tableId && current.activeOrderId === modifierTarget.activeOrderId &&
            current.editingOrderId === modifierTarget.editingOrderId) setLineModifiers(cartLineKey(modifierTarget.line), modifiers, variant);
          setModifierTarget(null);
        }} />
  </>);

  // PWA Panel: p-2 on tablets, xl:p-3 (12) from 1280 px, the same for all three terminal panels.
  if (embedded) return <View style={[styles.embedded, { padding: panelPadding }]}>
    {header}
    {body}
    {footer}
  </View>;

  return (
    <BottomSheet visible={visible && focused} onClose={() => { setModifierTarget(null); onClose(); }}
      inline sheet animationPreset="cart" footer={footer} footerStyle={styles.footer}
      bodyStyle={{ paddingVertical: 0 }} maxHeight="78%" headerContent={header}>
      {body}
    </BottomSheet>
  );
}

function TakeawaySwitch({ on, onChange, disabled = false }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const progress = React.useRef(new Animated.Value(on ? 1 : 0)).current;

  React.useEffect(() => {
    Animated.timing(progress, {
      toValue: on ? 1 : 0,
      duration: 180,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: true,
    }).start();
  }, [on, progress]);

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [2, 18] });
  return (
    <FastPressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => onChange(!on)}
      style={styles.switchPress}
      hitSlop={8}
    >
      <View style={[styles.switchTrack, { backgroundColor: on ? colors.primary : colors.slate300 }]}>
        <Animated.View style={[styles.switchThumb, { transform: [{ translateX }] }]} />
      </View>
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  // PWA CartItems: mt-1 text-xs text-primary.
  configure: { marginTop: 4, alignSelf: 'flex-start' },
  configureText: { fontSize: 12, fontWeight: '400', color: colors.primary },
  // PWA CartSheet: px-4 pb-2 right under the h-7 handle.
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.slate300, marginBottom: 10 },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  panelHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8,
    borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 12 },
  panelTitleBlock: { flexShrink: 1, minWidth: 0 },
  panelTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  panelSubtitle: { marginTop: 2, fontSize: 14, color: colors.textMuted },
  panelControls: { maxWidth: '60%', flexShrink: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  takeawayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  takeawayLabel: { fontSize: 14, color: colors.textSecondary },
  guestEmpty: { paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: fontSize.sm, color: colors.textMuted },
  emptyBox: {
    paddingVertical: 48,
  },
  empty: { textAlign: 'center', color: colors.textMuted, fontSize: fontSize.sm },
  line: { paddingVertical: spacing.sm },
  lineMain: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, rowGap: 4 },
  lineBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  lineName: { fontSize: fontSize.base, lineHeight: 20, color: colors.textPrimary },
  lineSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  setToggle: { color: colors.primary },
  removedComponent: { color: colors.textLight, textDecorationLine: 'line-through' },
  lines: { flexShrink: 1, minHeight: 0 },
  embedded: { flex: 1, minHeight: 0 },
  embeddedLines: { flex: 1, minHeight: 0 },
  footer: { borderTopWidth: 0, paddingTop: spacing.md },
  footerContent: { gap: 0 },
  takeawayChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    backgroundColor: colors.white,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  takeawayChipText: { fontSize: 11, color: colors.textSecondary, lineHeight: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: 'auto' },
  qty: { width: 20, textAlign: 'center', fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  linePrice: { width: 68, alignItems: 'flex-end' },
  panelLinePrice: { width: 88 },
  linePriceText: { fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  setComponents: { width: '100%', gap: 2, paddingLeft: 4, marginTop: 6 },
  setComponentText: { fontSize: 13, color: colors.textSecondary },
  submitButton: { borderRadius: radius.sm, marginTop: spacing.md },
  // CartPanel: border-t pt-3 above the comment; totals space-y-1 with the total row pt-1, text-xl; btn-lg mt-3.
  panelFooter: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  panelTotals: { borderTopWidth: 0, paddingTop: 0 },
  panelTotalRow: { paddingTop: 4 },
  panelTotalValue: { fontSize: fontSize.xl, fontWeight: '600', color: colors.textPrimary },
  panelSubmitButton: { marginTop: spacing.md },
  commentInput: {
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    fontSize: 14,
    color: colors.textPrimary,
  },
  totals: { gap: 4, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  roundingText: { fontSize: 14, color: colors.textMuted },
  totalLabel: { fontSize: fontSize.base, color: colors.textSecondary, fontWeight: '500' },
  totalValue: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  actionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  clearBtn: { height: 36, alignItems: 'center', justifyContent: 'center' },
  clearText: { color: colors.primary, fontSize: 14, fontWeight: '500' },
  commentToggleActive: { color: colors.textSecondary },
  switchPress: {
    width: 36,
    height: 20,
  },
  switchTrack: {
    width: 36,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
  },
  switchThumb: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.white,
  },
});
