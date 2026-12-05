/**
 * Page entry: a small bootstrap that starts the launch animation before the app bundle arrives.
 * The app (main.tsx) loads in parallel with the animation and tells it when the first screen is ready.
 */
import { startSplash } from '@/features/splash/splash';

const splash = startSplash();

import('./main').catch((error: unknown) => {
  console.error('EDU POS failed to load', error);
  showLoadError();
  splash.fail();
});

/** Without the app bundle there are no app styles either, so this screen styles itself. */
function showLoadError() {
  const root = document.getElementById('root');
  if (!root) return;
  const screen = document.createElement('main');
  screen.setAttribute('role', 'alert');
  screen.style.cssText = 'min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;'
    + 'padding:24px;background:#fff;color:#081532;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center';
  const title = document.createElement('h1');
  title.style.cssText = 'margin:0;font-size:20px;font-weight:600';
  title.textContent = 'Не удалось загрузить EDU POS';
  const text = document.createElement('p');
  text.style.cssText = 'margin:0;color:#525f76';
  text.textContent = 'Проверьте подключение к интернету и загрузите приложение ещё раз.';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.style.cssText = 'margin-top:8px;min-height:44px;padding:10px 20px;border:0;border-radius:12px;background:#005bff;color:#fff;font:inherit;font-weight:600;cursor:pointer';
  retry.textContent = 'Повторить загрузку';
  retry.addEventListener('click', () => window.location.reload());
  screen.append(title, text, retry);
  root.replaceChildren(screen);
}
