#!/usr/bin/env bash
# Verify AegisFlow's smart-contract core: build the Daml packages and run the
# full Daml Script test suite (atomic DvP + selective disclosure + negatives).
#
# Self-contained: if the DPM toolchain is not already available it is fetched
# into ~/.aegisflow-dpm (userspace, no root / Nix / Docker needed).
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DAML_DIR="$REPO/cn-quickstart/quickstart/daml"
DPM_VERSION="3.5.2"

# --- ensure a DPM toolchain -------------------------------------------------
if command -v dpm >/dev/null 2>&1; then
  DPM=dpm
else
  DPM_HOME="${DPM_HOME:-$HOME/.aegisflow-dpm}"
  export DPM_HOME
  if [ ! -x "$DPM_HOME/bin/dpm" ]; then
    echo "▸ Fetching DPM $DPM_VERSION (userspace, one-time ~1.1 GB)…"
    mkdir -p "$DPM_HOME"
    arch=amd64; [ "$(uname -m)" = "aarch64" ] && arch=arm64
    os=linux; [ "$(uname)" = "Darwin" ] && os=darwin
    curl -fsSL "https://get.digitalasset.com/install/dpm-sdk/dpm-${DPM_VERSION}-${os}-${arch}.tar.gz" \
      | tar --strip-components=1 -C "$DPM_HOME" -xz
    DPM_HOME="$DPM_HOME" "$DPM_HOME/bin/dpm" bootstrap "$DPM_HOME"
  fi
  export PATH="$DPM_HOME/bin:$PATH"
  DPM="$DPM_HOME/bin/dpm"
fi

echo "▸ Building the cETH token + AegisFlow contracts…"
( cd "$DAML_DIR/aegisflow" && "$DPM" build )

echo "▸ Running the Daml Script test suite…"
( cd "$DAML_DIR/aegisflow-tests" && "$DPM" test )

echo
echo "✅ AegisFlow verified: cETH (CIP-0056), invoice factoring, and atomic DvP all pass."
