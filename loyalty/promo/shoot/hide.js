// Служебные надписи демо-режима. Правится только открытая для съёмки страница, код приложения остаётся как есть.
(() => {
  const fix = () => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.nodeValue;
      // Без демо-данных приложение само пишет здесь «ordo +».
      if (s === 'Демо-данные' || s === 'Демо маалымат') n.nodeValue = 'ordo +';
      else if (/^ · (Адрес уточняется)$/.test(s)) n.nodeValue = '';
      else if (s === 'Адрес уточняется') n.parentElement.style.display = 'none';
      else if (s === 'Пробная покупка' || s === 'Сынамык сатып алуу') { const b = n.parentElement.closest('[role=button]'); if (b) b.parentElement.style.display = 'none'; }
      else if (s === 'Фискальный чек') { let e = n.parentElement; while (e && !/Номер чека/.test(e.textContent)) e = e.parentElement; if (e) e.style.display = 'none'; }
    }
  };
  const start = () => { new MutationObserver(fix).observe(document.documentElement, { subtree: true, childList: true, characterData: true }); fix(); };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
})();
