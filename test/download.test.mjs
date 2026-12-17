import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fetchVerified } from '../scripts/lib/sources.mjs';
import { download, downloadBackoffMs } from '../scripts/lib/util.mjs';

// Runs `check` against a local server that answers each request with
// `respond(res, hit)`, `hit` counting from 1. `check` gets the server's URL,
// a destination path in a fresh directory, and the number of requests so far.
async function withServer(respond, check) {
  let hits = 0;
  const server = createServer((_req, res) => respond(res, ++hits));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const dir = mkdtempSync(join(tmpdir(), 'linear-dl-'));
  try {
    await check(`http://127.0.0.1:${server.address().port}/file`, join(dir, 'nested', 'installer.exe'), () => hits);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const send = (res, body, headers = {}) => {
  res.writeHead(200, { 'content-length': String(body.length), ...headers });
  res.end(body);
};

// Promises 100 bytes, sends 5, then drops the connection. destroy() rather
// than end() alone, which would leave the client waiting for the rest.
const cutShort = (res) => {
  res.writeHead(200, { 'content-length': '100' });
  res.end('short');
  res.socket.destroy();
};

// No real pause: the backoff schedule is asserted on its own.
const now = { sleep: async () => {} };

test('download backoff doubles after each failed attempt', () => {
  assert.equal(downloadBackoffMs(1), 1000);
  assert.equal(downloadBackoffMs(2), 2000);
});

test('download retries HTTP 500 and leaves no .part file', async () => {
  const respond = (res, hit) => (hit < 3 ? (res.writeHead(500), res.end()) : send(res, 'ok'));
  await withServer(respond, async (url, dest, hits) => {
    await download(url, dest, now);
    assert.equal(readFileSync(dest, 'utf8'), 'ok');
    assert.equal(hits(), 3);
    assert.equal(existsSync(`${dest}.part`), false);
  });
});

test('download retries a dropped connection', async () => {
  const respond = (res, hit) => (hit === 1 ? cutShort(res) : send(res, 'recovered'));
  await withServer(respond, async (url, dest, hits) => {
    await download(url, dest, now);
    assert.equal(readFileSync(dest, 'utf8'), 'recovered');
    assert.equal(hits(), 2);
  });
});

test('download gives up after three cut-short bodies and leaves nothing behind', async () => {
  await withServer(cutShort, async (url, dest, hits) => {
    await assert.rejects(() => download(url, dest, now), /failed: terminated/);
    assert.equal(hits(), 3);
    assert.equal(existsSync(dest), false);
    assert.equal(existsSync(`${dest}.part`), false);
  });
});

test('download accepts chunked and compressed bodies', async () => {
  await withServer((res) => (res.writeHead(200), res.end('chunked')), async (url, dest) => {
    await download(url, dest, now);
    assert.equal(readFileSync(dest, 'utf8'), 'chunked');
  });
  // Content-Length is the compressed size; fetch hands over the decompressed body.
  const body = 'a'.repeat(100_000);
  await withServer((res) => send(res, gzipSync(body), { 'content-encoding': 'gzip' }), async (url, dest, hits) => {
    await download(url, dest, now);
    assert.equal(readFileSync(dest, 'utf8'), body);
    assert.equal(hits(), 1);
  });
});

test('download does not retry an HTTP 404', async () => {
  await withServer((res) => (res.writeHead(404), res.end()), async (url, dest, hits) => {
    await assert.rejects(() => download(url, dest, now), /HTTP 404/);
    assert.equal(hits(), 1);
    assert.equal(existsSync(`${dest}.part`), false);
  });
});

test('fetchVerified rejects a retry that returns different bytes', async () => {
  const respond = (res, hit) => (hit === 1 ? cutShort(res) : send(res, 'wrong-bytes'));
  await withServer(respond, async (url, file, hits) => {
    const digest = { algorithm: 'sha512', encoding: 'base64', value: 'not-the-digest' };
    // fetchVerified uses the real 1 s backoff once.
    await assert.rejects(() => fetchVerified({ url, file, digest }), /failed sha512 verification/);
    assert.equal(hits(), 2);
  });
});
