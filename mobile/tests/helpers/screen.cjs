// Runs function components of the app without a device: hooks keep their state between draws, native parts stay opaque
// nodes with their props, and every module a source file asks for has to be named.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const ts = require('typescript');

function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'React', outputText)((name) => {
    assert.ok(name in modules, `${file}: unexpected dependency ${name}`);
    return modules[name];
  }, module, module.exports, React);
  return module.exports;
}

const same = (before, after) => !!before && !!after && before.length === after.length && after.every((value, index) => Object.is(value, before[index]));

/** `hooks` go to the source files as «react»; `show` draws a component and `draw` draws it again until nothing changes. */
function createScreen() {
  const cells = new Map();
  let frame, dirty, root, effects = [], tree = [];
  const cell = (create) => {
    const id = `${frame.path}|${frame.index++}`;
    if (!cells.has(id)) cells.set(id, create());
    return cells.get(id);
  };
  const change = (own, next) => {
    const value = typeof next === 'function' ? next(own.value) : next;
    if (!Object.is(value, own.value)) { own.value = value; dirty = true; }
  };
  const hooks = { ...React,
    useState(initial) {
      const own = cell(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      return [own.value, (next) => change(own, next)];
    },
    useRef: (initial) => cell(() => ({ current: initial })),
    useMemo(create, deps) {
      const own = cell(() => ({}));
      if (!same(own.deps, deps)) { own.value = create(); own.deps = deps; }
      return own.value;
    },
    useCallback: (fn) => { frame.index++; return fn; },
    useEffect(effect, deps) {
      const own = cell(() => ({}));
      if (same(own.deps, deps)) return;
      own.deps = deps;
      effects.push(() => { own.cleanup?.(); own.cleanup = effect(); });
    },
  };
  const expand = (node, at) => {
    if (Array.isArray(node)) return node.flatMap((child, index) => expand(child, `${at}/${child?.key ?? index}`));
    if (node == null || typeof node === 'boolean') return [];
    if (typeof node !== 'object') return [String(node)];
    const place = `${at}>${node.key ?? ''}`;
    if (node.type === React.Fragment) return expand(node.props.children, place);
    if (typeof node.type === 'function') {
      const own = `${place}${node.type.name}`;
      frame = { path: own, index: 0 };
      return expand(node.type(node.props), own);
    }
    return [{ type: node.type, props: node.props,
      children: ['headerContent', 'children', 'footer'].flatMap((slot) => {
        const value = node.props[slot];
        // A till tile takes a function of its ink colour.
        return typeof value === 'function' ? slot === 'children' && node.type === 'Tile' ? expand(value('ink'), `${place}${slot}`) : []
          : expand(value, `${place}${slot}`);
      }) }];
  };
  const draw = () => {
    let rounds = 0;
    do {
      dirty = false; effects = [];
      tree = expand(root, '');
      effects.forEach((run) => run());
      assert.ok(++rounds < 20, 'the screen never settles');
    } while (dirty);
  };
  const all = (nodes = tree) => nodes.flatMap((node) => typeof node === 'string' ? [] : [node, ...all(node.children)]);
  const text = (node) => typeof node === 'string' ? node : node.type === 'Button' ? node.props.title : node.children.map(text).join('');
  const act = (node) => { assert.ok(node, 'nothing to touch'); assert.ok(!node.props.disabled, `${text(node)} is off`); node.props.onPress(); draw(); };
  return { hooks, all, text, act, draw, show(type, props) { root = React.createElement(type, props); draw(); }, content: () => tree.map(text).join('|') };
}

module.exports = { createScreen, load };
