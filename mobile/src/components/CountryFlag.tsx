import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

// The 40 rays of the Kyrgyz sun as one star outline (centre 25,15 on a 50×30 flag).
const SUN_RAYS = (() => {
  const points: string[] = [];
  for (let i = 0; i < 80; i++) {
    const radius = i % 2 === 0 ? 9.6 : 6.4;
    const angle = (Math.PI * i) / 40 - Math.PI / 2;
    points.push(`${(25 + radius * Math.cos(angle)).toFixed(2)},${(15 + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return `M${points.join('L')}Z`;
})();

/** The flag of a login country, drawn (no emoji: their look depends on the phone). 3:2 with rounded corners. */
export function CountryFlag({ country, width = 24 }: { country: 'KG' | 'RU'; width?: number }) {
  const height = Math.round((width * 2) / 3);
  return (
    <View style={[styles.frame, { width, height, borderRadius: Math.max(2, width / 8) }]}>
      <Svg width="100%" height="100%" viewBox="0 0 50 30" preserveAspectRatio="xMidYMid slice">
        {country === 'KG' ? (
          <>
            <Rect width="50" height="30" fill="#E8112D" />
            <Path d={SUN_RAYS} fill="#FFEF00" />
            <Circle cx="25" cy="15" r="5.6" fill="#FFEF00" />
            <Circle cx="25" cy="15" r="4.2" fill="none" stroke="#E8112D" strokeWidth="0.9" />
            <Path d="M21.4 13.2c2.4-1 4.8-1 7.2 0M21.4 16.8c2.4 1 4.8 1 7.2 0M23.2 11.4v7.2M26.8 11.4v7.2"
              fill="none" stroke="#E8112D" strokeWidth="0.8" />
          </>
        ) : (
          <>
            <Rect width="50" height="10" fill="#FFFFFF" />
            <Rect y="10" width="50" height="10" fill="#0039A6" />
            <Rect y="20" width="50" height="10" fill="#D52B1E" />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0, 0, 0, 0.14)' },
});
