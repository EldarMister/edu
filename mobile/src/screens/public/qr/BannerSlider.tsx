// Port of PWA features/qr/BannerSlider.tsx.
import React from 'react';
import { AppState, Image, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { resolveApiImage } from '@/screens/admin/menuImage';
import { useQr } from './theme';

const AUTO_MS = 5000;

/** Слайдер баннеров сверху меню: листается свайпом, сам переключается раз в 5 секунд. */
export function BannerSlider({ slides, width }: { slides: { id: string; imageUrl: string }[]; width: number }) {
  const { c } = useQr();
  const scroller = React.useRef<ScrollViewInstance>(null);
  const [page, setPage] = React.useState(0);
  const pageRef = React.useRef(0);
  const touchedAt = React.useRef(0);
  const identity = slides.map((slide) => slide.id).join(':');
  const show = React.useCallback((index: number) => {
    pageRef.current = index;
    setPage(index);
  }, []);
  React.useEffect(() => {
    show(0);
    scroller.current?.scrollTo({ x: 0, animated: false });
  }, [identity, show, width]);
  React.useEffect(() => {
    if (slides.length < 2) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || Date.now() - touchedAt.current < AUTO_MS) return;
      const next = (pageRef.current + 1) % slides.length;
      show(next);
      scroller.current?.scrollTo({ x: next * width, animated: true });
    }, AUTO_MS);
    return () => clearInterval(timer);
  }, [identity, show, slides.length, width]);
  return <View style={[styles.frame, { width, backgroundColor: c.soft }]}>
    <ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onTouchStart={() => { touchedAt.current = Date.now(); }}
      onMomentumScrollEnd={(event) => show(Math.min(slides.length - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / width))))}>
      {slides.map((slide) => <Image key={slide.id} source={{ uri: resolveApiImage(slide.imageUrl) ?? undefined }} resizeMode="cover" resizeMethod="resize"
        style={{ width, height: Math.round(width * 9 / 16) }} />)}
    </ScrollView>
    {slides.length > 1 ? <View style={styles.dots}>
      {slides.map((slide, index) => <FastPressable key={slide.id} accessibilityRole="button" accessibilityLabel={`${index + 1} / ${slides.length}`}
        accessibilityState={{ selected: page === index }} hitSlop={{ top: 8, bottom: 8, left: 3, right: 3 }}
        onPress={() => { touchedAt.current = Date.now(); show(index); scroller.current?.scrollTo({ x: index * width, animated: true }); }}
        style={[styles.dot, page === index ? { width: 20, backgroundColor: c.accent } : styles.dotOff]} />)}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: 23 },
  dots: { position: 'absolute', bottom: 6, alignSelf: 'center', minHeight: 26, flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.75)', paddingHorizontal: 11 },
  dot: { height: 7, borderRadius: 4 },
  dotOff: { width: 7, backgroundColor: '#c8cbcf' },
});
