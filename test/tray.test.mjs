import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { paintUnreadDot, menuItems, iconListed, hidesOnClose } = require('../src/app/tray.js');
const badge = require('../src/app/badge.js');

test('the unread dot is a red disc in the top-right, and nothing else changes', () => {
  for (const size of [22, 32]) {
    const icon = Buffer.alloc(size * size * 4, 7);
    const out = paintUnreadDot(icon, size, size);
    const pixel = (x, y) => [...out.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
    let red = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (pixel(x, y).join() === '7,7,7,7') continue;
        assert.deepEqual(pixel(x, y), [0x57, 0x57, 0xeb, 0xff]); // #eb5757 as BGRA
        assert.ok(x >= size / 2 && y < size / 2, `red at ${x},${y}`);
        red++;
      }
    }
    // A disc about 35% of the icon across, clear of the edges.
    const area = Math.PI * (size * 0.35 / 2) ** 2;
    assert.ok(Math.abs(red - area) < area * 0.25, `${red} red pixels at ${size}px`);
    assert.deepEqual(pixel(size - 1, 0), [7, 7, 7, 7]);
    assert.equal(icon[0], 7, 'the source bitmap is left alone');
  }
});

test('the menu shows the unread count, or a marker for "something unread"', () => {
  const actions = { open() {}, quit() {} };
  const labels = (count, value) => menuItems(count, value, actions).map((item) => item.label ?? item.type);
  assert.deepEqual(labels(0, ''), ['Open Linear', 'separator', 'Quit Linear']);
  assert.deepEqual(labels(3, '3'), ['3 unread', 'Open Linear', 'separator', 'Quit Linear']);
  assert.deepEqual(labels(1, '•'), ['Unread notifications', 'Open Linear', 'separator', 'Quit Linear']);
  const [count, open, , quit] = menuItems(3, '3', actions);
  assert.equal(count.enabled, false);
  assert.equal(open.click, actions.open);
  assert.equal(quit.click, actions.quit);
});

test('the icon counts as shown only when a host runs and lists this process', () => {
  const reply = (host, items) =>
    `({'RegisteredStatusNotifierItems': <[${items.map((i) => `'${i}'`).join(', ')}]>, 'IsStatusNotifierHostRegistered': <${host}>, 'ProtocolVersion': <0>},)`;
  const ours = 'org.freedesktop.StatusNotifierItem-4242-1/StatusNotifierItem';
  assert.equal(iconListed(reply(true, [':1.51/StatusNotifierItem', ours]), 4242), true);
  assert.equal(iconListed(reply(false, [ours]), 4242), false, 'no host draws it');
  assert.equal(iconListed(reply(true, [':1.51/StatusNotifierItem']), 4242), false, 'not registered');
  assert.equal(iconListed(reply(true, ['org.freedesktop.StatusNotifierItem-42420-1/x']), 4242), false);
  assert.equal(iconListed('', 4242), false);
});

test('without a tray, closing the last window quits', () => {
  assert.equal(hidesOnClose(), false);
});

test('badge listeners get the current badge at once, then every change', () => {
  const restore = mockElectron({ app: { setBadgeCount() {} } });
  const warn = console.warn;
  console.warn = () => {};
  try {
    const seen = [];
    badge.setBadge('•');
    badge.onChange((count, value) => seen.push([count, value]));
    badge.onChange(() => {
      if (seen.length > 1) throw new Error('a broken listener');
    });
    badge.setBadge('3');
    assert.deepEqual(seen, [[1, '•'], [3, '3']]);
  } finally {
    console.warn = warn;
    restore();
  }
});

function mockElectron(electron) {
  const Module = require('node:module');
  const load = Module._load;
  Module._load = function (request, ...rest) {
    return request === 'electron' ? electron : load.call(this, request, ...rest);
  };
  return () => (Module._load = load);
}
