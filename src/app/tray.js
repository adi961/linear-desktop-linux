'use strict';

// Tray icon (StatusNotifierItem), standing in for macOS's Dock: closing the
// last window hides Linear instead of quitting, so notifications keep
// arriving, and the tray brings the window back. The icon gets a red dot
// while something is unread (many Linux bars don't draw the launcher badge);
// the count is in the tooltip and the menu.
//
// Closing hides only while the icon is really shown. The close-hides-to-tray
// patch asks hidesOnClose() when the last window closes, Linear hides it, and
// then the tray asks the StatusNotifierWatcher whether a host is running and
// lists this icon. If not (stock GNOME without the AppIndicator extension, a
// bar that started after Linear, no gdbus), Linear quits as before.
//
// LINEAR_NO_TRAY=1 or --no-tray: no tray, and closing the last window quits.

const { execFile } = require('node:child_process');
const badge = require('./badge.js');
const windows = require('./windows.js');

const SIZE = 22;
const DOT_BGRA = [0x57, 0x57, 0xeb, 0xff]; // #eb5757

let tray = null;

// Linear's icon is extracted from Linear.exe at build time, so the dotted
// variant is painted here: a disc of 35% of the width, inset in the top-right.
// `bitmap` is BGRA, as nativeImage.toBitmap returns it.
function paintUnreadDot(bitmap, width, height) {
  const out = Buffer.from(bitmap);
  const radius = Math.round(width * 0.35) / 2;
  const inset = Math.max(1, Math.round(width * 0.08)) + radius;
  const [cx, cy] = [width - inset, inset];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= radius ** 2) out.set(DOT_BGRA, (y * width + x) * 4);
    }
  }
  return out;
}

function icons(nativeImage, iconPath) {
  const source = nativeImage.createFromPath(iconPath);
  if (source.isEmpty()) throw new Error(`no icon at ${iconPath}`);
  const plain = source.resize({ width: SIZE, height: SIZE, quality: 'best' });
  const { width, height } = plain.getSize();
  const dotted = nativeImage.createFromBitmap(paintUnreadDot(plain.toBitmap(), width, height), { width, height });
  return { plain, dotted };
}

// Linear's badge is a count, or a marker such as "•" for "something unread".
function unreadText(count, value) {
  return Number.isNaN(Number.parseInt(value, 10)) ? 'Unread notifications' : `${count} unread`;
}

function menuItems(count, value, { open, quit }) {
  return [
    ...(count > 0 ? [{ label: unreadText(count, value), enabled: false }] : []),
    { label: 'Open Linear', click: open },
    { type: 'separator' },
    { label: 'Quit Linear', click: quit },
  ];
}

// `properties` is the watcher's GetAll reply as gdbus prints it. Electron
// (Chromium's StatusIconLinuxDbus) registers its item under the name
// org.freedesktop.StatusNotifierItem-<pid>-<n>.
function iconListed(properties, pid) {
  return /'IsStatusNotifierHostRegistered': <true>/.test(properties) && properties.includes(`StatusNotifierItem-${pid}-`);
}

function iconShown() {
  const watcher = 'org.kde.StatusNotifierWatcher';
  const args = ['call', '--session', '--dest', watcher, '--object-path', '/StatusNotifierWatcher',
    '--method', 'org.freedesktop.DBus.Properties.GetAll', watcher];
  return new Promise((resolve) => {
    execFile('gdbus', args, { timeout: 3000 }, (error, stdout) => resolve(!error && iconListed(stdout, process.pid)));
  });
}

// Called by the close-hides-to-tray patch when the last window closes. True:
// Linear hides it, and it quits after all if the icon turns out not to be
// shown (unless a window was shown again meanwhile).
function hidesOnClose() {
  if (!tray) return false;
  iconShown().then((shown) => {
    const { app, BrowserWindow } = require('electron');
    if (shown || BrowserWindow.getAllWindows().some((w) => w.isVisible())) return;
    console.warn('linux tray: no tray shows the icon; quitting instead of hiding');
    app.quit();
  });
  return true;
}

function install(iconPath) {
  if (process.env.LINEAR_NO_TRAY === '1' || process.argv.includes('--no-tray')) return;
  const { app, BrowserWindow, Menu, Tray, nativeImage } = require('electron');
  const preferred = () => windows.preferred(BrowserWindow.getAllWindows());
  try {
    const { plain, dotted } = icons(nativeImage, iconPath);
    tray = new Tray(plain);
    // A click hides the window if it's in front, and shows it otherwise.
    tray.on('click', () => {
      const win = preferred();
      if (win?.isVisible() && win.isFocused()) {
        windows.remember(win);
        win.hide();
      } else {
        windows.show(win);
      }
    });
    app.on('browser-window-focus', (_event, win) => windows.remember(win));
    badge.onChange((count, value) => {
      if (!tray) return;
      tray.setImage(count > 0 ? dotted : plain);
      tray.setToolTip(count > 0 ? `Linear — ${unreadText(count, value)}` : 'Linear');
      tray.setContextMenu(Menu.buildFromTemplate(menuItems(count, value, { open: () => windows.show(preferred()), quit: () => app.quit() })));
    });
  } catch (error) {
    console.warn('linux tray:', error);
    tray?.destroy();
    tray = null;
  }
}

module.exports = { install, hidesOnClose, paintUnreadDot, menuItems, iconListed };
