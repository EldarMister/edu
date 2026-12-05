import { View } from '@/components/themed';
import React from 'react';
import { Image, StyleSheet, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { colors, fontSize, radius, spacing } from '@/theme';
import { useT } from '@/lib/i18n';
import { beep } from '@/lib/sound';

/**
 * Порт PWA InsufficientPermissionsModal: «Недостаточно прав». Для блюда (itemName)
 * дополнительно можно отправить администратору заявку на отмену с причиной.
 */
export function InsufficientPermissionsSheet({
  visible, pending, onClose, onCall, itemName, onRequestCancellation, requestError,
}: {
  visible: boolean;
  pending: boolean;
  onClose: () => void;
  onCall: () => void;
  itemName?: string;
  onRequestCancellation?: (reason: string) => void;
  requestError?: string;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const illustrationWidth = Math.min(300, width - 48);
  const [reason, setReason] = React.useState('');
  const trimmed = reason.trim();

  React.useEffect(() => {
    if (!visible) return;
    setReason('');
    const playback = new AbortController();
    void beep('administratorPrompt', playback.signal);
    return () => playback.abort();
  }, [visible, itemName]);

  return (
    <BottomSheet modal={512} visible={visible} onClose={onClose} hideHeader footer={<View style={[styles.actions, { marginTop: 0 }]}>
          {onRequestCancellation ? <>
            <Text style={styles.fieldLabel} translate>Причина отмены</Text>
            <TextInput value={reason} onChangeText={setReason} maxLength={160} editable={!pending}
              accessibilityLabel="Причина отмены" style={styles.input} />
            {requestError ? <Text accessibilityRole="alert" style={styles.error}>{requestError}</Text> : null}
            <FastPressable disabled={pending || trimmed.length < 2} onPress={() => onRequestCancellation(trimmed)}
              style={[styles.button, styles.primaryButton, (pending || trimmed.length < 2) && styles.disabled]}>
              <Text style={[styles.buttonText, styles.primaryButtonText]} translate>Отправить заявку на отмену</Text>
            </FastPressable>
          </> : null}
          <FastPressable disabled={pending} onPress={onCall}
            style={[styles.button, onRequestCancellation ? styles.plainButton : styles.primaryButton, pending && styles.disabled]}>
            <Text style={[styles.buttonText, onRequestCancellation ? styles.plainButtonText : styles.primaryButtonText]} translate>
              {pending && !onRequestCancellation ? 'Отправляем вызов…' : 'Позвать администратора'}
            </Text>
          </FastPressable>
          <FastPressable disabled={pending} onPress={onClose} style={[styles.button, styles.secondaryButton, pending && styles.disabled]}>
            <Text style={[styles.buttonText, styles.secondaryButtonText]} translate>Понятно</Text>
          </FastPressable>
        </View>}>
      <SheetScrollView style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Image source={require('../../../assets/insufficient-permissions.png')} style={[styles.illustration, { width: illustrationWidth, height: illustrationWidth * 517 / 738 }]} resizeMode="contain" />
        <Text style={styles.title} translate>Недостаточно прав</Text>
        <Text style={styles.text}>
          {itemName ? `${t('Отмену блюда подтверждает администратор')} · ${itemName}`
            : t('У вас недостаточно прав для отмены заказа. Пожалуйста, позовите администратора.')}
        </Text>
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', paddingHorizontal: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.sm },
  actions: { gap: spacing.md, marginTop: 28, width: '100%' },
  illustration: { alignSelf: 'center' },
  title: { textAlign: 'center', fontSize: 28, fontWeight: '700', letterSpacing: -0.7, color: colors.textPrimary, marginTop: spacing.sm },
  text: { textAlign: 'center', fontSize: 17, lineHeight: 28, color: colors.textSecondary, marginTop: spacing.md },
  fieldLabel: { fontSize: fontSize.sm, color: colors.textSecondary, marginBottom: -6 },
  input: {
    minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: spacing.md, fontSize: fontSize.base, color: colors.textPrimary,
  },
  error: { fontSize: fontSize.sm, color: colors.danger },
  button: { minHeight: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.md },
  buttonText: { fontSize: 16, fontWeight: '600' },
  primaryButton: { backgroundColor: colors.primary },
  primaryButtonText: { color: colors.white },
  plainButton: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  plainButtonText: { color: colors.textPrimary },
  secondaryButton: { borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.white },
  secondaryButtonText: { color: colors.primary },
  disabled: { opacity: 0.5 },
});
