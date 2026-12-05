import React from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { BRAND, E_BOX, E_PATH, REST_PATH, WORD } from '@/features/splash/brand';
import { useThemeMode } from '@/theme/runtime';

const WORD_RATIO = WORD.width / WORD.height;

/**
 * The edupos wordmark (assets/brand/edupos-wordmark-light.svg / -dark.svg, the PWA's BrandLogo): the blue e,
 * then "dupos" dark on the light theme and light on the dark one. Drawn from the outlines, no image.
 */
export function BrandLogo({ size = 'header', height }: { size?: 'header' | 'login'; height?: number }) {
  const mode = useThemeMode();
  const h = height ?? (size === 'login' ? 44 : 28);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="edupos" style={{ height: h, width: h * WORD_RATIO }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${WORD.width} ${WORD.height}`}>
        <Path d={E_PATH} transform={`translate(0, ${WORD.eTop})`} fill={BRAND.blue} fillRule="evenodd" />
        <Path d={REST_PATH} transform={`translate(${WORD.restX}, 0)`} fill={mode === 'dark' ? BRAND.light : BRAND.ink} fillRule="evenodd" />
      </Svg>
    </View>
  );
}

/** The edupos sign alone: the blue e (assets/brand/edupos-mark.svg), `size` dp tall. */
export function BrandMark({ size }: { size: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="edupos"
      style={{ height: size, width: size * E_BOX.width / E_BOX.height }}>
      <Svg width="100%" height="100%" viewBox={`${E_BOX.x} ${E_BOX.y} ${E_BOX.width} ${E_BOX.height}`}>
        <Path d={E_PATH} fill={BRAND.blue} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
