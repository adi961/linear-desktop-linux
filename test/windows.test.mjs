import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { showExisting, preferred, remember } = createRequire(import.meta.url)('../src/app/windows.js');

function fakeWindow(overrides = {}) {
  const calls = [];
  return {
    destroyed: false,
    minimized: false,
    focused: false,
    visible: false,
    parent: null,
    ...overrides,
    calls,
    isDestroyed() {
      return this.destroyed;
    },
    isMinimized() {
      return this.minimized;
    },
    isFocused() {
      return this.focused;
    },
    isVisible() {
      return this.visible;
    },
    getParentWindow() {
      return this.parent;
    },
    restore() {
      calls.push('restore');
    },
    show() {
      calls.push('show');
    },
    focus() {
      calls.push('focus');
    },
  };
}

test('showExisting uses the window Linear passes when it still exists', () => {
  const given = fakeWindow({ minimized: true });
  const other = fakeWindow({ focused: true, visible: true });
  assert.equal(showExisting(given, [other]), true);
  assert.deepEqual(given.calls, ['restore', 'show', 'focus']);
  assert.deepEqual(other.calls, []);
});

test('a passed child window with a live top-level parent shows the top-level window', () => {
  const main = fakeWindow({ visible: true });
  const popup = fakeWindow({ parent: main, focused: true, visible: true });
  assert.equal(showExisting(popup, [main, popup]), true);
  assert.deepEqual(main.calls, ['show', 'focus']);
  assert.deepEqual(popup.calls, []);
});

test('showExisting does not ask for other windows when the given one exists', () => {
  const given = fakeWindow();
  assert.equal(showExisting(given), true);
  assert.deepEqual(given.calls, ['show', 'focus']);
});

test('a missing or destroyed window falls back to focused, then visible, then any top-level window', () => {
  const destroyed = fakeWindow({ destroyed: true, focused: true, visible: true });
  const popup = fakeWindow({ parent: {}, focused: true, visible: true });
  const hidden = fakeWindow();
  const visible = fakeWindow({ visible: true });
  const focused = fakeWindow({ focused: true });

  assert.equal(showExisting(null, [destroyed, popup, hidden, visible, focused]), true);
  assert.deepEqual(focused.calls, ['show', 'focus']);
  assert.deepEqual(visible.calls, []);
  assert.deepEqual(hidden.calls, []);

  visible.calls.length = 0;
  assert.equal(showExisting(destroyed, [popup, hidden, visible]), true);
  assert.deepEqual(visible.calls, ['show', 'focus']);
  assert.deepEqual(hidden.calls, []);

  const only = fakeWindow({ minimized: true });
  assert.equal(showExisting(undefined, [destroyed, popup, only]), true);
  assert.deepEqual(only.calls, ['restore', 'show', 'focus']);
});

test('showExisting returns false when no top-level window is left', () => {
  const destroyed = fakeWindow({ destroyed: true });
  const popup = fakeWindow({ parent: {} });
  assert.equal(showExisting(null, []), false);
  assert.equal(showExisting(destroyed, [destroyed, popup]), false);
  assert.deepEqual(popup.calls, []);
});

test('with no window list, a missing window asks Electron', () => {
  assert.throws(() => showExisting(null), /electron/);
});

test('the remembered window is preferred over another visible one, and a focused window still wins', () => {
  const remembered = fakeWindow();
  const visible = fakeWindow({ visible: true });
  remember(remembered);
  assert.equal(preferred([visible, remembered]), remembered);

  const focused = fakeWindow({ focused: true, visible: true });
  assert.equal(preferred([remembered, visible, focused]), focused);

  const given = fakeWindow();
  assert.equal(showExisting(given, [given, remembered]), true);
  assert.deepEqual(given.calls, ['show', 'focus']);
  assert.deepEqual(remembered.calls, []);
});

test('remember ignores a child window and a destroyed window', () => {
  const main = fakeWindow({ visible: true });
  const other = fakeWindow({ visible: true });
  remember(main);
  remember(fakeWindow({ parent: main, focused: true, visible: true }));
  remember(fakeWindow({ destroyed: true, focused: true }));
  assert.equal(preferred([other, main]), main);
});

test('a missing window falls back to the remembered one', () => {
  const remembered = fakeWindow({ minimized: true });
  const visible = fakeWindow({ visible: true });
  remember(remembered);
  assert.equal(showExisting(null, [visible, remembered]), true);
  assert.deepEqual(remembered.calls, ['restore', 'show', 'focus']);
  assert.deepEqual(visible.calls, []);
});
