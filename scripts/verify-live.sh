#!/usr/bin/env bash
# AegisFlow — boot a REAL local Canton node, upload the DAR, and seed the demo
# book, all in one command. No Docker / Nix / sudo.
#
#   ./scripts/verify-live.sh          # boot + seed + verify, then tear down
#   ./scripts/verify-live.sh --keep   # boot + seed + verify, leave node running
#                                      # (for the BFF + frontend live stack)
#
# The node is Canton 3.5.6 via `dpm sandbox`: gRPC Ledger API :6865, JSON Ledger
# API v2 :7575 (unauthenticated dev mode). Storage is in-memory, so the book is
# re-seeded on every boot. See ledger/JSON-API-NOTES.md for the API details.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_DIR="${AEGIS_NODE_DIR:-/tmp/aegis-node}"
LEDGER_PORT=6865 ; ADMIN_PORT=6866 ; JSON_PORT=7575
KEEP=0 ; [ "${1:-}" = "--keep" ] && KEEP=1

APP_DAR="$REPO/cn-quickstart/quickstart/daml/aegisflow/.daml/dist/aegisflow-1.0.0.dar"
SEED_DIR="$REPO/ledger/seed"
SEED_DAR="$SEED_DIR/.daml/dist/aegisflow-seed-1.0.0.dar"
PORTS_FILE="$NODE_DIR/ports.json"
PID_FILE="$NODE_DIR/canton.pid"
LOG="$NODE_DIR/log/canton.log"

# shellcheck source=lib/dpmenv.sh
source "$REPO/scripts/lib/dpmenv.sh"

stop_node() {
  # kill the recorded launcher (dpm wrapper) if present…
  if [ -f "$PID_FILE" ]; then
    kill "$(cat "$PID_FILE" 2>/dev/null)" 2>/dev/null || true
    rm -f "$PID_FILE"
  fi
  # …but `dpm sandbox` forks a child `java` node that outlives the wrapper, so
  # kill the java process holding our ports too (comm check never matches this
  # shell; pgrep excludes itself).
  for pid in $(pgrep -f "canton-open-source-.*jar sandbox" 2>/dev/null || true); do
    [ "$(ps -o comm= -p "$pid" 2>/dev/null || true)" = "java" ] && kill -9 "$pid" 2>/dev/null || true
  done
  # wait (max ~20s) for the ledger port to be released before we rebind
  for _ in $(seq 1 40); do
    ss -ltn 2>/dev/null | grep -q ":$LEDGER_PORT " || return 0
    sleep 0.5
  done
}

# tear the node down on exit unless --keep
cleanup() { [ "$KEEP" -eq 1 ] || stop_node; }
trap cleanup EXIT

echo "▸ ensuring DARs are built…"
[ -f "$APP_DAR" ]  || ( cd "$REPO/cn-quickstart/quickstart/daml/aegisflow" && dpm build )
[ -f "$SEED_DAR" ] || ( cd "$SEED_DIR" && dpm build )

echo "▸ (re)starting Canton node…"
stop_node
mkdir -p "$NODE_DIR/log"
rm -f "$PORTS_FILE"
( cd "$NODE_DIR" && nohup dpm sandbox --dar "$APP_DAR" \
    --ledger-api-port "$LEDGER_PORT" --admin-api-port "$ADMIN_PORT" --json-api-port "$JSON_PORT" \
    --canton-port-file "$PORTS_FILE" --log-file-name "$LOG" --no-tty \
    >"$NODE_DIR/log/stdout.log" 2>&1 & echo $! >"$PID_FILE" )

echo "▸ waiting for readiness (JVM startup ~30-60s)…"
for i in $(seq 1 90); do
  [ -f "$PORTS_FILE" ] && break
  kill -0 "$(cat "$PID_FILE")" 2>/dev/null || { echo "✗ node crashed:"; tail -30 "$LOG"; exit 1; }
  sleep 2
done
[ -f "$PORTS_FILE" ] || { echo "✗ timeout waiting for node"; tail -20 "$LOG"; exit 2; }

echo "▸ seeding the demo book…"
( cd "$SEED_DIR" && dpm script --dar "$SEED_DAR" --script-name Seed:seed \
    --ledger-host localhost --ledger-port "$LEDGER_PORT" \
    --output-file "$REPO/ledger/parties.json" ) >/dev/null 2>&1

echo "▸ verifying seeded contracts over JSON Ledger API v2…"
OFFSET="$(curl -sf "http://localhost:$JSON_PORT/v2/state/ledger-end" | python3 -c 'import sys,json;print(json.load(sys.stdin)["offset"])')"
COUNT="$(curl -sf -X POST "http://localhost:$JSON_PORT/v2/state/active-contracts" \
  -H 'Content-Type: application/json' \
  -d "{\"filter\":{\"filtersForAnyParty\":{\"cumulative\":[{\"identifierFilter\":{\"WildcardFilter\":{\"value\":{\"includeCreatedEventBlob\":true}}}}]}},\"verbose\":true,\"activeAtOffset\":$OFFSET}" \
  | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')"

[ "${COUNT:-0}" -ge 10 ] || { echo "✗ expected >=10 active contracts, got ${COUNT:-0}"; exit 3; }

echo "✅ node up (gRPC :$LEDGER_PORT, JSON API v2 :$JSON_PORT), DAR uploaded, $COUNT contracts seeded, 9 parties."

if [ "$KEEP" -eq 1 ]; then
  echo "   node left running (pid $(cat "$PID_FILE")) — demo deals intact for the BFF/frontend."
  echo "   stop it with:  kill \$(cat $PID_FILE)"
  exit 0
fi

# Full verification (the E2E destroys demo state, so it runs only in CI mode).
[ -d "$REPO/server/node_modules" ] || ( cd "$REPO/server" && npm install >/dev/null 2>&1 )
echo "▸ BFF unit + integration tests (parties, JSON Ledger API v2 client)…"
( cd "$REPO/server" && npm test --silent )
echo "▸ atomic-DvP E2E proof (real ledger)…"
( cd "$REPO/server" && npm run e2e --silent )
echo
echo "✅ AegisFlow live-ledger verification PASSED — real Canton node, seed, JSON API v2 client, and atomic DvP."
