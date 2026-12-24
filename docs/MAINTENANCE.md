# Maintaining dsh-ops-local

> 面向维护者的一份操作手册：改一处东西时按什么顺序做、跑哪些门、什么算过、怎么回退。
> 背景与边界规则在 [CONTRIBUTING.md](CONTRIBUTING.md)；这里是「每天真的怎么干」。

## 一条铁律

**先复述要解决的问题，再动手；只读探测自由做，产品代码与不可逆操作（删/移/提交/重启）先给方案。**

## 固定流程（每次改动都走这条线）

1. **定位影响面**：`grep`/`glob` 找出谁 import 你要改的模块；依赖方向由
   `test/local/dependency-direction.test.mjs` 兜底（内核 8 个模块不得 import 功能区，越界白名单为空，图必须无环）。
2. **先测量，再改**：耗时/体积/频率用真实数据说话。插件调用耗时看 `~/.dsh/dsh-ops/usage.jsonl`（`ms`、`outChars`），
   冷调用用 `ms ≥ 300` 判定；bash 输出分布读 `~/.dsh/sessions/<工作区>/<会话>/session.v4.jsonl.zstd` 里的 `tool/ptc-dispatch`。
3. **最小改动**：一个提交只解决一件事；数值改动集中到 `lib/result-budget.js`。
4. **先跑相关测试，再跑门**：`node --check` 只查语法，不查未定义变量——两次漏写 `import` 都是它放过的
   （`CONTINUE_PAGE_BYTES`、`outcomePaged`，都是靠随手 grep 才发现，而不是工具报错）。改完立刻跑一次
   import 该模块的测试文件，几秒钟就能挡住这类错误；然后再跑整门，红了先看日志再改，不猜。
5. **写 CHANGELOG**（中英各一条）：说清测到了什么、改了什么、怎么验证、有什么代价。
6. **提交**：`type(scope): summary`，正文写测量数字与取舍。
7. **活体验证**：改了运行期行为要重启宿主（只有用户说出「重启dsh」才允许），重启后复验一次真实调用。

## 门清单

| 命令 | 管什么 | 参考耗时 |
|---|---|---|
| `npm run test:local` | 1223 条本地测试；缺 `bash` 时会立刻退出 2 并说明装 Git for Windows | 24–28 s |
| `npm run mutate:gates` | 105 条变异，必须全部被抓；要求工作树干净 | ~100 s |
| `node bin/check-types.mjs` | `.d.ts` 只承诺模块真的导出的名字 | < 1 s |
| `node bin/check-release.mjs` | 运行时载荷、声明数、工具目录与错误码、契约文档一致 | 1–2 s |
| `node bin/check-silent-catches.mjs` | 不允许空的 `catch {}` 吞错 | < 1 s |
| `npm run preset:check` | profile 预设与插件清单不漂移 | < 1 s |
| `npm run check:client` | 客户端 bundle 与源码一致（改了客户端源码要 `build:client`） | 1–2 s |
| `powershell -File ..\verify.ps1` | 交付门：仓库门 + 活体插件链路检查 | 25–30 s |

判据：**全绿 + 变异 0 survived**。任何一条红都不算完成；超时也算失败。

## 四类常见改动，各自的最短路径

### A. 加一个工具或改工具参数

1. 能力表：`lib/capabilities/registry.js`（内核）→ 2. 分发：`lib/execution/files.js` 的 `invoke()` →
3. 渲染：`lib/projections/native/render.js`（模型看到的文本）→ 4. 文档：`docs/tool-contracts.md` 由 `bin/gen-tool-contracts.mjs` 生成，别手改。
预算：导出总数由 `test/local/public-surface.test.mjs` 卡住（当前 968），加名字要同步改并说明是「迁移」还是「新接口」。

### B. 改行为（最常发生）

1. 先写一条会失败的测试；2. 改最小实现；3. 跑相邻套件；4. 跑全量；5. 跑变异门（若改动落在既有变异覆盖的接缝上，确认对应变异仍被抓）。

### C. 改预算/阈值

`lib/result-budget.js` 是唯一出处：`INLINE_BUDGET_CHARS`（32,000）、`TAIL_CHARS`（8,000）、`SHELL_STREAM_CHARS`（64,000）。
改之前先量：同一份结果按 JSON 与按渲染文本差多少（见 `docs/result-budgets.md`）。

**再往下一层还有一个 worker 输出预算，和上面不是一回事**：128 KiB。

- 同一个数字出现在三处，**没有一处写下理由**：`ops-protocol/envelope.rs:7` 的 `MAX_OUTPUT_BYTES`、同文件 `:20` 的 `Budget::default()`、`lib/execution/protocol.js:9` 的 `WORKER_OUTPUT_BYTES`。
- 它同时是**两种东西**：信封的 `budget.maxBytes`（worker 返回多少），以及 `files.js:283` 里子进程 `stdout` 的收集上限。调小它会让子进程输出提前截断、落进 `lossy`/`interrupted` 分支——改的不只是体积，还有错误路径。
- `ops-search/lib.rs:513` 与 `:580` 拿 `MAX_OUTPUT_BYTES / 2` 当「超过就裁」的阈值，说明写那段的人心里的“大”是 64 KiB；128 只是硬顶。
- 真正的问题不是硬顶太大，是**硬顶被当成了默认值**（`Budget::default()` 直接等于它）。

所以要动它：先把「协议上限」与「子进程收集上限」拆成两个常量，再只调前者。直接改数字会连带改变错误路径。

实测依据（`~/.dsh/dsh-ops/usage.jsonl`，4620 次调用）：584 次调用贡献了 54.2% 的输出字符，最大单次 98,899 字符（约 3 万 token），且多为 `partial`——说明撞上限的成本是真实的，但处理方式得是拆职责，不是压缩这个数。

### D. 改缓存

**缓存「路径 → 解析结果」必须校验新鲜度。**

一个拼写在进程生命周期内可以变成链接：`workspaceRoot` 或某个父目录被换成指向别处的 junction 之后，
只按拼写做 key 的缓存会继续返回旧结论——不报错、不变红，护栏静默失效。这条已经漏过两次：
`credential-policy.js` 的 `canonicalCache`/`rootsCache`、`authority-paths.js` 的 `anchorCache`。

**先测量，再选校验方式**（本机实测，单次调用）：

```
realpathSync.native    328 μs
lstat 整条祖先链        119 μs
stat 文件索引（ino）     11.8 μs
```

优先用 `ino`：与缓存值比对，不一致即重算。`ino` 为 0 或 `stat` 失败（网络盘、悬空链接）时降到祖先链
`lstat` 指纹，**不允许退化成「永不校验」**。`lib/bash-ipc.js` 的 `generationIntact` / `treeDigest` 是同一
做法的现成范本。

缓存命中率高低与要不要校验无关：上面两处漏掉，都是因为当时觉得「命中率很高、不值得每次 stat」。

### E. 动手前先查「有没有」

这个仓库的完成度高于直觉判断。同一晚有三次「想加一个功能」，查下去发现本地已经实现：

| 想加的 | 实际位置 |
|---|---|
| `includeHidden`（`.github` 这类点目录要不要列出） | `native/crates/ops-search/src/scan.rs:150`、`search.rs:57`，带测试 |
| `minGapMs`（验收节流，且失败后不节流） | `lib/components/delivery-gate/index.js:197` 的 `!failureMoved && …` |
| 未加载工具的引导文案 | `lib/ptc/missing-api.js`，175 行，还多做了官方名替换（`read`→`inspect_local_file`） |

三次都是同一个错：**在一个目录里搜不到，就断定没有**。核心实现分散在 `lib/`、`native/crates/`、
`lib/adapter/dsh/` 三处，只搜其中一处得到的「没有」不构成证据。

查的顺序：

1. 按**行为关键词**全仓搜（Rust 实现不会被只搜 `lib/` 的 grep 命中）
2. 按**官方名与同义词**再搜一遍（`read` vs `inspect_local_file`，`ls` vs `glob`）
3. 查 `docs/CHANGELOG.md`——跑起来的每个能力在那里都有一行
4. 都查不到，再谈要不要做

代价对比：查一轮是几分钟；重复实现是长期维护负担，外加两套判定互相打架。

### F. 查过、确认不需要改的

这三处都曾被当成问题，实测后都不成立。写在这里，省下一次重查（数字是 2026-12 在本机量的）：

| 怀疑 | 实测 | 结论 |
|---|---|---|
| `effectState` 默认 `none`，写失败会不会被误当「没生效」而重试 | 写操作全部幂等，`replacement` 另有 `expectedRevision` 的 CAS | 默认 `none` 安全：重试不会累积副作用 |
| 磁盘满时 spill 写不进去，调用会不会失败 | 写入失败返回原值，不抛错 | 正确的降级——worker 已裁剪到预算内，结果照常返回，只是没有文件副本 |
| 为统计序列化整个结果、为 repeat 哈希 2 MB 参数 | 98 K 结果 `stringify` **0.11 ms**；2 MB `stringify` 1.13 ms + sha256 1.66 ms | 相对一次写盘调用的几十 ms 是 <10%，不值得为它加复杂度 |
| `noteRepeat` 的 11% 重复率是不是浪费 | 字段只记「同样调用又来一次」，代码注释明确说它不代表浪费 | 不能据此推断浪费；要分辨「失败重试」与「成功后重读」得靠 `repeatDigest` |

**读这张表的顺序**：先看有没有人已经查过。今晚我自己有四次想改的东西已经在这里或已经在代码里（`includeHidden`、`minGapMs`、`missingApiName`、`SESSION_CAP`）。

## 变异锚点

- 锚点按**词**匹配（`scripts/anchor-match.mjs`）：缩进、行尾空格、CRLF 不会挪动它；内容一改就失效，这是正确信号。
- 新锚点必须单行且 ≤ 120 字符（`test/local/mutation-anchor-shape.test.mjs`），现有 9 条长锚点进白名单，只许变少。
- 锚点失效时：`mutation-anchors.test.mjs` 会报出 id 与文件；改锚点后跑 `npm run mutate:gates` 确认该条仍被抓。

## 观察指标（不做改动时看什么）

| 指标 | 命令 | 期望 |
|---|---|---|
| 文件调用冷占比 | `node <任务目录>/remeasure.mjs --since <UTC>` | 改动前 32.4% → 现在约 10.9% |
| 大 bash 回执占比 | 同脚本 + 会话扫描脚本 | > 32k 的调用约 0.57% |
| 常驻实例 | `dsh-ops resident` 与 `~/.dsh/dsh-ops/resident-health.json` | 空闲 30 分钟后归零；溢出实例 5 分钟回收 |
| spill 文件 | `dsh-ops bash-runtime spill-report` | 无异常堆积，未被误删 |


## Rebuilding the native worker on this host

The worker is Rust (`native/`), so a behaviour change there only takes effect after the payload is
rebuilt. This host has no SDK at the default location, and the build needs the MSVC environment:

1. `E:\VS\BuildTools` holds MSVC 14.44 (link.exe) - enter it with
   `call "E:\VS\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=amd64 -host_arch=amd64`.
2. The Windows SDK libs were relocated to `E:\VS\sdk-libs\Windows Kits\10`: `um` is 10.0.26100.0
   and `ucrt` is 10.0.22621.0, so `LIB` must name both,
   `set "LIB=%SDK%\Lib\10.0.22621.0\um\x64;%SDK%\Lib\10.0.22621.0\ucrt\x64;%SDK%\Lib\10.0.26100.0\um\x64;%LIB%"`,
   with `INCLUDE` under `%SDK%\Include\10.0.22621.0\{um,shared,ucrt}`.
3. `bash` is not on PATH inside `cmd`; call `"C:\Program Files\Git\bin\bash.exe" scripts/build-native-worker.sh install`.
4. The install refuses a payload whose sha256 disagrees with `runtime/win32-x64/provenance.json`,
   so update that receipt (sha256, `staged_at`, toolchain, note) first, or the script leaves the old
   payload in place.

### Crate tests run here (corrected 2026-12-23)

The paragraph that used to sit here said crate tests cannot run because temp-directory creation
fails with `PermissionDenied`. The observation was real; the conclusion was wrong. What gets
denied is a **freshly built unsigned exe** writing under the user profile's `Temp` — `node` and
the shell write there without complaint. Redirect the build's temp to a workspace directory and
the tests run:

```
set TEMP=E:\deepseek-workspace\.scratch\tmp
set TMP=%TEMP%
cd native
cargo test -p ops-files
```

Two details that cost time when missed: `cargo` must run from `native/` (the workspace manifest
lives there; from the repo root you get `could not find Cargo.toml`), and a workspace-wide
`cargo test` pulls in crates with Windows API dependencies — prefer `-p <crate>`. Under this
setup `cargo test -p ops-files` passes all 33 tests.

Still verify payload changes end-to-end through `test/local/`: those cases spawn the packaged
binary, so they exercise the exe that actually ships, not just the library under test.
**The gate type-checks Rust but never links it.** `scripts/verify-suite.mjs` runs three gates:
`suite` (`scripts/test-local.mjs`), `release` (`bin/check-release.mjs`), and `rust-tests`,
which is `cargo check --workspace --all-targets --offline` from `native/`. So a committed Rust
edit that does not compile does turn `verify.ps1` red - measured 2026-12-24, the gate printed
`rust-tests: every test target type-checks`.

Two limits are worth knowing before trusting that line:

- the gate **skips** (`SKIP: cargo is not on PATH`, exit 0) when `cargo` is unavailable, so on a
  host without the toolchain it says nothing about Rust at all;
- `check --all-targets` parses and type-checks every test target without linking, because
  `cargo test` needs a linker and the MSVC environment. That choice is documented in the gate:
  `cargo test` alone would have missed the case it was written for, a test file that stopped
  compiling while no gate covered `native/` for five days.

So: a green gate rules out compile errors, not failing tests. After changing Rust, still run the
crate's tests - they need `TEMP` under the workspace (see "Crate tests run here") plus the linker
from `vcvars64.bat`:

```
set TEMP=E:\deepseek-workspace\.scratch\tmp
set "SDK=E:\VS\sdk-libs\Windows Kits\10"
set "LIB=%SDK%\Lib\10.0.26100.0\um\x64;%SDK%\Lib\10.0.22621.0\ucrt\x64;%LIB%"
cd native && cargo test -p <crate> --locked
```

The gate also short-circuits on an unchanged tree: `treeKey` (path, size, mtime over
`bin`/`lib`/`scripts`/`test`/`native`) is stamped in `native/target` only after every gate
passed, so a failed run re-runs and an untouched tree prints that it skipped. `--force` ignores
the stamp.

## 回退

- 代码：`git revert <hash>`（一个提交一件事，回退干净）。
- 常量：改回 `lib/result-budget.js` 里的数值并跑门。
- 活的宿主：重启由外部重启服务负责，见 `dsh-phone-restart/`；**模型不自己发起**。

## 已知债务（不是待办，是有意留下的）

- `B6`：JSON 摘要只在 native 会话 + 溢写时可现场观察；投影级已验证（72,246 → 667 字符）。
- `B7`：bash 通道静默故障未复现，触发条件未知。
- `B8`：随包 Niubash 1.5.0 的 `rm -rf ""`；已拦字面空操作数，等上游修复再升 pin。
- 9 条长变异锚点：内容一改即失效，守卫阻止新增。

完整账在 `../dsh-ops-local-review/REMAINING-20261210.md`。