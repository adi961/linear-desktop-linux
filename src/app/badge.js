'use strict';

// Unread badge on Linux. Linear's main process calls setBadge (through the
// badge-linux patch) with the badge string Linear sends: an unread count, or a
// non-numeric marker such as a dot.

const listeners = new Set();
let last; // the latest badge string, replayed to late listeners

function badgeCount(value) {
  if (!value) return 0;
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? 1 : Math.max(0, n);
}

// Electron sends the com.canonical.Unity.LauncherEntry signal for
// application://<desktopName>; KDE Plasma, Dash-to-Dock and Ubuntu Dock show it.
// Listeners (the tray) are told too; one failing never breaks Linear's call.
function setBadge(value) {
  last = value;
  require('electron').app.setBadgeCount(badgeCount(value));
  for (const listener of listeners) {
    try {
      listener(badgeCount(value), value);
    } catch (error) {
      console.warn('linux badge listener:', error);
    }
  }
}

// Calls `listener(count, value)` now and on every change.
function onChange(listener) {
  listeners.add(listener);
  listener(badgeCount(last), last);
}

module.exports = { badgeCount, setBadge, onChange };
