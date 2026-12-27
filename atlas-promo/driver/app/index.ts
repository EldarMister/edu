import './signin';
import { onStatusBar, pushFix, setNetwork } from '../../app/bridge';
import { film, me, startBackend } from './backend';
import { loadAsync } from '../../app/shims/fonts';
import ionicons from 'atlas:ionicons-font';
import { pressBack } from '../../app/shims/react-native';

async function start() {
  const city = await (await fetch('city.json')).json();
  startBackend(city, (window as unknown as { __SETUP?: object }).__SETUP ?? {});
  await loadAsync({ ionicons });
  onStatusBar(style => { document.documentElement.dataset.bar = style; });
  // Спутники сообщают место раз в секунду, как в телефоне.
  const fix = () => { const at = me(); if (at) pushFix({ ...at, accuracy: 5, altitude: 540, headingAccuracy: at.heading == null ? null : 5, timestamp: Date.now() }); };
  fix(); setInterval(fix, 1000);
  await import('atlas-app');
  Object.assign(window, { atlasFilm: Object.assign(film, { back: pressBack, setNetwork }) });
}
void start();
