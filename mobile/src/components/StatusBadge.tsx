import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import type { Order, OrderStatus, TableStatus } from '@/types';
import { ORDER_STATUS, TABLE_STATUS, orderStationStatuses } from '@/theme/status';
import { colors, fontSize, radius, spacing } from '@/theme';
import { usePrepStations } from '@/services/api/prepStations';
import { refundStatusLabel } from '@/features/refunds/refundRules';

/** Бейдж статуса заказа — зеркало OrderBadge из PWA. */
export function OrderBadge({ status, source, size = 'md' }: { status: OrderStatus; source?: Order['source']; size?: BadgeSize }) {
  const meta = ORDER_STATUS[status];
  const deliveryStatus = source === 'delivery' && (['sent_to_kitchen', 'accepted_by_kitchen', 'cooking'].includes(status) ? 'Готовится'
    : status === 'ready' ? 'Готов' : status === 'picked_up' ? 'В пути' : status === 'served' ? 'Доставлен' : null);
  return (
    <View
      style={[
        styles.badge,
        BOX[size],
        { backgroundColor: meta.bg },
      ]}
    >
      <Text style={[styles.text, TEXT[size], { color: meta.fg }]} translate>
        {deliveryStatus || meta.label}
      </Text>
    </View>
  );
}

/** Станционные бейджи заказа — зеркало PWA OrderStatusBadges. */
export function OrderStatusBadges({
  order,
  size = 'md',
  align = 'end',
}: {
  order: Order;
  size?: BadgeSize;
  align?: 'start' | 'end';
}) {
  const { stations } = usePrepStations();
  const refundLabel = refundStatusLabel(order);
  if (refundLabel) {
    return (
      <View style={[styles.badge, BOX[size], { backgroundColor: colors.warningSoft }]}>
        <Text style={[styles.text, TEXT[size], { color: colors.warning }]} translate>{refundLabel}</Text>
      </View>
    );
  }
  const chips = orderStationStatuses(order, stations);
  if (chips.length === 0) return <OrderBadge status={order.status} source={order.source} size={size} />;

  return (
    <View style={[styles.badgesRow, align === 'start' && styles.badgesRowStart]}>
      {chips.map((chip) => (
        <View
          key={chip.station}
          style={[
            styles.badge,
            BOX[size],
            { backgroundColor: chip.bg },
          ]}
        >
          <Text style={[styles.text, TEXT[size], { color: chip.fg }]} translate>
            {chip.stationLabel}: {chip.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Бейдж статуса стола. */
export function TableBadge({ status }: { status: TableStatus }) {
  const meta = TABLE_STATUS[status];
  return (
    <View style={[styles.badge, styles.md, { backgroundColor: meta.bg }]}>
      <Text style={[styles.text, styles.textMd, { color: meta.fg }]} translate>{meta.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.xs, maxWidth: 220 },
  badgesRowStart: { justifyContent: 'flex-start', maxWidth: '100%' },
  badge: { alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  sm: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  md: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
  text: { fontWeight: '500' },
  textSm: { fontSize: 11 },
  textMd: { fontSize: fontSize.xs },
  // PWA orders-redesign.css .order-status-cell span: radius 7, padding 5/9, 11/600, line height 1.35.
  table: { borderRadius: 7, paddingHorizontal: 9, paddingVertical: 5 },
  textTable: { fontSize: 11, fontWeight: '600', lineHeight: 15 },
});

type BadgeSize = 'sm' | 'md' | 'table';
const BOX = { sm: styles.sm, md: styles.md, table: styles.table };
const TEXT = { sm: styles.textSm, md: styles.textMd, table: styles.textTable };
