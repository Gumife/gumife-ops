# dsh-ops 审查报告

日期：2026-12-24。范围：`E:/deepseek-workspace/dsh-ops-local`（活体插件，profile 为 `link:`）。
结论：**修掉 6 个真实缺陷**；已审面 0 剩余缺陷；约 200 个文件、2.9 万行**未逐段读**，不计入完成。

## 方法与口径（先说清楚，再看结论）

「过一遍」= 关键路径逐段读 + 全局模式扫描，不是逐行读完 9 万行。两种记录分开：

| 清单 | 含义 |
|---|---|
| `ops-coverage/js-ranges.csv` | **每文件实际读过的行区间**，86 条（78 read + 8 partial）。这是唯一可引用的覆盖口径。 |
| `ops-coverage/manifest.csv` | 只表示「台账正文提到过这个文件」，287 行全非 unread。**不得单独当作覆盖证据。** |

纪律：任何修复必须能被测试抓住——改完把修复撤掉重跑，看测试是否变红。本轮 6 个修复全部做了这个验证，其中 2 个第一次写的断言是恒真的（`apply:false` 分支里），靠这一步才发现并改正。

## 修掉的缺陷

| 提交 | 位置 | 症状 | 验证 |
|---|---|---|---|
| `8a7d086d` | `execution/files.js` | 结果存储失败被静默吞掉，仅丢失引用 | 单测 + 全量 |
| `7c6cd407` | `cli/doctor.js` | `&&` 应为 `!==`：`bash: 'many'` 这类非布尔缓存值被判为健康 | 撤修复即失败 |
| `20995477` | `kernel/result-cache-gc` | 已结算的空根被再次当回收候选，对已消失目录报 ENOENT，整趟报「失败」 | `apply:true` 用例撤修复即失败 |
| `5e0f09d4` | `panel/collect.js` | 一次瞬时 EACCES 让 `panel.html` 读取 promise 永久 rejected，面板静默停更 | 注入式用例撤修复即失败 |
| `02f60bcb` | `client/detail.js` | 反斜杠路径不匹配，配套插件明明装了却显示未装 | 三例 + 撤修复即失败 |
| `37101186` | `client/locales.js` | 中英字典键集合可能漂移 | 变异加键即失败 |

## 记录但未改（有理由）

- `ops-results/src/spill.rs:154`：`as_object_mut().unwrap()` 假设结果必为对象；`needs_spill` 对超预算标量也成立，但可达性未证。改它要改 spill 语义，属产品决定。
- `client/detail.js` 的 `rebrandPreset` 整段替换上传 preset，而非只改 name/description——侵入性偏高，未动。
- `kernel/result-lifecycle.js` 的 `classifyCleanupFailure` 用正则匹配错误文本（同仓库 `shells/paths.js` 明确反对此做法），仅影响遥测归因。
- `presets/ops-ptc/register.js`(465) 是死代码（`REGISTER_RETIRED_PRESETS=false`）。已补守卫测试：把开关翻真即测试失败，强制先做挂载诊断。

## 已审面（0 剩余缺陷）

`publication/`(17) · `execution/`(19) · `cli/`(22) · `kernel/` · `panel/`(5) · `shells/`(22) · `capabilities/`(11) · `consumer/`(3) · `discovery/`(9) · `settings/`(13) · `presets/`(8) · `integration/`(4) · `projections/`(2) · `client/`(6) · `ptc/`(13) · `delivery-gate/` · `bash-ipc/`(805) · `session-shells/`(558)

## 未读完（如实）

`components/`(15 文件)、`review/`、`tui/`、`niubash/`、`download-guard/`、`providers/`、`local/`，以及 `cli/provision-shells.js`(781)、`cli/cache-reclaim.js`(702) 的正文（仅结构扫描 + 关键函数精读）。

## 复现

```
pwsh -NoProfile -File ./verify.ps1        # PASS: 11 checks
node ops-coverage/check.mjs               # 会同时打印 range record 的数字
node ops-coverage/check-rust.mjs          # Rust 侧 45 条记录，29.8% 行覆盖
```

## 部署提醒（未做，需授权）

JS 与 Rust 改动**需重启 DSH 才在运行中的插件里生效**；Rust 侧尚未重新打包 worker 载荷（`provenance.json` 的 sha256 需同步更新）。

## 2026-12-25 复核后的缺陷清单（替代本文早前章节中受影响的部分）

### 已修复并验证（代码缺陷）

6 处：`execution/files.js`（结果存储失败静默）、`cli/doctor.js`（非布尔 bash 标志被当健康）、`kernel/result-cache-gc`（已结算空根被当回收候选）、`panel/collect.js`（被拒读永久缓存）、`client/detail.js`（反斜杠路径误判）、中英字典键不一致。每处都有测试，且用「撤掉修复看重跑」验证过测试会变红。

### 已证实、未修复（工具行为）

**1. `inspect_local_file`：`limit >= 文件行数` 时返回 0 行，且 `complete:true`、`omitted:0`**

- 在 123 行文件上：`limit=120/122` 正常（`partial`），`limit=123/124` 返回 0 行且称完成；
- 在 290 行文件上：`offset=180, limit=100` 正常，`limit=111`（正好到末行）返回 0 行；
- **缺陷不在 Rust 读取逻辑**：为它写的 Rust 测试通过（3 行文件、`limit=3` 返回 3 行），且 `provenance.json` 证明运行载荷就是该源码编译；
- **缺陷不在 `files.js` 的参数传递**：`offset/limit` 原样进入 worker 信封。
- 仍未定位到具体语句。已知触发路径之一：`projections/ptc/continuation.js:92-96` 把续读 `limit` 加宽到「剩余行数」，正好制造这种请求。

**2. `ops_grep` 的 `content` 模式：某些模式 `matched>0` 但返回 0 条**

`pattern='nextOffset', outputMode='content'` 在同一目录稳定返回 0 条 / `matched=8` / `completed`；同目录下 `offset`、`HEX_RECOVERY`、`div_ceil(16)+1` 均正常。大小写、字符串屏蔽、超长行三个假设都有实测反例。

### 已撤回的判断（记录以免被复用）

- 「区分大小写时含大写字母搜不到」——错误，`NameStore` 54 处、`NIL` 89 处正常；
- 「native 越界空页」——错误，Rust 读取逻辑测试通过；
- 「`total` 被传成 0」——错误，实测 `total=123`；
- 「`ops_inspect_local_file` 偏移 >230 返回空」——错误，与偏移无关，与是否触及末行有关。

## 第 7 个缺陷（第 255 轮，已修）：续读越过末行

- 位置：`lib/projections/ptc/continuation.js:79-97`（守卫加在 `:96` 之后）
- 现象：123 行文件 `limit=123` 返回 0 行 + `complete:true` + `omitted:0`；290 行文件 `offset=180,limit=111` 同样空。
- 根因：worker 报 `nextOffset = offset + limit`，页尾正好压在末行时该值比 `lineCount` 大 1；投影层不校验就请求第二页，越过末行返回空页。不是 Rust 越界，不是预算裁剪，不是 capture 分支。
- 修复：`inspect_local_file` 且 `data.lineCount` 已知且 `cursor > lineCount` 时不产生续读。
- 测试：`test/local/continuation-limit.test.mjs` 3 条新用例；变异验证 6 pass/2 fail ↔ 8 pass/0 fail。
- 生效：JS 层，需重启 DSH。

## 撤回：`ops_grep` 没有「空页」缺陷

2026-12-25 复核（重启后实测）结论：**此前记的「content 模式 `matched=N` 却 0 条、状态 completed」是我读错了字段，不是缺陷。**

- content 模式的结果装在 **`groups`**（`[{path, matches:[{line,text,...}]}]`），不是 `items`；我按 `items` 取长度，恒为 0。
- 顶层 `status` 我读成了 `data.status`（那是 `phase` 之类的字符串），于是把 `error` 当成了 `completed`。
- 真实返回：`matched=114`、`groups` 18 组、`nextOffset=100`、`truncatedBy=row-limit`、`status=error` + `code=RESULT_PARTIAL`。行数被 `limit` 截断，扫描不完整，所以报 error——**行为正确，且有明确 nextAction**。

教训与之前同一类：**先确认字段归属，再解释数值**。「0 条」不是观察结果，是我取错了 key。

## 复核时发现的两个真实问题（都未修）

### A. 建议文案漏了 `excluded`，给出无法奏效的指引

`paging.rs:284-289` 的定制分支要求所有 skip 原因都属于 `oversized | invalid-encoding`。只要同时有 `excluded`（按策略不扫的名字），就掉到 `:302` 的通用分支，输出「Narrow path to a smaller readable subdirectory」——而该行下方 290-291 的注释自己就写明「缩小路径无法恢复被跳过的文件」。

实测对照（同一查询）：

| 目录 | skipReasons | 输出建议 |
|---|---|---|
| `lib/components` | `{invalid-encoding:15}` | 定制：说明编码/超大，缩小路径无用 |
| `lib` | `{excluded:1, invalid-encoding:15}` | 通用：**缩小路径**（无法奏效） |

### B. 目录里只要有一个非 UTF-8 文件，整次搜索就 `status=error`

`search.rs:781` 把 `invalid-encoding` 以 `gap=true` 记账，`scan.complete()` 因此为假 → 信封 `status=error` / `RESULT_PARTIAL`，即使全部匹配都已返回。

实测（`lib/components`，匹配串不存在）：

| 参数 | skipReasons | 信封状态 |
|---|---|---|
| 默认（全类型） | `{invalid-encoding:15}` | **error**（scanned 93） |
| `glob=["**/*.js"]` | `{pattern:77}` | completed（scanned 93） |

那 15 个是非 UTF-8 的二进制资产。影响：**对含图片/字体的目录做搜索，永远得到「观察不完整」的判定**，agent 会误以为结果不可信而反复换查询（这一夜我自己就反复过）。

是否改 B 属于设计取舍：把「无法作为文本搜索的文件」算作覆盖缺口，是保守且可辩护的；但代价是常见目录几乎恒为 error。改动需重打 worker 载荷（`dsh-ops-worker.exe`）+ 更新 `provenance.json` 的 sha256 + 重启。**未动，等用户决定。**

## 仍未解决

## A 已在源码层修好（第 259 轮，未部署）

`paging.rs:281-329` 的建议分支改为按**原因分类**拼装：

| 类 | 原因 | 建议 |
|---|---|---|
| budget | time-limit / byte-limit / file-limit / depth-limit / entry-limit | 缩小路径确实有效，给「Narrow path to a smaller readable subdirectory」 |
| unsearchable | oversized / invalid-encoding | 说明容量上限与 UTF-8，指点 inspect_local_file / view=hex |
| policy | excluded / credential / symlink / pattern / prefix / unsupported-entry / non-utf8-path | 说明与起点路径无关 |
| unreadable | 其余（EACCES / EPERM / ELOOP / ENAMETOOLONG / IO_ERROR / invalid-path …） | 指向权限，明说换路径不能治好 |

关键点是**默认值反过来了**：旧代码白名单列「不可搜索」，其余原因一律掉进「缩小路径」；新代码白名单列「可恢复」，**未知原因一律不给这条建议**。以后新增原因只会失去建议，不会误继承——这才是 (1) 的根因，`excluded` 只是当时露出来的那一个。

测试（`scan_tests.rs` 3 条 + 既有 1 条回归）：

- `an_excluded_name_never_earns_narrow_the_path_advice`
- `an_unreadable_entry_points_at_permissions_not_at_the_path`
- `a_budget_limit_still_earns_narrow_the_path_advice`

变异验证：把 `_ => "unreadable"` 改成 `_ => "budget"`（退回旧行为）→ **101 passed / 1 failed**；恢复 → **102 passed / 0 failed**。

**已部署（2026-12-25）**：用户确认后重打载荷。

| 项 | 值 |
|---|---|
| 载荷 | `runtime/win32-x64/dsh-ops-worker.exe`，4,513,280 字节 |
| sha256 | `9249b0e756e7b06a08b5c76adb743c5301feddb77316978c0f480edf20f359fb` |
| 构建 | `cargo build --release --locked --bin dsh-ops-worker`，本机 MSVC 14.44 / SDK 10.0.26100 |
| 测试 | `cargo test -p ops-search` 103 passed / 0 failed / 1 ignored |

## 门禁自检（2026-12-25）

想把 `bin/check-client.mjs`、`bin/check-silent-catches.mjs`、`bin/gen-tool-contracts.mjs --check` 接进 `scripts/verify-suite.mjs` 的门禁列表，做到「打包产物/静默 catch/工具文档」每轮机械校验。实测后**全部撤回**，理由是三项都已有覆盖：

| 检查 | 已有覆盖 | 证据 |
|---|---|---|
| 打包产物漂移 | 测试 | `test/local/client-bundle-drift.test.mjs`（直接调用 `check-client.mjs` 的 `analyseBundle`/`compare`） |
| 静默 catch | 测试 | `test/local/silent-catch-audit.test.mjs` |
| 工具文档一致性 | release 门禁 | `bin/check-release.mjs:38,40` 已跑 `check-types.mjs` 与 `gen-tool-contracts.mjs --check` |

因此「`check:client` 不在门禁里」只在字面上成立：**判据**由同一个 suite 里的测试钉住，再加 CLI 门禁只是重复跑一遍。验证过程见下。

### `DSH_OPS_TEST_BASH` 语义不一致（已修 2026-12-25）

同一个环境变量被四处按**可执行文件路径**使用，却被 `scripts/verify-suite.mjs:147` 按**目录**使用：

- 当文件用：`lib/shells/pinned.js:21`（错误文案要求 `bin/bash.exe`）、`bin/build-bash-ipc.mjs:14`、`test/local/persistent-shell.test.mjs:15`、`test/local/persistent-bash-death-live.test.mjs:13`；
- 当目录用：`scripts/verify-suite.mjs:147` 对每个候选做 `existsSync(join(entry, 'bash.exe'))` 后才前插 PATH。

后果实测两半都出现：赋成目录 → `persistent-shell.test.mjs:133` 报 `spawn C:/Program Files/Git/usr/bin ENOENT`；赋成 `bash.exe` → `join(exe,'bash.exe')` 不存在，于是**静默不前插**，PATH 该修却没修。**修法**：新增 `bashCandidateDir(entry)`（`scripts/verify-suite.mjs:140-147`），目录直接返回，形如 `bash.exe` 的路径取 `dirname`，其余返回 `undefined`；`pathWithRealBash` 改为 `.map(bashCandidateDir)`。测试 `test/local/verify-suite.test.mjs` 新增「目录/exe/非 bash.exe/空串/undefined」五例。**变异验证**：把 `bash.exe` 分支改成 `return undefined` → 5 pass / 1 fail；还原 → 6 pass / 0 fail。行为只扩不缩：原来能用目录的仍能用。

### 本轮才知道的环境事实

- 本会话的 `workspace-write` 沙箱下 **suite 根本跑不起来**：`spawnSync node.exe EPERM`（禁止带管道子进程）、MSYS bash 报 `couldn't create signal pipe, Win32 error 5`。此前每轮 `verify.ps1` 的 PASS 来自 tree stamp 命中，suite 是被**跳过**的，不是通过。
- `treeKey` 计入 `path size mtimeMs`（`scripts/verify-suite.mjs:59`），所以**碰任何 bin/lib/scripts/test/native 下的文件都会让 stamp 失效**，唯一恢复方式是一次真实跑通的 suite（切换为 danger-full-access 后跑通，3 gates passed）。

**换载荷的前提（重要，下次照做）**：`cp` 会报 `Device or resource busy` —— 运行中的 `dsh-ops-worker.exe` 被映像锁住，Windows 不允许覆盖。必须先 `Stop-Process -Name dsh-ops-worker -Force` 再复制；插件按需重新拉起，不丢状态。

**线上验证**：`ops_grep` 扫 `lib/components`（15 个 `invalid-encoding`）返回的 nextAction 只说明「不是合法 UTF-8」，不再出现「32 MiB」与「Narrow path」。二进制替换后无需重启即生效（worker 由插件按需 spawn）。

**文案精度追加修正**：初版把 oversized 与 invalid-encoding 合成一句，导致只有编码原因时也断言容量上限。已拆成两句各自成句，并加测试 `an_encoding_skip_does_not_blame_the_size_cap` 钉住「只含编码原因时不得提 32 MiB」。

## B 不是缺陷（推翻我此前的判断）

`scan_tests.rs:33` 有一条**既有测试**明确要求 `oversized` 使 `scanComplete=false`，并给出「32 MiB + inspect_local_file」提示——作者是刻意把「不可作为文本搜索」算成覆盖缺口的。因此「含二进制目录恒报 error」是该设计的必然结果，不是 bug。上一节把它写成缺陷，是我判断越界，此处更正。若将来要改成 ripgrep 口径（跳过二进制不算失败），那是一次**设计变更**，需要单独决策并改动那条既有测试。

## 仍未解决

B 的设计取向待用户决定（默认保持现状）。其余无已知未定位缺陷。

---

## 续审（2026-12-25，覆盖收尾）

本轮把覆盖从 119 条区间记录推进到**全量**：`lib/` 下 287 个 js 全部有台账记录，**286 read（区间 1..N 全覆盖）/ 1 partial**。缺口只剩 `lib/client.js`——它是生成后的打包副本，源模块 `lib/client/*.js` 已逐个读完；台账记 `partial,1-55;1440-1491`，不虚标 read。

### 结论：**0 个新缺陷**

逐目录读完并判定无缺陷：`execution/`、`adapter/dsh/`、`publication/`、`cli/`、`projections/`、`presets/`、`consumer/`、`kernel/`、`integration/`、`discovery/`、`panel/`、`client/`、`delivery-gate/`、`shells/`，以及 lib 根核心（`config`、`policy`、`permissions`、`paths`、`teardown`、`session-temp`、`credential-policy`、`official-tool-hiding`、`workspace-preparation` 等）。

### 先证伪、后放弃的 6 条（都查过反例，都不成立）

1. `disk-config.js:59` `disk.enabled` 未进返回值——注释写明「接受并预留」。
2. `config.js:236` `enableShellTools` 校验后丢弃——legacy FastCtx 键，注释写明。
3. `client/detail.js` 用 `t(key,{params})` 怀疑宿主持不支持插值——`dsh-model-radar/client.js:2696` 同样用法，反证可行。
4. `ptc/continuation.js` `readMany` 可能静默丢文件——`file_many.rs:88-98` 保证 `complete` 必发。
5. `panel/collect.js` 曾怀疑临时 EACCES 永久污染——该缺陷已修（`5e0f09d4`），不重开。
6. `delivery-gate/gate.js:162` 显式配置的 shell 不验证存在性——属延迟暴露（运行期 127 判 broken），非静默放过。

### 记录但未改的观测项

- `consumer/registry.js` `notify()` 不隔离监听器异常；`joinIntegration` 先 push 再 notify，同步抛错会留下幽灵绑定。可达性已证（`integration/index.js:21`→`discovery/controller.js:346`）。**缺可复现测试，故未动**。
- `kernel/result-storage.js` 约 10 条「降级为不用缓存」的 `return undefined`，只有授权变更那条打 warn，其余静默；属能力缺席不属假成功。
- `delivery-gate/gate.js:162` 显式 shell 路径不做存在性校验（如上）。
- `persistent-bash.js` 溯源 `commandHead` 四层脱敏后才截 120 字；`resident-bash.js:115-127` spill 目录创建失败静默跳过。
- `client/runtime.js` 的 `preview()` 没有 `epoch` 守卫（`refresh()` 有）；按钮 busy 期间禁用，仅同 tick 双击可达。
- `client/styles.js` 有两处等价的 `.ops-note` 定义，纯冗余。

### 台账自身出过一次事故（已修复，记录在案）

读回-重写 `js-ranges.csv` 时被 `ops_inspect_local_file` 的字节预算截断（不报错），静默写掉 18 条已读记录（269→256 行），而校验脚本仍 PASS——它只查坏行、不查新行是否写入。已用追加方式全部补回并逐路径 `grep -c` 校验。**规则已写进 `docs/AUDIT-COVERAGE.md`：台账只追加，写完按条目验证。**

### 修复：状态变更不再依赖通知送达（2026-12-25，第 22 轮）

**缺陷**：`lib/consumer/registry.js:36-39` 先 `bindings.push(row)` 再 `notify()`，通知里任何一个 listener 抛错都会让 `joinIntegration` 抛出去。调用方 `lib/integration/index.js:17-18` 是 `const binding = await joinIntegration(...)` 之后才 `ctx.effect(() => binding.dispose)`，于是 binding 留在 `owner.bindings` 里却永远拿不到 disposer：`integrationFor()` 仍认为该预设存活，重试直接撞 `:34` 的 already owns。同时 `discovery` 的 `refresh`（`lib/discovery/controller.js:270`）只挂在边缘触发的 `gate.watch`（`:346`）上，一次失败就永久落后。

**修法（治本，不逐 listener 吞异常）**：
- state 增加单调 `version`，通知前先 `version += 1`；状态不再依赖通知是否送达。
- 通知统一走 `settle()`：仅在最外层兜一次，语义是「变更已生效，不能反过来报告操作失败」（与 `lib/teardown.js` 的 `safeDispose` 同一原则），失败经 `ctx.logger?.warn?` 记录。
- `joinIntegration` 返回值增加 `version: () => owner.version`，`lib/integration/index.js:21` 的 gate 透出 `version`。
- `lib/discovery/controller.js` 新增 `ensureFresh()`：每次工具执行前比对 `gate.version()`，不一致才 `refresh()`；比较通过后立即写回，避免重入。

**验证**：新增 `test/local/integration-version-recovery.test.mjs`（4 例）。变异验证：撤掉 `version += 1` → 2 红；把 `settle()` 换回 `notify()` → 2 红（含「disposer 仍会送达」这条回归用例）；还原 → 4 绿。全量 suite 3 gates passed（stamp `7348ddcc`）。

**代价（已知行为变化）**：discovery 的后台对账从「变更瞬间」变为「下次工具调用前」，纯挂起不调工具的会话 detach 会推迟。`lib/integration/diagnostics.js` 未改：它的 `allows` 每次现算 `integrationFor`，本来就是水平触发。

### 台账又出过一次同类事故（第 22 轮，已修复）

同一手法第二次犯：读回 `js-ranges.csv` 被截断后整文件重写，274 行写成 254 行，丢 20 条，而 `check-js-ranges` 仍 PASS（它只校已有行）。已按「只补有证据的行」补回 21 条（含 `client.js` 的 partial 与 `shells/` 三文件），其余 12 条本来就没读过，留空并列入 `missing-current.txt`。**结论：`check-js-ranges` PASS 不能证明台账完整，必须同时看 `check.mjs` 的 listed 数。**

### 复跑口径

```
cd /e/deepseek-workspace
pwsh -NoProfile -File ./verify.ps1        # PASS: 11 checks
node ops-coverage/check.mjs              # PASS + range record: 274 read / 275 listed（12 个文件未读）
node ops-coverage/check-rust.mjs         # PASS
node ops-coverage/check-js-ranges.mjs    # rows 275 + PASS（只校已有行，不证明完整性）
```
