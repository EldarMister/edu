import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PwaScreen } from '@/pwa/PwaScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      <PwaScreen />
    </SafeAreaProvider>
  );
}
