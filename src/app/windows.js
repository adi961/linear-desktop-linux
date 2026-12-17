'use strict';

// Focus the window that is already open when Linear is started again.
//
// The second-instance patch calls showExisting with getLastActiveWindow().
// That window is used when it still exists and is top-level (not an auth
// popup). Otherwise a top-level window is chosen: destroyed windows and
// child windows (Linear's auth popups, which have a parent) are skipped; a
// focused window wins, then the one remember() last recorded, then a visible
// one, then any that is left. The chosen window is restored if it was
// minimized, then shown and focused.
//
// remember() is what lets a tray click bring back the window it just hid,
// even when another window is visible. show() records the window it focused.
// The tray also calls remember() from the browser-window-focus event.
//
// Returns false when nothing is left, so Linear opens a window as before.

let lastFocused = null;

function destroyed(win) {
  return !win || win.isDestroyed();
}

// Auth popups are created with a parent. A relaunch should land on a
// top-level window, not the popup that happens to be focused.
function topLevel(win) {
  if (destroyed(win)) return false;
  return !(typeof win.getParentWindow === 'function' && win.getParentWindow());
}

// A child or a destroyed window is ignored, so the previous top-level window
// stays the one a later click should show.
function remember(win) {
  if (topLevel(win)) lastFocused = win;
}

function preferred(windows) {
  const wins = windows.filter(topLevel);
  const focused = wins.find((w) => w.isFocused());
  if (focused) return focused;
  if (wins.includes(lastFocused)) return lastFocused;
  return wins.find((w) => w.isVisible()) ?? wins[0] ?? null;
}

function show(win) {
  if (destroyed(win)) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  remember(win);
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

module.exports = { showExisting, preferred, show, topLevel, remember };
