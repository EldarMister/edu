import './signin';
import { onStatusBar, pushFix, setNetwork } from './bridge';
import { film, startBackend } from './backend';
import { loadAsync } from './shims/fonts';
import ionicons from 'atlas:ionicons-font';
import { pressBack } from './shims/react-native';

async function start() {
  const city = await (await fetch('city.json')).json();
  startBackend(city);
  await loadAsync({ ionicons });
  onStatusBar(style => { document.documentElement.dataset.bar = style; });
  const here = (window as unknown as { __HERE?: { latitude: number; longitude: number } }).__HERE ?? city.origin;
  const fix = () => pushFix({ ...here, accuracy: 5, altitude: 540, speed: 0, heading: null, headingAccuracy: null, timestamp: Date.now() } as never);
  fix(); setInterval(fix, 1000);
  await import('atlas-app');
  Object.assign(window, { atlasFilm: Object.assign(film, { back: pressBack, setNetwork }) });
}
void start();
