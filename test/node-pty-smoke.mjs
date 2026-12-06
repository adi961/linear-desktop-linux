// Checks a node-pty built by scripts/build-node-pty.sh for this machine:
// spawns a shell in a real pseudo-terminal and checks its output and exit
// code. node-pty uses N-API, so plain Node loads the same binary Electron does.
//
//   node test/node-pty-smoke.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL(`../vendor/node-pty-linux-${process.arch}`, import.meta.url));
const pty = createRequire(import.meta.url)(dir);

const term = pty.spawn('/bin/sh', ['-c', 'test -t 0 && echo "in a tty"; exit 3'], {
  cols: 80,
  rows: 24,
  env: { PATH: '/usr/bin:/bin' },
});
let output = '';
term.onData((data) => (output += data));
const exitCode = await new Promise((resolve) => term.onExit(({ exitCode }) => resolve(exitCode)));
assert.match(output, /in a tty/);
assert.equal(exitCode, 3);
console.log(`node-pty for linux-${process.arch} works`);
