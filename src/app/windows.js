'use strict';

// Focus the window that is already open when Linear is started again.
//
// The second-instance patch calls showExisting with getLastActiveWindow().
// That window is used when it still exists and is top-level (not an auth
// popup). Otherwise a top-level window is
// chosen: destroyed windows and child windows (Linear's auth popups, which
// have a parent) are skipped; a focused window wins, then a visible one,
// then any that is left. The chosen window is restored if it was minimized,
// then shown and focused.
//
// Returns false when nothing is left, so Linear opens a window as before.
// A tray can import these helpers to focus the same window from a click.

function destroyed(win) {
  return !win || win.isDestroyed();
}

// Auth popups are created with a parent. A relaunch should land on a
// top-level window, not the popup that happens to be focused.
function topLevel(win) {
  if (destroyed(win)) return false;
  return !(typeof win.getParentWindow === 'function' && win.getParentWindow());
}

function preferred(windows) {
  const wins = windows.filter(topLevel);
  return wins.find((w) => w.isFocused()) ?? wins.find((w) => w.isVisible()) ?? wins[0] ?? null;
}

function show(win) {
  if (destroyed(win)) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function browserWindows() {
  return require('electron').BrowserWindow.getAllWindows();
}

// `windows` defaults to BrowserWindow.getAllWindows(), and is only read when
// `win` is missing, destroyed, or a child window.
function showExisting(win, windows) {
  const chosen =
    !destroyed(win) && topLevel(win) ? win : preferred(windows ?? browserWindows());
  if (!chosen) return false;
  show(chosen);
  return true;
}

module.exports = { showExisting, preferred, show, topLevel };
