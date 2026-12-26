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

- `ops-results/src/spill.rs:154` 的 `as_object_mut().unwrap()` —— **已修（2026-12-25）**。原判断写的是「改它要改 spill 语义，属产品决定」，读完整条链路后这个判断不成立：`needs_spill` 的判据里包含「超预算」与「clipped」，两者对**标量**也都可能成立，而标量没有 `items` 可丢——所以非对象原样返回是唯一诚实的选择，对象路径一字未动。dispatch 侧（`native/src/lib.rs:42` 的 `execute` 各分支）目前都返回对象，所以**可达性仍未从调用侧证明**；这里修的是「不把一类 panic 留在 pub 函数里」，不是修一个已复现的崩溃。两处测试在 `crates/ops-results/src/spill_tests.rs`：`an_oversized_scalar_comes_back_unchanged`（撤守卫即在 `spill.rs:157` panic）与 `a_read_only_overflow_is_refused_and_reported`（只读溢出必须报 `storageError: POLICY_DENIED` 并 `complete: false`）。载荷已按新源码重建，`runtime/win32-x64/provenance.json` 的 sha256 更新为 `6c24f62c…`，安装器校验回执一致才落地。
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
- 「`niubashPath` 只接受正斜杠、反斜杠路径会判成 git」——错误。`lib/client/row-schema.js:213` 的 `/(^|[\\/])niu\.exe$/i` 字符类里同时有反斜杠和正斜杠；实测 `E:\dsh-ops\shells\niu.exe` 与 `E:/dsh-ops/shells/niu.exe` 都返回 true，`niux.exe`、`niu.exe.bak` 返回 false。
- 「niubash 不在可选梯子里」——错误。运行时梯子的第一档就是 niubash：`lib/settings/runtime-contract.js:4` 的 `BASH_SOURCES = ['niubash','git']`，`lib/shells/resolve.js:162` 走 `niubashCandidates`，`lib/shells/manager.js:159-191` 按 `source === 'niubash'` 解析，判定函数是 `path.basename(file).toLowerCase() === 'niu.exe'`。只有设置界面的**显式执行器单选**限于 git（`lib/client.js:164` 的 `EXECUTOR_OFFERED = ['git']`，`lib/client.js:991` 用该常量隐藏 niubash 那一项）；「界面不能显式选」与「运行时不用它」是两件事。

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

- `consumer/registry.js` 的监听器循环——**已修（2026-12-25）**。原记录写的是「`joinIntegration` 先 push 再 notify，同步抛错留下幽灵绑定」，这半已由 `a564154c` 消掉：`version` 在监听器之前自增、`settle()` 兜底、disposer 照常返回。剩下的是循环本身没有隔离——第一个监听器抛错会跳过它之后注册的监听器，并跳过 `ctx.emit('dsh-ops/modes')`。现在每个监听器各自 try/catch 并走 `reportObserverFailure`。测试在 `test/local/integration-version-recovery.test.mjs` 第 5 条（修复前断言值 0 失败）；撤回修复即变红（4 pass / 1 fail），恢复后 5 pass。
- `kernel/result-storage.js` 源码里有 12 处 `return undefined`——**上一版把它写成「静默降级，属假成功」是过度表述，已更正**。读全文后的事实是：真正的违规（缓存根不是私有、不是本人所有、不是目录）会当场 `throw new Error('Result cache parent must be private and owned')`；那 12 处只表示「这台宿主上拿不到缓存」，例如没有 `sandbox` 服务、`prepareResultStorage` 未提供、`confined.enforcement` 不是 full/partial、授权变更。它们位于每次调用的热路径，逐条 warn 只会刷屏。**结论：不改**，理由是它是能力缺席而非假成功，且调用的答案本身不受影响。
- `delivery-gate/gate.js:162` 显式 shell 路径不做存在性校验（如上）。
- `persistent-bash.js` 溯源 `commandHead` **先脱敏、后截 120 字**——顺序是对的，截断只会缩短诊断，不会泄漏敏感值；剩下的影响仅「溯源可能被截到看不出原文」。**结论：不是缺陷，不改**。改截断规则要动持久 shell 的帧格式，收益只是诊断好一点，不值得。
- `lib/shells/resident-bash.js:115-127` 的 spill 目录创建失败**不是缺陷**：注释写明「spill 文件是优化，没有它答案被截断，这是诚实的，从不作为命令失败的理由」，而且截断会在结果里标出来。上一版把它并进「静默跳过」一并列举，属于误报，已拆出。
- `client/runtime.js` 的 `preview()` / `execute()` 缺顺序守卫——**已修（2026-12-25）**。`busy` 是 React 状态，同一 tick 内两次点击都读到 `false`，于是两个 preview 同时在飞；先发的 `plan()` 若后返回，会覆盖操作员正在看的那份计划。修法按本报告原先的判断执行：**新开 `planEpoch` 而非复用 `epoch`**——复用会让飞行中的 `refresh()` 结果被静默丢弃，页面停在旧快照上。现在 `epoch` 只管快照读、`planEpoch` 管 plan/execute，`finally` 也只在仍是当前 `planEpoch` 时才清 `busy`。测试载体是新增的 `test/local/client-preview-race.test.mjs`（jsdom + react-dom `act` 真渲染钩子）：三条用例分别证明「晚到的旧 preview 不覆盖新计划」「preview 不吞掉飞行中的 refresh」「旧 preview 不清新 preview 的 busy」；撤掉 preview 守卫即第一条失败，撤掉 planEpoch 分离即第二条失败。客户端 `react` 由宿主运行时提供，裸检出没有 React，该文件按缺失依赖跳过并打印安装命令（`npm i --no-save react react-dom jsdom`）。
- `client/styles.js` 有两处等价的 `.ops-note` 定义——**已修（2026-12-25，`d537d287`）**：后一条包含前一条的全部属性再加 `margin:0`，所以前一条永不生效。同时补了不变量测试「顶层单类规则不得重复声明」，修复前该测试报 `[.ops-note]`，修复后通过。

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
## Rust 侧审查完成（2026-12-25，190 文件 / 52,002 行）

`native/` 下 190 个 `.rs` 全部逐行读过，`check-rust.mjs` 输出 `read 190 / partial 0 / unread 0`、份额 100.0%、`claimed but not named: 0`。方法沿用 JS 侧：区间 + `basis` 记账，行数由 `check-rust` 判定。

**结论：没有发现需要修代码的缺陷。** 但记下 11 条真实观察，每条都写了位置与后果，均未改代码。

| # | 位置 | 观察 | 后果 |
|---|---|---|---|
| 1 | `ops-win-index/src/mft.rs:190` | 条目数超上限直接 `Err(Budget)` | 百万文件以上的卷冷扫描整体失败，而不是截断（mac/linux 同条件是 truncated） |
| 2 | `ops-win-index/src/mft.rs:340` | 冷扫描候选恒 `len: 0`、`modified_ns: None`，而 `len` 是 `u64` 非 `Option` | **0 在这里表示未知**，下游按“空文件”读会把冷扫描文件全显示成 0 字节 |
| 3 | `ops-win-index/src/changes.rs:145,186,357,389,405` | 重命名分支全表扫描 `paths`，且每批 `seed.paths.clone()` | 一次重命名 O(索引规模)，一批 N 次即 O(N×规模)；同文件已有 `walk_descendants` 可只走被移动子树 |
| 4 | `ops-mac-index/src/fsevents.rs`（整文件） | 能力完备但**未接入 `MacFsSource`** | macOS 上只有冷扫描，每次刷新走整棵树；测试注释明写 “M2 has not wired FSEvents yet” |
| 5 | `ops-win-index/src/winfs/error.rs:63-70` | `Fsctl(u32)` 对外是 `Io(Other)` | 具体 Win32 码在结构化错误里丢失，排障只能看日志 |
| 6 | `ops-index/src/query/order_tests.rs:108-150` | `size` 未知排最后（=最大），`modified` 未知排最前（=最小） | 两个哨兵方向相反且未在一处并列说明，按“未知统一置后”改会破坏既有测试 |
| 7 | `ops-index/src/snapshot/store.rs` | 代数单调性只由 `save_locked` 强制，`save` 无检查 | 绕过锁直接 `save` 可以让旧快照覆盖新快照 |
| 8 | `ops-win-index/src/changes.rs:231-245` | `paths` 是整卷 `known` 的子集 | `(None,None)` 分支里 `!known.contains(parent)` 几乎恒假，`skipped` 实际只在整卷都查不到时才增长 |
| 9 | `ops-index/src/index/name.rs:447` | `unlink_same` 用 `debug_assert_eq!` 校验链头 | release 构建下链不一致会静默改 head（有显式 panic 兜底，风险低） |
| 10 | `ops-mac-index/src/walk.rs:128` | 条目上限给 `truncated`，与 Windows MFT 的 `Budget` 相反 | 同一 `EnumBudget` 抽象在两个后端失败语义不同，上层无法统一处理 |
| 11 | `ops-linux-index/src/watch.rs:303` | `RenameMode::Any|Other` 用 `path.exists()` 判 Added/Removed | TOCTOU 启发式，“删除后立刻重建”会判成 Added |

**跨平台口径不一致（事实，非推断）**：条目数超上限时 Windows=`Err(Budget)`、macOS/Linux=`truncated=true`；期限到期三平台都是 `Err(Budget)`；深度超限三平台都是剪枝+`truncated`。是否对齐需要设计决定。

**已解决的悬念**：`Replay::Fsevents` 只存 `latest_event_id` 是否会让 macOS 漏事件 —— 不成立，丢历史的信号走批次（`dropped`/`event_ids_wrapped`），不依赖游标表达。

**一条被 `#[ignore]` 压住的回归**：`ops-files/src/file.rs` 两条“窗口结束在最后一行”的测试带过期 `#[ignore]`（注释写 known defect），实测去 ignore 后 35 passed / 0 failed —— 缺陷已不复现，但两条保护此前从未运行。已解除 ignore。

### 已解决的悬念：FSEvents 游标只存 latest_event_id 够不够（第 65 轮）

早前读 `ops_index::snapshot::cursor` 时记下一条未决疑问：`Replay::Fsevents` 只带 `latest_event_id`，「游标比保留窗口还旧」在该类型里不可表达，担心 macOS 上「看着同步、实际漏事件」。

读 `ops-mac-index/src/fsevents.rs` 后**该疑问不成立**：丢失历史的信号走**批次**而不是游标——`Batch` 带 `dropped`（`MUST_SCAN_SUBDIRS` / `USER_DROPPED` / `KERNEL_DROPPED`）与 `event_ids_wrapped`，`absorb` 在消费每条原始事件时累计它们。所以「太旧」在拿到事件的同时就被上层看见，不需要游标表达。该条从「待查」改为「已证伪」，不再是风险项。
```

### Rust 侧：两条被 `#[ignore]` 掩盖的回归测试已恢复（2026-12-25）

`native/crates/ops-files/src/file.rs` 里两条测试原本带 `#[ignore]`，注释分别是「known defect: a window ending on the last line returns an empty page」与「probe: does the capture branch empty the page」。本轮实测：去掉 ignore 后 `cargo test -p ops-files --locked` 得到 **35 passed / 0 failed / 0 ignored**，两条都通过（`test file::tests::a_window_that_ends_on_the_last_line_returns_every_remaining_row ... ok`、`... a_captured_page_that_ends_on_the_last_line_still_returns_its_rows ... ok`）。

**结论**：那个已知缺陷在当前 worker 上不再复现，两条 `#[ignore]` 属过期掩盖——它们让两条真实的回归保护长期不跑。ignore 已移除，两条测试回到常规 `cargo test` 覆盖内。

**边界**：我只能证明「当前实现通过这两条测试」，不能证明「当初的缺陷是被哪次提交修掉的」。若要追溯修复点，需要 `git log -S` 追 `paging.rs` 的分页收尾逻辑；本轮没做。

**工作树状态**：这两行删除目前未提交（`M native/crates/ops-files/src/file.rs`），随下一批一起提交。
## 待决：页面与运行时对执行器的口径不一致（2026-12-25）

**事实**

- 运行时（`lib/shells/resolve.js:159-183`）：win32 上无显式 `bashPath` 时取 `niubashCandidates(bundleRoot, env)` 的首个候选交给 `selectNiubash`，detail 为 complete pinned Niubash v1.5.0 portable payload；候选缺失即 fail-closed 报 missing，不回退 MSYS。
- 本机：`~/.dsh/dsh-ops/shells/niubash-prepared/66fc073…` 存在，即实际在跑随包 niubash。
- 页面（`lib/local/profile.js` 的 `EXECUTOR_OFFERED = ['git']`）：只给 git 一个显式单选；niubash 那一项被 `EXECUTOR_OFFERED.includes('niubash')` 关掉。

**已做**：把 `lib/local/profile.js:92-101` 的旧注释（自称 this fork runs the system Git Bash、Niubash present but unoffered）改成与 `resolve.js` 一致的表述；`node bin/build-client.mjs` 重烘后 `check-client` 报 11 模块与源一致；`client-seam`、`client-baseline`、`client-bundle-drift` 共 17 条测试全过。

**仍待决定**

- B：`EXECUTOR_OFFERED` 加 `'niubash'`，让操作员能显式选随包 payload。代价是前端可见变更，需重烘 bundle 并刷新页面；`parseSelection` 已支持 source=niubash，后端无需改。
- C：维持现状（页面只给 git，实际跑 niubash）。

## 台账口径缺陷（2026-12-25，已修）

`ops-coverage/check-js-ranges.mjs` 原来用 `split('\n').length - 1` 计行，对**末尾无换行**的文件少数一行，于是 `read` 的覆盖断言不再要求最后一行。实测 `lib/` 下 **10 个**文件属于这种形态（`ptc/compression-fold.js`、`ptc/config.js`、`ptc/disclosure.js`、`ptc/latch-log.js`、`ptc/lesson-latch.js`、`shells/bash-alias.js`、`shells/output-tail.js`、`execution/batch-advice.js`、`publication/change-batch.js`、`result-budget.js`）。

同一次比对还查出更严重的一处：`check.mjs` 只校验台账的路径集合，从不校验 `lines` 列是否等于磁盘，于是 `manifest.csv` 里已有 **20 行**数字腐烂（如 `consumer/registry.js` 记 44 行、实际 71 行）。这一列正是「合计行数」与「audited share」的分子分母，写错不会被任何门禁抓住。

修法：两个脚本改用同一个 `countLines()` 口径（末尾无换行仍算一行），`check.mjs` 增加「每行行数必须等于磁盘」的校验，并做了反向验证——把 `cli/doctor.js` 故意写成 519，`check.mjs` 立刻报 `cli/doctor.js: manifest says 519 lines, file has 520`，恢复后 PASS。两个台账已按磁盘对齐，JS 合计由 38,866 修正为 **38,876 行**（287 文件）。同时把 `client.js` 在 `manifest.csv` 里遗留的 `partial` 与「未逐行读」改成与 `js-ranges.csv` 一致的 `read`：中段确实读过，两本账不该各说一套。

## 魔数审计（2026-12-26，三路只读子代理 + 主审复核）

范围：`lib/`（286 源文件）、`native/crates/**/*.rs`、`test/**/*.mjs`。判定规则：**同值在多处需要 / 随环境变化 / 改了不会红** 三条之一才算问题；函数内自明常量、协议固定值、许可与版本 pin 不算。

### 已修（带证据）

| 项 | 位置 | 证据 |
|---|---|---|
| 常驻路径抄写输出预算 | `lib/shells/resident-bash.js` | 原 `STREAM_CAP = 64_000` 正好等于 `result-budget.js` 的 `2 × INLINE_BUDGET_CHARS`；改为引用 `SHELL_STREAM_CHARS`。提交 `d70fe32f` |
| 12 个测试内联 `131072` | `test/local/*.mjs` | 改为 `WORKER_OUTPUT_BYTES`（`lib/execution/protocol.js:11`）。提交 `d9b28473`；46 项 44 通过 2 跳过 |
| 磁盘/内存位表可能被“顺手统一” | `native/crates/ops-index/src/snapshot/format.rs` | Rust 守卫测试 + **JS 侧可执行副本** `test/local/snapshot-flag-parity.test.mjs`（41 行）。挪一位即报 `disk table keeps LOST_FOUND:1`。提交 `df9f204b`、`4b644e9f` |

### 判定为“不该动”（附理由）

- **`2^31-1` 五处**（`shells/constants.js:33`、`shells/persistent-shell.js:169`、`shells/resident-bash.js`、`execution/protocol.js:113`、`execution/resident.js:8`）：三处是 JS `setTimeout` 平台上限、一处是协议校验边界、一处是公开的 bash 超时上限。**数值相同但因果不同**，合并等于断言一个不存在的关系；正解是给平台上限建 leaf 常量，但需新增 `lib/*.js`（台账、导出预算、点名四处联动），收益低于风险，本轮不做。
- **`600_000` 两处**：帧截止与 worker 超时，语义不同。
- **`json-digest.js` 的 2 MiB**：与日志轮转同值，但语义是“大对象转摘要”，无共同需求。
- **`entry.rs:41` 的 `assert!(ENTRY_BYTES == 57)`**：编译期守卫，正确做法。
- **测试里的 `900000/15000/1200`、`30000/5000`**：对产品默认值的契约断言，产品一改就红。

### 已核实（原“未核实”清单，2026-12-26 逐条复核）

抽验期先说结论：子代理的数值**全部真实存在**，但它们给的“风险理由”有一条是错的（见 doctor 阈值）。下表是逐条复核后的判定。

| 项 | 位置 | 复核结果 | 判定 |
|---|---|---|---|
| 2 MiB 日志轮转 ×4 | `publication-ledger.js:21`、`ptc/latch-log.js:20`、`kernel/tool-usage.js:130`、`delivery-gate/verdict-log.js:22` | 四个独立日志各自的容量上限，语义相同 | 可合并，非缺陷 |
| 磁盘告警阈值 | `cli/doctor.js:31,33`（512 MiB / 1 GiB） | 子代理称“小盘永不告警、大盘误报”——**说反了**：绝对值阈值在小盘上更早触发 | 可接受（阈值是判断而非环境耦合） |
| 并发度 2 / 排队 8 | `kernel/call-budget.js:2,3` | 刻意限制本插件的 worker 占用量，注释写明不改宿主准入 | 可接受 |
| GC 512 根 / 2000 ms | `kernel/result-cache-gc.js:50,51` | 每 tick 扫描节奏，超时即让出 | 可接受（性能参数） |
| 坏宿主 TTL 10 min ×2 | `shells/resident-bash.js:42`、`shells/persistent-bash.js:22` | 常驻与持久两层各一份，机制不同值相同 | 可接受（重复但不同层） |
| 空闲退休 30 min ×2 | `execution/resident-client.js:13`、`shells/persistent-shell.js:27` | worker 池与 shell 池各一份 | 可接受（重复但不同池） |
| 30 秒解析超时 ×5 + 3 处硬编码文案 | `ops-documents/{lib,pdf,pdf_text,xml}.rs`、`ops-search/scan.rs:21` | **真问题**：改超时不改文案，错误信息开始撒谎 | 应修；本机 `cargo test` 不可执行，暂不改 |
| FILETIME 纪元差 ×2 | `ops-index/index/volume.rs:65`（i64）与 `ops-search/lib.rs:299`（u64） | **真重复**，跨 crate 且类型不同 | 应抽共享常量；同样受执行限制 |
| `WIDTH=16` 与 `BUDGET_BYTES` 同名不同值 | `ops-search/scan.rs:342,344`、`search.rs:960,963`（32 MiB vs 64 MiB） | **真陷阱**：同名不同值，grep 一次会拿到两个答案 | 应改名区分 |
| journal 三常量 | `ops-win-index/journal.rs:31,34,37` | 有注释、`CURSOR_BYTES` 配版本字节校验 | 可接受 |
| 外壳余量 512 / 1024 | `ops-files/file.rs:26`、`file_output.rs:31` | 语义不同：一个含响应头、一个含 JSON 余量 | 可接受 |
| `CAPTURE_BYTES = 10 MiB − 32768` | `ops-protocol/capture.rs:8` vs `ops-results/cache.rs:11` | **真耦合**：”捕获必须小于结果上限“只存在于这个减法里 | 应加断言 |
| 测试固定等待 | `test/local/` 32 个文件用 `setTimeout` | `read-large-window:45` 的 60000 是兜底 kill，不是等待 | 可接受 |

**结论**：30 条里 4 条判为真实缺陷（30 秒文案、FILETIME 重复、同名不同值、捕获上限耦合），其余为可接受的重复或刻意常量。**这 4 条都没改**——三条在 Rust 里，本机无法执行 `cargo test`（`link.exe` 被沙箱拒绝），改了就是没有验证的改动；第四条同样在 Rust。
### 环境限制（影响本报告可信度）

`cargo test` 在本机无法执行：`link.exe` 被沙箱拒绝（exit 1181），换 vcvars、把 TMP 指进仓库内均无效。Rust 侧结论**只来自 `cargo check --all-targets` 编译通过 + 源码阅读**，没有运行结果；位表那条已用 JS 副本补上可执行证明。

另：`%TEMP%` 间歇不可写（`mkdtemp` EPERM），含临时目录的测试会随机失败——`131072` 那次“4 个测试失败”即此因，非改动本身。跑测试时把 `TEMP`/`TMP` 指到工作区内即可。

### 后续修复（2026-12-26，cargo test 可执行后）

**先解决了“Rust 无法执行”这个前提**：链接失败 `LNK1181: cannot open input file 'kernel32.lib'` 的真因不是权限，而是 Windows SDK 被拆成两半——`um` 在 `10.0.26100.0`、`ucrt` 在 `10.0.22621.0`（都在 `E:\VS\sdk-libs`），vcvars 只认出其中一半。把 MSVC lib + 这两段一起放进 `LIB`、并把 MSVC `bin` 加进 `PATH` 后，`cargo test` 正常运行。

**基线是红的**：`cargo test --workspace` 首跑 `ops-protocol` 2 条失败——测试拿 `MAX_OUTPUT_BYTES`(128 KiB) 当默认预算断言，而默认是 `DEFAULT_OUTPUT_BYTES`(32 KiB)。这是过期断言；改测试、不改默认值（改默认值会静默改变运行时行为）。修后 17 passed。**这两条在此之前从未被人看见**，因为本机一直链接不上。

**四条真缺陷的处理**：

| 缺陷 | 处置 | 验证 |
|---|---|---|
| 30 秒超时与文案各写死 | `ops-documents` 新增 `PARSE_DEADLINE_SECS`，三处 `Duration::from_secs` 与三处 `"30-second"` 文案全部由它派生（`format!`） | 文案与常量结构性一致，无法再撒谎；21 passed |
| FILETIME 纪元差两处（i64/u64） | `ops-search` 改为引用 `ops_index::index::volume::FILETIME_UNIX_EPOCH_TICKS` | 单一来源；ops-search 103 passed |
| 同名不同值 `BUDGET_BYTES`（32/64 MiB） | `scan.rs` 更名为 `PREFETCH_BUDGET_BYTES` | grep 不再拿到两个答案 |
| 捕获上限耦合只存在于减法 | `CAPTURE_BYTES` 改 `pub`，`ops-results/cache.rs` 加 `const _: () = assert!(CAPTURE_BYTES < MAX_RESULT_BYTES)` | 违反即**编译失败**，不靠人记 |

**结果**：`cargo test --workspace` = 27 个测试二进制、**743 passed / 0 failed**。

## 平台范围收窄（2026-12-26）

发布从四平台收到 **Windows x64 一个**。改动面四处，必须同时改，漏一处就出现「仓库自检绿、验收套件红」：

| 位置 | 改成 |
|---|---|
| `runtime/` | 只留 `win32-x64/`；`linux-x64`、`darwin-arm64`、`darwin-x64` 三个目录连同二进制与回执删除 |
| `package.json` | `os: ["win32"]`、`cpu: ["x64"]` |
| `dsh-plugin.json` | `platforms` 与 `targets` 同步为 `win32` / `win32-x64` |
| `lib/execution/runtime.js` | `PLATFORMS = ['win32-x64']` ← **最容易漏**，只有验收套件里的 scope 比对会抓到 |

**为什么收窄**：那三份二进制是上游 0.5.7 的预编译产物，本机既不能重建也不能执行。随包发布等于把一个从未运行过的二进制交给下载者，而它出问题时对方既没有源码可查、也没有这份文档可读。收窄后，非 Windows 主机会得到明确的「不支持该宿主机」报错，而不是被安装后发现原生工具不可用。

**代码没有删**：`ops-linux-index` 与 `ops-mac-index` 两个 crate（26 个 `.rs`）仍在 workspace 里，`cargo test --workspace` 照样编译与运行它们。所以上一节「跨平台口径不一致」那条审计发现**仍然有效**——它描述的是源码行为，与发布范围无关。删代码要连同测试、台账、`AUDIT-COVERAGE` 点名一起动，不在本次目的之内。

**连带暴露的缺口**：`PLATFORMS` 那一行漏改时，`check` / `check-js-ranges` / `check-rust` / `check-aux` 四道门禁**全绿**，只有 `verify.ps1` 里的 scope 校验失败。这是「门禁是子集、验收才是交付门」的又一例，已与另外两条同类假象一起写进 `docs/MAINTENANCE.md`。
