// Телефонная часть, которой в браузере нет (рация, файлы, фоновые службы): вызов есть, но ничего не делает.
export const quiet = (name: string): any => new Proxy(function () {} as any, {
  get: (t, k) => k === 'then' ? undefined : k === Symbol.toPrimitive ? () => name : k === 'prototype' ? t.prototype : typeof k === 'symbol' ? undefined : quiet(String(k)),
  apply: () => /^(request|get)\w*Permissions/.test(name) ? Promise.resolve({ granted: true, status: 'granted', canAskAgain: true }) : /Async$/.test(name) ? Promise.resolve(undefined) : /^add\w*Listener$|^on$/.test(name) ? { remove() {} } : undefined,
  construct: () => quiet(name),
});
