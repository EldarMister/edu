import React, { useEffect, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import Svg, { Image, Rect } from 'react-native-svg';
import { setPictureFlattener } from './menuImage';

type Job = { uri: string; width: number; height: number; background: string; done: (png: string | null) => void };
const TIMEOUT = 5_000;

/**
 * The PWA fills the canvas before it draws a transparent logo (lib/image.ts `background`); JPEG has no transparency and the
 * image manipulator cannot fill, so the picture is drawn over the colour by this unseen Svg. A page that picks logos mounts it.
 */
export function PictureFlattener() {
  const svg = useRef<Svg>(null);
  const [job, setJob] = useState<Job | null>(null);

  useEffect(() => {
    let current: Job | null = null;
    const remove = setPictureFlattener((uri, width, height, background) => new Promise((resolve) => {
      current?.done(null);
      const timer = setTimeout(() => next.done(null), TIMEOUT);
      const next: Job = {
        uri, width, height, background,
        done: (png) => {
          clearTimeout(timer);
          if (current === next) { current = null; setJob(null); }
          resolve(png);
        },
      };
      current = next;
      setJob(next);
    }));
    return () => { remove(); current?.done(null); };
  }, []);

  if (!job) return null;
  const { uri, width, height, background, done } = job;
  const ratio = PixelRatio.get();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.stage}>
      <Svg ref={svg} width={width / ratio} height={height / ratio} viewBox={`0 0 ${width} ${height}`}>
        <Rect width={width} height={height} fill={background} />
        <Image key={uri} href={{ uri }} width={width} height={height} preserveAspectRatio="none"
          onLoad={() => svg.current?.toDataURL((png) => done(png || null), { width, height })} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  // Not `opacity: 0`: Android does not draw such a view, and the picture is loaded when it is drawn.
  stage: { position: 'absolute', left: 0, top: 0, opacity: 0.01, zIndex: -1 },
});
