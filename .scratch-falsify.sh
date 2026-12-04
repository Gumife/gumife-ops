#!/usr/bin/env bash
set -u
cd /e/deepseek-workspace/dsh-ops-local
F=lib/publication/replacements.js
for m in a b c; do
  node .scratch-mutate.mjs "$F" "$m" || break
  node test/local/prompt-dead-pointer.test.mjs > /tmp/f.out 2>&1
  code=$?
  echo "  mutant $m exit=$code fails=$(grep -c FAIL /tmp/f.out)"
  cp "$F.falsify-bak" "$F"
  rm -f "$F.falsify-bak"
done
node test/local/prompt-dead-pointer.test.mjs > /dev/null 2>&1
echo "restored exit=$?"
rm -f .scratch-mutate.mjs
