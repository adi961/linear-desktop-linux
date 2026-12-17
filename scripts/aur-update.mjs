#!/usr/bin/env node
// Updates packaging/aur/PKGBUILD for Linear's latest release and this
// project's latest builder release: downloads Linear's installer (verified
// against Linear's feed) to read the Electron version it ships, and collects
// the SHA-256 of every source. Prints "changed" or "unchanged".
//
//   node scripts/aur-update.mjs [--builder <x.y.z>] [--cache <dir>]
//   node scripts/aur-update.mjs --builder <x.y.z> --builder-tarball <file>
//       for testing a builder that isn't released yet (packaging/aur/test-in-arch.sh)
//
// .SRCINFO is written separately, on Arch: makepkg --printsrcinfo.

import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { nextPkgbuild } from './lib/aur.mjs';
import { detectElectronVersion, electronSha256, extractWindowsApp, fetchInstaller } from './lib/sources.mjs';
import { fetchText, hashFile, log } from './lib/util.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'adi961/linear-desktop-linux';
const AUR_DIR = join(ROOT, 'packaging', 'aur');

const { values: opts } = parseArgs({
  options: {
    builder: { type: 'string' },
    'builder-tarball': { type: 'string' },
    cache: { type: 'string', default: join(ROOT, '.cache') },
  },
});

async function builderRelease(version, tarball) {
  if (tarball) return { version, sha256: await hashFile(tarball, 'sha256', 'hex') };
  const tag = version ? `v${version}` : JSON.parse(await fetchText(`https://api.github.com/repos/${REPO}/releases/latest`)).tag_name;
  const sums = await fetchText(`https://github.com/${REPO}/releases/download/${tag}/SHA256SUMS`);
  const sha256 = sums.match(/^([0-9a-f]{64}) +\*?linear-desktop-linux-builder\.tar\.gz$/m)?.[1];
  if (!sha256) throw new Error(`no builder checksum in ${tag}'s SHA256SUMS`);
  return { version: tag.replace(/^v/, ''), sha256 };
}

async function electronVersionOf(installer) {
  const dir = await mkdtemp(join(tmpdir(), 'linear-aur-'));
  try {
    return await detectElectronVersion((await extractWindowsApp(installer, 'x64', dir)).exe);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (opts['builder-tarball'] && !opts.builder) throw new Error('--builder-tarball needs --builder');
const builder = await builderRelease(opts.builder, opts['builder-tarball']);
const installer = await fetchInstaller({ cacheDir: resolve(opts.cache) });
const electron = await electronVersionOf(installer.file);
log(`Linear ${installer.version}, Electron ${electron}, builder ${builder.version}`);

const pkgbuildPath = join(AUR_DIR, 'PKGBUILD');
const next = nextPkgbuild(
  await readFile(join(AUR_DIR, 'PKGBUILD.in'), 'utf8'),
  {
    pkgver: installer.version,
    builder: builder.version,
    electron,
    sha256_builder: builder.sha256,
    sha256_installer: await hashFile(installer.file, 'sha256', 'hex'),
    sha256_electron_x64: await electronSha256(electron, 'x64'),
    sha256_electron_arm64: await electronSha256(electron, 'arm64'),
  },
  existsSync(pkgbuildPath) ? await readFile(pkgbuildPath, 'utf8') : null,
);
if (next) await writeFile(pkgbuildPath, next);
console.log(next ? 'changed' : 'unchanged');
