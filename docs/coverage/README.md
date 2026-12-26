# 覆盖台账快照

权威文件在工作区根：`ops-coverage/js-ranges.csv`。它不在本仓库里，也不受版本控制——
2026-12-25 它被整文件重写过两次（都是先被字节预算截断再写回），各丢了 18 和 20 条记录，
而 `check-js-ranges` 当时仍报 PASS。没有 git 就没法回退，只能手工补。

这个目录是每次审查收尾时的快照，唯一用途是给那份台账留一个可回滚的副本。

- `js-ranges.csv`：`lib/*.js` 每个文件的实读行区间。`read` 必须覆盖 `1..N`；
  `partial` 必须写明读了哪几段。**不得**把没读过的文件写成 `read`。
- `missing-current.txt`：尚未读过的文件清单。

更新方式：收尾时整份复制过来，不要在这里直接编辑；提交信息写清本次快照对应的覆盖进度。

`manifest-rust.csv`（191 行）：Rust 侧台账的同一形态快照。2026-12-26 达到 `read 191 / partial 0 / unread 0`（52,086 行，份额 100%）。JS 侧达到 `287 / 287` 全量 `read`（含 `lib/client.js`：中段 1–1491 已逐行读完，内嵌 12 个模块与各自源文件编译结果一致），因此这里不再保留空的待读清单。

`manifest-aux.csv`（306 行）：`lib/` 与 `native/*.rs` 之外文本文件的台账快照——`test/` 264 个、`bin/` 13 个、`scripts/` 9 个、`native/bash-ipc/` 3 个 C/C++，共 30,546 行。2026-12-25 达到 `read 306 / partial 0 / unread 0`（份额 100%）。逐文件依据（读了什么、看到哪些不变量）在 CSV 的 basis 列，由 `ops-coverage/check-aux.mjs` 校验行数、状态、`read X-Y of N` 区间，并要求每个非 unread 文件在 `docs/AUDIT-COVERAGE.md` 里被点名。

三张台账合计 **794 个文件 / 122,293 行**：JS 287 文件 38,933 行、Rust 191 文件 52,086 行、aux 316 文件 31,274 行。行数以各台账自己的 `countLines` 口径为准（末尾无换行的文件按实际行数计，不按换行符个数计）。`missing-current.txt` 保持为空。
