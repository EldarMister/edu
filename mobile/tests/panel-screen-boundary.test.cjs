const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { load } = require('./helpers/screen.cjs');

function boundary(state, props = {}) {
  const react = { ...React, useSyncExternalStore: (_subscribe, snapshot) => snapshot() };
  const { PanelScreenBoundary } = load('src/components/bottom-panel/context.tsx', {
    react, 'react-native': {}, '@/components/themed': { View: 'View' },
    './history': { panelHistory: { subscribe: () => () => {}, getSnapshot: () => state } },
  });
  return PanelScreenBoundary(props).props;
}

test('the wrapper of the screens stays one native view, whatever panels are open', () => {
  // Android otherwise makes it anew with every panel, together with the windows opened inside: an editor that asks before
  // it closes then covers its own question, and nothing on the screen answers.
  for (const mode of ['native', 'inline']) {
    for (const state of [{ temporary: 0, inline: false }, { temporary: 1, inline: false }, { temporary: 1, inline: true }]) {
      assert.equal(boundary(state, { mode }).collapsable, false);
    }
  }
});

test('the screens under a panel take no touches', () => {
  assert.equal(boundary({ temporary: 1, inline: false }).pointerEvents, 'none');
  assert.equal(boundary({ temporary: 0, inline: false }).pointerEvents, undefined);
  assert.equal(boundary({ temporary: 1, inline: true }, { mode: 'inline' }).pointerEvents, 'none');
});
