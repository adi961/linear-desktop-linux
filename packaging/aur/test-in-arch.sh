#!/bin/sh
# Builds packaging/aur/PKGBUILD in a clean Arch Linux container, checks it with
# namcap, installs it, starts Linear (on a virtual display) and removes it
# again. Writes packaging/aur/.SRCINFO for the PKGBUILD that passed.
#
#   packaging/aur/test-in-arch.sh [builder.tar.gz]
#
# builder.tar.gz: an unreleased builder (scripts/package-builder.sh) to use
# instead of downloading the release; the PKGBUILD's checksum must match it
# (scripts/aur-update.mjs --builder-tarball).
set -eu

dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
builder=${1:-}
mounts="-v $dir:/aur"
[ -z "$builder" ] || mounts="$mounts -v $(realpath "$builder"):/builder.tar.gz:ro"

# Chromium's sandbox needs user namespaces, which Docker's default seccomp
# profile blocks.
# shellcheck disable=SC2086
docker run --rm --security-opt seccomp=unconfined -e HOST_UID="$(id -u)" $mounts archlinux:latest bash -euc '
  pacman -Syu --noconfirm --needed base-devel namcap xorg-server-xvfb >/dev/null
  useradd -m builder
  export CARCH="$(uname -m)" # for sourcing the PKGBUILD below
  install -o builder -m644 /aur/PKGBUILD /home/builder/PKGBUILD
  cd /home/builder
  # shellcheck disable=SC1091
  deps=$(. ./PKGBUILD; echo "${depends[@]} ${makedepends[@]}")
  pacman -S --noconfirm --needed $deps >/dev/null
  if [ -f /builder.tar.gz ]; then
    builder=$(. ./PKGBUILD; echo "linear-desktop-linux-builder-${_builder}.tar.gz")
    install -o builder /builder.tar.gz "$builder"
  fi

  echo "== makepkg"
  su builder -c "makepkg --noconfirm" >/tmp/makepkg.log 2>&1 || { tail -40 /tmp/makepkg.log; exit 1; }
  grep -E "applied|done:" /tmp/makepkg.log
  pkg=$(ls ./*.pkg.tar.zst)
  echo "== namcap"
  namcap PKGBUILD "$pkg" || true
  pacman -U --noconfirm "$pkg" >/dev/null

  echo "== start Linear"
  status=0
  su builder -c "timeout 25 xvfb-run -a dbus-run-session /usr/bin/linear" >/tmp/linear.log 2>&1 || status=$?
  # 124: still running when the timeout ended it.
  [ "$status" = 124 ] || { tail -20 /tmp/linear.log; echo "Linear exited early ($status)"; exit 1; }
  [ -d /home/builder/.config/Linear ] || { tail -20 /tmp/linear.log; echo "Linear wrote no profile"; exit 1; }
  echo "Linear ran: $(ls /home/builder/.config/Linear | head -5 | tr "\n" " ")"

  pacman -R --noconfirm linear-desktop-linux >/dev/null
  [ ! -e /usr/lib/linear-desktop-linux ] && [ ! -e /usr/bin/linear ]
  echo "== removed cleanly"
  su builder -c "makepkg --printsrcinfo" > /aur/.SRCINFO
  chown "$HOST_UID" /aur/.SRCINFO
'
echo "== OK: $dir/.SRCINFO"
