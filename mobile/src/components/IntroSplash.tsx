import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SplashHold } from '@/features/splash/SplashHold';

/**
 * While fonts and the saved session load. The launch animation (features/splash) is drawn over it and waits;
 * plain white like the native launch screen, so nothing flashes if it shows for a moment.
 */
export function IntroSplash() {
  return (
    <View style={styles.root}>
      <SplashHold />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
});
