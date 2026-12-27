import { View } from '@/components/themed';
import React from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, fontSize, radius, spacing } from '@/theme';
import { useReceiptPrint } from '@/store/receiptPrint';
import { displayOrderNumber, money, orderItemDisplayName } from '@/utils/format';
import { beep } from '@/lib/sound';
import { waiterNotificationSoundEnabled } from '@/services/waiterVoiceSettings';
import { usePublicSettings } from '@/services/api/settings';

/** Automatic printing usually takes a few seconds: a request older than this has not been printed by itself. */
const AUTO_PRINT_PATIENCE_MS = 25_000;

/** «Печать чека» of the waiter: the request goes to the till, which prints it at once or shows it to the cashier. */
export function ReceiptPrintSheet() {
  const { request, receipt, status, sheetOpen, closeSheet, dismiss } = useReceiptPrint();
  const open = !!request && sheetOpen;
  const lastRequest = React.useRef(request);
  if (request) lastRequest.current = request;
  const renderedRequest = request ?? lastRequest.current;
  const isPrelim = renderedRequest?.type === 'preliminary';
  const title = isPrelim ? 'Печать счёта' : 'Печать чека';
  const lastAcceptedSoundRequestId = React.useRef<string | null>(null);

  const primaryClose = () => {
    if (status === 'pending') closeSheet();
    else dismiss();
  };

  React.useEffect(() => {
    if (!open || status !== 'printed' || !request) return;
    if (lastAcceptedSoundRequestId.current === request.id) return;
    lastAcceptedSoundRequestId.current = request.id;
    if (waiterNotificationSoundEnabled()) void beep('accept');
  }, [open, request, status]);

  const md = useWindowDimensions().width >= 768;
  if (!renderedRequest) return null;

  return (
    <BottomSheet
      visible={open}
      onClose={primaryClose}
      closeActions={[closeSheet, dismiss]}
      sheet
      contentKey={status}
      // PWA: edge to edge below md, a centred md:max-w-md dialog from 768.
      modal={md ? 448 : undefined}
      till
      dialogFrom={768}
      // Below md the status sheet stays edge to edge (no 600–767 side margins).
      panelStyle={md ? undefined : { width: '100%' }}
      animationPreset="receipt"
      bodyStyle={{ paddingTop: 0, paddingBottom: 16 }}
      footerStyle={{ borderTopWidth: 0, paddingTop: 4, paddingBottom: 16 }}
      headerContent={<View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 }}><View style={styles.printHeader}><Text style={styles.printTitle} translate>{title}</Text><FastPressable onPress={primaryClose} hitSlop={12} style={styles.printClose} accessibilityLabel="Закрыть"><PwaIcon name="close" size={22} color={colors.textLight} strokeWidth={2} /></FastPressable></View></View>}
      maxHeight={md ? undefined : '80%'}
      footer={
        <View>
          {status === 'pending' ? (
            <Button title="Продолжить работу" variant="secondary" onPress={closeSheet} fontWeight="600" />
          ) : status === 'printed' ? (
            <Button title="Готово" onPress={dismiss} fontWeight="600" />
          ) : (
            <Button title="Продолжить работу" variant="secondary" onPress={dismiss} fontWeight="600" />
          )}
        </View>
      }
    >
      <SheetScrollView showsVerticalScrollIndicator={false}>
      {status === 'pending' ? (
        <WaitingState key={renderedRequest.id} isPrelim={isPrelim} />
      ) : status === 'printed' ? (
        <PrintedState isPrelim={isPrelim} />
      ) : (
        <RejectedState isPrelim={isPrelim} />
      )}
      {status === 'pending' && receipt ? <ReceiptCard /> : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

function WaitingState({ isPrelim }: { isPrelim: boolean }) {
  const automatic = !!usePublicSettings().data?.receiptPrintRegister;
  // The till that prints by itself has not done it: it is off, or its printer is.
  const [late, setLate] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setLate(true), AUTO_PRINT_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.centerState}>
      <PrinterAnimation />
      <Text style={styles.waitText} translate>
        {!automatic ? (isPrelim ? 'Заявка на кассе. Кассир напечатает счёт' : 'Заявка на кассе. Кассир напечатает чек')
          : late ? 'Касса пока не напечатала. Заявку видит кассир'
            : isPrelim ? 'Печатаем счёт на кассе' : 'Печатаем чек на кассе'}
      </Text>
    </View>
  );
}

function PrintedState({ isPrelim }: { isPrelim: boolean }) {
  return (
    <View style={styles.finalState}>
      <AnimatedCheck color={colors.success} backgroundColor={colors.successSoft} icon="check" />
      <Text style={styles.finalTitle} translate>{isPrelim ? 'Ваш счёт распечатан' : 'Ваш чек распечатан'}</Text>
      <Text style={styles.finalText} translate>{isPrelim ? 'Заберите счёт' : 'Заберите чек'}</Text>
    </View>
  );
}

function RejectedState({ isPrelim }: { isPrelim: boolean }) {
  return (
    <View style={styles.finalState}>
      <AnimatedCheck color={colors.danger} backgroundColor={colors.dangerSoft} icon="close" />
      <Text style={styles.finalTitle} translate>{isPrelim ? 'Печать счёта отклонена' : 'Печать чека отклонена'}</Text>
      <Text style={styles.finalText} translate>Касса отклонила заявку</Text>
    </View>
  );
}

function AnimatedCheck({
  color,
  backgroundColor,
  icon,
}: {
  color: string;
  backgroundColor: string;
  icon: 'check' | 'close';
}) {
  const progress = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 450,
      easing: Easing.bezier(0.16, 1, 0.3, 1),
      useNativeDriver: true,
    }).start();
  }, [progress]);

  return (
    <Animated.View
      style={[
        styles.resultIcon,
        {
          backgroundColor,
          opacity: progress,
          transform: [
            {
              scale: progress.interpolate({
                inputRange: [0, 0.6, 1],
                outputRange: [0.4, 1.12, 1],
              }),
            },
          ],
        },
      ]}
    >
      <PwaIcon name={icon} size={42} color={color} strokeWidth={2.5} />
    </Animated.View>
  );
}

function PrinterAnimation() {
  const feed = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(feed, {
        toValue: 1,
        duration: 1800,
        easing: Easing.bezier(0.4, 0, 0.2, 1),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [feed]);

  const translateY = feed.interpolate({ inputRange: [0, 1], outputRange: [-22, 14] });
  const opacity = feed.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] });

  return (
    <View style={styles.printerWrap}>
      <View style={styles.printerTopPaper} />
      <Animated.View style={[styles.receiptPaper, { opacity, transform: [{ translateY }] }]}>
        <View style={styles.receiptLineStub} />
        <View style={[styles.receiptLineStub, { width: '66%' }]} />
        <View style={[styles.receiptLineStub, { width: '84%' }]} />
      </Animated.View>
      <View style={styles.printerBody}>
        <View style={styles.printerSlot} />
        <View style={styles.printerLed} />
      </View>
    </View>
  );
}

function ReceiptCard() {
  const receipt = useReceiptPrint((state) => state.receipt);
  if (!receipt) return null;
  return (
    <View style={styles.receiptCard}>
      <View style={styles.receiptHead}>
        <Text style={styles.receiptOrder}>{displayOrderNumber(receipt.orderNumber)}</Text>
        <Text style={styles.receiptTable} translate>{receipt.source === 'pickup' ? 'Самовывоз' : receipt.source === 'delivery' ? 'Доставка' : 'Стол ' + receipt.tableNumber}</Text>
      </View>
      <View style={styles.receiptItems}>
        {receipt.items.map((item, index) => (
          <View key={`${item.dishNameSnapshot}-${index}`} style={styles.receiptItem}>
            <Text style={styles.receiptItemName} numberOfLines={1}>
              {orderItemDisplayName(item)} <Text style={styles.receiptQty}>×{item.quantity}</Text>
            </Text>
            <Text style={styles.receiptItemPrice}>{money(item.finalPrice)}</Text>
          </View>
        ))}
      </View>
      {/* PWA ReceiptPrintSheet: обслуживание → доставка → упаковка → округление → итого. */}
      {Number(receipt.serviceChargeAmount) > 0 ? (
        <View style={styles.receiptRow}>
          <Text style={styles.receiptRowLabel} translate>Обслуживание</Text>
          <Text style={styles.receiptRowValue}>{money(receipt.serviceChargeAmount)}</Text>
        </View>
      ) : null}
      {Number(receipt.deliveryFee) > 0 && <View style={styles.receiptRow}>
        <Text style={styles.receiptRowValue} translate>Доставка</Text><Text style={styles.receiptRowValue}>{money(receipt.deliveryFee ?? 0)}</Text>
      </View>}
      {receipt.packagingCharges?.map((line, index) => <View key={`${line.ingredientId ?? line.name}-${index}`} style={styles.receiptRow}>
        <Text style={styles.receiptRowValue}><Text translate>Упаковка</Text>: {line.name} × {Number(line.quantity)}</Text><Text style={styles.receiptRowValue}>{money(line.amount)}</Text>
      </View>)}
      {Number(receipt.roundingAmount) > 0 ? (
        <View style={styles.receiptRow}>
          <Text style={styles.receiptRowLabel} translate>Округление</Text>
          <Text style={styles.receiptRowValue}>−{money(receipt.roundingAmount ?? 0)}</Text>
        </View>
      ) : null}
      <View style={styles.receiptTotal}>
        <Text style={styles.receiptTotalLabel} translate>Итого</Text>
        <Text style={styles.receiptTotalValue}>{money(receipt.finalAmount)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  printHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  printTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  printClose: {
    width: 32,
    height: 32,
    marginRight: -4,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerState: { alignItems: 'center', paddingTop: spacing.sm },
  waitText: {
    marginTop: spacing.sm,
    maxWidth: 280,
    textAlign: 'center',
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  finalState: { alignItems: 'center', paddingVertical: spacing.lg },
  resultIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finalTitle: { marginTop: spacing.lg, fontSize: fontSize.xl, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  finalText: { marginTop: 4, fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center' },
  printerWrap: { width: 112, height: 104, marginTop: 4 },
  printerTopPaper: {
    position: 'absolute',
    top: 0,
    left: 32,
    width: 48,
    height: 12,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  receiptPaper: {
    position: 'absolute',
    top: 42,
    left: 26,
    width: 60,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: colors.border,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    backgroundColor: colors.white,
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 8,
    gap: 5,
  },
  receiptLineStub: { height: 3, width: '100%', borderRadius: 2, backgroundColor: colors.slate300 },
  printerBody: {
    position: 'absolute',
    zIndex: 1,
    top: 12,
    left: 8,
    width: 96,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.slate100,
  },
  printerSlot: {
    position: 'absolute',
    bottom: 6,
    left: 16,
    width: 64,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.slate300,
  },
  printerLed: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  receiptCard: {
    marginTop: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  receiptHead: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  receiptOrder: { fontSize: fontSize.sm, fontWeight: '700', color: colors.textPrimary },
  receiptTable: { fontSize: fontSize.sm, color: colors.textMuted },
  receiptItems: { gap: 4, marginTop: spacing.sm },
  receiptItem: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  receiptItemName: { flex: 1, fontSize: fontSize.sm, color: colors.textSecondary },
  receiptQty: { color: colors.textLight },
  receiptItemPrice: { fontSize: fontSize.sm, color: colors.textPrimary },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
    marginTop: spacing.sm,
  },
  receiptRowLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  receiptRowValue: { fontSize: fontSize.sm, color: colors.textPrimary },
  receiptTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
    marginTop: spacing.sm,
  },
  receiptTotalLabel: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
  receiptTotalValue: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
});
