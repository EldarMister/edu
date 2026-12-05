/*
 * Deterministic lifecycle checks with a small fake DOM and clock.
 * These checks do not replace real Chrome/Safari visual and PWA testing.
 * Run: node tests/test-splash.cjs
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

class Clock {
  now = 0; next = 1; jobs = new Map();
  add(fn, ms, frame = false) {
    const id = this.next++;
    this.jobs.set(id, { at: this.now + Math.max(0, Number(ms) || 0), fn, frame });
    return id;
  }
  clear = id => this.jobs.delete(id);
  advance(ms) {
    const end = this.now + ms;
    for (let count = 0; count < 10000; count++) {
      const due = [...this.jobs].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) { this.now = end; return; }
      const [id, job] = due;
      this.jobs.delete(id); this.now = job.at;
      job.fn(job.frame ? this.now : undefined);
    }
    throw new Error('Fake clock exceeded its loop limit');
  }
}

class Events {
  events = new Map();
  addEventListener(type, fn) {
    if (!this.events.has(type)) this.events.set(type, new Set());
    this.events.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.events.get(type)?.delete(fn); }
  dispatchEvent(event) { for (const fn of [...(this.events.get(event.type) || [])]) fn.call(this, event); }
}

const camel = name => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
class Element extends Events {
  constructor(tag, doc) {
    super(); this.tagName = tag.toUpperCase(); this.ownerDocument = doc;
    this.children = []; this.parentNode = null; this.attributes = new Map(); this.dataset = {};
    this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } };
    this.className = ''; this.textContent = ''; this.inert = false; this.hidden = false;
    this.complete = true; this.naturalWidth = 100; this.naturalHeight = 100;
    this.classList = {
      add: (...names) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...names])].join(' '); },
      remove: (...names) => { this.className = this.className.split(/\s+/).filter(n => !names.includes(n)).join(' '); },
      contains: name => this.className.split(/\s+/).includes(name),
      toggle: (name, force) => { const next = force ?? !this.classList.contains(name); this.classList[next ? 'add' : 'remove'](name); return next; }
    };
  }
  append(...nodes) { for (const node of nodes) { if (typeof node === 'string') { this.textContent += node; continue; } node.remove?.(); node.parentNode = this; this.children.push(node); } }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) { for (const child of this.children) child.parentNode = null; this.children = []; this.append(...nodes); }
  removeChild(node) { const i = this.children.indexOf(node); if (i >= 0) this.children.splice(i, 1); node.parentNode = null; return node; }
  remove() { this.parentNode?.removeChild(this); }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  get isConnected() { return this.ownerDocument.documentElement.contains(this); }
  get inert() { return this.attributes.has('inert'); }
  set inert(value) { if (value) this.attributes.set('inert', ''); else this.attributes.delete('inert'); }
  setAttribute(name, value) {
    value = String(value); this.attributes.set(name, value);
    if (name === 'class') this.className = value;
    if (name === 'id') this.id = value;
    if (name.startsWith('data-')) this.dataset[camel(name.slice(5))] = value;
  }
  getAttribute(name) { return name === 'class' ? this.className : this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); if (name.startsWith('data-')) delete this.dataset[camel(name.slice(5))]; }
  matches(selector) {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    const attr = selector.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
    if (attr) {
      const actual = attr[1].startsWith('data-') ? this.dataset[camel(attr[1].slice(5))] : this.getAttribute(attr[1]);
      return attr[2] === undefined ? actual !== undefined && actual !== null : actual === attr[2];
    }
    return this.tagName.toLowerCase() === selector;
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  focus() { this.ownerDocument.activeElement = this; }
  click() { this.dispatchEvent({ type: 'click', target: this, preventDefault() {} }); }
  decode() { return this.ownerDocument.imageDecode(this); }
  set innerHTML(html) {
    this.replaceChildren(); const stack = [this];
    for (const token of html.match(/<[^>]+>|[^<]+/g) || []) {
      if (token.startsWith('</')) { stack.pop(); continue; }
      if (!token.startsWith('<')) { stack.at(-1).textContent += token; continue; }
      const tag = token.match(/^<([a-z0-9-]+)/i)?.[1]; if (!tag) continue;
      const el = this.ownerDocument.createElement(tag);
      for (const match of token.matchAll(/([a-z0-9_-]+)=(?:"([^"]*)"|'([^']*)')/gi)) el.setAttribute(match[1], match[2] ?? match[3]);
      stack.at(-1).append(el);
      if (!/^(img|input|br|hr|meta|link)$/i.test(tag) && !token.endsWith('/>')) stack.push(el);
    }
  }
}

function environment({ reduced = false, images = 'ok' } = {}) {
  const clock = new Clock(); const media = new Events(); media.matches = reduced;
  const doc = new Events(); doc.nodeType = 9; doc.baseURI = 'https://edu-pos.test/';
  const pendingImages = [];
  doc.imageDecode = image => {
    if (images === 'error') { image.naturalWidth = 0; return Promise.reject(new Error('fixture image failure')); }
    if (images === 'pending') return new Promise(resolve => pendingImages.push(resolve));
    return Promise.resolve();
  };
  doc.createElement = tag => new Element(tag, doc);
  doc.documentElement = doc.createElement('html'); doc.body = doc.createElement('body'); doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.documentElement.querySelector(selector);
  const win = new Events(); win.document = doc; win.HTMLElement = Element; win.Element = Element;
  win.performance = { now: () => clock.now };
  win.setTimeout = (fn, ms) => clock.add(fn, ms); win.clearTimeout = clock.clear;
  win.requestAnimationFrame = fn => clock.add(fn, 16, true); win.cancelAnimationFrame = clock.clear;
  win.matchMedia = () => media;
  win.location = { reload() { win.reloads++; } }; win.reloads = 0;
  doc.defaultView = win;
  const app = doc.createElement('main'); doc.body.append(app);
  return {
    clock, media, doc, win, app,
    resolveImages() { for (const resolve of pendingImages.splice(0)) resolve(); },
    root() { return doc.body.querySelector('[data-edu-splash]'); },
    reduced(value) { media.matches = value; media.dispatchEvent({ type: 'change', matches: value }); },
    install() {
      global.window = win; global.document = doc; global.HTMLElement = Element;
      global.requestAnimationFrame = win.requestAnimationFrame; global.cancelAnimationFrame = win.cancelAnimationFrame;
      global.setTimeout = win.setTimeout; global.clearTimeout = win.clearTimeout;
      Object.defineProperty(global, 'performance', { configurable: true, value: win.performance });
    }
  };
}

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const passed = [];
const savedGlobals = new Map(['window', 'document', 'HTMLElement', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'performance'].map(k => [k, Object.getOwnPropertyDescriptor(global, k)]));
function restoreGlobals() { for (const [key, descriptor] of savedGlobals) descriptor ? Object.defineProperty(global, key, descriptor) : delete global[key]; }

(async () => {
  const file = path.join(__dirname, '..', 'src', 'features', 'splash', 'edu-splash.js');
  const source = fs.readFileSync(file, 'utf8');
  delete global.window; delete global.document;
  const { mountEduSplash } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  assert.equal(typeof mountEduSplash, 'function'); passed.push('SSR-safe module import');

  const setup = (settings, options = {}) => {
    const env = environment(settings); env.install();
    const controller = mountEduSplash({ container: env.doc.body, appContainer: env.app, ...options });
    return { ...env, controller };
  };
  async function finish(env, expected) {
    await flush(); env.clock.advance(250); await flush();
    assert.equal((await env.controller.finished).reason, expected);
    assert.equal(env.root(), null); assert.equal(env.clock.jobs.size, 0);
  }

  {
    const env = setup();
    assert(env.root()); assert.equal(env.app.inert, true); assert.equal(env.app.getAttribute('aria-busy'), 'true');
    env.controller.ready(); await flush();
    env.clock.advance(1600); await flush(); assert(env.root(), 'animation does not exit before its final hold');
    env.clock.advance(700); await finish(env, 'ready');
    assert.equal(env.app.inert, false); assert.equal(env.app.getAttribute('aria-busy'), null);
    const again = mountEduSplash({ container: env.doc.body, appContainer: env.app });
    assert.equal((await again.finished).reason, 'skipped'); assert.equal(env.root(), null);
    assert.equal(env.clock.jobs.size, 0); passed.push('ready before decode, full animation, no SPA replay, app unlock and timer cleanup');
  }
  {
    const env = setup({ images: 'pending' });
    env.controller.dispose(); await finish(env, 'disposed');
    env.controller = mountEduSplash({ container: env.doc.body, appContainer: env.app });
    assert(env.root(), 'aborted StrictMode mount must not mark this document completed');
    env.controller.ready(); env.clock.advance(2100); await finish(env, 'ready');
    env.resolveImages(); await flush(); assert.equal(env.root(), null); assert.equal(env.clock.jobs.size, 0);
    passed.push('StrictMode cleanup/remount, bounded asset decode, ignored stale image resolution');
  }
  {
    const env = setup(); const first = env.controller;
    env.controller = mountEduSplash({ container: env.doc.body, appContainer: env.app });
    assert.equal((await first.finished).reason, 'replaced');
    assert.equal(env.doc.body.querySelectorAll('[data-edu-splash]').length, 1);
    first.ready(); await flush(); assert(env.root());
    env.controller.fail(); await finish(env, 'failed');
    passed.push('one active owner and harmless stale controller');
  }
  {
    const env = setup({ reduced: true }); env.controller.ready(); await finish(env, 'ready');
    assert(env.clock.now < 2200); passed.push('reduced motion skips animation wait');
  }
  {
    const env = setup(); env.controller.ready(); await flush(); env.clock.advance(300);
    env.reduced(true); await finish(env, 'ready');
    passed.push('live reduced-motion change cancels animation');
  }
  {
    let notices = 0;
    const env = setup({}, { onTimeout() { notices++; } }); await flush();
    env.clock.advance(6000); await flush(); assert(env.root(), 'slow startup must keep a visible loading view');
    env.clock.advance(6100); await flush(); assert.equal(notices, 1); assert(env.root(), 'timeout must not reveal a blank application');
    const retry = env.root().querySelector('button'); assert(retry); retry.click(); assert.equal(env.win.reloads, 1);
    env.controller.ready(); await finish(env, 'ready');
    passed.push('6-second loading state, 12-second visible retry fallback and recovery from late ready');
  }
  {
    const env = setup({ images: 'pending' }); env.controller.fail(); await finish(env, 'failed');
    assert.equal(env.app.inert, false); env.resolveImages(); await flush();
    assert.equal(env.clock.jobs.size, 0); passed.push('app-owned error releases immediately and cancels pending work');
  }
  {
    const env = setup({ images: 'error' }); env.controller.ready(); await finish(env, 'ready');
    passed.push('missing asset does not trap a ready application');
  }
  {
    const env = environment({ reduced: true }); env.app.inert = true; env.app.setAttribute('aria-busy', 'false'); env.install();
    env.controller = mountEduSplash({ container: env.doc.body, appContainer: env.app }); env.controller.ready(); await finish(env, 'ready');
    assert.equal(env.app.inert, true); assert.equal(env.app.getAttribute('aria-busy'), 'false');
    passed.push('existing accessibility attributes restored exactly');
  }
  console.log(JSON.stringify({ passed, browserVisualVerification: false }, null, 2));
})().catch(error => {
  console.error(String(error.stack || error).split('\n').filter(line => !line.includes('data:text/javascript')).join('\n'));
  process.exitCode = 1;
}).finally(restoreGlobals);
