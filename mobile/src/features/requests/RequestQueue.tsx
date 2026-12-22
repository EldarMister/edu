import React, { type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { colors, radius, spacing } from '@/theme';

/** PWA request queues (refunds and dish cancellations): one white block with a divided list of requests. */
export function RequestQueue({ pending, error, onRetry, empty, isEmpty, children }: {
  pending: boolean;
  error?: string;
  onRetry: () => void;
  empty: string;
  isEmpty: boolean;
  children: ReactNode;
}) {
  return <SheetScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <View style={styles.block}>
      {pending ? <Loading /> : null}
      {error ? <View style={styles.failed}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Button title="Повторить" size="md" variant="secondary" onPress={onRetry} />
      </View> : null}
      {isEmpty ? <Text style={styles.empty} translate>{empty}</Text> : null}
      {children}
    </View>
  </SheetScrollView>;
}

export function RequestQueueRow({ first, title, note, reason, onReview }: {
  first: boolean; title: ReactNode; note: ReactNode; reason: string; onReview: () => void;
}) {
  return <View style={[styles.row, !first && styles.rowBorder]}>
    <View style={styles.text}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.note}>{note}</Text>
      <Text style={styles.reason}>{reason}</Text>
    </View>
    <Button title="Рассмотреть заявку" size="md" onPress={onReview} />
  </View>;
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg },
  block: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.card },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  text: { flexShrink: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  note: { fontSize: 14, color: colors.textMuted },
  reason: { fontSize: 14, color: colors.textPrimary },
  empty: { paddingVertical: 24, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  failed: { alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.sm },
  error: { fontSize: 14, color: colors.danger },
});
