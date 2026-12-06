'use strict';

// "Open Linear links in this app": switches the linear-links handler (see
// packaging/linear-links) on and off, notices when the browser takes web
// links back, and offers the browser policy that stops it doing so. The
// script owns the logic; this module runs it.
//
// Linear's own "open in desktop app" setting can't be used: it is stored per
// browser (in that browser's local storage) and linear.app only acts on it on
// macOS and Windows.

const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { childEnv } = require('./env.js');

// The script ships next to the app binary, also inside an AppImage.
const SCRIPT = path.join(path.dirname(process.execPath), 'linear-links');
// The copy the script keeps while link handling is on. pkexec runs it as
// root, who can't read inside a FUSE-mounted AppImage.
const STABLE_SCRIPT = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'linear-desktop-links', 'linear-links');
// What the handler should start: the AppImage if running from one (its
// mounted path changes on every start), otherwise this binary.
const APP_COMMAND = process.env.APPIMAGE || process.execPath;
const RECHECK_INTERVAL_MS = 30 * 1000;

let status = 'off'; // "on", "off" or "taken-over"
let lastCheck = 0;
let notifiedTakeover = false;

function run(args, { timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(SCRIPT, args, { env: childEnv(), encoding: 'utf8', timeout }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout.trim());
    });
  });
}

// Synchronous so the first menu is already right; a few milliseconds.
function refresh() {
  try {
    status = execFileSync(SCRIPT, ['--status'], { env: childEnv(), encoding: 'utf8', timeout: 5000 }).trim();
  } catch {
    status = 'off';
  }
  lastCheck = Date.now();
  if (status !== 'taken-over') notifiedTakeover = false;
  return status;
}

function isOn() {
  return status === 'on';
}

// Resolves to whether it's on afterwards; rejects with the script's message.
async function setOn(enable) {
  await run(enable ? ['--enable', APP_COMMAND] : ['--disable']);
  refresh();
  if (enable && isOn()) offerBrowserPolicy();
  return isOn();
}

// After links are on: offer to stop the browser asking to be the default,
// which is how links get taken back. Once; skipped if it can't apply.
async function offerBrowserPolicy() {
  const { dialog } = require('electron');
  try {
    if ((await run(['--browser-policy-status'])) !== 'unset') return;
    const browser = await run(['--browser']);
    const name = browser.replace(/\.desktop$/, '');
    const { response } = await dialog.showMessageBox({
      type: 'question',
      message: `Stop ${name} from taking links back?`,
      detail:
        `${name} asks to be your default browser now that Linear handles web links. Accepting turns ` +
        `this off again. Linear can stop ${name} asking (a browser policy; needs your password once). ` +
        'Every non-Linear link still opens in it.',
      buttons: [`Stop ${name} Asking`, 'Not Now'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return;
    await new Promise((resolve, reject) => {
      execFile('pkexec', [STABLE_SCRIPT, '--install-browser-policy', browser], { env: childEnv() }, (error, _out, stderr) =>
        error ? reject(new Error(stderr.trim() || error.message)) : resolve(),
      );
    });
  } catch (error) {
    // pkexec exits 126 when the password prompt is dismissed.
    if (!/126|dismissed|Not authorized/i.test(String(error.message))) {
      dialog.showErrorBox("Couldn't set the browser policy", error.message);
    }
  }
}

// The browser (or anything else) took web links back while link handling
// was on: say so once per takeover; clicking switches back.
function checkTakeover() {
  if (Date.now() - lastCheck < RECHECK_INTERVAL_MS) return;
  if (refresh() !== 'taken-over' || notifiedTakeover) return;
  notifiedTakeover = true;
  const { Notification } = require('electron');
  if (!Notification.isSupported()) return;
  const notification = new Notification({
    title: 'Linear links open in your browser again',
    body: 'Another app (usually the browser) took over web links. Click to open Linear links in Linear again.',
    icon: path.join(__dirname, 'icon.png'),
  });
  notification.on('click', () => {
    setOn(true).catch((error) => require('electron').dialog.showErrorBox("Couldn't change how links open", error.message));
  });
  notification.show();
}

function watchForTakeover() {
  const { app } = require('electron');
  app.whenReady().then(() => {
    lastCheck = 0;
    checkTakeover();
  });
  app.on('browser-window-focus', checkTakeover);
}

module.exports = { refresh, isOn, setOn, watchForTakeover };
