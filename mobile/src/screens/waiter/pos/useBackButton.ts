import React from 'react';
import { BackHandler } from 'react-native';

/**
 * Android «Назад» does what the «Назад» tile of the till does. The one mounted last answers first, so a screen opened
 * over another closes before it. An answer of false leaves the button to the system.
 */
export function useBackButton(onBack: () => boolean | void, active = true) {
  const latest = React.useRef(onBack);
  latest.current = onBack;
  React.useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => latest.current() !== false);
    return () => subscription.remove();
  }, [active]);
}
