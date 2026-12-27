// Вход выполнен заранее. Эти значения понимает только подставной сервер этой страницы.
export const WAITER = { id: 'w1', name: 'Айгерим', phone: '+996700000001', role: 'WAITER', positionId: 'p1', positionName: 'Официант' };
// Приложение держит под открытым экраном и прежние: искать нужно только то, что сейчас сверху.
const FIND = `(() => {
  // Браузер досылает «click» уже после касания: если под пальцем успел открыться другой слой, на телефоне такого нажатия не бывает.
  let from; document.addEventListener('pointerdown', (e) => { from = e.target; }, true); document.addEventListener('click', (e) => { if (e.isTrusted && from && e.target !== from && !e.target.contains(from) && !from.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  const top = (e) => { const b = e.getBoundingClientRect(); if (!(b.width > 0 && b.height > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth)) return false;
    const x = Math.min(Math.max((b.left + b.right) / 2, 1), innerWidth - 1), y = Math.min(Math.max((b.top + b.bottom) / 2, 1), innerHeight - 1), h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h) || h.contains(e)); };
  const pick = (sel, text) => [...document.querySelectorAll(sel)].filter((e) => { const s = (e.getAttribute('aria-label') || e.placeholder || e.textContent).trim(); return text == null || (text.startsWith('=') ? s === text.slice(1) : text.startsWith('~') ? s.includes(text.slice(1)) : s.startsWith(text)); }).filter(top);
  // Часть кнопок приложения не помечена как кнопки: тогда — нажимаемое место вокруг надписи.
  window.__find = (sel, text, last) => { const l = pick(sel, text); if (l.length) return last ? l[l.length - 1] : l[0]; if (sel !== '[role=button]') return undefined; const d = pick('div', text).map((e) => e.closest('[tabindex],button')).filter(Boolean); return last ? d[d.length - 1] : d[0]; };
  window.__texts = () => { const o = []; for (const e of document.querySelectorAll('[role],[aria-label],[data-testid],input,textarea')) if (top(e)) o.push((e.getAttribute('role') || e.tagName) + ': ' + (e.getAttribute('aria-label') || e.placeholder || e.textContent).slice(0, 60)); return o.join(' | '); };
})();`;
export function before({ out = false, first = false, ...setup } = {}) {
  const secure = out ? {} : { 'edu-pos-auth': JSON.stringify({ state: { user: WAITER, workspace: 'terminal', accessToken: 'film', refreshToken: 'film' }, version: 0 }) };
  return `${FIND}localStorage.clear();window.__SECURE=${JSON.stringify(secure)};window.__SETUP=${JSON.stringify(setup)};${first ? 'window.__FIRST=true;' : `localStorage.setItem('edu-pos-permission-onboarding',JSON.stringify({completedAt:'2026-12-01T00:00:00Z',outcomes:{}}));`}`;
}
