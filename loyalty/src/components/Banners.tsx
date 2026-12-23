import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { makeStyles } from '@/settings';
import { layout } from '@/theme';

const TURN = 5000;

/** The banners a restaurant has put over its menu: turned by a finger, or by themselves while nobody touches them. */
export function Banners({ slides, width }: { slides: string[]; width: number }) {
  const styles = useStyles();
  const scroll = useRef<ScrollViewInstance>(null);
  const touched = useRef(0);
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = setTimeout(() => {
      if (Date.now() - touched.current >= TURN) scroll.current?.scrollTo({ x: ((page + 1) % slides.length) * width });
    }, TURN);
    return () => clearTimeout(timer);
  }, [page, slides.length, width]);
  return (
    <View style={styles.box} aria-hidden>
      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onTouchStart={() => { touched.current = Date.now(); }}
        onScroll={({ nativeEvent }) => setPage(Math.min(Math.max(Math.round(nativeEvent.contentOffset.x / width), 0), slides.length - 1))}
        style={styles.frame}
      >
        {slides.map((uri) => <Image key={uri} source={{ uri }} resizeMode="cover" resizeMethod="resize" style={{ width, height: (width * 9) / 16 }} />)}
      </ScrollView>
      {slides.length > 1 ? <View style={styles.dots}>{slides.map((uri, i) => <View key={uri} style={[styles.dot, i === page ? styles.on : null]} />)}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: { marginTop: 18, gap: 10 },
  frame: { borderRadius: layout.radius, overflow: 'hidden', backgroundColor: colors.card },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.drop },
  on: { width: 18, backgroundColor: colors.text },
}));
