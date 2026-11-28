export function installShell(origin: string, nonce: string) {
  return `
    (() => {
      if (window !== window.top || location.origin !== ${JSON.stringify(origin)} || window.__EDU_POS_NATIVE__ ||
          typeof window.ReactNativeWebView?.postMessage !== 'function') return;
      const send = (message) => window.ReactNativeWebView.postMessage(JSON.stringify({
        nonce: ${JSON.stringify(nonce)},
        message
      }));
      window.__EDU_POS_POST_TO_NATIVE__ = send;
      window.__EDU_POS_NATIVE__ = true;
      send({ type: 'EDU_WEB_DOCUMENT' });

      const syncHistory = () => send({
        type: 'EDU_WEB_HISTORY',
        canGoBack: typeof history.state?.idx === 'number' && history.state.idx > 0
      });
      for (const method of ['pushState', 'replaceState']) {
        const original = history[method];
        history[method] = function (...args) {
          const result = original.apply(this, args);
          syncHistory();
          return result;
        };
      }
      window.addEventListener('popstate', syncHistory);
      syncHistory();
      const syncTheme = () => send({
        type: 'EDU_WEB_THEME',
        dark: document.documentElement.dataset.theme === 'dark'
      });
      const watchTheme = () => {
        new MutationObserver(syncTheme).observe(document.documentElement, {
          attributes: true, attributeFilter: ['data-theme']
        });
        syncTheme();
      };
      if (document.documentElement) watchTheme();
      else document.addEventListener('DOMContentLoaded', watchTheme, { once: true });

      window.dispatchEvent(new Event('edu-pos-native-ready'));
    })();
    true;
  `;
}
