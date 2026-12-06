'use strict';

// Records every notification Linear's server pushes to the app, to tell
// "Linear didn't send it to the desktop" from "the app didn't show it".
// Linear only logs test notifications itself.
//
// Linear (1.32.9) shows a pushed notification unless the server asks for no
// popup (presentation.notification false) or a Linear window is focused, as
// on macOS and Windows; workbench (agent) notifications can still show while
// focused, depending on the workbench's state, which isn't visible here.
//
// Writes <userData>/logs/linux-notifications.log (local only; trimmed to the
// most recent entries).

const fs = require('node:fs');
const path = require('node:path');

const CHANNEL = 'clientPushMessage'; // Linear's IPC channel for pushed notifications
const MAX_BYTES = 256 * 1024;

function outcome(message, focused) {
  if (message?.presentation?.notification === false) return 'no popup (server asked for none)';
  if (!focused || message?.forcedPush) return 'shown';
  if (message?.isWorkbenchNotification) return 'shown unless the agent workbench is open';
  return 'suppressed (Linear window focused)';
}

function entry(message, focused, now = new Date()) {
  const title = String(message?.title ?? '').replace(/\s+/g, ' ').slice(0, 120);
  return `${now.toISOString()} ${outcome(message, focused)}${message?.forcedPush ? ' [test]' : ''}: ${title}\n`;
}

function append(file, line) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    if (fs.statSync(file).size > MAX_BYTES) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      fs.writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n'));
    }
  } catch {
    // no log yet
  }
  fs.appendFileSync(file, line);
}

function install() {
  const { app, ipcMain, BrowserWindow } = require('electron');
  const file = path.join(app.getPath('userData'), 'logs', 'linux-notifications.log');
  ipcMain.on(CHANNEL, (_event, message) => {
    try {
      append(file, entry(message, !!BrowserWindow.getFocusedWindow()));
    } catch (error) {
      console.warn('linux-notification-log:', error);
    }
  });
}

module.exports = { install, entry, append };
