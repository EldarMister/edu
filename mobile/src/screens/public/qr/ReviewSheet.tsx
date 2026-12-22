// Port of PWA features/qr/ReviewSheet.tsx.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import { useSendReview } from '@/services/api/qr';
import { IconStar } from './icons';
import { useQr } from './theme';
import { AccentButton, Display, DoneMark, GuestInput, QrSheet, press } from './ui';

export const STAR = '#ffbe12';

/** Шторка отзыва: оценка звёздами, текст и имя по желанию. Отзыв с текстом виден гостям на экране «Отзывы». */
export function ReviewSheet({ token, open, onClose }: { token: string; open: boolean; onClose: () => void }) {
  const { t, c } = useQr();
  const send = useSendReview(token);
  const [rating, setRating] = React.useState(0);
  const [text, setText] = React.useState('');
  const [name, setName] = React.useState('');
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Каждое открытие — чистая форма.
  React.useEffect(() => {
    if (!open) return;
    setRating(0);
    setText('');
    setName('');
    setDone(false);
    setError(null);
  }, [open]);

  const submit = async () => {
    setError(null);
    try {
      await send.mutateAsync({ rating, text: text.trim() || undefined, authorName: name.trim() || undefined });
      setDone(true);
    } catch (cause) {
      setError(apiError(cause));
    }
  };

  const footer = done ? null : <View style={[styles.footer, { backgroundColor: c.surface }]}>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <AccentButton title={t(send.isPending ? 'Отправляем…' : 'Отправить отзыв')} disabled={rating === 0 || send.isPending} onPress={() => void submit()} />
  </View>;

  return <QrSheet open={open} onClose={onClose} bottomInset={done ? 18 : 14} footer={footer}>
    {done ? <View style={[styles.done, { backgroundColor: c.surface }]}>
      <DoneMark />
      <Display size={26} line={32} spacing={-0.5} style={styles.doneTitle}>{t('Спасибо за отзыв!')}</Display>
      <Text style={[styles.doneText, { color: c.muted }]}>{t('Мы обязательно его прочитаем.')}</Text>
      <AccentButton title={t('Готово')} onPress={onClose} style={styles.doneButton} />
    </View> : <>
      {/* Верхняя карточка — оценка, как сводка рейтинга в панели отзывов. */}
      <View style={[styles.rating, { backgroundColor: c.surface }]}>
        <Text style={[styles.value, { color: c.ink }]}>{rating === 0 ? '—' : `${rating}.0`}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('Поставьте оценку')} style={styles.stars}>
          {[1, 2, 3, 4, 5].map((value) => <FastPressable key={value} accessibilityRole="radio" accessibilityState={{ checked: rating === value }} accessibilityLabel={String(value)}
            onPress={() => setRating(value)} style={press(styles.star)}>
            <IconStar size={36} filled={value <= rating} color={value <= rating ? STAR : c.line} />
          </FastPressable>)}
        </View>
        <Text style={[styles.note, { color: c.muted }]}>{t(rating === 0 ? 'Поставьте оценку' : 'Ваша оценка')}</Text>
      </View>
      <View style={[styles.form, { backgroundColor: c.surface }]}>
        <Display size={26} line={32} spacing={-0.5} style={styles.title}>{t('Как вам у нас?')}</Display>
        <GuestInput multiline textAlignVertical="top" maxLength={1000} value={text} onChangeText={setText}
          placeholder={t('Расскажите, что понравилось или что стоит улучшить')} style={[styles.field, styles.area, { backgroundColor: c.soft }]} />
        <GuestInput maxLength={60} value={name} onChangeText={setName} placeholder={t('Ваше имя (необязательно)')} autoComplete="given-name"
          style={[styles.field, styles.name, { backgroundColor: c.soft }]} />
        <Text style={[styles.note, styles.visible, { color: c.muted }]}>{t('Отзыв увидят другие гости.')}</Text>
      </View>
    </>}
  </QrSheet>;
}

const styles = StyleSheet.create({
  done: { alignItems: 'center', paddingHorizontal: 28, paddingTop: 48 },
  doneTitle: { marginTop: 16, textAlign: 'center' },
  doneText: { marginTop: 4, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  doneButton: { marginTop: 24, width: '100%' },
  rating: { alignItems: 'center', gap: 7, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, paddingTop: 31, paddingBottom: 24 },
  value: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
  stars: { flexDirection: 'row', gap: 2 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: 12, lineHeight: 18 },
  form: { marginTop: 6, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingBottom: 16 },
  title: { paddingTop: 18, paddingBottom: 17 },
  field: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 13 },
  area: { height: 114, lineHeight: 22 },
  name: { marginTop: 8, minHeight: 48 },
  visible: { marginTop: 12 },
  footer: { paddingHorizontal: 12, paddingTop: 10 },
  error: { marginBottom: 8, fontSize: 13, lineHeight: 19, textAlign: 'center', color: '#c74747' },
});
