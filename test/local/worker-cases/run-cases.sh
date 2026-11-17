#!/usr/bin/env bash
# Replays the worker fixtures against the packaged native worker and writes out/*.json.
# Fixtures carry __REPO__ / __WORKSPACE__ placeholders, so the suite is path-independent.
# Usage: bash run-cases.sh    (override the executable with DSH_OPS_WORKER)
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$DIR/../../.." && { pwd -W 2>/dev/null || pwd; })"
WS="$(dirname "$REPO")"
W="${DSH_OPS_WORKER:-$REPO/runtime/win32-x64/dsh-ops-worker.exe}"
RES="$DIR/cases.resolved"
rm -rf "$RES"
mkdir -p "$RES" "$DIR/out" "$DIR/generated"
if [ ! -f "$W" ]; then echo "worker not found: $W" >&2; exit 2; fi
for f in "$DIR"/cases/*.json; do
  n="$(basename "$f" .json)"
  sed -e "s|__REPO__|$REPO|g" -e "s|__WORKSPACE__|$WS|g" "$f" > "$RES/$n.json"
  cat "$RES/$n.json" | "$W" > "$DIR/out/$n.json" 2> "$DIR/out/$n.err"
  echo "case $n exit=$? bytes=$(wc -c < "$DIR/out/$n.json")"
done
CASES_DIR="$RES" node "$DIR/mk-resume.mjs" || echo "mk-resume failed"
if [ -f "$DIR/generated/resume.json" ]; then
  cat "$DIR/generated/resume.json" | "$W" > "$DIR/out/resume.json" 2> "$DIR/out/resume.err"
  echo "case resume exit=$? bytes=$(wc -c < "$DIR/out/resume.json")"
fi
