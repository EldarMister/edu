// Port of PWA features/admin/pages/qr/QrReviewsPage.tsx.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Toggle } from '@/components/ui';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { useDeleteQrReview, useQrAdminSettings, useQrReviews, useUpdateQrSettings, type QrReview } from '@/services/api/qrMenu';
import { QrEmpty, QrStars } from './qrUi';
import { useQrEditable, useQrNotify } from './useQrSettingsDraft';

const reviewDate = (value: string) =>
  new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** «Отзывы»: включить сбор отзывов на странице гостя и читать их здесь. */
export function QrReviewsPage() {
  const t = useT();
  const editable = useQrEditable();
  const settings = useQrAdminSettings();
  const update = useUpdateQrSettings();
  const reviews = useQrReviews();
  const remove = useDeleteQrReview();
  const notify = useQrNotify();
  const [pending, setPending] = useState<QrReview | null>(null);

  return (
    <SettingsGate query={settings}>
      {() => {
        const enabled = settings.data?.reviewsEnabled ?? false;
        const data = reviews.data;
        return (
          <ScrollView style={styles.page} contentContainerStyle={styles.content}>
            <View style={styles.collect}>
              <Toggle
                checked={enabled}
                disabled={!editable || update.isPending}
                accessibilityLabel="Собирать отзывы"
                onChange={(reviewsEnabled) => update.mutate({ reviewsEnabled }, { onError: notify.error })}
              />
              <View style={styles.collectText}>
                <Text style={styles.collectTitle} translate>Собирать отзывы</Text>
                <Text style={styles.muted} translate>
                  Гость может поставить оценку и написать отзыв со страницы меню. Отзывы видите только вы — они нигде не публикуются.
                </Text>
              </View>
            </View>

            {reviews.isPending ? null : !data || data.total === 0 ? (
              <QrEmpty title="Отзывов пока нет"
                text={enabled ? 'Они появятся здесь, как только гости начнут их оставлять.' : 'Включите сбор отзывов, чтобы гости могли их оставлять.'} />
            ) : (
              <>
                <View style={styles.summary}>
                  <View>
                    <Text style={styles.score}>{data.average.toFixed(1).replace('.', ',')}</Text>
                    <QrStars rating={data.average} size={18} />
                    <Text style={[styles.muted, styles.total]}>{`${t('Отзывов')}: ${data.total}`}</Text>
                  </View>
                  <View style={styles.bars}>
                    {[5, 4, 3, 2, 1].map((value) => {
                      const amount = data.counts[value - 1] ?? 0;
                      return (
                        <View key={value} style={styles.bar}>
                          <Text style={styles.barLabel}>{value}</Text>
                          <View style={styles.barTrack}><View style={[styles.barFill, { width: `${(amount / data.total) * 100}%` }]} /></View>
                          <Text style={styles.barCount}>{amount}</Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
                <View>
                  {data.items.map((review) => (
                    <View key={review.id} style={styles.review}>
                      <View style={styles.reviewHead}>
                        <QrStars rating={review.rating} />
                        <Text style={styles.author}>{review.authorName || t('Гость')}</Text>
                        {editable ? (
                          <FastPressable accessibilityRole="button" hitSlop={8} style={styles.delete} onPress={() => setPending(review)}>
                            <Text style={styles.deleteText} translate>Удалить</Text>
                          </FastPressable>
                        ) : null}
                      </View>
                      <Text style={styles.meta}>
                        {[review.tableNumber != null ? `${t('Стол')} ${review.tableNumber}` : null, reviewDate(review.createdAt)].filter(Boolean).join(' · ')}
                      </Text>
                      {review.text ? <Text style={styles.reviewText}>{review.text}</Text> : null}
                    </View>
                  ))}
                </View>
              </>
            )}

            <BottomSheet modal={448} visible={!!pending} onClose={() => setPending(null)} title={t('Удалить отзыв?')}>
              <Text style={styles.confirm} translate>Отзыв исчезнет из списка и перестанет учитываться в средней оценке. Вернуть его нельзя.</Text>
              <View style={styles.buttons}>
                <Button title="Отмена" variant="secondary" size="md" onPress={() => setPending(null)} style={styles.button} />
                <Button title="Удалить" variant="danger" size="md" disabled={remove.isPending} style={styles.button}
                  onPress={() => pending && remove.mutate(pending.id, { onError: notify.error, onSettled: () => setPending(null) })} />
              </View>
            </BottomSheet>
          </ScrollView>
        );
      }}
    </SettingsGate>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 32, gap: 20 },
  collect: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, maxWidth: 903 },
  collectText: { flex: 1, minWidth: 0 },
  collectTitle: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  muted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  total: { marginTop: 4 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 32, rowGap: 16, maxWidth: 903, paddingVertical: 16, paddingHorizontal: 18,
    borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  score: { color: colors.textPrimary, fontSize: 40, fontWeight: '600', lineHeight: 44 },
  bars: { flexGrow: 1, flexShrink: 1, flexBasis: 180, maxWidth: 360, gap: 4 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barLabel: { width: 14, color: colors.textMuted, fontSize: 13 },
  barTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.background, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3, backgroundColor: '#f5a524' },
  barCount: { width: 32, textAlign: 'right', color: colors.textMuted, fontSize: 13, fontVariant: ['tabular-nums'] },
  review: { maxWidth: 903, paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.border },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  author: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  meta: { marginTop: 2, color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  delete: { justifyContent: 'center' },
  deleteText: { color: colors.danger, fontSize: 14 },
  reviewText: { marginTop: 6, color: colors.textPrimary, fontSize: 14, lineHeight: 21 },
  confirm: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  buttons: { marginTop: 20, flexDirection: 'row', gap: 12 },
  button: { flex: 1 },
});
