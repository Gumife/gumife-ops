# Changelog

All notable changes to this package are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.6.0-local.7] - 2026-12-26

### Changed
- The payload left version control. `runtime/` is ignored and packed from disk instead: 166 MB of third-party binaries were making every clone pay for bytes only the release needs. A checkout now stages a payload before it can publish, and the release workflow stages one before it packs.
- `bin/zip.mjs` writes both archives: a stored zip whose entries carry the UTF-8 flag, and a plain ustar stream. No dependency is allowed here, and neither platform tool could be trusted with this repository's names -- PowerShell 5.1 cannot bind `ExtractToDirectory`'s three-argument overload, and bsdtar failed on 42 Chinese filenames.

### Fixed
- `stage --platform <target>` read `<input>/<name>` while its own error text described `<input>/<target>/<name>`. A CI job that laid the build out the documented way was told to use the layout it had just used. Both are accepted now.
- Two tests asserted that the payload must be the upstream 0.5.7 prebuilt. A worker built from this tree has no upstream release behind it; both shapes are legitimate and both are accepted.
- `test/local/provenance-receipts.test.mjs` skipped on a checkout with no payload instead of failing to enumerate a directory that is no longer committed.
- 载荷移出版本库：`runtime/` 进 `.gitignore`，改为从磁盘打包。166 MB 第三方二进制不再让每次克隆为它付费；检出后要先产出一份载荷才能发布，发布流程自己会先构建。
- `bin/zip.mjs` 同时写两种归档：带 UTF-8 标志的 store zip 与标准 ustar 流。这里不允许引入依赖，而平台工具都不可信——PowerShell 5.1 绑不上 `ExtractToDirectory` 的三参重载，bsdtar 在本仓库 42 个中文文件名上失败。
- 修 `stage --platform <target>` 的输入布局与它自己的错误提示矛盾；修两条“载荷必须是上游 0.5.7 预编译”的断言，本地构建的 worker 也是一种合法形态。
## [0.6.0-local.6] - 2026-12-26

### Added
- A pre-push hook that runs the release check and the four coverage gates before a push leaves the machine, and `release.mjs` now refuses a version whose notes file is missing.
- `ops-coverage/fix-ledgers.mjs --apply`, which rewrites only the numbers that disagree with disk.
- `scripts/upstream-report.mjs`: how far behind upstream this fork is, compared tree to tree (the two histories share no ancestor, so a three-dot diff returns nothing).
- `scripts/verify-published.mjs`: downloads the published release and checks the artifact that exists, not the one this tree would produce.
- `publish.yml`: publishing from CI, with the notes file kept in `docs/releases/`.

### Fixed
- `check-aux` counted a line with `split('\n').length - 1`, losing the last line of a file without a trailing newline; `check-rust` never compared its count column with the file on disk. Both now use the same counting and both compare.
- `workspace-preparation.js` and `managedBashInventory` treated an 8.3 short name (`PROGRA~1`) as a link, and Node 26's `lstat` reports a directory junction as a plain directory on Windows, so neither guard saw the redirect it was written to refuse.
- `credential-policy.js` kept a cached "not a credential path" verdict keyed on a fingerprint that a junction swap did not change. The cache is gone: a fence that can go stale is not a fence.

### Local fork (dsh-ops-local)
- 中文同上。

## [0.6.0-local.5] - 2026-12-26

### Changed / 变更
- **This release ships Windows x64 only.** The linux-x64, darwin-arm64 and darwin-x64 payloads are gone, and `os`, `cpu`, the manifest targets and `PLATFORMS` all say `win32-x64`. They were upstream prebuilds this machine could neither rebuild nor execute, so a package that carried them promised four platforms and had verified one. Installing on another host now fails with a named error instead of loading a worker nobody ever ran.
- **本次只发 Windows x64。** linux-x64、darwin-arm64、darwin-x64 三份载荷与目录已删除，`os`、`cpu`、清单 targets 与 `PLATFORMS` 统一为 `win32-x64`。它们本来是上游预编译、本机既不能重建也不能执行的产物，随包发放等于承诺四个平台、只验证了一个。其它主机现在得到明确报错，而不是加载一个没人跑过的 worker。
- `scripts/release.mjs`: one command for the release path -- refuses a dirty tree, checks both manifests, runs the changelog and receipt assertions, then `check-release` and a staged payload check, then packs, unpacks, runs doctor and the worker, prints the digests, and optionally uploads with `gh` and compares what it reads back. `--dry-run` keeps the read-only half for CI.
- `scripts/release.mjs`：发布流水线一条命令——拒绝脏工作树、核对两处版本、跑 CHANGELOG 与回执断言、跑 `check-release` 与载荷检查、打包、解包、跑 doctor 与 worker、打印摘要，并可 `--upload` 用 `gh` 上传后回读比对。`--dry-run` 只跑只读那半，供 CI 用。

### Fixed / 修复
- Three guards read a Windows directory junction through `lstat`, which reports a plain directory there: `managedBashInventory` walked through a link it was meant to refuse, the credential fence kept a cached "not a credential path" verdict after a directory became a junction into `.ssh`, and workspace preparation accepted a linked root. All three now compare the resolved path against the literal one.
- 三处守卫用 `lstat` 判 Windows 目录 junction，而那里它报的是普通目录：`managedBashInventory` 会穿过本该拒绝的链接，凭据围栏在一个目录被换成指向 `.ssh` 的 junction 后仍沿用“不是凭据路径”的旧判定，工作区准备接受了指向别处的根。三处都改为比较解析后的路径与字面路径。
- The credential path cache is removed rather than repaired: it was keyed on a fingerprint that a junction could not change, and a fence that can go stale is not a fence.
- 凭据路径缓存直接删除而非修补：它的键是指纹，而 junction 改不动那个指纹；会过期的围栏不算围栏。
- Two environment refusals were being reported as plugin defects. A child `npm` that cannot write its cache now skips the packaging test with its reason, and an unwritable system temp falls back to a directory the checkout owns (`scripts/suite-temp.mjs`, shared so the suite and the release script cannot disagree).
- 两处环境拒绝曾被当成插件缺陷上报。写不了缓存的子进程 `npm` 现在跳过打包测试并说明原因；系统临时目录不可写时回退到仓库自己的目录（`scripts/suite-temp.mjs`，共用而非各写一份）。
- `test/local/provenance-receipts.test.mjs`: every payload receipt must name the package version it is accepted for. The first `0.6.0-local.4` archive shipped with receipts saying `.3`, which nothing in the repository could see; it only surfaced as a load failure on an installer's machine.
- `test/local/provenance-receipts.test.mjs`：每份载荷回执必须写明它所接受的包版本。首个 `0.6.0-local.4` 归档的回执写着 `.3`，仓库里没有任何检查看得见；它只会在别人的机器上表现为加载失败。

### Removed / 移除
- `runtime/linux-x64`, `runtime/darwin-arm64`, `runtime/darwin-x64`. The `ops-linux-index` and `ops-mac-index` crates stay in the workspace: they are code, they compile, and their audit findings remain valid.
- `runtime/linux-x64`、`runtime/darwin-arm64`、`runtime/darwin-x64`。`ops-linux-index` 与 `ops-mac-index` 两个 crate 仍留在 workspace：它们是代码、能编译，审计结论也仍然有效。
## [0.6.0-local.4] - 2026-12-26

### Renamed / 更名
- The package, the plugin id, the capabilities it declares, the client loader id and the remote service key are now `dsh-gumife-ops`. Path examples in the docs keep the checkout directory name until that is renamed too; `CHANGELOG`, `AUDIT-*` and `PREVIOUS-README` keep the old name because they describe what it was called then.
- 包名、插件 id、声明的能力名、客户端 loader id 与 remote 服务键统一改为 `dsh-gumife-ops`。文档里的路径示例仍用旧目录名（工作区目录未改名）；`CHANGELOG`、`AUDIT-*`、`PREVIOUS-README` 保留旧名，因为它们记录的是当时的叫法。

### Fixed / 修复
- `ops-documents`: the 30-second parse deadline and the three error messages that quoted it now derive from one constant (`PARSE_DEADLINE_SECS`); changing the timeout can no longer leave the message lying.
- `ops-documents`：30 秒解析超时与三处引用它的错误文案改由同一个常量（`PARSE_DEADLINE_SECS`）派生，改超时不会再让文案说谎。
- `ops-search`: the FILETIME epoch difference imports `ops_index::index::volume::FILETIME_UNIX_EPOCH_TICKS` instead of repeating the digits in a second type.
- `ops-search`：FILETIME 纪元差改为引用 `ops_index::index::volume::FILETIME_UNIX_EPOCH_TICKS`，不再用另一种类型重抄一遍数字。
- `ops-search`: the prefetch budget is now `PREFETCH_BUDGET_BYTES`, so it no longer shares a name with the different 64 MiB budget in `search.rs`.
- `ops-search`：预读预算更名为 `PREFETCH_BUDGET_BYTES`，不再与 `search.rs` 里那个 64 MiB 的不同预算同名。
- `ops-protocol` / `ops-results`: the ordering between the capture ceiling and the result ceiling is a compile-time assertion instead of a subtraction nobody checks.
- `ops-protocol` / `ops-results`：捕获上限必须小于结果上限这件事改为编译期断言，不再只存在于一个没人校验的减法里。
- `ops-protocol`: two assertions compared a default output budget against the ceiling and had been red since the default moved; the expectation is corrected, the default is untouched.
- `ops-protocol`：两条断言拿默认输出预算跟上限比较，默认值变动后一直是红的；改的是期望值，默认值未动。
- `ops-search`: restoring the crate-root import that `paging.rs` reaches through `use super::*` (a warning-silencing edit had broken the build).
- `ops-search`：恢复 `paging.rs` 通过 `use super::*` 依赖的根模块导入（此前为消警告删掉它，导致测试编译失败）。
- `lib/shells/resident-bash.js`: the resident stream cap imports `SHELL_STREAM_CHARS` instead of repeating `64_000`, which had already been consolidated once.
- `lib/shells/resident-bash.js`：常驻流的输出上限改为引用 `SHELL_STREAM_CHARS`，不再重抄 `64_000`（那个数此前已被合并过一次）。

### Changed / 变更
- The Windows payload was rebuilt from this tree; `runtime/win32-x64/provenance.json` records the new sha256.
- Windows 载荷按本树重建，`runtime/win32-x64/provenance.json` 记录新的 sha256。
- `cargo test --workspace` runs here for the first time: 743 passed, 0 failed, 27 test binaries. The link failure that hid it was a split Windows SDK (`um` and `ucrt` in different versions), not a permission problem.
- `cargo test --workspace` 首次在本机跑起来：743 passed / 0 failed，27 个测试二进制。长期挡住它的链接失败是 Windows SDK 被拆成两个版本（`um` 与 `ucrt` 不同），不是权限问题。
## [Unreleased]

### Local fork (dsh-ops-local)
- `lib/projections/ptc/outcome.js`: `hoistReadFilePaths` drops the per-line `path` from a `read_files` file entry when every line repeats the entry's own path (38.8% of a 60-line page), so `line.path ?? entry.path` rebuilds the worker receipt byte for byte. Mixed paths, single-row pages and entries without a file-level path are left as they are. Tests: test/local/read-files-path-hoist.test.mjs; two new mutation anchors.
- `outcome.js` 新增 `hoistReadFilePaths`：`read_files` 的文件条目若每一行都重复同一个 `path`，就把该 `path` 留给文件条目、行里去掉（60 行页省 38.8% 字符），`line.path ?? entry.path` 可逐字重建原始回执；混合路径、单行页和无文件级 `path` 的条目不处理。测试：test/local/read-files-path-hoist.test.mjs；新增两条变异锚点。
- `program-pause-guard.mjs`: the masker is now a lexical scan instead of blanking whole literals. A template literal keeps its `${...}` expressions (scanned as code, recursively) so a wait written there is still a wait, and regex literals are masked so a timer inside a `/.../` is no longer reported as one (and a backtick inside a regex no longer swallows the code after it). Division stays code. Tests: test/local/program-pause.test.mjs (7 new assertions); mutation anchors pause-mask-template-interpolation / pause-mask-regex-literal.
- `program-pause-guard.mjs` 的遮罩改为词法扫描：模板字符串保留 `${...}` 表达式（按代码递归扫描），其中的等待仍会被拦；正则字面量被遮住，`/.../` 里的 `setTimeout` 不再误报，正则里的反引号也不会吞掉后面的代码；除号仍按代码处理。测试：program-pause.test.mjs 新增 7 条断言；新增两条变异锚点。
- Receipt-projection edge tests: a page without items passes through; a mixed-path inspect page stays flat (only grep groups rows); grouping keeps extra match fields; two more mutation anchors cover those guards (113 total).
- 回执投影的边界测试：无 items 的页原样通过；混合路径的 inspect 页保持扁平（只有 grep 分组）；分组保留命中项上的额外字段；另加两条守卫的变异锚点（共 113 条）。
- Test gates for the receipt optimizations: test/local/item-path-hoist.test.mjs is now the gate for six new mutation anchors on `hoistItemPath` / `groupGrepMatches` (overwrite an existing envelope path, hoist a one-row page, hoist a mixed-path page, reverse group order, keep the path per match, group count rows), and batching-guidance.test.mjs asserts the first-request excerpt still carries the rule-7 cost note (`ONE ops_load_sdk`, `uncached input tokens`).
- 回执优化的测试门补齐：`test/local/item-path-hoist.test.mjs` 现为 6 条新变异锚点的 gate（覆盖 hoist 覆盖已有信封 path、单行页、混合路径页、组内顺序反转、每命中保留 path、count 行被分组），`batching-guidance.test.mjs` 断言首次注入片段仍带第 7 条的成本提示。
- The first-request guidance now names the cost of changing the loaded tool set: every change re-sends the whole SDK block (measured in the session log: ~28K uncached input tokens per change), so it says to load every ops_* tool a task needs in ONE `ops_load_sdk` call and keep it loaded for the session. Guidance revision 9 -> 10; the declaration, the drift test and the sandbox-lesson regex were synced.
- 首次注入的 guidance 现在写明“改变已加载工具集”的成本：每次变更都会让整个 SDK 块重新发送（在会话日志里量到每次约 2.8 万未缓存 input token），因此建议一次 `ops_load_sdk` 载入任务所需的全部 ops_* 工具，并在会话内保持加载、不要中途卸载。guidance revision 9 → 10；声明文件、漂移测试与 sandbox-lesson 的正则同步更新。
- A `grep` page whose matches span several files now groups them: `groups: [{path, matches:[{line,text,kind?}]}]` replaces the flat `items` rows that repeated the absolute path on every match (120 hits over 28 files: 27,228 -> 21,191 characters, -22.2%). Rebuilding `{...match, path: group.path}` for every member yields the worker's rows in the original order; single-file pages keep the envelope-path form, count/files_with_matches/summary pages and glob rows are untouched. `canonical-schema.js` declares `groups`; tests in `test/local/item-path-hoist.test.mjs` cover the grouped page, the rebuild, and the left-flat count mode. Projection-only: no worker rebuild; live once the host reloads.
- 跨文件的 `grep` 页面现在按文件分组：`groups: [{path, matches:[{line,text,kind?}]}]` 取代原来每条命中都重复绝对路径的扁平 `items`（120 处命中、28 个文件：27,228 → 21,191 字符，−22.2%）。对每个成员做 `{...match, path: group.path}` 重建可还原 worker 的原始行且顺序一致；单文件页面保持信封 path 形态，count/files_with_matches/summary 与 glob 行不变。`canonical-schema.js` 增加 `groups` 声明；`test/local/item-path-hoist.test.mjs` 覆盖分组页、重建与保持扁平的 count 模式。只改投影层：不需重编 worker；宿主重载后在线生效。
- The same hoisting now covers `grep` when every match came from one file (measured: 74 hits, 4,810 of 12,958 characters were the repeated path, 37.1%). A page whose matches span files keeps every per-row path, and `glob` rows (bare strings) are untouched. `test/local/item-path-hoist.test.mjs` gained both cases, including a >=30% size bound. Multi-file grep still pays per-row paths; grouping hits by file is the next step and would change the row schema, so it waits.
- 同一套提升现在也覆盖 `grep`——当全部命中来自同一个文件时（实测：74 处命中，12,958 字符里 4,810 是重复路径，占 37.1%）。命中跨文件时保留每行路径；`glob` 的行是裸字符串，完全不动。`test/local/item-path-hoist.test.mjs` 增加这两种用例，含 ≥30% 体积上限。跨文件 grep 仍按行带 path；按文件分组是下一步，会改行结构，暂缓。
- A single-file page no longer repeats its absolute path on every row. The worker emits the path per row, and on a 200-line page that was 11,800 of 24,371 characters (48.4%) saying the same string 200 times; the PTC projection now hoists it to `data.path` when every row agrees and lets readers resolve `item.path ?? data.path`. Multi-file receipts (`read_files`, cross-file `grep`) keep their per-row paths, a single-row page keeps its only path (hoisting it would grow), and rows rebuild byte for byte. Projection-only: no worker rebuild, no live behaviour change until the host reloads. Tests: `test/local/item-path-hoist.test.mjs` (4 cases, including a >=40% size bound on a 200-line page). Measured saving at 7-day volume: ~2.1M characters of `inspect_local_file` receipts.
- 单文件页不再逐行重复绝对路径。worker 每行都带 path，200 行时 11,800/24,371 字符（48.4%）在重复同一个字符串；PTC 投影现在在“所有行路径一致”时把它提到 `data.path`，读取方用 `item.path ?? data.path` 解析。多文件回执（`read_files`、跨文件 `grep`）保留每项路径；只有一行的页保留它唯一的 path（提升反而变大）；重建后逐字节一致。只改投影层：不需要重编 worker，宿主重载前行为不变。测试 `test/local/item-path-hoist.test.mjs`（4 例，含 200 行 ≥40% 体积上限）。按 7 天用量估算可省约 210 万字符的 `inspect_local_file` 回执。
- Ported upstream #1045: a text page requested with the legacy `offset: 0` now resumes one line past the page it returned. `offset` is a 1-based line number, but `0` means "first line", so the resumption base must be the skipped line count plus one; it was the raw argument, which reported `nextOffset` one line early and replayed the last returned line. Fixed in `native/crates/ops-files/src/file.rs` (`args.offset.max(1)`), pinned by a Rust test and by a worker-driven case in `test/local/offset-bases.test.mjs`; the win32 payload was rebuilt on this host (sha256 `9a882c59…5662`, provenance updated) because the fix lives in the worker. Measured before the fix: `offset: 0, limit: 3` reported `nextOffset: 3` while `offset: 1` reported 4.
- 移植上游 #1045：用 legacy `offset: 0` 请求文本页时，续页现在从返回页的下一行开始。`offset` 是 1-based 行号，但 `0` 表示“第一行”，所以续页基准必须是“已跳过行数+1”；原来直接用原始参数，导致 `nextOffset` 少一行、续页会重放上一页末行。修复在 `native/crates/ops-files/src/file.rs`（`args.offset.max(1)`），由一条 Rust 测试与 `test/local/offset-bases.test.mjs` 的 worker 级用例钉住；因为修复在工作线程里，win32 载荷已在本机重建（sha256 `9a882c59…5662`，provenance 已更新）。修复前实测：`offset: 0, limit: 3` 报 `nextOffset: 3`，而 `offset: 1` 报 4。
- Mutation anchors are matched by words, not bytes. An anchor is a slice of the file it mutates, so a reindent or a line-wrap used to move it; `mutation-anchors.test.mjs` turns that into a failure, which is how the `bash-output-not-sanitized` anchor was caught after the tail fix, but the fix was always manual. `scripts/anchor-match.mjs` now collapses whitespace runs and maps the match back to original offsets, and `scripts/mutate-gates.mjs` applies the replacement through it, so indentation, trailing spaces and CRLF checkouts no longer move an anchor while every other change still does. The anchor-existence test uses the same matcher. Measured 2026-12-19: all 105 mutations still apply and are caught; 1223 tests (1220 pass, 3 skip).
- 变异锚点现在按词匹配，不再按字节。锚点是被改动文件里的片段，一次重排缩进或换行就会把它挪走；`mutation-anchors.test.mjs` 会把它变成失败（B9 修复后正是它抓到 `bash-output-not-sanitized` 的锚点），但每次都得手工修。`scripts/anchor-match.mjs` 现在把连续空白折叠成一个空格、再把命中位置映射回原始偏移，`scripts/mutate-gates.mjs` 通过它应用替换，于是缩进、行尾空格、CRLF 检出都不会再挪动锚点，而真正的内容改动仍会让它失效。锚点存在性测试改用同一套匹配。2026-12-19 实测：105 条变异全部仍能应用并被抓住；1223 条测试（1220 过、3 跳过）。
- The kernel no longer imports a feature: the `disk` schema moved to `lib/disk-config.js`. `config` used to call `resolveDiskConfig` from `disk/ownership.js`, which was the last kernel→feature edge in the measured graph (2026-12-19: 285 modules, 812 edges, 0 cycles). The validator, its helpers and `DEFAULT_DISK_CONFIG` now live in the kernel module; `disk/ownership.js` keeps the registry and re-exports both names through `export const`, so no caller changes. The dependency-direction allowlist is now empty and the test asserts zero kernel edges; the export budget moves 966 → 968 for the two names that moved. 1217 tests (1214 pass, 3 skip).
- 内核不再 import 功能区：`disk` 的校验搬到了 `lib/disk-config.js`。此前 `config` 直接调用 `disk/ownership.js` 的 `resolveDiskConfig`，这是 2026-12-19 实测图（285 模块、812 条边、0 环）里最后一条「内核→功能」边。校验函数、它的辅助函数与 `DEFAULT_DISK_CONFIG` 现在住在内核模块里；`disk/ownership.js` 保留注册表，并用 `export const` 再导出两个名字，调用方无需改动。依赖方向白名单现在为空，测试断言内核越界为 0；导出预算随两个名字迁移从 966 调到 968。1217 条测试（1214 过、3 跳过）。
- The spill decision now measures the text the model sees instead of the JSON envelope. A 200-row page carries its path once in the render and 200 times in the JSON: measured 2026-12-19 on the long-line fixture, the serialized estimate was 9,163 tokens (spill) while the rendered text was 4,350 (inline). `shouldSpill(value, measure)` accepts a caller-supplied measure and `spillResult` forwards it; `lib/execution/files.js` passes `renderedTokens(tool, args, value)`, which runs `renderNative` and estimates its text, returning `Infinity` if the renderer fails so the decision stays on the safe side. Without a measure the serialized estimate remains the default, so every existing caller keeps its behaviour. `test/local/spill-rendered-budget.test.mjs` pins the flip, the render-based measurement, the `Infinity` fallback and the wiring; the `spill-measures-characters` mutation anchor moved with the new line.
- 溢写判定现在量的是模型看到的文本，而不是 JSON 信封。200 行的页在渲染里只带一次路径、在 JSON 里带 200 次：2026-12-19 用长行夹具实测，序列化估算 9,163 token（溢写），渲染文本 4,350（内联）。`shouldSpill(value, measure)` 接受调用方给的度量，`spillResult` 透传；`lib/execution/files.js` 传入 `renderedTokens(tool, args, value)`（跑 `renderNative` 再估算其文本，渲染失败返回 `Infinity`，让判定落在安全的一侧）。不传度量时仍用序列化估算，所有既有调用方行为不变。`test/local/spill-rendered-budget.test.mjs` 钉住这次翻转、渲染口径、`Infinity` 兜底与接线；`spill-measures-characters` 的锚点随新代码移动。
- Mutation anchors may not get more fragile. An anchor is a literal slice of the file it mutates, so a reformat moves it; `mutation-anchors.test.mjs` already fails when one disappears (it is what caught the `bash-output-not-sanitized` anchor after the tail fix), but nothing stopped a new anchor from being a 399-character block. Measured 2026-12-19 over the 103 anchored mutations: median 52 characters, 40 longer than 60, 9 multiline or over 120 (the worst is 399). `test/local/mutation-anchor-shape.test.mjs` now requires a new anchor to be one line of at most 120 characters and pins the nine existing fragile ones as an allowlist that may only shrink.
- 变异锚点不再允许变得更脆。锚点是被改动文件里的字面片段，一次格式化就能把它挪走；`mutation-anchors.test.mjs` 在锚点消失时已经会红（B9 修复后正是它抓到 `bash-output-not-sanitized`），但没有任何东西阻止新锚点写成 399 字符的整块。2026-12-19 实测 103 条带锚点的变异：中位 52 字符，40 条超过 60，9 条多行或超过 120（最长 399）。`test/local/mutation-anchor-shape.test.mjs` 现在要求新锚点单行且不超过 120 字符，并把现有 9 条脆弱锚点钉成只许变少的白名单。
- The local gate now says which shell is missing instead of blaming the worker. Twenty-five suites pipe a request into the packaged worker through `bash`, and on a machine without it every one of them failed as `the worker exited null` (measured 2026-12-18: `where.exe bash` empty in a plain PowerShell, 25 of 1205 tests red). `scripts/shell-probe.mjs` probes the shell before the suites run and `scripts/test-local.mjs` exits 2 with `test-local: \`bash\` is not runnable (ENOENT); 25 suites shell out to it. install Git for Windows, or put C:/Program Files/Git/usr/bin and C:/Program Files/Git/bin at the front of PATH.` The probe is covered by `test/local/shell-probe.test.mjs`, including that the line names the executable and never says `worker exited`.
- 本地门现在会说清缺的是哪个 shell，而不是把锅扣在 worker 上。二十五条套件通过 `bash` 把请求喂给打包 worker，机器上没有它时每条都报 `the worker exited null`（2026-12-18 实测：普通 PowerShell 里 `where.exe bash` 为空，1205 条里 25 条红）。现在 `scripts/shell-probe.mjs` 在套件之前探测，`scripts/test-local.mjs` 以退出码 2 并打印一行明确提示（含 Git for Windows 与两个 bin 目录）。`test/local/shell-probe.test.mjs` 覆盖探测本身，并断言那行提示点名可执行文件、绝不说 `worker exited`。
- The inline budget has one owner. `lib/result-budget.js` now holds `CHARS_PER_TOKEN` (4), `INLINE_BUDGET_TOKENS` (8,000), `INLINE_BUDGET_CHARS` (32,000), `TAIL_CHARS` (8,000) and `SHELL_STREAM_CHARS` (64,000); `execution/spill.js`, `shells/output-tail.js` and `shells/constants.js` derive their published names from it instead of repeating the numbers. The export budget moved 960 → 965 for the five new names, and the declaration-drift floor moved from `> 60` to `>= 55` because derived constants have no literal to compare (measured: 60 compared, 5 skipped). Values are byte-identical to the previous tree; 1211 tests (1208 pass, 3 skip).
- 内联预算现在只有一处定义。`lib/result-budget.js` 持有 `CHARS_PER_TOKEN`（4）、`INLINE_BUDGET_TOKENS`（8,000）、`INLINE_BUDGET_CHARS`（32,000）、`TAIL_CHARS`（8,000）、`SHELL_STREAM_CHARS`（64,000）；`execution/spill.js`、`shells/output-tail.js`、`shells/constants.js` 的导出名改为从它派生，不再各写一次数字。导出预算随五个新名字从 960 调到 965；声明漂移检查的下限从 `> 60` 调到 `>= 55`，因为派生常量没有字面量可比（实测比较 60、跳过 5）。数值与上一棵树逐字节一致；1211 条测试（1208 过、3 跳过）。
- The dependency direction is now a checked rule, and `config` no longer reaches into features. Measured 2026-12-19 over the whole `lib/` tree (285 modules, 812 internal edges, 29 areas): the graph is acyclic, seven modules are the kernel (`paths`, `policy`, `config`, `execution/protocol`, `shells/types`, `capabilities/registry`, `publication/publication-ledger`), and exactly one kernel edge pointed at a feature (`config` → `disk/ownership`). The spill-retention defaults moved into `config` (the module that validates them) and `shells/spill-retention` now imports them, so the kernel stops depending on a feature; the `resolvePtcConfig` / `resolveDiscoveryConfig` re-exports left `config` and their consumers import `ptc/config.js` and `discovery/config.js` directly. `test/local/dependency-direction.test.mjs` pins the three rules: a kernel module may not import another area, a module imported more than twenty times must be kernel, and the graph stays acyclic; the single remaining kernel→feature edge is an explicit allowlist that can only shrink. 1208 tests (1205 pass, 3 skip), mutations 105 caught. Verified against the previous tree: the old `config` imported `shells/spill-retention.js`, `disk/ownership.js`, and re-exported both feature resolvers.
- 依赖方向现在是可检查的规则，`config` 也不再伸进功能区。2026-12-19 对整棵 `lib/` 实测（285 模块、812 条内部边、29 个区域）：图无环，内核是七个模块（`paths`、`policy`、`config`、`execution/protocol`、`shells/types`、`capabilities/registry`、`publication/publication-ledger`），且只有一条内核边指向功能区（`config` → `disk/ownership`）。溢出保留的三个默认值移进 `config`（本来就是它校验），`shells/spill-retention` 改为从 `config` 引用，内核因此不再依赖功能区；`resolvePtcConfig` / `resolveDiscoveryConfig` 不再由 `config` 转出，消费方直接引用 `ptc/config.js` 与 `discovery/config.js`。`test/local/dependency-direction.test.mjs` 钉住三条规则：内核模块不得 import 其它区域、被引用超过 20 次的模块必须属于内核、图保持无环；仅存的一条「内核→功能」边是显式白名单，只允许变少。1208 条测试（1205 过、3 跳过），变异 105 caught。对上一棵树实测确认：旧 `config` 确实 import 了 `shells/spill-retention.js`、`disk/ownership.js`，并转出了两个功能解析器。
- A cut bash stream whose host kept the tail is no longer given the tail twice. Measured 2026-12-18 in the live host (workspace-write): an 8,000-row JSON line returned 72,019 characters made of the last 64,000 characters, then the omission marker, then the last 8,000 again - the beginning was gone and the end was duplicated, and nothing said so. The collector assumed the host keeps the head (`lib/shells/execution.js:31`), while this host keeps the tail. It now detects `text.endsWith(tail)` and, in that shape, appends no tail and opens the receipt with `…[output cut by the host: the first <missing> of <total> bytes are missing; what follows is the end of the output]…`; a host that kept the head keeps the old `OMISSION` form byte for byte. `test/local/bash-tail-duplicated.test.mjs` pins both shapes and the cut-without-spill case. Rarity measured on six archived sessions: 12 of 17,084 `ops_bash` receipts carried a cut marker (0.07%), all at 49,932 characters. The live change needs a host restart.
- 宿主保留了尾部的 bash 截断流，不再被追加两次尾巴。2026-12-18 在活宿主里实测（workspace-write）：8000 行 JSON 返回 72,019 字符，构成为「最后 64,000 字符 + 省略标记 + 又是最后 8,000」，开头没了、结尾重复，且没有任何说明。原因是收集器假设宿主保留头部（`lib/shells/execution.js:31` 的注释），而这台宿主保留的是尾部。现在先判断 `text.endsWith(tail)`，命中时不追加尾巴，改为在回执开头写 `…[output cut by the host: the first <缺失> of <总> bytes are missing; what follows is the end of the output]…`；宿主保留头部时输出的 `OMISSION` 形式逐字节不变。`test/local/bash-tail-duplicated.test.mjs` 钉住两种形状与「没有溢写文件」的情形。频率取自六个归档会话：17,084 条 `ops_bash` 回执里 12 条带截断标记（0.07%），大小都是 49,932 字符。活宿主里生效需要重启。
- `prompts/batching-guidance.md` now carries only what the host actually delivers: the first-request excerpt (Core rules and Step 0, about 2.7 KB). Everything after `<!-- first-request-excerpt-end -->` was measured to never be sent (`firstRequestExcerpt` is the only consumer the host calls), so the four worked trajectories, the anti-pattern and Common mistakes moved unchanged to `docs/batching-guidance-reference.md` as editing reference. The guidance text the model reads is byte-identical. `test/local/batching-guidance.test.mjs` now asserts the excerpt equals the whole trimmed file before the marker, and the teaching-examples check in `publication-ledger.test.mjs` reads the reference document.
- The extra file worker instance a burst creates now stays alive for five minutes instead of one (`OVERFLOW_IDLE_MS` 60 s → 300 s). Measured 2026-12-18 in the live host: after 70 s idle the file pool held one instance, a single read stayed hot (15 ms), but a two-way concurrent `Promise.all` paid 519 ms total (one 499 ms frame) and `spawns` went 4 → 5; with both instances warm a four-way burst finished in 64 ms with no new spawn. The window is exported and pinned by `test/local/overflow-window.test.mjs` (value only; the reclaim mechanism stays covered by the real-worker resident suites). Cost: one file worker (plus its host runner) may linger up to four minutes longer after a burst; the ceiling is unchanged (`maxInstances` 2).
- `prompts/batching-guidance.md` 现在只保留宿主真正会发出的部分：首请求摘录（Core rules 与 Step 0，约 2.7 KB）。经测量，`<!-- first-request-excerpt-end -->` 之后的内容从不被发送（宿主只调 `firstRequestExcerpt` 一个消费方），因此四段示例 trajectory、反模式与 Common mistakes 原样移到 `docs/batching-guidance-reference.md` 作为编辑参考。模型读到的提示文字逐字节不变。`test/local/batching-guidance.test.mjs` 改为断言「摘录 = 标记之前的整个去空白文件」；`publication-ledger.test.mjs` 的示例检查改读参考文档。
- `move` now says why it refuses a cross-volume move. Measured 2026-12-17: moving a file from `C:` to `E:` answered `move: 拒绝访问。 (os error 5)`, which reads like a permission problem; the tool is a rename with no copy-delete fallback, so the refusal now names both volumes and the way out: `move cannot cross volumes: C:\ and E:\ are different filesystems; a move is a rename, so copy the file and remove the source instead`. The code stays `ACCESS_DENIED` and nothing moves; `test/local/move-cross-volume.test.mjs` covers same-volume spellings, two volumes, names without a volume, and that the move path consults the guard before the worker.
- `move` 现在会说明它为什么拒绝跨卷移动。2026-12-17 实测：把文件从 `C:` 移到 `E:` 返回 `move: 拒绝访问。 (os error 5)`，读起来像权限问题；而它只是 rename、没有 copy+delete 回退，所以现在报出两个卷并给做法：「move cannot cross volumes: C:\ and E:\ are different filesystems; a move is a rename, so copy the file and remove the source instead」。错误码仍是 `ACCESS_DENIED`，一个文件都不动；`test/local/move-cross-volume.test.mjs` 覆盖同卷的两种拼写、跨两卷、无卷名，以及「move 路径确实在 worker 之前查了守卫」。
- Two refusals now say what actually happened. `OUTPUT_LIMIT` on an oversized request reports the measured size: `Request exceeds the 2 MiB byte budget: 2097153 bytes including the protocol framing` (probed 2026-12-17: content of exactly 2 MiB is refused because the envelope counts, and the old `Request exceeds 2 MiB` read like a content limit). A missing parent directory reports `parent directory does not exist: <path>` instead of the raw OS `系统找不到指定的文件`, which could be mistaken for a missing leaf file. Both codes are unchanged (`OUTPUT_LIMIT` / `NOT_FOUND`); the worker payload was rebuilt and the two messages re-probed through it.
- 两条拒绝消息现在说清了实际发生的事。超限请求的 `OUTPUT_LIMIT` 报出实测大小：`Request exceeds the 2 MiB byte budget: 2097153 bytes including the protocol framing`（2026-12-17 实测：内容正好 2 MiB 会被拒，因为信封也算进预算，旧的 `Request exceeds 2 MiB` 读起来像是内容上限）。父目录缺失时报 `parent directory does not exist: <路径>`，不再是系统原文「系统找不到指定的文件」，那容易被当成叶子文件不存在。两个错误码不变（`OUTPUT_LIMIT` / `NOT_FOUND`）；worker 载荷已重建，两条消息都通过它重新实测。
- `ops_bash` refuses an `rm` call with an empty operand, and says why in its own description. Measured on this machine 2026-12-17 against the bundled Niubash 1.5.0: `rm -rf ""` exits 0 and deletes the working directory (`ls` then answers `Not a directory`), the same for `rm -rf -- ""` and `rm -rf "$UNSET"`, while plain `rm ""` only errors. Upstream reports the root cause as unixwin/niubash#1243 and a real incident where a cleanup path wiped a repository; its bundled 1.5.5 still reproduces, so a version bump cannot fix it yet. The shell resolves `rm` itself (`type rm` names its own emulation), so a PATH shim cannot intercept it: the call is now refused before approval or spawn, with `INVALID_BASH_ARGUMENT` and no effect. `test/local/rm-empty-operand.test.mjs` covers the eight refused shapes, five that keep running (`echo rm -rf ""` included), and that the published tool wires the guard.
- `ops_bash` 现在会拒绝「`rm` 带空操作数」的调用，并在自己的描述里说明原因。2026-12-17 在本机对着随包 Niubash 1.5.0 实测：`rm -rf ""` 退出码 0 且**删掉当前目录**（之后 `ls` 报 `Not a directory`），`rm -rf -- ""` 与 `rm -rf "$UNSET"` 同样；而单独的 `rm ""` 只是报错。上游把根因记为 unixwin/niubash#1243，并记录过一次真实事故（清理路径把仓库整个删掉）；随包的 1.5.5 仍能复现，所以升级版本暂时修不了。这个 shell 自己解析 `rm`（`type rm` 指向它自己的模拟实现），PATH 上的垫片拦不到：现在改为在审批与 spawn 之前拒绝，返回 `INVALID_BASH_ARGUMENT` 且无副作用。`test/local/rm-empty-operand.test.mjs` 覆盖八种被拒写法、五种仍可运行（含 `echo rm -rf ""`），以及「发布出去的工具确实接了这个守卫」。
- `dsh-ops resident` says when its snapshot belongs to a host that is gone. The file is written lazily, on the first bash or file call of a host process, so after a restart it still describes the host that exited and its counters look current; `dsh-ops resident` now checks the recorded pid and appends `stale: pid N is not running; the next bash or file call refreshes it`, and `--json` carries `stale: true`. Measured on 2026-12-16: the file named pid 36388 while the live host was 33488, and one `ops_bash` call refreshed it.
- `dsh-ops resident` 现在会说明它的快照来自一个已经退出的宿主。这个文件是懒写入的——宿主进程第一次用到 bash 或 file 通道时才写——所以重启后它还描述着退出的那个宿主，而计数看起来像当前的；现在它会检查记录的 pid，并追加 `stale: pid N is not running; the next bash or file call refreshes it`，`--json` 里也带 `stale: true`。2026-12-16 实测：文件写的是 pid 36388，而当前宿主是 33488，一次 `ops_bash` 调用后就刷新了。
- An explicitly named Rust toolchain no longer falls back to another one. `findCargo` skipped a missing `DSH_OPS_CARGO` path and went on to the user cargo home, so a mistyped path built the binary with a different toolchain than the one asked for; and any executable that exited 0 from `--version` was accepted as cargo (`node --version` does), which named a toolchain that cannot build and pushed the failure into the build. A missing explicit path now fails on the spot, and an accepted cargo must report its own version. `test/local/rust-discovery.test.mjs` covers both refusals and the ambient discovery; `test/local/integrity-report.test.mjs` covers the Windows label report (a missing image is unknown with a reason, never Medium).
- 显式指定的 Rust 工具链不再悄悄回退到另一个。此前 `findCargo` 遇到不存在的 `DSH_OPS_CARGO` 会跳过并继续找用户目录下的 cargo，于是写错的路径会用**另一个**工具链构建，与要求的不是同一个；而且只要 `--version` 退出码为 0 就被认作 cargo（`node --version` 也是 0），这等于指认了一个根本不能构建的工具链、把失败推到构建阶段。现在显式路径缺失会当场失败，被接受的 cargo 必须报出自己的版本。`test/local/rust-discovery.test.mjs` 覆盖两条拒绝与环境自动发现；`test/local/integrity-report.test.mjs` 覆盖 Windows 标签报告（缺失的映像是带原因的 unknown，绝不报 Medium）。
- The JSON digest no longer turns itself off for a caller whose `exec.token` is a string. Prepared answers were keyed in a `WeakMap`, so `prepared.set("some-token", ...)` threw `Invalid value used as weak map key` inside the projection own try block: the caller saw an ordinary result and never learned that the summary it was supposed to get was skipped. It is a bounded `Map` now, and `test/local/json-digest.test.mjs` drives the whole projection with a string token (a spilled 15 KB JSON head becomes a summary with `[full output: ...]`), shows a non-JSON or too-small spill leaves the result untouched, and that a result changed after preparation keeps its own content. Verified against the previous commit: the same string-token call returned `undefined` there.
- 当调用方的 `exec.token` 是字符串时，JSON 摘要不再自动失效。此前准备好的答案存在 `WeakMap` 里，于是 `prepared.set("some-token", ...)` 会在投影自己的 try 里抛出 `Invalid value used as weak map key`：调用方只看到一条普通结果，永远不知道本该拿到的摘要被跳过了。现在是带上限的 `Map`，`test/local/json-digest.test.mjs` 用字符串 token 驱动整条投影（15 KB 的 JSON 头部变成带 `[full output: ...]` 的摘要），并覆盖「非 JSON 或过小的溢写不改结果」「准备之后结果变了则保留原内容」。对上一条提交实测过：同样的字符串 token 调用在那里返回 `undefined`。
- `bash-runtime spill-report` now has CLI tests. It reads a ledger the operator can corrupt and decides what the retention sweep may delete, and nothing drove it end to end: a ledger that cannot be read is reported as `degraded` with the reason rather than as an empty ledger, an entry whose file is gone is counted as missing, and `--sweep` without `--yes` previews and says no file was changed.
- `bash-runtime spill-report` 现在有 CLI 测试了。它读的是操作者可能写坏的账本、并决定保留扫描能删什么，此前没有任何端到端覆盖：账本读不出来时会报 `degraded` 并带上原因，而不是当成空账本；条目对应的文件已消失时计入 missing；只给 `--sweep` 不给 `--yes` 时只预览并明说没有改动任何文件。
- Workspace preparation rejects when the root cannot be resolved, instead of throwing before its promise exists. `realpathSync` threw a bare `ENOENT` out of `prepareWorkspace`, so a caller that wrote `.catch()` around the returned promise never saw it, and the message was not one of the causes this module classifies; every other refusal in the same function is a rejection. It now rejects with `cannot be resolved (ENOENT)` and names the root. `test/local/workspace-preparation.test.mjs` covers the no-op platform and mode, the relative root, the missing root (asserting no synchronous throw), a root reached through a junction, and two concurrent preparations running the script once.
- 工作区准备在根目录解析不了时返回拒绝，而不是在 promise 还不存在时抛出。此前 `realpathSync` 会把一个裸 `ENOENT` 从 `prepareWorkspace` 里同步抛出，于是用 `.catch()` 包住返回值的调用方永远看不到它，而且那条消息不属于本模块分类过的任何原因；同函数里其它拒绝都是 rejection。现在它返回 `cannot be resolved (ENOENT)` 并点名根目录。`test/local/workspace-preparation.test.mjs` 覆盖：无需准备的平台与模式、相对根、缺失根（断言不会同步抛）、经 junction 到达的根、以及两次并发准备只跑一次脚本。
- The spill ownership ledger has tests. `lib/shells/spill-ledger.js` decides which files the retention sweep may even consider, and had none: these cases drive its public API against a private `DSH_HOME` and pin that a duplicate path replaces its facts, a relative path is ignored rather than trusted, `forget` removes the line from the file (checked by parsing the lines, not by searching raw JSON text), and an unwritable ledger degrades to memory with a named reason instead of throwing. Two of the first four assertions were wrong for test-side reasons - `recordedAt` is the ledger clock, not the caller number, and JSON escapes the path separators - and both were corrected rather than worked around.
- spill 归属账本现在有测试了。`lib/shells/spill-retention.js` 决定保留扫描有资格看哪些文件，而 `lib/shells/spill-ledger.js` 在此之前没有任何测试：这些用例用私有 `DSH_HOME` 驱动它的公开 API，钉住「同一路径重复记录以最新事实为准」「相对路径被忽略而不是被信任」「`forget` 把行从文件里删掉（解析行来验证，而不是在原始 JSON 文本里搜子串）」「账本不可写时降级到内存并给出原因，而不是抛错」。前四条断言里有两条错在测试侧——`recordedAt` 是账本自己的时钟而不是调用方给的数字、JSON 会转义路径分隔符——两条都是改正而不是绕过。
- The host spill retention now has tests. `lib/shells/spill-retention.js` is the module that deletes complete-output spill files (14 KB, previously referenced by no test at all); it is driven here through its own seams, with the real filesystem under a `dsh-subprocess-*` directory, and the three claims its documentation makes are pinned: the window is strictly older-than (`retentionDays: 0` deletes nothing, budget included), the budget evicts oldest first until the retained bytes fit, and inspection never deletes.
- 宿主 spill 保留现在有测试了。`lib/shells/spill-retention.js` 是删除完整输出 spill 文件的那个模块（14 KB，此前**没有任何测试**引用它）；现在通过它自己的 seam 驱动、文件系统用真实的 `dsh-subprocess-*` 目录，把它文档里的三条断言钉住：窗口是严格「更老-than」（`retentionDays: 0` 什么都不删，预算也一样），预算按最旧优先删到保留字节数以内，检查模式从不删除。
- A batch that partly completed is counted as partial, not as a failure. The worker calls that status `partial_completion`, the projection maps it to a partial outcome with a continuation, and the ledger recorded the word verbatim while its three columns only knew `partial`: one real row from 2026-12-16 sat in the fail column and, because the stored `failed` flag was trusted over the status on read, it stayed there. The status is normalized where the ledger writes, the flags accept the word, and a reader lets a partial status outrank a stored failure flag. Measured on this ledger: the batch row moved from `failed 31 / partial 10` to `failed 30 / partial 11`, with `calls 42` unchanged.
- 部分完成的批处理现在算 partial，而不是失败。worker 把这种状态叫 `partial_completion`，投影层把它映射成「带续传的 partial 结果」，而账本原样记下了这个词，三列却只认 `partial`：2026-12-16 的一条真实记录因此落在失败列，而且读取时「已存的 `failed` 旗标」压过了状态，于是它一直留在失败列。写入时会把状态归一，旗标函数接受这个词，读取时则让 partial 状态压过已存的失败旗标。在本机账本上实测：batch 那一行从 `failed 31 / partial 10` 变成 `failed 30 / partial 11`，`calls 42` 不变。
- `uninstall --json` is refused instead of quietly printing prose. The option table accepts `--json` for every command, and every other report honours it; `uninstall` printed its human report and exited 0, so a pipeline that asked for machine-readable output read success from a report it could not parse. The usage line never listed the flag for this command, so the command now says so and exits 1. `test/local/cli-json-flag.test.mjs` covers the refusal, a positive control (`disk status --json` parses), and the plain report.
- `uninstall --json` 不再默默打印散文。选项表对每条命令都接受 `--json`，而其它报告都真的输出 JSON；`uninstall` 却打印人类报告并以 0 退出，于是向它要机器可读输出的流水线，从一个解析不了的东西里读到了「成功」。用法行从未给这条命令列过该开关，所以现在它会明说并退出 1。`test/local/cli-json-flag.test.mjs` 覆盖这个拒绝、一个正对照（`disk status --json` 可解析）以及不带开关的普通报告。
- Uninstall names the artefacts it leaves in temp. The report ended with "this command only removes the runtime and state the plugin wrote outside the profile", which stopped being true once result spills moved to `<OS temp>/dsh-ops-spill-*`: `dsh-ops uninstall --dry-run` now reports those directories and the session fence directories (counts, files, bytes, measured on this host as 48 directories, 49 files, 3.5 MB) and says to reclaim the spills before removing the plugin or delete the directories afterwards. The walk goes through the module single guarded listing helper, so the "exactly one listing call" invariant still holds.
- 卸载报告现在会点名它留在临时目录里的东西。此前报告结尾写着「本命令只删除插件写在 profile 之外的运行时与状态」，而在结果溢写搬到 `<OS temp>/dsh-ops-spill-*` 之后这句话就不成立了：`dsh-ops uninstall --dry-run` 现在会报出这些目录与会话护栏目录的目录数、文件数、字节数（本机实测 48 个目录、49 个文件、3.5 MB），并说明要么在卸载前用回收命令清掉溢写、要么事后自己删目录。遍历走的是模块里那个唯一的受守卫列表函数，所以「只有一处列表调用」这条不变量仍然成立。
- A long command is cut between characters, never inside one. The trace keeps 120 units of the masked command; a plain cut can land between the two halves of a surrogate pair, and the escaped lone surrogate that reaches the file is not a character anyone can read back - measured with 119 ASCII characters followed by an emoji, which wrote `\ud83d` into the JSON line. The pair now stays whole and the head is still marked with an ellipsis.
- 过长的命令现在切在字符之间，绝不切在字符内部。轨道保留掩码后命令的 120 个 UTF-16 单元；直接切会落在代理对的两半之间，落到文件里的孤立代理项不是任何人能读回的字符——实测 119 个 ASCII 字符后面跟一个 emoji，JSON 行里写进了 `\ud83d`。现在代理对整对保留，被截断时仍以省略号结尾。
- The test run no longer writes the operator state it measures. `lib/` resolves the usage ledger, the resident health snapshot, the capability cache and the spawn trace under `DSH_HOME`, and the trace is additionally armed by a marker file there, so a suite that inherited the real home left its own records in those files: measured 2026-12-16, the spawn trace gained entries with `argv: "fake-c"` from `resident-client.test.mjs` while the host marker was armed. `scripts/test-local.mjs` now gives every run a private `DSH_HOME` and a marker path that does not exist, so the same suite leaves `usage.jsonl` and `spawn-trace.jsonl` byte-count unchanged (2415 lines and 241 lines, before and after).
- 测试运行不再往它只是要测量的操作者状态里写东西。`lib/` 把 usage 账本、常驻健康快照、能力缓存与 spawn 轨道都解析到 `DSH_HOME` 下，而轨道还会被该目录里的标记文件额外打开，于是继承真实 home 的套件会把自己的记录留在这些文件里：2026-12-16 实测，宿主标记开着时，`resident-client.test.mjs` 往操作者的轨道里写进了 `argv: "fake-c"` 的行。现在 `scripts/test-local.mjs` 给每次运行一个私有 `DSH_HOME` 和一个不存在的标记路径，同一套件跑完 `usage.jsonl` 与 `spawn-trace.jsonl` 行数不变（2415 行与 241 行，跑前跑后一致）。
- The frame trace masks the credential shapes it claimed to. It wrote command lines to disk with `NAME=value` assignments masked, but the pattern demanded a character before the keyword, so a bare `PASSWORD=` or `KEY=` reached the file in clear text; an `Authorization: Bearer` value, credentials inside a URL (`postgres://user:pass@host`) and a credential-named flag value (`--token X`) were never masked at all, and my own first test asserted that a header survived intact. All four shapes are masked now, the closing quote of a `-H "..."` argument is preserved, and `test/local/bash-frame-masking.test.mjs` pins each one by writing a frame and reading the line back.
- 帧追踪现在真的会掩掉它声称掩掉的凭据形状。此前它把命令行写进磁盘时只处理 `NAME=value`，而且那条模式要求关键字前必须有一个字符，所以裸写的 `PASSWORD=`、`KEY=` 会原样落到文件里；`Authorization: Bearer` 的值、URL 里的 `postgres://user:pass@host`、带凭据名的参数值（`--token X`）则**从未**被掩码——我自己第一版测试还断言过 header 会保持原样。现在四种形状都会掩码，`-H "..."` 的收尾引号保留，`test/local/bash-frame-masking.test.mjs` 用「写一帧、读回来」的方式逐条钉住。
- The mount proof now kills a worker that ignores terminate, and says how long it actually waited. On 2026-12-16 the probe reported `terminate: the process did not settle within 2000 ms` having waited 7,308 ms: the timer ran on an event loop the 12,061 ms frame had blocked, so the number in the message was the budget, not the wait. The step now escalates to a kill (recorded as `escalated: true` when it settles only after that), states the elapsed time beside the budget when it still does not, and the mount deadline is 30,000 ms instead of 20,000 - the same boot that produced the warning spent 19,416 ms of the 20,000. 1156/1156.
- 挂载证明现在会杀掉忽略 terminate 的 worker，并说出它真正等了多久。2026-12-16 那次它报的是 `terminate: the process did not settle within 2000 ms`，实际等了 7,308 ms：定时器跑在一个被 12,061 ms 那帧堵住的事件循环上，所以消息里的数字是预算，不是等待。这一步现在会升级为 kill（只有在 kill 之后才落定时记 `escalated: true`），仍然收不掉时把真实耗时与预算一起写出；挂载截止时间也从 20,000 ms 提到 30,000 ms——那次出警告的启动，在 20,000 ms 里花掉了 19,416 ms。1156/1156。
- The parent shell can now record its frames. When every `ops_bash` call answered exit 1 with no output on 2026-12-16, nothing on disk said what the command was: a frame like that is indistinguishable from a command that failed by itself, so `doctor` and `dsh-ops resident` were reporting the truth as far as they could see it. With tracing armed (`DSH_OPS_SPAWN_TRACE=1`, or the `~/.dsh/dsh-ops/spawn-trace.on` marker, so a running host needs no restart), each settled frame appends one `kind: "bash-frame"` line: `argv0`, `chars`, a masked `head` of at most 120 characters, `ms`, `exit`, `outBytes`, `errBytes`, and `died`/`timedOut`/`cancelled` when they apply. Credential-looking `NAME=value` assignments are masked before anything reaches disk. Off, it costs one `existsSync` per frame. 1155/1155.
- 常驻父 shell 现在可以记录它的帧。2026-12-16 那次每个 `ops_bash` 都以 exit 1、无输出失败时，磁盘上没有任何东西说明那条命令是什么：这种帧与「命令自己失败」无法区分，所以 `doctor` 与 `dsh-ops resident` 报的是它们能看到的实话。打开追踪后（`DSH_OPS_SPAWN_TRACE=1`，或 `~/.dsh/dsh-ops/spawn-trace.on` 标记文件，运行中的宿主无需重启），每个落定的帧追加一行 `kind: "bash-frame"`：`argv0`、`chars`、最多 120 字符且已脱敏的 `head`、`ms`、`exit`、`outBytes`、`errBytes`，以及适用时的 `died`/`timedOut`/`cancelled`。名字像凭据的 `NAME=value` 在落盘前就换成掩码。关着的时候，每帧只多一次 `existsSync`。1155/1155。
- A parent shell is now keyed by the file it was started from, not just by its path. The pool was `binary|tempRoot`, so rebuilding or retiring the binary behind that path left the old process answering every frame; measured 2026-12-16, a live payload rebuild left every `ops_bash` call answering exit 1 with no output for twenty minutes while `doctor` reported the payload, capabilities and both channels green, and only a host restart brought bash back. The identity (`mtimeMs:size`, or `missing`) is read on every call, and a changed identity closes the superseded pool instead of leaking it. Reproduction attempt, same day: two payload swaps (the second with a new sha256), the full suite, `verify.ps1` and the mutation gate all left bash answering normally, and killing the parent made the next call start a fresh one in the same call. So the swap does not explain that outage, whose trigger is still unknown; this pins the invariant the pool was missing, and `test/local/persistent-bash-binary-identity.test.mjs` fails if the key goes back to the path alone. 1154/1154.
- 常驻父 shell 现在按「它是从哪个文件起的」分池，而不是只看路径。此前池键是 `binary|tempRoot`，所以换掉或退休路径背后的二进制之后，旧进程仍在回答每一帧；2026-12-16 实测：一次运行期载荷重建让每个 `ops_bash` 调用都以 exit 1、无输出失败二十分钟，而 `doctor` 报载荷、能力、两条通道全绿，只有重启宿主才恢复 bash。现在每次调用都读一次身份（`mtimeMs:size`，或 `missing`），身份一变就关掉被顶替的池而不是泄漏它。当日复现尝试：两次换载荷（第二次还换了 sha256）、全量套件、`verify.ps1`、变异门都跑过，bash 全程正常；直接杀掉父进程后，下一次调用就在同一次里起了新父进程。所以换载荷解释不了那次故障，触发条件仍未知；这条修的是池原本缺的那条不变量，键退回只看路径时 `test/local/persistent-bash-binary-identity.test.mjs` 会红。1154/1154。
- Result spills have their own directory and one command that reclaims them. A read too large to hand back inline used to write `spill-<hash>.json` into the session write fence (`<OS temp>/dsh-ops-session-*`), a directory whose only owner is the session: the same place holds writes the file tools are still expected to find, so no command could ever remove a spill that had been on disk for days. Spills now land in `<OS temp>/dsh-ops-spill-<hash16>`, ownership row R14 names that directory as renewable/explicit-command, and `dsh-ops cache reclaim --kind spill-result --yes --all-hosts-stopped` removes the files past a seven-day retention age. The age is the whole evidence: nothing in a spill records which conversation wrote it, so the explicit command is what accepts that risk and no automatic pass touches these files. `disk status` reports the row; `docs/disk-and-cache.md` and `docs/磁盘与缓存.md` carry R14 and the new reclaim entry. 1153/1153.
- 结果溢写有了自己的目录，也有一条能回收它的命令。此前读取结果大到不能内联时，`spill-<hash>.json` 被写进会话写入护栏（`<OS temp>/dsh-ops-session-*`），而那目录的唯一主人是会话：同一处还放着文件工具要写的用户内容，因此没有任何命令能删掉一个已经躺了几天的溢写文件。现在溢写落在 `<OS temp>/dsh-ops-spill-<hash16>`，归属行 R14 把它记作 renewable／explicit-command，`dsh-ops cache reclaim --kind spill-result --yes --all-hosts-stopped` 删除超过七天保留期的文件。年龄就是全部证据：溢写文件里没写它是哪个会话写的，所以由显式命令承担这个判断，自动流程永不碰这些文件。`disk status` 会报这一行；`docs/disk-and-cache.md` 与 `docs/磁盘与缓存.md` 已补上 R14 和新的回收入口。1153/1153。
- A scan that skipped files by size no longer advises an action that cannot work. Files above the 32 MiB per-file cap (`native/crates/ops-search/src/scan.rs:23`) are skipped wherever they sit, yet an incomplete scan only ever said "Narrow path to a smaller readable subdirectory" - measured on a directory holding one matching small file and one 45 MB file: `matched: 1`, `skippedFiles: 1`, `skipReasons: {"oversized": 1}`, and that advice, which narrowing cannot satisfy and which never names the cap or the reader that does stream. When every skip is `oversized`/`invalid-encoding`, the advice now says how many files were not searched, names the 32 MiB cap, and points at `inspect_local_file` (it streams - the same 45 MB file reads fine by range, revision matching `sha256sum`). The row-limit and generic branches are unchanged. Payload rebuilt (sha256 19335020..., 4,504,576 bytes); verified live on that directory. Rust test `an_oversized_file_is_named_because_narrowing_the_path_cannot_help`. 1118/1118.
- 因文件过大而被跳过的扫描，不再建议一个做不到的动作。超过 32 MiB 单文件上限的文件（`native/crates/ops-search/src/scan.rs:23`）放在哪里都会被跳过，而不完整扫描只会说「Narrow path to a smaller readable subdirectory」——实测一个目录里放一个含匹配的小文件和一个 45 MB 文件：`matched: 1`、`skippedFiles: 1`、`skipReasons: {"oversized": 1}`，建议就是那一句，而缩小路径无法满足它，也从未说明上限是多少、哪个读取器能读。现在当跳过原因全部是 `oversized`／`invalid-encoding` 时，建议会说清有几个文件没被搜索、点名 32 MiB 上限、并指向 `inspect_local_file`（它是流式的——同一个 45 MB 文件按 range 读取正常，revision 与 `sha256sum` 一致）。row-limit 与通用分支一字未改。载荷已重编（sha256 19335020…，4,504,576 字节）并在该目录现场验证。Rust 测试 `an_oversized_file_is_named_because_narrowing_the_path_cannot_help`。1118/1118。
- A literal first segment in the glob now steers the walk. Measured before: `grep{path:".", glob:["dsh-ops-local/**/*.rs"]}` answered `matched: 0`, `scannedFiles: 10000`, `truncatedBy: scan-budget` - the budget was spent in sibling directories before the named one was reached. `Patterns` now derives the literal first segment that every positive entry shares (ASCII only, no `*?[{`, compared with the matcher's own ASCII case folding) and `visit` at depth 0 skips descending into top-level directories whose name differs, recording them as `prefix` in `skipReasons` (an exclusion, not a gap). Measured after, same workspace: `matched: 7`, `scannedFiles: 1641`, `scanComplete: true`, `skipReasons {excluded: 18, pattern: 1452, prefix: 43}`, and the narrowed query (`path: "dsh-ops-local"`) returns the same five files; `**/*.rs`, which has no literal first segment, still reaches the 10,000-file budget, so pruning happens only where the pattern shape proves it safe. Only the descent is skipped - files keep the ordinary accounting, which is why the existing exclusion and walk/index parity tests still pin the same counts. Equivalence is proven by test rather than argued: `scan_tests.rs` compares the walk against an independent recursive enumeration filtered by `patterns.matches` for `a/**/*.js`, `**/*.js`, `*.js`, divergent prefixes, `{a,b}/**`, a wildcard first segment and the case-folded `A/**`. Payload rebuilt (sha256 8e0c57c8..., 4,507,648 bytes); both tool descriptions and the generated contracts now say what actually happens. Proposal `提案-20261216-字面前缀剪枝.md` (PASS, 裁决：做). 96 Rust tests in the crate.
- glob 里的字面前缀现在会带着遍历走。改前实测：`grep{path:".", glob:["dsh-ops-local/**/*.rs"]}` 返回 `matched: 0`、`scannedFiles: 10000`、`truncatedBy: scan-budget`——预算在走到那个目录之前就被兄弟目录花光了。现在 `Patterns` 派生「所有正向 pattern 共有的字面第一段」（仅 ASCII、不含 `*?[{`，比较用匹配器自己的 ASCII 大小写折叠），`visit` 在 `depth == 0` 跳过第一段不符的顶层目录，并在 `skipReasons` 里记为 `prefix`（属排除，不是缺口）。同一工作区改后实测：`matched: 7`、`scannedFiles: 1641`、`scanComplete: true`、`skipReasons {excluded: 18, pattern: 1452, prefix: 43}`，而把 `path` 收窄到 `dsh-ops-local` 的那次查询返回同样的五个文件；`**/*.rs` 没有字面第一段，仍然撞到 1 万文件预算——只有 pattern 的形状能证明安全时才剪。只跳过「下降」，文件仍走原有计数，这也是既有的排除计数与 walk/index 一致性测试仍能钉住同一组数字的原因。等价性是测出来的、不是讲出来的：`scan_tests.rs` 用「独立递归枚举 + `patterns.matches`」作为参照，覆盖 `a/**/*.js`、`**/*.js`、`*.js`、多前缀、`{a,b}/**`、通配第一段与大小写折叠的 `A/**`。载荷已重编（sha256 8e0c57c8…，4,507,648 字节）；两份工具描述与生成的契约文档已改成事实。提案 `提案-20261216-字面前缀剪枝.md`（PASS，裁决：做）。该 crate 96 个 Rust 测试。
- The delivery gate now type-checks the Rust test targets. It could not see them before: `scripts/verify-suite.mjs` stamped only `bin/lib/scripts/test`, so `native/` was outside the key and a Rust-only change triggered nothing - which is how `scan_tests.rs:650` stopped compiling on 2026-12-11 and 92 `ops-search` tests never ran for five days. The key now includes `native/` (`target/` stays skipped) and a third gate runs `cargo check --workspace --all-targets --offline`: every test target is type-checked without linking, so no MSVC environment is needed (measured 13.8 s cold, about a second warm). A missing toolchain prints `SKIP: cargo is not on PATH, the Rust test targets were not type-checked` and still exits 0 - an explicit skip, not a red gate - and that run still records the stamp, so a machine without cargo states the skip once instead of on every turn. Verified three ways: a forced run prints "running 3 gates" then `rust-tests: every test target type-checks` and "all 3 gates passed"; re-injecting the 12-11 error (`&[]` where `walk` wants `&Patterns`) turns it into exit 1 with the `E0308` tail and "the rust-tests gate failed (exit 101)"; reverting returns exit 0. The closing line no longer claims "both gates". Proposal `提案-20261216-交付门编译Rust测试.md` (PASS, 裁决：做).
- 交付门现在会类型检查 Rust 测试目标。此前它看不到：`scripts/verify-suite.mjs` 的树指纹只覆盖 `bin/lib/scripts/test`，`native/` 在键之外，所以纯 Rust 改动什么都不触发——`scan_tests.rs:650` 在 2026-12-11 编不过、`ops-search` 的 92 个测试五天没跑，就是这么漏掉的。现在键含 `native/`（`target/` 仍跳过），并有第三道闸跑 `cargo check --workspace --all-targets --offline`：所有测试目标都做类型检查但不链接，因此不需要 MSVC 环境（实测冷跑 13.8 秒、热跑约 1 秒）。没有工具链时打印 `SKIP: cargo is not on PATH, the Rust test targets were not type-checked` 并仍退出 0——是明确跳过、不是假红——这次仍会写 stamp，所以没有 cargo 的机器只在树变动时说明一次，而不是每轮刷屏。三种方式验证：强制跑打印「running 3 gates」→「rust-tests: every test target type-checks」→「all 3 gates passed」；把 12-11 那个错误重新注入（`walk` 要 `&Patterns` 处传 `&[]`）后变成退出 1，带 `E0308` 尾巴与「the rust-tests gate failed (exit 101)」；撤回后退出 0。结尾文案不再写「both gates」。提案 `提案-20261216-交付门编译Rust测试.md`（PASS，裁决：做）。
- The write path's boundaries are now pinned, not just its refusals. Three cases were added to `test/local/write-refusals.test.mjs`: an empty `oldText` is `INVALID_ARGUMENT` ("oldText must not be empty") with the file unchanged; `maxReplacements` exactly equal to the match count succeeds instead of tripping the ceiling (three `X` in, `maxReplacements: 3`, `Y Y Y` out); and a `diff` whose proposed content exceeds the 2 MiB request budget is `OUTPUT_LIMIT` before anything is compared. Writing the second case corrected me: I asserted `changed: 1` expecting a file count, and the answer was 3 - `docs/file-contracts.md:21` says "`changed` counts applied literal replacements, not files", so the test now asserts 3 and cites that line. My earlier reading of a two-file case had coincided with both meanings. 1148/1148.
- 写路径的边界现在也被钉住了，不只是拒绝。`test/local/write-refusals.test.mjs` 新增三条：空 `oldText` 报 `INVALID_ARGUMENT`（「oldText must not be empty」）且文件不变；`maxReplacements` 恰好等于匹配数时成功而不是撞天花板（三个 `X` 进来、`maxReplacements: 3`、`Y Y Y` 出去）；`diff` 的待比较内容超过 2 MiB 请求预算时在比较之前就 `OUTPUT_LIMIT`。写第二条时纠正了我自己：我断言 `changed: 1`（当文件数），实际是 3——`docs/file-contracts.md:21` 写的是「`changed` counts applied literal replacements, not files」，所以测试现在断言 3 并引用了那一行。我此前对一个双文件案例的读法，恰好两种含义都成立。1148/1148。
- A suppressed line number never reaches the transcript as zero. `grep` with `lineNumbers: false` answers `line: 0` (the sentinel the #1045 repair codified in `test/local/upstream-fixes.test.mjs`), and a renderer that printed `item.line` directly would show `0 | end` - a line that cannot exist. Measured through the real renderer instead of guessed: with the flag off the transcript reads `a.txt | end`, with it on `a.txt:3 | end`, so nothing was wrong; the guard exists because the sentinel lives in the data and only the renderer keeps it out of the text. `test/local/line-suppression-render.test.mjs` pins all three halves: the suppressed row renders without a number, a real row keeps its number, and the projection still returns 0 for definitions rows while passing content rows through. 1145/1145.
- 被抑制的行号永远不会以 0 的形式出现在正文里。`grep` 的 `lineNumbers: false` 返回 `line: 0`（`test/local/upstream-fixes.test.mjs` 里 #1045 修复定下的哨兵值），若渲染器直接打印 `item.line`，就会显示 `0 | end`——一个不存在的行号。这次没有靠猜：走真实渲染器实测，关掉行号时正文是 `a.txt | end`、开启时是 `a.txt:3 | end`，所以**没有缺陷**；留这道闸是因为哨兵在数据里，只靠渲染器把它挡在正文外。`test/local/line-suppression-render.test.mjs` 钉住三件事：被抑制的行不出现数字、真实行保留数字、投影层对 definitions 行仍返回 0 而 content 行原样透传。1145/1145。
- `remove` now proves it refuses what the contract says it refuses. The link suite already pinned the junction fence for `stat`, `inspect_local_file` and `glob`; `remove` is the one mutation that could otherwise be tempted to unlink a directory or a link, and nothing exercised it. Measured through the packaged worker: a directory answers `IS_DIRECTORY` ("choose a file, or list directory entries with the shell"), a junction answers `PATH_RESTRICTED` ("Links, reparse points and special objects are not traversed"), and the file inside the refused directory is still there afterwards. The helper now takes a `write` option so a mutation can be driven without loosening the read-only default for every other case. 1142/1142.
- `remove` 现在被证明会拒绝它承诺拒绝的东西。链接围栏此前只为 `stat`、`inspect_local_file` 与 `glob` 钉过；`remove` 是唯一一个「可能被诱惑去删目录或删链接」的写操作，而它没有被覆盖。用打包 worker 实测：目录得到 `IS_DIRECTORY`（「choose a file, or list directory entries with the shell」），junction 得到 `PATH_RESTRICTED`（「Links, reparse points and special objects are not traversed」），而且被拒之后目录里的文件仍在。辅助函数新增 `write` 选项，让写操作可以单独放开，其余用例的只读默认不变。1142/1142。
- The two offset bases are now pinned in one place. `glob` and `grep` document a 0-based `offset` while `inspect_local_file` and `read_table` count from 1, and a caller who assumes the wrong base is silently one page off - the same trap that made the first `diff` test wrong (measured then: `diff` counts from 0). `test/local/offset-bases.test.mjs` drives the packaged worker over a three-file fixture and a four-row CSV: glob offset 0 is `a.txt` and offset 1 is `b.txt` with `nextOffset: 1`; grep offset 1 on a one-line file returns nothing; inspect offset 1 (and legacy 0) is line 1; read_table offset 1 is the `1,one` row and offset 2 is `2,two`. Separately, the whole local suite was run serially (`--test-concurrency=1`, 141 s): 1139/1139, so no test depends on another test's ordering. 1141/1141.
- 两套 offset 基数现在被钉在一处。`glob` 与 `grep` 文档写的是 0 基，而 `inspect_local_file` 与 `read_table` 从 1 数起；谁按错基数去取，就会静默偏差一页——上一轮 `diff` 的测试第一版正是栽在这上面（当时实测 `diff` 是 0 基）。`test/local/offset-bases.test.mjs` 用三文件夹具与四行 CSV 驱动打包 worker：glob 的 offset 0 是 `a.txt`、offset 1 是 `b.txt`、`nextOffset: 1`；单行文件用 grep offset 1 取不到东西；inspect 的 offset 1（以及遗留的 0）都是第 1 行；read_table 的 offset 1 是 `1,one` 行、offset 2 是 `2,two` 行。另外把本地整套测试串行跑了一遍（`--test-concurrency=1`，141 秒）：1139/1139，说明没有测试依赖别的测试的先后。1141/1141。
- The session-scratch entry no longer calls the plugin's own artifacts user work. `disk status` classifies `<OS temp>/dsh-ops-session-*` as `user-artifact` with `never-touch` and described it as "per-session temporary directories that hold user/model work" - but measured today, 54 such directories held 62 files and every one of them was a `spill-*.json` written by this plugin's result spill (`lib/execution/spill.js:69` uses the same directory as the file-tool write fence); not one held a file-tool write. The policy is unchanged (nothing may delete them yet, and `totals.reclaimableBytes` is still 0): only the description now says what the directory is, because the entry that would ever ask to reclaim it reads that sentence. Whether these files should be reclaimable at all is a decision, and `dsh-ops-local-review/tools/提案-20261216-结果溢写文件归属与回收.md` lays out the three options with their costs.
- 会话暂存目录那条不再把插件自己的产物说成用户数据。`disk status` 把 `<OS temp>/dsh-ops-session-*` 归为 `user-artifact`／`never-touch`，描述写的是「per-session temporary directories that hold user/model work」——但今天实测：54 个这样的目录里共 62 个文件，**全部**是本插件结果溢写写下的 `spill-*.json`（`lib/execution/spill.js:69` 与文件工具写入护栏共用同一目录），没有一份是文件工具写的。策略未动（目前没有任何东西能删它们，`totals.reclaimableBytes` 仍是 0），只把描述改成事实——因为将来真要回收时，读的正是这句话。这些文件该不该可回收是个决定，三个选项与代价写在 `dsh-ops-local-review/tools/提案-20261216-结果溢写文件归属与回收.md`。
- Documentation examples are now checked against the capability schemas. After finding an example that taught a refused call (`docs/CHANGELOG.md:55`), the same question was asked of every example: 26 `tools.<name>({...})` calls across `docs/**/*.md` (excluding the changelog) resolve to a declared capability, and not one names a field the schema does not declare. `test/local/doc-example-fields.test.mjs` keeps it that way: it scans every call, maps `ops_` names onto the PTC schema, and fails on an undeclared field. Vacuity is checked too - the scanner must find at least 15 calls (it finds 26), and a unit case proves it returns top-level keys only (`{a, b:{c}, d:[...], e:"x, y"}` -> `a, b, d, e`). A synthetic `bogus` field is flagged, so the gate bites. 1139/1139.
- 文档示例现在对着能力 schema 校验。上一轮发现一个教了被拒调用的例子（`docs/CHANGELOG.md:55`）之后，我把同一个问题问给了所有示例：`docs/**/*.md`（不含 changelog）里 26 处 `tools.<name>({...})` 调用都能对应到已声明的能力，且没有一处写了 schema 没声明的字段。`test/local/doc-example-fields.test.mjs` 把这件事钉住：逐处扫描、把 `ops_` 名字映射到 PTC schema、遇到未声明字段即失败。空转也一并检查——扫描器至少要看得到 15 处调用（实际 26 处），另有一条单元用例证明它只取顶层键（`{a, b:{c}, d:[...], e:"x, y"}` → `a, b, d, e`）。合成的 `bogus` 字段会被判出来，说明这道闸确实会响。1139/1139。
- A shipped example stops calling something the product refuses. `docs/native-ptc.md` paged the batch receipt with `ops_result({action: "page", id: batch.data.detailsRef})`, and `detailsRef` is a job id: measured on a fresh three-operation batch, that call answers `INVALID_ARGUMENT: Result accepts owned ref:// page/release; legacy references require a live PTC parent`. The same claim was corrected in the tool descriptions earlier (`docs/CHANGELOG.md:53`), but this page kept teaching it. The example now says the receipts live behind that job id, names `reference.refId` as the observation that can be paged (a host without result storage mints none - measured on a 120-operation batch: all 120 omitted, no `reference`), and `test/local/doc-paging-claims.test.mjs` reads every `docs/**/*.md` for a `page`/`release` call whose id comes from a `detailsRef`. The gate bites: its pattern matches the pre-fix text in `HEAD`, so it is not a passing formality. 1137/1137.
- 出厂示例不再教一个产品会拒绝的调用。`docs/native-ptc.md` 用 `ops_result({action: "page", id: batch.data.detailsRef})` 翻 batch 回执，而 `detailsRef` 是 job id：在一个新跑的三个操作 batch 上实测，这个调用答 `INVALID_ARGUMENT: Result accepts owned ref:// page/release; legacy references require a live PTC parent`。同样的说法早就从工具描述里改掉了（`docs/CHANGELOG.md:53`），这一页却还在教。现在示例写清回执留在那个 job id 名下，可翻页的是 `reference.refId`（没有结果存储的宿主根本不发它——120 个操作的 batch 实测：120 条全 omitted、没有 `reference`），并新增 `test/local/doc-paging-claims.test.mjs`，扫遍 `docs/**/*.md` 里 id 取自 `detailsRef` 的 `page`／`release` 调用。这道闸确实会响：它的正则能匹配 `HEAD` 里改前的文本，不是走过场。1137/1137。
- `edit_file` and `move` now assert the bytes, not only the rendering. Probes: two non-overlapping edits land together (`alpha`/`delta` both changed, one write); overlapping edits answer `EDIT_CONFLICT: Edits overlap in the original file; no edits applied` and leave the bytes identical; a `dryRun` reports `dryRun: true`, `changed: 0`, the file unchanged, and the item carries `revisionBefore` while the top-level `revision` is the one the plan would produce; `move` with a stale revision answers `REVISION_CONFLICT` with the source still present and no destination, and the same move with the observed revision completes. The dry-run receipt is worth reading twice: its top-level `revision` is hypothetical, so a caller who reuses it as `expectedRevision` on the next real edit gets a conflict - correct, and why the test asserts `revisionBefore` separately instead of treating `revision` as current. `test/local/edit-and-move.test.mjs`, 4 cases. 1135/1135.
- `edit_file` 与 `move` 现在断言的是字节，不只是渲染。探针结果：两个不重叠的编辑一起落地（`alpha` 与 `delta` 都改了，一次写入）；重叠编辑返回 `EDIT_CONFLICT: Edits overlap in the original file; no edits applied` 且字节完全不变；`dryRun` 报 `dryRun: true`、`changed: 0`、文件未改，条目里带 `revisionBefore`，而顶层 `revision` 是这套编辑**将会**产生的那个；`move` 用过期的 revision 返回 `REVISION_CONFLICT`，源文件仍在、目标不存在，换成观测到的 revision 则完成。dry-run 的回执值得读两遍：它顶层的 `revision` 是假设值，谁把它当成当前 `expectedRevision` 去用，下一次编辑会冲突——这是对的，也正是测试单独断言 `revisionBefore`、不把 `revision` 当现值的原因。`test/local/edit-and-move.test.mjs`，4 条。1135/1135。
- `diff` now has behavioural coverage, and the first version of the test was wrong. Probes: changing line 5 of a ten-line file returns two items (`remove` then `add`, both at line 5), `hunk {added: 1, removed: 1, startLine: 5}`, differing before/after revisions; identical content returns `items: []`, `total: 0`, an empty hunk and one revision; a junction is refused with `PATH_RESTRICTED` by both `stat` and `inspect_local_file`, and `glob` neither lists it nor walks into it (the target appears once, as `real-dir/inner.txt`). The test asserted 1-based paging and failed: the shared `integer` parameter is documented as `Nonnegative integer (0-based)`, so offset 0 is the first item - unlike `inspect`/`read_table` whose offsets are 1-based lines. The test now pins the 0-based base (offset 2 is past the end and still `complete: true`), so a future switch breaks loudly instead of handing a caller the second item. `test/local/diff-and-links.test.mjs`, 4 cases. 1131/1131.
- `diff` 现在有行为覆盖了，而我写的第一版测试是错的。探针结果：十行文件改第 5 行 → 两条 item（`remove` 后 `add`，都在第 5 行）、`hunk {added: 1, removed: 1, startLine: 5}`、前后 revision 不同；内容相同 → `items: []`、`total: 0`、空 hunk、revision 相同；junction 被 `stat` 与 `inspect_local_file` 以 `PATH_RESTRICTED` 拒绝，`glob` 既不列它也不走进去（目标只出现一次，形如 `real-dir/inner.txt`）。测试最初按 1 基分页写，跑挂了：共用的 `integer` 参数定义写的是 `Nonnegative integer (0-based)`，`diff` 的 offset 从 0 开始——与 `inspect`/`read_table` 的 1 基行偏移相反。现在测试把 0 基这件事钉住（offset 2 越界返回空且仍是 `complete: true`），将来若有人改成 1 基会立刻变红，而不是让调用方静默拿到第二项。`test/local/diff-and-links.test.mjs`，4 条。1131/1131。
- The write path's refusals now have a test that re-reads the disk. Four contracts were measured first and all behaved: `write_file` without `expectedRevision` is `INVALID_ARGUMENT: write_file: missing field expectedRevision` and creates nothing; a 2 MiB + 1 KiB request is `OUTPUT_LIMIT: Request exceeds 2 MiB` and creates nothing; `edit_file` with an `oldText` that appears twice is `EDIT_CONFLICT: oldText is not unique; include more surrounding text` with the bytes untouched; `replace` over a file with the read-only attribute set is `ACCESS_DENIED: Readonly files cannot be overwritten` with the bytes untouched. Only the first two had any coverage (as advice text, not behaviour), so `test/local/write-refusals.test.mjs` drives the packaged worker for all four and asserts `effectState: none` against the disk, not against the receipt. Two probes elsewhere were mine, not the product's: a 2.1 MiB UTF-16LE CSV read with `encoding: 'utf-16le'` returns `id,name` and both rows, and a malformed `write_file` call of mine omitted the required revision rather than surfacing a silent failure. 1127/1127.
- 写路径的拒绝现在有「回读磁盘」的测试了。先量了四条契约，全部正确：`write_file` 缺 `expectedRevision` 返回 `INVALID_ARGUMENT: write_file: missing field expectedRevision` 且不创建文件；2 MiB + 1 KiB 的请求返回 `OUTPUT_LIMIT: Request exceeds 2 MiB` 且不创建文件；`edit_file` 的 `oldText` 出现两次时返回 `EDIT_CONFLICT: oldText is not unique; include more surrounding text`，文件字节不变；对带只读属性的文件 `replace` 返回 `ACCESS_DENIED: Readonly files cannot be overwritten`，字节不变。其中只有前两条此前有覆盖（而且只是建议文案，不是行为），所以 `test/local/write-refusals.test.mjs` 用打包 worker 跑这四条，并把 `effectState: none` 对着磁盘验证，而不是对着回执自说自话。另外两条属我自己写错探针、不是产品问题：2.1 MiB 的 UTF-16LE CSV 用 `encoding: 'utf-16le'` 读取正确返回 `id,name` 与两行数据；一次写探针是我漏了必填的 revision。1127/1127。
- Verification instructions now name commands this fork has. `docs/context-read-dedup.md` told a reader to run `npm run build:ptc`, `npm run build` and `node test/run.mjs context-read` - and `test/run.mjs` does not exist here (`test/` holds only `fixtures` and `local`), `npm run build` is gone too, so following it ends in MODULE_NOT_FOUND. The feature itself is present and covered (`lib/projections/native/read-dedup.js`, `read-evidence.js`, `read-observation.js`; `test/local/native-read-evidence.test.mjs` is 9 tests), so only the entry point was wrong. Both language versions now name `npm run test:local`, `node --test test/local/native-read-evidence.test.mjs` and `bash test/local/run-all.sh`, and say the fork has no upstream build chain. The same substitution was applied where else a reader would hit the wall: `Windows安全回归.md` (upstream suite names replaced by the local files that exist, with the not-ported ones named), and the reproduction commands in `ci-troubleshooting.md` / `.zh.md`. Every command written into the docs was executed first: 9/9, 11/11, and `run-all.sh` exists. `PROVENANCE.md` keeps its original line on purpose - it records what upstream ran at port time, not an instruction.
- 文档里的验证入口现在写的是本检出真有的命令。`docs/context-read-dedup.md` 让读者跑 `npm run build:ptc`、`npm run build`、`node test/run.mjs context-read`——而这里没有 `test/run.mjs`（`test/` 下只有 `fixtures` 与 `local`），`npm run build` 也没有，照着做就是 MODULE_NOT_FOUND。功能本身在、也有覆盖（`lib/projections/native/read-dedup.js`、`read-evidence.js`、`read-observation.js`；`test/local/native-read-evidence.test.mjs` 共 9 条），错的只是入口。中英两版现在都写 `npm run test:local`、`node --test test/local/native-read-evidence.test.mjs`、`bash test/local/run-all.sh`，并说明本分支没有上游构建链。同样的替换用在了其它会让读者撞墙的地方：`Windows安全回归.md`（上游 suite 名换成本地真实存在的文件，未移植的点名）、`ci-troubleshooting.md` 与 `.zh.md` 的复现命令。写进文档的每条命令都先执行过：9/9、11/11，`run-all.sh` 存在。`PROVENANCE.md` 那行**故意保留**——它记录的是移植时上游跑过什么，不是让人执行的指令。
- The DOCX reader now has a contract test. Probe results drove it: a document built by python-docx (heading, bold run, 2x3 table, header/footer, CJK) returned ten blocks with `table/row/cell` coordinates in order and named the five kinds of content it excludes; text inside a `w:sdt` content control came back as text; and a nested table is refused with `UNSUPPORTED_DOCUMENT` while the three complete paragraphs before it are kept, `complete: false` and an explicit "do not treat this scope as the full rendered document". `test/local/docx-contract.test.mjs` rebuilds those three cases from a stored ZIP written in the test itself, so the contract (coordinates, content-control text, refusal that keeps what it read) cannot regress silently. 1123/1123.
- DOCX 读取器现在有契约测试了。三个探针结果催生了它：python-docx 生成的文档（标题、粗体 run、2×3 表格、页眉页脚、中文）返回十个块，`table/row/cell` 坐标顺序正确，并如实列出被排除的五类内容；`w:sdt` 内容控件里的文字照样作为文本返回；嵌套表格则报 `UNSUPPORTED_DOCUMENT`，同时保留它前面三个完整段落、`complete: false`，并明确写出「不要把这一范围当成完整渲染文档」。`test/local/docx-contract.test.mjs` 用测试自己写出的 stored ZIP 重建这三种情形，让坐标、控件文本、以及「拒绝但保留已读部分」这三条契约不会静默退化。1123/1123。
- Pagination now has an exactness test. A cursor that drops or repeats a row is worse than no cursor, because the caller believes the list is complete, and nothing checked the union. `test/local/search-pagination-exact.test.mjs` drives the packaged worker page by page over 1,200 matching lines with `limit: 100`: 12 pages, every row visited once, in order, none dropped - and a second case appends a line between pages and expects `SEARCH_STALE` rather than a quietly wrong page. Behavioural only: the cursor lives in Rust, so there is no JS mutation for it (the same reason the write-race test has none). 1120/1120.
- 分页现在有一条精确性测试。分页若漏行或重复行，比没有分页更糟——调用方会以为列表是完整的——而此前没有任何东西校验过并集。`test/local/search-pagination-exact.test.mjs` 让打包 worker 对 1,200 行的匹配逐页取（`limit: 100`）：12 页、每行恰好一次、顺序不乱、无一遗漏；第二个用例在两页之间往文件里追加一行，要求得到 `SEARCH_STALE` 而不是一页静默错误的结果。只覆盖行为：分页游标在 Rust 里，因此没有对应变异（与写竞态测试同理）。1120/1120。
- The glob fixture can build its junction, and says so when it cannot. `glob_lists_empty_directories...` passed `fs::canonicalize(temp_dir())` straight to `cmd /C mklink /J`, and Windows canonicalizes to the extended-length `\\?\` form that mklink refuses - measured from a shell: the `\\?\` spelling answers "The filename, directory name, or volume label syntax is incorrect" while the plain spelling creates the junction. The fixture now passes the plain spelling. In this workspace the test binary also inherits the tree's low integrity label and is refused the junction outright ("Access is denied.", proof: the same call from a shell succeeds), so the junction half prints `skip: no junction fixture here (Access is denied.)` and returns - a refusal for any other reason still fails the test. `cargo test --workspace` is green: 724 passed, 0 failed.
- glob 的测量夹具能建出 junction 了，建不出来时也会说清。`glob_lists_empty_directories…` 把 `fs::canonicalize(temp_dir())` 直接交给 `cmd /C mklink /J`，而 Windows 的规范化结果是扩展长度形式 `\\?\`，mklink 拒绝它——shell 实测：`\\?\` 写法回「The filename, directory name, or volume label syntax is incorrect」，普通写法当场建出 junction。夹具现在传普通写法。另外在本工作区里，测试二进制继承了目录树的低完整性标签，建 junction 直接被拒（「Access is denied.」，证据：同一调用从 shell 里成功），所以 junction 那半段会打印 `skip: no junction fixture here (Access is denied.)` 并返回；其它任何原因的失败仍然判失败。`cargo test --workspace` 全绿：724 passed，0 failed。
- A file over the 32 MiB in-memory budget now says which tool can still read it. The multi-file reader materialises every requested file (`read_bytes`), so one line of a 45 MB log is refused before the range is considered - while `inspect_local_file` streams the same file (measured: line 700,001 of that file reads normally, its revision matching `sha256sum`). The failure carried only "Correct the request or inspect the manifest", which names neither the cap nor the reader that works. It now carries `inspect_local_file reads a bounded window of this file without loading it; a write needs the file brought under the 32 MiB budget first.` - worded for both callers of `read_bytes` (the reader and the read-before-write) so it does not imply a write can proceed. Payload rebuilt (sha256 56ed3bc3..., 4,504,576 bytes); verified live: `read_files` reports the new advice, `inspect` still returns line 700,001.
- 超过 32 MiB 内存预算的文件，现在会说明哪个工具仍能读它。多文件读取器要把每个请求的文件整体物化（`read_bytes`），所以一个 45 MB 日志的「只读一行」也会在比较范围之前被拒——而 `inspect_local_file` 对同一个文件是流式的（实测该文件第 700,001 行正常读出，revision 与 `sha256sum` 一致）。原来那句失败只写「Correct the request or inspect the manifest」，既没说上限，也没说哪个读取器能用。现在它带上 `inspect_local_file reads a bounded window of this file without loading it; a write needs the file brought under the 32 MiB budget first.`——措辞同时覆盖 `read_bytes` 的两类调用方（读取与写前读取），不暗示写入能照做。载荷已重编并现场验证：`read_files` 报出新建议，`inspect` 仍能读到第 700,001 行。
- The test build of `ops-search` compiles again. `scan_tests.rs:650` still called `.walk(&root, &[], &request, …)` after `walk` took `&patterns::Patterns`, so `cargo test -p ops-search` stopped at `error[E0308]: expected &Patterns, found &[_; 0]` - and with the test binary failing to build, none of that crate's 92 tests had run since 2026-12-11 (`git blame` names 833964e5). One argument now goes through `test_patterns(&[])`; the crate runs 92 passed, 1 ignored, and the one remaining failure is `glob_lists_empty_directories...`, which cannot create its junction fixture from the low-integrity test binary in this workspace (the same `mklink /J` succeeds from a medium shell) - an environment limit, left untouched and not counted as passing.
- `ops-search` 的测试构建又能编译了。`scan_tests.rs:650` 还在写 `.walk(&root, &[], &request, …)`，而 `walk` 的入参早已是 `&patterns::Patterns`，于是 `cargo test -p ops-search` 停在 `error[E0308]: expected &Patterns, found &[_; 0]`——测试二进制编不出来，这个 crate 的 92 个测试自 2026-12-11 起一个都没跑过（`git blame` 指向 833964e5）。现在该处改走 `test_patterns(&[])`；整包 `92 passed`、1 忽略，唯一的失败是 `glob_lists_empty_directories…` 在低完整性测试进程里建不出 junction 夹具（同一个 `mklink /J` 在中等权限的 shell 里成功）——属环境限制，未改动、也不计入通过。
- An error notice no longer ends with a dangling separator. `render.js:107` built its first line as `[Notice: effectState=${effect}; retry=${advice.retry}; ${facts(error, ['phase', 'reason'])}.]`, and a JS-side error carries neither field: measured on a real `ops_result` refusal, the notice a person reads first was `[Notice: effectState=none; retry=after-state-change; .]` - a line that looks like a message cut off mid-sentence. The line-incomplete notice had the same shape. Both now append the fact list only when it has something to say. `test/local/error-notice-shape.test.mjs` holds the invariant over all 39 codes x 4 effect states: the code is named, no `undefined`/`NaN`/`[object Object]`, no `; .]`, a phase still shows when the error carries one. Mutation `error-notice-dangling-fact`. 1118/1118.
- 错误提示不再以悬空的分隔符结尾。`render.js:107` 把第一行拼成 `[Notice: effectState=${effect}; retry=${advice.retry}; ${facts(error, ['phase', 'reason'])}.]`，而 JS 侧的错误两个字段都没有：在真实的 `ops_result` 拒绝上实测，人第一眼看到的那行是 `[Notice: effectState=none; retry=after-state-change; .]`——读起来像消息被截断了。行内截断的那条说明也是同样的写法。现在两处都只在确有事实时接分号。`test/local/error-notice-shape.test.mjs` 把这条不变量钉在全部 39 个错误码 × 4 种 effectState 上：必须点名 code、不出现 `undefined`／`NaN`／`[object Object]`、不出现 `; .]`，错误带 phase 时仍然显示。变异 `error-notice-dangling-fact`。1118/1118。
- A hex read past the last row no longer invents a row. `inspect_hex` clamps the window start with `.min(total)` (`native/crates/ops-files/src/file.rs:271`), so asking for a row one past the end reads zero bytes - and still emitted `items: [{"offset": <total>, "text": ""}]` with `matched: 1`. Measured on a 16-byte file: row 1 returns its 16 bytes, rows 2, 3 and 40 each returned a phantom row at offset 16 with empty text; a 49-byte file answered rows 5, 6 and 999 with the same phantom at 49. The text view already answers this honestly (offset 99 of a 4-line file is `items: []`), and `render.js:89` printed the phantom as `49 | ` - a row for a byte that does not exist. A window that read no bytes now reports `items: []` and `matched: 0`; a window with bytes is unchanged. Rust 30/30 with `hex_past_the_last_row_returns_no_item` (rows 2, 3 and 40, plus a zero-byte file); payload rebuilt (sha256 d7d1990f..., 4,495,872 bytes) and verified live: `b16.bin` row 1 keeps its 16 bytes, rows 2 and 40 give 0 items, `b48.bin` row 4 gives 0 items. 1115/1115.
- 越过最后一行的十六进制读取不再凭空造一行。`inspect_hex` 用 `.min(total)` 把窗口起点夹住（`native/crates/ops-files/src/file.rs:271`），于是「要最后一行之后的那一行」读到 0 字节——却仍旧返回 `items: [{"offset": <total>, "text": ""}]` 和 `matched: 1`。16 字节文件实测：第 1 行返回那 16 个字节，第 2、3、40 行各自返回一条偏移 16、文本为空的幻影行；49 字节文件的第 5、6、999 行返回同一个偏移 49 的幻影。文本视图本来就如实回答（4 行文件问第 99 行是 `items: []`），而 `render.js:89` 会把幻影渲染成 `49 | `——为并不存在的字节显示一行。现在没读到字节的窗口返回 `items: []` 与 `matched: 0`；读到字节的窗口一字不改。Rust 30/30，新增 `hex_past_the_last_row_returns_no_item`（第 2、3、40 行，外加零字节文件）；载荷已重编（sha256 d7d1990f…，4,495,872 字节）并现场验证：`b16.bin` 第 1 行仍是 16 字节，第 2、40 行返回 0 项，`b48.bin` 第 4 行 0 项。1115/1115。
- A killed `copy` no longer leaves its staging file forever. `sweep_debris` already existed for exactly this reason - a `SIGKILL` cannot run a cleanup path, so the next writer of the same file is the only place debris can be bounded - but only `atomic_write` called it. Measured: a 64 MB copy killed at 200 ms published nothing (correct) and left `.copy-2.bin.dsh-ops-<uuid>` at 34,930,688 bytes plus a `.dsh-ops-update-*.lock`; a later copy to the same destination succeeded and left the orphan in place, so nothing ever reclaimed it. The sweep is now called from `publish_new`, which every copy and create passes through, and it removes only debris older than ten minutes, so a live writer's staging file is never unlinked from under it. Rust 29/29 with a new case (an hour-old sibling is swept, a fresh one is kept); payload rebuilt (sha256 a32c3c14..., 4,495,360 bytes) and verified live: the stale sibling disappeared, the fresh one stayed, the copy published.
- 被 `SIGKILL` 的 `copy` 不再永久留下自己的暂存文件。`sweep_debris` 早就是为这件事存在的——`SIGKILL` 无法执行清理，只能由「下一个写同一个文件的人」兜底——但只有 `atomic_write`（`write_file`）调它。实测：64 MB 的 copy 在 200 ms 被杀，目标文件没有发布（这点正确），却留下 `.copy-2.bin.dsh-ops-<uuid>` 共 34,930,688 字节和一个 `.dsh-ops-update-*.lock`；随后再对同一目标 copy **成功**，残骸仍在，说明永远没人回收。现在 `publish_new`（copy 与 create 都经过它）会调用清扫，且只清十分钟以前的残骸，同一目标正在写入的暂存文件不会被误删。Rust 29/29，新增用例（一小时的被清、新的保留）；载荷已重编（sha256 a32c3c14…，4,495,360 字节）并现场验证：旧残骸消失、新暂存保留、复制正常发布。
- Optimistic concurrency now has a race test. Several processes that observed the same revision each believe their view is current, so the write path could hand two callers `completed` over one file - a silent lost update - and nothing exercised it. `test/local/write-race.test.mjs` starts five worker processes that write with one observed revision and four that copy to one destination: at most one may be told it won, every loser must be `REVISION_CONFLICT`, and the winning content is what stays on disk. Measured before writing the test: one winner and five conflicts for the write, one winner and three conflicts for the copy, and concurrent removes give one `completed` with three `NOT_FOUND`. The assertions are one-sided, so a slow machine cannot fail them; the only flake was Windows holding a killed worker's directory, so the cleanup retries. No mutation: the guard lives in Rust, and a native regression would need a payload rebuild to demonstrate.
- 「乐观并发」现在有并发测试了。多个进程各自观察到同一个 revision、都认为自己的视图是当前的，写路径有可能给两个调用方都回 `completed`，那就是静默丢更新——而此前没有任何东西测过它。`test/local/write-race.test.mjs` 同时启动 5 个 worker 进程用同一 revision 写同一个文件、4 个进程复制到同一目标：最多一个可以被判定成功，其余必须 `REVISION_CONFLICT`，且留在磁盘上的必须是赢家的内容。写测试之前的实测：写入 1 成功 5 冲突，复制 1 成功 3 冲突，并发 remove 是 1 个 `completed`、3 个 `NOT_FOUND`。断言是单边的（至多一个），所以机器慢不会让它失败；唯一的抖动是 Windows 短暂占用被 kill 的 worker 的目录，清理改为重试。没有加变异：守卫在 Rust 里，要演示回退得重编载荷。
- The two reports that read a JSON file now have one invariant test. `dsh-ops resident status` renders a snapshot straight from `JSON.parse`, and a truncated write or a hand edit can leave `null`, an array, a string or a number in that slot; `renderHealth` survived all of them, but nothing said so. `test/local/state-shape-invariants.test.mjs` renders every JSON shape a file can hold and fails on a throw or on `undefined`, `NaN` or `[object Object]` appearing where a value belongs. The report renderers now share `lib/cli/shape.js` (`kindOf`, `counted`) instead of each spelling the same two questions, and `renderSmoke` treats a null record as no record while `renderDoctor` names a check list that is not a list instead of iterating a string into a phantom `undefined undefined` row. Those two guards are hardening: `readSmoke` and `doctor` build their own record, so neither shape is reachable through the CLI today. Export budget 951 -> 953. Mutation `resident-null-snapshot-throws`.
- 两个「从 JSON 文件读数据」的报告现在有一条共同的不变量测试。`dsh-ops resident status` 直接把 `JSON.parse` 的结果交给渲染器，而截断的写入或手工编辑可以让那个位置是 `null`、数组、字符串或数字；`renderHealth` 本来都能扛过去，但没有任何东西把这件事钉住。`test/local/state-shape-invariants.test.mjs` 把文件可能持有的每种 JSON 形状都渲染一遍，只要抛异常、或在数值该出现的位置出现 `undefined`／`NaN`／`[object Object]` 就判失败。两个报告渲染器改为共用 `lib/cli/shape.js`（`kindOf`、`counted`），不再各自回答同样两个问题；另外 `renderSmoke` 把 `null` 记录当「没有记录」，`renderDoctor` 对「不是列表的 checks」如实说明，而不是把字符串逐字符迭代出一行并不存在的 `undefined undefined`。这两处属于加固：`readSmoke` 与 `doctor` 各自构造记录，当前 CLI 走不到这两种形状。导出预算 951 → 953。变异 `resident-null-snapshot-throws`。
- `dsh-ops resident status` no longer invents channels or measurements. The snapshot is JSON on disk, and `channels` is one keystroke from being a string: `Object.keys('bash')` yields its character indexes, which the report rendered as four channels named `0`..`3` with `frames 0, fallbacks 0` — channels nobody asked for, counted from nothing. Two smaller lies shared the same file: an entry that is not a record (`bash: "str"`, `file: null`) rendered as `unused frames 0`, and a counter of the wrong type fell back to `0`. The renderer now requires a plain-object map (naming `string`/`array` when it is not), requires each entry to be a record (`unreadable  the entry is not a channel record (string)`), and prints `frames unknown` when the number is missing. Measured before the fix on four damaged snapshots; `test/local/resident-cli.test.mjs` covers the shapes. Mutations `resident-channels-trusted`, `resident-frames-default-zero`.
- `dsh-ops resident status` 不再凭空造出通道与数字。快照是磁盘上的 JSON，`channels` 变成一个字符串只差一次误编辑：`Object.keys('bash')` 会把字符下标当键，报告于是渲染出 4 个名为 `0`..`3` 的通道，还带着 `frames 0, fallbacks 0`——没人用过的通道，数字是从「没有」算出来的 0。同一份文件里还有两处小谎：条目不是记录时（`bash: "str"`、`file: null`）渲染成 `unused frames 0`；计数器类型不对时退回 `0`。现在渲染器要求 `channels` 是普通对象（不是就说清是 `string` 还是 `array`），要求每个条目是记录（否则 `unreadable  the entry is not a channel record (string)`），数字缺失时写 `frames unknown`。修前在四份畸形快照上实测；`test/local/resident-cli.test.mjs` 覆盖这些形状。变异 `resident-channels-trusted`、`resident-frames-default-zero`。
- `dsh-ops smoke` reports a malformed record instead of throwing at it. The record is JSON on disk, so the `schema` string proves nothing about the fields: a record with `steps: "many"` reached `failingStep`, which ran `(record.steps ?? []).find(...)` and printed `dsh-ops: (record.steps ?? []).find is not a function` — a message about this code, not about the host it is meant to diagnose. The renderer now checks `Array.isArray(record.steps)`, names the shape it found (`no step list (string)`), stops inventing a step count for a passing record (`(no step list) steps`), and names a failing entry that carries no `step` (`a step failed`). Measured before the fix on a schema-valid record; `test/local/smoke-cli.test.mjs` now covers all three shapes. Mutation `smoke-steps-not-a-list`.
- `dsh-ops smoke` 现在会如实报告畸形记录，而不是对着它抛异常。记录是磁盘上的 JSON，`schema` 字符串并不能保证字段类型：一份 `steps: "many"` 的记录走进 `failingStep`，执行 `(record.steps ?? []).find(...)` 后打印 `dsh-ops: (record.steps ?? []).find is not a function`——这是关于本代码的报错，而不是关于它本该诊断的宿主。现在渲染器先判 `Array.isArray(record.steps)`，并说出实际类型（`no step list (string)`）；通过但无列表的记录不再编造步数（`(no step list) steps`）；失败条目没有 `step` 时说 `a step failed`。修前在该 schema 合法的记录上实测复现；`test/local/smoke-cli.test.mjs` 现覆盖这三种形状。变异 `smoke-steps-not-a-list`。
- `dsh-ops --help` answers the question. The strict parser treated the flag as an unknown option and replied "Unknown option '--help'. To specify a positional argument starting with a '-', place it at the end of the comma…" — advice about a positional nobody wrote, with exit 1. A bare `dsh-ops` printed the usage block and `--help` did not, although it is the first thing a person types. `main()` now prints the same block and returns 0 for `--help` and `-h`; unknown options keep the strict-parser message and exit 1. `test/local/cli-help.test.mjs` spawns the real CLI for all three cases; new mutation `help-flag-rejected`.
- `dsh-ops --help` 现在会回答问题。严格解析器把它当成未知选项，回一句「Unknown option '--help'. To specify a positional argument starting with a '-'…」并以 1 退出——这是一句没人写过的位置参数的忠告，而裸 `dsh-ops` 本来就会打印用法块。现在 `main()` 对 `--help` 与 `-h` 打印同一个用法块并返回 0；未知选项仍走严格解析的原文与退出码 1。`test/local/cli-help.test.mjs` 用真实子进程覆盖这三种情况；新增变异 `help-flag-rejected`。
- The spill budget measures tokens, not UTF-16 characters. `shouldSpill` compared `JSON.stringify(value).length` against `SPILL_THRESHOLD_CHARS` (32,000 characters = 8,000 tokens x 4), and that conversion holds for ASCII only - a Chinese character is about one token by itself. Measured live: `read_table` on a 340-row, 14-column Chinese CSV came back as a 26,626-character receipt that `estimatedTokens` counts as 20,697 tokens, 2.6 times the budget, and it was handed over inline anyway, carrying exactly the mass the budget exists to keep out. `estimatedTokens` now counts every non-ASCII code point as one token and ASCII at four per token, and `shouldSpill` compares that against `SPILL_THRESHOLD_TOKENS`; the ASCII path is unchanged (15,000 ASCII characters are 3,750 tokens and still stay inline), and a non-ASCII receipt spills when it is really over budget. Export budget 950 -> 951. Mutation `spill-measures-characters`. 1102/1102.
- 溢写预算现在按 token 计，不再按 UTF-16 字符数。`shouldSpill` 拿 `JSON.stringify(value).length` 去比 `SPILL_THRESHOLD_CHARS`（32,000 字符 = 8,000 token × 4），而这个换算法只对 ASCII 成立——一个汉字本身差不多就是一个 token。现场实测：`read_table` 读一份 340 行、14 列的中文 CSV，回执 26,626 字符，按 `estimatedTokens` 算是 20,697 token，是预算的 2.6 倍，却照样内联交付，塞进来的正是预算要挡的那部分体量。现在 `estimatedTokens` 把每个非 ASCII 码点算一个 token、ASCII 按四字符一个 token，`shouldSpill` 改为与 `SPILL_THRESHOLD_TOKENS` 比较；ASCII 路径不变（15,000 个 ASCII 字符是 3,750 token，仍然内联），非 ASCII 回执只有在真的超预算时才溢写。导出预算 950 → 951。变异 `spill-measures-characters`。1102/1102。
- The search descriptions say where a glob prefix belongs. Measured on this workspace: `grep{path:'.', glob:['dsh-ops-local/**/*.js']}` returns 0 matches with `scanComplete: false`, `truncatedBy: scan-budget` and 10,000 files scanned, while the same query with `path: 'dsh-ops-local'` completes over 1,617 files and finds them - the walk starts at `path` and spends its budget there, and a literal prefix inside the glob does not steer it. That is the budget design, but nothing told the caller, so both search descriptions now explain it. Pruning the walk by a common literal prefix is the real fix and is a decision of its own (native/crates/ops-search plus a payload rebuild). 1101/1101, mutations 79 caught.
- 搜索说明现在会讲清 glob 的字面前缀该放在哪。本机实测：`grep{path:'.', glob:['dsh-ops-local/**/*.js']}` 返回 0 匹配、`scanComplete: false`、`truncatedBy: scan-budget`、扫了 10,000 个文件；同样条件把 `path` 换成 `'dsh-ops-local'` 只扫 1,617 个文件就完成并找到匹配——遍历从 `path` 开始、预算也在那里花，glob 里的字面前缀不会把它引向子树。这是预算设计，但没有任何地方告诉调用方，所以两份搜索说明现在都写了这件事。真正的修法是让遍历按字面前缀剪枝，那需要单独决定（改 `native/crates/ops-search` 并重编载荷）。1101/1101，变异 79 抓 0 漏。
- Capability descriptions name tools by role, not by one mode's alias. The same text is published under both presentations - PTC calls them `grep`, `batch`, `result`; native calls them `ops_*` - so a hard-coded alias is wrong in the other mode. Four sentences did (copy: "recursive work uses ops_batch"; replace: "glob filters files as in ops_grep"; batch: "ops_result cannot page it"; result: "operationsRef in ops_batch"), and the result description still promised "Pass the same root as the batch when paging detailsRef" - impossible, since a detailsRef is a job id and the result tool refuses every id that is not a `ref://` observation. All four now say "the batch tool" and the stale paging sentence states the rule that applies. `test/local/capability-descriptions.test.mjs` asserts both invariants over every capability; contracts regenerated. Mutation `description-names-native-alias`. 1101/1101, mutations 79 caught.
- 工具描述按角色称呼工具，不再写死某一种呈现的别名。同一份文本在两种呈现下发布——PTC 叫 `grep`/`batch`/`result`，native 叫 `ops_*`——所以写死一种别名在另一种里就是错的。共有 4 句如此（copy 的「recursive work uses ops_batch」、replace 的「glob filters files as in ops_grep」、batch 的「ops_result cannot page it」、result 的「operationsRef in ops_batch」），而 result 描述还留着「Pass the same root as the batch when paging detailsRef」——做不到：detailsRef 是 job id，result 工具拒绝一切非 `ref://` 的 id。四处现在都写「the batch tool」，那句失效的翻页说明也换成了真实规则。`test/local/capability-descriptions.test.mjs` 对全部能力断言这两条不变量；契约文档已重新生成。变异 `description-names-native-alias`。1101/1101，变异 79 抓 0 漏。
- The batch guidance stops sending the caller to a paging call the product refuses. `ops_batch` mints `detailsRef` from the job id (`jobs.js:79`, `:193`), and `ops_result` rejects every id that is not a `ref://` observation with `INVALID_ARGUMENT: Result accepts owned ref:// page/release; legacy references require a live PTC parent`. `outcome.js:56` already knew that - its comment calls a detailsRef "a job id (`j-…`), not a pageable observation" - while two shipped sentences promised the opposite: the batch tool description said "Page detailsRef with ops_result", and the batch RESULT_PARTIAL advice said "Inspect the retained per-operation receipts with ops_result". Measured: a plan returned `detailsRef: j-f0328189-...` and paging it answered INVALID_ARGUMENT. Both sentences now name the job id as where the receipts are retained and offer paging only for a genuine `ref://` id; tool contracts regenerated. Mutation `batch-partial-advises-paging`. 1099/1099, mutations 78 caught.
- batch 的引导不再让人去调一个产品会拒绝的翻页接口。`ops_batch` 的 `detailsRef` 就是 job id（`jobs.js:79`、`:193`），而 `ops_result` 对一切非 `ref://` 的 id 都回 `INVALID_ARGUMENT: Result accepts owned ref:// page/release; legacy references require a live PTC parent`。`outcome.js:56` 早就知道这件事——注释里写着 detailsRef 是「a job id (`j-…`), not a pageable observation」——可两处出厂文案仍在承诺相反的事：batch 的工具描述写「Page detailsRef with ops_result」，batch 部分完成时的建议写「Inspect the retained per-operation receipts with ops_result」。实测：一次 plan 返回 `detailsRef: j-f0328189-…`，拿它翻页得到 INVALID_ARGUMENT。现在两处都把 job id 说成「凭据保留在这里」、只有真正的 `ref://` id 才提翻页；工具契约文档已重新生成。变异 `batch-partial-advises-paging`。1099/1099，变异 78 抓 0 漏。
- A cut binary stream keeps its bytes. The notice from the previous entry was appended to every cut stream without a spill file, including one carrying a NUL - and `sanitizeStreamText` promises the opposite for those: "anything carrying a NUL is data … passes through byte for byte". Measured: `{text: '\\u0000abc', lossy: true}` came back as those four bytes plus a sentence. A binary stream now keeps its bytes and its `truncated: true`; the sentence is reserved for text. Mutation `binary-stream-gets-notice`. 1099/1099, mutations 77 caught.
- 被截断的二进制流保持原样。上一条的说明被追加到**所有**无溢写文件的截断流上，包括带 NUL 的那种——而 `sanitizeStreamText` 对这类流的承诺正好相反：「带 NUL 的是数据……逐字节通过」。实测：`{text: '\\u0000abc', lossy: true}` 回来是那 4 个字节后面多了一句说明。现在二进制流只保留字节与 `truncated: true`，那句说明只给文本。变异 `binary-stream-gets-notice`。1099/1099，变异 77 抓 0 漏。
- A cut stream with no spill file says it was cut. `seq 1 400000` came back as 131,102 of 2,688,895 bytes with `truncated: true` and no `spillPath`, and the text held three chunks joined with no seam (`1..22360`, then `98858`, then `398859..400000`) - a reader takes the jumps for the command's own output. `collectStream` inserts `OMISSION` when a spill tail exists and `withTail` does it for in-memory cuts; the one case with no spill file was silent. The counts are known even when the missing middle is not, so the text now ends with `…[output cut by the host: <shown> of <total> bytes shown; the middle is missing and no spill file was written]…`; complete streams are untouched. Mutation `cut-without-spill-silent`. 1098/1098, mutations 76 caught.
- host 截断却没写溢写文件时，文本会说明自己被截断。`seq 1 400000` 回来是 131,102 / 2,688,895 字节、`truncated: true`、没有 `spillPath`，而文本里三段直接拼在一起（`1..22360`、`98858`、`398859..400000`）——读的人会把跳变当成命令本身的输出。有溢写尾巴时 `collectStream` 会插 `OMISSION`，内存截断时 `withTail` 也会插；唯独「没有溢写文件」这一格是沉默的。缺失的中间内容定位不了，但字节数是已知的，所以文本现在以 `…[output cut by the host: <显示> / <总> bytes shown; the middle is missing and no spill file was written]…` 结尾；完整输出一字不动。变异 `cut-without-spill-silent`。1098/1098，变异 76 抓 0 漏。
- A complete hex window names no cause, because there is none. The earlier commit wrote `truncatedBy` on every hex answer including `none`, and two consumers read the field's presence as "this was cut": `lib/projections/native/ranges.js:9` refused the compact range renderer (a complete read fell back to the general one) and `render.js:50` printed a `TruncatedBy: none` notice on a read that was never cut. The field is now written only when the window really was cut - `row-limit` for the caller's limit, `output-budget` for the internal 1900-row cap - so a complete window keeps its old payload shape. Payload rebuilt (sha256 f5f07525..., 4,494,848 bytes); verified live: `limit:800` is complete with no cause, `limit:5` still `row-limit`. 1094/1094, mutations 75 caught.
- 完整读到的十六进制窗口不写成因，因为本来就没有。前一次提交给每个十六进制答案都写了 `truncatedBy`（包括 `none`），而两个下游把「字段存在」当成「被截断」：`lib/projections/native/ranges.js:9` 因此拒绝紧凑的 range 渲染（完整读取退回通用渲染），`render.js:50` 会给一次并未被截断的读取加一行 `TruncatedBy: none`。现在只有窗口真的被截断时才写该字段——调用方 limit 是成因写 `row-limit`，内部 1900 行上限写 `output-budget`——完整窗口回到改动前的报文形状。载荷已重编（sha256 f5f07525…，4,494,848 字节）；现场验证：`limit:800` 完整且无成因，`limit:5` 仍是 `row-limit`。1094/1094，变异 75 抓 0 漏。
- A spilled file list resumes from the first file its receipt did not show. `spillResult` trims the receipt to `PREVIEW_ITEMS` and had already moved `nextOffset` for line reads (with a comment naming the bug it fixed: "a caller following it skipped them silently"), but the same rule was never applied to `nextIndex`. Observed live: 8 ranges in, 5 items out, `omittedItems: 3`, and still `nextIndex: 8`, `pending: 0`, `complete: false` - the projection refuses a continuation unless `nextIndex === items.length` (`continuation.js:32-33`), so the answer was `RESULT_PARTIAL` with "no safe continuation" while its own advice said "Resume remaining files from nextIndex", a pointer at the end of the request. The preview now moves `nextIndex` to what it delivered and `pending` to what it withheld; paths without a spill are untouched. Mutation `spill-nextindex-unchanged`. 1093/1093, mutations 75 caught.
- 溢写后的文件列表会从「回执没显示的第一个文件」续读。`spillResult` 把回执截到 `PREVIEW_ITEMS`，并且早就为行段修过 `nextOffset`（注释里明写「照它走的人会静默跳过被丢弃的行」），但同一条规则从没用到 `nextIndex` 上。现场实测：请求 8 个行段、返回 5 条、`omittedItems: 3`，而 `nextIndex` 仍是 8、`pending: 0`、`complete: false`——投影层要求 `nextIndex === items.length` 才给续传（`continuation.js:32-33`），于是答案是 `RESULT_PARTIAL` 加「没有安全的续传」，而它自己的建议又写着「Resume remaining files from nextIndex」，那个指针指向请求的末尾。现在预览会同步搬动 `nextIndex`（改为已投递数）与 `pending`（改为未显示数）；未溢写的路径一行不动。变异 `spill-nextindex-unchanged`。1093/1093，变异 75 抓 0 漏。
- A text page now names what cut it, like the hex window before it. `inspect_prepared` and `inspect_large` hand their page to `output::bounded` with `truncated: false` and let `complete` carry "there is more", so a 5-line read of a 282-line file reached the projection with no cause at all - and since e6349530 the projection reports nothing when the worker says nothing. `annotate_cut` now names it: a page that returned exactly the rows it was asked for was cut by that request (`row-limit`), a shorter page by the output budget; a complete read keeps its payload byte for byte. Payload rebuilt (sha256 9ad8ae66..., 4,494,848 bytes). Verified live after the rebuild: `{view:'text', limit:5}` reports `row-limit`, `limit:400` on the same file is complete with no cause. Rust tests 28/28; 1092/1092; mutations 74 caught.
- 文本分页现在也会说清是谁截断的，与上一轮十六进制窗口一致。`inspect_prepared` 与 `inspect_large` 把分页交给 `output::bounded` 时传 `truncated: false`，用 `complete` 表达「后面还有」，于是 282 行的文件读 5 行，到投影层时一点成因都没有——而自 e6349530 起，worker 不说原因，投影层就不写原因。现在 `annotate_cut` 补上：返回行数正好等于请求行数就是 `row-limit`，短于它则是 `output-budget`；完整读取的报文逐字节不变。载荷已重编（sha256 9ad8ae66…，4,494,848 字节）。重编后现场验证：`{view:'text', limit:5}` 报 `row-limit`，同一文件 `limit:400` 完整且无成因。Rust 测试 28/28；1092/1092；变异 74 抓 0 漏。
- A hex window now names what cut it. `inspect_hex` built its answer with `truncated: end < total` and no cause, so the worker said `truncatedBy: none` for a window that stopped exactly where the caller's `limit` ended (5 rows of a 12,698-byte file came back with 80 bytes and no reason). The projection stopped inventing a cause (e6349530), but the fact was knowable in the function itself: `length = args.limit.min(1900) * 16`. It now reports `row-limit` when the caller's limit bound the window, `output-budget` when the internal 1900-row cap did, and `none` when the window reached the end of the file. Payload rebuilt (sha256 143d7c5e..., 4,491,776 bytes); the receipt merged, so only `sha256` and `staged_at` changed and the hand-written provenance survived. Rust test covers all three cases; 1092/1092, mutations 74 caught.
- 十六进制窗口现在会说清是谁截断的。`inspect_hex` 原来只写 `truncated: end < total` 而不写成因，于是调用方 `limit` 正好停下的窗口也被记成 `truncatedBy: none`（12,698 字节的文件读 5 行，回来 80 字节、没有原因）。投影层已不再编造成因（e6349530），但这个事实在函数里本来就知道：`length = args.limit.min(1900) * 16`。现在调用方的行数上限是成因时报 `row-limit`，内部 1900 行上限是成因时报 `output-budget`，窗口读到文件末尾则报 `none`。载荷已重编（sha256 143d7c5e…，4,491,776 字节）；回执按合并规则写入，只有 `sha256` 与 `staged_at` 变化，手写的来源说明保住了。Rust 测试覆盖三种情形；1092/1092，变异 74 抓 0 漏。
- The usage report counts a planned dry run as a success. The three columns were computed in three places - `summarizeUsage` and both writers (`files.js`, `monitored.js`) - and each read `planned` as "not completed, therefore failed", while the PTC outcome treats `completed` and `planned` alike (`outcome.js:206`) and the TUI renders it as a plan. On this machine's ledger the per-API fail column summed to 317 against 307 `error` statuses; the extra rows were one `{"status":"planned"}` dry run plus nine legacy rows with no status. `outcomeFlags(status)` is now the single verdict (`completed`/`planned` -> ok, `partial` -> partial, else failed) and both writers take it; the summary keeps its old-row tolerance and only adds the `planned` exemption. Export budget 949 -> 950; mutations `usage-planned-counted-failed`, `write-planned-counted-failed`. 1092/1092, mutations 74 caught.
- usage 报告把 `planned`（试运行）算作成功。三列原本在三处各自计算——`summarizeUsage` 与两个写入点（`files.js`、`monitored.js`）——三处都把 `planned` 读成「不是 completed，所以是失败」，可插件其余部分不这么认为：PTC 的结果把 `completed` 与 `planned` 同等看待（`outcome.js:206`），TUI 也把它渲染成计划而非失败。本机账本上逐 API 的 fail 列合计 317，而按 status 直接数是 307 条 `error`；多出来的是 1 条 `{"status":"planned"}` 试运行加 9 条无 status 的老格式行。现在 `outcomeFlags(status)` 是唯一裁决（`completed`/`planned` → ok，`partial` → partial，其余 → failed），两个写入点都用它；汇总保留对老行的宽容，只加 `planned` 这一条例外。导出预算 949 → 950；变异 `usage-planned-counted-failed`、`write-planned-counted-failed`。1092/1092，变异 74 抓 0 漏。
- The projection no longer invents a truncation cause. `coverage()` read `truncatedBy` from the worker and, when the worker said `none` while `truncated` was true, substituted `output-budget` - but the worker's enum has a `None` variant for exactly that case. Read live: a 5-row hex read of the 12,698-byte `package.json` returned 80 bytes and reported `truncatedBy: output-budget`, when the cause was the caller's own `limit`; a reader following that label looks for a budget to raise instead of paging. Named causes (including the worker's `time` spelling) pass through unchanged, and an unnamed truncation now carries no `truncatedBy` at all. Tests `test/local/truncation-cause-honest.test.mjs`; mutation `truncation-cause-invented`. 1090/1090, mutations 72 caught. Still open on the worker side: `inspect_hex` knows it stopped at the row limit and could say `row-limit` itself.
- 投影层不再替截断编一个原因。`coverage()` 读 worker 给的 `truncatedBy`，当 worker 说 `none` 而 `truncated` 为真时，它把答案替换成 `output-budget`——可 worker 的枚举里本来就有 `None` 这一项，正是为这种情况准备的。现场读数：对 12,698 字节的 `package.json` 做 5 行十六进制读取，返回 80 字节，却报 `truncatedBy: output-budget`，真正的原因是调用方自己的 `limit`；照这个标签走的人会去找一个并不存在、需要调大的预算，而不是翻页。具名原因（含 worker 的 `time` 拼写）原样通过；没有原因名的截断现在干脆不带 `truncatedBy`。测试 `test/local/truncation-cause-honest.test.mjs`；变异 `truncation-cause-invented`。1090/1090，变异 72 抓 0 漏。worker 侧还欠一笔：`inspect_hex` 知道自己是被行数上限停下的，可以直接报 `row-limit`。
- `dsh-ops resident` no longer calls a serving parent shell an unused channel. The snapshot has three fast-path values, and `renderHealth` mapped two of them, so `path: "parent", frames: 6` rendered as `unused` while `doctor` printed `parent shell (6 frames)`. Doctor's own comment calls `parent` "the other fast path"; the two surfaces disagreed about one file and the operator reading `resident` was told the path had never been asked for. `parent` now renders as `parent shell`; `resident`, `one-shot` and the unknown fallback are unchanged. Mutation `resident-parent-shown-unused`. 1088/1088.
- `dsh-ops resident` 不再把正在服务的 parent 快路径显示成 unused。快照里有三种快路径取值，`renderHealth` 只映射了两种，于是 `path: "parent", frames: 6` 被渲染成 `unused`，而 `doctor` 同时打印 `parent shell (6 frames)`。doctor 自己的注释就写着 `parent` 是「另一条快路径」；两个界面对同一份文件说法相反，读 `resident` 的人会以为这条路径从没启用过。现在 `parent` 渲染为 `parent shell`，`resident`、`one-shot` 与未知兜底都不变。变异 `resident-parent-shown-unused`。1088/1088。
- The published contract now lists the four codes the tools already return. `lib/kernel/errors.js` is what `bin/gen-tool-contracts.mjs` publishes, and `verify:release` had been printing 34 codes while `failure('TIMEOUT')`, `failure('ABORTED')`, `failure('INVALID_BASH_ARGUMENT')` and `failure('SDK_NOT_LOADED')` were already on the wire from `files.js`, `jobs.js`, `shells/failure.js`, `publication/ptc.js`, `publication/registrar.js` and `projections/native/runtime.js`. `errorPolicy()` answered `settled` for all four by falling through, so naming them changes no answer - only the documentation stops claiming a tool cannot return a code it returns. `test/local/error-codes-listed.test.mjs` scans `lib/` for `failure('CODE'` and fails on the next hole; both READMEs lose their hardcoded counts, one of which had already gone stale.
- 发布的契约现在列出工具确实会返回的四个码。`bin/gen-tool-contracts.mjs` 发布的就是 `lib/kernel/errors.js` 那张表，而 `verify:release` 一直打印 34 个码，同时 `files.js`、`jobs.js`、`shells/failure.js`、`publication/ptc.js`、`publication/registrar.js`、`projections/native/runtime.js` 早就在发 `TIMEOUT`、`ABORTED`、`INVALID_BASH_ARGUMENT`、`SDK_NOT_LOADED`。`errorPolicy()` 对这四个都靠回落答 `settled`，所以写进表里不改变任何答案——只是文档不再声称工具不会返回它确实返回的码。`test/local/error-codes-listed.test.mjs` 会扫描 `lib/` 里的 `failure('CODE'`，下一个漏洞由测试抓；两份 README 里硬写的条数也去掉了，其中一处已经过期。
- A failing acceptance records how long it took. Pass verdicts carried `durationMs`; the nine `fail` rows written today carried only `code: 1`, so a reader could not tell a half-second verdict from one that spent the deadline. `seconds` was already on the run result (the steer text quotes it) and `durationMs` was already an allowed record key, so the three fail paths (steered, budget-spent, steer-failed) now write it. No new keys and no free text: the log's structural redaction is unchanged. Mutation `fail-verdict-drops-duration`. 1083/1083, mutations 69 caught.
- 失败的验收会记下它跑了多久。`pass` 行一直带 `durationMs`，而今天 9 条 `fail` 行只有 `code: 1`，读的人分不清「半秒判红」和「耗到截止」。`seconds` 本来就在 run 结果上（steer 文本就在用它），`durationMs` 也本来就在允许的记录键里，所以三个失败分支（steered / budget-spent / steer-failed）现在都写它。不新增键、不写自由文本，记录的结构性 redaction 不变。变异 `fail-verdict-drops-duration`。1083/1083，变异 69 抓 0 漏。
- The disk report names the entries its walk passed over. `measure.js` records five kinds of skip (`entry-budget`, `depth-budget`, `unreadable`, `symlink`, `out-of-root`) and only the budget ones set `truncated`; `renderDiskStatus` printed the truncation summary and dropped the skip counts, and the doctor line asked only about the cap, so a row that left entries out for any other reason read as a total. On this machine the report now shows what it had been keeping in JSON only: `skipped: 5 entries across 2 resources (entry-budget=1 depth-budget=4)` - a 935 MB row was understating its own size through the depth budget with nothing in the text saying so. The line reports the total, the per-reason counts, and says the sample list is capped when it is; the doctor caveat now names both causes (`1 walk hit the entry cap; 1 walk skipped some entries`). Untruncated, skipless reports read exactly as before. Mutations `disk-skips-hidden`, `doctor-skips-ignored`. 1083/1083, mutations 68 caught.
- 磁盘报告现在会说出它跳过了哪些条目。`measure.js` 记录五类跳过（`entry-budget`、`depth-budget`、`unreadable`、`symlink`、`out-of-root`），其中只有预算两类会置 `truncated`；`renderDiskStatus` 只打印截断汇总、把跳过计数丢了，doctor 那一行也只问上限，于是因为别的原因为少算了条目的行，看起来就是总量。本机现在把它一直藏在 JSON 里的事实打出来了：`skipped: 5 entries across 2 resources (entry-budget=1 depth-budget=4)`——935 MB 的那一行正因为深度预算而少算了自己，文本里一个字都没说。新的一行给出总数、按原因的计数，并在样本列表被截断时明说（否则每个原因看起来都完整）；doctor 的限定语现在两种原因都点出来（`1 walk hit the entry cap; 1 walk skipped some entries`）。未截断、无跳过时输出与改前逐字一致。变异 `disk-skips-hidden`、`doctor-skips-ignored`。1083/1083，变异 68 抓 0 漏。
- Doctor no longer reports a truncated disk walk as a total. `disk status` ends with `truncated: 1 resource(s) hit maxEntries=5000; their bytes, files and counts are lower bounds`, and the same report reached doctor as `1.2 GB in 5109 files`. Measured at the same moment: the `bash-ipc` row said 315,371,878 B / 4782 files while the directory held 466,689,340 B / 9569 files, so the summary understated the footprint by a third and said nothing about it. `diskSummary()` now owns that line, counts rows flagged truncated that also measured something (an empty walk is not a lower bound), and appends the caveat; an untruncated report reads byte-for-byte as before. Export budget 948 -> 949; mutation `disk-truncation-hidden`. 1079/1079.
- doctor 不再把截断的磁盘遍历当总量报。`disk status` 末尾写着 `truncated: 1 resource(s) hit maxEntries=5000; their bytes, files and counts are lower bounds`，而同一份报告到 doctor 那里变成 `1.2 GB in 5109 files`。同一时刻实测：`bash-ipc` 那一行给的是 315,371,878 B / 4782 文件，目录实际 466,689,340 B / 9569 文件——摘要少报了三分之一，且一个字都没提。现在这一行由 `diskSummary()` 负责：只统计「标了 truncated 且确实量到东西」的行（空目录不是下限），并追加限定语；未截断时输出与改前逐字一致。导出预算 948 → 949；变异 `disk-truncation-hidden`。1079/1079。
- A persistent parent's death now says why it happened. The adapter wrote `Promise.resolve(handle.done).then(() => callback(), () => callback())`, so the exit status the host resolved was discarded before `persistent-shell` could see it, and `finish()` took no arguments either: every death reached the ledger as the literal `parent-died`, and the ten-minute window that follows repeated `parent-broken`. That is what today's outage looked like — `frames 28, fallbacks 92, last parent-broken` for ten minutes, with no way to tell a killed parent from a busy host or a hung command. The death now carries `{ via, code, signal, failure }` from whichever witness fired (exit, stdout end, refused stdin write), `deathCode()` reduces it to a bounded vocabulary (`exit-<n>`, `signal-<NAME>`, `write-<code>`, `stdout-end`, `no-status`) because the snapshot counts reasons and must not grow a key per pid, and the TTL entry keeps the cause so the refusal records `parent-broken:exit-137` instead of forgetting what opened the window. The old test's fake never registered `onExit` at all, so it could only die through stdout end — not this host's path; the new cases drive the exit contract directly, and the mutation for the adapter is pointed at the adapter's own test. Export budget 947 -> 948 for `deathCode`. 1074/1074, mutations 65 caught.
- 常驻父 shell 的死因现在能说出来了。适配器写的是 `Promise.resolve(handle.done).then(() => callback(), () => callback())`，宿主解析出来的退出状态在 `persistent-shell` 看到它之前就被丢掉，而 `finish()` 本身也不收参数：每次死亡进到账本都只是固定的 `parent-died`，随后十分钟的窗口只重复 `parent-broken`。今天那次故障就是这个样子——`frames 28, fallbacks 92, last parent-broken` 挂了十分钟，无法区分「父进程被杀」「宿主太忙」「命令卡死」。现在死亡带 `{ via, code, signal, failure }`，由真正先到的见证者提供（退出、stdout 结束、写管道被拒），`deathCode()` 把它收敛成有限词表（`exit-<n>`、`signal-<NAME>`、`write-<code>`、`stdout-end`、`no-status`）——快照按 reason 计数，不能每个 pid 长一个键；TTL 条目记住这个成因，于是拒绝期写的是 `parent-broken:exit-137`，而不是忘掉是谁开的窗。旧测试的假件根本没注册 `onExit`，只能从 stdout 结束死，那不是本宿主的路径；新用例直接驱动退出契约，并且把适配器的变异指向适配器自己的测试。导出预算 947 → 948（`deathCode`）。1074/1074，变异 65 抓 0 漏。
- The capability cache and the spawn trace resolve under `DSH_HOME` too. A sweep for `'.dsh'` paths outside `paths.js` after the `healthFile` fix found the same defect twice: both modules built `<homedir>/.dsh/dsh-ops` themselves, so a run with its own home wrote and read the operator's files. The capability cache makes that worse than untidy — its verdict is what turns the resident path off, so a `no` measured inside a probe would land in the directory the real host reads. Both now derive the directory from `dshHome(env)`; the explicit overrides and the test-process guard are untouched and `off` still means no file. Tests extend both policy cases with a `DSH_HOME` assertion; mutations `capability-cache-ignores-home`, `spawn-trace-ignores-home`. 1071/1071, mutations 62 caught.
- 能力缓存与 spawn 追踪也改为按 `DSH_HOME` 解析。`healthFile` 修完之后，我把 `paths.js` 之外的 `'.dsh'` 路径扫了一遍，又找到两处同样的毛病：两个模块各自拼 `<homedir>/.dsh/dsh-ops`，带自有 home 的进程于是读写操作者的文件。能力缓存这一处后果更重——它的判定就是关闭常驻路径的那个开关，探针里测出的 `no` 会落进真实宿主读取的目录。两处都改为由 `dshHome(env)` 推导；显式覆盖与测试进程守卫不变，`off` 仍然表示不落文件。两边的策略用例都补了 `DSH_HOME` 断言；变异 `capability-cache-ignores-home`、`spawn-trace-ignores-home`。1071/1071，变异 62 抓 0 漏。
- The resident snapshot now resolves under `DSH_HOME`, like every other state file. `healthFile` built its path from `homedir()`, while the usage ledger, the preset-source record, the publication ledger and the bash-ipc inventory all read `DSH_HOME` first — so a probe, a sandbox or a test run with its own home read the operator's real file. Observed twice with a stashed baseline: `DSH_HOME=<temp> dsh-ops resident status` printed `C:\Users\<me>\.dsh\dsh-ops\resident-health.json`, and the pre-change tree printed the same line, so this is the old shape rather than a regression from today. The write side resolves through the same function, so it would have landed there too. The off switch and the explicit `DSH_OPS_RESIDENT_HEALTH` override still win, and a test process still gets no file; only the default is derived from `dshHome(env)`. `test/local/resident-health.test.mjs` extends the policy case with a `DSH_HOME` assertion; mutation `resident-health-ignores-home`. 1069/1069, mutations 60 caught.
- 常驻健康快照现在按 `DSH_HOME` 解析，与其余状态文件一致。`healthFile` 原来从 `homedir()` 拼路径，而 usage 账本、preset-source、发布账本、bash-ipc 清单都先读 `DSH_HOME`——于是带自有 home 的探针、沙箱或测试跑的是操作者的真实文件。用 stash 前后的两次实测：`DSH_HOME=<临时目录> dsh-ops resident status` 打出 `C:\Users\<我>\.dsh\dsh-ops\resident-health.json`，改动前的树打的是同一行，所以这是旧形状、不是今天引入的退化。写入侧走同一个函数，同样会落到那里。`off` 开关与显式 `DSH_OPS_RESIDENT_HEALTH` 覆盖仍然优先，测试进程仍然拿不到文件；只有默认路径改为由 `dshHome(env)` 推导。`test/local/resident-health.test.mjs` 的策略用例补上 `DSH_HOME` 断言；变异 `resident-health-ignores-home`。1069/1069，变异 60 抓 0 漏。
- Doctor reports a damaged state file instead of answering from it. Two checks trusted the shape of what they read: a `preset-source.json` whose session entries were not `{ source, at }` produced `preset ok: ? answered for a` — an `ok` verdict and a placeholder where the answer should be — and a `resident-health.json` whose `frames` was `"many"` produced `resident warn: bash ONE-SHOT (NaN frames, 0 fallbacks)`, a number that is not one. Both now validate first: a preset entry needs a non-empty string source and a finite `at` (otherwise `warn` plus "delete it, the next host rewrites it"), and a channel needs finite `frames`/`fallbacks` (otherwise a problem named `records no frame count (value)`). Tests `test/local/doctor-state-shapes.test.mjs` cover both corrupt shapes and a healthy control; mutations `doctor-preset-shape-trusted`, `doctor-resident-frame-trusted`. 1069/1069.
- doctor 不再拿损坏的状态文件当答案。有两处检查信任了读到的形状：`preset-source.json` 的会话条目不是 `{ source, at }` 时，它报出 `preset ok: ? answered for a`——一个 `ok` 判定加一个占位的 `?`；`resident-health.json` 的 `frames` 写成 `"many"` 时，它报出 `resident warn: bash ONE-SHOT (NaN frames, 0 fallbacks)`——一个不是数的数。现在两处都先校验：预设条目要求 source 为非空字符串、at 为有限数字（否则 `warn` 并提示「删掉，下一个宿主会重写」）；通道要求 frames/fallbacks 为有限数字（否则记一条 `records no frame count (值)`）。测试 `test/local/doctor-state-shapes.test.mjs` 覆盖两种损坏形状与一个健康对照；变异 `doctor-preset-shape-trusted`、`doctor-resident-frame-trusted`。1069/1069。
- The liveness probe asked with a safe lookup, so it never saw a retired scope. `teardownDeferred` read `ctx.get('tools')`, and `get` is a *safe* lookup: a scope that has not injected the service answers `undefined` instead of throwing. The read that actually dies is the required property access `ctx.tools` — which is exactly what the publish loop does. The ledger showed the result of the mistake rather than the symptom: two hosts that carried the guard (`pid 14660`, `pid 33124`) still wrote `at reconcilePass (session-shells.js:342) | cannot get required service "tools" in inactive context`, and all 18 deferred rows on this machine carry no `action` at all, because the probe returned `undefined` every time. The probe now reads the property, and the test fakes use accessors instead of a throwing `get` — the old fake proved a behaviour Cordis does not have. Test `deferred-teardown.test.mjs` covers both shapes and names the safe lookup as *not* a liveness proof; mutation `liveness-probe-uses-get`. 1066/1066.
- 活性探针用了个安全查找，所以永远看不到已退休的作用域。`teardownDeferred` 读的是 `ctx.get('tools')`，而 `get` 是**安全**查找：作用域没注入该服务时它返回 `undefined`，不会抛。真正会死的是必需属性访问 `ctx.tools`——发布循环干的正是这件事。账本记录的就是这个错误的后果而不是症状：两个带上守卫的宿主（pid 14660、33124）仍写出 `at reconcilePass (session-shells.js:342) | cannot get required service "tools" in inactive context`，而本机全部 18 条 deferred 行**没有一条**带 `action`，因为探针每次都返回 `undefined`。现在探针读属性，测试假件改用访问器而不是会抛的 `get`——旧假件证明的是 Cordis 并不存在的行为。`deferred-teardown.test.mjs` 两种形态都覆盖，并把「安全查找不是活性证明」写成断言；变异 `liveness-probe-uses-get`。1066/1066。
- The usage ledger rotates now, and rotation does not halve the history. The other two ledgers (publication, gate verdicts) stop at 2 MiB and rename to `.1`; `usage.jsonl` was the only one that grew without bound (1,685 rows, 347 KiB at the time of the change, roughly 50-100 KiB a day). `recordUsage` now checks the size once per process — the flag is set before the rename, so a refused rename is not retried on every append — and replaces any previous `.1` first, which keeps the disk at two files however long the plugin runs. `readUsage` reads `.1` ahead of the current file: `usage` is statistics, so bounding the disk must not bound the window. Tests `test/local/usage-rotation.test.mjs` (merge order, torn rotated line, missing ledger, the rotation itself); mutation `usage-no-rotation`. 1066/1066.
- usage 账本现在会轮转，而且轮转不会把历史砍半。另外两个账本（发布、交付门 verdict）都在 2 MiB 处停下并改名为 `.1`，只有 `usage.jsonl` 无界增长（改动时 1,685 行 / 347 KiB，约每天 50–100 KiB）。`recordUsage` 现在每进程查一次大小——标志在改名之前就置位，所以改名被拒也不会每次追加都重试——并先删掉旧的 `.1`，因此无论插件跑多久，磁盘上都只有两份文件。`readUsage` 会先读 `.1` 再读当前文件：usage 是统计，限定磁盘不该限定窗口。测试 `test/local/usage-rotation.test.mjs`（合并顺序、轮转文件里的坏行、账本缺失、轮转本身）；变异 `usage-no-rotation`。1066/1066。
- A pass no longer dies with an Agent whose scope was retired. The deferred row added an hour earlier did its job: the first shutdown after it landed read `at reconcilePass (session-shells.js:336) | cannot get required service "tools" in inactive context`, naming the publish loop's `registrationVisible(entry.ctx?.tools, ...)` — one Agent's injected scope is retired with its fiber, and that read happens before the pass can decide anything, so a single dead entry took every other session's reconcile with it and the deferred caller recorded it as opaque. Entries are now gated by `liveEntry()`, which asks the context whether it can still resolve a service (the same probe `teardownDeferred` uses) in the publish loop, the mask loop and `reloadBash`. A dead entry has nothing to publish or mask, so it is skipped without a record. Test `session-shells-deferred-failure.test.mjs` drives a retired ctx through `reloadBash` and asserts no deferred row and no warning; mutation `entry-liveness-unchecked`. 1061/1061.
- 一趟重算不会再被某个作用域已退休的 Agent 带死。一小时前刚加的栈帧立刻兑现：修复生效后的第一次关机写出 `at reconcilePass (session-shells.js:336) | cannot get required service "tools" in inactive context`，直指发布循环里的 `registrationVisible(entry.ctx?.tools, …)`——Agent 的注入作用域随 fiber 一起退休，而这次读取发生在任何判断之前，于是一个死条目把其他所有会话的重算一起带走，延迟调用方只记下一条含义不明的失败。现在发布循环、掩膜循环与 `reloadBash` 都用 `liveEntry()` 把关，它问上下文还能不能解析服务（与 `teardownDeferred` 同一个探针）；死条目没有可发布、可掩膜的东西，直接跳过且不写记录。测试 `session-shells-deferred-failure.test.mjs` 用退休 ctx 驱动 `reloadBash`，断言没有 deferred 行、没有 warn；变异 `entry-liveness-unchecked`。1061/1061。
- A failed call now says which failure it was. The usage line kept counts and characters only, so a day of 200 calls could be split into 125 completed, 57 partial, 15 errors and stop there: `edit_file` failing 4 times out of 6 named no code, no phase, nothing a reader could act on. The result objects have carried `{ status, error: { code, phase, ... } }` since the first version (`failure()` in `lib/execution/files.js`), so `outcomeFailure(value)` now lifts `code` and `phase` into the line from both writers (`files.js`, `monitored.js`) and `summarizeUsage` counts the codes. A partial that names a failure keeps its code too: that says what failed, not that the call failed. 1060/1060, mutation `usage-code-dropped`.
- 失败现在会说清是哪一类失败。账本行只存计数与字符数，于是一天 200 次调用只能拆成 125 completed / 57 partial / 15 error 就到此为止：`edit_file` 六次里失败四次，却不带 code、不带 phase，读者无从下手。结果对象从第一版起就带着 `{ status, error: { code, phase, ... } }`（`lib/execution/files.js` 的 `failure()`），所以现在由 `outcomeFailure(value)` 把 `code` 与 `phase` 提到行上，两个写入点（`files.js`、`monitored.js`）都走它，`summarizeUsage` 顺带按 code 计数。带失败的 partial 也保留 code：它说的是「哪一步出了问题」，不是「这次调用失败了」。1060/1060，变异 `usage-code-dropped`。
- A deferred failure now names the line that threw it. `note` is the one free-text field the ledger keeps and it carried only the message, so a shutdown row could say `cannot get required service "tools" in inactive context` while any call in the module could have produced it — which is why the nine deferred rows on this machine could not be told apart from each other. `deferredNote(error, message)` puts the first stack frame in front (`at publish (session-shells.js:230) | …`) and the file name only, because the ledger clips at 120 characters and an absolute path spends that budget on a prefix nobody reading it needs. The frame goes first so clipping keeps it. Three catch sites and their tests follow. 1058/1058, mutation `deferred-note-frame`.
- 延迟失败现在会说明死在哪一行。`note` 是账本唯一保留自由文本的字段，此前只存消息，于是关机窗口那行可以写「cannot get required service "tools" in inactive context」，而模块里任何一处调用都可能产生它——本机那 9 条 deferred 行正因如此彼此无法区分。`deferredNote(error, message)` 把栈的第一帧放在最前（`at publish (session-shells.js:230) | …`），路径只留文件名：账本按 120 字截断，绝对路径会把这段预算花在没人读的前缀上。帧放最前，截断时先保它。三处 catch 与测试同步改。1058/1058，变异 `deferred-note-frame`。
- Which source answered for a preset is a file now, because this host persists none of `ctx.logger`. `presetOf` reports its source at debug level, and that report was unreadable: the gate's own log lines never reached `desktop.log` or `host.log` (0 matches) while its verdict file held 576 records, so a fact that decides which OPS mode mounts had no way back. `lib/presets/preset-source.js` writes `~/.dsh/dsh-ops/preset-source.json` — newest 16 sessions, one entry per session and source, no rewrite when nothing changed, failures silent — beside `host-smoke.json` and `resident-health.json`, where `doctor` already looks. `doctor` grows a `preset` line (full reports only, so the per-turn `--quick` gate cannot add a line that never warns). A session without an id is not recorded: the answer still stands, it just has nowhere to go. `test/local/preset-source-file.test.mjs` + a wiring case in `preset-identity-sources`; mutations `preset-source-unreported`, `preset-source-unrecorded`. 1055/1055, 945 exports.
- 「预设是哪一层答的」现在落成一个文件，因为这个宿主一点都不落 `ctx.logger`。`presetOf` 本来按 debug 报来源，但那条报告读不到：交付门自己整天在写日志，`desktop.log` 与 `host.log` 里却是 0 条，而它的 verdict 文件有 576 条记录——于是「决定挂哪个 OPS 模式」这个事实没有任何回读途径。`lib/presets/preset-source.js` 把记录写到 `~/.dsh/dsh-ops/preset-source.json`——最近 16 个会话、每会话每来源一条、内容没变就不重写、写失败静默——与 `host-smoke.json`、`resident-health.json` 同处，doctor 本来就从这个目录读。`doctor` 多一行 `preset`（只在完整报告里，避免每轮的 `--quick` 门多一条永远不会 warn 的行）。没有 id 的会话不记录：答案照旧成立，只是无处可写。`test/local/preset-source-file.test.mjs` 与 `preset-identity-sources` 里一条接线用例；变异 `preset-source-unreported`、`preset-source-unrecorded`。1055/1055，945 个导出。
- A preset identity now says which source answered it. The three tiers are ordered by how close the fact is to the running Agent, so a wrong mode is usually a question about which tier answered — and nothing exposed that: the answer is a bare id and a fallback is silent by design. `presetOf` now reads `resolvePreset`, which returns `{ id, source }` (`agentPresets`, `sessionData`, `sessionProjections`, or `none`), and reports it through one debug line per session — the predicate path (`allows:`) would otherwise bury the answer it exists to give. `none` is reported too: no live source is a symptom, not a value. `test/local/preset-identity-sources.test.mjs` covers the three reports and the per-session dedup; the F306 static guard now follows the answer into `resolvePreset` instead of pinning a one-function shape. 1048/1048, mutation `preset-source-unreported`.
- 预设身份现在会说清是哪一层给的答案。三层按「离在跑的 Agent 有多近」排序，所以「模式挂错」通常就是「哪一层答的」这个问题——而此前没有任何地方能看出来：答案是一个裸 id，兜底是静默的。`presetOf` 改为读 `resolvePreset` 返回的 `{ id, source }`（`agentPresets` / `sessionData` / `sessionProjections` / `none`），并按每个会话一条 debug 日志报出来——这条路径也在谓词（`allows:`）里跑，否则会把答案本身埋掉。`none` 也报：没有活的来源是症状，不是一个值。`test/local/preset-identity-sources.test.mjs` 覆盖三种报告与会话内去重；F306 的静态守卫改为跟进 `resolvePreset`，不再钉一个函数形状。1048/1048，变异 `preset-source-unreported`。
- A pass is reused only when some digest actually watched the tree. `unchanged` was `prev.last?.ok === true` plus the same digest, so it treated every digest as evidence that the worktree stood still. In this workspace — not a git work tree — the digest covers the acceptance script's bytes only, and a probe showed it unchanged after writing and deleting an unrelated file: one pass therefore excused every later turn, and the gate reported PASS for a tree nobody had checked. The skip now also requires `scope === 'script+git'`, which the git-backed digest reports and the script-only one cannot. The cost is explicit: here the acceptance now runs every turn, which an unchanged tree answers in 1.0-1.4 s (the repository gates keep their own stamp); only a changed tree pays the ~14 s suite, and the first run after an edit cost 24.6 s. A tree digest for a non-git workspace would earn back about a second per turn while putting a weaker fingerprint in the way of the same false green. `test/local/delivery-gate-digest.test.mjs` + a verdict-log case; mutation `unchanged-without-tree`. 1045/1045, mutations 50 caught.
- 只有真正看过树的指纹才能复用一次通过。`unchanged` 原本是「上次通过 + 指纹相同」，于是任何指纹都被当成「树没动」的证据。本工作区不是 git 仓库，指纹只覆盖验收脚本的字节，探针实测：写入并删除一个无关文件后指纹不变——一次通过因此豁免了之后每一轮，门对一棵没人检查过的树报 PASS。现在跳过还要求 `scope === 'script+git'`（git 指纹会这么报，脚本指纹报不出来）。代价写明白：此处验收改为每轮都跑，树没变时 1.0-1.4 秒（仓库门自己带时间戳）；只有树变了才付那约 14 秒的套件，改动后第一次跑实测 24.6 秒。给非 git 工作区造树指纹每轮只省约一秒，却把更弱的指纹挡在同一个假绿前面。`test/local/delivery-gate-digest.test.mjs` 与一条 verdict-log 用例；变异 `unchanged-without-tree`。1045/1045，变异 50 抓 0 漏。
- A deferred failure now says whether its scope was already retired, so doctor stops spending its one warning on the restart signature. The ledger keeps a single enumerated `reason` for every deferred failure, and doctor could only match the message, so every restart left `warn 5 of 188 recent records are errors` with the same `cannot get required service "tools" in inactive context` — a warning that is always there is one nobody reads. `lib/publication/deferred.js` asks the context whether it can still resolve a service and records `action: 'teardown'` when it cannot — the same fact that made the pass fail, read from the same place rather than matched out of a message — and all three deferred catch sites (shell reconcile, denial reconcile, registrar refresh) record it. doctor reads that field and nothing else: an untagged row stays an error, because reading the meaning out of a message is a guess, and the rows that predate the field age out of the 24-hour window on their own. A deferred failure with any other cause stays a warning and still prints its note. Bumping the export budget 941 → 942 for `teardownDeferred`. `test/local/deferred-teardown.test.mjs` + a doctor case; mutations `deferred-teardown-hidden` and a repointed `expected-refusal`. 1043/1043, mutations 49 caught.
- 延迟发布失败现在会说明「作用域已经退休了」，doctor 不必再把那条常驻 warn 花在重启签名上。账本对所有延迟失败只留一个枚举 `reason`，doctor 只能去匹配消息，于是每次重启都留下同一条 `warn 5 of 188 recent records are errors`——一条永远存在的 warn 等于没人看。`lib/publication/deferred.js` 直接问上下文还能不能解析服务，解析不了就记 `action: 'teardown'`：这正是让那一趟失败的事实，从同一个地方读，而不是从消息里猜；三处兜底 catch（shell 重算、拒绝重算、注册器刷新）都记它。doctor 只认这个字段：没带该字段的行仍算错误——从消息里读出含义就是猜，而改动前那些行会在 24 小时窗口里自然过期；原因是别的延迟失败照旧 warn 并把 note 打出来。导出预算 941 → 942（`teardownDeferred`）。测试 `test/local/deferred-teardown.test.mjs` 与一条 doctor 用例；变异 `deferred-teardown-hidden` 与重定位的 `expected-refusal`。1043/1043，变异 49 抓 0 漏。
- A preset the Agent no longer runs cannot win by being the only non-empty answer. `presetOf` had two live sources — the preset registry's composition, then the session projection — and a projection is exactly the source that can be stale without being empty: a failed transition leaves it holding the previously accepted id, so `modeOf` could mount a mode the Agent had already left. The session-data service records the selection itself and now sits between the two; its entry answers only when it is not marked failed and carries a non-empty string, and a session with no readable view is never handed to it. The header stays diagnostic only (F306). Probe before the change: registry throws, sessionData says `ops-ptc`, projection says `ptc` → local answered `ptc`. Picked from upstream `239bbd9c`. `test/local/preset-identity-sources.test.mjs`, mutation `preset-identity-stale`.
- 一个 Agent 已经不在跑的模式，不能因为「只有它非空」就赢。`presetOf` 原本两个来源：预设注册表的组合结果、会话投影——而投影恰好是那种「会陈旧但不会为空」的来源：切换失败会把它留在上一个已接受的值上，于是 `modeOf` 可能挂上一个 Agent 早已离开的模式。记录这次选择本身的是 session-data 服务，现在插在两者之间：条目标记为失败、或值不是非空字符串时不用；拿不到可读视图就根本不问它。header 仍只用于诊断（F306）。改前探针：注册表抛错、sessionData 说 `ops-ptc`、投影说 `ptc` → 本地答 `ptc`。挑搬上游 `239bbd9c`。测试 `test/local/preset-identity-sources.test.mjs`，变异 `preset-identity-stale`。
- A cache grant that changed is a missing cache, not a failed call. The win32 branch of `lib/kernel/result-storage.js` compared the grant a caller passed in against the location it remembered and threw `Session cache grant changed` when they disagreed — which happens whenever the sandbox hands out a new cache root (a restarted host, a fresh write SID). Both call sites already swallowed that throw, so the visible effect was a read that silently lost its cache: no `reference`, no result page, straight back to a preview and a spill file. The branch now forgets the location, logs one warning and answers without a cache; the next call prepares a root again. Picked from upstream `f03ef3e7`. `test/local/result-grant-change.test.mjs`, mutation `grant-change-throws`.
- 缓存授权变了等于「没有缓存」，不是「调用失败」。`lib/kernel/result-storage.js` 的 win32 分支把调用方传进来的授权和记住的缓存位置做比对，不一致就 `throw Session cache grant changed`——而宿主换一个缓存根（重启、换了写 SID）时这是常态。两个调用点本来都用 `.catch(() => undefined)` 兜住了，所以对外表现是「这次读取静默没有缓存」：没有 `reference`、没有 result page，退化回预览加落盘文件。现在这个分支忘掉该位置、记一条 warn、按「没有缓存」返回，下一次调用重新准备根目录。挑搬上游 `f03ef3e7`。测试 `test/local/result-grant-change.test.mjs`，变异 `grant-change-throws`。
- A batch that is still running keeps its host record. `lib/execution/monitored.js` waited for its host job with a one-second bound and then removed the record unconditionally, so a batch that outlived that wait disappeared from the host job list — the only handle `job_output` has. `lib/shells/jobs.js:12` already held the rule for bash jobs (`['running','stopping'].includes(view.status)`); the batch path now reads the view the same way, and a host that answers `wait` with no view keeps the old behaviour. Picked from upstream `5d57b39b`. `test/local/batch-job-retention.test.mjs`, mutation `batch-record-dropped`.
- 还在跑的批次保留它的宿主记录。`lib/execution/monitored.js` 有界等待一秒之后无条件删除记录，于是活过这一秒的批次直接从宿主任务表里消失——而那是 `job_output` 唯一能用的把手。`lib/shells/jobs.js:12` 早就为 bash 任务写着这条规则（`['running','stopping'].includes(view.status)`）；批次路径现在也用同样的判断，宿主若 `wait` 不返回视图则维持旧行为。挑搬上游 `5d57b39b`。测试 `test/local/batch-job-retention.test.mjs`，变异 `batch-record-dropped`。
- A write or an equal-length edit now moves `LastWriteTime`, and a file marked "always keep on this device" can be edited at all. Two upstream repairs for the Windows publication layer: `#1072` (upstream `dccfcf28`) stopped restoring the whole pre-edit `FILE_BASIC_INFO`, which put `LastWriteTime` back to its old value after the content changed, so git index checks, `.pyc` caches and any mtime watcher missed the write; `#1096` (upstream `6734019f` + `c82958ff`) stopped calling the PINNED and UNPINNED retention hints special storage, which had made `write_file` and `edit_file` answer `METADATA_UNSUPPORTED` on such files. Reproduced on the previous worker (equal-length overwrite and edit left `modifiedMs` exactly unchanged; both hint kinds refused) and re-checked on this one (mtime advanced 2239 ms, hint `0x80020` survived, copy kept the source time). `cargo test -p dsh-ops-windows-metadata` 13/13, `test/local/windows-file-metadata.test.mjs` 5/5 - four of those five fail on the old payload.
- 写入或等长编辑现在会推进 `LastWriteTime`，被标成「始终保留在此设备上」的文件也能编辑。两处上游修复：`#1072`（上游 `dccfcf28`）不再整体还原编辑前的 `FILE_BASIC_INFO`，那个还原会把 `LastWriteTime` 拨回旧值，于是内容变了而 git 索引检查、`.pyc` 缓存、任何盯 mtime 的东西都看不见；`#1096`（上游 `6734019f` + `c82958ff`）不再把 PINNED/UNPINNED 保留提示当特殊存储，此前这会让 `write_file`/`edit_file` 在这类文件上直接回 `METADATA_UNSUPPORTED`。旧载荷上复现（等长覆盖与编辑后 `modifiedMs` 一模一样；两种提示文件均被拒），新载荷上复测（mtime 前进 2239 ms、`0x80020` 保持、copy 保留源时间）。`cargo test -p dsh-ops-windows-metadata` 13/13，`test/local/windows-file-metadata.test.mjs` 5/5——其中四条在旧载荷上会红。
- A `stage` keeps the receipt facts it cannot measure. `bin/native-runtime.mjs` wrote `provenance.json` from scratch every time, so the hand-written half — `upstream_version`, `upstream_sha256`, `toolchain`, `accepted_for` and the note naming which upstream commits were ported — disappeared on every rebuild; `identity-consistency` and `native-search-exclusions` both read those fields, so a build turned two unrelated tests red. `buildReceipt(existing, owned)` in `lib/execution/provenance.js` merges instead: measured facts win, written facts survive, and `staged_at` is now a local calendar date rather than an ISO slice that reports yesterday east of UTC. A real stage over the existing binary keeps the 3,375-character note; `test/local/provenance-receipt-merge.test.mjs`, mutation `receipt-merge-lost`.
- `stage` 保留它自己量不出来的回执字段。`bin/native-runtime.mjs` 每次都从头写 `provenance.json`，于是手写的那一半——`upstream_version`、`upstream_sha256`、`toolchain`、`accepted_for`，以及说明挑搬了哪些上游提交的 note——每次重建都被删掉；`identity-consistency` 与 `native-search-exclusions` 都读这些字段，一次构建就让两条不相干的测试变红。`lib/execution/provenance.js` 的 `buildReceipt(existing, owned)` 改为合并：量出来的以本次为准，手写的留下，`staged_at` 也改成当地日历日期，不再是东八区凌晨构建时报昨天的 ISO 切片。对现有二进制真跑一次 stage 后 3,375 字符的 note 仍在；测试 `test/local/provenance-receipt-merge.test.mjs`，变异 `receipt-merge-lost`。
- The mutation sweep can no longer omit a row. When a mutation's anchor stopped matching, `scripts/mutate-gates.mjs` set the outcome and then `continue` jumped over its own `results.push`, so the entry never reached the table or the counters and the run exited 0: after the export budget moved from 940 to 941 the sweep reported `caught 44` while its manifest listed 45. The entry now falls through as a harness error, and `export-budget` anchors on `const BUDGET = ` instead of the number. Reverse-verified: breaking that anchor makes the single-entry run report `anchor occurs 0 times` with exit 2. `caught 45, survived 0, harness-error 0, skipped 0`.
- 变异闸不再能漏掉一行。某条变异的锚点失配时，`scripts/mutate-gates.mjs` 先置结果再 `continue`，正好跳过它自己的 `results.push`，于是这条记录既不在结果表也不在计数里，整轮仍以 0 退出：导出预算从 940 改成 941 之后，闸报 `caught 44`，而清单有 45 条。现在这类记录以 harness-error 落到结果表，`export-budget` 的锚点也从预算数字改成 `const BUDGET = `。反向验证：把该锚点改坏，单条跑法报 `anchor occurs 0 times`、退出码 2。`caught 45, survived 0, harness-error 0, skipped 0`。
- The payload decides where its own test fixtures live, because a Low-integrity payload cannot write the system temp directory. Every `$env:`-inherited mandatory label on this workspace makes a packaged worker run at Low, and `os.tmpdir()` is medium: three tests died at `preflight` with `ACCESS_DENIED` / `os error 5`, while the same suite passed 1007/1007 with `TEMP` pointed inside the workspace. `test/local/payload-temp.mjs` now exports `payloadTempBase(probe, label)`, which asks the case's own payload whether a candidate is writable and falls back to `native/target/test-tmp/<label>` (gitignored). No assertion was weakened. 1007/1007 on both temp layouts.
- 载荷自己决定测试夹具放在哪，因为 Low 完整性级别的载荷写不了系统临时目录。本工作区带显式强制标签，打包后的 worker 继承 Low 运行，而 `os.tmpdir()` 是 medium：三个测试在 `preflight` 阶段以 `ACCESS_DENIED` / `os error 5` 挂掉，同一套测试把 `TEMP` 指到工作区内则是 1007/1007。`test/local/payload-temp.mjs` 现在导出 `payloadTempBase(probe, label)`，用它自己的载荷去试候选目录是否可写，退路是 `native/target/test-tmp/<label>`（已 gitignore）。断言一条没削。两种临时布局下都是 1007/1007。
- Globs match brace alternation and character classes. Picked from upstream `4afc2851`: `native/crates/ops-search/src/glob.rs` compiles a pattern once per request and `patterns.rs` was rewritten around it, so `*.{js,mjs}`, `[bl]*.rs` and `[!l]*.rs` no longer match nothing. The fork has no TypeScript capability layer, so the two files it touched there do not exist here. No released upstream binary carries the change, so `win32-x64` is rebuilt from this checkout with the receipt keeping upstream provenance plus a note. Verified in the live host on all three patterns.
- glob 支持花括号与字符类。挑搬上游 `4afc2851`：`native/crates/ops-search/src/glob.rs` 每次请求只编译一次模式，`patterns.rs` 围绕它重写，于是 `*.{js,mjs}`、`[bl]*.rs`、`[!l]*.rs` 不再一律零命中。这个分支没有 TypeScript 能力层，上游改到的两个文件在这里不存在。上游没有发布携带该改动的二进制，`win32-x64` 由本 checkout 重新编译，回执保留上游来源并追加说明。活宿主上三种模式实测正确。
- The host `read` replacement answers the shape its own schema taught. `read` accepts one range as `file_path`/`path` plus `offset`/`limit`; `resolveReadFiles` only knew its own `files` array, and `workerArgs` spread the caller's args into a kernel frame that accepts only `files`, so a plain official call died on `files must contain 1-32 file ranges` and a spread one on `read_files: unknown field file_path`. One range is now accepted, two disagreeing arguments are refused instead of guessed, and only `files` reaches the worker. 587 recorded sessions held 45 + 5 + 5 of those refusals. Test `test/local/read-files-contract.test.mjs`. 1013/1013.
- 官方 `read` 的替换认它自己 schema 教出来的形状。`read` 用 `file_path`/`path` 加 `offset`/`limit` 表达一个区间；`resolveReadFiles` 只认自己的 `files` 数组，而 `workerArgs` 把调用方参数摊进只接受 `files` 的内核帧，于是朴素的官方调用死在 `files must contain 1-32 file ranges`，摊开的死在 `read_files: unknown field file_path`。现在接受单个区间，两个互相矛盾的参数直接报错而不猜，只有 `files` 会到达 worker。587 个历史会话里这类拒绝分别是 45 / 5 / 5 次。测试 `test/local/read-files-contract.test.mjs`。1013/1013。
- A deferred publication failure now records the message it died on. All three deferred catch sites wrote `reason: 'deferred-failed'` and nothing else, so the ledger could say that a pass threw but never which call did it; `reason` is an enum and the record shape is closed, and `note` is the one field that keeps free text (`lib/kernel/result-lifecycle.js` already used it that way). The reading behind it: 9 deferred rows in 4,766, all 9 within 29-169 s before a host restart and adjacent to `ptc:detach`, while 823 of 832 pid changes produced none. `test/local/session-shells-deferred-failure.test.mjs` writes its sink to a temp file, reads the row back, and fails any future `deferred-failed` record that carries no note.
- 延迟发布失败现在会记下它死在哪句错误上。三处兜底 catch 只写 `reason: 'deferred-failed'`，于是账本只能说「某一趟抛了」，说不出是哪次调用；`reason` 是枚举、记录形状是封闭的，而 `note` 是唯一保留自由文本的字段（`lib/kernel/result-lifecycle.js` 早已这么用）。背后的读数：4,766 行里 9 行 deferred，9 行全部落在宿主重启前 29-169 秒、紧贴 `ptc:detach`；而 832 次 pid 变化中有 823 次一条都没有。`test/local/session-shells-deferred-failure.test.mjs` 现在把落点写到临时文件、读回该行，并且今后任何不带 note 的 `deferred-failed` 都会让它变红。
- A gate that throws refuses one session instead of the whole pass. `allowed()` called `gate.allows(agent)` bare while the sandboxPolicy read beside it was already guarded, so one unreadable gate escaped during the permission map build — before any publish — and took every other session's resync with it; the deferred caller then recorded an opaque `deferred-failed`. A probe with two Agents measured +0 publishes in that pass where +2 was due, and full recovery on the next event. A throwing gate now answers "not allowed" for that Agent and leaves one `skip / predicate-failed` row per pass, deduplicated by message. Test `test/local/session-shells-gate-failure.test.mjs` pins the blast radius, the record shape, and that an ordinary denial writes nothing. 1015/1015.
- gate 抛错只拒绝一个会话，不再作废整趟。`allowed()` 里的 `gate.allows(agent)` 是裸调用，而旁边的 sandboxPolicy 读取早有保护，于是问不出来的 gate 在权限映射构建时就逃了出去——那一步在任何发布之前——把其他会话的重发一起带走，延迟调用方只记下一条含义不明的 `deferred-failed`。两个会话的探针实测：该趟本该 +2 却 +0，下一次事件才全部恢复。现在 gate 抛错按「这个会话不许」处理，每趟最多留下一条 `skip / predicate-failed`，按消息去重。`test/local/session-shells-gate-failure.test.mjs` 钉住爆炸半径、记录形状，以及「普通拒绝不写记录」。1015/1015。
- A log larger than the 32 MiB in-memory budget could not be read in text view at *any* offset: `inspect` loaded the whole file and refused. `native/crates/ops-files/src/file.rs` now streams such a file (`inspect_large()`): one pass for the revision and line count, one for the requested window, so memory stays flat and a 35 MB log answers `offset 200000` in ~66 ms. Files at or below the budget keep the old whole-file path byte for byte; the windowed path is capped at 512 MiB and still refuses non-UTF-8. Test `test/local/read-large-window.test.mjs`.
- 超过 32 MiB 内存预算的日志，文本视图下**任何 offset 都读不了**：`inspect` 先整文件读入再拒绝。`native/crates/ops-files/src/file.rs` 现在改为流式（`inspect_large()`）：一次扫 revision 与行数、一次取窗口，内存占用恒定，35 MB 的日志取 `offset 200000` 约 66 ms。预算以内的文件仍走整读路径、逐字节不变；流式路径上限 512 MiB，非 UTF-8 仍然拒绝。测试 `test/local/read-large-window.test.mjs`。- Windows writes UTF-16 with a BOM for `.ini`/`.reg` and for PowerShell redirection, and the reader accepted UTF-8 only: those files came back as `ERR_INVALID_ENCODING`. `native/crates/ops-files/src/file.rs` now decodes UTF-16LE/BE **when a BOM proves it**, and fixes `lineCount` from the decoded text (a UTF-16 line break is two bytes). A file without a BOM is never guessed into UTF-16. Test `test/local/read-utf16.test.mjs`.
- Windows 常把 `.ini`/`.reg` 与 PowerShell 重定向输出写成带 BOM 的 UTF-16，而读取端只认 UTF-8，这类文件直接 `ERR_INVALID_ENCODING`。`native/crates/ops-files/src/file.rs` 现在**只在 BOM 证明编码时**按 UTF-16LE/BE 解码，并用解码后的文本修正 `lineCount`（UTF-16 的换行是两个字节）。没有 BOM 的文件绝不猜成 UTF-16。测试 `test/local/read-utf16.test.mjs`。- Command output now drops display controls: colour/CSI/OSC escapes and carriage returns cost bytes the model cannot use. The filter lives in `lib/shells/output-tail.js` and refuses to touch a stream carrying a NUL, because that is data (a binary stream, a hash dump) and rewriting it would corrupt what was asked for. Test `test/local/bash-output-tail.test.mjs`, mutation `bash-output-not-sanitized`.
- 命令输出现在会去掉显示控制：颜色/CSI/OSC 序列与回车符占用的是模型用不上的字节。过滤器在 `lib/shells/output-tail.js`，遇到含 NUL 的流一律不动——那是数据（二进制流、哈希转储），改写它等于篡改调用方要看的东西。测试 `test/local/bash-output-tail.test.mjs`，变异 `bash-output-not-sanitized`。- A command whose output was cut kept only the head, and the head is where a failure is *not*: `seq 1 20000` came back as 12,926 lines with the last one sliced in half, so the error at the end of a build log was invisible unless you knew about the spill file. The new `lib/shells/output-tail.js` keeps a capped tail under a named omission marker: the persistent-shell path (the fast path this machine actually uses) splits its in-memory text, and the worker path reads the tail back from the host spill file. An unreadable spill file, or a cap too small to split, leaves the result exactly as it was. Test `test/local/bash-output-tail.test.mjs`, mutation `bash-tail-dropped`.
- 被截断的命令输出只留开头，而失败信息恰好不在开头：`seq 1 20000` 回来 12,926 行、最后一行还是半截，构建日志末尾的报错除非知道有落盘文件否则看不见。`lib/shells/execution.js` 现在读落盘文件的结尾（上限 `SPILL_TAIL_CHARS`），在明确的省略标记下补上；落盘文件读不到时结果原样返回。测试 `test/local/bash-output-tail.test.mjs`，变异 `bash-tail-dropped`。- A spilled read kept the worker's own resume position after dropping all but the first five rows, so a caller that followed `nextOffset` skipped the rows the preview left out (a 100-row read reported `nextOffset 101` with 5 rows shown). `lib/execution/spill.js` now sets it to the first row the receipt did not deliver. Test `test/local/read-spill.test.mjs`, mutation `spill-receipt-skips-preview`.
- 落盘的读取在只留前五行之后，仍保留 worker 给的续读位置，于是顺着 `nextOffset` 读会跳过预览里没有的行（读 100 行时只显示 5 行却报 `nextOffset 101`）。`lib/execution/spill.js` 现在把它设成回执**没有交付**的第一行。测试 `test/local/read-spill.test.mjs`，变异 `spill-receipt-skips-preview`。- A read that the output budget cut told the caller to resume at the window start whenever the inline head carried no reference: every page was the first page, and following `nextOffset` never reached the end. `native/crates/ops-results/src/spill.rs` now rewrites the resume position only for a head that actually points at a reference (where restarting the window is how a shrunken view avoids skipping what the reference still holds). Test `test/local/read-resume-advances.test.mjs` drives the real worker on a 240 KB fixture; the guard lives in the compiled payload, so no JS mutation covers it and a payload swap is what would regress it.
- 被输出预算截断的读取，只要内联头没有 reference，就会把续读位置改回窗口开头：每一页都是第一页，顺着 `nextOffset` 永远读不到结尾。`native/crates/ops-results/src/spill.rs` 现在只对「真的带 reference」的头做这个改写（那种情况下回到窗口开头，是为了避免跳过 reference 里还留着的内容）。测试 `test/local/read-resume-advances.test.mjs` 用 240 KB 的夹具跑真实 worker；守卫在编译产物里，没有 JS 变异可覆盖它，换载荷是它会回归的途径。- That flat Windows root is nested one level down, inside the session's sandbox grant (`<temp>/dsh-nXXXXX/s-<nonce>`), and the collector still reported 0 roots when pointed at `<temp>` itself: it walked one level only. It now descends into grant directories before the walk (`grantRoots()`), so leftover session caches are counted instead of sitting invisible. `dsh-niubash-*` is another component's layout and is deliberately not matched. Test `test/local/result-cache-flat-root.test.mjs`, mutation `cache-grant-root-blind`.
- 那个 Windows 平铺根还深一层，位于会话的沙箱授权目录内（`<temp>/dsh-nXXXXX/s-<nonce>`）。当配置目录就是 `<temp>` 时，收集器仍报 0 个根——它只走一层。现在会先进入授权目录收集（`grantRoots()`），遗留的会话缓存因此能被算进来，不再隐身。`dsh-niubash-*` 是另一个组件的布局，刻意不匹配。测试 `test/local/result-cache-flat-root.test.mjs`，变异 `cache-grant-root-blind`。- `dsh-ops result-cache status` reported 0 roots on Windows while the directory held 582 KB of read cache. The collector recognised only the POSIX `dsh-ops-results-<digest>` layout, but the Windows sandbox grant keeps each session flat in `s-<nonce>` with no shard level, so observation, reclaim and pending were blind there. `lib/kernel/result-cache-gc.js` now inspects both shapes (`inspectFlatRoot`), removes a flat root the same way, and `pendingRecordState()` no longer calls one foreign. Only visible now that the storage grant works again (`808d2c2c`). Test `test/local/result-cache-flat-root.test.mjs`, mutation `cache-flat-root-blind`.
- Windows 上 `dsh-ops result-cache status` 报 0 个根，而目录里躺着 582 KB 读取缓存。收集器只认 POSIX 的 `dsh-ops-results-<digest>` 布局，而 Windows 沙箱授权把每个会话的缓存平铺在 `s-<nonce>` 里、没有作用域层，于是观察、回收与 pending 在 Windows 上全是瞎的。`lib/kernel/result-cache-gc.js` 现在两种形状都检查（`inspectFlatRoot`），平铺根按同样规则删除，`pendingRecordState()` 不再把这种根当外来。这个问题是存储授权修好（`808d2c2c`）之后才暴露的。测试 `test/local/result-cache-flat-root.test.mjs`，变异 `cache-flat-root-blind`。
- Reads lost their result cache on DSH 0.3.0, and the loss was silent. `lib/kernel/result-storage.js` built the storage grant through `tools.schemas()`, which 0.3.0 removed: the call threw, `files.js`'s `.catch(() => undefined)` turned that into "no grant", and every read fell back to a five-row preview plus a spill file — no `reference`, so no `result page`. Enumeration now goes through `lib/adapter/dsh/host-capabilities.js` `projectedNames()`, which reports an unanswerable registry as unanswerable so the allowed-holder set widens to every capability instead of narrowing to none. Regression test `test/local/result-storage-registry.test.mjs`, mutation `storage-registry-unnarrowed`. 981/981.
- 0.3.0 上读取结果静默失去了结果缓存。`lib/kernel/result-storage.js` 用 `tools.schemas()` 构造存储授权，而 0.3.0 删掉了这个方法：调用抛出，`files.js` 的 `.catch(() => undefined)` 把它变成「没有授权」，于是每次读取都退化成五行预览加一个落盘文件——没有 `reference`，也就没有 `result page`。现在枚举走 `lib/adapter/dsh/host-capabilities.js` 的 `projectedNames()`，把「宿主答不出来」如实报成答不出来，允许持有者的集合因此变宽到全部能力，而不是收窄成空。回归测试 `test/local/result-storage-registry.test.mjs`，变异 `storage-registry-unnarrowed`。981/981。
- A spilled read is now budgeted in tokens, and a stored result is never copied twice. The receipt used to spill at 48 KiB, which is roughly 12,000 tokens — later than any sane inline budget — and it also fired on results the worker had already stored behind a `reference`, leaving the same rows with two retrieval paths, one of which goes stale when the session temp is reclaimed. `lib/execution/spill.js` now spills past 8,000 estimated tokens (`CHARS_PER_TOKEN = 4`, about 32 KiB) and declines when the value already carries `reference`/`referenceRoot`. Both docs say the budget is a token estimate and why the second copy is refused. 979/979.
- 落盘的读取结果改成按 token 预算，已存进 reference 的结果不再复制一份。此前阈值是 48 KiB（约 12,000 token），比任何合理的行内预算都晚；而且它会在 worker 已经存进 `reference` 的结果上再触发一次，于是同一批行有两个取回通道，其中一个会在会话临时目录被回收后失效。`lib/execution/spill.js` 现在超过 8,000 估算 token 才落（`CHARS_PER_TOKEN = 4`，约 32 KiB），并在结果已带 `reference`/`referenceRoot` 时放弃复制。两篇文档写明预算是 token 估算，以及为什么拒绝第二份副本。979/979。
- A file API's load is recorded where its lease lands, and the ledger finally names the API. The load record used to be written at the step boundary, before `leaseFile` finished, so every successful file load logged `published: false`; and `api` was passed by five call sites but missing from the ledger's key whitelist, so no line named what it was about. `lib/publication/ptc.js` now lets the lease write its own outcome (published, cancelled, failed), and `lib/publication/publication-ledger.js` accepts a clipped `api`. Verified in the live host: `{"site":"ptc:load","api":"glob","published":true,"tools":3}`. 977/977.
- 文件 API 的加载记录写在意向真正落地的地方，账本也终于能说出是哪个 API。此前这条记录写在步骤边界上，`leaseFile` 还没落地，于是每次成功的文件加载都记成 `published: false`；而 `api` 由五个调用点传入、却不在账本的键白名单里，任何一行都点不出对象。`lib/publication/ptc.js` 现在交给承租方写自己的结果（已发布 / 取消 / 失败），`lib/publication/publication-ledger.js` 接受一个截断的 `api`。活宿主实测：`{"site":"ptc:load","api":"glob","published":true,"tools":3}`。977/977。
- Official-tool replacement works on a host without `when`, in both presentations. 0.3.0 removed the activation predicate, so a shadow copy was always active and hid nothing: `replaceOfficial: true` silently stopped hiding `read`/`glob`/`grep`. `lib/publication/replacements.js` now asks the host which shape it is (`typeof tools.restrict === "function" && !hostShape(tools).captured`) and hides through one scope restriction per agent (`tools.restrict({ deny })`, exact disposer, lifted with the entry) instead of a shadow registration. A scope whose root lists only the program entry is a PTC root: its counterparts are bindings, so `tools.get()` cannot see one and the publisher answers instead (`servable(agent)`, which already folds in permission and residency). The per-activation decision collapses to what one scope can answer and lives in the named `restrictionTargets()`. The prompt guidance follows the same fact (`entry.restricted`), so hiding a name also retires the guidance that named it. Verified in the live PTC session: the note appeared and `read`/`glob`/`grep` left the model surface. 975/975.
- 官方工具替换在两种呈现下都恢复。0.3.0 删掉了激活谓词，遮蔽副本因此恒为激活、什么也遮不住：`replaceOfficial: true` 静默不再隐藏 `read`/`glob`/`grep`。`lib/publication/replacements.js` 现在先问宿主是哪种形状（`typeof tools.restrict === "function" && !hostShape(tools).captured`），能给就用每个 agent 一条作用域限制（`tools.restrict({ deny })`，拿回精确 disposer，随条目一起交回）代替遮蔽注册。根只列程序入口的作用域就是 PTC 根：它的对端是 binding，`tools.get()` 看不见，改由发布方回答（`servable(agent)`，本身已折入权限与常驻）。原来按激活判定的决策收敛成「一个作用域答得出的东西」，抽成命名函数 `restrictionTargets()`。提示词里的替换说明跟随同一事实（`entry.restricted`），所以隐藏一个名字同时会撤掉点名它的说明。活 PTC 会话实测：说明出现，`read`/`glob`/`grep` 从模型可见的清单里消失。975/975。
- An unloaded file API is now absent from the host, not merely unentitled. `residentTools: true` gave every file API in the pool a lease at attach time regardless of selection, so a session that never loaded `copy` still carried a host registration whose every call answered `GRANT_UNAVAILABLE`; a probe showed `grants=1 sameAgent=1 entitled=0 everEntitled=false`. `lib/publication/ptc.js` now leases only a selected API (`if (!selected(entry, api)) continue;`) and adds `leaseFile`/`releaseFile`: a load creates the registration on the next step boundary, a release hands it back, and `entry.acquiring` keeps the two from racing. Live host: before loading, `tools.ops_copy` is not a function at all; after `ops_load_sdk` it is callable on the next step and reaches the executor; after unload it is gone again. 970/970, plus the load/release ledger line still written in both directions.
- 未加载的文件 API 现在在宿主里「不存在」，而不是「注册了却没授权」。`residentTools: true` 在 attach 时给池里每个文件 API 都承租，与是否选中无关，于是从没加载过 `copy` 的会话也带着一条宿主注册，调用一律回 `GRANT_UNAVAILABLE`；探针实测 `grants=1 sameAgent=1 entitled=0 everEntitled=false`。`lib/publication/ptc.js` 现在只为选中的 API 承租（`if (!selected(entry, api)) continue;`），并新增 `leaseFile`/`releaseFile`：加载在下一个步骤边界创建注册，卸载交回，`entry.acquiring` 防止两者打架。活宿主实测：加载前 `tools.ops_copy` 根本不是函数；`ops_load_sdk` 之后下一步就能调，且到达执行器；卸载后又消失。970/970，加载与卸载两个方向的台账行照写。
- Every read of host registry internals now goes through one adapter (`lib/adapter/dsh/host-capabilities.js`): `hostShape`, `matchesDefinition`, `definitionVisible`, `entryListed`, `resolvedEntry`. Eight feature modules that each branched on `typeof tools.executable === 'function'` call the adapter instead, and `test/local/host-contract.test.mjs` fails when `tools.executable(`/`definitions(`/`resolve(`/`schemas(` appears anywhere else under `lib/`. The upgrade produced three failures of the same shape — a probe reading an empty section, a shell probe reading "binding missing", an identity check reading "no captured set" — because each read host internals directly and turned "cannot tell" into "not there".
- 读取宿主内部注册表的动作统一收口到 `lib/adapter/dsh/host-capabilities.js`（`hostShape` / `matchesDefinition` / `definitionVisible` / `entryListed` / `resolvedEntry`）。原先 8 个模块各自 `typeof tools.executable === 'function'` 分支，现在都走适配层；`test/local/host-contract.test.mjs` 在 `lib/` 里除适配层之外出现 `tools.executable(` / `definitions(` / `resolve(` / `schemas(` 就红。这次升级的三个故障形状相同——探针读空段落、shell 探针读「binding 不存在」、身份检查读「没有捕获集」——都是各自直接读宿主内部，把「判断不了」当成了「不存在」。
- Three more guards assumed `tools.executable()` exists: the PTC API admission, the discovery controller and the native publication. With 0.3.0 they threw or refused instead of answering, which surfaced as `ops_load_sdk` failing with `tools.executable is not a function`. Each check now keeps its exact comparison where the host supplies a captured tool set and otherwise falls back to what that host can state: the surrounding scope, selection and stopped checks already decide the call.
- 另外三处守卫假定 `tools.executable()` 一定存在：PTC 的 API 准入、discovery 控制器、native 发布。到 0.3.0 它们要么抛错要么一律拒，表现为 `ops_load_sdk` 报 `tools.executable is not a function`。现在这三处都在宿主给得出捕获集时保持精确比对，否则退回该宿主能表达的那一层——作用域、选择与 stopped 判定本来就已经决定了这次调用。
- The manifest now admits the 0.3 line: dsh 0.3.0-rc.1 dropped the captured tool set and `tools.executable()`, which the publication identity check treated as "stale definition" and answered `PUBLICATION_IDENTITY_MISMATCH` for every file call. The check asks a helper instead: the strict comparison stays where the host still supplies both halves, and otherwise it requires the registered name to resolve in the calling agent scope. `engines.dsh` and the DSH peer range both moved to `>=0.2.2-rc.1 <0.4.0-0`; the lower bound is untouched.
- 清单现在允许 0.3 线：dsh 0.3.0-rc.1 去掉捕获的 tool set 与 `tools.executable()`，而发布身份判定把它当成「定义已过期」，于是每条文件调用都回 `PUBLICATION_IDENTITY_MISMATCH`。判定改走一个助手：宿主还能同时给两半时保持严格比较，否则要求注册名在该 Agent 作用域里仍能解析到。`engines.dsh` 与 DSH peer 一起改成 `>=0.2.2-rc.1 <0.4.0-0`，下界没动。
- Tool reads survive both host registry shapes (`lib/adapter/dsh/tool-registry.js`): dsh 0.3.0 dropped `tools.definitions()` and `tools.resolve()`, so every definition read now falls back to `getAll(scope)` while the 0.2.x path keeps its exact arguments and errors, and diagnostics keeps reporting a missing `tools` service instead of answering empty.
- 工具读取同时兼容两代宿主注册表（`lib/adapter/dsh/tool-registry.js`）：0.3.0 删掉了 `tools.definitions()` 与 `tools.resolve()`，现在读不到旧接口时改走 `getAll(scope)`，0.2.x 那条路的参数与报错行为不变；`ops_status` 里缺 `tools` 服务仍然照旧报到，不会变成空列表。
- The health snapshot now records the parent shell. Both fast paths share the bash channel, and only the resident worker used to report, so a host running the parent looked idle and `doctor` called it a one-shot fallback. A served frame writes `path: "parent"` on the same channel, the doctor shows `parent shell` as healthy, and `recordFrame` takes the path back when the worker answers next.
- 健康快照现在会记父壳。两条快路径共用 bash 通道，而此前只有常驻 worker 上报，于是跑父壳的宿主看起来像闲着的，`doctor` 还把它叫成一次性回落。父壳答完一帧就写 `path: "parent"`，`doctor` 把 `parent shell` 当正常路径显示；worker 下次答帧时 `recordFrame` 把路径改回去。
- The parent shell could not start at all in the host: its spawn spec omitted `graceMs`, and the host rejects any spec without a positive finite deadline (`subprocess graceMs must be a positive finite number`). The mount probe had recorded exactly that sentence without anyone reading it. Both spawn sites now pass 1 s, and two tests fail if the deadline is dropped, using a fake service that validates the spec the way the host does.
- 父壳在宿主里根本起不来：它的 spawn 规格里少了 `graceMs`，而宿主拒收任何没有正数期限的规格（`subprocess graceMs must be a positive finite number`）。挂载自证早就把这句话记下来了，只是没人读。两处 spawn 现在都带 1 秒，并各加一条测试：用一个像宿主那样校验规格的假服务，期限一丢测试就红。
- On Windows the bundled payload can be the configured shell (`bashPath` pointing at the pinned `niu.exe`), and now it can also be the parent shell: the pool keys on the argv the tool actually spawns (the prepared runtime) instead of the configured path, so an opt-in parent is no longer skipped for the bundled shell. Measured outside the host: preparation 20 ms, first frame 96 ms, then 16-18 ms per command - against 98-121 ms through the resident worker and 487-632 ms through a host spawn on the same machine.
- Windows 上可以把随包载荷配成 shell（`bashPath` 指向 pin 住的 `niu.exe`），现在它也能当父壳：池子按工具真正 spawn 的 argv（准备好的运行时）建键，而不是按配置路径，所以随包 shell 的父壳路径不再被跳过。宿主外实测：准备 20 ms、首帧 96 ms，之后每条命令 16–18 ms——同机经常驻 worker 是 98–121 ms，经宿主一次性 spawn 是 487–632 ms。
- A parent shell that dies before its first frame now explains itself, once per mount. Inside the host the parent refused to live while the same code answered from a plain node process, and every call stayed correct-but-slow with nothing in the result saying why. `mountParentSmoke` starts one parent with the same spec the feature uses, records whether it lived (or its exit code, signal and last bytes) and one frame round trip in `~/.dsh/dsh-ops/parent-shell-smoke.json`; it never throws and never blocks a mount. A dead parent is also remembered for ten minutes, so a broken chain costs one failed start instead of one per call. The configuration reference no longer claims the fallback reason appears on the tool result: the host schema is closed, which is exactly why the note that used to be there made every call fail.
- 父壳在首帧之前就死掉时，现在每次挂载都会说清原因。在宿主里它拒绝存活，而同一段代码在普通 node 进程里答得好好的；每条调用都正确但更慢，结果里没有任何东西说明为什么。`mountParentSmoke` 用与功能相同的规格起一个父壳，记下它是否活着（或退出码、信号、最后几行输出）以及一次帧往返，写进 `~/.dsh/dsh-ops/parent-shell-smoke.json`；它不抛错、也不阻塞挂载。父壳死掉还会被记十分钟，坏掉的链路只付一次失败的启动，而不是每次调用都付。配置参考里「结果会写明回落原因」这句话删掉了：宿主 schema 是封闭的——那正是原来那条备注让每次调用都失败的原因。
- A shell call could fail outright with `tool "ops_bash" returned invalid output: "value" must match exactly one oneOf branch (matched 0)` because the resident fallback note (`resident: { path, reason }`) is not a key the host output schema names, and that schema is closed: one extra key voids the whole result. The note is gone from the value and the reason stays where an operator reads it, in `~/.dsh/dsh-ops/resident-health.json` and `dsh-ops resident`. `lib/shells/host-contract.js` now exports `foreignValueKeys()`, and `test/local/bash-value-keys.test.mjs` plus `test/local/resident-fallback-visible.test.mjs` fail if a value ever carries a key the schema does not name.
- 一条命令可能整条失败并报 `tool "ops_bash" returned invalid output: "value" must match exactly one oneOf branch (matched 0)`：常驻回落备注（`resident: { path, reason }`）不是宿主输出 schema 里的键，而那个 schema 是封闭的——多一个键，整个结果作废。备注已从结果里删掉，原因留在运维者会看的地方：`~/.dsh/dsh-ops/resident-health.json` 与 `dsh-ops resident`。`lib/shells/host-contract.js` 现在导出 `foreignValueKeys()`，只要结果里出现 schema 不认的键，`test/local/bash-value-keys.test.mjs` 与 `test/local/resident-fallback-visible.test.mjs` 就会红。
- The interpreter-crash blacklist now decays after ten minutes instead of lasting for the life of the host process. One `NtCreateDirectoryObject ... 0xC0000022` startup crash in the worker's bash was enough to send every later call down the one-shot path until the host restarted; the collision belongs to whichever process owned that MSYS named object, so a later attempt is allowed to succeed. `createResidentBash` takes `brokenTtlMs` so the test can watch the window close.
- 解释器崩溃的黑名单现在十分钟后失效，不再持续整个宿主进程。worker 里的 bash 出现过一次 `NtCreateDirectoryObject ... 0xC0000022` 启动崩溃，之后每一条命令都只能走一次性路径，直到宿主重启；那次冲撞属于当时持有那个 MSYS 命名对象的进程，所以之后的尝试应当允许成功。`createResidentBash` 增加 `brokenTtlMs`，测试靠它盯住窗口关闭。
- A mode row can now carry `persistentShell`. It was accepted by the core resolver and by a custom preset's options, but not by `resolveModeConfig`, so writing it on a mode row rejected the whole row — and the session's Bash is mounted by the mode consumer, so that was the only place it could take effect. `lib/presets/config.js` adds the key beside `bashPath`; `test/local/mode-persistent-shell.test.mjs` pins that a mode row carries it, defaults it off, and still refuses unknown keys.
- 模式行现在可以写 `persistentShell`。此前 core 解析器与自定义 preset 的 options 都收，`resolveModeConfig` 却不收，写在模式段上会让整行被拒——而会话的 Bash 正是由模式消费者挂载的，那才是它唯一能生效的位置。`lib/presets/config.js` 把键加在 `bashPath` 旁边；`test/local/mode-persistent-shell.test.mjs` 钉住「模式行能带它、默认关、未知键照样拒」。- `persistentShell` is accepted on a custom preset's options, beside `bashPath`. It was a row and mode-section key only, so a deployment whose sessions run through a preset row - the shape this workspace uses - could not turn the parent shell on at all: the integration config built its core from a fixed key list that stopped at `bashPath`. `lib/consumer/options.js` adds it to the accepted keys and to that core list; `test/local/preset-persistent-shell.test.mjs` pins all three outcomes (carried, defaulted off, refused when not boolean).
- `persistentShell` 现在也能写在自定义 preset 的 options 里，与 `bashPath` 并列。此前它只是行配置与模式段的键，所以「会话走 preset 行」这种部署（本工作区就是）根本打不开常驻父壳：集成配置的 core 是按一份固定键表构造的，那张表到 `bashPath` 就停了。`lib/consumer/options.js` 把它加进接受键与 core 键表；`test/local/preset-persistent-shell.test.mjs` 钉住三种结果（透传、默认关、非布尔拒绝）。- The acceptance script now runs the repository's own gates. `scripts/verify-suite.mjs` runs `test-local` and `check-release` only when a key over `bin`/`lib`/`scripts`/`test` (path, size, mtime) changed: 0.2 s and an explicit "skipped" line for an unchanged tree, ~14 s after an edit. The stamp is written only after both gates pass, so a failure keeps the old key. Both gates run with `TEMP`/`TMP`/`npm_config_cache` inside `native/target/gate-env`, which is what makes them pass in a confined shell — `packaging-surface` runs `npm pack` and npm returns `EPERM` on the host cache. `scripts/test-local.mjs` now saves the whole failing run to `native/target/test-failure.log` (five dated copies kept) and prints the path, because the one unexplained suite failure left no record of which test it was.
- 交付脚本现在跑仓库自己的门。`scripts/verify-suite.mjs` 只在 `bin`/`lib`/`scripts`/`test` 的键（路径、大小、mtime）变了时跑 `test-local` 与 `check-release`：树没变时 0.2 秒并明说跳过，改过之后约 14 秒。戳记只在两道门都通过后写，失败保留旧键。两道门的环境把 `TEMP`/`TMP`/`npm_config_cache` 指向 `native/target/gate-env`——这正是它们在被约束的 shell 里能通过的原因：`packaging-surface` 会跑 `npm pack`，而 npm 对宿主缓存路径报 `EPERM`。`scripts/test-local.mjs` 现在把整轮失败存到 `native/target/test-failure.log`（最多留五份带时间的副本）并打印路径，因为那次无法解释的失败没留下任何失败名。- Both shell docs now say which bash Windows runs (an explicit `bashPath`, otherwise the bundled Niubash payload; an ambient Git Bash is not consulted) and what that payload needs from the environment. Two features — process substitution and `sort` — build their `/dev/fd/N` and temp file under the Windows `TEMP`/`TMP` variables and ignore `TMPDIR`: with a writable `TEMP` they behave like GNU tools, but with a `/tmp`-style value `<( … )` fails on `/dev/fd/63` and `sort` prints `cannot create temporary file`, both on two lines of input. `test/local/niubash-limits.test.mjs` pins both directions and the docs' wording.
- 两篇 shell 文档现在写清 Windows 上跑的是哪个 bash（显式 `bashPath`，否则随包 Niubash 载荷；环境里的 Git Bash 不在解析阶梯里），以及这个载荷对环境的要求。进程替换与 `sort` 这两处要在 Windows `TEMP`/`TMP` 下建 `/dev/fd/N` 和临时文件、不读 `TMPDIR`：`TEMP` 可写时与 GNU 工具无异，写成 `/tmp` 这类 POSIX 路径时 `<( … )` 在 `/dev/fd/63` 上失败、`sort` 报 `cannot create temporary file`，两行输入就能触发。`test/local/niubash-limits.test.mjs` 把两个方向与文档措辞都钉住。- The Chinese README no longer promises a benchmark release it cannot keep: the two screenshots came from upstream 0.5.2, this fork ships no `bench/`, so the caption now says they are the upstream author's and unreproducible here, and points at the numbers that are (schema size, lesson size, duplicate deliveries, the 30-second promotion, the refused `sleep`). The English README already said the same thing in one line.
- 中文 README 不再承诺一个兑现不了的 benchmark 发布：那两张截图随上游 0.5.2 一起进来，本 fork 没有 `bench/`，图注现在写明它们是上游作者的、在这里无法复算，并指向能复算的数字（schema 体积、教学体积、重复投递次数、30 秒转后台、被拒的 `sleep`）。英文版本来就写的是同一件事。- A retiring resident now writes the pool width itself instead of waiting for the process to be reaped: the snapshot used to keep saying 1 while the pool said 0, which is the number an operator reads. `resetHealth()` also clears the write window, so a fresh snapshot's first change is no longer throttled away. Two tests pin the two paths (retirement, and a death nothing asked for), and `npm run mutate:gates` grew to 34 with `retire-waits-for-reap`.
- 常驻实例退出现在自己把池宽写进快照，不再等进程被回收：原来是池子说 0、快照还说 1，而运维者看的是快照。`resetHealth()` 同时清掉写窗口，新快照的第一次变化不会再被节流吞掉。两条测试分别钉住「退休」与「没人要求的死亡」，`npm run mutate:gates` 加到 34 条（新增 `retire-waits-for-reap`）。- The mount proof got two corrections from its first real run. Its deadline went from 8 s to 20 s and every record now carries the `deadlineMs` it ran under: the proof runs while the host is still booting, and the first real mount spent 6.4 s inside a frame that takes 5 ms warm — 7.0 s of an 8 s budget, which the next cold start would have reported as a failure. And the doctor no longer calls an `unused` channel `ONE-SHOT`: a fresh host had not run bash yet, so every restart warned about a path nothing had fallen back from.
- 挂载自证按第一次真实运行改了两处。期限从 8 秒改成 20 秒，记录里带上本次的 `deadlineMs`：自证跑的时候宿主还在启动，第一次真实挂载在一个「热态只要 5 毫秒」的帧上花了 6.4 秒——8 秒预算用掉 7.0 秒，下一个冷启动就会被它报成失败。另外 doctor 不再把 `unused` 通道说成 `ONE-SHOT`：刚起的宿主还没跑过 bash，于是每次重启都在警告一条从没回落到过的路径。- The fast path now proves itself once per mount: `mountHostSmoke` spawns the payload with pipe stdio, checks the three pipes and the `done` promise, writes one real `stat` envelope and reads its reply, then terminates it, recording the four steps in `~/.dsh/dsh-ops/host-smoke.json`. Three failures in one week were invisible from outside (a detached `spawn` method, a handle without pipes, a payload predating `--serve`) because every tool kept answering correctly on the one-shot path; now `dsh-ops smoke` names the step that broke and the doctor's new `smoke` check warns on it. The proof never blocks or fails a mount, and the service binding lives in `lib/execution/service-spawner.js` so the client and the proof cannot drift apart. `test/local/host-smoke.test.mjs` (17), `test/local/smoke-cli.test.mjs` (4), one new mutation.
- 快路径现在每次挂载自证一次：`mountHostSmoke` 以 pipe stdio 起载荷、确认三根管道与 `done` promise、写一条真的 `stat` 信封并读回包、再结束进程，四步都记进 `~/.dsh/dsh-ops/host-smoke.json`。一周里三次故障都从外面看不见（`spawn` 方法被裸调用、句柄没带管道、载荷早于 `--serve`），因为每个工具都在一次性路径上照常答对；现在 `dsh-ops smoke` 会点名坏掉的那一步，doctor 新增的 `smoke` 检查会报警。自证从不挡挂载、也不会让挂载失败，服务绑定收进 `lib/execution/service-spawner.js`，客户端与自证不会再各写一份。- `bash scripts/build-native-worker.sh install` now replaces the payload and proves it: the written file exists, carries the hash of the build it came from, and `provenance.json` names that hash. A receipt that disagrees puts the previous payload back and fails, instead of leaving a tree where every gate passes while `ops_*` cannot start (2026-12-12: the payload was absent while the receipt still named its hash).
- `bash scripts/build-native-worker.sh install` 现在会替换载荷并当场自证：写出的文件存在、哈希等于刚构建的那份、`provenance.json` 也写着同一个哈希。回执对不上时把原来的载荷放回去并非零退出，而不是留下「门全绿、工具起不来」的树（2026-12-12：载荷已被删而回执仍写着它的哈希）。
- New opt-in `persistentShell` (default `false`): one parent bash stays alive between `ops_bash` calls, and every command still runs in its own `( ... )` subshell with `</dev/null`, an explicit `cd`, an explicit environment and its own output files. Measured on Git Bash: 144-149 ms per `bash -c` call became 26-32 ms, with the exit code, stdout, stderr, cwd and environment unchanged per call - the parent never executes user code, so nothing survives between calls, which is exactly the contract upstream documents. A timeout, a cancellation or a dead parent retires that parent and the next call starts a new one; with the pool busy the call falls back to the one-shot spawn and says so. `lib/shells/persistent-shell.js`, `lib/shells/persistent-bash.js`; `test/local/persistent-shell.test.mjs` (10) and `test/local/persistent-bash-adapter.test.mjs` (4).
- 新增可选开关 `persistentShell`（默认 `false`）：一个父 bash 在 `ops_bash` 调用之间常驻，每条命令仍在自己的 `( ... )` 子壳里跑，带 `</dev/null`、显式 `cd`、显式环境与独立输出文件。Git Bash 实测：每次 `bash -c` 的 144–149 毫秒变成 26–32 毫秒，退出码、stdout、stderr、cwd、环境每次调用都不变——父壳从不执行用户代码，所以没有任何东西跨调用留存，这正是上游写明的契约。超时、取消或父壳死亡会退掉该父壳、下一次重新起；池子忙时回落一次性 spawn 并如实上报。
- The health snapshot no longer rewrites itself on every served frame: a pool change used to write immediately, so a steady stream of calls rewrote the file (and re-created its directory) each time — a `writeFileSync` plus a `mkdirSync` per call, the two largest single costs left in the plugin. Pool changes now follow the frame rule (one write per five seconds), with one exception: an empty pool is written at once, because a retirement is exactly what an operator looks for. In-process measurement: 4.25 ms per call became 3.63 ms.
- 健康快照不再每帧重写自己：池宽一变就立刻落盘，连续调用于是每次都重写文件（还重建一次目录）——一次 `writeFileSync` 加一次 `mkdirSync`，是插件里剩下的两笔最大单项开销。现在池宽变化走帧的规则（每五秒最多写一次），只留一个例外：池空立即写，因为「实例退掉了」正是运维者要找的东西。进程内实测：4.25 毫秒/次降到 3.63 毫秒。
- The anchors used to resolve each path (`canonicalAnchor`) are cached: they are the workspace root and the configured write roots, a handful of paths every file call re-resolved with `realpathSync`. Bounded to 64 entries, with the same rule as the credential list — an anchor that gains a symlink after its first call keeps the earlier spelling until the process restarts. 3.63 ms per call became 2.63 ms.
- 用来解析路径的锚点（`canonicalAnchor`）现在做了缓存：它们是工作区根与配置的写入根，每次文件调用都会对这几个路径重新 `realpathSync`。上限 64 条，规则与凭据清单一致——首次调用之后才长出符号链接的锚点在进程重启前沿用旧写法。进程内 3.63 毫秒/次降到 2.63 毫秒。
- The canonical form of a checked path is cached (bounded to 512 entries): one `realpathSync` per file call was the largest remaining cost of the fence, and an agent re-tests the same paths continuously. A path that gains a symlink after its first test keeps the earlier spelling until the process restarts, the same rule the denied-location list follows. In-process measurement: 4.54 ms per call became 4.25 ms.
- 被检查路径的规范形式现在做了缓存（上限 512 条）：每次文件调用一次 `realpathSync` 是栅栏剩下的最大开销，而 agent 会反复检查同一批路径。某个路径在首次检查之后才长出符号链接的话，进程重启前会沿用先前的写法——与拒绝位置清单同一条规则。进程内实测：4.54 毫秒/次降到 4.25 毫秒。
- The per-path credential check no longer canonicalises all thirteen denied locations on every call: it rebuilt the list inline (thirteen `realpathSync` calls) instead of using the memo the export already had, which made the fence the largest single cost of a file call — measured in-process at 12.9 ms per call, 69% of it inside `realpath`. Both now share one memoised list: 12.9 ms became 4.5 ms, and the check itself still canonicalises its own target so a symlink into a credential directory is still caught.
- 逐路径的凭据检查不再每次重算十三个拒绝位置：它在函数里重新拼清单（十三次 `realpathSync`），而不是用导出函数已经有的记忆化，结果这道栅栏成了文件调用里最大的一笔开销——进程内实测每次调用 12.9 毫秒，其中 69% 在 `realpath` 里。现在两者共用一份记忆化清单：12.9 毫秒降到 4.5 毫秒；检查本身仍然只对自己的目标做规范化，指向凭据目录的符号链接照样会被拦下。
- When the read-ahead pass gives up on a large tree, the walk now reads each directory's pattern-matching files itself in a small thread pool instead of falling back to one sequential open per file: the files are already known when a directory is enumerated, so their opens overlap the traversal. Only files the caller would be handed are read, and the deny check runs first. `grep` over the whole checkout goes from 987-1001 ms to 888-890 ms; `grep` over `lib/` (where the pass still completes) is unchanged at 82 ms.
- 预读的那一趟在大树上放弃时，遍历现在会就地把该目录里**会被交出去**的文件交给一个小线程池读取，而不是退回一文件一次顺序打开：目录枚举时文件名已经在手，打开因此能和遍历重叠。只读调用方真的会拿到的文件，并且先过拒绝检查。整仓 `grep` 从 987–1001 毫秒降到 888–890 毫秒；`lib/` 上（那一趟仍能走完）保持 82 毫秒不变。
- The content search only reads ahead when reading ahead pays: the probe walk that collects paths now stops once its window, byte budget or a 120 ms budget is reached, and the read-ahead runs only when that walk saw the whole tree and found at least 200 files. A probe over a large tree costs more than the opens it saves, while a small tree keeps the full win (`grep` over `lib/` is 155 ms without the read-ahead, 83 ms with it). `DSH_OPS_PRELOAD=0` disables it for an A/B.
- 内容搜索只在「预读划算」时才预读：收集路径的探测遍历一旦撞到窗口、字节预算或 120 毫秒预算就停下，并且只有当它走完整棵树、且找到至少 200 个文件时才真正预读。大树上的探测比它省下的打开还贵，小树则保留全部收益（`lib/` 上的 `grep`：不预读 155 毫秒，预读 83 毫秒）。`DSH_OPS_PRELOAD=0` 可关闭以便 A/B。
- A traversal no longer re-derives the credential policy for every entry: the check normalised each of the thirteen deny roots and formatted a `/`-suffixed prefix on the spot, which cost more than the traversal itself on a large tree. The roots are now prepared once per walk (`DenyIndex` in `ops-protocol`, `Scan::deny` in `ops-search`) and compared as prepared strings; a `glob` over the whole checkout goes from a 50-60 ms median to 39-46 ms, with eight realistic-request answers byte-identical and the single-shot `denies_path` delegating to the same code.
- 遍历不再对每个条目重算一遍凭据策略：原来的检查会现场规范化十三个拒绝根、再拼一个带 `/` 的前缀，在大树上比遍历本身还贵。现在每次遍历只准备一次（`ops-protocol` 的 `DenyIndex`、`ops-search` 的 `Scan::deny`），按准备好的字符串比较；整仓 `glob` 中位数从 50–60 毫秒降到 39–46 毫秒，八组真实请求答案逐字节相同，单发路径 `denies_path` 也改为走同一份代码。
- The usage ledger no longer recreates its directory on every tool call: `mkdirSync` on a directory that already exists costs about 0.3 ms on Windows, so the path is remembered and an append that reports ENOENT (the directory was removed underneath the process) forgets it and retries once. 0.66 ms per call became 0.46 ms.
- 用量台账不再每次工具调用都重建自己的目录：对已存在的目录调用 `mkdirSync` 在 Windows 上约 0.3 毫秒，于是把已建过的路径记下来；如果追加时报告 ENOENT（目录在进程运行期间被删掉），就忘掉它并重试一次。每次调用从 0.66 毫秒降到 0.46 毫秒。
- The credential fence no longer re-derives its roots on every file call: canonicalising the thirteen locations with `realpathSync` cost about 8 ms, roughly a quarter of a small file call, and the list depends only on the home directory, `DSH_HOME` and `DSH_OPS_DENY_READ`. It is computed once per distinct triple (0.18 ms per lookup afterwards) and each caller still gets its own array. A location that gains a symlink after the first call keeps its earlier spelling until the process restarts: the fence follows the environment, not the disk.
- 凭据栅栏不再每次文件调用都重算一遍根目录：十三个位置用 `realpathSync` 规范化大约要 8 毫秒，占一次小文件调用的四分之一，而这份清单只取决于用户目录、`DSH_HOME` 与 `DSH_OPS_DENY_READ`。现在每个不同的三元组只算一次（之后每次查到约 0.18 毫秒），且每个调用方仍拿到自己的数组。某个位置在首次计算之后才长出符号链接的话，进程重启前会沿用先前的写法：栅栏跟着环境走，不跟着磁盘走。
- The read-ahead for a content search used to trust whatever directory handle the walk had cached, so an entry whose directory handle had already been replaced was opened in the wrong directory, failed with NOT_FOUND and was then read again by the walk itself: 80 of 580 files in `lib/` took that path. It now checks that the cached handle belongs to the entry's parent and, when it does not, opens the path through the checked chain in its own thread. Every file is preloaded again and `grep` over `lib/` goes from 115-116 ms to 102-103 ms (158-161 ms two changes ago), with eleven probe answers byte-identical.
- 内容搜索的预读曾经无条件相信遍历缓存下来的目录句柄：某个条目所属目录的句柄已被换掉时，它会在错误的目录里打开，得到 NOT_FOUND，然后被遍历自己再读一遍——`lib/` 的 580 个文件里有 80 个走这条路。现在先核对句柄确实属于该条目的父目录，不属于就在自己的线程里走一遍校验链打开。于是每个文件都能被预读，`lib/` 上的 `grep` 从 115–116 毫秒降到 102–103 毫秒（两次改动前是 158–161），十一组探针答案逐字节相同。
- A content search now opens each file through the one syscall the walk already earned: the read-ahead threads and the cached-parent read both used `read_via`, which asks the handle for metadata twice more to prove what the enumeration had already reported (regular, not a reparse point). They now use `open_known`, which keeps the no-follow open — so a symlink that appeared since is still refused — and drops the two redundant queries. `grep` over `lib/` goes from 158-161 ms to 115-116 ms, with ten probe answers byte-identical between the two payloads and the Rust suite at 108 passed.
- 内容搜索改成走「遍历已经付过的那一次系统调用」：预读线程与缓存父目录读取原先都用 `read_via`，它会再向句柄索要两次元数据去证明枚举已经报告过的事实（是普通文件、不是重解析点）。改用 `open_known`——仍然保持 no-follow 打开（枚举之后冒出来的符号链接照样被拒），只去掉那两次重复查询。`lib/` 上的 `grep` 从 158–161 毫秒降到 115–116 毫秒，新老二进制的十组探针答案逐字节相同，Rust 套件 108 通过。
- The health snapshot now writes the pool width when it changes, not only when a frame runs: an instance that retired used to leave `instances` at the old number for the rest of the process's life, so the one number an operator would check for idle reclaim was the one number that lied. The rejection path also stopped leaving the count one too high. Mutation `retire-not-persisted` keeps it honest.
- 快照现在会在池宽变化时落盘，而不只在有帧时落盘：实例退掉以后 `instances` 会一直停在旧数字，于是「查空闲回收」唯一想看的那一个数恰恰是假的。另外进程 Promise 被拒绝的那条路径不再把计数留高一位。变异 `retire-not-persisted` 钉住它。
- A batch read no longer pays its read-before-edit observations on top of the worker call. Every file in `read_files` needs two host round trips (resolve and stat) and the host serves them one at a time, so an eight-file read spent about 36 ms reporting reads that the worker call could have covered; the observations are now issued before the read (a concurrent change still records the older version) and awaited after the result landed. Measured outside the host with a host-shaped fake, four files fall from 92 ms of serialised work to 49 ms; inside the host the gain is small (eight files 52 ms to 50 ms) because those round trips are the floor, not work added to the worker.
- 批量读取不再把「读前记录」的开销加在 worker 调用之上。`read_files` 的每个文件要两次宿主往返（resolve 与 stat），而宿主是一条一条处理的，8 个文件因此多花约 36 毫秒去登记「读过」；现在会在读取前发起、在结果落地后才收回，并发变动的判断不变（仍记旧版本）。用模仿宿主的假件在宿主外测得：4 个文件从 92 毫秒的串行开销降到 49 毫秒；宿主内收益很小（8 个文件 52 → 50 毫秒），因为这两趟往返本身就是下限，不是叠加在 worker 之上的额外工作。
- Directory entries are classified from the attributes the enumeration already returned, not from two path queries per entry. On Windows the walk now uses `FindFirstFileW`/`FindNextFileW` (new `windows-metadata::directory`), which reports each entry's type, size and timestamp with the name: 1,579 entries went from 432 ms to 15 ms to enumerate, `glob` over `lib/` from 285 ms to 126 ms and a glob that matches nothing from 302 ms to 77 ms. Anything the scan reads or descends into is still opened through the no-follow handle, and the 271 items are compared byte for byte with the previous payload (7 of 7 queries identical, error cases included).
- A content search now opens its files several at a time instead of one per walk step: a throwaway walk collects the paths (8 ms of enumeration), sixteen threads open and read them under the handles the walk itself published, and the real walk consumes the bytes in its own order. Opening dominates a content search (172 us against 20 us of reading), so `grep` over `lib/` drops from 155 ms to 88 ms; the read-ahead is capped at 1024 entries and 64 MiB, and past that cap the walk reads the rest itself, exactly as before.
- 内容搜索改为同时打开多个文件：一次丢弃式的遍历先收集路径（枚举本身只要 8 毫秒），十六个线程用遍历自己发布的目录句柄打开并读取，真正的遍历按原顺序消费这些字节。打开是内容搜索的大头（172 微秒 vs 读取 20 微秒），所以本机 `lib/` 上的 `grep` 从 155 毫秒降到 88 毫秒；预读上限 1024 个条目、64 MiB，超出后仍由遍历自己读，行为与之前一致。
- The Windows enumeration now reads the directory handle once with `GetFileInformationByHandleEx(FileIdBothDirectoryInfo)`, so every entry arrives with its size, times and 64-bit file id. The scan stamps and filters from that record instead of asking the handle again per entry, and the `FindFirstFile` reader it replaces is gone. `glob` over `lib/` drops from 105 ms to 40 ms and `grep` from 459 ms to 348 ms in this host; the file id was first pinned equal to cap-std's `(dev, ino)` by `id_mapping_tests`, because a stamp that changed meaning would be a semantic change, not a speed-up.
- Windows 端枚举改为对目录句柄调用一次 `GetFileInformationByHandleEx(FileIdBothDirectoryInfo)`，每个条目随名字带回大小、时间和 64 位文件 ID。扫描器用这条记录做过滤与 stamp，不再逐条目回查句柄；被它取代的 `FindFirstFile` 读取器已删除。本机 `lib/` 上 `glob` 从 105 毫秒降到 40 毫秒、`grep` 从 459 毫秒降到 348 毫秒；文件 ID 先用 `id_mapping_tests` 钉死与 cap-std 的 `(dev, ino)` 逐位相等，因为 stamp 含义一旦变化就是语义变化，不属于性能优化。
- A file the enumeration reported as a regular entry is now opened directly and its size comes from that report, instead of two more handle queries per file (`file_path::open_known`). The no-follow open is what enforces the boundary, so nothing is weakened; `grep` over `lib/` drops a few percent on this host (474 ms to 459 ms), less than the single profile run suggested because the remaining time is the read itself.
- 枚举已报为普通文件的条目，现在直接打开、大小取自该报告，不再每文件多问两次句柄（`file_path::open_known`）。边界由不跟随链接的打开本身保证，安全性没有削弱；本机 `lib/` 上的 `grep` 快了几个百分点（474 毫秒降到 459 毫秒），比单次 profile 看到的少，因为剩下的是真实读盘。
- 目录项的属性改为取自枚举本身，不再对每一项另发两次路径查询。Windows 上的遍历改用 `FindFirstFileW`/`FindNextFileW`（新增 `windows-metadata::directory`），它随名字一并返回类型、大小与时间戳：1,579 个目录项从 432 毫秒降到 15 毫秒，`lib/` 上的 `glob` 从 285 毫秒降到 126 毫秒，一个都不匹配的 `glob` 从 302 毫秒降到 77 毫秒。凡要读取或下钻的项仍走不跟随链接的句柄打开，271 个条目与旧载荷逐字节比对（7 个查询全部相同，含错误情形）。
- A search no longer re-validates every path component for every file: the walk hands the directory handle it already holds to the read, so `grep` over 580 files drops from 1.2 s to 0.6 s on this host (about 2x; `glob` reads no file and is unchanged). The handle is dropped when the walk returns, because holding it would deny a rename or delete of a scanned directory to every other process.
- 搜索不再为每个文件重验一遍路径的每一层：遍历已握着的目录句柄直接交给读取，本机 580 个文件的 `grep` 从 1.2 秒降到 0.6 秒（约 2 倍；`glob` 不读文件，没有变化）。句柄在遍历返回时丢弃，否则会让别的进程无法重命名或删除被扫描的目录。

This checkout tracks upstream `dsh-ops` and deliberately retires the `ops-ptc` preset: the runtime
registration in `lib/index.js` sits behind `REGISTER_RETIRED_PRESETS = false`, the `mode-ops-ptc` component and
the `ops-ptc` mode are retired, and `global.forceDefaultOpsPtc` is parsed but dropped from the settings page
(its default stays in the client table), so the default preset is never overridden. The derived
`presets/ops-ptc.patch.yml` and its drift check stay in the tree for the opt-in case only. The batch-call
guidance (`batchingGuidance`) is kept and defaults to on for the `standard`, `ptc` and `cordis` sections
(off for `minimal`), delivered from `prompts/batching-guidance.md`. Entries below this heading describe
upstream releases verbatim.
- A failed capability probe is no longer written down as a permanent no: a transient EMFILE or probe timeout used to disable the resident file channel until the worker binary changed. Only a recorded yes survives a restart, a recorded no for `serve` is re-asked, and three simultaneous first calls now share one probe.
- 能力探测失败不再被记成永久的「不支持」：一次瞬时的 EMFILE 或探测超时，以前会让常驻文件通道一直关闭到 worker 二进制被换掉。现在只有记录下来的「是」跨重启复用，`serve` 的「否」会重新询问，三个并发首调用共用一次探测。
- The gate tells a cancel from a timeout: `timedOut` is only the budget expiring, `aborted` is the turn going away, and the verdict log's `reason: timeout` is finally reachable. An asynchronous spawn error (`EMFILE`, `EPERM`) skips the run the way the synchronous branch already did, instead of spending the re-steer budget on a script that never ran.
- 交付门把取消与超时分开：`timedOut` 只表示预算用尽，`aborted` 表示回合没了，台账里的 `reason: timeout` 第一次真的会出现。异步 spawn 错误（`EMFILE`、`EPERM`）现在与同步分支一样记「跳过」，不再把没跑过的脚本算成交付失败去消耗重新引导的额度。
- The resident worker reports one frame's stderr, not the process's history; the acceptance script's environment list also covers `PYTHONPATH`, `PYTHONHOME`, `NODE_PATH`, `LD_LIBRARY_PATH` and `GIT_CONFIG_*`, and a `DSH_OPS_` name that looks like a credential is still stripped.
- 常驻 worker 只报本帧的 stderr，不再把整个进程的历史算到这条命令头上；验收脚本的环境黑名单补上 `PYTHONPATH`、`PYTHONHOME`、`NODE_PATH`、`LD_LIBRARY_PATH` 与 `GIT_CONFIG_*`，`DSH_OPS_` 前缀下像凭据的名字照样剥掉。
- The acceptance script no longer inherits the host environment: credentials (by name and by shape) and interpreter hijacks (`NODE_OPTIONS`, `BASH_ENV`, `LD_PRELOAD`, `GIT_SSH_COMMAND`, `BASH_FUNC_*`) are removed before the spawn, while PATH, HOME and `DSH_OPS_*` survive. A cancelled or timed-out run also stops waiting after three seconds instead of hanging on a pipe a grandchild never closes.
- 验收脚本不再继承宿主环境：凭据（按名字与按形状）和解释器劫持变量（`NODE_OPTIONS`、`BASH_ENV`、`LD_PRELOAD`、`GIT_SSH_COMMAND`、`BASH_FUNC_*`）在 spawn 前剥掉，PATH、HOME 与 `DSH_OPS_*` 保留。被取消或超时的运行最多再等三秒，不再被孙进程攥住的管道挂死。
- `dsh-ops doctor` now prints the code it judged: `source <commit> clean|N changed`, from the plugin worktree. The gate stamp only exists inside a git workspace, which most session workspaces are not; the plugin is the one tree every check actually inspects.
- `dsh-ops doctor` 现在说明它判的是哪份代码：`source <提交> clean|N changed`，取自插件工作树。交付门的戳记只在 git 工作区里出现，而多数会话工作区不是仓库；插件才是每项检查真正在看的树。
- Delivery-gate verdicts now record `head` and `tree`: the commit and a 16-character fingerprint of the porcelain status the pass was bound to. The digest already bound a pass to a tree, but a hash cannot be read: `dsh-ops doctor` now says which commit it judged, so "verified" answers "which code?".
- 交付门判决现在记录 `head` 与 `tree`：这条 pass 对应的提交与工作区指纹（porcelain 状态的 16 位哈希）。digest 本来就绑了代码状态，但哈希读不出来；`dsh-ops doctor` 现在会说出判的是哪个提交，于是「验证过」第一次能回答「验证的哪份代码」。
- A workspace with no acceptance script, or a session with no workspace, now records `skipped` instead of `unavailable`. `unavailable` stays reserved for a gate that could not run at all, so "nothing to run" no longer reads as "the gate broke" to `dsh-ops doctor` or to anything counting `unavailable` rows; the reason codes are unchanged.
- 工作区没有验收脚本、或会话没有工作区，现在记 `skipped` 而不是 `unavailable`。`unavailable` 只留给门自己跑不起来的情况，于是「没东西可跑」不再被 `dsh-ops doctor` 或任何统计 `unavailable` 的地方读成「门坏了」；`reason` 取值不变。
- A cleanup failure that could not be classified now carries the message that produced it: `action: "other"` alone was undiagnosable, because the host persists no logger output and the record kept only the action. Records accept one clipped `note` (120 characters) and `dsh-ops doctor` prints it beside the warning, so the next `kernel:result cleanup-failed` names its cause instead of inviting a guess.
- 归类失败的清理错误现在带上产生它的那句话：只有 `action: "other"` 是没法事后诊断的——宿主不落 logger，而记录里只剩动作。记录新增一个截断到 120 字的 `note`，`dsh-ops doctor` 把它打印在警告旁边，于是下一次 `kernel:result cleanup-failed` 会说出原因，而不是请人猜。
- The worker no longer labels a failed open as `read open:` when the caller was writing: `open_read` became `open_existing` and prefixes failures with `open:`, because the same helper serves reads, writes and stats. The win32 payload was rebuilt from source (4,402,176 bytes, sha256 `f6019d64…ece6`) and `provenance.json` now records that one message change alongside the frame protocol.
- worker 不再把「写的时候打开失败」记成 `read open:`：`open_read` 改名 `open_existing`、前缀改成 `open:`，因为同一个助记函数同时服务读、写与 stat。win32 载荷由源码重编（4,402,176 字节，sha256 `f6019d64…ece6`），`provenance.json` 里除了帧协议，也记下了这一处文案改动。
- A failed `batch plan` no longer reports unknown effects: `plan` computes revisions and applies nothing, so `callMutates` (`lib/execution/call-effects.js`) now answers for the two genuinely read-only shapes (`batch plan`, `result page`) and everything else keeps the cautious answer. `graceMs` also gained a one-minute ceiling: the host holds a terminated child for the whole grace period before forcing the kill, so an unbounded value turned one stuck command into silence (`bashBudget` in `lib/shells/tool.js`).
- 失败的 `batch plan` 不再报「可能有改动」：`plan` 只算 revision、不落任何东西，于是把两种真正只读的形状（`batch plan`、`result page`）交给新的 `callMutates` 判断，其余仍按最保守的答案。`graceMs` 同时加了一分钟上限——宿主在强制 kill 前会把已终止的子进程按整个宽限期留着，不设上限等于一次手误换来几分钟静默（`bashBudget` 在 `lib/shells/tool.js`）。
- Seven goldens now pin the refusals a hostile or careless request earns: `limit 0`, `limit 10001`, `view: binary`, an unknown field, a glob `limit 0`, a write aimed at a directory and two overlapping edits. They were recorded by probing the packaged worker, not by reading it: the messages (`inspect limit is 1-10000`, `Edits overlap in the original file; no edits applied`) were already right, and nothing else changed.
- 七条新 golden 钉住「不老实请求」该得到的拒绝：`limit 0`、`limit 10001`、`view: binary`、未知字段、glob `limit 0`、把目录当文件写、两条重叠编辑。这是拨弄打包 worker 拨出来的，不是读出来的——原生那边的文案本来就是对的（`inspect limit is 1-10000`、`Edits overlap in the original file; no edits applied`），所以只有新增文件，十二条旧 golden 一个字节都没变。
- The mutation harness grew to twelve entries: the silent-catch rule, the client bundle baseline and the export budget joined the nine, and the budget entry immediately proved why entries need their own gate named — it had been pointed at the wrong check and reported 「survived」 until it was fixed.
- 变异自检扩到十二条：静默 catch、bundle 基线与导出预算加入原来的九条；那条预算变异当场证明「每条必须指名该跑哪个门」的必要性——它最初指错了检查，于是「存活」，直到改正才被抓。
- The orphan-export rule now counts code, not prose: `docs/*.md` no longer vouches for an export, so three helpers that only the documentation mentioned stopped being exported (`FRAGMENT_FILE` and `resolveAppBoot` in `lib/presets/ops-ptc/register.js`, `sessionWorkdir` in `lib/session-shells.js`); the type gate dropped from 751 to 748 declarations.
- 孤儿导出规则现在只认代码、不认散文：`docs/*.md` 里的提及不再为导出续命，于是三个只有文档提过的函数收回成内部函数（`lib/presets/ops-ptc/register.js` 的 `FRAGMENT_FILE` 与 `resolveAppBoot`、`lib/session-shells.js` 的 `sessionWorkdir`）；类型对账从 751 条降到 748 条。
- The mutation harness found one of its own gates lying: the orphan-export rule counted identifier mentions anywhere, so the harness text that names `UNUSED_PROBE` vouched for the export it was supposed to expose. The scan now skips the mutation table, and the entry is caught.
- 变异自检当场抓到一道门在说谎：孤儿导出规则按全文出现次数算「被使用」，而变异表里正好写着 `UNUSED_PROBE`，等于变异自己替它作证。扫描现在跳过变异表，这条变异已被抓到。
- `npm run mutate:gates` turns the ad-hoc mutation checks this fork kept doing by hand into one command: nine entries break one thing each (import resolution, type reconciliation, the generated contract document, the worker goldens, the orphan-export rule, the usage summary, the doctor ledger rule, the capability cache, the release receipt) and demand the owning gate to fail. Every run restores each file, compares its sha256 with the original, and refuses to start on a dirty tree; `test/local/mutation-anchors.test.mjs` fails when an anchor stops occurring exactly once, so a moved line cannot silently turn a mutation into a no-op.
- `npm run mutate:gates` 把这一轮手工做的变异固化成一个命令：九条各破坏一处（导入解析、类型对账、生成的契约文档、worker golden、孤儿导出、用量汇总、doctor 台账判据、能力缓存三态、发布回执），要求对应的门变红。每次运行都逐文件还原、与原 sha256 对账，工作树不干净就拒绝启动；`test/local/mutation-anchors.test.mjs` 会在锚点不再「恰好出现一次」时失败，移动一行代码不会把变异悄悄变成空操作。
- Two records that were only true to their readers by accident now say what they mean. The usage ledger writes a third state: `failed` is true only when a call did not complete, so a paged read (`status: partial`) stops looking like a failure in the raw JSONL, and `summarizeUsage` also reports a `statuses` map per API. Rows written before the field existed keep their old meaning. The doctor ledger check now counts `kernel:result / cleanup-failed / read-only` as an expected refusal (a read-only session still closes its cache, the purge refuses and the refusal is recorded) and warns on the other errors only, naming how many refusals it set aside.
- 两条「记录的字面意思只有读代码才知道」的字段被修准。用量台账新增第三态：`failed` 只在调用没完成时为真，分页读（`status: partial`）在原始 JSONL 里不再像失败；`summarizeUsage` 另给每个 API 一个 `statuses` 映射。字段出现前的历史行保持原意。doctor 的台账检查把 `kernel:result / cleanup-failed / read-only` 算作预期拒绝（只读会话仍会关闭缓存，清理被拒、拒绝被记录），只对其它错误报警，并写明搁置了几条预期拒绝。
- The two tables a refactor needs now exist. `docs/tool-contracts.md` is generated from the capability catalogue and the error table (`npm run contracts:build`, with `--check` wired into `verify:release`), and `test/fixtures/golden/*.json` pins twelve native worker frames end to end (fixture root, revisions, request ids and clocks normalised; regenerate with `DSH_OPS_UPDATE_GOLDEN=1`). `ERROR_CODES` is exported so the generator reads the table instead of copying it.
- 补上重构需要的两张表：`docs/tool-contracts.md` 从能力目录与错误表生成（`npm run contracts:build`，`--check` 已接进 `verify:release`）；`test/fixtures/golden/*.json` 钉住十二条原生 worker 帧（归一化 fixture 根路径、revision、requestId 与时钟，重生成用 `DSH_OPS_UPDATE_GOLDEN=1`）。`ERROR_CODES` 导出，生成器读表而不是抄表。
- Two one-line leftovers in `lib/publication` are gone: `reconciliation.js` declared an error constant that nothing imports and `types.js` was an empty marker; both took their `.d.ts` pairs with them. Nothing referenced either one, 818 tests still pass, and the type gate still reconciles 751 declarations across 236 modules.
- 删掉 `lib/publication` 里两个 1 行残留：`reconciliation.js` 定义了一个全仓无人引用的错误常量，`types.js` 是空标记，连同 `.d.ts` 一起删除。818 条测试仍全绿，类型对账仍是 751 条 / 236 模块。
- The legacy `shell` row now says what it mounts, the way the `file` row already did: under `DSH_OPS_LEGACY_ROWS=1` it logs that it starts the Bash tool, host spill retention and host shell routing only, while discovery, PTC and the remaining tools belong to the merged row. `legacyShellNotice` and `test/local/legacy-shell-row.test.mjs` pin the sentence and the silence outside the escape hatch; the row itself is kept because `./shell` and `./file` remain published entry points backed by `applyComponent`.
- 旧 `shell` 行补上自报，和 `file` 行一致：`DSH_OPS_LEGACY_ROWS=1` 时打印「只挂 Bash 工具、宿主 spill 保留与宿主 shell 路由」，discovery、PTC 与其余工具都在合并行。新增 `legacyShellNotice` 与 `test/local/legacy-shell-row.test.mjs`；行本身保留，因为 `./shell`、`./file` 仍是 `applyComponent` 支撑的对外入口。
- Seventy-nine compatibility files are gone: the `lib/file/**`, `lib/modes/**` and `lib/ptc/**` shims whose only job was re-exporting a responsibility-based module, plus `lib/presentation.js`, `lib/surface.js`, `lib/modes/plan.js`, `lib/ptc/runtime.js`, `lib/ptc/sdk.js` and `lib/shells/publication-ledger.js` with their `.d.ts` pairs (83 files touched, 169 lines removed). `test/local/import-resolution.test.mjs` now fails when a relative import stops resolving or a deleted path comes back. Two exports lost their last outside reader on the way: `PUBLICATION_LOG_LIMIT` stopped being exported, `publicationLogPath` was deleted.
- 删掉 79 个兼容文件：`lib/file/**`、`lib/modes/**`、`lib/ptc/**` 下只做转出的外壳模块，以及 `lib/presentation.js`、`lib/surface.js`、`lib/modes/plan.js`、`lib/ptc/runtime.js`、`lib/ptc/sdk.js`、`lib/shells/publication-ledger.js` 连同它们的 `.d.ts`（83 个文件、删 169 行）。新增 `test/local/import-resolution.test.mjs`：相对导入解析不到、或已删路径复活都会红。顺带清掉两个失去唯一外部读者的导出——`PUBLICATION_LOG_LIMIT` 不再导出、`publicationLogPath` 删除。
- Two test gaps are closed, neither of which changed behaviour. The result-cache settlement test kept
  its roots beside the cache directory, where the ledger loop settled them but the sweep walk never saw
  one, so the state and byte counts were untested; the roots now sit inside the directory and the walk's
  counts are asserted. A real-worker test also drives four commands into the three-instance shell channel,
  so the `busy` counter finally has a producer: the fourth command takes the host path, the refusal is
  recorded for the operator, and all four commands still answer.
- 本地改动：补上两处测试缺口（都不改行为）。result-cache 结算测试把根建在缓存目录旁边，账本循环能结算
  它们、清扫走查却一个都看不到，状态与字节计数因此没有受测；现在根放回缓存目录内，并断言走查的计数。
  另加真实 worker 测试：四条命令打进三实例的 shell 通道，`busy` 计数第一次有真实来源——第四条走主机
  路径、拒绝被记下，四条命令都照常回答。
- A settlement refusal is no longer silenced. When a pass both settled a pending record and swept roots,
  the sweep's error list replaced the settlement message, and the sweep counted a root as settled without
  asking whether its ledger record really went; a record that refused the delete made `pending` read lower
  than the ledger. Settlement now goes through the same injectable completion seam as the sweep, its
  messages are appended rather than replaced, and only a confirmed record drop counts as settled.
- 本地改动：结算失败不再被静默吃掉。一轮清扫既结算 pending 记录又回收根时，清扫自己的错误列表会覆盖掉
  结算那句消息；而且回收路径不问记录到底删没删，就把根记成已结算。现在结算与清扫共用同一个可注入的
  完成接口，消息改为追加而不是替换，只有记录确实消失才计入已结算。
- `npm run check:types` (also part of `verify:release`) fails when a `.d.ts` declares a value the
  module does not export. A `.d.ts` is never executed, so that drift has no other signal: 655 such
  lines had accumulated across 74 files before they were cleared by hand. Interfaces and type
  aliases are exempt, because they are pure types with no runtime counterpart.
- 本地改动：新增 `npm run check:types`（`verify:release` 里也会跑）——`.d.ts` 里声明了模块并不导出的值
  就判失败。`.d.ts` 从不执行，这类漂移没有别的信号：上次人工清掉时已经积累了 74 个文件 655 行。interface
  与 type 别名豁免，因为它们是纯类型、没有对应的运行时导出。
- The lib export surface shrank from 1,082 names to 898: 154 exports that only their own file used
  lost the `export` keyword, 30 declarations nothing used at all were deleted (210 lines), and 655
  stale `export declare` lines left behind in 74 `.d.ts` files went with them. A new
  `test/local/public-surface.test.mjs` holds the surface to a budget of 900 and fails on any export
  that nothing outside its own file references, so the sprawl cannot come back quietly.
- 本地改动：lib 的导出面从 1082 个降到 898 个——154 个只有自己文件在用的导出去掉 export、30 个完全没人用的
  声明直接删掉（210 行），顺带清掉 74 个 .d.ts 里遗留的 655 行 export declare。新增
  `test/local/public-surface.test.mjs`：导出总数有 900 的预算门，任何「自己文件之外没人引用」的导出直接判失败，
  防止这批代码再悄悄长回来。 an envelope budget
  is always the clamped timeout and the fixed byte ceiling, a spilled receipt keeps a bounded preview
  and counts what it dropped, batch overlap advice is irreflexive and symmetric and names both
  operands, the path algebra stays reflexive/antisymmetric/non-escaping, and the gate log never
  writes a line it cannot read back. Writing them found one more defect: two policies that differed
  only in the order of their extra writable roots compared as different authorities.
- 本地改动：又五个面从例子式测试升级为随机序列性质——信封预算恒为「夹紧后的超时 + 固定字节上限」、
  spill 收据预览有界且如实计数、批量重叠建议非自反且对称并点名两个操作数、路径代数自反/反对称/不逃逸、
  交付门日志不写读不回来的行。写这些性质时又抓到一个缺陷：两组只差「附加可写根顺序」的策略被当成不同权限。
  tested with generated sequences: a fallback reason is always a machine code (an omitted reason
  used to be recorded as the literal string "undefined"), the capability cache keeps entries in
  insertion order (two answers written inside one millisecond could evict the one just written), and
  a channel nobody probed is not written down as "no" (the writer defaulted the shell channel to
  false, re-creating on the write side the bug the reader side was fixed for).
- 本地改动：三条只靠运气才成立的不变量改成由代码保证，并用随机序列验证：回落原因一定是机器码（漏传时以前
  会写成字面量 "undefined"）；能力缓存按写入顺序保留（同一毫秒写的两条以前会挤掉刚写的那条）；没探测过的
  通道不再被写成「没有」（写入口曾把命令通道默认成 false，等于在读侧修好之后又从写侧把同一个坑挖回来）。
- `dsh-ops resident watch` follows the resident snapshot instead of summarising it once: a line
  per change with the delta in brackets, a heartbeat when nothing moves, `--interval` for the
  cadence. It rereads one file per tick and writes nothing, so it can run beside a working host.
- 本地改动：新增 `dsh-ops resident watch`，持续跟踪常驻快照：有变化才打一行、变化量放括号里，长时间
  不动打心跳，`--interval` 控制节奏。每拍只读一个文件、不写任何东西，宿主干活时也能跑。
- `dsh-ops doctor` reads every runtime artefact once — the payload receipt, the capability
  cache, the resident health snapshot, the cache and disk inventories, the publication ledger and
  the delivery-gate verdicts — prints one line per check, and names the command that fixes what is
  not ok. A failing check exits 1 so a script can gate on it; warnings exit 0. Nothing is written,
  deleted or spawned, so it is safe while the host is working. `--quick` drops the two inventory
  walks (cache, disk) and keeps the five single-file checks — about 0.3 s instead of 3 s — which is
  the scope a delivery gate can run every turn.
- 本地改动：新增 `dsh-ops doctor`，一次读完全部运行时产物——载荷收据、能力缓存、常驻健康快照、缓存与
  磁盘清单、发布台账、交付门判决——每项一行，并点名修复命令。出现失败退出 1，可当脚本门槛；只是警告
  照常退出 0。不写、不删、不起进程，宿主干活时也能跑。`--quick` 去掉缓存与磁盘两次盘点，只留五个
  各读一个文件的检查：约 0.3 秒而不是 3 秒，交付门每回合都跑得起。
- The worker pool's own counters now have a reader. `spawns`, `deaths`, `timeouts` and
  `restarts` were kept inside `lib/execution/resident.js` and read by nobody, so a channel that
  rebuilt its worker every few calls looked exactly like a healthy one in `dsh-ops resident`. They
  are merged into `~/.dsh/dsh-ops/resident-health.json` next to the pool width and printed on a
  continuation line under each channel. A worker that disappears between calls counts as a death
  too, not as an unexplained extra spawn: the exit is counted once, where the process is lost.
  Cancelled frames are reported as `aborts`; a tool-level timeout lands there rather than in
  `timeouts`, because the caller cancels before the frame budget expires. The counters are folded
  into the channel total when a pool is discarded, so the restart that follows still reports `restarts 1`
  instead of starting from zero.
- 本地改动：worker 池自带的计数终于有人看。`spawns`、`deaths`、`timeouts`、`restarts` 一直
  存在 `lib/execution/resident.js` 里、全进程没有读者，于是「每隔几次调用就重建 worker」的通道在
  `dsh-ops resident` 里和健康通道长得一样。现在它们与池宽一起写进
  `~/.dsh/dsh-ops/resident-health.json`，并在每个通道下面多打一行。两次调用之间被杀掉的 worker
  也算一次死亡，不再表现为「多出来的一次启动」——进程丢失处记一次，帧里不再重复记。被取消的帧记进
  `aborts`：工具层超时会先取消，所以它落在这里而不是 `timeouts`。池子被丢弃（撞重启上限、或帧写不出去）时
  先把计数并进通道总数，于是紧随其后的重建报出 `restarts 1`，而不是从零开始。
- A burst is now a number instead of a guess. `dsh-ops resident` (and the snapshot it reads) says
  how many worker instances a channel holds right now, the widest the pool ever grew in this host
  process, and how many calls found the cap reached; the counters are written with the frames'
  five-second window. A real payload test runs a three-second command and a second command through
  the packaged Windows worker, so the burst path is pinned against the shipped binary rather than a
  node stand-in.
- 本地改动：突发扩容变成数字，不再是猜测。`dsh-ops resident`（及其读取的快照）会给出该通道当前有几个
  worker 实例、本宿主进程里池子最宽到过几个、有多少次调用撞到上限；这些计数与帧共用五秒一次的写盘窗口。
  另有一条真实载荷测试：用打包的 Windows worker 跑一条三秒命令与另一条命令，把突发路径钉在出厂二进制上，
  而不是 node 桩子。
- A second shell command no longer waits for the first. The resident client serialized every frame on a
  single process, so a background job (measured: `sleep 12`) held an unrelated `echo` for the whole twelve
  seconds. It now starts an extra worker instance on demand (file channel two, shell channel three) and
  reports `busy` when the cap is reached, which sends that call down the host one-shot path instead of
  queueing; an extra instance leaves after a quiet minute.
- 本地改动：第二条 shell 命令不再排队等第一条。常驻客户端原来把所有帧串行在同一个进程上，实测一个后台
  `sleep 12` 会让无关的 `echo` 等满 12 秒；现在按需再开一个 worker 实例（文件通道 2 个、shell 通道 3 个），
  达到上限时回 `busy` 让调用方走宿主一次性路径而不是排队，多开的实例空闲一分钟后退出。
- The Windows worker can be rebuilt from the checkout again. `scripts/build-native-worker.sh` finds
  the newest MSVC and SDK library version under `E:/VS/BuildTools` and `E:/VS/sdk-libs` (both
  overridable with `DSH_OPS_MSVC_ROOT` / `DSH_OPS_SDK_LIBS`), links with the MSVC linker, and prints
  the resulting size and SHA-256. It probes for a writable temp directory first, because under the
  file sandbox the linker dies with `LNK1104` against `%TEMP%`. The recipe, the verification
  commands and the fact that the build is not bit-reproducible all live in
  `docs/resident-worker.md`, which also says what to update after replacing the payload:
  `runtime/win32-x64/provenance.json` and a host restart, since the resident worker is keyed by
  binary hash.
- 本地改动：Windows 端的 worker 重新可以从本检出构建。`scripts/build-native-worker.sh` 会在
  `E:/VS/BuildTools` 与 `E:/VS/sdk-libs` 下自动挑选最新的 MSVC 与 SDK 库版本（可用
  `DSH_OPS_MSVC_ROOT` / `DSH_OPS_SDK_LIBS` 覆盖），用 MSVC 链接器链接，并打印产物体积与 SHA-256。
  脚本会先探测可写的临时目录——在文件沙箱下链接器对 `%TEMP%` 会报 `LNK1104`。完整配方、验证命令，
  以及「构建不是逐位可复现」这一点都写进了 `docs/resident-worker.md`，其中也写明替换载荷后要更新
  `runtime/win32-x64/provenance.json` 并重启宿主（常驻 worker 按二进制哈希做键）。
- The payload test stopped pretending the build is reproducible. `resident-real-binary` compared the
  shipped binary to `native/target/release` byte for byte, which can only pass when the payload was
  copied over the build - an honest rebuild of identical sources gives the same size and a
  different hash. It now asserts what actually matters: `provenance.json` names the bytes in the
  tree, and the shipped payload advertises the same capabilities as the local build (`serve`,
  `protocol: 1`, `bash`). A bogus receipt hash, a reverted pre-frame payload, and a no-`serve`
  binary with a matching receipt each fail it.
- 本地改动：载荷测试不再假装构建可复现。`resident-real-binary` 以前把出厂二进制与
  `native/target/release` 逐字节比较，这种断言只有在「把构建产物复制到载荷位置」时才成立——同样的源码老实重建一次，
  体积一样、哈希不同。现在断言真正要紧的两件事：`provenance.json` 描述的就是树里那份字节，出厂载荷与本地构建
  宣称相同的能力（`serve`、`protocol: 1`、`bash`）。伪造回执哈希、换回 pre-frame 载荷、
  以及「回执正确但没有 `serve`」三种情况都会让它失败。
- The pending-cleanup ledger can now empty itself. Eighteen records had accumulated in
  `%TEMP%\dsh-ops-cleanup-registry` and no command could clear them: the sweep only walks directories
  named `dsh-ops-results-<64 hex>`, the old settlement step only dropped a record whose root was
  fully gone, and ten records named a `dsh-XXXXXX` temp directory that an older build had registered
  as a cache root, so those roots were neither scanned nor judged dead. `pendingRecordState` now
  classifies a record as `gone`, `empty`, `owe`, `live`, `foreign` or `unreadable`: gone and empty
  owe nothing and are settled on the next pass, `foreign` names a directory this sweep can never own
  and is counted on its own `legacy` line, and `forgetLegacyCleanupRoots` (plus
  `dsh-ops result-cache forget-legacy --yes`) drops those records after a day without touching a
  single file. `completeCleanupRoot` now returns whether the record is really gone, because a
  read-only or sandboxed shell turned every refused delete into a silent success - the first run of
  this fix claimed `settled: 7` while all eighteen records stayed. A refused delete is reported as
  an error and never counted, so `pending` cannot read lower than the ledger is.
- 本地改动：pending 账本现在能自己清空。`%TEMP%\dsh-ops-cleanup-registry` 里积了 18 条记录，任何命令都清不掉：清扫只走名为
  `dsh-ops-results-<64 hex>` 的目录，旧的结算步骤只丢「根彻底不存在」的记录，而其中 10 条记的根是旧版构建当成缓存根登记的
  `dsh-XXXXXX` 临时目录，于是这些根既不进扫描也不被判死。`pendingRecordState` 现在把记录分成
  `gone`、`empty`、`owe`、`live`、`foreign`、`unreadable`：gone 与 empty 不再欠任何清理，下一轮直接结算；`foreign` 记的是
  这份清扫永远无权处置的目录，单独计入 `legacy` 一行；`forgetLegacyCleanupRoots`（及
  `dsh-ops result-cache forget-legacy --yes`）在满一天后丢弃这些记录，磁盘上一个文件都不动。
  `completeCleanupRoot` 现在返回记录是否真的没了，因为只读或受限 shell 会把每一次拒绝删除都变成静默成功——这个修复第一次
  跑起来时就报了 `settled: 7`，而 18 条记录一条没少。拒绝删除现在按错误报告、永不计入已结算，`pending` 不会比账本真实数字更低。
- The browser bundle is generated again, and the page can finally read a preset envelope. `lib/client.js` was a frozen artifact: three client modules import `../local/profile.js`, nothing in this checkout could rebake it, and `npm run check:client` therefore pinned the gap instead of closing it. `bin/build-client.mjs` transpiles the twelve client modules from the sources, wraps them in the `window.__ModuleLoader__` map the host expects, and validates that the rendered text parses before writing it; `npm run build:client` writes the file and `--check` compares. Regenerating settled the older envelope question on the page side as well: `presetBody` merges a preset saved under `options:` with its sibling keys, siblings winning, so a configured preset shows its real switches instead of defaults and toggling one switch keeps the nested keys it did not touch. `bin/client-baseline.json` is now empty by design, `check:client` compares structure and reports the bundle up to date, and five tests in `test/local/build-client.test.mjs` pin the packer (a missing closing brace and a skipped parse check each fail one; dropping the envelope merge fails three in `client-seam`).
- 本地改动：浏览器 bundle 重新变成生成物，设置页也终于能读到 preset 信封。`lib/client.js` 原本是冻结的产物：三个客户端模块 import `../local/profile.js`，这个检出里没有任何东西能重烘，于是 `npm run check:client` 只能把差距钉住而不是补上。`bin/build-client.mjs` 从源码转译十二个客户端模块、包进宿主期望的 `window.__ModuleLoader__` 映射，并在写盘前校验文本可解析；`npm run build:client` 写文件，`--check` 只比对。重烘顺带把信封这件事在页面侧收口：`presetBody` 会把存在 `options:` 下的 preset 与同级键合并、同级优先，所以配置过的 preset 显示真实开关而不是默认值，改一个开关也不会丢掉它没动的嵌套键。`bin/client-baseline.json` 现在刻意留空，`check:client` 改成比对结构并报 bundle 最新；`test/local/build-client.test.mjs` 五条钉住打包器（少一个闭合大括号、跳过解析校验各挂一条；去掉信封合并会让 `client-seam` 挂三条）。
- The silence rule has its own page, and the fork says out loud that it is Windows-only. `docs/code-hygiene.md` records what `npm run check:catches` enforces, which blocks it caught, how the allowlist works, and - measured rather than assumed - why a one-argument `.then(` is out of scope: 35 `.then(` calls, 28 single-argument, 15 already chained into `.catch`/`.finally`, the other 13 assigned or returned to a caller that awaits them, and no `unhandledRejection` handlers anywhere, so the shape cannot tell a propagated rejection from a lost one. `docs/resident-worker.md` now states that this checkout targets Windows: the frame protocol, the `bash` component and the idle window are built and pinned there, and the other three payloads stay upstream prebuilt and one-shot by decision rather than as pending work.
- 本地改动：静默规则有了自己的一页，fork 也把「只面向 Windows」写明白了。`docs/code-hygiene.md` 记下 `npm run check:catches` 守的是什么、它抓到过哪些块、allowlist 怎么用，以及（实测而非假设）为什么单参数 `.then(` 不在范围内：全仓 35 处 `.then(`、28 处单参数、其中 15 处已接 `.catch`/`.finally`，剩下 13 处都赋值或返回给 await 它的调用方，也没有任何 `unhandledRejection` 处理器——这种形状分不清「会传给调用方」与「已经丢了」。`docs/resident-worker.md` 现在明确本检出面向 Windows：帧协议、`bash` 组件与空闲回收都在那里构建与钉住，另外三个载荷仍是上游预编译并走一次性，这是决定而不是待办。
- The idle reclaim is now observed instead of assumed. The resident process leaves after thirty minutes
  without a frame, and nothing in the suite could see it: the window is half an hour and only the constant was ever
  checked. `test/local/resident-idle-reclaim.test.mjs` drives the packaged worker through the real client with a
  two-second window, asserts the process is alive right after its frame, then gone with `idleCloses` at one and no
  replacement spawn. Measured by hand against the real payload first: alive at +300 ms, gone by +1200 ms with
  `idleCloses` 1. Removing `retire(child)` from `armIdle` leaves the process running and fails the test.
- 本地改动：空闲回收现在是被观察过的，而不是被假设的。常驻进程在最后一帧之后三十分钟离开，而测试套件里没有任何东西
  能看见这件事——窗口是半小时，之前只核过那个常量。`test/local/resident-idle-reclaim.test.mjs` 用两秒窗口驱动随包载荷
  走真实客户端：断言出帧之后进程还活着，随后消失且 `idleCloses` 为 1、没有另起新进程。先用真实载荷手工量过：+300 毫秒
  还活着，+1200 毫秒已退出、`idleCloses` 为 1。把 `armIdle` 里的 `retire(child)` 去掉，进程不退出，测试就红。
- A catch that says nothing now fails a check. `catch {}` and `.catch(() => {})` with neither a statement nor a note hide a failure nobody decided to hide, and this fork produced several: a host method called detached, a `setTimeout` delay past the 32-bit range, a cache field read as "no" because it had never been written, a prompt section that threw on mount. Each one worked, silently, for days. `bin/check-silent-catches.mjs` walks `lib` and `bin`, pairs braces instead of matching lines (so a `}).catch(() => {` is a block, not a row), covers the promise form, and exits 1 when a new unannotated block appears or when a pin names a catch that no longer occurs. All 82 silent catches in the tree carry a note - nine of them added here as comments only - so `bin/silent-catch-allowlist.json` is empty and stays as the escape hatch for a silence that genuinely cannot be explained at the call site. `npm run check:catches`; eight tests in `test/local/silent-catch-audit.test.mjs`, and stripping one note or pinning a catch that no longer exists each fails one.
- 本地改动：一声不响的 catch 现在会被检查拦下。既无语句也无注释的 `catch {}` 与 `.catch(() => {})`，藏起来的是没人主动决定要藏的错误——这个 fork 就出过好几起：宿主方法被脱实例调用、`setTimeout` 延时超出 32 位、缓存里没写过的字段被读成「否」、提示词段落挂载时抛错。它们都「照常工作」，只是静默了好几天。`bin/check-silent-catches.mjs` 扫 `lib` 与 `bin`，用花括号配对而不是按行匹配（所以 `}).catch(() => {` 算一个块而不是一行），覆盖 promise 形式；出现新的无注释块、或 allowlist 钉住的 catch 已经不存在，都以 exit 1 结束。全树 82 处静默 catch 现在都带着注释——其中 9 处是这次补的、纯注释零行为改动——因此 `bin/silent-catch-allowlist.json` 是空的，只作为「确实无法在调用处解释」的出口留着。`npm run check:catches`；`test/local/silent-catch-audit.test.mjs` 8 条，抹掉一处注释或钉一个已不存在的 catch，各挂一条。

- The spawn trace is bounded. A marker file left armed for a day produced 519 lines measuring a decision that was already settled, and nothing in the file said when to stop. `lib/execution/spawn-trace.js` now renames the trace to `<file>.1` once it reaches 512 KB (replacing the previous generation) and keeps appending to a fresh file, so long-lived markers stay readable instead of becoming archaeology. Three tests in `test/local/spawn-trace.test.mjs`; removing the rotation call turns one of them red.
- 本地改动：spawn 轨道有了上限。一个忘了一天的标记文件攒下 519 行、量的是早已定案的判断，文件里也没有任何地方说该停。`lib/execution/spawn-trace.js` 现在到 512 KB 就把轨道改名为 `<file>.1`（替换上一代）再写新文件，长期挂着的标记不会变成考古现场。`test/local/spawn-trace.test.mjs` 新增三条，去掉轮转调用会红一条。
- A call that fell back from the resident worker now says so. Every bypass records a machine code — `disabled`, `config-off`, `probe-failed`, `capability-off`, `restart-limit`, `frame-error`, `interpreter-broken`, `busy`, `interpreter-crash` — into `~/.dsh/dsh-ops/resident-health.json` (`DSH_OPS_RESIDENT_HEALTH` names another file or `off`), and the bash result carries `resident: { path: 'one-shot', reason }` whenever the fast path was available but declined, so the model sees the slow path instead of a call that merely looks slow. `dsh-ops resident [status] [--json]` prints the same snapshot; test processes never write it. A fallback is written the moment it happens, a served frame at most every five seconds (`PERSIST.frameMs`), so the counters stay live without a file write per call. Three degradations in two days had been silent: a cache entry read as `false`, a `setTimeout` overflow, and a host method called detached. `lib/execution/resident-health.js`, `lib/execution/resident-client.js`, `lib/shells/resident-bash.js`, `lib/shells/execution.js`, `lib/cli/resident.js`; ten tests in `test/local/resident-health.test.mjs` and `test/local/resident-fallback-visible.test.mjs`, and each of the three wirings fails a test when removed.
- 本地改动：从常驻通道退回一次性进程的调用现在会说出来。每种退回都记一个机器码——`disabled`、`config-off`、`probe-failed`、`capability-off`、`restart-limit`、`frame-error`、`interpreter-broken`、`busy`、`interpreter-crash`——写进 `~/.dsh/dsh-ops/resident-health.json`（`DSH_OPS_RESIDENT_HEALTH` 可指定别的文件或 `off`）；bash 结果在「快路径本可用却被拒」时带 `resident: { path: 'one-shot', reason }`，模型看到的是慢路径而不是一次看起来只是慢的调用。`dsh-ops resident [status] [--json]` 打印同一份快照；测试进程从不写它。降级当场写盘，正常帧最多每五秒写一次（`PERSIST.frameMs`），计数器保持新鲜而不会变成每次调用一次写盘。两天里三次降级都是静默的：缓存条目被读成 `false`、`setTimeout` 溢出、宿主方法被脱实例调用。`lib/execution/resident-health.js`、`lib/execution/resident-client.js`、`lib/shells/resident-bash.js`、`lib/shells/execution.js`、`lib/cli/resident.js`；`test/local/resident-health.test.mjs` 与 `test/local/resident-fallback-visible.test.mjs` 共十条，三处接线任一拆掉都会有测试红。
- A frame with no deadline is no longer watched by a timer. The client guard added `graceMs` to the frame budget, and a no-deadline frame carries the protocol maximum, so the delay handed to `setTimeout` became 2^31-1+1000: a delay past the signed 32-bit range wraps, and Node fires it after one millisecond. Measured in the host: once the resident shell path was live, every command without a configured timeout returned `TIMEOUT` with empty output while the command had never started (`spawn-trace.jsonl` got no new line, the worker answered the same frame by hand in 163 ms). A budget of zero or less now arms no timer at all — cancellation still retires the process and the frame still reports interrupted — and a bounded budget is clamped to the 32-bit maximum. `lib/execution/resident.js`; four tests in `test/local/resident-no-deadline.test.mjs`, the first two of which fail when the clamp is removed.
- 本地改动：没有 deadline 的帧不再装计时器。客户端守卫把 `graceMs` 加到帧预算上，而「无 deadline」的帧带的是协议上限，于是交给 `setTimeout` 的延时成了 2^31-1+1000——超过有符号 32 位范围的延时会被绕回，Node 按 1 毫秒立刻触发。宿主实测：常驻 shell 通道上线后，每条没配超时的命令都返回空的 `TIMEOUT`，命令根本没跑（`spawn-trace.jsonl` 没有新行，手工把同一帧喂给 worker 163 毫秒就答了）。现在预算为 0 或负数时完全不装计时器——取消仍靠 signal 退进程、该帧仍报 interrupted——有界预算则夹到 32 位上限。`lib/execution/resident.js`；`test/local/resident-no-deadline.test.mjs` 四条，去掉夹取后前两条会红。
- The capability cache now records a verdict per channel, and a field it never wrote is "unknown" rather than "no". Measured in the host: an entry written by the previous plugin version for the same payload contained only `serve`, so after the upgrade every shell call read it as "this worker cannot run commands" and stayed one-shot — the entry is keyed by the binary and never expires, so the path was disabled for good. A missing field is now re-probed once and the answer written back; an explicit `false` stays a no, so a binary that really cannot run commands is still asked exactly once. `lib/execution/capability-cache.js` (`capabilityVerdict`), `lib/execution/resident-client.js`; four tests in `test/local/capability-cache.test.mjs`, including the stale-entry case.
- 本地改动：能力缓存现在按通道分别记录结论，没写过的字段是「未知」而不是「否」。实测：上一个插件版本为同一份载荷写下的条目里只有 `serve`，于是升级后每条 shell 调用都把它读成「这个 worker 不能跑命令」，一直走一次性——条目按二进制哈希存、永不过期，这条路径就被永久关掉了。现在缺字段会重探一次并把答案写回；显式 `false` 仍然是「否」，真不能跑命令的载荷依旧只问一次。`lib/execution/capability-cache.js`（`capabilityVerdict`）、`lib/execution/resident-client.js`；`test/local/capability-cache.test.mjs` 四条，含陈旧条目这条。
- Shell commands can now run inside the resident worker. A `bash -c true` call measured 436 ms in this host, and about 345 ms of it was the host starting a fresh runner process, not the command; the worker that already serves file calls now also serves `component: "bash"` frames, so a command pays one interpreter start instead of a runner start. `native/src/bash.rs` spawns exactly the argv the host would have spawned (absolute program, `cwd`, explicit env, per-stream caps and spill files), keeps its deadline per frame, and never shares a shell between calls — no cwd, export or function survives. The path is enabled only under `danger-full-access` (a confined argv is rewritten by the host sandbox, so handing it to the worker would change what runs), is gated on a `bash` capability the probe must report, and a worker that cannot start the interpreter (measured: cygwin `NtCreateDirectoryObject(...): 0xC0000022` when the worker itself runs inside the ops sandbox job) retires itself for that binary and falls back to the host one-shot spawn, traced as `resident-unsupported`. `lib/shells/resident-bash.js`, `lib/execution/resident.js` (`cancelled` is now distinct from `timedOut`); eleven tests across `test/local/resident-bash-fallback.test.mjs` and the existing resident suites.
- 本地改动：shell 命令现在可以跑在常驻 worker 里。本机实测 `bash -c true` 一次 436 ms，其中约 345 ms 是宿主为每次调用新起一个 runner 进程，而不是命令本身；已经在服务文件调用的那个 worker 现在也接 `component: "bash"` 帧，于是每条命令只付一次解释器启动，而不是一次 runner 启动。`native/src/bash.rs` 起的就是宿主原本会起的那条 argv（绝对程序、`cwd`、显式环境、逐流上限与 spill 文件），期限按帧计，且调用之间不共享 shell——cwd、export、函数都不留。该路径只在 `danger-full-access` 下启用（受限模式的 argv 会被宿主沙箱改写，交给 worker 就跑成别的东西），并需要探测结果里带 `bash` 能力；如果 worker 起不动解释器（实测：worker 自己跑在 ops 沙箱 job 里时 cygwin 报 `NtCreateDirectoryObject(...): 0xC0000022`），就按二进制记下来并退回宿主一次性 spawn，同时在 `spawn-trace` 里记一条 `resident-unsupported`。`lib/shells/resident-bash.js`、`lib/execution/resident.js`（`cancelled` 与 `timedOut` 现在分得清）；`test/local/resident-bash-fallback.test.mjs` 与既有的常驻测试共 11 条。
- The win32 payload was rebuilt for the bash component: `runtime/win32-x64/dsh-ops-worker.exe` is now 4,402,176 bytes, sha256 `a5255d6d…f23f`, still the local `cargo build --release` toolchain recorded in `provenance.json`. A payload without the `bash` capability keeps serving file frames and lets shell calls take the host path.
- 本地改动：为 bash 组件重编了 win32 载荷：`runtime/win32-x64/dsh-ops-worker.exe` 现在 4,402,176 字节，sha256 `a5255d6d…f23f`，仍是 `provenance.json` 里记录的本机 `cargo build --release` 工具链。不带 `bash` 能力的载荷照常服务文件帧，shell 调用自动走宿主那条路。
- A saved legacy `file` row now says what it mounts. The row predates the merged bundle and starts only `inspect_local_file`, `glob` and `grep`; discovery, PTC and the remaining file tools belong to the merged row, and the shipped bundle retires the saved row outright. Under the `DSH_OPS_LEGACY_ROWS=1` verification escape hatch the smaller toolset is now announced in the log instead of looking like a broken mount (`lib/components/file/index.js` `legacyFileNotice`). Four tests in `test/local/legacy-file-row.test.mjs`: the resident set is exactly those three names, the notice appears only under the escape hatch, a row mounted against the merged bundle logs the refusal and stops, and the escape hatch reaches the mount instead. Dropping the notice or ungating it each fails one.
- 本地改动：保存下来的旧 `file` 行现在会说明自己挂了什么。该行早于合并包，只起 `inspect_local_file`、`glob`、`grep` 三个工具；发现（discovery）、PTC 与其余文件工具属于合并行，而随包发布的合并包会直接退役这个旧行。在 `DSH_OPS_LEGACY_ROWS=1` 验证开关下，这套较小的工具集合现在会写进日志，而不是看起来像挂载坏了（`lib/components/file/index.js` 的 `legacyFileNotice`）。`test/local/legacy-file-row.test.mjs` 4 条：常驻集合正是这三个名字、提示只在开关下出现、对着合并包挂载会记录拒绝并停下、开关打开时确实走到挂载而不是被拒绝。去掉提示或不加开关判断，各挂一条。
- The capability probe verdict is now cached across restarts. It answers a property of the worker binary, yet it lived only in host memory, so the first file call after every restart paid a ~450 ms probe spawn: 923 ms measured against 28–63 ms warm frames. The verdict is recorded in `<DSH_HOME>/dsh-ops/capabilities.json` keyed by the binary's SHA-256 (3.2 ms to hash the 4.2 MB payload), a replaced binary gets a new key and is probed again, a damaged cache is an empty cache, and `DSH_OPS_CAPABILITY_CACHE=off` disables the record. `lib/execution/capability-cache.js`; seven tests in `test/local/capability-cache.test.mjs`, and never reading, never writing, keying by path, or caching only positive answers each fail at least one.
- 本地改动：能力探测的结论现在跨重启保存。它回答的是 worker 二进制本身的性质，却只存在宿主内存里，于是每次重启后的第一次文件调用都要再付一次约 450 ms 的探测——实测首次 923 ms，热态帧只要 28–63 ms。现在结论写进 `<DSH_HOME>/dsh-ops/capabilities.json`，键是二进制的 SHA-256（给 4.2 MB 载荷算一次哈希约 3.2 ms）；换掉二进制就换键、重新探测；缓存损坏按空缓存处理；`DSH_OPS_CAPABILITY_CACHE=off` 关闭这份记录。`lib/execution/capability-cache.js`；`test/local/capability-cache.test.mjs` 7 条——不读、不写、改用路径做键、只缓存正面结论，四种改法各挂至少一条。
- The win32 worker payload is now built here. `runtime/win32-x64/dsh-ops-worker.exe` was the upstream `0.5.7` prebuilt, which reads stdin to EOF and therefore cannot hold a frame stream: the resident wiring fell back to one process per call on every target. It is now the locally built `0.5.4` worker (4,248,576 bytes, sha256 `9d0976fe…4a16`, rustc 1.96.0 with MSVC 14.44.35207 and Windows SDK 10.0.26100 libs), and `provenance.json` records that build instead of the upstream acceptance. linux-x64 and both darwin targets still carry the upstream prebuilt and stay one-shot — the capability probe answers without `serve` there, so the wiring is inert rather than wrong. `test/local/resident-real-binary.test.mjs` now pins that the payload and the local build are byte-identical; reverting the payload or appending a byte each fails one test.
- 本地改动：win32 的 worker 载荷改成本机构建。`runtime/win32-x64/dsh-ops-worker.exe` 原本是上游 `0.5.7` 预编译，stdin 读到 EOF 才回话，因此拿不住帧流——常驻接线在每个目标上都退回「每次起一个进程」。现在换成本机构建的 `0.5.4` worker（4,248,576 字节，sha256 `9d0976fe…4a16`，rustc 1.96.0 + MSVC 14.44.35207 + Windows SDK 10.0.26100 libs），`provenance.json` 记的是这次构建而不是上游接受项。linux-x64 与两个 darwin 目标仍是上游预编译，继续走一次性——能力探测在那里得到不带 `serve` 的回答，所以接线是沉默而不是出错。`test/local/resident-real-binary.test.mjs` 现在钉住「载荷与本地构建逐字节一致」：把载荷换回旧版或改动一个字节，各挂一条。
- `ops_batch` now names the operand behind its overlap refusal. The native preflight rejects a batch whose
  operands repeat (`copy a.txt b.txt` then `move b.txt c.txt`) or touch a protected path, and reports one fixed
  sentence for every case: `Protected, overlapping, cyclic or dependent batch paths`. The host already holds the
  request, so `lib/execution/batch-advice.js` walks it with the worker's own rule (case-insensitive, equal or
  nested) and appends the collision — `"b.txt" in operation 2 (move b.txt -> c.txt) was already used by
  operation 1 (copy a.txt -> b.txt). Split the dependent operations into separate batches.` Any other failure,
  including a `PATH_RESTRICTED` refusal with a different sentence, passes through untouched; the store, the
  audit trail and the worker are unchanged. Nine tests in `test/local/batch-overlap-advice.test.mjs`; removing
  the sentence guard or the walk each fails one.
- 本地改动：`ops_batch` 的「路径重叠」拒绝现在会点名是哪一条。原生前置检查拒绝同一批里重复引用的操作数
  （`copy a.txt b.txt` 再 `move b.txt c.txt`）或碰到受保护路径，所有情况只回同一句
  `Protected, overlapping, cyclic or dependent batch paths`。宿主手里本来就有这份请求，于是
  `lib/execution/batch-advice.js` 按 worker 同一套规则（大小写不敏感、相等或互为祖先）走一遍，把碰撞补在
  后面并提示拆批。其它失败，包括句式不同的 `PATH_RESTRICTED`，一律原样透传；存储、审计、worker 都没动。
  `test/local/batch-overlap-advice.test.mjs` 9 条；去掉句式守卫或去掉遍历，各挂一条。

- The native worker gained a resident mode. `--serve` reads one JSON envelope per line and answers one
  line per frame, echoing `requestId`, while the one-shot mode keeps its stdin-to-EOF contract. Each
  frame's own budget is enforced by a watchdog that writes one `TIMEOUT` frame and exits `124`: dispatch is not
  thread-cancellable, so the process is discarded instead of pretending the call stopped. `lib/execution/resident.js`
  keeps one process and serializes frames on it — ten `stat` frames took 109 ms (first 57 ms) against 564 ms
  for ten processes; a silent worker reports as interrupted, a death travels with its exit code, and neither
  is ever a completion. `docs/resident-worker.md`; six tests in `test/local/resident-worker.test.mjs`, nine in the
  protocol crate. The delivered `runtime/` binaries and the `files.js` wiring are deliberately not part of this
  change.
- 本地改动：原生 worker 增加常驻模式。`--serve` 一行收一个信封、一行回一帧并回显 `requestId`，一次性模式
  仍是 stdin 读到 EOF 的老契约。每帧的预算由看门狗执行：超时就写一帧 `TIMEOUT` 再以 `124` 退出——dispatch
  不是线程可取消的，宁可丢掉这个进程，也不假装调用停了。`lib/execution/resident.js` 复用一个进程、串行发帧，
  10 帧 `stat` 109 ms（首帧 57 ms 是进程启动）对 10 个一次性进程 564 ms；进程沉默按中断报，进程死亡带退出码
  一起报，都不会报成完成。文档 `docs/resident-worker.md`，`test/local/resident-worker.test.mjs` 6 条，协议 crate 9 条。
  `runtime/` 二进制与 `files.js` 接线刻意不在本次改动里。
- The worker can now run resident: `files` and `jobs` send frames to one long-lived `--serve` process when the binary advertises `{"serve":true}` through `--capabilities` (probe cached per binary, thirty-minute idle reclaim, `residentWorker: "off"` restores a process per call, five consecutive frame failures fall back automatically). In-host one-shot calls measured 470–560 ms; resident frames reuse the process instead of paying that start-up per call.
- 本地改动：原生 worker 支持常驻——`files` 与 `jobs` 在 `--capabilities` 自述 `{"serve":true}` 之后复用同一个 `--serve` 进程（每个二进制只探测一次、空闲三十分钟回收、`residentWorker: "off"` 退回每次起进程、连续五帧失败自动回退）。宿主内一次性调用实测 470–560 ms，常驻后不必每次再付这笔启动开销。
- The `SHELL_OFFICIAL_NAMES` re-export is gone from `lib/presets/defaults.js` and
  `lib/presets/defaults.d.ts`. Upstream retired it in `7312f9e8`; here it survived as a pass-through that
  nothing imported — the one real consumer, `lib/consumer/replacements.js:3`, takes it from
  `../capabilities/profiles.js` directly. `lib/modes/plan.js` carried it one hop further through `export *`,
  and nothing imported it from there either. No behaviour change; the suite and the release check are unchanged.
- 本地改动：停掉 `SHELL_OFFICIAL_NAMES` 的死转出——`lib/presets/defaults.js` 与 `lib/presets/defaults.d.ts` 里
  那行 `export { NATIVE_RESIDENT_RAW, SHELL_OFFICIAL_NAMES } from '../capabilities/profiles.js'` 只剩
  `NATIVE_RESIDENT_RAW`。上游在 `7312f9e8` 就删了它；本地这条没有任何导入者，唯一真用它的
  `lib/consumer/replacements.js:3` 直接从 `../capabilities/profiles.js` 取；`lib/modes/plan.js` 的 `export *`
  少带一个名字，也没有任何地方从那里取。行为不变。
- `node --test` on this checkout no longer appends to the operator's own ledgers.
  `test/local/tui-panel-lookup.test.mjs` exercised a declined panel registration and
  `test/local/session-cleanup-concurrency.test.mjs` a failed result purge; both wrote the failure to
  `<DSH_HOME>/dsh-ops/publication/publication.jsonl`, and `test/local/executor-failure-detail.test.mjs` wrote two
  probe rows to `usage.jsonl`. A full suite run therefore left `tui:panel declined` and `kernel:result
  cleanup-failed` lines in the ledger an operator reads: of 253 error rows, 145 were dated today. Each of the three
  files now points its sink at a temporary directory before the module that binds it is imported — the publication
  sink is created at `lib/publication/publication-ledger.js:144`, so a static import captures the real path first.
  New `test/local/ledger-in-test-hygiene.test.mjs` reruns the three files under a fresh `DSH_HOME` and requires that
  no `*.jsonl` appears anywhere below it; the child's `NODE_TEST_CONTEXT` is stripped, because a nested runner that
  inherits it exits 0 without running a single test, which would let the guard pass while the leak stayed. Removing
  each of the three redirections in turn makes exactly the matching case fail.
- 本地改动：`node --test` 不再往操作者自己的台账里追加记录。`test/local/tui-panel-lookup.test.mjs` 演练「面板注册
  被拒」、`test/local/session-cleanup-concurrency.test.mjs` 演练「结果清理失败」，两个都把失败写进了
  `<DSH_HOME>/dsh-ops/publication/publication.jsonl`；`test/local/executor-failure-detail.test.mjs` 还往
  `usage.jsonl` 写了 2 行探测记录。于是跑一次全量测试，就会在操作者真正要读的台账里留下 `tui:panel declined`
  与 `kernel:result cleanup-failed`——253 行错误里有 145 行是当天写进去的。现在三个文件都在导入「绑定 sink 的那个
  模块」之前把路径指向临时目录：发布 sink 在 `lib/publication/publication-ledger.js:144` 建好，静态导入会先抓到
  真实路径。新增 `test/local/ledger-in-test-hygiene.test.mjs`，在全新的 `DSH_HOME` 下重跑这三个文件，要求目录下
  不出现任何 `*.jsonl`；子进程要去掉 `NODE_TEST_CONTEXT`，否则嵌套 runner 会以 0 退出却一条测试都不跑，守卫会
  假通过。三个重定向逐个摘掉，对应用例分别报红。
- Two precondition notes for the retired `ops-ptc` preset, in both languages: re-enabling it needs a mount
  diagnosis first. `forceDefault` trusts `registry.register()` alone and would hand every new session a preset
  that registered and then failed to mount; upstream deep-ptc reads `compositionInventory().broken` after
  publishing and treats a row still `waiting for <services>` as pending rather than failed. Also corrected the
  paragraph above, which said the registration was removed: it is still in `lib/index.js`, behind
  `REGISTER_RETIRED_PRESETS = false`. Local fork change in `docs/presets.md`, `docs/预设与默认模式.md` and the
  `lib/presets/ops-ptc/register.js` header. No behaviour change and no new test: the retirement itself is
  already pinned by `test/local/local-profile.test.mjs` and `test/local/retired-catalog-shape.test.mjs`.
- 本地改动：给退役的 `ops-ptc` 预设补两处中英对照的前置条件说明——重新启用前必须先补挂载诊断。`forceDefault`
  只信 `registry.register()` 的返回值，会把「注册成功但挂不上」的预设设成每个新会话的默认；上游 deep-ptc 在
  发布后读 `compositionInventory().broken`，并把仍在等宿主服务的行算 pending 而不是失败。同时更正上文那句
  「注册被移除」：注册代码一直在 `lib/index.js`，只是被 `REGISTER_RETIRED_PRESETS = false` 挡着。落点
  `docs/presets.md`、`docs/预设与默认模式.md` 与 `lib/presets/ops-ptc/register.js` 头注释；不改行为、不新增
  测试（退役本身已由 `test/local/local-profile.test.mjs` 与 `test/local/retired-catalog-shape.test.mjs` 钉住）。
- The delivery gate registers its prompt paragraph through `ctx.inject(['systemPrompt'], ...)` instead of
  reading the service off the row context. In the live host `ctx.systemPrompt` is not attached at mount, so the
  direct call threw and the paragraph never reached the model; the gate itself kept working, which is why the
  miss stayed invisible until verdicts were written to disk (the first row was `unavailable` with
  `reason: "prompt-section"`). A host without `inject` still gets the direct call, a throwing section is
  recorded, and a throwing `inject` falls back instead of unmounting the row. Local fork change in
  `lib/components/delivery-gate/index.js`; tests in `test/local/gate-prompt-section.test.mjs` (6 cases, and
  three mutations - dropping the inject branch, swallowing the record, ignoring the inject result - each
  turn the suite red).
- 本地改动：交付门改用 `ctx.inject(['systemPrompt'], ...)` 注册那段提示词，不再从行上下文直接取服务。真实
  宿主里挂载那一刻 `ctx.systemPrompt` 还没挂上，直接调用会抛错，那段说明从来没进过系统提示词；门本身照常
  工作，所以这个缺失一直看不见，直到判决开始落盘（第一行就是 `unavailable` + `reason: "prompt-section"`）。
  没有 `inject` 的宿主仍走直连；注册抛错会记一行；`inject` 自己抛错则回退到直连，不会把这一行整个卸掉。
  落点 `lib/components/delivery-gate/index.js`；测试 `test/local/gate-prompt-section.test.mjs`（6 条，另有
  三个变异：去掉 inject 分支、吞掉记录、无视 inject 结果，都会让测试变红）。
- The delivery gate now writes every decision to `~/.dsh/dsh-ops/gate/verdicts.jsonl` (`DSH_OPS_GATE_LOG`
  redirects it, `0` disables it, one rotation at 2 MiB). The gate speaks only through the host logger and the
  host persists no logger output, so after a restart nothing on disk proved whether the acceptance script ran.
  Each line names the `verdict` (`pass` / `fail` / `broken` / `skipped` / `unchanged` / `throttled` /
  `cancelled` / `disabled` / `unavailable`) with `session`, `turn`, `digest`, `scope`, `rounds`, `steered` and an
  enumerated `reason`, and only those fields: a hash, short words and counters, never a prompt, tool argument
  or path. `unavailable` is written once per session (`reason: "no-script"` or `"no-workspace"`), so "the gate
  does not apply here" stays distinguishable from "the gate broke". Local fork change in
  `lib/delivery-gate/verdict-log.js` and `lib/components/delivery-gate/index.js`; tests in
  `test/local/gate-verdict-log.test.mjs` (11 cases, plus five mutation probes: a dropped pass record, a
  once-per-session record that repeats, clipping, shape checking and rotation each turn the suite red; the
  default sink is also inert inside `node --test` children and in a `.test.mjs` file run by hand - a hand-run
  suite really did append a `disabled` row while the guard only knew the runner mark - so driving the gate from
  a suite cannot append fake verdicts to the file the user reads back).
- 本地改动：交付门把每个判决都写进 `~/.dsh/dsh-ops/gate/verdicts.jsonl`（`DSH_OPS_GATE_LOG` 给路径就改址、
  `0` 关掉，超过 2 MiB 轮转一次）。门只往宿主 logger 说话，而宿主不落盘日志，所以重启之后磁盘上没有任何
  东西能证明验收脚本跑过。每行写明 `verdict`（`pass` / `fail` / `broken` / `skipped` / `unchanged` /
  `throttled` / `cancelled` / `disabled` / `unavailable`）连同 `session`、`turn`、`digest`、`scope`、
  `rounds`、`steered` 与枚举 `reason`，并且只写这些字段：哈希、短词、计数，提示词、工具参数、路径都不进文件。
  `unavailable` 每会话只写一次（`reason: "no-script"` 或 `"no-workspace"`），这样「这段不适用」和
  「门坏了」能分开。落点 `lib/delivery-gate/verdict-log.js`、`lib/components/delivery-gate/index.js`；测试
  `test/local/gate-verdict-log.test.mjs`（11 条，另有五个变异：删掉 pass 记录、把每会话一次改成每次、
  去掉截断、放宽字段校验、关掉轮转，都会让测试变红；默认 sink 在 `node --test` 子进程里也是惰性的，
  所以测试驱动交付门不会把假判决追加进用户真正会读的那份文件；只认 `node --test` 标记是不够的，手跑的
  `.test.mjs` 曾真的追加过一行 `disabled`，后来把文件名也算作判据）。
- Five documents still quoted the old `engines.dsh` upper bound `<0.2.3-0` after the declared range had been widened to `<0.3.0-0` (`docs/host-integration.md`, `docs/usage.md`, `docs/使用指南.md`, `docs/宿主集成.md`, `FORK-NOTES.md`); all five now quote the range the manifest declares. The floor stays `0.2.2-rc.1`: `test/local/engines-range.test.mjs` pins it deliberately, the development dependencies target it, and a 2026-12-07 comparison against a peer plugin built for `0.2.2-rc.5` found the host contracts this fork uses unchanged from rc.1 through rc.5, so tightening the floor would only refuse hosts it already runs on.
- 五处文档把 `engines.dsh` 的上界还写着旧值 `<0.2.3-0`（实际声明早已放宽到 `<0.3.0-0`）：`docs/host-integration.md`、`docs/usage.md`、`docs/使用指南.md`、`docs/宿主集成.md`、`FORK-NOTES.md`，现在都按 manifest 实际声明写。下界仍是 `0.2.2-rc.1`：`test/local/engines-range.test.mjs` 是刻意钉住的，开发依赖也面向它；2026-12-07 对照一个面向 `0.2.2-rc.5` 的同宿主插件后确认，本 fork 用到的宿主契约从 rc.1 到 rc.5 没有变化，收紧下界只会拒绝掉本来跑得起来的宿主。

- The delivery gate takes the fixes still open from `dsh-flash-presets` 0.3.5: on Windows a `.ps1`
  falls back from `pwsh` to the shipped `powershell.exe` instead of being called a missing interpreter; a
  timeout or cancel kills the script's process tree with `taskkill /T` instead of only the shell, and the
  sweep after a timeout is not repeated; a `bash.exe` on `PATH` outside `System32` and `WindowsApps` is
  accepted when Git Bash is not installed; the in-flight lock is taken before the workspace lookup awaits;
  the re-steer budget is per turn, so a spent budget no longer silences a later turn; a nested subagent
  session (`delegationDepth > 0`) does not run the gate at all; and a failure whose tree has changed since
  is re-verified immediately instead of waiting out `minGapMs`. Two of the seven 0.3.5 changes were
  already here: no `taskkill` after the shell exited, and a script lookup confined to the workspace. Local
  fork change in `lib/delivery-gate/gate.js` and `lib/components/delivery-gate/index.js`; tests in
  `test/local/delivery-gate.test.mjs`, `-hardening`, `-digest` and `-broken`.
- 本地改动：交付门补齐 `dsh-flash-presets` 0.3.5 里还没搬的几处。Windows 上 `.ps1` 先从 `pwsh` 回落到系统
  自带的 `powershell.exe`，不再当成缺解释器；超时或被取消时用 `taskkill /T` 杀整棵进程树（原来只杀 shell），
  超时那条路不再重复扫一遍；没装 Git Bash 时接受 `PATH` 里 `System32`、`WindowsApps` 之外的 `bash.exe`；
  在飞锁提前到工作区查询之前，一次停下不会跑两遍套件；回灌预算按回合算，上一回合用完不再让后面的回合哑着；
  子代理会话（`delegationDepth > 0`）根本不跑门；上次失败且工作树已变时立刻复验，不等 `minGapMs`。
  0.3.5 那七处里有两处本地早就有：shell 退出后不再 `taskkill`、脚本查找被限在工作区内。落点
  `lib/delivery-gate/gate.js`、`lib/components/delivery-gate/index.js`；测试 `test/local/delivery-gate.test.mjs`、
  `-hardening`、`-digest`、`-broken`。
- `FORK-NOTES.md` section 36 credited the quote check (item A3) to deep-ptc. A 2026-12-07 recheck of
  v2.7.8 (1,172,382-byte tarball, 293 files) found no such mechanism, so the record now says the check is
  written here and the attribution is corrected in `README.md`, `README.en.md` and the section itself.
  The resident standing rules, which had no test, now have a contract one:
  `test/local/standing-guidance.test.mjs` pins the section id, order, literal text and the sentences the
  rest of the fork assumes (`// plan:` template, three tiers, the reminder categories).
- 本地改动：`FORK-NOTES.md` 第三十六节把引文核对（A3）记在 deep-ptc 名下，2026-12-07 复查 v2.7.8（tarball
  1,172,382 字节、293 个文件）没有找到对应实现，记录改成「本地自研」，`README.md`、`README.en.md` 与该节
  末尾都加了更正。常驻规则一直没有测试，现在补了契约测试 `test/local/standing-guidance.test.mjs`：钉住
  section id、顺序、原样文本，以及全仓依赖的那几句（`// plan:` 模板、三档时长、三类提醒）。
- The local version now says which checkout this is: `0.6.0-local.1` (was `0.5.4-local.5`). Upstream
  shipped 0.5.5–0.5.7 after our base, and this branch is not their descendant (only selected commits were
  hand-ported), so the number is ours to set: baseline plus our own build count. Which upstream the
  staged binaries came from stays recorded separately in `runtime/*/provenance.json` as
  `upstream_version: "0.5.7"`. Receipt `version` and `accepted_for` moved with the package, so
  `provenanceVerdict` still accepts the staged native worker. 17 occurrences across 12 files.
- 本地版本号改成能说明「这是哪一份」的形式：`0.6.0-local.1`（原 `0.5.4-local.5`）。上游在我们的基线上又发了
  0.5.5–0.5.7，而本分支不是它们的后代（只手工搬了少数提交），所以号由我们自己定：基线加本地构建次数。原生载荷
  来自哪个上游版本，另行记在 `runtime/*/provenance.json` 的 `upstream_version: "0.5.7"`。收据的 `version` 与
  `accepted_for` 随包一起改，`provenanceVerdict` 仍接受已 staged 的 worker。共 12 个文件 17 处。
- Twenty-five leftover `.bak-*` backups are gone from `lib/` (437 KB in tree). They never reached a
  tarball — `lib/.npmignore` excludes `*.bak-*`, and `npm pack --dry-run` lists none of them — so this
  is working-tree hygiene, not a packaging change. `lib/client.js.bak-20261201-settings-draft` is kept
  on purpose: it is the only second copy of the baked bundle and the reference a future rebake can
  diff against. Every deleted file had its live counterpart beside it and no reference in the tree.
- 本地改动：`lib/` 下 25 个遗留 `.bak-*` 备份删掉了（树上合计约 437 KB）。它们本来就进不了 tarball
  ——`lib/.npmignore` 排除了 `*.bak-*`，`npm pack --dry-run` 里一条都没有——所以这是工作树卫生，不是发布面
  改动。`lib/client.js.bak-20261201-settings-draft` 刻意保留：它是烘焙产物的唯一第二份，将来重烘焙要靠它
  做对照。删掉的每个文件都有同名现役文件，且全仓零引用。
- The migration marker now says where it cannot live. `configUpdateVersion` is only ever read and
  written on a row body, and the merged single-row shape refuses it as a section, inside `global` and
  inside a preset — so updates 1–2 are frozen at their pre-merge meaning instead of looking like a
  migration that silently never ran. The cleanup the merged row does need (dropping a retired preset
  section) already has its own entry point in `mountRetiredSectionCleanup`. A future update for
  merged rows must give the marker a home (`global`, or a new `metadata` section) in the same change
  that reads it; the reason is recorded above `CONFIG_UPDATE_VERSION` and
  `test/local/merged-marker-home.test.mjs` keeps the claim executable. No behaviour change.
- 本地改动：迁移标记现在明确写下「它不能住在哪」。`configUpdateVersion` 只会在行体上被读写，而合并后的单行形状
  把它当未知段、未知 global 键、未知 preset 键一律拒掉——所以 update 1–2 冻结在合并前的语义，不再像是「一次
  悄悄没跑过的迁移」。合并行真正需要的清理（丢弃退役 preset 段）本来就有独立入口
  `mountRetiredSectionCleanup`。将来若要为合并行写迁移，必须在读它的同一次改动里给标记安排落点（`global`，
  或新开 `metadata` 段）；理由写在 `CONFIG_UPDATE_VERSION` 上方，`test/local/merged-marker-home.test.mjs`
  让「无处可放」这句话可执行。行为无变化。
- `npm run check:client` pins its known differences instead of failing on them every run.
  `bin/client-baseline.json` names the three modules (`client/row-form.js`, `client/row-schema.js`,
  `settings/runtime-contract.js`) whose `../local/profile.js` import the bake inlined and froze; entries
  match on structure — module, kind, and the specifier or name involved — never on wording, so messages
  can be rephrased without invalidating the file. `bin/check-client.mjs` exits 0 only while the pinned
  set is exactly what it finds: a new difference fails, an entry that stops matching fails (a baseline
  that matches nothing is a guard that stopped guarding without saying so), a malformed baseline exits 2,
  and a missing one means "no baseline" so every difference is reported again. Exit code now means
  something, which it could not while three deliberate differences kept it red. Tests in
  `test/local/client-baseline.test.mjs`.
- 本地改动：`npm run check:client` 改成「钉住已知差异」，不再每次都红。`bin/client-baseline.json` 点名那三个
  被烘焙内联并冻结的 `../local/profile.js` 导入（`client/row-form.js`、`client/row-schema.js`、
  `settings/runtime-contract.js`），匹配按结构——模块、种类、涉及的 specifier 或名字——不按措辞，所以改文案
  不会让基线失效。`bin/check-client.mjs` 只在「钉住的集合与实见完全一致」时退出 0：出现新差异失败、有条目
  再也匹配不上也失败（一个什么都不匹配的基线，就是悄悄失效的护栏）、基线文件畸形退出 2、文件不存在则视作
  「没有基线」、所有差异照常报出。退出码从「永远红」变成有意义，测试在 `test/local/client-baseline.test.mjs`。
- `presetOf` no longer answers from the session header. A session keeps the preset it was *created* with in
  `session.header.agentPreset`, while the value that decides which OPS mode applies is the last
  `agent-preset/selected` event; the third tier therefore returned the creation-time default whenever the
  registry and the projection were silent, and `modeOf` turned that id into a tool surface the Agent may no
  longer run. OPS now answers from the registry composition and the `agentPreset` projection only — absent
  is better than wrong, and `hasPresetRegistry` already defines the headless case as Standard. The header
  stays readable through `declaredPreset()` for diagnosis, where a scope with no live answer now raises
  `PRESET_DECLARED_ONLY` (low) instead of silently believing the default. Local fork change in
  `lib/consumer/identity.js`, `lib/integration/diagnostics.js`, `lib/integration/receipts.js`; tests in
  `test/local/preset-source.test.mjs`.
- 本地改动：`presetOf` 不再从会话头取答案。会话头 `session.header.agentPreset` 记的是会话**创建时**的
  preset，而决定挂哪套 OPS 模式的是最后一条 `agent-preset/selected` 事件；第三档兜底在注册表与投影都沉默时
  把这个创建默认值当答案交给 `modeOf`，于是可能挂上一套该 Agent 早就不再运行的模式。现在只认注册表的
  组合结果和 `agentPreset` 投影——「答不上来」比「答错」好，且 `hasPresetRegistry` 本来就把无注册表的
  headless 情形定为 Standard。会话头仍可由 `declaredPreset()` 读出供诊断，此时该作用域的诊断会报一条
  `PRESET_DECLARED_ONLY`（低），而不是默默采信那个默认值。改动在 `lib/consumer/identity.js`、
  `lib/integration/diagnostics.js`、`lib/integration/receipts.js`，测试在 `test/local/preset-source.test.mjs`。
- Every host lifecycle listener is now contained. `agent/created` runs inside the host's serial creation
  dispatch, which catches nothing, and `agent/disposed` is emitted with no waiter; a rejection in either
  aborts every listener queued behind it or ends the process through the boot watchdog, and a throwing
  `session/event` listener loses the events queued behind it. Twelve registrations still reasoned about
  that by hand (each with its own try/catch or `.catch()`) and `session/event` sat outside the audit
  entirely. All 28 registrations in 12 modules now route through `containListener` with a literal ledger
  site (ptc, shell, native, replace, deny, discovery, diagnostics, legacy host, kernel, projections, panel,
  tui, config guard), and `test/local/lifecycle-listeners.test.mjs` now audits `session/event` too, with
  an empty exception list. Local fork change across `lib/`; no behaviour depends on a listener's return
  value.
- 本地改动：宿主生命周期监听一律收进 containListener。agent/created 在宿主串行创建派发里运行、没人 catch，
  agent/disposed 发出后没人 await；两者任一 reject 就会拖死后面排队的监听或经 boot watchdog 直接结束进程，
  而 session/event 里抛错会丢掉其后排队的事件。此前仍有 12 处注册各自用 try/catch 或 .catch() 手写理由，
  session/event 更是完全在审计之外。现在 12 个模块的 28 处注册全部走 containListener，并给台账留字面量 site
  （ptc、shell、native、replace、deny、discovery、diagnostics、legacy host、kernel、projections、panel、tui、
  config guard）；test/local/lifecycle-listeners.test.mjs 的审计范围扩到 session/event，例外清单清空。
  改动遍布 lib/；没有调用方依赖监听器的返回值。
- The "is this step a PTC presentation?" test lives in one module. Seven modules asked it in nine
  places, each spelling out `section.name === 'tools:ptc-only'` (and some, the `run_code`-only tool set) by
  hand: `lib/publication/presentation.js` itself, `lib/discovery/controller.js`, `lib/publication/native.js`,
  `lib/publication/ptc.js` (twice), `lib/publication/result-admission.js`, `lib/integration/diagnostics.js`
  and `lib/official-tool-hiding.js`. A change to the host's marker would have to find all nine, and a
  near-miss (missing `.trim()`) would only show up as one layer disagreeing with another. They now read
  `PTC_ONLY_SECTION`, `isPtcTools()`, `hasPtcSection()` and `isPtcAssembly()` from that one module; the
  literal appears nowhere else in `lib/`. Tests in `test/local/ptc-presentation-predicate.test.mjs`, which
  also fails if the literal is copied back into another module.
- 本地改动：「这一步是不是 PTC 呈现」的判据收成一处。七个模块在九处各写一遍
  `section.name === 'tools:ptc-only'`（有的还连着 `run_code` 单工具判断）：`lib/publication/presentation.js`
  自己、`lib/discovery/controller.js`、`lib/publication/native.js`、`lib/publication/ptc.js`（两处）、
  `lib/publication/result-admission.js`、`lib/integration/diagnostics.js`、`lib/official-tool-hiding.js`。
  宿主换了标记就得改九处，差一个字（漏 `.trim()`）只表现为某一层和别层判断不一致。现在统一读该模块导出的
  `PTC_ONLY_SECTION`、`isPtcTools()`、`hasPtcSection()`、`isPtcAssembly()`，字面量在 `lib/` 下再无第二份。
  测试在 `test/local/ptc-presentation-predicate.test.mjs`，字面量被抄回别的模块时同样会失败。
- The global tool publisher is gone. `lib/shells/publish.js` exported `publishShellTools`, a helper that
  registered `ops_bash` in the global registry; nothing imported it (the barrel's re-export was the only
  other mention) and nothing tested it, while its admission checks had drifted from `mountSessionBash`
  (`lib/session-shells.js`), the path every mount actually uses. Its two surviving rules — the
  `publishBashTool` switch and "an unavailable rung publishes nothing and says why" — are now pinned on the
  live path by `test/local/shell-publish-single-path.test.mjs`, which also fails if the module comes back.
- 本地改动：删掉无调用方的全局发布器。`lib/shells/publish.js` 的 `publishShellTools` 往全局注册表注册
  `ops_bash`，全仓没有模块 import 它（只剩 barrel 的再导出），也没有任何测试；它的准入判据和现役
  `mountSessionBash`（`lib/session-shells.js`）已经分叉。活下来的两条判据——`publishBashTool` 开关、
  「rung 不可用就什么都不发并说明原因」——改由 `test/local/shell-publish-single-path.test.mjs` 钉在活路径上，
  该测试同时会在模块被重新加回来时失败。
- The preset drift check can no longer pass without checking. `lib/presets/preset-sync.js` defaulted the
  host root to one absolute path (`D:/Ruanjian/DeepSeek Harness/resources/app/dsh/node_modules`), which does
  not exist on a packaged install; `readHostPreset` returned null, the verdict was `missing`, and
  `npm run preset:check` printed "drift check skipped" and exited 0 forever. Discovery now takes
  `DSH_HOST_PACKAGES_DIR`, then two layouts under the cwd and under the executable, and accepts only a
  directory that really holds the host preset. A missing host is exit 2 with the fix in the message, and
  `--allow-missing` is the explicit opt-out for CI images that have no host on disk. Local fork change in
  `lib/presets/preset-sync.js`, `scripts/check-preset-drift.mjs`, `scripts/sync-preset-ops-ptc.mjs`; tests in
  `test/local/preset-host-root.test.mjs`.
- 本地改动：预设漂移检查不再「查不了也算过」。`lib/presets/preset-sync.js` 把宿主根写死成
  `D:/Ruanjian/DeepSeek Harness/resources/app/dsh/node_modules`，而打包版这个目录不存在，于是
  `readHostPreset` 返回 null、判定是 `missing`、`npm run preset:check` 打印「drift check skipped」并永远 exit 0。
  现在按 `DSH_HOST_PACKAGES_DIR`、cwd 与可执行文件下的两种布局依次找，且只有真的装着宿主预设的目录才算宿主根；
  找不到就是 exit 2 并在消息里给出做法，盘上确实没有宿主的 CI 镜像显式加 `--allow-missing`。
  改动在 `lib/presets/preset-sync.js`、`scripts/check-preset-drift.mjs`、`scripts/sync-preset-ops-ptc.mjs`，
  测试在 `test/local/preset-host-root.test.mjs`。
- The delivery gate reads the git state with one `git status --porcelain=v2 --branch` instead of
  `rev-parse` plus `status`. Both calls were synchronous with a 10s ceiling, so a slow or wedged index
  could freeze the host for 20s at a turn boundary; `--branch` prints `# branch.oid`, which is the HEAD
  the digest needs, so one spawn answers both questions. An `(initial)` oid reads as "not a git state",
  as the failed `rev-parse --verify HEAD` did. Local fork change in `lib/delivery-gate/gate.js`; tests in
  `test/local/delivery-gate-digest.test.mjs`.
- 本地改动：交付门判断 git 状态的方式从 `rev-parse` + `status` 两次 `spawnSync` 改成一次
  `git status --porcelain=v2 --branch`。两次调用都是同步的、各自带 10 秒上限，索引慢或卡住时能把宿主线程冻 20 秒；
  `--branch` 会打出 `# branch.oid`，正好是摘要需要的 HEAD，所以一次进程搞定两件事。空仓库的 `(initial)` 按
  「不是 git 状态」处理，与原先 `rev-parse --verify HEAD` 失败时一致。
- The confined child's PATH puts all three verified directories before anything inherited. `privateRuntimePath`
  built `[usr/bin, ...inherited, ucrt64/bin, cmd]`, so a stale or hostile `git.exe` / `tar.exe` earlier on the
  process PATH won over the copy `treeDigest()` had just hashed — the verification of two of the three
  verified directories could never bite (F172). The inherited PATH still follows, so the child keeps the
  user's toolchains. Local fork change in `lib/bash-ipc.js`; tests in `test/local/private-path-order.test.mjs`.
- 本地改动：受限子进程的 PATH 把三个**被验证**的目录整体放在继承 PATH 之前。原来拼的是
  `[usr/bin, ...继承 PATH, ucrt64/bin, cmd]`，于是进程 PATH 里更靠前的一个旧/被换过的 `git.exe`、`tar.exe` 会压过
  `treeDigest()` 刚校验过的副本——三个被验证目录里的两个永远用不上（F172）。继承 PATH 仍然接在后面，用户自己的工具链照常能用。
  改动在 `lib/bash-ipc.js`，测试在 `test/local/private-path-order.test.mjs`。
- The batching notice reads regex literals, and a program with no dispatch is judged on its own file calls.
  `readProgram` separated comments and string bodies but not regex bodies, so `/["']/` ended the line at the
  quote: `const re = /["]/; tools.ops_read_files(...)` reported zero dispatch sites and earned no notice at
  all, and a raw `fs.` call later on the same line was invisible. A regex now starts only where a value may
  start and never spans a line, so division keeps reading as division. The zero-site rule also stopped
  exempting the bypass category: a program that never dispatches a tool but calls `fs.x(...)` or `spawn(...)`
  is exactly the case that rule was made for, while a bare `import fs from 'node:fs'` still earns nothing.
  Local fork change in `lib/ptc/batching-guidance.js`; tests in `test/local/batching-regex.test.mjs`.
- 本地改动：批处理提示能正确读正则字面量，且「没有 dispatch」不再一票免掉越权判据。`readProgram` 原本只分开了注释与字符串，
  没分开正则体，于是 `/["']/` 会在引号处提前结束该行：`const re = /["]/; tools.ops_read_files(...)` 会被读成 0 个
  dispatch、完全拿不到提示，同一行后面真正调用 `fs.` 也看不见。现在正则只在「值可以开始的地方」起头、且不跨行，所以除法
  仍旧读成除法。零 dispatch 也不再免掉 bypass 这一类：从不调用工具、只用 `fs.x(...)` 或 `spawn(...)` 做文件活儿，正是这条
  判据要抓的情形；而光有 `import fs from 'node:fs'` 仍然不算。改动在 `lib/ptc/batching-guidance.js`，测试在
  `test/local/batching-regex.test.mjs`。
- The PTC admission check no longer re-assembles the whole system prompt on every accepted call. It asked
  "is this step PTC?" by running a full `prompt.assemble`, once per admitted API call (F282). The answer cannot
  change while the presentation revision holds, so `revisionMemo()` answers from a per-agent memo keyed by that
  revision; the new `system-prompt/change` that follows any republish makes the next question recompute. Only
  completed probes are memoized — an in-flight probe can nest into another assembly, and awaiting the outer
  promise from inside it would hang. The host-facing `presentation` hook deliberately stays on the uncached
  probe: it is asked while a prompt is being assembled, where a stale answer could claim a presentation that no
  longer holds. Local fork change in `lib/publication/presentation.js` and `lib/publication/ptc.js`; tests in
  `test/local/presentation-memo.test.mjs`.
- 本地改动：PTC 的准入检查不再每次被接受的调用都重新组装整份系统提示。它本来靠跑一次完整的 `prompt.assemble` 来回答
  「这一步是不是 PTC」，每个准入的 API 调用一次（F282）。只要发布修订号不变，这个答案就不会变，于是新增
  `revisionMemo()`：按 agent 记忆、以修订号为键；任何重新发布都会触发 `system-prompt/change`，下一次提问便重新计算。
  只有**已完成**的探测才入缓存——进行中的探测可能嵌套进另一次组装，若在它内部 await 外层同一个 promise 会挂死。给宿主的
  `presentation` 钩子刻意留在未缓存的探测上：它是在一次组装进行中被问到的，那里用旧答案可能声称一个已经不成立的展示。
  改动在 `lib/publication/presentation.js` 与 `lib/publication/ptc.js`，测试在 `test/local/presentation-memo.test.mjs`。
- The repeat cache no longer keeps the call arguments. `lib/kernel/tool-usage.js` keyed its ten-minute window on
  `session\0api\0<full argument JSON>`, so a single large `ops_write` body became part of a key that stays resident
  while the window holds up to 512 of them (measured: 512 calls carrying 256 KB of arguments each retained 128.1 MB
  before, 0.4 MB now; the real ceiling used to scale with the largest calls, ~1 GiB at 2 MB bodies). Keys are now
  `session\0api\0sha256(arguments)` truncated to 128 bits, always 44 characters; repeat detection is unchanged.
  Local fork change in `lib/kernel/tool-usage.js` (new `repeatKey`); tests in `test/local/tool-usage.test.mjs`.
- 本地改动：重复调用缓存不再保存调用参数。`lib/kernel/tool-usage.js` 原来用
  `session\0api\0<完整参数 JSON>` 当十分钟窗口的键，一次大体积 `ops_write` 的参数就成了一直驻留的键，而窗口最多
  留 512 个（实测：512 次各带 256 KB 参数的调用，改动前驻留 128.1 MB，现在 0.4 MB；原来的上限随最大调用规模走，
  2 MB 参数体时约 1 GiB）。现在键是 `session\0api\0sha256(参数)` 截到 128 位，恒为 44 字符；重复判定不变。
  改动在 `lib/kernel/tool-usage.js`（新增 `repeatKey`），测试在 `test/local/tool-usage.test.mjs`。
- A failing SDK selection now says why. The `load_sdk` wrapper caught every throw, dropped the error and answered
  `effectState: 'none'` with "SDK selection is unavailable; no file operation ran." — a claim it cannot make, because
  the selection mutates the session's loaded set name by name, and a diagnosis with no cause (measured against the
  previous build: the same throw reported `effectState:none`, `retry:after-state-change`, and no trace of the
  reason; it now reports `unknown`, `retry:never` and the cause, clipped at 400 characters). Local fork change in
  `lib/projections/ptc/loader.js`; tests in `test/local/loader-failure.test.mjs`.
- 本地改动：SDK 选择失败现在会说清原因。`load_sdk` 的包装层原先吞掉一切异常、丢掉原始错误，并断言
  `effectState: 'none'` 配一句「SDK selection is unavailable; no file operation ran.」——这个断言它证明不了，
  因为选择过程是逐个名字改会话的已加载集合；而且完全没有原因的诊断等于没有诊断（对上一版实测：同一次异常报
  `effectState:none`、`retry:after-state-change`、原因一个字不留；现在报 `unknown`、`retry:never`，
  并带 400 字符截断后的原始错误）。改动在 `lib/projections/ptc/loader.js`，测试在
  `test/local/loader-failure.test.mjs`。
- The admission refusal class `predicate-failed` is now an enumerated row class. `lib/publication/registrar.js` files it
  when a grant's `present` predicate throws — the case an operator most needs to read back — but the ledger's
  class list never contained it, so `record()` refused the whole row and that refusal was lost without a trace
  (measured: `record({ reason: 'predicate-failed' })` returned false and wrote nothing while `grant-absent`
  wrote a line). A new test now scans every `publicationRecord` call site and requires each class it can write,
  literal or forwarded, to be enumerated. Local fork change in `lib/publication/publication-ledger.js`;
  tests in `test/local/publication-ledger.test.mjs`.
- 本地改动：准入拒绝类 `predicate-failed` 现在是一条可写的枚举行类。当某个 grant 的 `present` 谓词抛错时，
  `lib/publication/registrar.js` 会记这一类——恰恰是排障最需要读回的情况——但账本的类枚举里从来没有它，
  于是 `record()` 整行拒收，这条拒绝就此无声消失（实测：`record({ reason: 'predicate-failed' })` 返回 false、
  盘上零行，而 `grant-absent` 正常落一行）。新增测试会扫描所有 `publicationRecord` 调用点，要求它能写的每一类
  （字面量或变量转发）都已在枚举里。改动在 `lib/publication/publication-ledger.js`，测试在
  `test/local/publication-ledger.test.mjs`。
- One failed append no longer silences the publication ledger for the rest of the process. A single refused
  write — a scanner holding the file during rotation, a momentary permission change, a full disk that is then
  cleared — used to set the sink closed forever, so every later row was dropped silently (measured against the
  previous build: one transient failure left zero lines on disk for the whole process; the current build
  resumes at the third record). Failures are now counted: three consecutive failures close the sink, and any
  successful write resets the count. A refused rotation is not a failed append either — the line still goes to
  the current file. Local fork change in `lib/publication/publication-ledger.js` (new `MAX_WRITE_FAILURES`);
  tests in `test/local/publication-ledger.test.mjs`.
- 本地改动：一次追加失败不再让发布账本在整个进程里永久闭嘴。单次写被拒——轮转时扫描器占着文件、权限短暂变化、磁盘
  满后又被清出空间——过去会把 sink 永久置为 closed，之后所有行都被静默丢掉（对上一版实测：一次瞬时失败后整进程
  一行都写不进；当前版本第 3 条记录就恢复）。现在改为计数：连续失败 3 次才关闭，任意一次成功即清零；轮转改名被拒
  也不再算作追加失败，这一行照样写进当前文件。改动在 `lib/publication/publication-ledger.js`（新增
  `MAX_WRITE_FAILURES`），测试在 `test/local/publication-ledger.test.mjs`。
- A session closes its cache roots four at a time instead of one after another. Each purge is its own
  subprocess with a five-second cap, and the closing loop awaited them serially, so a session that had opened
  N roots could hold host teardown for up to 5 s × N (measured on eight 20 ms stand-ins: 254 ms serial against
  59 ms batched, peak four in flight). The roots are independent, so `expireResultSession` now closes them in
  batches of `CLEANUP_CONCURRENCY`; one refused purge still records its deferred retry and does not stop the
  others in its batch. Local fork change in `lib/kernel/result-lifecycle.js`; tests in
  `test/local/session-cleanup-concurrency.test.mjs`.
- 本地改动：会话收尾的缓存根本清理改为每次并发 4 个，不再逐个串行。每个 purge 都是一个带 5 秒上限的子进程，串行
  await 意味着开过 N 个根的会话最坏能让宿主拆除卡住 5 s × N（八个 20 ms 桩实测：串行 254 ms，并发 59 ms，峰值 4 个
  在飞）。这些根彼此独立，`expireResultSession` 现在按 `CLEANUP_CONCURRENCY` 分批；某一个 purge 被拒仍会记录
  延迟重试，但不会拖住同批的其它根。改动在 `lib/kernel/result-lifecycle.js`，测试在
  `test/local/session-cleanup-concurrency.test.mjs`。
- A live result-cache root is recognized through any spelling of its path. The collector asked
  `live.has(inspection.root)` with a key it built by joining the directory it scans, while the live set
  held whatever the sandbox grant named — a lower-case drive letter, a trailing separator or an 8.3 short
  name is the same root and a different string, so a root still in use could be classified as garbage (only
  the `empty` and `lock-only` states are ever candidates; a root holding data is never reclaimed). Both
  sides now go through `cacheRootKey()`, which resolves the path, drops a trailing separator, upper-cases
  the drive letter on Windows, and records the OS's long form beside the spelling it was given. Local fork
  change in `lib/kernel/result-cleanup-registry.js` and `lib/kernel/result-cache-gc.js`; tests in
  `test/local/cache-root-key.test.mjs`.
- 本地改动：结果缓存根目录按「任意一种写法」都能认出是不是活的。此前回收器用「扫描目录 join 子目录名」拼出的键去
  查活根集合，而集合里存的是沙箱授予时写下的那个路径——Windows 上盘符大小写、尾部反斜杠、8.3 短名都会让同一目录变成
  两个不同字符串，于是仍在使用的根可能被判成垃圾（只有 `empty` 与 `lock-only` 两种状态会成为候选，装有数据的根
  永不回收）。现在两侧都走 `cacheRootKey()`：resolve、去掉尾部反斜杠、Windows 上大写盘符，并把操作系统解析出的
  长名与传入写法一起记下。改动在 `lib/kernel/result-cleanup-registry.js`、`lib/kernel/result-cache-gc.js`，
  测试在 `test/local/cache-root-key.test.mjs`。
- A crashed install sibling no longer resolves as the provisioned shell, and the next install reclaims it.
  `provision-shells` unpacks into `<version>.stage-<uuid>` and displaces the previous tree as
  `<version>.previous-<uuid>`; a hard kill left either behind, the version comparison read the name as a
  higher version, and an unverified staging tree was handed out as the shell the shell rungs prefer. The
  resolver now skips both marker names (`isShellSiblingName`), and `reclaimShellSiblings()` removes those
  siblings on the next successful install — with the receipt every verified tree carries (`.provisioned.json`)
  as the ownership evidence, so a directory that merely has the name shape is reported and kept. Local fork
  change in `lib/shells/paths.js`, `lib/shells.js` and `lib/cli/provision-shells.js`; tests in
  `test/local/shell-siblings.test.mjs`.
- 本地改动：崩掉的安装残留目录不再被当成已安装的 shell，且会在下一次安装时被回收。`provision-shells` 先解包到
  `<version>.stage-<uuid>`、把旧树挪成 `<version>.previous-<uuid>`；硬中断会让其中之一留下，而版本比较会把这种名字
  读成更大的版本号，于是一棵**从未改名就位、也未验证完**的 staging 树被当成 shell 选走。现在解析侧跳过这两种名字
  （`isShellSiblingName`），`reclaimShellSiblings()` 在下一次成功安装时删除它们——归属证据是每个已验证树里的收据
  `.provisioned.json`，只有名字长得像的目录会被保留并报出来。改动在 `lib/shells/paths.js`、`lib/shells.js`、
  `lib/cli/provision-shells.js`，测试在 `test/local/shell-siblings.test.mjs`。
- The retired-generation sweep runs in a detached child process. A sweep that found an old generation
  deleted it synchronously inside the command path — 300 MB over 4,782 files measured 3.0 s on Windows, and
  the lifecycle lock can add a bounded wait of 6.3 s when a staging sibling holds it. `maybeReclaim` now
  spawns `sweepCommand()` detached and unrefs it: the command path paid 34.6 ms while a 450 MB cache was
  swept, and the sweep still finishes (measured: 3 generations → 2 within 3.2 s). Nothing about eligibility
  changed: the child calls the same `reclaimBashGenerations`, and it is rate-limited per root and identity
  as before, so a child that dies only means the next window retries. The sweep's log line now goes to the
  child's discarded stderr, so it is no longer in the host log. Local fork change in `lib/bash-ipc.js`;
  tests in `test/local/bash-sweep-child.test.mjs`.
- 本地改动：过期代的清理由宿主线程搬进一个独立子进程。此前每次清扫一旦找到旧代就在命令路径里同步删除——Windows
  上 300 MB / 4,782 文件实测 3.0 s，若同时有 staging 兄弟进程握锁还要再等最多 6.3 s。现在 `maybeReclaim` 用
  `sweepCommand()` 以 detached 方式 spawn 并 unref：450 MB 的缓存被清扫期间，命令路径只花 34.6 ms，而清扫照旧完成
  （实测 3 代 → 3.2 s 内变 2 代）。可清理判据一个字节没改——子进程调用的还是同一个 `reclaimBashGenerations`，限流也
  仍旧按 root|identity 计，所以子进程半路死掉只是等下一个窗口重试。副作用：清扫那行日志现在进子进程被丢弃的 stderr，
  不再出现在宿主日志里。改动在 `lib/bash-ipc.js`，测试在 `test/local/bash-sweep-child.test.mjs`。
- The credential fence follows `DSH_HOME` for the two `.dsh/…` entries. Every suffix was resolved
  below `HOME`, so on an installation that keeps its DSH home elsewhere the live `<DSH_HOME>/.credentials.yaml`
  was never a deny root: the direct path still failed the name regex, but a recursive listing of the DSH home
  disclosed the credential file's name — the same disclosure L24 closed for the home directory. The OS-level
  suffixes (`.ssh`, `.aws`, `.npmrc`, …) still resolve below the user home; the `.dsh/…` ones now resolve
  below both, because an old copy can outlive the move. Local fork change in `lib/credential-policy.js`; tests
  in `test/local/credential-roots.test.mjs`.
- 本地改动：凭据栅栏里那两个 `.dsh/…` 项现在跟 `DSH_HOME` 走。所有后缀原本一律以 `HOME` 为基准，于是把 DSH 家目录
  放在别处的安装里，真正的 `<DSH_HOME>/.credentials.yaml` 从来不是 deny root：直接访问仍会被文件名正则拦下，但对 DSH
  家目录做递归列举会把凭据文件的名字漏出去——正是 L24 为家目录封掉的那种泄露。OS 级后缀（`.ssh`、`.aws`、`.npmrc`…）
  照旧跟用户家目录走；`.dsh/…` 两项现在两边都挡，因为搬家前的旧副本可能还在。改动在 `lib/credential-policy.js`，测试在
  `test/local/credential-roots.test.mjs`。
- One authority decides which file tools a native profile mounts resident. `NATIVE_RESIDENT_RAW`
  (`inspect_local_file`, `glob`, `grep`) is what the consumer mount, the options validator and the preset
  defaults read; the legacy component host started its worker from the registry's derived list, which held
  `read_files` alone — the only file capability marked resident by hand. The two entry points therefore shared
  no resident file tool, and `read_files` was eager in a host that has no discovery fallback. The registry now
  derives both `availability` and `NATIVE_RESIDENT_FILE_TOOLS` from that one list, so the catalogue field cannot
  disagree with what a mount loads again. Local fork change in `lib/capabilities/registry.js` and
  `lib/capabilities/profiles.js`; tests in `test/local/resident-list-invariant.test.mjs`.
- 本地改动：native profile 常驻哪几个文件工具，现在是**一份**名单说了算。`NATIVE_RESIDENT_RAW`
  （`inspect_local_file`、`glob`、`grep`）是 consumer 挂载、选项校验与预设默认读的那份；legacy 组件入口却按 registry
  的派生列表启动 worker，而那份只有 `read_files` 一个——手工给它标了 resident。于是两个入口一个常驻文件工具都不重合，
  `read_files` 在一条没有 discovery 兜底的路径上成了唯一可见项。现在 registry 的 `availability` 与
  `NATIVE_RESIDENT_FILE_TOOLS` 都从这份名单推出，目录字段不会再和挂载结果打架。改动在
  `lib/capabilities/registry.js` 与 `lib/capabilities/profiles.js`，测试在 `test/local/resident-list-invariant.test.mjs`。
- The fail-open latch on a broken counterpart can lift again. `broken` was a controller-owned `WeakSet`
  with no release point: the first unrecoverable Bash stage kept the official tools for that agent for the rest of the
  process, so a runtime repaired mid-session (installed, unstuck, re-staged) never restored the replacement, and
  nothing in the log or the ledger said it had. The latch is now `counterpartLatch()`: per Agent object, released on
  disposal, and reset at a turn boundary — the same point where `lib/session-shells.js` drops its per-generation
  failure latch (#873), because whatever blocked the previous attempt may already be gone. A cleared latch reconciles
  the surfaces it re-hides. Fail-open is unchanged: an environment that stays broken costs one failed call per turn,
  the trade the shell layer already makes. Local fork change in `lib/publication/replacements.js`; tests in
  `test/local/counterpart-latch.test.mjs`.
- 本地改动：损坏对应项上的 fail-open 锁存器现在能解开了。`broken` 原本是控制器私有的 `WeakSet`、没有任何释放点：
  某个 agent 一旦撞上不可恢复的 Bash 阶段，官方工具就跟着它到进程结束；会话中途修好的运行时（装上、解锁、重新分阶段）
  再也换不回替换件，日志与账本里也没有一句交代。现在锁存器是 `counterpartLatch()`：按 Agent 对象计、销毁时释放、
  在回合边界复位——即 `lib/session-shells.js` 丢弃 per-generation 失败锁存器（#873）的同一个点，因为挡住上一次尝试的
  东西可能已经不在了；复位后会 reconcile 被重新隐藏的面向。fail-open 语义不变：环境一直坏就每回合付一次失败调用，
  这也是 shell 层已经接受的取舍。改动在 `lib/publication/replacements.js`，测试在 `test/local/counterpart-latch.test.mjs`。
- A mixed `presets.<id>` shape no longer rejects the whole row. The envelope unwrap was all-or-nothing,
  so an old row keeping `{options:{…}}` plus one sibling key written by the page (`shell`, `enabled`, …) reached the
  integration validator as `options`, which it refuses — same outcome as a stale `ops-ptc:` section: no ops tool is
  published at all. Each preset is now unwrapped on its own, a sibling key wins over the stale envelope, and a
  malformed `options` still fails loud. Local fork change in `lib/settings/merged.js`; tests in
  `test/local/preset-envelope.test.mjs`.
- 本地改动：`presets.<id>` 的混合形状不再把整行拒掉。旧信封的拆解原本是全有或全无，于是「保留 `{options:{…}}` 的旧行 + 页面写下的一个同级键（`shell`、`enabled` 等）」会以 `options` 这个名字撞进集成校验器并被拒——后果和残留的 `ops-ptc:` 段一样：一个 ops 工具都不发布。现在逐个 preset 拆解，同级键压过旧信封，畸形的 `options` 照旧按名报错。改动在 `lib/settings/merged.js`，测试在 `test/local/preset-envelope.test.mjs`。
- A saved `ops-ptc:` section no longer unloads the whole row. The section allowlist was built from the
  filtered `MODE_IDS`, so a row restored from an upstream-compatible profile was rejected as an unknown section and
  every ops tool went with it — the same silent loss #1049 describes. The retired name is now tolerated: its body is
  validated exactly like a live mode and then dropped from the resolved object, so no mode row is published for it and
  nothing reads it, while a name that is not retired still rejects. Config update 3 removes the leftover section from
  the saved row. Local fork change in `lib/settings/merged.js` and `lib/config-updates.js`; tests in
  `test/local/retired-mode-section.test.mjs`.
- 本地改动：保存着的 `ops-ptc:` 段不再把整个行卸载掉。段名白名单由被本 fork 过滤过的 `MODE_IDS` 推出，于是从上游
  兼容配置恢复回来的行会被判成未知段，连同全部 ops 工具一起消失——正是 #1049 描述的那种无声丢失。现在退役段名予以放行：
  它的内容仍按活模式逐项校验，然后从解析结果里丢掉，因此不会为它发布任何模式行、也没有读者；未退役的名字照旧拒绝。
  配置更新 3 会把残留段从存盘行里删掉。改动在 `lib/settings/merged.js` 与 `lib/config-updates.js`，测试在
  `test/local/retired-mode-section.test.mjs`。
- One refused owner record no longer strands the Bash cache lifecycle lock. `withLifecycleLock` created
  `.ops-lifecycle-lock` and then wrote `owner.json` outside the guarded region: a refused write (EACCES, a full disk,
  a read-only volume) left the directory behind, so the next caller spent the whole bounded wait on `EEXIST` and
  reported `bash-lifecycle-lock-busy` — a stage the replacement layer treats as unrecoverable (#962), which lifted the
  official-shell fallback for that agent for the rest of its life. The write is now guarded, a failure removes the
  directory again, and the new `bash-lifecycle-lock-unrecorded` stage is retryable. Local fork change in
  `lib/bash-ipc-lifecycle.js` and `lib/bash-runtime-failure.js`; tests 19–23 in
  `test/local/bash-lock-contention.test.mjs`.
- 本地改动：一次失败的 owner 记录不再把 Bash 缓存生命周期锁锁死。`withLifecycleLock` 先建 `.ops-lifecycle-lock`，
  再在受保护区域之外写 `owner.json`：写被拒（EACCES、磁盘满、只读卷）会把目录留下，下一个调用者把整段有界等待耗在
  `EEXIST` 上，最后报 `bash-lifecycle-lock-busy`——替换层视其为不可恢复（#962），该 agent 余下一生都不再回退到官方
  shell。现在写入在 `try` 内，失败会删掉刚建的目录，并改报可重试的新阶段 `bash-lifecycle-lock-unrecorded`。改动在
  `lib/bash-ipc-lifecycle.js` 与 `lib/bash-runtime-failure.js`，测试在 `test/local/bash-lock-contention.test.mjs`（19–23）。
- A rejected row configuration no longer takes every ops tool with it. `resolveMergedConfig` throwing inside
  `apply` used to leave the row unmounted and silent — the failure that cost one long-lived session its entire
  tool set on 2026-11-17, after which the model switched to `pwsh` for nine days. Only a `ConfigError` is caught:
  the rejection is recorded as `{kind:'error', layer:'config', site:'config:apply', reason:'config-invalid'}`,
  the reason reaches the log, and a notice-only fiber stays mounted so the next agent turn carries a
  `dsh-ops:config-failure` step-tail stating that the ops tool did not mount, that `pwsh` still works, and why.
  The notice is read back from the session surface, so a restart does not deliver it twice. Local fork change in
  `lib/settings/config-guard.js` and `lib/index.js`; tests in `test/local/config-guard.test.mjs`.
- The spill-collector case in `test/local/stderr-spill.test.mjs` now looks for the host module in both the
  unpacked and the packed location and skips with a stated reason when only `app.asar` carries it, instead of
  reddening the suite on an installation layout it cannot import from.

- Registry publication is now a four-state lease (`pending` / `settled` / `cancelled` / `failed`) owned by the
  Cordis context that asked for it, instead of a one-shot boolean. `publicationRegistration` settles only when the
  host actually accepted the registration, `publicationReady` rejects when the lease is cancelled or failed, and
  every controller asks `publicationLeaseState` / `publicationOwnerLive` before trusting what it remembers. A
  cancelled or failed lease is disposed instead of cached; a registration still owed (`pending`) is never
  registered a second time; a scoped action runs only while its owner can still apply effects. A replacement
  whose counterpart settles with an unrecoverable Bash runtime stage (`EXECUTOR_UNAVAILABLE:
  bash-runtime-missing` / `bash-ipc-mismatch` / `bash-lifecycle-lock-busy` / `bash-cache-unusable`, or the
  `bash-runtime-incompatible` message) lifts the official tool again for that agent (#962). Local fork change in
  `lib/publication/reentry.js`, `lib/publication/replacements.js` and `lib/session-shells.js`; the delivery
  ledger wiring, the admission ledger and the PTC presentation/servability split are unchanged.
- 本地改动：注册从「一次性布尔 + 单一 ready」改成四态租约（`pending`/`settled`/`cancelled`/`failed`），由发起注
  册的 Cordis 上下文持有。`publicationRegistration` 只在宿主真正接纳后进入 settled；`publicationReady` 在取消或
  失败时拒绝，而不是静默 resolve；三个控制面（PTC 面、bash 槽、替换面）都先问 `publicationLeaseState` /
  `publicationOwnerLive` 再相信自己记的状态。取消或失败的租约当场 dispose、绝不缓存；仍在排队的注册不会被
  重复注册；作用域动作只在 owner 还能落效果时执行。替换侧另加 #962 的 fail-open：被替换工具以不可恢复的
  Bash 运行阶段失败（上列四个 stage 或 `bash-runtime-incompatible`）时，该 agent 立刻拿回官方工具，闸门按
  agent 记、不按工具记。落点 `lib/publication/reentry.js`、`lib/publication/replacements.js`、
  `lib/session-shells.js`；台账接线、准入台账、PTC 的呈现/可用性拆分均未改动。
- Publication admission now subscribes from the caller's own context with `{ global: true }` instead of hanging
  listeners off the root: a `dsh-tui` root-capability guard rejects `root.events.on` from a plugin activation, and
  the activation that mounts the native tools is exactly that call, so a root subscription could fail the whole
  agent mount. Each acquire owns its two listeners and `dispose()` releases only its own; the shared revision
  counter still bumps for every scope.
- Native range reads disclose reversible escapes: when a rendered line had to be escaped (`\t`, CR/LF, control
  characters), the result carries `[Notice: N rendered line(s) use reversible escapes; ops_edit_file matches
  oldText as raw bytes first, then as this displayed form decoded.]` before the coverage notice, so a byte
  mismatch has a stated reason instead of looking like an edit failure.
- A publication refusal distinguishes a revoked grant from one that was never available
  (`PUBLICATION_GRANT_REVOKED` vs `PUBLICATION_GRANT_UNAVAILABLE`), and a pool publication can answer a
  no-match call itself through `grant.deferred()` instead of leaving the caller with a retry-never denial.
- The ordinary `no-match` admission refusal (a lease with no grants yet at mount time; the official tool stays
  in place) is now a `kind: "skip"` record with `action: "keep-official"` instead of `kind: "error"`: it is a verdict,
  and filing it as a failure buried the real ones.
- A publication pass that took longer than 50 ms now writes one `kind: "timing"` line with its `durationMs`
  (`layer: "replace"` / `site: "registrar:refresh"`, `layer: "shell"` / `site: "shell:reconcile"`), so a later
  slowdown has a number behind it instead of a guess. Faster passes write nothing, and a `timing` line without a
  finite non-negative duration is refused. The fork's view memo (`definitionsOf`, dropped on
  `internal/dispatch`) already caps the per-dispatch rebuild cost, so what is measured here is one pass, not how
  often the host's whole tool table is rebuilt.
- 发布准入改为从调用者自己的上下文以 `{ global: true }` 订阅，不再把监听挂到 root：`dsh-tui` 的 root-capability
  守卫会拒绝插件 activation 调用 `root.events.on`，而挂 native 工具那一行正是 activation，挂 root 会让整个 agent
  挂载失败。每次 acquire 自己持有两个监听，`dispose()` 只释放自己那一对；共享的 revision 计数仍对每个作用域递增。
- 原生文件读取现在披露可逆转义：若某行必须转义（`\t`、CR/LF、控制字符），结果会在覆盖提示之前带上
  `[Notice: N rendered line(s) use reversible escapes; ops_edit_file matches oldText as raw bytes first, then as
  this displayed form decoded.]`，字节对不上时有明确原因，而不是看起来像编辑失败。
- 发布拒绝现在区分「授权被撤」与「从来没有可用授权」（`PUBLICATION_GRANT_REVOKED` 对
  `PUBLICATION_GRANT_UNAVAILABLE`）；池类发布还能通过 `grant.deferred()` 自己回答 no-match 调用，
  不再只丢给调用者一个 retry-never 的拒绝。
- 准入拒绝里最常见的 `no-match`（授权表在挂载那一刻还空、官方工具照旧用）从 `kind: "error"` 降为 `kind: "skip"` 并带
  `action: "keep-official"`：它是正常结论不是故障，留在 error 里会把真故障埋掉。
- 单趟发布耗时超过 50ms 就写一条 `kind: "timing"` 记录并带上 `durationMs`（`layer: "replace"` /
  `site: "registrar:refresh"`、`layer: "shell"` / `site: "shell:reconcile"`），以后变慢时有数字可查。更快的趟不写；
  `timing` 缺有限非负时长会被拒写。本 fork 的视图记忆化（`definitionsOf`，随 `internal/dispatch` 清空）已经限住了
  每次派发的重算开销，所以这里测的是单趟本身，而不是宿主整张工具表被重算了几次。
- The teaching examples in `prompts/batching-guidance.md` no longer return an optional chain result directly
  (`?? []`, `?? 0`, `?? false`): an `undefined` field makes the host reject the whole program with
  `invalid-output`, so a normal "load failed" answer used to become a fatal one. The `ops_bash` description now
  also states the Windows facts the host cannot see (local MSYS Bash; pty-less sandboxed children fail with
  EPERM on named pipes).
- 教案 `prompts/batching-guidance.md` 的示例不再直接把可选链结果塞进返回值（补 `?? []`、`?? 0`、`?? false`）：
  字段是 `undefined` 会让宿主以 `invalid-output` 拒掉整个程序，于是「加载失败」这种正常回答被升级成致命错误。
  `ops_bash` 描述补上宿主看不到的 Windows 事实（本地 MSYS Bash；无 pty 的沙箱子进程开命名管道会 EPERM）。

- A lost registration is no longer silent: every publication verdict (`skip` / `probe-miss` / `publish` /
  `withdraw`) and every refusal or failure (`error`, with an enumerated reason) goes to one shared sink,
  `~/.dsh/dsh-ops/publication/publication.jsonl` — one line per record, tagged with `layer` and `site`, 2 MB
  rotation. `DSH_OPS_PUBLICATION_LOG` turns it off (`0`) or redirects it; the older `DSH_OPS_SHELL_LOG` is still
  honoured. The session log records dispatches and never a withdrawal, so this sink is the only place a dropped
  registration or a refused admission can be read back (`lib/publication/publication-ledger.js`).
- The same sink is written from every site that registers, restricts, withdraws or degrades: the shell slot, the
  PTC surface (`lib/publication/ptc.js`), the replacement registrar (including its three silent admission
  refusals, deduplicated per reason and session), re-entry queue cancellations, native provider publication
  (`lib/publication/native.js`, `lib/projections/native/runtime.js`), tool denial (`lib/official-tool-hiding.js`,
  `lib/legacy/host.js`), discovery worker attach/cancel, host job admission fallback, deferred result cleanup,
  panel and TUI registration (`layer: ui`), config save/migration, and step-tail provider mounting. A record
  missing `layer`, or carrying a free-text `reason`, is refused, so the file stays comparable across sites.
- 本地改动：丢了登记不再无声无息——发布相关的每一趟判断（`skip` / `probe-miss` / `publish` / `withdraw`），以及每一处
  拒绝或失败（`error`，带枚举原因），都写进同一个落点 `~/.dsh/dsh-ops/publication/publication.jsonl`：一条一行，
  带 `layer` 与 `site` 标明来自哪一层哪个点，2MB 轮转一次。`DSH_OPS_PUBLICATION_LOG` 可关（`0`）可改路径，
  旧名 `DSH_OPS_SHELL_LOG` 继续认。会话日志只记派发与结果、从不记「登记被撤」，所以这是唯一能事后读出
  「那一趟为什么没补发」「准入为什么拒了」的地方（`lib/publication/publication-ledger.js`）。
- 本地改动：同一个落点覆盖了所有会登记、限制、撤回或降级的点——壳层槽、PTC 面（`lib/publication/ptc.js`）、
  换源注册器（含它那三条原本静默的准入拒绝，按 reason+会话每进程只写一次）、重入队列取消、原生 provider 发布
  （`lib/publication/native.js`、`lib/projections/native/runtime.js`）、工具隐藏（`lib/official-tool-hiding.js`、
  `lib/legacy/host.js`）、发现 worker 挂载与取消、宿主 job 准入降级、延迟结果清理、面板与 TUI 注册（`layer: ui`）、
  配置保存与迁移、step-tail provider 挂载。缺 `layer` 或写出自由文本 `reason` 的记录一律拒写，保证各点可比。
- A bash registration the host dropped is republished instead of staying gone: `reconcile` now asks the
  Agent's own tool view whether the name it thinks it published still resolves, and republishes when it does
  not (`lib/shells/registration-probe.js`; a probe that cannot answer counts as visible, so a limitation
  cannot turn into a pass that republishes every time). `tools.ops_load_sdk({ tools: ["bash"] })` is also
  accepted where a shell slot owns bash: it triggers that slot's own reconcile and answers with whether bash
  resolves afterwards, never with intent. The shell tool is published as `ops_bash`; the loader maps the
  colloquial `bash` onto it, so both spellings reach the same recovery. That is the path for a session that
  lost `ops_bash` mid-turn without a restart.
- 本地改动：宿主扔掉 `ops_bash` 的登记后不再永久缺失——`reconcile` 现在向 Agent 自己的工具视图核对「我登记的那个
  名字还在不在」，不在就重新发布（`lib/shells/registration-probe.js`；探测拿不到答案一律按「在」，免得局限变成
  每轮重发）。有 shell 槽的 profile 里 `tools.ops_load_sdk({ tools: ["bash"] })` 也可请求：它触发那个槽自己的
  reconcile，并按实际是否可见回答，不假装加载成功。shell 工具的发布名是 `ops_bash`，加载器把口语的 `bash` 映射到它，
  两种写法走同一条恢复路。会话中途丢了 `ops_bash` 又不想重启时，这就是恢复路径。
- Shape notices survive a restart: the latch hydrates from the session surface before its first
  verdict (`deliveredCategoriesInSurface`), so restarting the host no longer re-arms `plan`/`bypass`/
  `shape`. A program whose only dispatches are terminal tools (`present`, `todo_write`,
  `ask_user_question`) is exempt from the shape notice, because the turn ends there and one round trip
  is the correct shape. 形状提示跨重启不重响：闩锁首次判定前从会话 surface 回读已投类别；只走 `present` /
  `todo_write` / `ask_user_question` 的程序不再被算作 shape 违规（`lib/ptc/batching-guidance.js`）。
- `ops_bash` now waits 30 s in the foreground (was 120 s): `DEFAULT_BASH_TIMEOUT_MS` lives in
  `lib/shells/constants.js` and both hard-coded `120_000` sites in `lib/shells/host-tool.js` read it. Expiry
  promotes the same command to a host job instead of killing it, so a 45 s command still finishes. The tool
  description is built at mount time, so the new number only appears after a host restart.
- 本地改动：`ops_bash` 前台默认等待 30 秒（原 120 秒）。`DEFAULT_BASH_TIMEOUT_MS` 收在
  `lib/shells/constants.js`，`lib/shells/host-tool.js` 里两处硬编码 `120_000` 改为读它。到点把同一命令交给宿主
  作业而不是杀掉，所以 45 秒的命令照样跑完。工具描述在挂载时构造，新数字要重启宿主才在描述里出现。

- Foreground pauses are refused before execution: an independent `sleep`/`Start-Sleep`/`timeout /t` of 5 s or
  more (`lib/shells/job-wait-guidance.js`), and a `setTimeout`/`setInterval`/`Atomics.wait` of 5 s or more inside
  a program (`lib/shells/program-pause-guard.js`, with comments and string literals masked first and unreadable
  lengths allowed). Both denials name `run_in_background` and `job_output({ wait: true })`. Upstream's 20 s
  post-completion hint is unreachable for a bare sleep now; it still covers commands whose shape cannot be read.
- 本地改动：前台暂停在执行前就被拒——独立的 `sleep`/`Start-Sleep`/`timeout /t` 达 5 秒
  （`lib/shells/job-wait-guidance.js`），程序里的 `setTimeout`/`setInterval`/`Atomics.wait` 达 5 秒
  （`lib/shells/program-pause-guard.js`，先遮罩注释与字符串，读不出长度的一律放行）。拒绝文案给出
  `run_in_background` 与 `job_output({ wait: true })`。上游那条 20 秒事后提示对裸 sleep 已不可达，只留给
  形状读不出的命令。

- The one-time lesson latch is judged by the session surface, not by process memory: `lib/ptc/lesson-latch.js`
  looks for the lesson head among `dsh-ops:step-tail` events, so a restart no longer re-teaches and a range
  folded by billion-context re-teaches once (`lib/ptc/compression-fold.js` reads `blocks` from
  `$BILI_SESSIONS_DIR/index.db`, read-only, 60 s cache, any error means "not folded"). Every decision is
  appended to `<DSH_HOME>/dsh-ops/latch/latch.jsonl` via `lib/ptc/latch-log.js` (`DSH_OPS_LATCH_LOG`).
  Rationale: one session had taught the same 2.7k-character lesson 45 times, about 30k tokens.
- 本地改动：一次性教学的判据改成会话 surface，不再靠进程内闩锁——`lib/ptc/lesson-latch.js` 在
  `dsh-ops:step-tail` 事件里找教学首行，重启不重投，被 billion-context 折叠掉的区间补投一次
  （`lib/ptc/compression-fold.js` 只读 `$BILI_SESSIONS_DIR/index.db` 的 `blocks`，60 秒缓存，异常按未折叠）。
  每条决策写 `<DSH_HOME>/dsh-ops/latch/latch.jsonl`（`lib/ptc/latch-log.js`，`DSH_OPS_LATCH_LOG` 可改址）。
  理由：曾有一个会话把同一份 2700 字教学投了 45 次，约 3 万 token。

- Shape notices are now keyed by the session, so the per-turn `detach()`/`attach()` cycle no longer resets the
  latch: `lib/ptc/batching-guidance.js` keeps `keyOf(agent) = agent.session` in its `WeakMap`, and
  `lib/publication/ptc.js` no longer calls `shapeLatch.forget(agent)`. Observed before the fix: the `plan`
  notice spoke 7 times in one session; after it, once, and a byte-identical re-run stayed silent.
- 本地改动：形状提示改为按 session 作键，一轮结束的 `detach()`/`attach()` 不再重置闩锁：
  `lib/ptc/batching-guidance.js` 用 `keyOf(agent) = agent.session` 做 `WeakMap` 键，
  `lib/publication/ptc.js` 不再调 `shapeLatch.forget(agent)`。修前同一会话 `plan` 响了 7 次，修后 1 次，
  逐字节相同的程序复跑静默。

- The step tiers (`<5 min` / `~5-20 min` / `>20 min`) and the reminder semantics moved out of the taught
  message into a resident section (`lib/ptc/standing-guidance.js`, priority 3300) rendered from the system
  prompt on every request: they never enter history, so compaction cannot drop them. `prompts/batching-guidance.md`
  keeps only the procedure and the trajectories.
- 本地改动：步长分档（`<5 分钟` / `~5-20 分钟` / `>20 分钟`）与提醒语义从教学内容挪进常驻 section
  （`lib/ptc/standing-guidance.js`，优先级 3300），每请求从系统提示词重渲染：不进历史，压缩丢不掉。
  `prompts/batching-guidance.md` 只留做法与轨迹。

- A quote rule is resident (priority 3310) and `todo_write` is checked after acceptance: every quoted span must
  occur in the session surface (whitespace and curly/straight quotes normalised). A fabricated span returns
  `{ kind: 'block' }` with `QUOTE_NOT_FOUND` and `nothing was saved`; an unreadable surface passes through, so a
  broken lookup never blocks work. `lib/ptc/quote-check.js`, mounted from `lib/publication/ptc.js`.
- 本地改动：常驻引文规则（优先级 3310）+ 验收后检查 `todo_write`：引号里的片段必须在会话 surface 里出现过
  （去掉空白、统一弯直引号后比对）。编出来的片段返回 `{ kind: 'block' }`，`QUOTE_NOT_FOUND`，结果写明
  `nothing was saved`；surface 读不到时原样放行，查不了不会拦活。`lib/ptc/quote-check.js`，在
  `lib/publication/ptc.js` 挂载。

- `presets/ops-ptc.patch.yml` is derived from the installed host preset instead of anchored text edits
  (`lib/presets/preset-sync.js`), with `presets/ops-ptc.compatibility.json` recording the source sha256 and host
  version: `npm run preset:sync` re-derives, `npm run preset:check` exits 0 on match or a missing host, 1 on
  drift, 2 when nothing was recorded. The preset itself stays retired (`RETIRED_MODES`, `REGISTER_RETIRED_PRESETS`).
  `engines.dsh` and the DSH peer range widened to `>=0.2.2-rc.1 <0.3.0-0` (upstream #1056: the old `<0.2.3-0`
  excluded every 0.2.3 prerelease).
- 本地改动：`presets/ops-ptc.patch.yml` 改为从已安装宿主预设派生（`lib/presets/preset-sync.js`），
  `presets/ops-ptc.compatibility.json` 记源 sha256 与宿主版本：`npm run preset:sync` 重新派生，
  `npm run preset:check` 一致或无宿主 exit 0、漂移 exit 1、未记录 exit 2。预设本身仍退役
  （`RETIRED_MODES`、`REGISTER_RETIRED_PRESETS`）。`engines.dsh` 与 DSH peer 放宽到
  `>=0.2.2-rc.1 <0.3.0-0`（上游 #1056：旧范围 `<0.2.3-0` 把每个 0.2.3 预发布都排除）。

- Tool views are memoised per epoch (`lib/publication/registrar.js`: `definitionsOf`, invalidated on
  `internal/dispatch`) instead of rebuilding the whole table on every `tools/change` (upstream #1050 measured
  9.7 s per `view()` on 0.5.5), and teaching is gated on the step really publishing `run_code`
  (`lib/publication/ptc.js`, upstream #1045/#1046), with at most one fold probe per turn.
- 本地改动：工具视图按 epoch 缓存（`lib/publication/registrar.js` 的 `definitionsOf`，靠 `internal/dispatch`
  作废），不再每次 `tools/change` 重建整表（上游 #1050 在 0.5.5 实测单次 `view()` 9.7 秒）；教学只在
  「本步确实发布 `run_code`」时投递（`lib/publication/ptc.js`，上游 #1045/#1046），每 turn 至多探一次折叠。

- `batchingGuidance` shape notices are now latched per agent session instead of per turn: each of
  `bypass`, `plan` and `shape` delivers at most one notice, a compliant program no longer re-arms its
  category, and a new turn no longer resets the latches. This is a local fork change on top of the
  upstream 0.5.4 behaviour in `lib/ptc/batching-guidance.js`. Rationale: the same notice repeated on
  every regression is not read again, so its marginal value is zero while the context cost keeps being
  paid; only `forget()` (a fresh agent) restores the latches.

- The program-shape latch is now spent only when its notice actually reached the host: `observe()` reserves
  a category, `commit()` closes it, and a delivery that throws leaves the category armed so the next
  violating program retries the same notice. Before this change a single failed delivery silenced that
  category for the rest of the session with only a warning in the host log — observed as a `plan` notice
  that never appeared after a restart while `bypass` and `shape` kept speaking. Local fork change in
  `lib/ptc/batching-guidance.js` and `lib/publication/ptc.js`.

- 本地改动：闩锁只在提醒真正送达宿主后才关闭。`observe()` 只预占类别，`commit()` 才关闩锁；投递抛错时
  该类别保持上锁，下一条违规程序重试同一条文案。改动前一次投递失败会让该类在余下会话里彻底静默（宿主
  日志只有一条 warn）——实测表现是重启后 `plan` 再也不出现，而 `bypass`、`shape` 正常投递。
- The shell file-work classifier is now upstream 0.5.5's call site: `sites` is filtered to real `tools.*`
  dispatch sites and each shell call is classified by `literalShellFileWork` against its literal
  `command`/`script` argument, replacing the whole-program `SHELL_FILE_WORK` regex. Local fork change in
  `lib/ptc/batching-guidance.js`; this fork's per-session latch, `reserve`/`commit` delivery and revision
  `'3'` are unchanged. Rationale: the coarse regex accused any pipeline that merely mentioned `grep` or
  `head` while missing a real `echo hi > out.txt` write; the token classifier only accuses a command that
  actually reads or writes files (stdin filters are not file access).

- 本地改动：shell 文件工作的分类改用上游 0.5.5 的接法——`sites` 先过滤成真正的 `tools.*` 调用点，再对每个
  shell 调用用 `literalShellFileWork` 只看字面 `command`/`script` 串（stdin 过滤器不算文件访问），替换原先
  整程序扫的 `SHELL_FILE_WORK` 粗正则。改动只在 `lib/ptc/batching-guidance.js`；本地的会话级闩锁、
  `reserve`/`commit` 投递语义与 `BATCHING_GUIDANCE_REVISION = '3'` 不变。
- Failure receipts from the PTC projection now always carry a next step, and a generic worker sentence
  gains the concrete one: `ops_batch` failures name the retained `detailsRef` (page it with `ops_result`
  instead of retrying), `INVALID_ARGUMENT` distinguishes a pattern that failed to parse, a field the tool
  does not accept, a directory, and a relative root, `NOT_FOUND` and `IS_DIRECTORY` get their own step,
  and every `RESULT_UNKNOWN` branch plus the continuation-less `RESULT_PARTIAL` gets a code- or
  effect-based default (unknown effects warn against repeating a possible write). Local fork change in
  `lib/projections/ptc/outcome.js`. Rationale: the audit found the projection passed worker guidance
  through verbatim and authored none of its own, so any worker path that omitted `nextAction` left the
  model without a next step — 6 of 11 fabricated receipts in the deterministic matrix.

- 本地改动：PTC 投影层的失败回执现在一定带下一步。worker 只给了泛化句时，投影层补上具体那一句——
  `ops_batch` 失败会点出保留的 `detailsRef`（用 `ops_result` 翻页而不是重试）；`INVALID_ARGUMENT` 区分正则
  解析失败、工具不接受的字段、目录、相对路径；`NOT_FOUND` 与 `IS_DIRECTORY` 各有自己的下一步；三条
  `RESULT_UNKNOWN` 与「不完整且无续传」的 `RESULT_PARTIAL` 都有基于错误码或效果状态的兜底（效果未知时
  明确劝阻重复可能的写入）。改动只在 `lib/projections/ptc/outcome.js`。理由：审计发现投影层对 nextAction
  是纯透传、自己一句不生成，worker 哪条路径漏了，模型就在哪条路径上没有下一步——确定性矩阵 11 条人造
  回执里 6 条如此。
- Per-item receipts now carry the same next step as top-level failures, and retained counts survive the error
  branch: `ops_read_files` failing one file of a batch decorates that item's own `error.nextAction`
  (the top-level message only says to inspect each retained receipt), an incomplete traversal without a
  cursor now returns `coverage` built from the worker's `scannedFiles`/`matchedObserved`/`skipReasons`
  instead of dropping them, `coverage.scannedFiles` is omitted when the worker never scanned a directory
  (a row page no longer reports 0 as if it had), `coverage.matchedFrom` names the field `matchedCount` came
  from, and `error.detail.osError` exposes the OS error number without rewriting the OS-authored message.
  Local fork change in `lib/projections/ptc/outcome.js`; message text is left to upstream Rust.

- 本地改动：条目级回执与顶层失败共用同一套「下一步」逻辑，错误分支不再丢失已算出的覆盖信息。
  `ops_read_files` 批量里某个文件失败时，该条目自己的 `error.nextAction` 现在也带具体下一步（顶层文案
  只说「inspect each retained receipt」）；不可续传的不完整遍历改为从 worker 的 `scannedFiles`/
  `matchedObserved`/`skipReasons` 造 `coverage`，而不是丢掉；`coverage.scannedFiles` 在 worker 没有扫描
  目录时**省略**（行分页不再报 0 冒充「扫过」）；`coverage.matchedFrom` 指明 `matchedCount` 取自哪个字段；
  `error.detail.osError` 暴露 OS 错误号但不改写 OS 原文文案。改动只在 `lib/projections/ptc/outcome.js`，
  文案语言归上游 Rust。

- Cherry-picked from upstream 0.5.5 without merging the release: the Rust search-side diagnostics and
  paging (#867 `gap_examples`, `ENAMETOOLONG`/`ELOOP` classification, `INVALID_ARGUMENT`,
  `include_directories`, the `ops-files` wording and the `patterns.rs` shallow-scan reporting) plus the
  new or locally untouched JS modules `ptc/shell-file-work`, `adapter/dsh/runtime-version`,
  `projections/native/render`, `projections/ptc/canonical-schema`, `capabilities/file` and
  `integration/diagnostics`. The release is not merged wholesale because it edits files this fork
  rewrites (`presets/ops-ptc`, `settings/*`, `client/*`, `publication/ptc.js`, `ptc/batching-guidance.js`).
  Note: at merge time `ptc/shell-file-work.js` had no caller — upstream wires it inside its own
  `batching-guidance.js`, which this fork replaces — and this fork wired it into its own copy the same
  day, so shell/file classification now runs through the token classifier (see the bullet above).
- 从上游 0.5.5 挑拣并入、不整体合并：Rust 搜索侧的诊断与分页（#867 的 `gap_examples`、
  `ENAMETOOLONG`/`ELOOP` 分类、`INVALID_ARGUMENT`、`include_directories`、`ops-files` 文案与
  `patterns.rs` 浅扫描报告），以及新增或本地未改写的 JS 模块 `ptc/shell-file-work`、
  `adapter/dsh/runtime-version`、`projections/native/render`、`projections/ptc/canonical-schema`、
  `capabilities/file`、`integration/diagnostics`。上游该版本会改到本 fork 已重写的文件
  （`presets/ops-ptc`、`settings/*`、`client/*`、`publication/ptc.js`、`ptc/batching-guidance.js`），
  故不整体合并。注意：并入当时 `ptc/shell-file-work.js` 没有调用方——上游把调用写在自己的
  `batching-guidance.js` 里，而本 fork 换掉了那份文件——本 fork 当天就把它接进了自己那份，
  shell 文件工作分类现在走 token 分类器（见上一条）。

- `runtime/win32-x64/` now carries the official upstream `dsh-ops@0.5.5` prebuilt worker (sha256
  `47234117…d7fe`, 4103680 bytes), staged by hand because this host has no MSVC linker and cannot build
  Rust. The receipt's `version` must equal this package's version (`verifyPackagedWorker()` and
  `native-runtime check` both require equality); it reads `0.5.4-local.2`, and the real origin is
  recorded in the added `note` / `upstream_version` / `upstream_sha256` fields.
- `runtime/win32-x64/` 现搭载上游 `dsh-ops@0.5.5` 官方预编译 worker（sha256 `47234117…d7fe`，4103680
  字节）。本机没有 MSVC 链接器、无法自行编译 Rust，故手工暂存。回执的 `version` 必须等于本包版本
  （`verifyPackagedWorker()` 与 `native-runtime check` 都要求相等），真实来源记录在新增的
  `note` / `upstream_version` / `upstream_sha256` 字段里。
- Version is now `0.5.4-local.2` in `package.json`, `dsh-plugin.json` and `runtime/win32-x64/provenance.json`:
  the code carries 21 files and a worker from upstream 0.5.5, so a bare `0.5.4` no longer described it. The
  `darwin-x64`, `darwin-arm64` and `linux-x64` receipts stay at `0.5.4` — they describe those targets' own 0.5.4
  binaries, which this host never loads or verifies.
- A fetch-only `upstream` remote (`https://github.com/T-Auto/dsh-ops.git`) was added so the next sync is
  `git fetch upstream --tags` instead of fetching files by hand from unpkg and raw.githubusercontent. This
  repository has no push target.
- Upstream #887 was measured and not taken: the local `pool` still merges `config.allowedTools` unconditionally
  (`lib/publication/ptc.js:51`), but the waste it removes only exists when `gate.dynamic === false`, i.e. `ptc`
  mode with `dynamicTools` off (`lib/presets/builtin.js:47`, default true in `lib/presets/config.js:57`). This
  profile keeps dynamic loading on, so the change saves nothing here.
- 版本号改为 `0.5.4-local.2`（`package.json`、`dsh-plugin.json`、`runtime/win32-x64/provenance.json`）：代码里
  已有 21 个来自上游 0.5.5 的文件和 0.5.5 的 worker，光写 `0.5.4` 已经名不副实。`darwin-x64`、`darwin-arm64`、
  `linux-x64` 三份回执仍写 `0.5.4`——它们描述的是各自那份 0.5.4 官方产物，本机既不加载也不校验。
- 新增只读 `upstream` remote（`https://github.com/T-Auto/dsh-ops.git`），下次同步用 `git fetch upstream --tags`
  即可，不必再从 unpkg / raw.githubusercontent 逐个文件手动拉；本仓库没有任何 push 目标。
- 上游 #887 实测后不并入：本地 `pool` 仍无条件并入 `config.allowedTools`（`lib/publication/ptc.js:51`），但它
  省下的浪费只在 `gate.dynamic === false` 时存在，即 `ptc` 模式 + `dynamicTools` 关（`lib/presets/builtin.js:47`，
  默认 true 见 `lib/presets/config.js:57`）。本 profile 开着动态加载，故此处收益为 0。
- The upstream `main` Bash parse contract was taken: `lib/shells/prompt.js` exports `BASH_PARSE_CONTRACT`
  verbatim from upstream `src/shells/prompt.ts`, and both `lib/shells/tool.js` (standalone rung) and
  `lib/shells/host-tool.js` (host definition) splice that one constant where the old `Output is bounded with
  spill paths.` sentence stood, so the wording cannot drift between the two projections (#892). The model now
  reads: stdout/stderr.text may be partial — check `truncated` before parsing structured output; `spillPath`
  is optional, not a completeness guarantee. Offline verification: `node --check` plus 13 assertions in
  `verify-bash-contract.mjs`; regressions unchanged (batching latch 17/17, projections 11/11 + 6/6, worker
  cases 16/16). Runtime acceptance follows a host restart. The upstream `main` root-capability-guard work and
  `includeHidden` were deliberately not taken — see FORK-NOTES sections 13 and 14.
- 接入了上游 `main` 的 Bash 解析契约：`lib/shells/prompt.js` 导出 `BASH_PARSE_CONTRACT`（与上游
  `src/shells/prompt.ts` 逐字一致），`lib/shells/tool.js`（独立档）与 `lib/shells/host-tool.js`（宿主定义）两处
  描述都拼接这一个常量，替换原来的「Output is bounded with spill paths.」，防止两处措辞漂移（#892）。模型
  现在读到的是：stdout/stderr.text 可能是片段——解析结构化输出前先看 `truncated`；`spillPath` 可选，不保证
  完整。离线验证：`node --check` + `verify-bash-contract.mjs` 13 条断言全过；既有回归不变（闩锁 17/17、投影层
  11/11 + 6/6、worker 用例 16/16）。运行时验收在宿主重启后做。上游 `main` 的 root 能力守卫改动与
  `includeHidden` 刻意未接，理由见 FORK-NOTES 第十三、十四节。
- The local regression suites moved into the package: `bash test/local/run-all.sh` runs the per-session
  batching latch (17 assertions), the PTC outcome projection (11 + 6 assertions) and the worker case table
  (16 assertions, replayed against the packaged native worker). Fixtures carry `__REPO__`/`__WORKSPACE__`
  placeholders so nothing depends on the author's checkout path, and `test/local/.gitignore` keeps the
  replay artifacts (`out/`, `cases.resolved/`, `generated/`) out of the tree.

- 本地改动：回归测试搬进仓库。`bash test/local/run-all.sh` 一次跑完会话级闩锁（17 条）、PTC 投影层
  （11 + 6 条）与 worker 用例表（16 条，对着打包的 native worker 回放）。fixture 用 `__REPO__`/`__WORKSPACE__`
  占位符，不依赖作者本机路径；回放产物由 `test/local/.gitignore` 排除。
- `hideOfficialTools` now reaches the `ptc` preset. Its plan carries `nativeFiles: false`, so the reviewed
  catalogue never yielded its file entries and this fork shipped a visibility switch that hid nothing in PTC
  mode (`lib/publication/replacements.js` returns early on an empty target map). The PTC contribution is now
  derived from what the publication can actually serve: a resident PTC API, or a discoverable one a loader can
  select. Added `ptcFileTargets()` in `lib/consumer/replacements.js` and `modeReplacementTargets()` in
  `lib/presets/builtin.js`; `standard`, `minimal` and `cordis` keep their exact behaviour, the old
  `replacementTargets()` export keeps its signature and semantics, and an API with no servable counterpart
  (neither resident nor loadable) keeps its official tool instead of leaving the model without a search path.
  Covered by `test/local/hide-official.test.mjs` (20 assertions). Known remaining gap: the external-preset
  assembly path (`lib/integration/index.js:27`) still computes its file targets the native way and is not
  changed here.
- 本地改动：`hideOfficialTools` 现在对 `ptc` 预设也生效。PTC 的计划是 `nativeFiles: false`，替换目录在这条路径上
  永远给不出文件项，于是本 fork 的「隐藏官方工具」开关在 PTC 模式下什么都没隐藏（`lib/publication/replacements.js`
  遇到空表直接返回）。现在 PTC 的贡献只由「这个发布真的能提供什么」决定：常驻的 PTC API，或有 loader 能选中的
  可发现 API。新增 `lib/consumer/replacements.js` 的 `ptcFileTargets()` 与 `lib/presets/builtin.js` 的
  `modeReplacementTargets()`；`standard`/`minimal`/`cordis` 行为完全不变，旧的 `replacementTargets()` 导出签名与
  语义保持兼容；若某 API 既非常驻又没 loader（不可服务），就保留官方工具，而不是让模型失去搜索路径。断言见
  `test/local/hide-official.test.mjs`（20 条）。已知未修缺口：外部预设装配路径（`lib/integration/index.js:27`）
  仍按 native 方式算文件目标，本次不动。
- The shipped client bundle is checked against the sources it was baked from, and today it is older (F70/F447).
  `lib/client.js` is the only client artifact a host loads, so a source module can gain an import, an export or
  exist at all while the page keeps running whatever the module map on disk carries — the settings page cannot
  show the `ops-ptc` group switch for exactly that reason. A byte-exact rebake cannot be verified in this
  checkout: the sources are themselves transpiled JSX, no bundler is configured and `node_modules` is empty.
  The new `bin/check-client.mjs` therefore compares the structural contract — the module set, each module's
  import map, and the names each module exports — and reports three real differences today:
  `client/row-form.js`, `client/row-schema.js` and `settings/runtime-contract.js` import `../local/profile.js`,
  which the bake inlined instead of mapping, so `EXECUTOR_FALLBACK`, `keepGroups` and the rest froze at bake
  time. `npm run check:client` exits 1 while that stands. It is deliberately not part of `check-release`:
  only a machine with the bake toolchain can produce the fix. Tests in `test/local/client-bundle-drift.test.mjs`.
- 本地改动：出货的客户端 bundle 现在会与它的源文件对账，而今天就对不上（F70/F447）。宿主只加载 `lib/client.js`，
  所以某个源模块多了 import、多了导出、甚至整份新增，页面都可能还跑着盘上那份旧映射——设置页看不到 `ops-ptc`
  分组开关就是这么来的。本 checkout 无法验证「重新烘焙后字节一致」：源文件本身已是转译后的 JSX，没有配 bundler，
  `node_modules` 也是空的。为此新增 `bin/check-client.mjs`，改比结构契约：携带哪些模块、每个模块的 import 映射、
  每个模块导出的名字。它今天报出三处真实差异：`client/row-form.js`、`client/row-schema.js` 与
  `settings/runtime-contract.js` 都 import 了 `../local/profile.js`，而烘焙时是把这些常量内联进去的（没建映射），
  于是 `EXECUTOR_FALLBACK`、`keepGroups` 等就冻结在烘焙那一刻。`npm run check:client` 在这种情形下退出码为 1；
  它故意不接进 `check-release`——只有装了烘焙工具链的机器才能给出修复。测试在
  `test/local/client-bundle-drift.test.mjs`。
- `*.bak-*` copies no longer ride in the tarball (F69). `files` is an include list, so a negation
  inside it (`!**/*.bak-*`) changes nothing — 40 backups, 793 KB, were packed into every tarball,
  including a 92 KB `lib/client.js.bak-*` that reads exactly like the real bundle. `lib/`, `docs/`
  and `prompts/` now each carry an `.npmignore` with `*.bak-*`: npm applies it even when `files`
  decides the set, and it never packs the ignore file itself. The dry-run drops from 1220 files to
  1180 with no other file leaving; the backups themselves stay where they are.
- Packing a checkout that cannot rebuild its payload now says so (F68). `bin/prepack.mjs` read a
  missing `scripts/build.mjs` as "this is an unpacked package" (#713) and exited without a word, so a
  trimmed checkout shipped `lib/` exactly as it sat on disk with nothing said about it — including a
  stale client bundle. A checkout is recognised by `scripts/` being present (it is repository-only and
  never packed); when its build script is missing the pack still proceeds, but prints that `lib/` rides
  along as-is and names the gates that do apply: `npm run verify:release` and `npm run check:client`.
  Tests in `test/local/packaging-surface.test.mjs` cover the ignore mechanism against a real `npm pack`,
  the backup-coverage rule, and the three prepack cases (checkout without build, package without
  `scripts/`, build that runs or fails).
- 本地改动：`*.bak-*` 备份不再随包发布（F69）。`files` 是包含清单，在里面写 `!**/*.bak-*` 一点用都没有——
  每个 tarball 都带着 40 个备份、共 793 KB，其中 `lib/client.js.bak-*` 92 KB，读起来和真 bundle 一模一样。
  现在 `lib/`、`docs/`、`prompts/` 各带一个 `.npmignore` 写 `*.bak-*`：`files` 决定集合时 npm 仍会应用它，
  且它自己从不进包。dry-run 从 1220 个文件降到 1180，此外没有任何文件被排除；备份原地不动。
- 本地改动：打包一个无法重建产物的检出时，现在会说出来（F68）。`bin/prepack.mjs` 把「没有 `scripts/build.mjs`」
  读成「这是一个已解包的包」（#713），然后一声不响地退出，于是被裁剪过的检出会按盘上原样发出 `lib/`——其中可能是一份
  过期的客户端 bundle，而没有任何提示。现在「是不是检出」由 `scripts/` 是否存在判定（它只在仓库里有、从不进包）；
  检出缺构建脚本时打包照旧进行，但会打出「`lib/` 原样随包」并点明真正生效的门：`npm run verify:release` 与
  `npm run check:client`。测试在 `test/local/packaging-surface.test.mjs`，覆盖真实 `npm pack` 下的忽略机制、
  备份覆盖规则，以及 prepack 的三种情形（检出无构建、包无 `scripts/`、构建跑通或失败）。
- The Windows bash rung is `bashPath` or the pinned Niubash payload, and nothing else — the
  system-shell ladder it appeared to carry was unreachable, so `allowSystemShellFallback` could not
  change any answer on any platform (F344). `resolveBash` becomes `resolvePosixBash` with the
  win32-only gate gone; a configured path stays authoritative on both platforms, and the Windows miss
  sentence now quotes the pinned copy's own cause through `bashRemedy`, so a package the registry
  never published points at the registry-free provisioner instead of a generic line. The key is still
  accepted — `lib/config-updates.js` keeps forcing it to `false` for rows written before update 1,
  and rejecting it would take such a row down with it. Local fork change in `lib/shells/resolve.js`,
  `lib/config.js` and `lib/settings/preset-schema.js`; tests in
  `test/local/shell-resolution-platform.test.mjs`.
- 本地改动：Windows 的 bash 只有两条路——显式 `bashPath` 或随包的 Niubash 载荷，没有第三条（F344）。
  它看起来带着的那段系统 shell 阶梯在 win32 上永远到不了，所以 `allowSystemShellFallback` 在任何平台都
  影响不了结果。`resolveBash` 改成 `resolvePosixBash`，那把 win32 专属的门连同死分支一起删掉；显式配置的
  路径在两个平台都同样权威，而 Windows 的失败句现在会引用随包载荷自己的失败原因（`bashRemedy`），
  于是「注册表根本没发布过那个平台包」会指向免注册表的补装命令，而不是一句通用提示。键仍然接受——
  `lib/config-updates.js` 继续把 update 1 之前的行压成 `false`，直接拒收会把整行连同配置一起打掉。
  改动在 `lib/shells/resolve.js`、`lib/config.js` 与 `lib/settings/preset-schema.js`，测试在
  `test/local/shell-resolution-platform.test.mjs`。

- `lib/credential-policy.js`: the canonical and roots caches now carry an ancestor-chain fingerprint and recheck it before a hit. A spelling first judged harmless could then be replaced by a junction pointing into a denied root, and the memoised verdict kept denying nothing until the process restarted — the old comment admitted as much ("until the process restarts"). Recomputing is not the fix; rechecking is, because the hot path keeps its cache. Assertions: `ops-plugin-review/probe.mjs` case C8 (KNOWN before, FIXED after).
- `lib/credential-policy.js`：canonical 与 roots 两个缓存现在都带祖先链指纹，命中前先校验。原先一个先被判为普通路径的拼写，可以被换成指向拒绝根的 junction，而记忆化的结论会在进程重启前一直「什么都不拒绝」——旧注释自己写着 "until the process restarts"。修法不是重算，是校验：热路径仍然吃缓存。断言在 `ops-plugin-review/probe.mjs` 的 C8（改前 KNOWN，改后 FIXED）。

- `lib/authority-paths.js`: `canonicalAnchor` verifies its cached real path with a `stat` file index (measured 11.8 µs) and falls back to an ancestor-chain `lstat` fingerprint (119 µs) when the index is 0 or the path is unreadable — never to "no check at all". With a stale anchor, `fileWriteRoots()` and `inside()` agreed on a path the disk no longer had, so a write judged inside the workspace landed outside it. Same defect class as the credential caches, now the same rule.
- `lib/authority-paths.js`：`canonicalAnchor` 返回缓存前先用 `stat` 取文件索引校验（实测 11.8 µs），索引为 0 或路径不可读时降级为祖先链 `lstat` 指纹（119 µs）——**不允许退化成「完全不校验」**。锚点陈旧时，`fileWriteRoots()` 与 `inside()` 会对一个磁盘上已不存在的路径达成一致，于是判为「在 workspace 内」的写入落到 workspace 之外。与凭据缓存同源，现在同一条规则。

- `lib/config.js`: a rejected value is described by type and length instead of being echoed. `serverName must match [A-Za-z0-9_-]{1,32}, got "<the value>"` put that value into the text `settings/config-guard.js` shows the model, so a mistyped key holding a token travelled with it. Unknown keys still name themselves (a key name is not a secret) and enum lists still print.
- `lib/config.js`：被拒绝的值改为「类型 + 长度」，不再回显原文。`serverName must match [A-Za-z0-9_-]{1,32}, got "<值>"` 会把那个值带进 `settings/config-guard.js` 交给模型的文本里，某个误填了 token 的键就跟着泄露。未知键仍然点名（键名不是秘密），枚举清单仍然列出。

- `lib/client/detail.js`: the bundled-plugin check matched with `includes()`, so any id that merely contained `dsh-win-pwsh7` read as installed. `namesBundle()` now matches on component boundaries — the exact id, `id@version`, or one whole path segment — so `my-…-fork`, `x…` and `…x` no longer pass. The built `lib/client.js` was regenerated.
- `lib/client/detail.js`：「随包插件是否已安装」原先用 `includes()` 判，任何 id 只要含有 `dsh-win-pwsh7` 就算已装。改为 `namesBundle()` 按组件边界匹配：精确 id、`id@version`、或路径里的一个完整段；`my-…-fork`、`x…`、`…x` 都不再误判。产物 `lib/client.js` 已重建。

## [0.5.4] — 2026-11-11 — Patch release

- Fix `ops-ptc` silently losing batching guidance when an older profile replaces the whole bundle row config and omits the new mode section. The code now defaults `batchingGuidance` to true for `ops-ptc` only; explicit false still disables it, other modes remain off, and telemetry remains opt-in.
- 修复旧 profile 整行覆盖 bundle 配置且缺少新模式配置节时，`ops-ptc` 静默失去批量引导的问题。代码现在仅对 `ops-ptc` 默认开启 `batchingGuidance`；显式 false 仍可关闭，其它模式仍默认关闭，遥测仍需主动开启。

- CI: the three `validate-*` jobs are one `validate` matrix over the four shipped targets, and the Rust version is read from `native/rust-toolchain.toml` by a shared `.github/actions/setup` action instead of being written in eight places. The cargo cache is scoped per job, OS and architecture, holds dependencies only (no incremental state or workspace artifacts), is invalidated by a new toolchain or flags instead of accumulating old trees, and is saved only by pushes. `CI required` now judges `toJSON(needs)` directly instead of a second hand-kept list. The Linux leg stages the published musl worker before the suites run (`verify-gate.mjs --worker-target`), and `rust-lint` runs clippy for the Linux, Windows and macOS targets, which exposed an `unreachable_code` error in `ops-files` that only exists on macOS (fixed without a behaviour change). The three macOS FSEvents idle-stream tests, which failed on cold runners because they asserted an empty batch that FSEvents does not promise, now assert that no event lies inside the tree and that `recovery()` still answers caught-up.
- CI：三个 `validate-*` job 合并为覆盖四个发布目标的 `validate` 矩阵，Rust 版本由共享的 `.github/actions/setup` 从 `native/rust-toolchain.toml` 读取，不再在八处手写。cargo 缓存按 job、系统与架构隔离，只存依赖（不含增量状态与工作区产物），工具链或编译参数变化时整体失效而不是堆叠旧产物，且仅由 push 保存。`CI required` 直接对 `toJSON(needs)` 判定，不再维护第二份名单。Linux 腿在跑 suite 之前先 stage 发布用的 musl worker（`verify-gate.mjs --worker-target`），`rust-lint` 对 Linux、Windows、macOS 三个 target 跑 clippy，并因此发现 `ops-files` 里一处只在 macOS 上存在的 `unreachable_code` 错误（已修复，行为不变）。三个 macOS FSEvents 空闲流测试此前断言“batch 必须为空”，而 FSEvents 并不承诺这一点，冷启动的 runner 上会失败；现改为断言树内没有任何事件，且 `recovery()` 仍判定为已追平。

## [0.5.3] — 2026-11-11 — Patch release

- The batch trigger now analyses the **root `run_code` program text** instead of counting repeated writes. Three independently latched categories — `bypass` (file work through the shell or `node:fs`), `plan` (no `// plan:` on the first physical line) and `shape` (a single operation in its own round trip) — each speak once per turn; a program that complies re-arms its category, so a regression inside the same turn speaks again, with no per-turn cap. Only the root call is inspected, delivery priority is `bypass` → `plan` → `shape`, and the notice rides the triggering result as `additionalContexts` without changing the tool value, its content or the system prompt.
- 批量触发器改为分析**根 `run_code` 的程序文本**，不再统计重复写路径。三类独立锁——`bypass`（用 shell 或 `node:fs` 做文件工作）、`plan`（第一物理行没有 `// plan:`）、`shape`（一次往返只做一件事）——每类每轮各发言一次；某类一旦合规即解锁，同一轮内先改对再退回仍可再次提醒，且不设每轮条数上限。只检查根调用，投递优先级为 `bypass` → `plan` → `shape`，提醒以 `additionalContexts` 附在触发调用自身的结果上，不改工具值、正文与系统提示词。
- The teacher trajectory is now a full procedure: the first-line `// plan:` directive with both `;` and the full-width `；` as separators, the dependency split, the load-before-call step (`ops_load_sdk` takes effect on the next program), four copyable trajectories that use the OPS file APIs instead of the shell, the 128-dispatch ceiling and the common-mistake table.
- 教师轨迹补全为完整流程：首行 `// plan:` 指令（`;` 与全角 `；` 均可作分隔符）、按依赖拆分、先加载再调用（`ops_load_sdk` 在下一个程序生效）、四条改用 OPS 文件 API 而非 shell 的可照抄轨迹、单程序 128 次派发上限，以及常见错误表。
- Fix the one-time teaching latch: the lesson is spent only once it appears as a durable `user/message`. The step-tail provider no longer latches on its own return value, so a batch withdrawn before admission (cancellation, rejection, failed request preparation) leaves the next accepted batch free to teach it again instead of silently skipping the lesson for the whole session.
- 修复一次性教学闩锁：教学只有在真正出现持久 `user/message` 时才算兑现。step-tail provider 不再在自己的返回值上置位，因此因取消、拒绝或请求准备失败而撤回的批次不会消耗它，下一个被接受的批次仍会教学，不会整会话静默跳过。
- Add the YAML-only `batchingTelemetry` row switch (default `false`): one structured log line per delivered notice, e.g. `dsh-ops batching: turn=3 category=plan plan=1 bypass=0 shape=2 total=3`. Observation only — no context, no message, no new dependency.
- 新增 YAML-only 模式行开关 `batchingTelemetry`（默认 `false`）：每投递一条提醒打印一行结构化日志，例如 `dsh-ops batching: turn=3 category=plan plan=1 bypass=0 shape=2 total=3`。只做观测——不产生上下文、不发消息、不引入新依赖。
- Remove the repeated-write detector and the `wrapDispatch` interceptor it required on the shared file lease, so the shared dispatch identity is untouched again.
- 移除重复写检测，以及它给共享文件租约加的 `wrapDispatch` 拦截器，共享派发的身份恢复原样。
- Windows Niubash selection no longer hashes the payload. Each mode consumer, the settings page and `ops_status` hashed the source and the prepared copy (about 893 MiB, faces included) synchronously on the host thread, so one default mount of four modes stalled for seconds. Selection now checks only that each pinned file is present with its pinned size, reads no contents and writes nothing; bytes are still hashed where they enter the machine (package build and `provision-shells --bash`). The prepared runtime is built asynchronously at the first Bash call, once per process, and its publication backoff no longer blocks the event loop. Files the shell writes into its state directories no longer mark the prepared copy damaged and force a full rebuild.
- Windows Niubash 选择阶段不再哈希载荷。此前每个模式消费者、设置页和 `ops_status` 都会在宿主线程上同步哈希源载荷与准备副本（含 face 约 893 MiB），默认四个模式挂载一次就卡数秒。选择现在只检查每个固定文件存在且大小一致，不读取内容、不写文件；字节仍在进入本机时哈希（打包构建与 `provision-shells --bash`）。准备运行时改为进程内第一次 Bash 调用时异步构建一次，发布退避不再阻塞事件循环。Shell 写入启动目录的文件不再使准备副本被判为损坏而整份重建。
- Prepared-version retirement (online, and offline `cache reclaim --kind exec-tree`) removes an already `.retired-` sibling in place instead of renaming it again. Two hosts cleaning up at once could split one tree across two names, and `rmSync(force)` reported success for the half it no longer found, leaking the rest.
- 准备版本退役（在线退役与离线 `cache reclaim --kind exec-tree`）对已是 `.retired-` 的兄弟目录改为原地删除，不再二次改名。两个宿主同时清理时可能把一棵树拆到两个名字下，而 `rmSync(force)` 对找不到的那一半照样报告成功，剩余部分因此泄漏。
- Add the `global.forceDefaultOpsPtc` bundle switch (default true): while the `dsh-ops` row is enabled and the `ops-ptc` preset registered, it forces the profile's default preset to `ops-ptc` at runtime by writing `selectedDefault` through the host settings service (the settings-page mechanism, overriding a manual choice). Turning the switch off, disabling or unloading the row restores the value captured before forcing, or the host `config.default` (the official default) when nothing was captured or the captured value is `ops-ptc`. The forced default persists through the host settings layer into the profile patch and survives a restart; saving another switch on the row re-confirms it, and a failed registration never forces while best-effort restoring a leftover forced default. A missing settings service or a failed write only logs a warning.
- 新增 bundle 总开关 `global.forceDefaultOpsPtc`（默认 true）：`dsh-ops` 行启用且 `ops-ptc` 预设注册成功时，在运行时通过宿主 settings 服务把 `selectedDefault` 写成 `ops-ptc`，强制新会话默认使用该预设（与设置页同一机制，会覆盖手动选择）。关闭开关、禁用或卸载插件行时恢复强制前捕获的值；未捕获或捕获值本身是 `ops-ptc` 时回退宿主 `config.default`（官方默认）。强制值经宿主设置层持久化到 profile patch，重启后保持；保存该行其它开关会重新确认；注册失败不强制，仅尽力回退残留默认。宿主 settings 服务缺失或写入失败只记 warning。
- Describe the `OPS (PTC)` preset in Chinese: "代码驱动的 PTC 工具面，由 dsh-ops 的 ops_* 工具扩展。" The name stays `OPS (PTC)`; the generated fragment and its sync script carry the new description.
- `OPS (PTC)` 预设描述改为中文「代码驱动的 PTC 工具面，由 dsh-ops 的 ops_* 工具扩展。」，名称仍为 `OPS (PTC)`；生成片段与同步脚本同步该描述。

- Add the `ops-ptc` enhanced preset as the fifth built-in mode. `dsh-ops` registers it at apply time through the host agent preset registry from the shipped `presets/ops-ptc.patch.yml` loader fragment (parsed by the host's `loadOverlayPatches`), not from a bundle patch or a plugin-manager row; the merged row gains an `ops-ptc` section with the same typed PTC surface, and compaction stays the official `compaction-basic`.
- 新增第五个内置增强模式 `ops-ptc`：`dsh-ops` 在 apply 时通过宿主预设注册表注册它，定义来自随包片段 `presets/ops-ptc.patch.yml`（由宿主 `loadOverlayPatches` 解析），不再是 bundle patch 或插件管理器行；单行配置新增 `ops-ptc` 分区并发布同一套类型化 PTC 工具面，压缩沿用官方 `compaction-basic`。
- Fix `ops-ptc` preset ownership: drop the old bundle-layer wiring (the fragment is no longer a bundle patch and the default is no longer a static `agent-preset-registry` override), so the preset is a runtime registration that lives and dies with the `dsh-ops` row and a missing or rejected fragment only warns while the tools keep working. Default handling now lives in the explicit `global.forceDefaultOpsPtc` switch; with the switch off, a manually set `ops-ptc` default must be switched before disabling that row or new sessions cannot resolve the preset.
- 修正 `ops-ptc` 预设归属：移除旧的 bundle 层接线（片段不再作为 bundle 补丁，默认也不再用静态 `agent-preset-registry` 覆盖），预设改为随 `dsh-ops` 行启停的运行时注册，片段缺失或注册被拒只告警、工具面照常工作。默认处理改由显式的 `global.forceDefaultOpsPtc` 开关负责；开关关闭时，手动设成 `ops-ptc` 的默认仍须先切换再禁用该行，否则新会话解析不到预设。
- Move the batch-call guidance to the editable English `prompts/batching-guidance.md`, delivered from that one file: a lesson once in the session's first accepted user-message batch (logged history, visible to the first request, never the system prompt), plus the shape notices described by the entry above; the prompt prefix and tool schemas stay unchanged, and an unreadable file skips delivery instead of failing the call. Progressive disclosure under `ops-ptc` still follows `dynamicTools` (mode switch AND bundle switch), and loaded APIs appear only on the next model step.
- 批量调用提示改为可编辑的英文外置文件 `prompts/batching-guidance.md`，统一从该文件投递：会话首个被接受的用户消息批次里教学一次（进入历史、模型第一条请求可见、不改系统提示词），另加上一条所述的形状提醒；系统提示词前缀与 tool schema 不变，文件读不到时跳过投递而不影响调用。`ops-ptc` 的渐进式披露仍由 `dynamicTools`（模式开关与 bundle 总开关的与门）控制，新加载的 API 只在下一模型步骤可见。

- The package no longer ships the duplicate `README.zh.md`; `README.md` is the Chinese readme and `README.en.md` the English one.
- 发行包不再包含重复的 `README.zh.md`：`README.md` 即中文说明，`README.en.md` 为英文说明。

- Run Niubash preparation/security suites in the parallel pool using their private prepared copies; only the prepack consumer remains exclusive. Reduce the cold-payload watchdog and Windows release-gate budget from 600 to 300 seconds, retaining explicit overrides and ample headroom above the measured cold setup.
- Niubash 准备与安全套件使用各自 prepared 副本进入并行池，仅 prepack consumer 保持独占；完整载荷看门狗与 Windows 发布门禁预算从 600 秒调为 300 秒，保留显式覆盖，并为实测冷启动保留充分余量。

- Windows publication now distinguishes genuine sharing/lock conflicts from unsupported exFAT locks and preserves unrelated IO errors instead of fabricating `REVISION_CONFLICT`. Volumes without named-stream/ACL support preserve available basic metadata with `metadataWarnings`; source metadata that is present but unsupported still fails closed (#800).
- Windows 发布错误现在区分真实的共享/锁冲突、exFAT 不支持的锁及其他 IO 错误，不再伪造 `REVISION_CONFLICT`。不支持命名流/ACL 的卷会保留可用基本元数据并返回 `metadataWarnings`；源文件确有不受支持的元数据时仍闭锁拒绝（#800）。
- `stat`, `copy`, `move` and `remove` compute SHA-256 revisions by streaming, so revision checks no longer impose the 32 MiB whole-content buffer limit. Hex inspection seeks for its requested window instead of materializing the file; content-holding operations retain explicit size errors, and an unsupported inspect `encoding` is an `INVALID_ARGUMENT` naming that field.
- `stat`、`copy`、`move` 与 `remove` 改为流式计算 SHA-256 revision，不再受 32 MiB 完整内容缓冲限制。hex 检查按请求窗口定位读取，不再物化整个文件；必须持有内容的操作保留明确的大小错误，不支持的 inspect `encoding` 改为指明该字段的 `INVALID_ARGUMENT`。
- Search depth overflow now skips only the affected subtree and records `skipReasons`, while entry/file budget stops also record their cause. Blank glob entries name their index, grep pattern/limit errors are distinct, and directory replace records permission-denied reads and continues eligible neighbors while lock, staging and publication denials still fail (#796, #797).
- 搜索深度超限现在只跳过对应子树并记录 `skipReasons`，目录项/文件预算停止也会记录原因。空白 glob 条目会指明索引，grep 的 pattern 与 limit 错误分别报告；目录 replace 会记录读取权限拒绝的路径并继续处理其他合格文件，更新锁、暂存与发布阶段的权限拒绝仍使调用失败（#796、#797）。
- Read-only file/result worker deadlines, caller cancellation, lossy output and nonzero exits now report `effectState: none` with `TIMEOUT`, `ABORTED`, `OUTPUT_LIMIT` or `EXECUTOR_UNAVAILABLE` as appropriate; signal death remains `RESULT_UNKNOWN` without implying mutation. Mutating calls retain uncertainty. Bash preparation that never returned a process handle likewise reports no effects and keeps its failure-specific retry advice.
- 只读文件/结果 worker 的真实截止、调用方取消、输出丢失与非零退出现在报告 `effectState: none`，分别使用 `TIMEOUT`、`ABORTED`、`OUTPUT_LIMIT` 或 `EXECUTOR_UNAVAILABLE`；信号死亡仍为 `RESULT_UNKNOWN`，但不暗示发生写入。写入调用仍保留不确定性。Bash 准备在返回进程句柄前失败时同样报告无效果，并保留按失败类别给出的重试建议。
- `write_file`/`edit_file` descriptions and bilingual contracts now state the effective 2 MiB request budget, and oversized writes name `content` and advise splitting. Bash guidance requires background jobs for long-running/daemon starts and notes that `job_kill` terminates the job's process tree.
- `write_file`/`edit_file` 说明及双语契约现在标明实际的 2 MiB 请求预算，超大写入错误会指明 `content` 并建议拆分。Bash 指引要求长时间运行进程/守护进程使用后台任务，并说明 `job_kill` 会终止该任务的进程树。

- If another profile with a different Niubash pin retires the selected runtime, recover it once on the next call from its selected verified source without retiring other pins. Online retirement leaves other hashes' in-progress staging directories for offline cleanup.
- 同一 DSH_HOME 的另一 profile 使用不同 Niubash pin 并退役所选运行时时，下次调用从原选定的已验证源恢复一次，不退役其他 pin；在线退役保留其他哈希构建中的 stage 目录，交由离线回收。

- Retire obsolete prepared Niubash versions, broken/retired leftovers and same-hash staging leftovers after successful selection: rename each exact namespace directory once before best-effort deletion, leave busy versions for later, and keep unrelated paths untouched. `cache status/reclaim --kind exec-tree` also covers non-current prepared versions, never the current hash.
- 成功选择 Niubash 后退役旧准备版本及 broken/retired 和同哈希 stage 残留：仅处理精确命名空间目录，先尝试改名一次再尽力删除，保留繁忙版本待后续清理，不碰无关路径；`cache status/reclaim --kind exec-tree` 同样覆盖非当前准备版本，绝不回收当前哈希。

- Prepare Windows Niubash once per frozen manifest hash under `DSH_HOME`, copying the source without hardlinks and publishing command faces plus startup directories atomically. Calls reuse the prepared runtime outside the workspace and retain host confinement, without per-call execution trees, hashing, seals, receipts or disposal. `DSH_OPS_EXEC_ROOT` and `NIUBASH_VERIFY=deep` no longer configure execution; the former remains available only to discover legacy trees for offline reclamation (#817).
- Windows Niubash 按冻结清单哈希在 `DSH_HOME` 中一次性准备：复制源载荷但不建立源硬链接，预生成命令 face 与启动目录后原子发布。每次调用复用工作区外的准备运行时、保留宿主约束，不再创建执行树、哈希、封印、写收据或释放副本。`DSH_OPS_EXEC_ROOT` 与 `NIUBASH_VERIFY=deep` 不再配置运行行为；前者仅为离线回收发现旧执行树保留（#817）。

- Bound Windows first-preparation publication rename backoff to 10 seconds for temporary scanner sharing refusals only; preserve explicit publication diagnostics and never retry commands.
- Windows 首次准备发布时，仅对扫描器临时共享拒绝的目录 rename 退避最多 10 秒，保留明确发布诊断，绝不重试命令。
- Repair a damaged prepared Niubash version once at selection: move it aside, rebuild from the verified source, clean the old version best-effort, and report both causes if fresh preparation fails.
- 准备后的 Niubash 版本损坏时，在选择阶段移走旧目录并从已验证源载荷重建一次，尽力清理旧版本；新准备仍失败时同时报告两次错误。
- Reclaim incomplete legacy Niubash execution trees without requiring a completed execution receipt; verify every existing payload member, clear legacy deny ACEs/read-only attributes, and retain unknown contents. Offline confirmation is still required (#808).
- 回收不完整的旧 Niubash 执行树时不再要求完整执行收据；核验每个现存载荷成员，解除旧 deny ACE/只读属性，保留未知内容，仍要求明确离线确认（#808）。
- Official read/glob/grep declarations now yield to an admitted OPS replacement in the same model step, sharing the source's conditional admission rather than publishing both and refusing official calls with `MODE_REPLACEMENT`. When the counterpart is unavailable, official fallback keeps its schema and execution callbacks and respects existing restrictions; an unlinked host scope leaves the original official definitions untouched (#787).
- 官方 read/glob/grep 与 OPS 替代工具现在按同一模型步骤的准入结果互斥声明，不再同时发布后以 `MODE_REPLACEMENT` 拒绝官方调用；替代工具不可用时，官方回退保留原 schema 和执行回调，并遵守已有工具限制；宿主作用域关联失效时保留官方原始定义（#787）。
- Publication diagnostics distinguish stale or unadmitted definitions (`PUBLICATION_IDENTITY_MISMATCH`) from missing or conflicting dispatch grants (`PUBLICATION_GRANT_UNAVAILABLE`), without changing authorization boundaries or claiming a root-cause fix for #784.
- 发布诊断区分过期或未准入的定义（`PUBLICATION_IDENTITY_MISMATCH`）与缺失或冲突的分派授权（`PUBLICATION_GRANT_UNAVAILABLE`）；不改变授权边界，也不将诊断改进宣称为 #784 根因修复。
- Retain explicit create-only `expectedRevision: "absent"` guidance in compact tool help and refresh deferred-tool security/regression fixtures (#817).
- 精简工具说明时保留 create-only 所需的 `expectedRevision: "absent"` 明示，并同步延迟加载工具的安全与回归测试夹具（#817）。

- Reduce per-request tool overhead: Standard/Cordis keep only inspect/glob/grep resident, with read_files/result discovered on demand; PTC initially keeps inspect and load_sdk, with result loadable on demand even when allowedTools is empty. Replace always-resident capability directories with one-line loader pointers and remove prompt/schema repetition without changing argument defaults, limits, paging completeness or authority checks (#817).
- 减少每请求固定工具开销：Standard/Cordis 仅常驻 inspect/glob/grep，read_files/result 按需发现；PTC 初始仅保留 inspect 与 load_sdk，即使 allowedTools 为空仍可按需加载 result。常驻能力目录改为一行加载器指引，删除提示词与 schema 的重复说明，不改变参数默认值、限额、分页完整性或权限检查（#817）。
- Give CPU-bound test compilers, packers and fixture checks a shared 120-second subprocess budget so parallel-load contention is not mistaken for a hang; the CI suite watchdog remains in force and no failure is retried.
- 测试中的编译器、打包器和 fixture 检查统一使用 120 秒子进程预算，避免把并行负载争用误判为挂死；保留 CI 套件 watchdog，失败不重试。

- Run test suites in a bounded worker pool with isolated processes/homes, buffered output, per-suite timings and a slowest-ten summary; `DSH_OPS_TEST_JOBS=1` restores serial execution. Only the Niubash consumer stays exclusive because prepack rebuilds shared `lib/`; preparation and security suites use private prepared copies and run with the pool. Cache CLI fixtures use unique scratch directories across runs. Remove timeout retries and avoid repeating the plugin build and manifest validation inside the release gate.
- 测试套件改为有界并行，保留独立进程与临时 home，整块输出每套结果、耗时和最慢十套；`DSH_OPS_TEST_JOBS=1` 可恢复串行。仅 Niubash consumer 因 prepack 重建共享 `lib/` 保持独占；准备与安全套件改用各自 prepared 副本，可进入并行池。缓存 CLI fixture 使用跨运行唯一的 scratch 目录；删除超时重试，并去掉发布门禁内重复的插件构建与 manifest 校验。

- Unsealing an execution tree no longer skips a file whose Windows `dev:ino` matches another member's. That key is not unique on Windows, so a skipped file stayed read-only, could not be removed, and left the whole tree behind in the temp directory; a repeated `chmod` on a genuinely shared inode is harmless (#804).
- 解封执行树时不再按 `dev:ino` 跳过文件：该键在 Windows 上并不唯一，被跳过的成员会一直只读、删不掉，进而把整棵树留在临时目录里。对真正共享的 inode 重复 `chmod` 无害（#804）。
- A hardlink clone the filesystem refuses with `UNKNOWN` now rebuilds the tree as copies. Windows reports the per-inode link limit under that single code, so the five-code fallback gate never matched and every Bash call failed until the condition cleared on its own; the fallback now also records the payload's highest link count so the ceiling is visible next time (#804).
- 硬链接克隆遇到 `UNKNOWN` 失败时改为重建为复制副本。Windows 把 inode 链接上限归到这一个错误码下，此前五码白名单永远匹配不到，复制兜底不触发，每次 Bash 调用都会失败，只能等外部条件自行消失；现在回退还会记录 payload 的最高链接数，下次能直接看出是否触顶（#804）。
- A Bash/Niubash preparation failure now shows the link-count paragraph only when the failure itself carries a link-count signature, and that paragraph no longer tells an installation already on 0.5.2 to upgrade to 0.5.2. Every other unclassified failure keeps its own reason and falls through to the default text (#805).
- Bash/Niubash 准备失败现在只在错误本身带 link-count 特征时才显示那段说明，且该段不再要求已经运行 0.5.2 的安装去升级到 0.5.2；其余未分类失败保留自身原因、走默认文案（#805）。
- A Bash slot whose executor never resolved now says so in the prompt instead of rendering an empty section: the notice quotes the resolution `source` and `detail` (which already ends with the deployment remedy), points file work at the OPS file tools, and refuses to imply that swapping shells is a repair. Official PowerShell is still never hidden while Bash is unavailable.
- Bash 执行器未能解析时，提示段落不再留空，而是明确说明不可用：引用解析结果的 `source` 与 `detail`（后者已含部署侧修复办法），指明文件读写应走 OPS 文件工具，并明确不得以换 shell 充当修复；Bash 不可用时官方 PowerShell 仍绝不被隐藏。
- Load `@deepseek-ai/dsh-scope` from the copy the running host resolves. A bundle that hoists its own copy into the profile tree used to shadow the host's, so scope contexts read as unscoped and creating a session failed with `Publication scope must match its registration context` (#752). The adapter resolves the host entry's copy, then the profile layer, then the bare specifier.
- 从宿主实际解析到的那份 `@deepseek-ai/dsh-scope` 加载 scope 助手。某个 bundle 把副本提升进 profile 目录树时会遮蔽宿主那份，作用域上下文读不到标签，新建会话报 `Publication scope must match its registration context`（#752）。adapter 依次从运行入口、profile 层、最后才是裸导入解析。

## [0.5.2] — 2026-11-08 — Patch release

- Fix concurrent Windows Niubash preparation by verifying stable file identities instead of shared hardlink counts; retain preparing trees through disposal without replacing the zero-copy path or reverting 0.5.1's bounded retention.
- 修复 Windows Niubash 并发准备：以稳定文件身份而非共享硬链接计数校验，准备中的执行树参与释放协调；保留零拷贝路径和 0.5.1 的有界保留修复。
- Allow the merged settings row to persist and clear the selected Git Bash path in all four built-in modes.
- 合并设置行可在四种内置模式中保存、清除选定的 Git Bash 路径。
- Offline execution-cache reclamation discovers configured/same-volume roots and clears the verified tree's read-only/deny-delete seal before removal; Niubash failures give specific recovery commands instead of promising a retry fixes every failure.
- 离线执行缓存回收覆盖显式及同卷根目录，删除前解除已验证树的只读/拒绝删除封印；Niubash 故障提供具体恢复命令，不再笼统承诺重试可修复。

## [0.5.1] — 2026-11-08 — Patch release

- Bound temporary-resource growth through ownership ledgers, deferred result-cache cleanup and explicit cache reclamation; preserve data-bearing snapshots and user content. Host output spills now have bounded retention rather than accumulating indefinitely.
- 通过归属台账、结果缓存延迟清理与显式缓存回收约束临时资源增长，保留含数据的快照与用户内容；宿主输出 spill 采用有界保留，不再无限积累。
- Packing an installed package no longer requires repository-only build scripts; source checkouts still build and verify their payload before packing.
- 从已安装包重新打包不再依赖仓库专用构建脚本；源码检出打包前仍执行构建与载荷校验。
- Include the integrated cross-platform index/query work and its verified Windows, Linux and macOS correctness fixes; the Windows MFT source remains opt-in.
- 包含已集成的跨平台索引/查询及经过验证的 Windows、Linux、macOS 正确性修复；Windows MFT 来源仍须显式开启。

- `ops_grep` gains `outputMode: "definitions"`: it returns only the lines where the matched identifier is declared (function, method, type, variable, macro), classified lexically in the native worker — no parser, no new dependency, same no-follow/credential/limit boundaries. `matched` counts every matching line and `total` the returned declarations, so a complete scan reports how many references it withheld; `multiline` and context flags are refused in this mode.
- Add `dsh-ops cache status|reclaim`: report every temporary resource OPS can reproduce — kept provision downloads, Niubash staging/previous siblings, quarantined Bash IPC generations, audit-store writer temporaries and per-call execution trees — with per-row ownership evidence, `deleted`/`kept`/`unverified` decisions and byte totals. It previews by default, refuses `--yes` without `--all-hosts-stopped`, and never deletes on a name pattern, mtime or dead PID.
- Failed provision downloads are registered under `<DSH_HOME>/dsh-ops/pending/` and reclaimed under a count/byte/age budget; a shell version is unpacked and verified in a staging sibling and only then renamed into place, so a failed or interrupted install leaves the previous version usable and no half-unpacked tree.
- Niubash staging and previous siblings are verified before use: a complete staged tree is reused, a complete previous tree is restored when the target is missing, and trees that do not verify are kept. A refused previous-tree removal no longer reports a completed install as failed.
- Offline Bash IPC cleanup reclaims quarantined copies beyond the newest two; audit-store `.tmp` writer files are swept when the store is opened for writing.
- `ops_grep` 新增 `outputMode: "definitions"`：只返回匹配标识符处于声明位置的行（函数、方法、类型、变量、宏），由 native worker 做词法判定——不引入解析器与新依赖，沿用 no-follow/凭证/限额边界。`matched` 计所有匹配行、`total` 计返回的声明行，完整扫描可据此知道略过了多少引用；该模式拒绝 `multiline` 与上下文参数。
- 新增 `dsh-ops cache status|reclaim`：报告 OPS 可再生的全部临时资源（保留的 provision 下载、Niubash staging/previous 兄弟目录、被隔离的 Bash IPC generation、审计写入临时文件和每调用执行树），逐项给出来源证据、`deleted`/`kept`/`unverified` 决策与字节数。默认预览，缺少 `--all-hosts-stopped` 时拒绝 `--yes`，绝不按名字、mtime 或死 PID 删除。
- 失败的 provision 下载登记到 `<DSH_HOME>/dsh-ops/pending/` 并按数量/字节/年龄预算回收；shell 版本先在 staging 兄弟目录中解包校验、再 rename 就位，失败或中断不再留下半解包目录，也不再破坏旧版本。
- Niubash 的 staging/previous 兄弟目录先验证后使用：完整 staging 直接复用、target 缺失时用完整 previous 恢复、无法验证的保留；删除 previous 失败不再把已完成的安装报成失败。
- 离线 Bash IPC 清理会回收最新两份之外被隔离的副本；审计存储以写模式打开时清扫 `.tmp` 写入残留。
- The per-call Niubash execution root now follows the payload's volume on Windows. When `DSH_OPS_EXEC_ROOT` is unset and `os.tmpdir()` sits on another volume, the clone is created below `<payload volume>\dsh-ops-exec`, and the default configuration keeps the zero-copy hardlink path instead of silently falling back to copying 785 MiB per call. That directory must be a real directory the current account owns — a junction, a directory owned by another account, or a path overlapping the payload is refused and the call falls back to the temp directory with the reason reported; an explicit `DSH_OPS_EXEC_ROOT` is validated the same way but fails loudly instead of being silently replaced. POSIX paths always reduce to one volume root, so a tmpfs `/tmp` still needs an explicit `DSH_OPS_EXEC_ROOT`.
- 每次调用的 Niubash 执行根在 Windows 上改为跟随载荷所在卷：未设置 `DSH_OPS_EXEC_ROOT` 且 `os.tmpdir()` 与之不同卷时，克隆改在 `<载荷所在卷>\dsh-ops-exec` 下创建，默认配置因此保持零拷贝硬链接路径，而不是静默回退为每次调用复制 785 MiB。该目录必须是当前账户拥有的真实目录——重解析点、被其他账户拥有的目录、或与载荷路径重叠时会被拒绝，调用回退到临时目录并报告原因；显式设置的 `DSH_OPS_EXEC_ROOT` 走同样校验，但会直接报错，不会被静默替换。POSIX 路径一律归约为同一个卷根，因此 tmpfs 上的 `/tmp` 仍需显式设置 `DSH_OPS_EXEC_ROOT`。
- Fixed the stale `niubash-consumer` assertion that still expected `all 10 checks passed` after `niubash-security-host` grew to 11 checks, which failed every full-gate run.
- 修正 `niubash-consumer` 中过时的断言：`niubash-security-host` 增至 11 项检查后，consumer 仍断言 `all 10 checks passed`，导致完整门禁必挂。
- An execution root below the workspace now clones by copy instead of hard links. The host sandbox labels the workspace tree with an inheritable Low mandatory label; a hard-linked payload would export that label onto the shared file object, and every later `niu.exe` image would run at Low integrity — full access included, where an unconfined shell must be able to write a Medium directory.
- 位于工作区之下的执行根改为复制克隆而不是硬链接：宿主沙箱会给工作区树打上可继承的 Low 强制标签，硬链接会把该标签带到共享文件对象上，之后每次 `niu.exe` 镜像都会以 Low 完整性运行——包括 full access，而不受限的 shell 本应能写 Medium 目录。

- Every merge gate is now a real gate. `validate-windows`, `validate-macos-intel` and `tools-trial` lost `continue-on-error` and joined `CI required`'s `needs` and failure loop; the bench smoke moved to `benchmark-gates.yml` (dispatch + monthly schedule) so `ci.yml` has no non-blocking job; `node-floor` runs on Linux and Windows; a new `rust-lint` job gates `cargo fmt --check` and `clippy -D warnings` on the pinned 1.97.1 toolchain (`native/rust-toolchain.toml`). `scripts/check-workflows.mjs` now states the blocking topology in one place (`EXPECTED_BLOCKING`) and fails when a job is unclassified, when `needs` disagrees, or when a failure-loop entry is missing; timeouts are tightened from measured p99.
- Publishing is immutable. The release `gate` refuses a tag that was force-moved away from the built commit, requires a successful `CI required` check on the tagged commit, runs the same `verify-gate.mjs` as CI (restoring the skip-is-not-a-pass assertions and running the Niubash payload suites instead of skipping them), and `publish` only appends missing assets — no `--clobber`. `v0.5.0`'s four tag moves and post-publication asset replacement are the accident this prevents. The ruleset template also carries a merge queue, applied by the idempotent `scripts/apply-ruleset.mjs`.
- 每个合并门禁都成为真正的门禁：`validate-windows`、`validate-macos-intel`、`tools-trial` 去掉 `continue-on-error` 并加入 `CI required` 的 `needs` 与失败判定循环；bench smoke 移到 `benchmark-gates.yml`（手动 + 每月调度），`ci.yml` 不再有非阻塞 job；`node-floor` 覆盖 Linux 与 Windows；新增 `rust-lint`，用 `native/rust-toolchain.toml` 钉住的 1.97.1 门禁 `cargo fmt --check` 与 `clippy -D warnings`。`scripts/check-workflows.mjs` 用 `EXPECTED_BLOCKING` 单一事实源校验“job 已分类 / needs 与循环一致”，并按实测 p99 收紧超时。
- 发布不可变：release `gate` 拒绝被 force-move 的 tag，要求 tag commit 的 `CI required` 为 success，并改用与 CI 相同的 `verify-gate.mjs`（恢复“skip 不是通过”的断言，Niubash 载荷套件真跑）；`publish` 只补缺失资产，不再 `--clobber`。规则集模板带上 merge queue，由幂等的 `scripts/apply-ruleset.mjs` 下发。

## [0.5.0] — 2026-11-06 — Stable release

- This stable release summarizes the user- and developer-facing changes since v0.4.0, including the 0.4.1-0.4.4 patch releases and the 0.5.0 previews. **Breaking:** the 0.5 series targets DSH 0.2.2-rc.1 and later 0.2.2 releases only; older hosts are no longer supported.
- 本正式版汇总自 v0.4.0 起（含 0.4.1-0.4.4 补丁版与 0.5.0 预览版）的用户与开发者相关变更。**破坏性变更**：0.5 系列仅面向 DSH 0.2.2-rc.1 起的 0.2.2 发行线，不再支持旧宿主。

- The built-in Minimal, Standard, PTC and Cordis presets now hide the host PowerShell by default, still only while their Bash replacement is callable, the global gate allows it and the dsh-win-pwsh7 link is off; saved explicit values, custom presets and the global veto are unchanged.
- 内置极简、标准、PTC 与创造预设默认隐藏宿主 PowerShell，但仍要求其 Bash 替代工具可调用、总闸允许且未开启 dsh-win-pwsh7 联动；已保存的显式值、自定义预设与总闸否决保持不变。

- Plugin detail pages now show a curated introduction through the locale meta.detail entry instead of the repository README.
- 插件详情页通过 locale 的 meta.detail 展示专门编写的介绍，不再直接使用仓库 README。

- Align the runtime settings surfaces with the shipped Niubash payload. The status card reports the executor the host actually resolves per mode (packaged payload, provisioned copy, explicit path, PATH or well-known install) instead of an install inventory, names each mode when they disagree, and no longer claims no Bash exists while the packaged payload is running. The install preview now names the pinned Niubash archive, its digest, and the DSH_HOME target it really writes, replacing the leftover Git for Windows facts.
- 设置页运行时卡片与随包 Niubash 对齐：状态按宿主对各模式的实际解析（随包载荷、托管副本、显式路径、PATH 或标准安装位置）报告执行器，模式之间不一致时逐项列出，不再在随包载荷可用时声称没有 Bash；安装预览改为真正会下载的固定 Niubash 归档、摘要与 DSH_HOME 目标，替代遗留的 Git for Windows 数据。

- Add a Bash executor card to the row page. It switches every mode between the packaged Niubash rung (removing `bashPath`) and one Git Bash/MSYS executable, offers the host's scanned installations, accepts a typed absolute path, and validates the choice through the host before the revision-checked save writes `bashPath`; the CLI exposes the same choice as `bash-runtime niubash` and `bash-runtime git --path`.
- 配置页新增 Bash 执行器卡片：在所有模式之间切换随包 Niubash（移除 `bashPath`）或一个 Git Bash/MSYS 可执行文件，列出宿主扫描到的安装、允许输入绝对路径，并在带版本校验的保存写入 `bashPath` 之前由宿主校验；CLI 以 `bash-runtime niubash` 与 `bash-runtime git --path` 暴露同一选择。

- 运行时状态卡片不再把随包载荷当作“未安装”：只有在 DSH_HOME 真的存在托管副本、或随包载荷缺失需要恢复时才显示该行；同时排除 Windows Store 的 `WindowsAppsash.exe`（WSL 别名），它不会被当作 Git Bash。
- The runtime card no longer treats the packaged payload as a missing installation: the managed-copy row appears only when one exists or when installing is the recovery, and the Windows Store `WindowsAppsash.exe` alias (WSL) is never offered as Git Bash.
- 插件详情页说明进入设置页的路径：向下翻页后点击“包含的组件”内的“dsh-ops>”进入设置界面。
- The plugin detail now names the navigation: scroll down, then open the settings page through “dsh-ops>” inside “Included components”.
- The Windows default shell is now the complete official Niubash v1.5.0 payload shipped inside the package: the archive, source tree and every per-call execution copy are verified, a missing payload never falls back implicitly to ambient Bash, and managed install, status, select and remove commands are provided.
- Windows 默认 Shell 改为随主包携带的完整官方 Niubash v1.5.0 载荷：逐条校验归档、源树与每次调用的执行副本，缺少载荷时不隐式回退到环境 Bash，并提供托管安装、状态、选择与卸载命令。

## [Unreleased]

- Run `prepack` through `bin/prepack.mjs`: a checkout still builds and checks the payload, while packing an installed package without the repository `scripts/` directory no longer fails with `MODULE_NOT_FOUND`.
- `prepack` 改由 `bin/prepack.mjs` 执行：仓库检出仍会构建并校验载荷，而从已安装包（没有仓库 `scripts/`）重新打包不再以 `MODULE_NOT_FOUND` 失败。

- Add the read-only `dsh-ops disk status [--json]` report: an ownership registry for every disk family the plugin writes (R1–R13), a bounded measurement that never follows links, per-category default actions, reclaim evidence with blocked reasons, and a validated `disk.status`/`disk.retention` config skeleton (the retention keys are a contract only; this release deletes nothing).
- 新增只读的 `dsh-ops disk status [--json]`：为插件写入的每个磁盘家族（R1–R13）建立归属清单，提供不跟随链接的有界测量、按类别的默认动作、带阻塞原因的回收证据，以及经校验的 `disk.status`/`disk.retention` 配置骨架（retention 键只是契约，本版不删除任何内容）。

- Keep zero-byte ERROR_MORE_DATA completions incomplete instead of treating them as end-of-data.
- ERROR_MORE_DATA 零字节完成保留不完整状态，不再误报数据结束。

- Record deferred result-cache cleanup for a root before its first caller can use it, retry it with bounded exponential backoff when workspace-write authority returns or at the next start-up, and reclaim idle roots that no session references. The native purge deliberately keeps the root, its scope directory and the lock; the new host-side sweep reclaims empty and lock-only roots by default, validates the whole directory structure before deleting a name, skips and reports any root with an unknown entry, excludes this process's live roots, and reports aggregate root/byte budget violations as blocked roots without ever deleting a root that still holds snapshot data. A session whose cache root was removed externally now recreates it instead of failing. `dsh-ops result-cache status|reclaim [--apply]` exposes the same bounded pass (#721).
- 在首个调用可使用结果缓存根之前登记该根的延迟清理；恢复 workspace-write 授权或下次启动时按有界指数退避重试，并回收已无会话引用的空闲根。native purge 有意保留根目录、作用域目录与锁，新的宿主侧清扫默认回收空根与只剩 lock 的根，删除任何名字前校验完整目录结构，遇未知条目整根跳过并报告，排除本进程活跃根，并把聚合根数/字节预算超限的根标为 blocked，永不删除仍含快照数据的根。缓存根被外部删除后，会话会重建它而不是报错。`dsh-ops result-cache status|reclaim [--apply]` 暴露同一次有界清扫（#721）。
- Clone each Windows Niubash execution tree by hardlink, seal the shared payload inodes read-only for the duration of the command, and verify the clone stat-only before spawn. The execution receipt records the clone mode, the copy-fallback cause when hardlinks are refused, the source manifest digest and the seal level; `DSH_OPS_EXEC_ROOT` moves the execution root parent (physically resolved against the payload) and `NIUBASH_VERIFY=deep` restores the full per-call re-hash.
- 每调用的 Windows Niubash 执行树改为硬链接克隆，命令运行期间把共享载荷 inode 封印为只读，spawn 前只做 stat 校验。执行收据记录克隆模式、硬链接被拒时的复制回退原因、源清单摘要与封印级别；`DSH_OPS_EXEC_ROOT` 移动执行根父目录（按载荷做物理路径解析），`NIUBASH_VERIFY=deep` 恢复每调用全量重哈希。
- Preserve PTC paging of session-owned legacy snapshots and batch audits through the shared result adapter, while Native still accepts only ref:// references. Refuse result storage when the active PTC parent's presentation changes or its inspection fails before cache IO. Await shared publication readiness and roll back permanent delayed initialization failures.
- 共享 result 适配器保留 PTC 对会话自有旧快照与 batch 审计的分页，Native 仍仅接受 ref:// 引用；活动 PTC 父调用的展示变化或检查失败时，在缓存 IO 前拒绝存储。等待共享发布就绪，并回滚延迟初始化的永久失败。

- Share a bounded registry-refusal cooldown across publication rows, retaining refused withdrawals and recovering owed registrations without another session event. Include accepted PTC dispatch settlements in TUI attention badges.
- 各发布行共享有界注册拒绝冷却，保留被拒绝的撤销操作，并在没有新会话事件时恢复待发布项；TUI 提醒徽章计入已接受的 PTC 分派结算。

- Roll back rejected discovery attachments without leaving registrations or selection observers, observe background failures, and verify settings persistence with Cordis 4.1.0. Render PTC guidance only after the public presentation waterfall confirms PTC; Native prompt text and wire declarations remain unchanged when PTC is enabled.
- discovery 挂载失败时回滚注册与选择观察器，接住后台失败，并验证 Cordis 4.1.0 设置持久化；仅在公开展示 waterfall 确认 PTC 后生成专属引导，启用 PTC 不改变 Native 提示词与 wire 声明。

- Restore the previous scoped PTC SDK after overlapping rows unload; stop superseded asynchronous attachments before publishing through disposed contexts. Conditional official replacements may remain model-visible: dispatch is guarded only by same-step OPS admission and current consumer authority, so an unavailable counterpart cannot disable both tools.
- 重叠行卸载后恢复原作用域 PTC SDK；异步挂载被取代后停止发布，避免使用已释放上下文。条件性原版替换可能仍对模型可见；仅同一步骤准入 OPS 对应项且消费者当前有权限时守卫分派，避免对应项不可用时两边同时禁用。

- Unify Native/discovery/PTC file and result publication with typed Outcome values and separate compact Native rendering; preserve fresh-read evidence, CAS and authority. Result uses one put/page/release schema, rejects Native put before IO, and defaults root to live cwd in both projections. Real source/grant changes conservatively invalidate all old steps sharing that registration; resolve again, never automatically replay.
- Native/发现/PTC 文件与 result 统一发布，执行值为类型化 Outcome，Native 文本独立紧凑渲染，保留新鲜读取证据、CAS 与权威检查。result 统一 put/page/release schema，Native put 在 IO 前拒绝，两投影 root 均默认实时 cwd；真实来源/grant 变化保守使共享注册旧步全部失效，须重新 resolve，禁止自动重放。

- Make the 0.5 series native to DSH 0.2.2-rc.1 and later 0.2.2 releases, dropping older hosts while retaining the DSH adapter. Use stable conditional discovery/PTC definitions, captured step admission for replacement guards, required live working directories and complete writable-root authority checks.
- 0.5 系列原生面向 DSH 0.2.2-rc.1 起的 0.2.2 发行线，停止支持旧宿主但保留 DSH adapter；发现/PTC 使用稳定条件注册，替换 guard 使用本步准入集，必须提供实时工作目录，并完整复核额外可写根权限。

- Accept package-manager hardlinks only in rehashed Niubash source payloads while requiring exclusive execution copies; cover a real offline pnpm hardlink consumer and keep gate orchestration fixtures independent of a host Git Bash installation.
- Niubash 源载荷逐字节校验后兼容包管理器硬链接，执行副本仍要求独占文件；增加真实离线 pnpm 硬链接消费者验证，并让门禁编排测试不依赖宿主 Git Bash 安装。

- Repin the rebuilt official Niubash 1.5.0 Windows x64 archive after checking its GitHub asset digest, published SHA256SUMS and complete member inventory; keep strict archive and per-file validation.
- 核对 GitHub 资产摘要、官方 SHA256SUMS 与完整成员清单后，重新固定官方重建的 Niubash 1.5.0 Windows x64 归档；保留严格归档与逐文件校验。

- Document binary locations and ownership for npm/marketplace/CLI updates, fixed-directory replacement, disposable execution copies, explicit legacy cleanup and shared-store limits; do not add unsafe automatic uninstall hooks.
- 说明 npm/市场/CLI 更新的二进制位置与归属、固定目录替换、临时执行副本、显式旧载荷清理和共享缓存边界；不添加不安全的自动卸载钩子。

- Preserve preparation-time Bash runtime and authority error codes separately from spawn diagnostics; recheck the absolute monotonic deadline before spawning even when synchronous legacy MSYS preparation blocks its timer. Preparation can still exceed the budget, but an expired call never starts a command.
- 保留 Bash 准备阶段的运行时与权限错误码，与实际 spawn 诊断分开；即使同步 legacy MSYS 准备阻塞计时器，也在 spawn 前复核单调时钟绝对 deadline。准备本身仍可能超出预算，但已超时调用不会启动命令。

- Embed the complete frozen official Niubash v1.5.0 Windows x64 payload as the default shell backend; verify source and per-call execution trees, include preparation in cancellation/deadlines, preserve results on cleanup failure, and integrate managed install/status/select/removal. Missing payloads never switch implicitly to ambient Bash; explicit Git Bash and POSIX system Bash remain supported. This full-package-first choice does not rule out rubash-only later.
- Windows x64 默认 Shell 改为固定官方 Niubash v1.5.0 完整载荷；校验源树及每调用执行树，准备阶段纳入取消/超时，清理失败不覆盖结果，并接通托管安装/状态/选择/卸载。缺载荷不隐式切换环境 Bash，保留显式 Git Bash 与 POSIX 系统 Bash。这是先完整包的阶段选择，不否定后续 rubash-only。
- Stop attempting an inherited-tool restriction for a Bash this consumer published into the Agent's own layer, which `restrict()` never masks: a preset that does not own the publication no longer reports `inherited bash restriction failed: tools.restrict() names unknown global tool "ops_bash"` on every reconcile (#652).
- 不再对注册在 Agent 自有层的 Bash 尝试继承工具限制（`restrict()` 本就不遮蔽自有层注册）：不持有该发布的 preset 不再在每一轮 reconcile 重复报告 `inherited bash restriction failed: tools.restrict() names unknown global tool "ops_bash"`（#652）。
- Keep `turn` on projected `tool/call` and `tool/result` records. A step number restarts at 1 in every turn, so a log row that carried only `step` could not be attributed to the turn it happened in (#644).
- 投影后的 `tool/call` 与 `tool/result` 记录保留 `turn`。step 编号在每个 turn 都从 1 重来，只带 `step` 的日志行无法归到它实际发生的那个 turn（#644）。

- Stop refusing a replaced official tool on behalf of a request that never carried its replacement: the guard now answers for the tool surface that request was assembled with instead of the registry's current view, so a replacement that landed after the request was captured is no longer enforced against the call the model can actually make (#578).
- 不再因某次请求从未携带替换而拒绝被替换的官方工具：替换守卫改为按该请求组装时的工具面判定，而不是注册表当前视图；在请求快照之后才落地的替换，不再被用来拒绝模型实际能发出的那次调用（#578）。
- Accept a Windows workspace that already grants the host's effective WRITE_OWNER prerequisite even when another account (for example BUILTIN\Administrators) owns it, require ownership only when preparation must add that ACE, and report an owner mismatch separately from a missing WRITE_OWNER (#651).
- Windows 工作区若已具备宿主所需的有效 WRITE_OWNER，即使所有者是 `BUILTIN\Administrators` 等其它账户也直接使用；只有确实需要补该 ACE 时才要求所有者是当前用户，并把「所有者不匹配」与「缺少 WRITE_OWNER」分开报告（#651）。

- Give an Electron self-runner Node mode instead of refusing every confined Bash call: a confined Windows sandbox runs the Desktop executable itself as the Node runner, so `ops_bash` could answer every command in `read-only` and `workspace-write` with `EXECUTOR_UNAVAILABLE`. Only a self-runner (a prepared argv whose first element is the Desktop executable) gains `ELECTRON_RUN_AS_NODE=1`; sandbox, policy and command are unchanged (#574).
- 让 Electron 自跑 runner 进入 Node 模式，而不是拒绝所有受限档位的 Bash 调用：Windows 受限沙箱会把 Desktop 可执行文件自身当作 Node runner，导致 `read-only` 与 `workspace-write` 下 `ops_bash` 对任何命令都回答 `EXECUTOR_UNAVAILABLE`。现在只有自跑 runner（准备阶段 argv 的第一个元素即 Desktop 可执行文件）会补上 `ELECTRON_RUN_AS_NODE=1`，沙箱、策略与命令本身不变（#574）。
- Give the discovery routing sentence an evaluable document condition — a `.pdf`, `.docx`, `.csv` or `.tsv` file whose reader is absent from the tool table — and state that creating, editing, rendering or exporting Office documents belongs to the host office skill, with a failed document read falling back to that skill instead of retrying the reader. Formats are named, never unpublished tool names; adds 279 characters (64 cl100k_base tokens) to the discovery-enabled prompt and changes no tool schema, so the pinned schema budgets stay valid.
- 发现路由句改为可判定的文档条件：读取器不在工具表中的 `.pdf`、`.docx`、`.csv` 或 `.tsv` 文件；并写明创建、编辑、渲染或导出 Office 文档归宿主 office 技能，读取失败时回退到该技能而不是重试读取器。只写格式、不写未发布的工具名；发现开启时提示词增加 279 字符（64 个 cl100k_base token），工具 schema 未变，已固定的 schema 预算仍然有效。
- Preserve trailing backslashes in install specs delegated through Windows cmd launchers without relaxing injection refusal. / Windows cmd 启动器委派安装参数时保留末尾反斜杠，且不放宽注入拒绝。

- Key the hidden-surface snapshot by view identity instead of projecting every schema, so the replacement guard and the assemble waterfall stop deep-copying the whole catalog on every pass; the optional scope now reaches the same cheap path and a scope-less read describes the global layer.
- 隐藏面快照改用视图条目身份作键，不再为每个定义投影 schema；替换守卫与装配瀑布因此不再每次检查都深拷贝整个工具目录，可选作用域走同一条低价路径，无作用域读取描述全局层。
- Read the discovery guidance's callable set from the view instead of `schemas()`, removing one schema projection per prompt assembly.
- 渐进披露指引的可调用集合改从视图读取，不再每条提示词装配投影一次 `schemas()`。
- Read a scope's surface without throwing when the host publishes no projection: both readers answer empty, so a dispatch path never turns a missing `schemas()` into an exception.
- 宿主不发布投影时，作用域表面读取不再抛错：两个读者都返回空，派发路径不会把缺失的 `schemas()` 变成异常。
- Keep a forged entry out of the surface key: the projection fallback pairs each name with the description it already holds, so both separator characters are escaped before they enter the key, and a description that is not a string cannot throw on a dispatch path.
- 防止表面键被伪造条目：投影兜底把每个名字与它已有的描述并列，因此两个分隔符在进入键之前先转义，非字符串的描述也不会在派发路径上抛错。
- Read a scope's visible names from the entries its view publishes, not only from `keys()`: a view that offers entries without keys now reports its names, so the replacement planner stops treating every selected counterpart as absent there.
- 作用域的可见名字改从视图条目读取，不再只认 `keys()`：只发布条目、不发布键的视图现在也能报出名字，替换计划不再把每个已选对应项当成缺失。
- Refuse an install spec the Windows launcher line cannot carry: the profile installer quotes every argument it hands to `cmd.exe /s /c` and rejects the cmd metacharacters a `.cmd` expands again, so an `&` or `|` in `DSH_OPS_INSTALL_SPEC` can no longer become a second command. A `--dry-run` preview refuses the same input as the real run instead of reporting success.
- 拒绝 Windows 启动器行承载不了的 install spec：配置档安装器给交给 `cmd.exe /s /c` 的每个参数加引号，并拒绝会被 `.cmd` 再次展开的 cmd 元字符，`DSH_OPS_INSTALL_SPEC` 里的 `&` 或 `|` 不再能变成第二条命令。`--dry-run` 预览与真跑拒绝同一批输入，不再报告成功。
- Enforce zero-entry MFT result budgets before appending and report exact-fit results as complete.
- MFT 结果预算在追加前检查，零预算不返回条目，恰好容纳的结果不再误报截断。
- Preserve exact-head fork PR CI evidence with empty Actions associations, including approval-required runs, and report GitHub mergeability with its base identity separately from local merge probes (#495).
- 保留 Actions 关联为空的 fork PR 准确 head CI 证据（含待批准运行），并将 GitHub 可合并性及其基线身份与本地合并预演分开报告（#495）。
- Report PowerShell ConstrainedLanguage before workspace ACL preparation and preserve a named diagnostic without changing security policy (#458). / 工作区 ACL 准备前明确报告 PowerShell ConstrainedLanguage，并保留具名诊断，不改变安全策略（#458）。

- Classify a confined Windows Bash preparation failure by the stage that failed (`bash-staging-failed`, `bash-generation-quarantine-failed`, `bash-lifecycle-lock-busy`, `bash-runtime-missing`, `bash-ipc-mismatch`), keep the actionable reason, and stop answering a recoverable staging interruption with the blanket "Do not retry" paragraph (#512).
- 按失败阶段对 Windows 受限 Bash 准备失败分类（`bash-staging-failed`、`bash-generation-quarantine-failed`、`bash-lifecycle-lock-busy`、`bash-runtime-missing`、`bash-ipc-mismatch`），保留可操作原因，不再用"不要重试"的笼统文案回答本可恢复的 staging 中断（#512）。
- Reclaim interrupted `stage-*` copies in the private Bash runtime cache after one hour, count them in the reported reclaimable bytes, and remove them together with a confirmed `bash-runtime clean-cache` (#512).
- 一小时后回收私有 Bash 运行时缓存中被中断的 `stage-*` 副本，计入可回收字节，并在确认后的 `bash-runtime clean-cache` 中一并清除（#512）。
- Document how to diagnose and recover an interrupted restricted-Bash staging or lifecycle lock.
- 文档补充受限 Bash staging 中断与生命周期锁的诊断与恢复方法。
- Document how to identify the failing dependency in `ERR_PNPM_UNKNOWN` / `UNKNOWN: unknown error, open '<path>'` reports without inferring an unverified filesystem or security-software cause, and state that the
  `git+https`/source channel cannot produce a loadable plugin because `lib/` and the staged
  `runtime/` are not in Git. The manifest gate now fails if `package.json` declares any
  install-time lifecycle hook — `prepare`, `preprepare`, `postprepare`, `install`, `preinstall`
  or `postinstall` — and names the gate's rule truthfully, so "fix the Git channel with `prepare`"
  cannot land silently (#524).
- 说明如何从 `ERR_PNPM_UNKNOWN` / `UNKNOWN: unknown error, open '<path>'` 报告确定失败依赖，而不推断未经验证的文件系统或安全软件根因；同时明确直接 `git+https`/未构建源码通道无法提供完整发行物，因为
  `lib/` 与已 stage 的 `runtime/` 不在 Git 里。清单门禁现在会在 `package.json` 声明任何
  安装期生命周期钩子时失败——`prepare`、`preprepare`、`postprepare`、`install`、
  `preinstall`、`postinstall`——并按实际行为描述该规则，使「用 prepare 修 Git 通道」
  无法静默落地（#524）。
- Preserve completed, failed and pending per-file receipts when multi-file replacement stops after a publication failure; retain uncertain effects and never offer a write replay cursor. Clarify the required literal `expectedRevision: "absent"`, document read/edit/write/replace contracts, and verify same-call PTC read-to-edit CAS and stale reads (#419, #421, #422).
- 多文件替换在发布失败后保留已完成、失败和待处理文件的回执，保留未知副作用且不提供重放写入游标。明确必填字面量 `expectedRevision: "absent"`，补充读取、编辑、写入、替换契约，并用真实 PTC 同轮读改与过期读取回归验证 CAS（#419、#421、#422）。

- Keep one build serving both ends of the supported range. The whole suite now passes on the locked `0.2.0-rc.2` graph and on the `0.2.1-rc.5` graph over the same source, and the compatibility assertion names rc.5 alongside the earlier ones. The precheck case that needed the removed `both` mode now pins the seam instead: a registry mode the precheck cannot answer from the scope chain still owes a probe.
- 同一份构建同时服务受支持范围的两端：整套测试在锁定的 `0.2.0-rc.2` 依赖图与 `0.2.1-rc.5` 依赖图上分别全绿，兼容性断言也把 rc.5 与更早版本并列。原先需要已删除的 `both` 模式的预检用例改为锁住接缝：作用域链解析不出的注册表模式仍要付一次探针。
- Track the official 0.2.1-rc.5 line: `@deepseek-ai/dsh-*` moves to `0.2.1-rc.5` and Cordis to `4.0.5`. `ToolPresentationMode` no longer carries `both`, so every presentation list, loader description and doc sentence names only `native` and `ptc`; `ConfigFormSnapshot` no longer carries `mode`, so a Client form is editable when it is ready and writable; and `run_code` now asks the host for the directory it executes in, which the test hosts provide only where a suite really runs code. Test fixtures follow rc.5 as well: `invoke` names its `PeerScope`, a user message carries its `source`, and the gateway client is resolved through its condition exports.
- 跟进官方 0.2.1-rc.5 线：`@deepseek-ai/dsh-*` 升到 `0.2.1-rc.5`，Cordis 升到 `4.0.5`。`ToolPresentationMode` 不再有 `both`，因此所有展示模式清单、加载器描述与文档句子只写 `native` 与 `ptc`；`ConfigFormSnapshot` 不再有 `mode`，Client 表单改为「就绪且可写即可编辑」；`run_code` 现在会向宿主索取执行目录，测试宿主只在真正运行代码的套件里提供。测试夹具同样跟进 rc.5：`invoke` 必须指明 `PeerScope`，用户消息必须携带 `source`，gateway 客户端按其条件导出解析。
- Retire the last `both` traces rc.5 invalidated: the presentation-mismatch diagnostic no longer offers a mode that does not exist, the docs name only `native` and `ptc`, test scopes request a real presentation instead of the removed one, and the discovery-incremental case that needed a mixed scope retires with it. A ready Host document that refuses writes is now asserted to stay uneditable.
- 清理 rc.5 使 `both` 失效后残留的痕迹：展示不匹配诊断不再建议一个已不存在的模式，文档只写 `native` 与 `ptc`，测试作用域改为申请真实存在的展示模式，需要混合模式的 discovery-incremental 用例随该模式一起退役；并补上「就绪但拒绝写入的宿主文档不可编辑」的断言。

- Bound an unattributed `tools/change` to one representative probe: the registry notification may name the affected scope, and when the host names none only one session is re-probed synchronously while the rest stay stale until their next `agent/pre-step` or tool execution, both of which check freshly regardless of cached state. `system-prompt/change` takes the same lazy path, a scope the host names but no session knows falls back to the conservative path, and the representative probe no longer cascades into its own scope family. This removes the one-full-assembly-per-live-session cost that made session creation scale with the live count (198 live sessions: 23,143ms and 1,393 assemblies before, 7,097ms and 400 after with only the discovery path bounded; zero live sessions are unchanged at 103-129ms).
- 未点名作用域的 `tools/change` 收敛为只同步重探一个代表会话：宿主点名时只失效该作用域及其后代；未点名时其余条目保持过期，在各自下一个 `agent/pre-step` 或工具执行时重新观测——这两处无论缓存状态如何都会做新鲜检查。`system-prompt/change` 走同一条惰性路径；宿主点名但无任何会话认识的作用域改走保守路径；代表会话的探测不再连带重探它自己的作用域族。这去掉了「每个存活会话一次完整装配」的成本（198 存活会话：修复前 23,143ms / 1,393 次装配，仅收敛 discovery 路径后 7,097ms / 400 次；零存活会话时两者一致，103-129ms）。
- Reduce the first Native-to-PTC switch from seven prompt assemblies to four in the 150-tool host fixture. Keep full host presentation probes and their Native withdrawal, but do not rebuild a private probe after withdrawal; rebuild a public assembly only when its PTC publication generation is stale, so next-step SDK declarations still arrive exactly at request two (#490).
- 在 150 工具宿主夹具中，首次 Native→PTC 切换的提示词装配从 7 次降到 4 次。保留完整宿主展示探针及其 Native 撤回，但私有探针撤回后不再重建；公共装配仅在 PTC 发布代次过期时重建，下一请求的 SDK 声明仍恰好在第二次请求出现（#490）。
- Stop spending a presentation probe per session on an unattributed `tools/change`. A registration the host reports without naming a scope cannot move a presentation mode — only `presentAs` does — so the publish still runs, but the verdict is deferred and the next real probe confirms it at pre-step. A `system-prompt/change` since the last re-derivation is the evidence that a mode may have flipped, and only then does the next change owe that probe.
- 未点名作用域的 `tools/change` 不再逐会话花一次展示探针。宿主报告但没有点名作用域的注册不可能移动展示模式——只有 `presentAs` 会——所以发布照常进行，但判定被延后，由下一次真实探针在 pre-step 确认。自上次重推导以来出现过 `system-prompt/change` 才是「模式可能已翻转」的证据，只有那时下一次变化才欠这次探针。
- Answer a probe whose scope resolves to a non-`ptc` registry mode from the scope chain instead of assembling: `modeFor` is the same source the collapsed section reads, so an assembly for such a scope can only return the verdict already held. A mixed-native deployment still probes, because only `ptc` renders the collapsed section.
- 作用域链解析出的注册表模式不是 `ptc` 时，直接由链上答案回答而不装配：`modeFor` 正是折叠段落读取的同一来源，对它做装配只能得到已经持有的判定。混合 Native 部署仍照常探测，因为只有 `ptc` 会渲染折叠段落。
- Scan a scope's Native providers against one registry view: the scan asked the registry once per provider whether that scope resolves the provider's own definition, and `tools.get(name, scope)` rebuilds the entire scope view on every call, so a publish that touches every live scope rebuilt the view once per provider per scope — 82,365 rebuilds for one unattributed `tools/change` over 198 live sessions. Reading the view once and looking the names up in the map it returns removes that whole factor: one unattributed change over 198 sessions drops from 3,970 assemblies' worth of rebuilds and 8,580ms to 1 assembly and 218ms, and `create-ptc` from 1,194 to 6.5 assemblies. A host that serves no view still resolves through `get()`, as `surfaceOf` already does.
- 作用域的 Native provider 扫描改为只读一次注册表视图：原先对每个 provider 都要问一次该作用域是否解析到它自己那份定义，而 `tools.get(name, scope)` 每次调用都会重建整个作用域视图，于是「一次触及所有存活作用域的发布」的重建次数是「provider 数 × 作用域数」——198 个存活会话上的单次未点名 `tools/change` 就重建了 82,365 次。改为读一次视图、在它返回的 Map 里逐个查名，整个因子消失：198 会话上单次未点名变化从相当于 3,970 次装配的重建量、8,580ms 降到 1 次装配、218ms，`create-ptc` 从 1,194 次装配降到 6.5 次。宿主不提供视图时仍走 `get()` 解析，与 `surfaceOf` 的既有做法一致。
- Reject an unadapted Electron self-runner before it can report empty Bash success; preserve legitimate empty output and explicitly prepared host runners (#484).
- 在未适配的 Electron 自身 runner 启动前拒绝执行，避免 Bash 空输出假成功；保留合法空输出与宿主显式准备的 runner（#484）。
- Name Windows `STATUS_DLL_INIT_FAILED` exit values without claiming that commands had no effects or that the host startup failure was repaired (#417).
- 为 Windows `STATUS_DLL_INIT_FAILED` 退出值提供明确诊断，不将命令效果误报为无，也不宣称宿主启动失败已修复（#417）。
- Stop optional Windows result caching from invoking workspace ACL preparation or confinement in full-access sessions on legacy hosts. Cache-only hosts retain spill, paging and cleanup; legacy hosts return explicit bounded output when storage is unavailable (#411).
- 修复旧版 Windows 宿主的完全访问会话仅为可选结果缓存而准备工作区 ACL 或请求沙箱的问题。支持专用缓存准备的宿主仍可溢出、分页和清理；旧宿主缓存不可用时返回明确有界的结果（#411）。

- Transfer the owned Bash registration when an agent changes preset, before the new consumer publishes. PTC-to-Standard/Minimal switches no longer lose `ops_bash` to a same-layer registration collision; the retired consumer cannot remove its successor or execute a retained callback. Foreign same-name providers remain untouched.
- 切换预设时，在新消费者发布前交接所属 Bash 注册。PTC 切到 Standard/Minimal 不再因同层同名冲突丢失 `ops_bash`；已退役消费者不能移除接任者或继续执行保留的回调，也不会撤销其它插件的同名工具。
- Let Windows compute and verify ordinary parent DACL inheritance for create-only files after private staging is complete, preserving inherited denies and creator-owner rules so restricted workspace processes can edit, rename and remove newly written files. Existing overwrite/copy and private-cache ACL contracts remain separate (#420).
- 仅新建文件完成私有暂存后，由 Windows 计算并验证普通父目录 DACL 继承，保留继承拒绝与创建者规则，使受限工作区进程可编辑、重命名和删除新文件；覆盖、复制与私有缓存的 ACL 契约保持独立（#420）。
- Overlap at most two bounded native reads inside `ops_read_files`, retaining request order, duplicate ranges, full revisions, per-file errors, credential/no-follow checks and ordered aggregate capture. Single-file reads avoid thread setup; the worker deadline remains authoritative (#477).
- `ops_read_files` 内部最多重叠两个有界原生读取，保留输入顺序、重复范围、完整 revision、逐文件错误、凭证/no-follow 检查和有序总预算捕获；单文件不启动线程，仍以 worker 截止为准（#477）。
- Record the evidence and go/no-go decisions for revision/anchor editing, symbol maps, and review tooling; retain current production contracts while defining the conditions for reconsideration (#424, #459, #534).
- 记录 revision/anchor 编辑、符号地图与审阅工具的证据和推进决策；保留现有生产契约并明确重新评估条件（#424、#459、#534）。
- Prepare search glob segments once per request and add opt-in, content-free worker stage timing with a same-corpus comparison runner; retain security checks, scan budgets and completeness semantics (#474).
- 搜索 glob 路径段改为每请求准备一次，增加不含正文的可选 worker 阶段计时及同语料对比 runner；保留安全检查、扫描预算与完整性语义（#474）。
- Accept npm 12 package-keyed pack reports alongside earlier arrays through one strict release/source-closure parser, preserving post-repair tar hashes and provenance (#560).
- 发布打包与源码闭包检查共用严格解析器，同时支持 npm 12 按包名组织的打包报告与此前数组格式，保留 tar 修复后的摘要和 provenance 校验（#560）。
- Add an opt-in WSL readonly file route for same-distribution UNC workspaces, preserving Windows credential/path restrictions, backend-bound search cursors and Windows-owned result storage; see [WSL file reads](wsl-readonly.md) (#498).
- 为同发行版 UNC 工作目录增加可选 WSL 只读文件路由，保留 Windows 凭据和路径限制、后端绑定搜索游标及 Windows 结果存储所有权；见 [WSL 只读文件操作](WSL只读文件操作.md)（#498）。
- Verify WSL fallback against the original Windows bounded result when a legacy host has no cache-only capability; keep reference paging mandatory when that capability exists (#411, #498).
- 旧宿主缺少仅缓存准备能力时，将 WSL 回退结果与原 Windows 有界结果对比；宿主提供该能力时，仍必须验证引用分页（#411、#498）。

- Complete the manifest namespace inventory with PTC batch/SDK-loading and Native discovery controls; validate exact capability coverage without changing scoped publication or model schemas (#484).
- 补齐清单命名空间中的 PTC batch/SDK 加载与 Native 发现控制入口，并校验能力目录完整性；不改变作用域发布或模型 schema（#484）。
- Keep Native file routing separate from the independent Bash prompt section, so resident Native + Shell consumers do not repeat Bash guidance or advertise host PowerShell routing. Keep deployment guidance single-owned across Bash, Native and discovery sections, including withdrawal and reload.
- 将 Native 文件路由提示与独立 Bash 提示段分开，避免 Native + Shell 常驻消费者重复 Bash 指导或把 Bash 宣传为宿主 PowerShell 路由。部署指导在 Bash、Native 与发现提示段之间仅保留一份，并覆盖撤回与重载。
- Update preset hints and rendered settings UI to describe default Bash/PowerShell coexistence; hiding host PowerShell remains an explicit choice.
- 更新预设提示和渲染后的设置界面，说明 Bash 与 PowerShell 默认共存；隐藏宿主 PowerShell 仍需显式选择。
- Document the limits of Windows payload checks and read-only evidence for Low-integrity images, mixed MSYS startup, antivirus correlation, heredoc and approval reports; do not present missing reproductions as fixes (#446, #439, #425, #426).
- 补充 Windows 载荷检查边界，以及 Low 程序标签、混合 MSYS 启动、杀软相关性、heredoc 和审批反馈的只读取证；缺少复现不能标为已修复（#446、#439、#425、#426）。
- Clarify step-tail snapshot handoff: disposal withdraws pending contributions only before the batch returns from `agent/pre-step`; an already handed-off batch may still be admitted and logged, while replacements wait for a later nonempty batch.
- 明确步骤尾部快照交接：释放只会在 batch 从 `agent/pre-step` 返回前撤回等待中的贡献；已经交接的 batch 仍可能被接纳并写入日志，替代注册等待后续非空 batch。
- Add scoped job-wait guidance after a successful standalone long sleep, with zero added prompt bytes before the trigger, Native/PTC coverage and live consumer/prompt-policy withdrawal (#507).
- 成功完成独立长延时后，按作用域提示使用宿主 job 等待；触发前不增加提示词字节，覆盖 Native/PTC 并跟随消费者/提示策略撤回（#507）。
- Honor configured PTC `allowedTools` when resident APIs are disabled; only `result` remains an implicit selection exception, with the directory and loader sharing the same pool.
- 关闭常驻 API 时遵守 PTC 的 `allowedTools` 配置，仅保留 `result` 隐式选择例外，目录与加载器共用同一允许池。
- Build Windows Bash IPC proxies from non-ASCII checkout/tool/temp paths using ASCII batch instructions and Unicode environment values; reproducible linker metadata keeps identical sources byte-identical across checkout paths (#553).
- Windows Bash IPC 构建以 ASCII 批处理与 Unicode 环境变量支持非 ASCII 检出/工具/临时路径，并使用可复现链接元数据，使相同源码跨检出路径生成相同字节（#553）。
- Detect the `dsh-win-pwsh7` companion from the profile that installed this package, so the row's link also resolves in the host process, which gets no `DSH_PROFILE_DIR`; a save no longer freezes a detected link into an explicit value, while a flipped link is always written.
- 从安装本包的 profile 探测 `dsh-win-pwsh7` 联动，宿主进程没有 `DSH_PROFILE_DIR` 也能判定；保存其它开关不再把「跟随检测」写成显式值，而手动拨动联动开关一定落盘。
- Name the row setting instead of the removed Compatibility mode when an official tool has an OPS replacement.
- 官方工具被 OPS 替代时，拒绝信息改指行设置，不再提已删除的兼容模式。
- Stop the discovery refresh/reconcile feedback loop (#526). A tool or prompt
  registry change made while this plugin's own presentation probe is assembling
  is now attributed to that probe instead of being applied inline, and each
  external activation may spend at most one trailing reconciliation; a component
  that keeps mutating the registry during assembly gets a single warning and its
  change is dropped. One external `tools/change` now costs one reconcile (two
  with a one-off in-assembly change) instead of an unbounded boot-time storm.
- 修复 discovery 的 refresh/reconcile 自激回路（#526）。本插件自身展示探针装配期间发生的
  工具或 prompt 注册表变更，现在归属到该探针而不再内联应用；每次外部触发最多追加一次尾随
  收敛；在装配期间持续修改注册表的组件只告警一次，其变更被丢弃。一次外部 `tools/change`
  现在只产生一次收敛（装配内有一次性变更时为两次），不再是无界的启动期风暴。
- Bound a presentation withdrawal to one rebuild per request: `claimPresentationRebuild` in `src/publication/presentation.ts` lets the first hook that retires tools re-assemble, and every later hook in the same request keeps the assembly it already holds. Two hooks that each withdrew in one request used to re-assemble in turns, which is the spin behind an idle Host burning a core.
- 将展示撤回限制为每个请求最多重建一次：`src/publication/presentation.ts` 的 `claimPresentationRebuild` 只允许第一个撤回工具的发钩重建，同一请求中后续钩子保留已有装配。此前两个钩子在同一请求里交替重建，正是空闲宿主吃满单核的自旋。
- Stop the session shell hook from waiting on reconciles scheduled after its own assembly started, and let it answer an inspection instead of waiting for a publication an inspection cannot change.
- 会话 shell 钩子不再等待自身装配开始之后才排队的 reconcile；探测（inspection）不再等待它无法改变的发布。

- Add an opt-in download guard with operator-owned Bash/PowerShell alternatives, conservative literal-command detection and actual Native/PTC dispatch coverage. Unconfigured, ambiguous and streaming calls stay unchanged; replacements are never executed automatically (#506).
- 新增可选下载约束，由用户配置 Bash/PowerShell 替代下载命令，保守识别字面命令并覆盖真实 Native/PTC 派发。未配置、含歧义或流式输出的调用保持原状，绝不自动执行替代命令（#506）。
- Inspect Windows Bash image and ancestor integrity labels in `ladder`, warn about Low labels, and keep unreadable labels and runtime health distinct from static payload compatibility (#446).
- `ladder` 只读检查 Windows Bash 映像与祖先路径的完整性标签，告警 Low 标签，并区分不可读标签、运行时健康和静态载荷兼容性（#446）。
- Record every host subprocess spill path the plugin settles in `$DSH_HOME/ops-spill-ledger.jsonl` and reclaim only those ledger-owned files: a TTL window (default 30 days), an oldest-first total byte budget (default 256 MiB), at most 64 files per bounded pass, plus `bash-runtime spill-report [--json] [--sweep --yes]` and a one-line `bash-runtime status` summary. The provider's `dsh-subprocess-*` directories are never removed, unrecorded files and other providers' paths are never touched, and a failed unlink keeps its entry with `lastError` for the next pass (#720).
- 在结算点把宿主 subprocess 的每个 spill 路径登记到 `$DSH_HOME/ops-spill-ledger.jsonl`，并且只回收账本内的文件：TTL 窗口（默认 30 天）、最旧优先的总字节预算（默认 256 MiB）、单次有界 pass 最多 64 个文件，并提供 `bash-runtime spill-report [--json] [--sweep --yes]` 与 `bash-runtime status` 的一行摘要。永不删除宿主的 `dsh-subprocess-*` 目录，不触碰未登记文件与其它 provider 的路径，删除失败时保留条目与 `lastError` 供下一轮重试（#720）。

## [0.5.0-alpha3] — 2026-10-30 — Unstable development prerelease

- This unstable prerelease summarizes changes since v0.5.0-alpha2; use an isolated test environment.
- 本不稳定预发布版汇总自 v0.5.0-alpha2 以来的变更，建议仅在隔离测试环境使用。

- Assemble built-in and explicit preset consumers through one responsibility-based pipeline, with exact custom-preset Switch cards and independent residency, discovery, Bash, file replacement and host-shell hiding. Preserve saved intent under global gates and keep Native discovery independent of typed PTC loading.
- 内置与显式预设通过同一个按职责组织的流程装配；自定义预设提供精确身份的原生开关卡片，常驻、发现、Bash、文件替换和宿主 Shell 隐藏独立控制。总开关保留保存意图，Native 发现与类型化 PTC 加载独立。
- Cancel owned calls on consumer/Agent/preset/presentation/authority retirement, return no-effect cancellation before dispatch and retire external publication without indefinitely waiting for non-cooperative provider promises. Unfinished foreign effects remain unknown.
- 消费者、Agent、预设、展示或权限撤销时取消所属调用；派发前取消返回无效果结果，外部发布撤回不无限等待不协作的提供者 promise，未完成的外部副作用仍明确为未知。
- Document the single-row migration, responsibility boundaries and removed dangling Compatibility export; Native text and PTC typed projections retain separate contracts over shared worker execution.
- 更新单行迁移、职责边界和悬空兼容导出的移除说明；Native 文本与 PTC 类型化投影共享 worker 执行但保留不同契约。

- Preserve Unix worker executable modes in Windows-built release tarballs and reject invalid runtime TAR members before publishing checksum records.
- 修复 Windows 构建发布包丢失 Unix worker 执行位，并在生成校验记录前拒绝异常运行时 TAR 成员。

- Add the real-corpus `calls` comparison: host-dispatched official `grep`/`glob` versus OPS, or two OPS builds in one process, with a declared corpus shape, a content identity and coverage recorded per arm. Timings stay manual evidence and never gate CI.
- 新增真实语料 `calls` 对比：真实 host 派发的官方 `grep`/`glob` 对 OPS，或同进程内两套 OPS 构建；语料 shape、内容身份与覆盖率按臂记录。耗时仍为人工证据，不进入 CI 门禁。

## [0.5.0-alpha2] — 2026-10-30 — Unstable development prerelease

- This unstable development prerelease summarizes changes since v0.5.0-alpha1. Use an isolated development or test environment rather than replacing a stable installation.
- 本不稳定开发预发布版汇总自 v0.5.0-alpha1 以来的变更，仅建议在隔离开发测试环境中使用，不建议替换稳定安装。

### Improved

- Reconcile official-tool replacement incrementally: plan only the newly created Agent, narrow attributed tool changes to affected Agents and coalesce event bursts, avoiding tool-view scans across all open sessions on each session creation (#464).
- 增量协调原版工具替换：只规划新建 Agent，将有归属的工具变更限定到受影响 Agent，并合并突发事件，避免每次新建会话都扫描所有已开会话的工具视图（#464）。
- Safely reuse private Windows Bash IPC payload generations by executable content identity, protect active generations with durable leases and expose cache usage plus preview-first offline cleanup with explicit stopped-host confirmation (#492).
- 按可执行内容身份安全复用 Windows 私有 Bash IPC 载荷代次，以持久租约保护活动代次，并显示缓存占用、提供默认预览且需明确确认宿主已停止的离线清理（#492）。

### Fixed

- Follow the live session working directory for Native file paths, Bash workdirs and default Native result roots; retain workspace write-authority boundaries and explicit stored-reference roots, and report directory provenance (#475).
- Native 文件路径、Bash 工作目录与 Native 结果默认根目录跟随会话实时工作目录；保留工作区写权限边界与显式存储引用根目录，并报告目录来源（#475）。
- Read classic-xref PDFs whose outline items contain `/Prev`; continue rejecting incremental PDFs when `/Prev` or `/XRefStm` appears in the trailer (#432).
- 修复大纲条目含 `/Prev` 的传统交叉引用表 PDF 无法读取的问题；trailer 中含 `/Prev` 或 `/XRefStm` 的增量 PDF 仍被拒绝（#432）。
- Prepare and purge Windows result caches through the optional cache-only host capability without workspace grants when available; preserve the legacy path on older hosts (#465).
- 宿主提供可选的仅缓存准备能力时，通过该能力准备和清理 Windows 结果缓存，不授予工作区访问权限；旧宿主保留原有路径（#465）。
- Vendor the PTC SDK declaration generator so builds do not depend on the removed host `jsonSchemaToTs` export. This fixes build code generation only; it does not expand the declared host compatibility range or establish full DSH 0.2.2 support (#485).
- 内置 PTC SDK 声明生成器，使构建不再依赖宿主已移除的 `jsonSchemaToTs` 导出。此项仅修复构建代码生成，不扩大声明的宿主兼容范围，也不代表完整支持 DSH 0.2.2（#485）。

### Tests

- Add deterministic Windows replace refusal and sidecar-lock reader regressions from PR #128, with explicit cross-platform skips and an honest coverage map.
- 提取 PR #128 的 Windows replace 拒绝与 sidecar 锁读取确定性回归，准确接入跨平台 skip，并记录覆盖与未测范围。

- Ship the Linux x64 native worker as a `x86_64-unknown-linux-musl` static-pie binary so the artifact carries no `GLIBC_*` floor: the previous gnu build required `GLIBC_2.30`/`GLIBC_2.32` and failed on glibc 2.28 hosts. Add `dsh-ops build-ptc --target <rust-triple>` (staging from `native/target/<triple>/release`) and assert the static link in CI and release.
- Linux x64 原生 worker 改为 `x86_64-unknown-linux-musl` 静态链接（static-pie），发布产物不再带 `GLIBC_*` 下限：此前的 gnu 构建要求 `GLIBC_2.30`／`GLIBC_2.32`，在 glibc 2.28 主机上无法执行。新增 `dsh-ops build-ptc --target <rust-triple>`（从 `native/target/<triple>/release` 取产物），并在 CI 与发布流程中断言静态链接。

## [0.5.0-alpha1] — 2026-10-30 — Unstable development prerelease

- This is an unstable development prerelease relative to v0.4.4, intended for isolated testing rather than stable production use. The single-row configuration is a breaking migration: move saved legacy-row settings into `dsh-ops`; resident tools and dynamic loading are independent.
- 本版本为相对 v0.4.4 的不稳定开发预发布版，仅建议隔离测试，不建议稳定生产环境使用。单行配置属于破坏性迁移：旧行设置需迁入 `dsh-ops`；常驻工具与动态加载独立控制。

- Keep explicit preset integration mounts independent of retired Loader rows; migrate release scope and benchmark switches to the merged row, and retain component behavior checks through a mount-local test fixture.
- 显式预设集成挂载不再被旧 Loader 行退役防护误拦截；发布范围及 benchmark 开关迁移至单行配置，旧组件行为测试使用仅挂载期间有效的局部夹具。

- Separate resident OPS file tools from dynamic loading for Standard, PTC and Cordis; Minimal has no resident-tools option. Preserve on-demand baseline access when residency is off and connect the PTC discovery switch.
- 标准、PTC、创造模式新增独立的 OPS 常驻工具开关，与动态加载相邻；极简模式不提供常驻选项。关闭常驻时基础 API 仍可动态加载，并接通 PTC 动态开关。

- Verify the hide-official assembled surface through the scope view when the host withholds the tool array. DSH 0.2.1 transforms a `PromptPresentation` in `system-prompt/assemble` and attaches `tools` afterwards, so the guard's `Array.isArray(result?.tools)` threw `assembled tool schemas unavailable` for every scoped assembly once `replaceTools` was non-empty — every turn was blocked, not one tool. A host that still supplies schemas keeps the stricter assembled-surface assertion (#413).
- 宿主不再提供工具数组时，hide-official 改由作用域视图核验组装面。DSH 0.2.1 的 `system-prompt/assemble` 只变换 `PromptPresentation`，`tools` 在瀑布之后才追加，于是 `replaceTools` 非空时该校验的 `Array.isArray(result?.tools)` 对每个作用域都抛出 `assembled tool schemas unavailable`——整轮不可用，而非某个工具不可用。仍提供 schema 的宿主保留更严格的组装面断言（#413）。
- Add candidate-only benchmark component switches with conservative patch editing, composed-config verification and a bounded readiness turn. Archive effective switches, show them in reports, and reject comparisons across different candidate switch sets (#296).
- 为 benchmark 增加仅作用于 candidate 的组件开关，保守编辑补丁并核验合成配置及有时限的就绪 turn；归档实际开关、在报告中展示，并拒绝不同 candidate 开关集的混配（#296）。

### Changed — breaking

- The compatibility fallback component and its switch were removed: the four presets,
  the discovery entry, activity capture and the TUI link are the whole surface. A saved
  `compat` section is ignored by the resolver instead of failing startup.
- The bundle now inserts one Loader row named `dsh-ops` (like a single-plugin bundle):
  its browser half mounts on that row, and the Plugins page configures it from one page.
  Per the maintainer's decision that page keeps two bundle switches (hide the official
  tools, dynamic tool discovery) plus four switches per preset (enable the Bash tool,
  hide the host PowerShell, hide the official tools, dynamic tool discovery). The last
  two only apply while the matching bundle switch is on; the mode keeps its saved value
  and the control is disabled. Worker paths, PTC pools, routing text, capture limits and
  the credential fence stay YAML-only, so the page cannot grow into a second settings app.
- Saved patch entries for the old row ids (`dsh-ops-mode-*`, `dsh-ops-discovery`,
  `dsh-ops-compat`, `dsh-ops-panel`, `dsh-ops-tui`, and the older `shell`/`file`/`ptc`/
  `hide-official`/`background`) are tolerated but no longer authoritative: their modules
  log one warning and publish nothing. Move those settings into the single row.
- The optional client carrier (`dsh-ops/lib/profiles/client`) and the
  `dsh-ops settings-profile` command are removed: the single row mounts the browser half
  directly, so the migration is unnecessary and no profile is rewritten.
- 移除了兼容模式组件及其开关：四个预设、动态工具加载、数据采集与 TUI 联动构成全部配置面；已保存的
  `compat` 段会被忽略而不是导致启动失败。
- 现在 bundle 只插入一行 `dsh-ops`：浏览器半侧挂在这一行上，插件页用一个页面配置它。按维护者裁定，
  页面只保留两个总开关（隐藏原版工具、动态工具加载）加上每个预设的四个开关（开启 Bash 工具、
  隐藏宿主 PowerShell、隐藏原版工具、动态工具加载）；后两个仅在对应总开关开启时生效，模式保留
  已保存值、控件置灰。worker 路径、PTC 池、路由补充、采集上限与凭据围栏仍为 YAML-only，
  配置页不会长成第二个设置中心。
- 旧行 id 的已保存补丁条目仍被容忍但不再生效：对应模块记录一条警告并不发布任何东西，请把设置
  迁进这一行。可选承载 bundle 与 `dsh-ops settings-profile` 命令一并删除。

### Changed

- The Plugins page configures all seven rows that have keys (four mode rows, discovery, data
  capture, TUI link) from one schema-driven form: booleans use the host's native Switch, advanced
  keys fold by default, and only keys that actually changed are written with the revision the page
  read. A status section on shell rows and the bundle page reports only the host runtime snapshot and
  owns the install/remove/upgrade actions, which used to live inside the configuration form.
- 插件页面用同一套 schema 驱动的表单配置全部七个有键的行（四个模式行、发现、数据采集、TUI 联动）：
  布尔项使用宿主原生 Switch，高级键默认折叠，只写入真正改动的键并沿用页面读到的 revision。
  shell 行与组合包页面新增状态区，只报告宿主运行时快照；安装/删除/升级动作从配置表单移入该区。

### Fixed

- Resolve Native file paths, Bash workdirs and default result roots through the live DSH
  working-directory service after `working_directory` changes (#447). Keep workspace write
  authority and stored reference roots independent; show directory provenance in file/Bash output.
- The PTC row no longer offers Bash publication and an executor override, which its schema never
  accepted; the discovery page now exposes the worker override, "fail when the worker is missing"
  and the credential fence that already existed in its schema.
- PTC 行的页面不再显示它从未接受的 Bash 发布与执行器路径；发现页面补上了 schema 里已存在的
  worker 路径覆盖、「worker 缺失即失败」与凭据围栏。

### Fixed

- Prepare Windows result caches without granting workspace access when the host supports cache-only preparation; retain the legacy path on older hosts.
- 当宿主支持仅准备缓存时，Windows 结果缓存准备不再授予工作区访问权限；旧宿主继续使用原有路径。

- Withdraw PTC publication and cancel calls when a session leaves its selected preset; keep other
  sessions' discovery selections intact and authorize external calls only in their owned wrapper.
- Diagnose the selected discovery/shell services and scoped publication; clarify the host's
  ancestor-registration/restriction limit for nested unrelated preset integrations.
- 切换离开已接入预设时撤回 PTC 发布并取消调用；保留其他会话的发现选择，外部调用仅在自有包装内授权一次。
- 诊断所选发现/Shell 的服务与作用域发布，并说明无关预设嵌套时宿主继承祖先注册/限制的边界。
- Plan only the new Agent on `agent/created` instead of re-reading every live session's tool
  view, and reconcile the Agents a `tools/change` actually reached; coalesce the passes the host
  emits unattributed. Creating a session no longer costs O(open sessions) tool-view scans, which
  was the visible lag when starting one with many sessions open.
- 新建会话时只规划新 Agent，不再重读所有存活会话的工具视图；`tools/change` 只核对它实际触达的
  Agent，宿主未标注归属的变更合并为一次处理。新建会话不再随已开会话数线性扫描工具视图。

## [0.5.0] — 2026-10-27 — Preset-mode component roster

### Breaking changes

- Replace the seven-row component roster with eight rows: `dsh-ops/mode-minimal`,
  `dsh-ops/mode-standard`, `dsh-ops/mode-ptc` and `dsh-ops/mode-cordis` for the built-in
  presets, `dsh-ops/discovery` for dynamic tool loading, `dsh-ops/compat` for Compatibility
  mode, `dsh-ops/panel` for data inspection and `dsh-ops/tui` for TUI integration. The former
  `dsh-ops/shell`, `dsh-ops/file`, `dsh-ops/ptc` and `dsh-ops/hide-official` rows are gone
  from the bundle; their modules remain as unsupported legacy exports for old profiles.
- A mode row publishes OPS tools only for sessions composed from its preset. Standard and Cordis
  replace the official `read`, `glob` and `grep`; every enabled mode replaces the official
  Windows shell (`pwsh`/`pwsh_persistent` with `ops_bash` on Windows). A replaced tool is
  hidden only while its OPS counterpart is visible in the same scope.
- `dsh-ops/compat` inverts the removed per-tool `replaceTools` selection: enabling
  Compatibility mode keeps every official tool visible while OPS tools stay available, and lifts
  hiding without unloading any row. It is off by default; while it is on, token efficiency and
  model ability are reduced.
- Windows sessions route command execution through `ops_bash` instead of the official `pwsh`
  when a mode row is enabled and the OPS counterpart is visible.
- Restore the OPS icon on every component row.

### Upgrade

- Delete saved profile patch overrides for `dsh-ops-shell`, `dsh-ops-file`, `dsh-ops-ptc` and
  `dsh-ops-hide-official`; a leftover override names no row in the new bundle and produces a
  startup `patch: entry ... not found` warning. Set the mode switches you want afterwards.
- The optional client carrier migration now only switches the profile bundle name. It preserves
  every component row, switch and effective configuration; the nested client bundle renames only the
  standard-mode row to the package root, so a name-qualified `dsh-ops/mode-standard` override is
  refused for manual review instead of being rewritten.

## [Unreleased]

- Unify Native/discovery/PTC file and result publication with typed Outcome values and separate compact Native rendering; preserve fresh-read evidence, CAS and authority. Result uses one put/page/release schema, rejects Native put before IO, and defaults root to live cwd in both projections. Real source/grant changes conservatively invalidate all old steps sharing that registration; resolve again, never automatically replay.
- Native/发现/PTC 文件与 result 统一发布，执行值为类型化 Outcome，Native 文本独立紧凑渲染，保留新鲜读取证据、CAS 与权威检查。result 统一 put/page/release schema，Native put 在 IO 前拒绝，两投影 root 均默认实时 cwd；真实来源/grant 变化保守使共享注册旧步全部失效，须重新 resolve，禁止自动重放。

- Embed the complete frozen official Niubash v1.5.0 Windows x64 payload as the default shell backend; verify source and per-call execution trees, include preparation in cancellation/deadlines, preserve results on cleanup failure, and integrate managed install/status/select/removal. Missing payloads never switch implicitly to ambient Bash; explicit Git Bash and POSIX system Bash remain supported. This full-package-first choice does not rule out rubash-only later.
- Windows x64 默认 Shell 改为固定官方 Niubash v1.5.0 完整载荷；校验源树及每调用执行树，准备阶段纳入取消/超时，清理失败不覆盖结果，并接通托管安装/状态/选择/卸载。缺载荷不隐式切换环境 Bash，保留显式 Git Bash 与 POSIX 系统 Bash。这是先完整包的阶段选择，不否定后续 rubash-only。

- Let `/Prev` and `/XRefStm` be ordinary PDF dictionary keys: they mark an unsupported
  incremental update only as trailer keys, so an outline item's `/Prev` no longer makes the
  whole document unreadable (#427).
- 允许 `/Prev` 与 `/XRefStm` 作为普通 PDF 字典键：仅当它们出现在 trailer 中才表示不支持的增量更新，大纲项里的 `/Prev` 不再使整份文档被判不可读（#427）。

- Add current-scope `ops_status` diagnostics and public `diagnose(ctx, agent)` inspection; report integration, host/runtime, presentation and external provider readiness without executing or activating capabilities (#440).
- 新增当前作用域 `ops_status` 与公开 `diagnose(ctx, agent)`，区分接入、宿主/运行时、展示及外部提供者状态，不执行或激活能力（#440）。
- Expose opt-in Native capability providers with original names/contracts, explicit preset allow/startup/disable controls, per-instance selection invalidation and provider-owned authorization; reuse scoped discovery publication without requiring the OPS worker for external-only sessions (#440).
- 开放 Native 第三方能力注册，保留原名与契约，预设显式允许/启动/禁用，按实例撤销选择并由提供者负责授权；复用作用域发现发布，纯外部会话不依赖 OPS worker（#440）。
- Add explicit `dsh-ops/integration` preset opt-in with independent files, Bash, Native/PTC, discovery, replacement and guidance choices; unknown presets no longer receive the bundled discovery row implicitly. Existing headless/built-in and explicit legacy components retain their compatibility paths (#440).
- 新增 `dsh-ops/integration` 显式预设接入，独立控制文件、Bash、Native/PTC、发现、替换和提示词；未知预设不再隐式获得 bundle 的发现行。内置/无预设 headless 与显式 legacy 组件保留兼容路径（#440）。
- Separate scoped Native publication and replacement lifecycle from built-in preset policy; move Native rendering/read evidence to `file/native` and typed PTC projection to `ptc/projection`, without changing tool contracts or component exports (#440).
- 将作用域内 Native 发布与替换生命周期从内置预设策略分离；Native 渲染/读取证据归入 `file/native`，类型化 PTC 投影归入 `ptc/projection`，工具契约和组件导出保持不变（#440）。
- 收敛所有 DSH 产品类型、懒加载 scope 与 profile carrier 入口到项目自有 `adapter/dsh` 边界；保持现有 Cordis 工具注册、提示词、权限、subprocess、PTC、结果与 UI 行为不变，并将宿主兼容声明扩展至 `>=0.2.0-rc.2 <0.2.2-0`，覆盖已验证的 DSH 0.2.1-rc.4。
- Converge DSH product types, lazy scope loading and profile-carrier entrypoints behind the project-owned `adapter/dsh` boundary without changing existing Cordis tool, prompt, policy, subprocess, PTC, result or UI behavior; widen the bounded host range to `>=0.2.0-rc.2 <0.2.2-0`, including validated DSH 0.2.1-rc.4.
- Make benchmark model/reasoning selections actual shared routing conditions, archive composed configuration, and record the condition in sealed evidence. Repeated selections produce separate condition groups and reports; cross-condition pairing is refused, while historical runs remain readable as unknown (#294).
- 将 benchmark 的模型与思考档位选择用于两臂实际路由，归档合成配置并在封存证据中记录条件。重复选项生成独立条件组和分组报告，拒绝跨条件配对；历史运行仍可按未知条件读取（#294）。
- Make benchmark setup skip Windows-only checks explicitly on POSIX, preserve platform/component configuration in summaries and sealed arms, reject cross-platform comparisons by default, and expand the optional tools smoke to Linux, Windows and macOS (#295).
- 基准准备在 POSIX 上明确跳过 Windows 专用检查，普通摘要和封存数据保留平台及组件配置，默认拒绝跨平台混配，可选 tools 自检覆盖 Linux、Windows、macOS（#295）。
- Document the owned Bash restriction boundary and publication switch (#380),
  provider tool-change error ownership (#367), and scoped discovery troubleshooting (#346).
- 说明 Bash 自有工具的掩码边界与发布开关、提供商工具变更错误的职责边界及 discovery 作用域排查方法。
- Add macOS Intel (`darwin-x64`) as a first-class native target on macOS 13+: accept it in the resolver and profile commands, declare it in every component row, ship its Mach-O worker with a receipt, and add a non-blocking `macos-15-intel` CI leg plus the fourth release artifact. The Intel leg measured 318 s, so it follows the >300 s non-blocking rule. macOS 12 is not part of this support: its kernel lacks `CLONE_ACL`, so the write path fails closed; that fallback is a separate follow-up. See [macOS](macos.md).
- 将 macOS Intel（`darwin-x64`）作为 macOS 13+ 的一等原生目标：解析器与 profile 命令接受它，所有组件行声明它，发布其 Mach-O worker 与收据，并新增非阻塞的 `macos-15-intel` CI leg 与第四个发布 artifact。Intel leg 实测 318 秒，因此按 >300 秒规则作为非阻塞信号。macOS 12 不在本次支持范围内：其内核缺少 `CLONE_ACL`，写路径会 fail closed；该回退是独立后续项。说明见 [macOS](macos.zh.md)。
- Declare DSH 0.2.0-rc.2 and 0.2.1-rc.2 consistently in engines/peers, export every
  component icon, and validate bundle composition with the host patch API (#200).
  中英文兼容范围、组件图标导出与升级检查同步更新；宿主 patch 校验拒绝丢失目标的 override。
- Derive discovery names, file mutation/rendering classes, retrieval continuations, read observations, PTC residency and browser replacement choices from shared catalogue facts. Check all component declarations and explicit bundle defaults against runtime definitions, cover every worker tool in the Rust dispatch boundary, and expose missing shell/discovery settings fields with explicit compatibility exclusions (#315).
- 从共享目录定义派生发现工具名、文件变更渲染分类、读取续页、读取观察、PTC 常驻状态及浏览器替换选项。将各组件声明和 bundle 显式默认值与运行时逐项校验，覆盖全部工具的 Rust 分派边界，并补齐 shell/discovery 设置字段、明确兼容字段的排除项（#315）。
- Add opt-in `exactTotal: false` to grep for bounded prefix queries. Stop after the requested matching rows, report lower bounds without stable continuation, and preserve exact totals by default and for summaries. Keep invalid encoding as an explicit coverage gap instead of inventing a complete total (#384).
- grep 新增可选 `exactTotal: false`，按所需匹配行数提前停止，返回下界且不提供稳定续页；默认查询和 summary 保留完整扫描。无效编码仍明确标为覆盖缺口，不伪造完整总数（#384）。
- Summarize large intact JSON spills for successful Native foreground Bash calls, with bounded samples and a full-output path. Preserve canonical/PTC values, stderr, exit status, host spill ownership and fallback rendering; add no command rewriting or runtime dependency (#297).
- 成功的 Native 前台 Bash 调用可将大型完整 JSON 溢出输出显示为有限样本和完整输出路径；规范/PTC 数据、stderr、退出状态、宿主溢出存储及降级展示保持不变，不重写命令、不增加运行依赖（#297）。
- Present `ops_bash` through the host's terminal-card contract with multiline commands, cwd, captured output and durable exit/signal facts. Background jobs retain their collection guidance; older UIs retain generic rendering (#32).
- `ops_bash` 通过宿主 terminal card 契约展示多行命令、工作目录、已捕获输出和持久化退出码/信号；后台任务保留收集指引，旧 UI 保留通用展示（#32）。
- Isolate PTC and discovery presentation probes by inheritance family so an unanswered host hook cannot block unrelated roots. Cancel obsolete probe waits on supersession, disposal and unload; reject late publication while preserving atomic family overlays and live authority checks (#359).
- PTC 与 discovery 的呈现探测按继承族隔离，宿主 hook 未返回时不阻塞无关根会话；探测被取代、销毁或卸载时取消旧等待并拒绝迟到发布，同时保留继承族原子叠加层与实时权限检查（#359）。
- Defer and coalesce Bash lifecycle publication until session event delivery completes, preserve live authority checks for retained callbacks, and cancel queued publication on unload (#386). Accept text-only prompt presentation hooks without weakening complete PTC assembly checks (#387). Add a delayed-discovery first-prompt regression for the readiness fix already integrated in #366 (#375).
- Bash 生命周期发布延后到会话事件分发结束后并合并通知，保留旧回调的实时权限校验，卸载时取消待发布任务（#386）；兼容纯文本提示词呈现 hook，同时保留完整 PTC 装配检查（#387）。为 #366 已合入的就绪修复增加延迟 discovery 首轮回归（#375）。
- Reuse discovery presentation decisions with live context/session/policy inputs and explicit prompt, configuration and service invalidation; keep pre-step and execution checks fresh. Avoid empty Native provider notifications (#345, #333).
- discovery 按实时 context/session/policy 输入复用呈现判定，并在 prompt、配置和服务变化时失效；pre-step 与执行检查保持新鲜。不为空 Native provider 发送通知（#345、#333）。
- Publish PTC projections by affected inheritance family, merge superseded requests and track hidden Native provider changes. Attribute OPS-owned tool changes locally so independent sessions keep their definitions and cached probes; unknown external changes remain conservative (#333).
- PTC 投影按受影响继承族发布，合并被取代的请求并跟踪隐藏 Native provider 变化。OPS 工具变化在本地记录作用域，使独立会话保留定义与缓存探测；未知外部变化仍保守处理（#333）。
- Retain unchanged Bash layers and inherited restrictions; explicitly refresh definitions when shared jobs or executor services change. Add real-host bounded-probe/event and definition-identity regressions (#333).
- 保留未变化的 Bash 层与继承限制，仅在共享 jobs 或执行器服务变化时显式刷新定义；增加真实宿主探测/事件有界和定义身份回归（#333）。

- Read the tool names the tooling sections render through the scope view instead of the schema projection. `visibleTools` (the `tooling:shell`/`tooling:file` prompt section and the host-shell denial gate) asked `tools.schemas()` and kept only the names, so every prompt assembly paid one deep copy of every visible definition: 34.2 ms for 258 tools at the issue's own surface shape on the published 0.2.1-rc.2 runtime, against 0.043 ms through `tools.view()` — about 800x for the same name list in the same order, verified against `schemas()` for a scoped key and for the global layer. Cost tracks nested schema nodes, not payload bytes: the same host spends 16.5 ms on 811 KB of flat string fields but 34.2 ms on 705 KB carrying eight nested groups per tool, so the fixture is pinned to the issue's measurement (705,008 bytes of `parameters` against the recorded 691,714). The discovery pre-step probe is deliberately left alone: its per-step assembly is the path by which a presentation that flips without the names moving corrects itself, so memoizing it there trades a measured cost for a correctness regression (#369).
- 工具区段取工具名改用 scope 视图，不再走 schema 投影。`visibleTools`（`tooling:shell`/`tooling:file` 提示词区段与宿主 shell 拒绝门）之前问 `tools.schemas()` 后只保留名字，于是每次提示词装配都要把所有可见定义深拷贝一遍：已发布的 0.2.1-rc.2 运行时上，按 issue 自身的表面形状造 258 工具要 34.2 ms，而走 `tools.view()` 只要 0.043 ms——同一份名字、同一顺序下约 800 倍，并在 scoped key 与全局层两种形态下逐一对照 `schemas()` 验证一致。代价取决于 schema 的嵌套节点数而非 payload 字节：同一宿主上 811 KB 的扁平字符串字段只要 16.5 ms，而 705 KB、每工具八组嵌套对象要 34.2 ms，因此 fixture 按 issue 的度量固定（`parameters` 合计 705,008 字节，issue 记录值 691,714）。discovery pre-step 探针刻意不动：它每步的那次装配正是「呈现已翻转但工具名未变」这类 scope 自我纠正的路径，在那里加备忘等于用实测成本换正确性回归（#369）。
- Read the per-publish surface from the scope's derived view instead of its wire schemas, and carry the definition identity in the key. `surfaceOf` asked `tools.schemas()` for the names it memoizes, and that projector rebuilds one deep copy of every visible parameter schema per call: on the published 0.2.1-rc.2 tool runtime a single 258-tool read costs 24.58 ms against 0.094 ms for one view read naming the same surface, so the memo key cost more than the prompt assembly it was meant to skip — measured end to end with 1/2/4/8 agents the probe ran 6.5/14.3/32.8/58.2 ms before and 25.9/47.4/94.6/198.4 ms after, i.e. 2.9–4.0x the work it saves. Names now come from `tools.view(scope).visible`, which resolves the same visible map without projecting it; `schemas()` is kept as a fallback for a runtime that does not expose a view. The key pairs each name with a `WeakMap` identity for the definition the view holds, because a names-only key returns a stale hit when a scoped registration shadows a global of the same name — the shadow is what a publish captures, so missing it publishes nothing on the change that owed a republish. Identity costs one lookup against an object already in hand rather than the `tools.get()` pairing that would rebuild the whole view per name and turn the key into O(names²) (#368, #369).
- 每次发布的工具快照改为读取 scope 的派生视图，不再读取其 wire schema，并让键携带定义身份。`surfaceOf` 之前用 `tools.schemas()` 取名当备忘键，而该投影每次调用都会把所有可见工具的参数 schema 深拷贝一遍：在已发布的 0.2.1-rc.2 工具运行时上，一次 258 工具读取要 24.58 ms，而读取同一份表面的单次视图只要 0.094 ms，于是这个备忘键比它想省掉的那次提示词装配更贵——端到端实测 1/2/4/8 个 agent 时，探针改动前为 6.5/14.3/32.8/58.2 ms，改动后为 25.9/47.4/94.6/198.4 ms，即多做了 2.9–4.0 倍的功。现在工具名取自 `tools.view(scope).visible`，它在不投影的前提下解出同一份可见映射；保留 `schemas()` 作为运行时未暴露视图时的回退。键为每个名字配上该视图所持定义的 `WeakMap` 身份，因为只含名字的键在 scoped 注册遮蔽同名全局定义时会返回陈旧命中——被遮蔽的那份定义才是发布实际捕获的对象，漏掉它就会在该重新发布的变化上什么都不发。身份只需对已持有的对象查一次表，而非改用 `tools.get()` 逐名配对（后者会为每个名字重建整份视图，把键的代价变成 O(名字数²)）（#368、#369）。
- Keep the per-agent re-probe from retiring live registrations or stranding an unpublished surface. `reconcile` advanced its epoch on every call, so the passes the new `targets` argument turns into no-ops still invalidated every published `execute` guard and every Native shadow, which then answered `POLICY_DENIED` for a scope that was still authoritative; and a probe recorded its surface on the entry before the republish that consumes it ran, so a pass a later reconcile superseded left the next pass reading that surface as already published and returning early forever, which is how a PTC verdict could never take effect. A separate `published` counter now moves only when a pass actually republishes, the guards compare it, and probed surfaces stay pending until that republish commits them. `discovery` compares `published` for the same reason its probe cannot: assembling the prompt reconciles other scopes. A departure's empty target set is also a probe-free pass now, instead of being normalized to "no restriction" and re-probing every survivor, and the per-publish snapshot reads tool names through one shared `surfaceOf` rather than a copy per plugin (#368).
- 让逐 agent 重探针不再作废仍有效的注册，也不再把未发布的结果留在 entry 上。`reconcile` 每次调用都推进 epoch，于是新增 `targets` 参数变成空转的那些 pass 仍会作废所有已发布的 `execute` 守卫与 Native 影子工具，它们随后对仍然有效的 scope 返回 `POLICY_DENIED`；探针还会在消费它的那次重发布执行之前就把 surface 记到 entry 上，被后一次 reconcile 取代的 pass 由此让下一个 pass 把该 surface 当作已发布而永远提前返回，PTC 判定因此始终无法生效。现在单独的 `published` 计数器只在某个 pass 真正重发布时推进，守卫改为比较它，探针结果保持待提交直到那次重发布写入。`discovery` 同样比较 `published`：它的探针要装配提示词，而装配会 reconcile 其它 scope。离开 agent 时的空目标集合现在是真正的免探测 pass，不再被归一化成“无限制”而对全部幸存者重探；每次发布的工具快照改由共享的 `surfaceOf` 读工具名，不再每个插件各存一份（#368）。
- Stop re-probing every tracked agent on each PTC publish. `ptc` and `discovery` both assembled the entire prompt once per agent per reconcile, so a new session paid for every session still tracked: on Windows x64 with 38 bundles the same `session/create` took 264 / 308 / 396 / 475 / 590 / 681 / 748 / 947 ms over eight rounds. Each agent now memoizes its presentation verdict against the tool names it publishes and re-probes only when that set changes, `reconcile` accepts the agents a change actually touches, and the per-publish tool snapshot reads names instead of rebuilding a scope view per tool. The same eight rounds now measure 195 / 226 / 270 / 260 / 295 / 329 / 358 / 373 ms (#333, #359).
- 不再在每次 PTC 发布时重新探测全部已跟踪 agent。`ptc` 与 `discovery` 都在每次 reconcile 里对每个 agent 完整装配一次提示词，因此新建一个会话要付出所有仍在跟踪的会话的代价：Windows x64、38 个 bundle 下，同一个 `session/create` 八轮为 264 / 308 / 396 / 475 / 590 / 681 / 748 / 947 ms。现在每个 agent 按自己发布的工具名缓存呈现判定、只有该集合变化时才重新探测，`reconcile` 接受「本次真正受影响的 agent」，每次发布的工具快照只读工具名而不再为每个工具重建一次 scope 视图。同样八轮实测为 195 / 226 / 270 / 260 / 295 / 329 / 358 / 373 ms（#333、#359）。
- Run CI on every PR target branch, including stacked feature branches; provide a checked ruleset payload and explicit administrator acceptance steps for required checks (#303). Repository enforcement still requires admin application.
- CI 覆盖所有 PR 目标分支（包括堆叠功能分支），提供校验过的规则 JSON 与管理员验收步骤（#303）；仓库强制保护仍需管理员实际应用。

- Stop `dsh-ops-hide-official` from blocking a `run_code` (PTC) scope when `replaceTools` is set. That scope presents one program entry, and the selected counterparts are SDK functions rather than owned native providers, so readiness could never be proven and every PTC session failed prompt assembly with `READINESS_BLOCKED` as soon as one tool was selected. Readiness is now judged on the assembled surface: a scope that really kept a selected official tool still fails closed, while a collapsed scope's transport is not gated and the selected official names stay refused there.
- 修复 `dsh-ops-hide-official` 在设置 `replaceTools` 后阻塞 `run_code`（PTC）作用域的问题。该作用域只呈现一个程序入口，所选替代工具是 SDK 函数而非已拥有的 native provider，就绪状态永远无法成立，只要选择了一项工具，每个 PTC 会话的提示词组装都会以 `READINESS_BLOCKED` 失败。现在改以装配出的表面判定：真正保留了所选官方工具的作用域仍然失败闭合；折叠作用域的 transport 不再被门禁阻塞，所选官方工具在该作用域内仍被拒绝。
- Name the bytes each published checksum covers (#300): `SHA256SUMS` is authoritative for the released tarballs, and every tarball records its native worker's digest in `runtime/<target>/provenance.json`; the Release body defines neither. The 0.3.1 notes headed that table `Target | SHA-256` and listed the worker digest, while 0.3.2 kept the heading and listed the ZIP digest, so anyone comparing archive against worker saw a false mismatch. The troubleshooting guides now carry the in-package check (`node package/bin/native-runtime.mjs check --root package --platform <target>`), which needs no platform-specific hashing tool, and `docs/PROVENANCE.md` records the historical mismatch. Published Release bodies are left as they were.
- 说明已发布的摘要到底覆盖哪些字节（#300）：`SHA256SUMS` 是发布 tarball 的权威，每个 tarball 在 `runtime/<target>/provenance.json` 里记录自带 native worker 的摘要，两者都不由 Release 正文定义。0.3.1 的正文把 `Target | SHA-256` 填成 worker 摘要，0.3.2 在同样表头下填成 ZIP 摘要，比对归档与 worker 的人因此看到假的不匹配。排查文档新增包内校验命令（`node package/bin/native-runtime.mjs check --root package --platform <target>`），不依赖平台专有的哈希工具；`docs/PROVENANCE.md` 记录这段历史口径。已发布的 Release 正文保持原样。
- Make the Windows CI leg non-blocking while keeping it running on every event (#316): split `validate` into blocking `validate-posix` (Linux x64, macOS arm64) and `continue-on-error` `validate-windows`, and keep `ci-required` from depending on any `continue-on-error` job, so the aggregate neither waits for nor fails with the slowest leg. On `main` after #307 the Windows leg takes 527 / 529 s — up from 482 s before #307, because `npm ci` now downloads the 411 MB Windows Bash payload — against 136–139 s (Linux) and 168–182 s (macOS). `scripts/check-workflows.mjs` now enforces "every blocking job in the aggregate, no non-blocking job in it" and that the aggregate's failure loop names exactly the blocking jobs, so a job cannot stay in `needs` but escape judgement; the Windows result is a signal to act on, not a merge gate.
- 将 CI 的 Windows 腿改为非阻塞、但仍每次触发都运行（#316）：把 `validate` 拆成阻塞的 `validate-posix`（Linux x64、macOS arm64）与 `continue-on-error` 的 `validate-windows`，并让 `ci-required` 不依赖任何 `continue-on-error` job，聚合既不等待也不随最慢的一腿失败。`main` 在 #307 合入后实测 Windows 腿 527 / 529 秒（#307 之前 482 秒，因为 `npm ci` 现在要拉 411 MB 的 Windows Bash 载荷），Linux 136–139 秒、macOS 168–182 秒。`scripts/check-workflows.mjs` 现在强制“每个阻塞 job 都在聚合里、聚合里没有非阻塞 job”，并要求失败判定循环里的 job 集合与阻塞集合完全相等，避免 job 留在 `needs` 却逃过判定；Windows 结果是待处理的信号，不是合并门禁。
- Bound each `ops_replace` output to the same 32 MiB UTF-8 byte ceiling as file writes. Check expansion with overflow-safe arithmetic for the entire plan before constructing replacement content or publishing any file, including dry runs; an over-limit target returns `OUTPUT_LIMIT` with no file changes (#330).
- 将 `ops_replace` 的每个文件产出限制为与文件写入相同的 32 MiB UTF-8 字节上限。在构造替换内容或发布任何文件前，使用检查溢出的算术核验整个计划，dry-run 使用相同口径；任一目标超限即返回 `OUTPUT_LIMIT`，不修改任何文件（#330）。
- Anchor a POSIX-style absolute `workdir` on Windows sessions (#318). bash itself writes `/d/…` for `D:\…` and models follow that spelling, but the `/`-rooted form slipped past the `driveRooted` escape in `sessionWorkdir` and reached the executor unchanged, where Node's `fs` read it against the *host process's* current drive: with no such directory there, a path that exists was reported as `must be an existing directory`; with a decoy directory there, the command ran in the wrong tree with exit 0. The drive-letter form (`/d/x`, `/d`) is now mapped onto `D:\x` and anchored and validated like any other absolute path; a drive-less POSIX absolute (`/`, `/tmp/x`) is refused with the reason and the accepted spellings, so nothing silently falls back to an unrelated drive. Forward-slash UNC (`//server/share`) keeps its passthrough, `\child` and `D:child` keep their #180 anchoring, and POSIX sessions are unchanged.
- Windows 会话上的 POSIX 风格绝对 `workdir` 现在正确锚定（#318）。bash 自身把 `D:\…` 写作 `/d/…`，模型也沿用这种写法；但 `/` 开头的形态躲过了 `sessionWorkdir` 里为 `\child` 设的 `driveRooted` 分支，原样到达执行器后被 Node 的 `fs` 按**宿主进程当前盘**解读：那里没有目录时，明明存在的路径被报成 `must be an existing directory`；那里恰有同名目录时，命令会在错误的目录里 exit 0 静默执行。现在带盘符的写法（`/d/x`、`/d`）会映射为 `D:\x`，与其它绝对路径走同样的锚定与校验；无盘符的 POSIX 绝对路径（`/`、`/tmp/x`）被显式拒绝并说明原因与可接受写法，不再静默落到无关盘符。正斜杠 UNC（`//server/share`）维持原样透传，`\child` 与 `D:child` 保留 #180 的锚定语义，POSIX 会话行为不变。
- Preserve caller-installed tool precedence after the required private MSYS `usr/bin`, before optional bundled `ucrt64/bin` and `cmd` programs (#364). Clarify that `script_path` always uses Bash. Supply empty stdin through a closed pipe instead of Windows NUL, retaining EOF semantics while avoiding the reported MSYS fd-0 device initialization condition (#372).
- 保持用户自行安装工具的优先级：仅必要的私有 MSYS `usr/bin` 在前，可选的 `ucrt64/bin` 和 `cmd` 排在用户 PATH 后（#364）。明确 `script_path` 始终使用 Bash。空 stdin 改用立即关闭的管道，保留 EOF 语义并避免报告中的 MSYS fd-0 设备初始化条件（#372）。
- Add concise, field-level help to discoverable core file-tool input schemas, including quoted glob-array examples, regex/literal distinctions, search defaults and preview semantics. Keep resident `read_files`, validation constraints and runtime behavior unchanged; improved guidance does not guarantee model-generated JSON correctness (#328).
- 为按需发现的核心文件工具输入 schema 补充简短字段说明，包括带引号的 glob 数组示例、正则与字面量的区别、搜索默认值和预览语义。常驻 `read_files`、校验约束和运行时行为不变；改善指引不代表保证模型生成的 JSON 一定正确（#328）。
- Report unsupported update locks as `LOCK_UNSUPPORTED` instead of a misleading `REVISION_CONFLICT`; actual writes on filesystems without the required lock support remain refused (#326).
- 文件系统不支持所需更新锁时返回 `LOCK_UNSUPPORTED`，不再误报 `REVISION_CONFLICT`；此类文件系统上的实际写入仍然被拒（#326）。

- Restore UNC directory enumeration for `ops_glob`, `ops_grep` and directory-level `ops_replace`: enumerate through the validated display path, verify before and after that it still names the opened directory, and report `PATH_CHANGED` instead of a possibly complete empty result (#326).
- 恢复 `ops_glob`、`ops_grep` 与目录级 `ops_replace` 的 UNC 目录枚举：通过已校验的 display 路径枚举，并在枚举前后校验它仍指向已打开的目录；目录被替换时返回 `PATH_CHANGED`，避免将替换后的目录误报为完整结果（#326）。
- Use `ops_bash`'s description as the host job label, and include the same label in background/promoted results and their rendered text (#322). Keep command/script/default fallbacks for internal callers without a description; document migration from the retired OPS background tools to host job controls.
- `ops_bash` 使用任务说明作为宿主 job 标签，后台及超时转后台的返回值和显示文本同时带上该标签（#322）。内部调用未提供说明时保留命令、脚本路径及默认名称回退，并补充旧 OPS 后台工具迁移到宿主任务控制的说明。
- Keep `ref://` result references usable on Linux hosts whose sandbox runs workers under bwrap (#337). bwrap gives workspace-write children a private tmpfs over `/tmp`, so the PTC worker behind `ops_result` never saw the session cache that the host keeps below `tmpdir()`: every page returned `REFERENCE_EXPIRED`, and the session purge silently left the cache behind. The worker argv now binds exactly that one private (0700, owner-checked) cache directory back in, for page/put and for the session purge. Landlock, Seatbelt, Windows and read-only bwrap are unchanged.
- 修复 Linux 宿主沙箱走 bwrap 时 `ref://` 结果引用不可用（#337）：bwrap 给 workspace-write 子进程挂了私有 tmpfs `/tmp`，`ops_result` 背后的 PTC worker 看不到宿主放在 `tmpdir()` 下的会话缓存，于是每次分页都报 `REFERENCE_EXPIRED`，会话清理也悄悄把缓存留在原地。现在 worker 的 argv 只把这一个私有（0700、校验属主）缓存目录重新绑定进去，分页/写入和会话清理都覆盖。Landlock、Seatbelt、Windows 与只读 bwrap 行为不变。
- Classify Native file and `ops_result` outcomes in the OPS TUI sidebar from bounded, replayable presentation metadata rather than compact model text. Preserve PTC child JSON handling and exclude paths, content and error messages from the metadata; cover the producer and consumer in always-on tests and the real dsh-TUI host loop (#339).
- OPS TUI 侧栏通过有界、可重放的展示元数据识别 Native 文件工具和 `ops_result` 的业务结果，不再尝试解析面向模型的精简文本。保留 PTC 子调用的 JSON 处理，元数据不含路径、正文和错误消息；补充 CI 必跑的生产/消费回归及真实 dsh-TUI 宿主闭环测试（#339）。
- Distinguish ordinary nonzero Bash exits (`failure.code: EXIT_CODE`, `retry: after-input-change`) from interrupted or unavailable execution. Keep failed command status and unknown side effects, but let callers inspect output and correct inputs instead of categorically forbidding another command. Timeout, cancellation, signal death and execution refusals retain their existing retry guidance (#331).
- 将 Bash 正常结束但退出码非零（`failure.code: EXIT_CODE`、`retry: after-input-change`）与执行中断或执行器不可用区分开。保留失败状态和副作用未知，不再一概禁止再次调用，而是指导先检查输出并修改输入；超时、取消、信号终止和执行拒绝的重试语义不变（#331）。
- Retry a quarantined Bash IPC generation with a bounded backoff (100/200/400/800/1000 ms, about 2.5 s in total) instead of stranding it on the first refusal. On Windows a freshly written generation can stay un-renamable for about 1.5 s — observed up to 1.64 s: the same rename that raises `EPERM` at +2 ms succeeds later, from another process too, so a single attempt turned a recovery the cache would have finished a moment later into "could not be quarantined" and failed the `bash-ipc` suite with it (#352). The budget is deliberately above that worst measured sample; only `EPERM`/`EBUSY`/`EACCES` are retried, and the publish rename uses the same helper.
- 隔离 Bash IPC generation 时改用 100/200/400/800/1000 ms 有界退避重试（累计约 2.5 秒），不再因第一次拒绝就把缓存搁置。Windows 上新写入的 generation 约 1.5 秒内不可改名——实测最坏到 1.64 秒：同一条 rename 在 +2 ms 报 `EPERM`、稍后成功（换进程同样如此），单次尝试会把本可稍后完成的恢复变成 "could not be quarantined"，`bash-ipc` 套件也随之变红（#352）。预算刻意高于这一最坏样本；只对 `EPERM`/`EBUSY`/`EACCES` 重试，发布用的 rename 走同一助手。

- Relicense the current distribution as MIT. FastCtx was removed in 0.3.2, so the composite `MIT AND Apache-2.0` statement no longer describes the code; earlier releases keep their own notices, and FastCtx's Apache-2.0 text and required attribution remain in `licenses/fastctx/` and `NOTICE` for them.
- 当前发行版改为 MIT 许可。FastCtx 已在 0.3.2 移除，复合 `MIT AND Apache-2.0` 不再描述现有代码；早期版本保留各自声明，FastCtx 的 Apache-2.0 文本与要求转载的归属仍保留在 `licenses/fastctx/` 与 `NOTICE` 中。
- Reserve the exact `.dsh-ops` component case-insensitively on absolute public file-tool paths as well as relative batch paths. Reads, writes, edits, copy/move sources and destinations, removals, and explicit search/replace paths return `PATH_RESTRICTED` before content access or publication. Preserve ordinary hidden-search exclusions and trusted batch audit/result/cache lifecycle access (#329).
- 绝对路径公开文件工具与相对 batch 通道统一将完整组件 `.dsh-ops` 视为保留名，忽略大小写。读取、写入、编辑、复制/移动的源与目标、删除及显式搜索/替换路径均在内容访问或发布前返回 `PATH_RESTRICTED`；保留普通隐藏搜索排除规则，以及可信 batch 审计、结果和缓存生命周期访问（#329）。

- Fix independent restricted Windows Bash roots failing to reopen the current user's MSYS shared section while another root is alive (#363). Preserve the original ACL and the existing verified object-directory, pagefile-only and Low restricted-token boundaries; unrelated sections and filesystem permissions are unchanged.
- 修复 Windows 受限模式中，一个 Bash 根进程仍在运行时，独立根进程无法重新打开当前用户的 MSYS 共享段的问题（#363）。保留原有 ACL，以及经过验证的对象目录、仅分页文件共享段、Low 受限令牌边界；不改变其它共享段和文件系统权限。

### Fixed

- Withdraw PTC publication and cancel calls when a session leaves its selected preset; keep other
  sessions' discovery selections intact and authorize external calls only in their owned wrapper.
- Diagnose the selected discovery/shell services and scoped publication; clarify the host's
  ancestor-registration/restriction limit for nested unrelated preset integrations.
- 切换离开已接入预设时撤回 PTC 发布并取消调用；保留其他会话的发现选择，外部调用仅在自有包装内授权一次。
- 诊断所选发现/Shell 的服务与作用域发布，并说明无关预设嵌套时宿主继承祖先注册/限制的边界。

## [0.5.0] — 2026-10-27 — Preset-mode component roster

### Breaking changes

- Replace the seven-row component roster with eight rows: `dsh-ops/mode-minimal`,
  `dsh-ops/mode-standard`, `dsh-ops/mode-ptc` and `dsh-ops/mode-cordis` for the built-in
  presets, `dsh-ops/discovery` for dynamic tool loading, `dsh-ops/compat` for Compatibility
  mode, `dsh-ops/panel` for data inspection and `dsh-ops/tui` for TUI integration. The former
  `dsh-ops/shell`, `dsh-ops/file`, `dsh-ops/ptc` and `dsh-ops/hide-official` rows are gone
  from the bundle; their modules remain as unsupported legacy exports for old profiles.
- A mode row publishes OPS tools only for sessions composed from its preset. Standard and Cordis
  replace the official `read`, `glob` and `grep`; every enabled mode replaces the official
  Windows shell (`pwsh`/`pwsh_persistent` with `ops_bash` on Windows). A replaced tool is
  hidden only while its OPS counterpart is visible in the same scope.
- `dsh-ops/compat` inverts the removed per-tool `replaceTools` selection: enabling
  Compatibility mode keeps every official tool visible while OPS tools stay available, and lifts
  hiding without unloading any row. It is off by default; while it is on, token efficiency and
  model ability are reduced.
- Windows sessions route command execution through `ops_bash` instead of the official `pwsh`
  when a mode row is enabled and the OPS counterpart is visible.
- Restore the OPS icon on every component row.

### Upgrade

- Delete saved profile patch overrides for `dsh-ops-shell`, `dsh-ops-file`, `dsh-ops-ptc` and
  `dsh-ops-hide-official`; a leftover override names no row in the new bundle and produces a
  startup `patch: entry ... not found` warning. Set the mode switches you want afterwards.
- The optional client carrier migration now only switches the profile bundle name. It preserves
  every component row, switch and effective configuration; the nested client bundle renames only the
  standard-mode row to the package root, so a name-qualified `dsh-ops/mode-standard` override is
  refused for manual review instead of being rewritten.
  
## [0.4.1] — 2026-10-20 — Update locks stop leaving files behind

- Stop the update lock from leaving `.dsh-ops-update-*.lock` sidecars behind (#319). The writer that takes the lock removes it on release, and only after proving the name still leads to the inode it locked, so a waiter that opened the old inode can never publish under it. A published write, a request refused after the lock and a directory-wide `replace` now leave the directory exactly as they found it; a sidecar left by a killed writer is not a stuck lock — the next write of that name binds to it, publishes under it and removes it.
- 更新锁不再在目录里遗留 `.dsh-ops-update-*.lock`（#319）：持锁的写者在释放时删除它，并且先确认名字仍指向自己锁住的 inode，因此打开过旧 inode 的等待者不会在它上面发布。成功写入、拿锁之后被拒的请求、整目录 `replace` 都不再留下痕迹；被硬杀的写者留下的边车不是死锁——下一个同名写入会锁定它、用它发布并删除它。

- Restore `ops_bash` background jobs. The tool read the host `jobs` registry at definition time and then required `ctx.get('jobs')` to be identity-equal at call time; a tracked Cordis service returns a fresh traceable proxy on every read, so the comparison could never hold and every `run_in_background` call failed with `EXECUTOR_UNAVAILABLE` while the schema still advertised the parameter, and a foreground timeout killed the command instead of promoting it. Bind the registry once through `ctx.inject(['jobs'], …)`, exactly as the host's own bash tool does, and pass it into the definition; re-register when the service mounts or unloads. Regression tests cover the tracked-service proxy, background admission, and timeout promotion.
- 恢复 `ops_bash` 的后台任务能力。原实现定义工具时读取一次宿主 `jobs` 注册表，执行时要求 `ctx.get('jobs')` 与它身份相等；Cordis 的被跟踪服务每次读取都返回新的 traceable proxy，比较永远不成立，于是 schema 声明了 `run_in_background` 却必然报 `EXECUTOR_UNAVAILABLE`，前台超时也只会杀进程而不会转后台。改为像宿主自带 bash 一样经 `ctx.inject(['jobs'], …)` 只绑定一次注册表并传入工具定义，服务挂载/卸载时重新注册；补了被跟踪服务代理、后台受理与超时升级的回归测试。

- Restore extended attributes before the replacement's final mode, so a read-only file keeps its `user.*` attributes and macOS stops reporting `com.apple.provenance` unrestored on every `0400` replace. The mode matrix now carries a user attribute, so the order is asserted on every host rather than only where macOS supplies that attribute for free (#324).
- 恢复扩展属性时改在写入最终模式之前进行，只读文件不再丢失 `user.*` 属性，macOS 的 `0400` 替换也不再报告 `com.apple.provenance` 未恢复；模式矩阵用例改为携带用户属性，使该顺序在所有平台都受断言约束，而不只依赖 macOS 自带的属性（#324）。
- Stop inventing audit references for new batch validation failures that occur before a job is saved, and for synchronous failures before worker creation. Preserve worker-provided references, existing resume identities and recovery ids for interrupted or ambiguous execution; no additional worker calls are made (#78).
- 新批次在审计记录创建前发生已确认的校验失败，或工作进程创建前同步失败时，不再返回不存在的审计引用。保留 worker 返回的引用、已有 resume 标识，以及执行中断或状态不明时的恢复标识；不增加 worker 调用（#78）。
- Document stopped-host upgrades and removal, explicit trusted-registry selection for lockfile policy checks, and the 0.3.x-to-0.4.x migration contracts (#175, #335, #372). Distinguish file locks, missing registry metadata and unconfirmed native crash causes; retain security policies and provide scoped crash-evidence guidance.
- 补充停止宿主后升级/卸载、锁文件策略检查时显式选择可信 registry，以及 0.3.x 到 0.4.x 的迁移契约（#175、#335、#372）。区分文件占用、registry 元数据缺失与未确认的原生崩溃原因；保留安全策略并提供按应用收集证据的方法。
- Validate the selected profile CLI before both dry-run and execution (#100): reject missing or unusable launchers and missing Node bin targets, preserve PATH lookup and Windows PATHEXT/batch launchers, and apply Windows command-script path checks during preview. Dry-run never executes the candidate or changes the profile.
- 在安装/卸载的预演与实际执行前共用 CLI 静态检查（#100）：拒绝缺失或不可用的启动文件及缺失的 Node bin 入口，保留 PATH 查找与 Windows PATHEXT/命令脚本，并在预演时同样检查 Windows 命令脚本路径。预演不启动候选程序、不修改 profile。

- Fix the generated `ops_load_sdk` declaration (the builder still keyed on the pre-rename `sdk` name), cover the rename alias plus the `select:` and SDK request paths with tests, and align the catalogue facts in the current docs (20/18/15, 242 tokens/1101 bytes) with a docs guard (#302).
- 修复生成的 `ops_load_sdk` 声明（构建脚本仍按改名前的 `sdk` 判定）、为改名别名与 `select:`/SDK 请求路径补测试，并把当前文档的目录事实（20/18/15、242 tokens/1101 bytes）对齐并加守护（#302）。
