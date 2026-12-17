import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const USER_AGENT = 'linear-desktop-linux';

// Expected failures with a message meant for the user (no stack trace).
export class BuildError extends Error {}

export function log(message) {
  process.stderr.write(`[linear-linux] ${message}\n`);
}

export async function hashFile(file, algorithm, encoding) {
  const hash = createHash(algorithm);
  await pipeline(createReadStream(file), hash);
  return hash.digest(encoding);
}

export async function fetchText(url) {
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
  if (!response.ok) throw new BuildError(`GET ${url} failed: HTTP ${response.status}`);
  return response.text();
}

const DOWNLOAD_ATTEMPTS = 3;

function retryable(message) {
  const error = new BuildError(message);
  error.retryable = true;
  return error;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 1s, then 2s. A new connection each time: Node's fetch (undici) has aborted
// a long HTTP/2 body with `TypeError: terminated`, and retrying immediately
// can hit the same broken stream.
export function downloadBackoffMs(failedAttempt) {
  return 1000 * 2 ** (failedAttempt - 1);
}

// Writes through a .part file so an interrupted download never leaves a
// truncated file behind. Retries network errors and HTTP 5xx; `sleep` is a
// test override.
export async function download(url, dest, { sleep: wait = sleep } = {}) {
  log(`downloading ${url}`);
  await mkdir(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      await receive(url, part);
      await rename(part, dest);
      return;
    } catch (error) {
      if (!error.retryable || attempt === DOWNLOAD_ATTEMPTS) throw error;
      const pause = downloadBackoffMs(attempt);
      log(`download failed (${error.message}); retrying in ${pause}ms (${attempt + 1}/${DOWNLOAD_ATTEMPTS})`);
      await wait(pause);
    } finally {
      await rm(part, { force: true });
    }
  }
}

// A body cut short fails the pipeline by itself (undici checks the length it
// was promised), so there is no byte counting here: that would also reject
// compressed responses, whose Content-Length is the compressed size.
async function receive(url, part) {
  let response;
  try {
    response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
  } catch (error) {
    throw retryable(`GET ${url} failed: ${error.message}`);
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    const message = `GET ${url} failed: HTTP ${response.status}`;
    throw response.status >= 500 ? retryable(message) : new BuildError(message);
  }
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
  } catch (error) {
    // Local file errors (no space, no permission) carry a syscall; retrying
    // won't help them.
    if (error.syscall) throw new BuildError(`writing ${part} failed: ${error.message}`);
    throw retryable(`GET ${url} failed: ${error.message}`);
  }
}

// Runs a command, failing with its stderr. Throws a BuildError when the
// command isn't installed.
export async function run(cmd, args, { env } = {}) {
  try {
    await execFileAsync(cmd, args, { maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  } catch (error) {
    if (error.code === 'ENOENT') throw new BuildError(`"${cmd}" is required but not installed`);
    throw new BuildError(`${cmd} ${args.join(' ')} failed:\n${error.stderr?.toString().trim() || error.message}`);
  }
}
