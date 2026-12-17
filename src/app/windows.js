'use strict';

// Which Linear window to bring back, and bringing it back: for a second
// launch (the second-instance patch) and for the tray.
//
// Only top-level windows count: Linear's auth popups have a parent. Among
// them a focused window wins, then the one last focused or shown (remember),
// then a visible one, then any.

let remembered = null;

function topLevel(win) {
  return !!win && !win.isDestroyed() && !win.getParentWindow();
}

function remember(win) {
  if (topLevel(win)) remembered = win;
}

function preferred(windows) {
  const wins = windows.filter(topLevel);
  return (
    wins.find((w) => w.isFocused()) ??
    (wins.includes(remembered) ? remembered : undefined) ??
    wins.find((w) => w.isVisible()) ??
    wins[0] ??
    null
  );
}

function show(win) {
  if (!topLevel(win)) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  remember(win);
}

// Linear starts again while running: show `win` (Linear's last active
// window) or the preferred one. False when there is none, so Linear opens one.
function showExisting(win, windows) {
  const chosen = topLevel(win) ? win : preferred(windows ?? require('electron').BrowserWindow.getAllWindows());
  if (!chosen) return false;
  show(chosen);
  return true;
}

module.exports = { showExisting, preferred, show, remember };
