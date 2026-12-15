import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  paintUnreadDot,
  dotGeometry,
  menuTemplate,
  tooltipText,
  clickAction,
  install,
  trayDisabled,
  isMarkerBadge,
} = require('../src/app/tray.js');
const badge = require('../src/app/badge.js');

const ACCENT = [0x57, 0x57, 0xeb, 0xff]; // #eb5757, BGRA
const ORIGINAL = [1, 2, 3, 4];

function bgra(buf, width, x, y) {
  const i = (y * width + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

function filled(width, height) {
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = ORIGINAL[0];
    buf[i + 1] = ORIGINAL[1];
    buf[i + 2] = ORIGINAL[2];
    buf[i + 3] = ORIGINAL[3];
  }
  return buf;
}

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
      this.visible = true;
    },
    focus() {
      calls.push('focus');
      this.focused = true;
    },
    hide() {
      calls.push('hide');
      this.visible = false;
      this.focused = false;
    },
  };
}

function stubElectron(electron) {
  const Module = require('module');
  const previous = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electron;
    return previous.call(this, request, parent, isMain);
  };
  return () => {
    Module._load = previous;
  };
}

test('unread dot is a red circle in the top-right', () => {
  for (const width of [22, 32]) {
    const height = width;
    const src = filled(width, height);
    const out = paintUnreadDot(src, width, height);
    assert.notEqual(out, src);
    assert.deepEqual(bgra(src, width, 0, 0), ORIGINAL);

    const { cx, cy, radius } = dotGeometry(width);
    assert.equal(radius * 2, Math.round(width * 0.35));
    const insideX = Math.floor(cx);
    const insideY = Math.floor(cy);
    assert.ok(insideX > width / 2 && insideY < height / 2, `center ${insideX},${insideY}`);
    assert.deepEqual(bgra(out, width, insideX, insideY), ACCENT);

    // Corner pixels sit outside the disc, including the top-right corner.
    assert.deepEqual(bgra(out, width, width - 1, 0), ORIGINAL);
    assert.deepEqual(bgra(out, width, 0, 0), ORIGINAL);
    assert.deepEqual(bgra(out, width, 0, height - 1), ORIGINAL);
    assert.deepEqual(bgra(out, width, width - 1, height - 1), ORIGINAL);

    let red = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pixel = bgra(out, width, x, y);
        const isRed = pixel[0] === ACCENT[0] && pixel[1] === ACCENT[1] && pixel[2] === ACCENT[2] && pixel[3] === ACCENT[3];
        if (!isRed) {
          assert.deepEqual(pixel, ORIGINAL, `${width}px pixel ${x},${y}`);
          continue;
        }
        red++;
        assert.ok(x > width / 2 && y < height / 2, `${width}px red pixel ${x},${y}`);
      }
    }
    assert.ok(red > 4 && red < (width * height) / 4, `${width}px red count ${red}`);
  }
});

test('tray menu and tooltip follow the unread count', () => {
  assert.equal(tooltipText(0), 'Linear');
  assert.equal(tooltipText(3), 'Linear — 3 unread');
  assert.equal(tooltipText(1), 'Linear — 1 unread');

  assert.deepEqual(
    menuTemplate(0).map((item) => item.label ?? item.type),
    ['Open Linear', 'separator', 'Quit Linear'],
  );

  const items = menuTemplate(3);
  assert.equal(items[0].label, '3 unread');
  assert.equal(items[0].enabled, false);
  assert.deepEqual(
    items.slice(1).map((item) => item.label ?? item.type),
    ['Open Linear', 'separator', 'Quit Linear'],
  );
  assert.equal(items[1].action, 'open');
  assert.equal(items[3].action, 'quit');

  assert.equal(isMarkerBadge('•'), true);
  assert.equal(isMarkerBadge('3'), false);
  assert.equal(isMarkerBadge(''), false);
  assert.equal(isMarkerBadge(null), false);
  const marker = menuTemplate(1, { marker: true });
  assert.equal(marker[0].label, 'Unread notifications');
  assert.equal(marker[0].enabled, false);
  assert.equal(
    menuTemplate(0, { marker: true }).some((item) => item.label === 'Unread notifications'),
    false,
  );
});

test('tray click hides a focused window and shows any other', () => {
  assert.equal(clickAction({ visible: true, focused: true }), 'hide');
  assert.equal(clickAction({ visible: true, focused: false }), 'show');
  assert.equal(clickAction({ visible: false, focused: false }), 'show');
});

test('tray opt-out is the env var or the switch', () => {
  assert.equal(trayDisabled({}), false);
  assert.equal(trayDisabled({ env: { LINEAR_NO_TRAY: '1' } }), true);
  assert.equal(trayDisabled({ env: { LINEAR_NO_TRAY: '0' } }), false);
  assert.equal(trayDisabled({ argv: ['linear', '--no-tray'] }), true);
  assert.equal(
    trayDisabled({ hasSwitch: (name) => name === 'no-tray' }),
    true,
  );
});

test('onChange replays the last badge and isolates listener errors', () => {
  const counts = [];
  const restore = stubElectron({ app: { setBadgeCount: (n) => counts.push(n) } });
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  const subscriptions = [];
  try {
    const seen = [];
    const unsubscribe = badge.onChange((count, value) => seen.push([count, value]));
    subscriptions.push(unsubscribe);
    assert.deepEqual(seen, []);
    badge.setBadge('3');
    assert.deepEqual(counts, [3]);
    assert.deepEqual(seen, [[3, '3']]);

    const replayed = [];
    subscriptions.push(badge.onChange((count, value) => replayed.push([count, value])));
    assert.deepEqual(replayed, [[3, '3']]);

    assert.throws(
      () => badge.onChange(() => {
        throw new Error('replay broke');
      }),
      /replay broke/,
    );

    const later = [];
    subscriptions.push(badge.onChange((count) => later.push(count)));
    // Replay of the badge already announced must not throw; a later update does.
    subscriptions.push(
      badge.onChange((_count, value) => {
        if (value === '•') throw new Error('listener blew up');
      }),
    );
    badge.setBadge('•');
    assert.deepEqual(counts, [3, 1]);
    // Subscribing replays 3, then the update delivers 1.
    assert.deepEqual(later, [3, 1]);
    assert.deepEqual(seen.at(-1), [1, '•']);
    assert.match(warnings.at(-1), /linux badge listener:.*listener blew up/);
    unsubscribe();
    badge.setBadge('0');
    assert.deepEqual(seen.at(-1), [1, '•'], 'an unsubscribed listener is not called again');
    assert.deepEqual(counts, [3, 1, 0]);
  } finally {
    for (const unsubscribe of subscriptions) unsubscribe();
    console.warn = warn;
    restore();
  }
});

test('install shows a 22px icon, the unread dot, and toggles the window', () => {
  assert.equal(process.platform, 'linux');
  const windows = [];
  const focusHandlers = [];
  let quit = 0;
  let resized;
  let bitmap;
  let plain;
  const dotted = { id: 'dotted' };
  const tray = {
    image: null,
    tip: '',
    title: '',
    menu: null,
    click: null,
    setImage(image) {
      this.image = image;
    },
    setToolTip(text) {
      this.tip = text;
    },
    setTitle(text) {
      this.title = text;
    },
    setContextMenu(menu) {
      this.menu = menu;
    },
    on(event, fn) {
      if (event === 'click') this.click = fn;
    },
  };
  const electron = {
    app: {
      commandLine: { hasSwitch: () => false },
      on(event, fn) {
        if (event === 'browser-window-focus') focusHandlers.push(fn);
      },
      quit() {
        quit++;
      },
      setBadgeCount() {},
    },
    BrowserWindow: { getAllWindows: () => windows },
    Menu: { buildFromTemplate: (template) => template },
    Tray: class {
      constructor(image) {
        assert.equal(image, plain);
        return tray;
      }
    },
    nativeImage: {
      createFromPath: () => ({
        isEmpty: () => false,
        getSize: () => ({ width: 64, height: 32 }),
        resize(opts) {
          resized = opts;
          plain = {
            getSize: () => ({ width: opts.width, height: opts.height }),
            toBitmap: () => Buffer.alloc(opts.width * opts.height * 4, 9),
          };
          return plain;
        },
      }),
      createFromBitmap(buf, opts) {
        bitmap = { buf, opts };
        return dotted;
      },
    },
  };

  const previous = process.env.LINEAR_NO_TRAY;
  process.env.LINEAR_NO_TRAY = '1';
  const restore = stubElectron(electron);
  try {
    install('/no/such/icon.png');
    assert.equal(tray.click, null, 'LINEAR_NO_TRAY installs nothing');
    delete process.env.LINEAR_NO_TRAY;

    let switched = false;
    electron.app.commandLine.hasSwitch = (name) => {
      switched = name === 'no-tray';
      return switched;
    };
    install('/icon.png', electron);
    assert.equal(tray.click, null);
    assert.equal(switched, true);
    electron.app.commandLine.hasSwitch = () => false;

    install('/icon.png', electron);
    badge.setBadge('');
    assert.deepEqual(resized, { width: 22, height: 11, quality: 'best' });
    assert.equal(bitmap.opts.width, 22);
    assert.equal(bitmap.opts.height, 11);
    assert.equal(bitmap.opts.scaleFactor, 1);
    assert.equal(bitmap.buf.length, 22 * 11 * 4);
    assert.ok(bitmap.buf.includes(0xeb), 'the unread bitmap has the red dot');
    assert.equal(tray.image, plain);
    assert.equal(tray.tip, 'Linear');
    assert.equal(tray.title, 'Linear');
    assert.deepEqual(
      tray.menu.map((item) => item.label ?? item.type),
      ['Open Linear', 'separator', 'Quit Linear'],
    );

    const main = fakeWindow({ focused: true, visible: true });
    const other = fakeWindow({ visible: true });
    windows.push(main, other);
    tray.click();
    assert.deepEqual(main.calls, ['hide']);
    assert.deepEqual(other.calls, []);

    tray.click();
    assert.deepEqual(main.calls, ['hide', 'show', 'focus']);
    assert.deepEqual(other.calls, [], 'the click brings back the window it hid');

    main.calls.length = 0;
    main.focused = false;
    main.visible = false;
    const popup = fakeWindow({ parent: main, focused: true, visible: true });
    windows.unshift(popup);
    focusHandlers.at(-1)(null, popup);
    tray.click();
    assert.deepEqual(popup.calls, []);
    assert.deepEqual(main.calls, ['show', 'focus']);

    main.calls.length = 0;
    main.focused = false;
    main.visible = true;
    other.calls.length = 0;
    focusHandlers.at(-1)(null, other);
    tray.click();
    assert.deepEqual(other.calls, ['show', 'focus']);
    assert.deepEqual(main.calls, []);

    badge.setBadge('4');
    assert.equal(tray.image, dotted);
    assert.equal(tray.tip, 'Linear — 4 unread');
    assert.equal(tray.title, tray.tip);
    assert.equal(tray.menu[0].label, '4 unread');
    assert.equal(tray.menu[0].enabled, false);

    badge.setBadge('•');
    assert.equal(tray.menu[0].label, 'Unread notifications');
    assert.equal(tray.tip, 'Linear — 1 unread');

    tray.menu.find((item) => item.label === 'Open Linear').click();
    assert.ok(other.calls.includes('show'));

    badge.setBadge('');
    assert.equal(tray.image, plain);
    assert.equal(tray.tip, 'Linear');
    assert.equal(
      tray.menu.some((item) => item.label === 'Unread notifications' || item.label?.endsWith('unread')),
      false,
    );

    tray.menu.find((item) => item.label === 'Quit Linear').click();
    assert.equal(quit, 1);

    windows.length = 0;
    tray.click();
  } finally {
    if (previous === undefined) delete process.env.LINEAR_NO_TRAY;
    else process.env.LINEAR_NO_TRAY = previous;
    restore();
  }
});
