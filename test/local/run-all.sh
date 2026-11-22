#!/usr/bin/env bash
# One command for every local regression suite: bash test/local/run-all.sh
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
fail=0
run() { name="$1"; shift; echo "=== $name"; "$@" || { echo "--- $name FAILED"; fail=1; }; }
run batching-guidance-latch node "$DIR/batching-guidance.test.mjs"
run ptc-outcome-contract  node "$DIR/outcome-contract.test.mjs"
run hide-official-targets node "$DIR/hide-official.test.mjs"
run local-profile-seams node "$DIR/local-profile.test.mjs"
run client-seams node "$DIR/client-seam.test.mjs"
run ptc-outcome-guidance node "$DIR/outcome-guidance.test.mjs"
run worker-settlement    node "$DIR/settlement.test.mjs"
run next-step-guidance  node "$DIR/next-step.test.mjs"
run worker-budget        node "$DIR/worker-budget.test.mjs"
run identity-consistency node "$DIR/identity-consistency.test.mjs"
run ptc-outcome-total     node "$DIR/outcome-total.test.mjs"
run upstream-fixes        node "$DIR/upstream-fixes.test.mjs"
run panel-races           node "$DIR/panel-races.test.mjs"
run admission-ledger      node "$DIR/admission-ledger.test.mjs"
run worker-cases-replay   bash "$DIR/worker-cases/run-cases.sh"
run worker-case-asserts   node "$DIR/worker-cases/check-cases.mjs"
if [ "$fail" -eq 0 ]; then echo "=== overall PASS"; else echo "=== overall FAIL"; fi
exit "$fail"