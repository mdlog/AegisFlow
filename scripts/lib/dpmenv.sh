#!/usr/bin/env bash
# Ensure `dpm` (DPM 3.5.2 → Canton 3.5.6, Daml 3.5.2) is available WITHOUT Nix,
# Docker, or sudo.  Usage:  source scripts/lib/dpmenv.sh
#
# Preference order (first hit wins):
#   1. dpm already on PATH
#   2. an explicit $DPM_HOME
#   3. an already-extracted userspace SDK (scratchpad / /tmp/aegis-dpm) — fast
#   4. bootstrap from the cached tarball (~/.dpm-dl/dpm-sdk.tar.gz) into /tmp
#
# The SDK is ~3.7 GB; it is always placed under /tmp (ample space) and never on
# /home (low space). Set DPM_TARBALL to override the cached-tarball location.

if command -v dpm >/dev/null 2>&1; then
  return 0 2>/dev/null || exit 0
fi

_aegis_use_dpm() {
  if [ -x "$1/bin/dpm" ]; then
    export DPM_HOME="$1"
    export PATH="$1/bin:$PATH"
    return 0
  fi
  return 1
}

# 2. explicit DPM_HOME
if [ -n "${DPM_HOME:-}" ] && _aegis_use_dpm "$DPM_HOME"; then
  return 0 2>/dev/null || exit 0
fi

# 3. already-extracted userspace SDK (survives across sessions if present)
for _d in /tmp/aegis-dpm/dpm /tmp/claude-*/*/*/scratchpad/dpm; do
  if _aegis_use_dpm "$_d"; then
    return 0 2>/dev/null || exit 0
  fi
done

# 4. bootstrap from the cached tarball
_tarball="${DPM_TARBALL:-$HOME/.dpm-dl/dpm-sdk.tar.gz}"
_dest="/tmp/aegis-dpm/dpm"
if [ ! -f "$_tarball" ]; then
  echo "dpmenv: no dpm on PATH and no tarball at $_tarball" >&2
  return 1 2>/dev/null || exit 1
fi
echo "dpmenv: bootstrapping DPM SDK into $_dest (one-time, ~3.7 GB) …" >&2
mkdir -p "$_dest"
tar --strip-components=1 -C "$_dest" -xzf "$_tarball"
"$_dest/bin/dpm" bootstrap "$_dest"
export DPM_HOME="$_dest"
export PATH="$_dest/bin:$PATH"
