import React, { type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { ConnectionStatus } from '@/components/ConnectionStatus';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { colors, spacing } from '@/theme';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';

/** Native document page: Android Back and the visible Back button share the dirty guard. */
export function WarehouseWorkspace({ title, onClose, onShow, footer, headerActions, pending = false, form = false, children }: {
  title: string; onClose: () => void; onShow?: () => void; footer?: ReactNode; headerActions?: ReactNode; pending?: boolean;
  /** A plain form is white as in the PWA (.poster-workspace); documents keep the grey page under their panels. */
  form?: boolean; children?: ReactNode;
}) {
  useRadioOverlayBlocker(true);
  // PWA workspace header: on phones the page's tools take their own row under the title.
  const phone = useWindowDimensions().width < 640;
  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} onShow={onShow}>
    <SafeAreaView style={[styles.page, form && styles.form]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <FastPressable accessibilityRole="button" accessibilityLabel="Назад" onPress={onClose} style={styles.back}>
          <PwaIcon name="chevronLeft" size={22} color={colors.primary} />
        </FastPressable>
        <Text accessibilityRole="header" numberOfLines={2} style={styles.title} translate>{title}</Text>
        {phone ? null : headerActions}
        <ConnectionStatus />
        {phone && headerActions ? <View style={styles.actions}>{headerActions}</View> : null}
      </View>
      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.body}>{pending ? <AdminLoadingSkeleton layout="form" /> : children}</View>
        {footer && !pending ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  form: { backgroundColor: colors.card },
  body: { flex: 1, minHeight: 0 },
  actions: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.sm },
  header: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', paddingHorizontal: spacing.md, columnGap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card },
  back: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  footer: { padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
});
