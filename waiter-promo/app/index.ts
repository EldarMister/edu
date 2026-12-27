import axios from 'axios';
import ionicons from 'edu:ionicons-font';
import { answer, film, startBackend } from './backend';
import { setNetwork } from './bridge';
import { loadAsync } from './shims/fonts';
import { pressBack } from './shims/react-native';

// Все запросы приложения отвечает подставной сервер этой страницы.
axios.defaults.adapter = answer as never;
async function start() {
  startBackend();
  await loadAsync({ ionicons });
  await import('edu-app');
  Object.assign(window, { eduFilm: Object.assign(film, { back: pressBack, setNetwork }) });
}
void start();
