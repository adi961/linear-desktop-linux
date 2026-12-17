import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextPkgbuild, readVersion, renderPkgbuild } from '../scripts/lib/aur.mjs';

const template = readFileSync('packaging/aur/PKGBUILD.in', 'utf8');
const values = {
  pkgver: '1.32.10',
  builder: '0.5.0',
  electron: '44.12.0',
  sha256_builder: 'a'.repeat(64),
  sha256_installer: 'b'.repeat(64),
  sha256_electron_x64: 'c'.repeat(64),
  sha256_electron_arm64: 'd'.repeat(64),
};

test('the PKGBUILD template renders every placeholder', () => {
  const pkgbuild = renderPkgbuild(template, { ...values, pkgrel: 1 });
  assert.doesNotMatch(pkgbuild, /@[a-z0-9_]+@/);
  assert.match(pkgbuild, /s\|@EXEC@\|\/usr\/bin\/linear\|/);
  assert.match(pkgbuild, /^pkgver=1\.32\.10$/m);
  assert.match(pkgbuild, /^_electron=44\.12\.0$/m);
  assert.match(pkgbuild, /sha256sums_aarch64=\('d{64}'\)/);
  assert.throws(() => renderPkgbuild(template, { ...values, pkgrel: 1, electron: '' }), /missing: electron/);
});

test('pkgrel: 1 for a new Linear version, +1 for other changes, no change otherwise', () => {
  const first = nextPkgbuild(template, values, null);
  assert.deepEqual(readVersion(first), { pkgver: '1.32.10', pkgrel: 1 });
  assert.equal(nextPkgbuild(template, values, first), null);

  const newBuilder = nextPkgbuild(template, { ...values, builder: '0.5.1', sha256_builder: 'e'.repeat(64) }, first);
  assert.deepEqual(readVersion(newBuilder), { pkgver: '1.32.10', pkgrel: 2 });

  const newLinear = nextPkgbuild(template, { ...values, pkgver: '1.33.0' }, newBuilder);
  assert.deepEqual(readVersion(newLinear), { pkgver: '1.33.0', pkgrel: 1 });
});
