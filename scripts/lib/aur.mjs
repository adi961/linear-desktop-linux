// The AUR package's PKGBUILD, rendered from packaging/aur/PKGBUILD.in.

const FIELDS = ['pkgver', 'pkgrel', 'builder', 'electron', 'sha256_builder', 'sha256_installer', 'sha256_electron_x64', 'sha256_electron_arm64'];

export function renderPkgbuild(template, values) {
  const missing = FIELDS.filter((name) => !values[name]);
  if (missing.length) throw new Error(`PKGBUILD values missing: ${missing.join(', ')}`);
  // Lowercase only: the template also passes on the desktop entry's @EXEC@.
  return template.replace(/@([a-z0-9_]+)@/g, (match, name) => {
    if (!FIELDS.includes(name)) throw new Error(`unknown placeholder ${match} in the PKGBUILD template`);
    return String(values[name]);
  });
}

// pkgver and pkgrel of a rendered PKGBUILD (null if there is none yet).
export function readVersion(pkgbuild) {
  const value = (name) => pkgbuild?.match(new RegExp(`^${name}=(\\S+)$`, 'm'))?.[1];
  return value('pkgver') ? { pkgver: value('pkgver'), pkgrel: Number(value('pkgrel')) } : null;
}

// A new Linear version starts at pkgrel 1; any other change to the package
// (a new builder, a template change) bumps pkgrel. Returns null when nothing
// changed.
export function nextPkgbuild(template, values, current) {
  const was = readVersion(current);
  const render = (pkgrel) => renderPkgbuild(template, { ...values, pkgrel });
  if (!was || was.pkgver !== values.pkgver) return render(1);
  if (render(was.pkgrel) === current) return null;
  return render(was.pkgrel + 1);
}
