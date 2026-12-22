// Port of PWA features/qr/ReviewsSheet.tsx.
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { sortReviews, useGuestReviews, type MenuSource, type ReviewSort } from '@/services/api/qr';
import { RATING_FORMS, REVIEW_FORMS } from './i18n';
import { IconCheck, IconChevron, IconStar } from './icons';
import { STAR } from './ReviewSheet';
import { useQr } from './theme';
import { AccentButton, Display, QrSheet, press } from './ui';

const SORTS: { id: ReviewSort; label: string }[] = [
  { id: 'default', label: 'По умолчанию' },
  { id: 'newest', label: 'Сначала новые' },
  { id: 'highest', label: 'Сначала хорошие' },
  { id: 'lowest', label: 'Сначала плохие' },
];

/**
 * Экран «Отзывы»: оценка заведения, число оценок и отзывы гостей с сортировкой. В онлайн-меню только просмотр;
 * в меню стола после заказа внизу есть «Оставить отзыв» (onLeave).
 */
export function ReviewsSheet({ open, source, summary, onClose, onDismiss, onLeave }: {
  open: boolean;
  source: MenuSource;
  /** Оценка из данных меню — показывается сразу, пока список загружается. */
  summary?: { average: number; ratings: number } | null;
  onClose: () => void;
  onDismiss?: () => void;
  onLeave?: () => void;
}) {
  const { t, c, counted, locale } = useQr();
  const query = useGuestReviews(source, open);
  const [sort, setSort] = React.useState<ReviewSort>('default');
  const [sortOpen, setSortOpen] = React.useState(false);
  const [topHeight, setTopHeight] = React.useState(0);
  React.useEffect(() => { if (!open) setSortOpen(false); }, [open]);

  const items = React.useMemo(() => sortReviews(query.data?.items ?? [], sort), [query.data, sort]);
  const average = query.data?.average ?? summary?.average ?? 0;
  const ratings = query.data?.ratings ?? summary?.ratings ?? 0;
  const date = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  };

  const top = <View onLayout={(event) => setTopHeight(event.nativeEvent.layout.height)}>
    <View style={[styles.summary, { backgroundColor: c.surface }]}>
      <Text style={[styles.average, { color: c.ink }]}>{ratings > 0 ? average.toFixed(1) : '—'}</Text>
      <Text style={[styles.counts, { color: c.muted }]}>{counted(ratings, RATING_FORMS)}{query.data ? ` · ${counted(items.length, REVIEW_FORMS)}` : ''}</Text>
    </View>
    <View style={[styles.titleRow, { backgroundColor: c.surface }]}>
      <Display size={26} line={32} spacing={-0.5}>{t('Отзывы')}</Display>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Сортировка отзывов')} accessibilityState={{ expanded: sortOpen }} hitSlop={5}
        onPress={() => setSortOpen((value) => !value)} style={press([styles.sort, { backgroundColor: c.pill }])}>
        <Text style={[styles.sortText, { color: c.ink }]}>{t(SORTS.find((item) => item.id === sort)!.label)}</Text>
        <View style={{ transform: [{ rotate: sortOpen ? '-90deg' : '90deg' }] }}><IconChevron size={14} color={c.ink} /></View>
      </FastPressable>
    </View>
  </View>;

  const overlay = sortOpen ? <View style={styles.overlay}>
    <FastPressable accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onPress={() => setSortOpen(false)} style={StyleSheet.absoluteFill} />
    <Animated.View entering={FadeIn.duration(140)} accessibilityRole="menu" style={[styles.menu, { top: topHeight - 4, backgroundColor: c.surface, borderColor: c.rule }]}>
      {SORTS.map((item, index) => <FastPressable key={item.id} accessibilityRole="menuitem" accessibilityState={{ selected: item.id === sort }}
        onPress={() => { setSort(item.id); setSortOpen(false); }} style={[styles.option, index > 0 && { borderTopWidth: 1, borderTopColor: c.rule }]}>
        <Text style={[styles.optionText, { color: c.ink }]}>{t(item.label)}</Text>
        {item.id === sort ? <IconCheck size={22} strokeWidth={2.2} color={c.ink} /> : null}
      </FastPressable>)}
    </Animated.View>
  </View> : null;

  const footer = onLeave ? <View style={[styles.footer, { backgroundColor: c.surface }]}><AccentButton title={t('Оставить отзыв')} onPress={onLeave} /></View> : null;
  const rule = { borderTopWidth: 1, borderTopColor: c.rule };

  return <QrSheet open={open} onClose={onClose} onDismiss={onDismiss} tall top={top} footer={footer} overlay={overlay}>
    <View style={[styles.list, { backgroundColor: c.surface }]}>
      {query.isLoading ? <ActivityIndicator color={c.muted} style={styles.loading} />
        : query.isError ? <View style={[styles.message, rule]}>
          <Text style={[styles.messageTitle, { color: c.ink }]}>{t('Не удалось загрузить отзывы')}</Text>
          <FastPressable accessibilityRole="button" onPress={() => void query.refetch()} style={press([styles.retry, { backgroundColor: c.pill }])}>
            <Text style={[styles.retryText, { color: c.ink }]}>{t('Повторить')}</Text>
          </FastPressable>
        </View>
          : items.length === 0 ? <View style={[styles.message, rule]}>
            <Text style={[styles.messageTitle, { color: c.ink }]}>{t('Отзывов пока нет')}</Text>
            <Text style={[styles.messageText, { color: c.muted }]}>{t('Здесь появятся отзывы гостей о заведении.')}</Text>
          </View>
            : items.map((review) => <View key={review.id} style={[styles.review, rule]}>
              <View style={styles.reviewHead}>
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={[styles.author, { color: c.ink }]}>{review.authorName || t('Гость')}</Text>
                  <Text style={[styles.date, { color: c.muted }]}>{date(review.createdAt)}</Text>
                </View>
                <View accessible accessibilityRole="image" accessibilityLabel={`${review.rating} ${t('из 5')}`} style={styles.stars}>
                  {[1, 2, 3, 4, 5].map((value) => <IconStar key={value} size={20} filled={value <= review.rating} color={value <= review.rating ? STAR : c.line} />)}
                </View>
              </View>
              <Text style={[styles.text, { color: c.ink }]}>{review.text}</Text>
            </View>)}
    </View>
  </QrSheet>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  summary: { alignItems: 'center', gap: 7, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, paddingTop: 31, paddingBottom: 24 },
  average: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
  counts: { fontSize: 12, lineHeight: 18 },
  titleRow: { marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 17 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 19, paddingHorizontal: 10, paddingVertical: 9 },
  sortText: { fontSize: 12, lineHeight: 17 },
  overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 30 },
  menu: { position: 'absolute', right: 12, width: 232, overflow: 'hidden', borderRadius: 24, borderWidth: 1, elevation: 8 },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  optionText: { flex: 1, fontSize: 14, lineHeight: 20 },
  list: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 32 },
  loading: { paddingVertical: 36 },
  message: { alignItems: 'center', gap: 10, paddingVertical: 36 },
  messageTitle: { fontSize: 18, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
  messageText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  retry: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 },
  retryText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  review: { paddingTop: 26, paddingBottom: 22 },
  reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  author: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  date: { marginTop: 1, fontSize: 12, lineHeight: 18 },
  stars: { flexDirection: 'row', gap: 2 },
  text: { marginTop: 8, fontSize: 15, lineHeight: 22 },
  footer: { paddingHorizontal: 12, paddingTop: 10 },
});
