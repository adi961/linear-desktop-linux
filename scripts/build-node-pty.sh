#!/bin/sh
# Compiles node-pty for Linux on this machine (its architecture), for Linear's
# local terminal. node-pty ships no Linux binaries, and Linear's Windows build
# doesn't include it. It uses N-API, so one build works with every Electron
# version.
#
#   scripts/build-node-pty.sh [version]    default: the version in packaging/node-pty-version
#
# Writes vendor/node-pty-linux-<arch>/ (package.json, lib/, build/Release/pty.node).
# Needs Node.js, npm, python3, make and a C++ compiler. Release builds run in CI
# on Ubuntu 22.04, so the binary works with glibc 2.35 and newer.
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
version=${1:-$(cat "$root/packaging/node-pty-version")}
arch=$(node -p process.arch)
out="$root/vendor/node-pty-linux-$arch"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cd "$work"
# npm verifies the tarball against the registry's integrity hash.
npm pack --silent "node-pty@$version" >/dev/null
tar -xzf "node-pty-$version.tgz"
cd package
npm install --silent --ignore-scripts --no-audit --no-fund
npx --yes node-gyp@11 rebuild >/dev/null
strip --strip-unneeded build/Release/pty.node

rm -rf "$out.partial"
mkdir -p "$out.partial/build/Release"
cp -R package.json LICENSE lib "$out.partial/"
cp build/Release/pty.node "$out.partial/build/Release/"
rm -rf "$out"
mv "$out.partial" "$out"
echo "$out"
