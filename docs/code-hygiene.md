# Code hygiene checks

This checkout runs one check that is not about behaviour at all: it fails when code silences a
failure without saying why. Everything else in `npm run test:local` tests what the plugin does;
this one tests what the author decided.

```console
npm run check:catches          # same rule the suite enforces, standalone and instant
```

## The rule

A `catch` block that holds neither a statement nor a note is a failure nobody decided to hide.
Write the reason inside the block, where the next reader looks:

```js
try { await handle.close(); }
catch { /* a stream that will not close cannot change the answer */ }
```

A statement counts too — if the block does something, the reviewer can see the decision. The
check accepts the language clause (`catch { }`, `catch (error) { }`) and the promise form
(`.catch(() => { })`), and it pairs braces rather than matching lines, because `}).catch(() => {`
opens a block on a line that looks like it closes one.

## What it caught

Three separate degradations in one week came from blocks that held nothing: a host method called
detached from its instance (the real service has private fields, so `this` was `undefined`), a
`setTimeout` delay past the signed 32-bit range (Node fires those after one millisecond), and a
cache field that had never been written and read as "no". Each one kept working and kept lying for
hours or days. The survey that followed found 82 silent catches in `lib/` and `bin/`, of which nine
had no note at all; all nine now carry one.

## When silence really is the answer

`bin/silent-catch-allowlist.json` exists for the case where the reason cannot live at the call site
(a generated snippet, a block inside a string). Each entry names the file, the normalized source
line and why. An entry that no longer matches anything fails the check too — a pin that outlives
its reason is the same lie in a different place. The list is currently empty.

## What it does not cover

Measured, not assumed: 35 `.then(` calls in `lib/` and `bin/`, 28 of them single-argument, 15 of
those already chained into `.catch(`/`.finally(`, and the remaining 13 all assign or return the
promise so a rejection reaches the caller that awaits it. There are no
`process.on('unhandledRejection')` handlers in this checkout. A one-argument `.then(` is therefore
not a reliable signal: it cannot tell "the caller will see this" from "this is lost". The check
stays on the shape that can be decided locally — the block.

## 中文摘要

`npm run check:catches`（`bin/check-silent-catches.mjs`）只守一条规矩：既不做事也不写理由的 `catch`
块不放行。理由写在块内，语句也算数；语言子句与 promise 形式都认，按花括号配对定位而不是按行匹配。
`bin/silent-catch-allowlist.json` 是「理由确实没法写在调用处」的出口，目前为空；钉子失效同样失败。
它不覆盖 `.then(` 少一个参数这种形状：实测 35 处 `.then(`、28 处单参数、其中 15 处已接 `.catch`/`.finally`，
剩下 13 处都把 promise 赋值或返回给 await 它的调用方，全仓也没有 `process.on('unhandledRejection')`，
所以那不是可靠的「被骗信号」，这条检查只守能就地判断的形状。
