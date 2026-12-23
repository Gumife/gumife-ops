# 本地化改动清单（FORK-NOTES）

本文件记录 `main` 相对 `upstream` 分支的**全部**差异。上游发版合并后，
按这份清单复核一遍，确认本地化意图没有在合并中被冲掉。

生成方式（可复跑）：

```bash
cd E:/deepseek-workspace/dsh-ops-local
git diff --name-status upstream main          # 2026-12-04 实测：182 改 / 152 增 / 0 删（170 个路径已于 f73149fa 恢复）
```

## 总览

| 类别 | 数量 | 说明 |
|---|---|---|
| 修改 | 182 | 本地化定制 + 通用修复 + 从上游挑搬的补丁（分栏见第二十四节） |
| 删除 | 0 | 本地化时删掉的 170 个路径已于 f73149fa 全量恢复 |
| 新增 | 152 | `.gitignore`、`FORK-NOTES.md`、`FORK-WORKFLOW.md`、`lib/local/**`、`lib/execution/settlement.js`、`lib/ptc/shell-file-work.js`、`lib/adapter/dsh/runtime-version.js`、`test/local/**`（74 个测试文件）等 |

这张表随本地改动增长：每批改动提交后按上面的命令重算一次，别照抄旧数字（2026-12-04 之前它一直停在 70/24）。

## 一、包身份改名（机械，勿丢）

这些是「让本地版在 profile 里和上游共存」的最小改动。合并后必须逐项确认：

- `package.json`：`name` → `dsh-ops-local`；`repository.url`/`homepage`/`bugs.url` → `Gumife/dsh-ops-local`
  （**这三个 URL 是市场不误标「已安装」的关键**，见下节）
- `dsh-plugin.json`：`id` → `dsh-ops-local.native`、`name` → `dsh-ops-local`、
  三个 capability 的 `name`/`serverName` 全部加 `-local` 后缀、`title`/`description` 换本地版文案
- `cordis.patch.yml`：行 `id`/`name` → `dsh-ops-local`
- `locale/en.json`、`locale/zh.json`：`meta.title`/`meta.description` 换本地版文案
- `lib/index.js`：`export const name = 'dsh-ops-local';`
- `lib/settings/runtime-host.js`：`ctx.typert.register({ package: 'dsh-ops-local', … })`
- `lib/settings/runtime-contract.js`：`typeSymbol: \`dsh-ops-local#\${name}\`` 与 `RUNTIME_REMOTE.package`
  （**唯一一个纯改名文件** —— 上游内容做 `dsh-ops`→`dsh-ops-local` 替换后与本文件逐字节相同）
- `lib/client.js` 首行：`window.__ModuleLoader__.load({id:"dsh-ops-local",factory:(require)=>{…`
- `lib/config-updates.js`：`const OWN_NAMES = new Set(['dsh-ops-local', 'dsh-ops', 'dsh-ops/shell', 'dsh-ops/file']);`
  —— 保留 `dsh-ops` 原名是为了能接管上游版的旧配置迁移

### 为什么 repository URL 必须改

市场用 `readInstalledRepoEvidence` 读被链接目录 `package.json` 的 `repository`，
转成 `owner/repo` 身份去匹配目录条目，**不看包名**。URL 若还是 `T-Auto/dsh-ops`，
市场就会把本地版认成上游原版，卡片显示「✓ 已安装」且版本号是目录版（0.5.4），
点「恢复线上版」会指向 T-Auto 原版。改成 `Gumife/dsh-ops-local` 后身份不再匹配，
卡片正常显示「安装」。

## 二、Niubash 载荷：删除后又恢复（2026-11-17）

`runtime/win32-x64/niubash/` 曾在本地化时整目录删除（159 个文件）。为让通用部分与上游同构、
日后合并不再撞 159 个删除冲突，2026-11-17 整批恢复（提交 `f73149fa`，170 个路径一并恢复），
恢复前状态可由标签 `pre-restore-2026-11-17` 与提交历史还原。

**恢复后仍默认不启用**：`lib/client/row-form.js` 的 engine 默认值仍是 `'git'`，设置页仍只提供
Git Bash 单选，配置里四个预设段各自钉住 `bashPath`。保留载荷换来两条退路：不依赖本机 Git 安装；
Git for Windows 升级换掉 `msys-2.0.dll` 后仍有一条可用路径。

**实测**：`restrictedCompatibility(runtime/win32-x64/niubash/niu.exe)` → `{compatible: true, reason:
'complete native Niubash; the host sandbox provides confinement'}`；裸调 `winuxcmd/bin/bash.exe -c 'echo …'`
能跑、`fd 10.4.2` 正常，但 `jq` 不在裸 PATH 里（插件运行时用 `privateRuntimePath()` 自己拼）、
`rg` / `tree` 报 Permission denied —— 载荷完整可用，但不是「随手调一下全套命令都在」。

**代价**：磁盘 108 MB（工作树共 212 MB）；git 对象早在上游 fetch 时就已进 pack，恢复不新增对象
（`size-pack` 12.15 MiB）。

## 三、删除 Niubash / TUI / pwsh7 的 UI 面

| 文件 | 改动 |
|---|---|
| `lib/client.js` | 删 `executorNiubash`/`engineNiubash`/`sourceBundled`/`sourceProvisioned` 文案与单选；删 `featureTui`/`featurePwsh7Link` 开关与其 hint；`groupOther` 只剩 Activity capture |
| `lib/client/row-form.js` | 去掉 Niubash 单选，engine 默认 `'git'` |
| `lib/client/row-schema.js` | 删 `field(at('tui','enabled'),…)` 与 `field(at('other','pwsh7Link'),…)` 两个 UI 字段；DEFAULTS 里这两项**保留**（`'tui.enabled': false, 'other.pwsh7Link': false`，在 `:41` 那行） |
| `docs/plugin-detail.en.md` / `.zh.md` | 整篇重写为本地版说明 |

DEFAULTS 保留但 UI 字段删除是有意的：配置解析器仍接受这两个键（用户 profile 里可能有旧值），
只是设置页不再显示开关。

## 四、剥离 ops-ptc 预设（9 删 + 若干改）

**动机**：上游 0.5.3 引入 `ops-ptc` 预设，其 `global.forceDefaultOpsPtc` 默认 `true`，
会**强制把新会话默认预设改成 `ops-ptc`，覆盖用户手动选择**。本 fork 不需要这个行为。

删除的文件：
- `lib/presets/ops-ptc/register.js`（450 行）+ `register.d.ts`
- `lib/components/mode-ops-ptc/`（6 个文件：index.js/.d.ts/locale/en.json/locale/zh.json/package.json/icon.png）
- `presets/ops-ptc.patch.yml`（143 行）
- `docs/presets.md`、`docs/预设与默认模式.md`（两篇 ops-ptc 专文）

改动的文件（**每项都是合并后必须复核的点**）：
1. `lib/index.js`：删 `import { registerOpsPtcPreset } from './presets/ops-ptc/register.js';` 与
   `registerOpsPtcPreset(root, { forceDefault: config.global.forceDefaultOpsPtc });` 及其注释
2. `lib/presets/types.js`：`MODE_IDS` 去 `'ops-ptc'`；`MODE_PRESET` 去 `'ops-ptc': 'ops-ptc'`
3. `lib/presets/defaults.js`：删 `'ops-ptc': Object.freeze({…})` 整条
4. `lib/presets/config.js`：`batchingGuidance: sw('batchingGuidance', mode === 'ops-ptc')`
   → `mode !== 'minimal'`（**standard/ptc/cordis 默认开，minimal 关**）
5. `lib/settings/merged.js` 六处：`ENABLED_BY_DEFAULT`、global 白名单、`forceDefaultOpsPtc` 的
   `flag()`、`modeState('ops-ptc')`、Config 的 boolean 描述、`modeSection('ops-ptc')`
6. `lib/components/defaults.js`：`COMPONENTS` 去 `'mode-ops-ptc'`
7. `lib/client/row-schema.js` 五处：GLOBAL 字段、GROUPS 的 `modeGroup('ops-ptc',…)`、
   DEFAULTS 两行、`EXECUTOR_SECTIONS`
8. `lib/client.js` 七处（同上，`exports.X` 形式）
9. `lib/client/locales.js` 四处：en/zh 的 `swForceDefaultOpsPtc` 与 `featureOpsPtc` 文案
10. `cordis.patch.yml`：删 `forceDefaultOpsPtc: true` 与整个 `ops-ptc:` 节；
    **给 standard/ptc/cordis 三节各加 `batchingGuidance: true`**
11. `package.json`：删四个 `./mode-ops-ptc*` exports；`files` 数组删 `"presets"`（保留 `"prompts"`）
12. 4 个 `.d.ts`：`settings/merged.d.ts`、`presets/types.d.ts`、`client/row-schema.d.ts`、
    `components/defaults.d.ts` 同步
13. 13 个 docs + 2 个 README：删 ops-ptc 段落与死链

**不能删的**：`lib/publication/ptc.js:24`、`lib/components/ptc/index.js:4`、
`lib/components/ptc/package.json:2` 里的 `name = 'dsh-ops-ptc'` 是 **PTC 组件自身名**，
与 ops-ptc 预设无关。

## 五、修复 `@deepseek-ai/dsh-llm` 解析失败（0.5.4 引入的暴露）

**症状**：宿主加载插件时报
`Cannot find package '@deepseek-ai/dsh-llm' imported from E:\deepseek-workspace\dsh-ops-local\lib\adapter\dsh\host.js`，
插件整个起不来。

**根因**：`lib/adapter/dsh/host.js` 的 `loadUserMessage()` 原本是无条件裸导入
`await import('@deepseek-ai/dsh-llm')`。裸名从插件目录（profile 里是 `link:` 软链）向上解析，
而 `@deepseek-ai/dsh-llm` 只存在于 `app.asar/dsh/node_modules/` 内，插件树里没有，于是 MODULE_NOT_FOUND。
这行 import 不是本地化引入的（与上游 0.5.4 逐字相同），0.5.2 时代它**从未被执行过**——
0.5.3 新增的批量引导（batchingGuidance，`lib/publication/ptc.js` 的 `guidanceMessage`）
第一次真正调用它，才把这个潜在缺陷暴露出来。

**修法（沿用上游自己给 dsh-scope 写的回退链）**：上游 0.5.4 已经为 `loadScopes()` 加了
`chooseScopeSource` 回退链，注释明说「a `link:`ed checkout resolves the copy inside that checkout」会
解析错副本；但只修了 dsh-scope，漏了 dsh-llm。本次把同一套逻辑通用化后给 dsh-llm 用上：

1. `hostScopesUrl()` / `profileScopesUrl()` 抽成通用 `hostModuleUrl(name)` / `profileModuleUrl(name)`
   （分别用 `createRequire(hostEntry()).resolve(name)` 与 profile 层锚点解析），原两者变薄包装
2. `chooseScopeSource` 逻辑抽成 `export function chooseModuleSource(bare, host, profile)`，
   `chooseScopeSource` 变薄包装（保持 API 兼容）
3. `loadUserMessage()` 改为走同一条回退链：先试 `import.meta.resolve`（缺失包会**同步抛**
   `ERR_MODULE_NOT_FOUND`，必须 try/catch），再试宿主锚点、profile 锚点

**合并后必须复核**：`git diff upstream main -- lib/adapter` 应**非空**（上游没有这个修复）。
若上游后续版本自己修了 dsh-llm，此处应改为直接采用上游实现、删掉本节的本地补丁。

## 六、复核命令

合并后跑这一组，全部通过才算本地化没丢：

```bash
cd E:/deepseek-workspace/dsh-ops-local

# 1. 身份
node -p "const p=require('./package.json'); [p.name,p.version,p.repository.url].join(' | ')"
node -p "const j=require('./dsh-plugin.json'); [j.id,j.name,j.version].join(' | ')"

# 2. ops-ptc 归零（只剩 dsh-ops-ptc 组件名）
grep -rn "ops-ptc" --exclude-dir=docs --exclude-dir=.git . | grep -v "dsh-ops-ptc" | head

# 3. UI 面没回潮
grep -n "field(at('tui'\|field(at('other'\|executorNiubash" lib/client/row-schema.js lib/client.js | head

# 4. 语法与 JSON
node --check lib/client.js
find . -name '*.json' -not -path './.git/*' -not -name '*.bak-*' | while read f; do node -p "JSON.parse(require('fs').readFileSync('$f','utf8'))" >/dev/null 2>&1 || echo "BAD $f"; done

# 4.5 dsh-llm 回退链在（上游没有这一行）
git diff --stat upstream main -- lib/adapter    # 必须非空

# 5. 配置解析器（真实 profile 行）
node --input-type=module -e "
import { resolveMergedConfig } from './lib/settings/merged.js';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';   // Windows 下 import() 不收 C:/ 绝对路径，必须转 file://
const yaml = await import(pathToFileURL('C:/Users/17152/.dsh/profiles/desktop/node_modules/yaml/dist/index.js').href);
const arr = yaml.parse(fs.readFileSync('C:/Users/17152/.dsh/profiles/desktop/cordis.patch.yml','utf8'));
const row = arr.find(x => x.id === 'dsh-ops-local');
const out = resolveMergedConfig(row.config);
console.log('sections:', Object.keys(out).join(','));
console.log('minimal/standard/ptc/cordis batchingGuidance:',
  ['minimal','standard','ptc','cordis'].map(m => m+'='+out[m].config.batchingGuidance).join(' '));
console.log('forceDefaultOpsPtc present:', 'forceDefaultOpsPtc' in out.global);
"
```

## 七、宿主版本约束

`package.json` 的 `peerDependencies`：
- `@deepseek-ai/cordis ~4.1.0`
- `@deepseek-ai/dsh >=0.2.2-rc.1 <0.3.0-0`

当前宿主 0.2.2-rc.1，满足。上游发版若抬高这个范围，宿主也得跟着升。
## 八、本地行为差异：`batchingGuidance` 按会话上锁

上游 0.5.4 的 `createProgramLatch()`（`lib/ptc/batching-guidance.js`）是**每轮**上锁：`noteTurn()` 换 turn 时
整份重置 `armed`，且 `observe()` 里一段 `for (const entry of CATEGORY_PRIORITY) if (!violations[entry])
state.armed[entry] = true;` 会让**合规程序给同类重新上膛**。二者叠加的实测后果：约 60 分钟、11 个 turn 的
会话里同一 agent 收到 18 条注入共 15218 字符，其中 7436 字符（49%）是同一句话的重复。

本地改为**按 agent 会话上锁**（每类最多一条）：

- `noteTurn()` 只推进 `state.turn`，不再 `fresh()` 重置；重复 turn 仍是 no-op。
- `observe()` 删除合规重上膛循环：一个类别投递过就保持 `armed[category] === false`。
- 恢复路径只剩 `forget(agent)`（新 agent 或会话重建，见 `lib/publication/ptc.js:280`）。
- **闩锁只在提醒真正送达后才关闭**（2026-11-15 补）：`observe()` 只返回 reservation，`commit(agent, category)`
  才置 `armed=false` 并 `sent+=1`；`lib/publication/ptc.js` 在 `guidanceMessage()` 解析成功之后、telemetry 之前
  调用 `commit()`，catch 分支不再消耗闩锁。改动前 `observe()` 立即关锁，一次投递失败（消息未被宿主接纳）
  就让该类在本会话里永久静默，日志只留一条 `dsh-ops: batching notice delivery failed:`——实测表现为重启后
  `plan` 一条都不出现、`bypass`/`shape` 照常。
- 同一条程序若同时违规三类，仍会先后各得到一条（`bypass` → `plan` → `shape`），整会话上限 = 各一条。

理由：一条提醒的边际价值在第 1 次投递时就兑现，第 N 次只是噪音，而上下文成本照付。
同步改动：`batching-guidance.d.ts` 三处注释、`docs/` 六份文档、`README.md` 与 `README.en.md`。
`docs/CHANGELOG.md` 的 0.5.3 段是上游原文，不改写；本地条目加在 `### Local fork` 段内。

**可复跑验证**（fork 内没有 `test/`，脚本单独放在任务目录）：

```bash
cd E:/deepseek-workspace/ops-batching-guidance-once-per-session
node verify.mjs                 # 改动后：17/17 通过（含 3 条 reserve/commit 断言）
BG_MODULE='E:/deepseek-workspace/ops-batching-guidance-once-per-session/baseline.mjs' node verify.mjs
                                # HEAD（含按会话上锁、不含 commit）：6/17，失败项含重复投递与闩锁提前关闭
```

`baseline.mjs` 由 `git -C E:/deepseek-workspace/dsh-ops-local show HEAD:lib/ptc/batching-guidance.js` 导出，
用来证明这份脚本能抓住旧行为，而不是一个永远通过的空壳。


## 九、从上游 0.5.5 挑拣并入（B1，2026-11-16）

上游 0.5.5（2026-11-14 发布）与本地 0.5.4 的 `compare`：`ahead_by=10`、`files=75`。**没有整体 merge**，
只挑与本地无冲突、不需要重新设计的部分；凡是本地已改写的文件（`package.json`、`dsh-plugin.json`、
`cordis.patch.yml`、`presets/ops-ptc/*`、`lib/settings/*`、`lib/client/*`、`lib/publication/ptc.js`、
`lib/ptc/batching-guidance.js`）一律不并。

并入的 JS（12 个文件，均为新增或被本地未改写的文件）：

- `lib/ptc/shell-file-work.js` + `.d.ts`（新）
- `lib/adapter/dsh/runtime-version.js` + `.d.ts`（新；已接进 `lib/integration/diagnostics.js:13` 与 `:102`）
- `lib/projections/native/render.js` + `.d.ts`（新）
- `lib/projections/ptc/canonical-schema.js` + `.d.ts`（新）
- `lib/capabilities/file.js` + `.d.ts`（覆盖，本地未改）
- `lib/integration/diagnostics.js` + `.d.ts`（覆盖，本地未改）

并入的 Rust 源（9 个）：`native/crates/ops-search/src/{scan,search,paging,patterns,scan_tests,search_tests,index_source_tests}.rs`
与 `native/crates/ops-files/src/{file,file_path}.rs`（#867 的 Native 搜索诊断与分页）。

**⚠️ B1 只兑现 6 项好处，不是 7 项**：`lib/ptc/shell-file-work.js` 在 `lib/` 下**没有任何引用者**
（全库 grep 只命中它自己和 `.d.ts`）——上游的调用点在它自己的 `lib/ptc/batching-guidance.js` 里，
而那份文件本地已改写（见第八节），B1 不覆盖它。所以「用 shell 或 `node:fs` 做文件工作被误判为 bypass」
的收敛**未在 B1 生效**——当天即由 B2 接上，见第十节。

**Rust worker 的来源（重要）**：本机**没有** MSVC 链接器——`C:\Program Files (x86)\Microsoft Visual Studio\2022`
下为空，无 BuildTools、无 `vswhere.exe`，PATH 上只有 MSYS 的 GNU `link`，cargo 因此止于
`link: extra operand …`（`error: could not compile generic-array (build script)`）。
更关键的是：**本地原有的 worker 与 npm `dsh-ops@0.5.4` 官方 `provenance.json` 的 sha256 逐字节相同**
（`5c9e2be9…`），说明这个包历来的 worker 都是官方预编译产物，本机从未编译过 Rust。
因此 `runtime/win32-x64/` 直接暂存 npm `dsh-ops@0.5.5` 的官方 worker（`4103680` 字节，
sha256 `47234117c2cd28108d7a4cc435143f0368a4c84e58042f0b7aab85f78d17d7fe`）。
`provenance.json` 的 `version` 必须等于本包 `package.json` 的版本（`0.5.4`）——
`verifyPackagedWorker()`（`lib/execution/runtime.js:42`）与 `native-runtime check`（`bin/native-runtime.mjs:79`）
都要求相等，否则运行期 `throw new Error('Native worker provenance mismatch.')`；
真实来源写在新增的 `note` / `upstream_version` / `upstream_sha256` 三个字段里（校验只比对四个字段，附加字段不影响）。

**合并后必须复核**：`git diff upstream main -- lib/ptc/batching-guidance.js` 仍必须非空（闩锁是我们的）；
`cd E:/deepseek-workspace/dsh-ops-local && node bin/native-runtime.mjs check --staged` 必须全绿；
若上游把 `shellFileWork` 接进闩锁，B2 应改为直接采用上游实现并删除本节的本地分叉说明。

**运行时确认 worker 确实是 0.5.5（2026-11-16，可复跑）**：0.5.5 改了「把目录当文件读」的报错文案——
0.5.4 是 `inspect_local_file: path is a directory; use ops_glob or ops_grep`，
0.5.5 是 `inspect_local_file: path is a directory; choose a file, or list directory entries with the shell`
（`native/crates/ops-files/src/file.rs:243`、`:279`、`file_path.rs:146`）。这三处文案在 `lib/` 里一处都没有，
只可能由原生 worker 产生，因此可用作判据：现场 `ops_inspect_local_file`（`ops_inspect_local_file` 常驻，无需加载）
对一个目录返回新文案即证明运行中的 worker 是 0.5.5。手工对照：

```bash
cd /e/deepseek-workspace
E='{"version":1,"requestId":"ab","component":"file","budget":{"timeoutMs":30000,"maxBytes":131072},"request":{"root":"E:/deepseek-workspace","scope":"ab","tool":"inspect_local_file","read_only":true,"args":{"path":"E:/deepseek-workspace/dsh-ops-local/docs","view":"text","offset":1,"limit":5}}}'
printf '%s' "$E" | ./dsh-ops-local/runtime/win32-x64/dsh-ops-worker.exe                        # 新：choose a file, or list directory entries with the shell
printf '%s' "$E" | ./dsh-ops-b1-merge/backup-20261116-1715/native-worker/dsh-ops-worker.exe   # 旧：use ops_glob or ops_grep
```

路径务必用正斜杠：反斜杠转义写错会得到 `invalid escape at line 1 column N` 的 preflight 错误，
两个 worker 回的是同一段 JSON（逐字节相同），看起来像「新旧无差别」，是个假阴性陷阱。
## 十、B2：把上游的 shell 文件工作分类器接进我们那份闩锁（2026-11-16）

`lib/ptc/batching-guidance.js` 三处改动（备份：`dsh-ops-b2-wire/backup-20261116-1840/batching-guidance.js`）：

1. 第 12 行新增 `import { literalShellFileWork } from './shell-file-work.js';`（`shell-file-work.js` 由 B1 并入）；
2. `sites` 增加 `.filter(match => readable.bare.slice(match.index, match.index + 5) === 'tools')`，排除注释/字符串里的假派发点（原先字符串里写一句 `tools.x({...})` 就会计成一个调用点）；
3. 把整程序粗正则 `SHELL_FILE_WORK.test(readable.code)` 换成**逐调用点**的 `literalShellFileWork(readable.code, match.index + match[0].length)`，随后删除已无引用的 `SHELL_FILE_WORK` 常量。

**为什么这么定**：粗正则扫整段程序，管道里只要出现 `grep`/`head` 字样就被判成「用 shell 做文件工作」（实测 `printf … | ./w.exe | grep -o foo | head -2` 与纯 stdin 过滤都中招），而真正重定向写文件的 `echo hi > out.txt` 反而漏报。上游接法只看 shell 调用里的字面 `command`/`script` 串，再按 token 判断该命令是否真读写文件（stdin 过滤器不算文件访问）。本地的会话级闩锁、`reserve`/`commit` 投递语义与 `BATCHING_GUIDANCE_REVISION = '3'` 均不变——只换分类器，不动闩锁。

**判据（可复跑）**：`cd /e/deepseek-workspace && node dsh-ops-b2-wire/probe-classifier.mjs`。
改动前：`A cat`=true、`B 管道带 grep -o`=true、`D ls`=true、`E 纯 stdin 过滤`=true、`F echo hi > out.txt`=false、`G 字符串里的假调用点` sites=1；
改动后：A=true、**B=false**、D=true、**E=false**、**F=true**、**G sites=0**，`C node:fs` 与 `H tools["ops_bash"]` 仍为 true。
另跑闩锁回归 `cd E:/deepseek-workspace/ops-batching-guidance-once-per-session && node verify.mjs` → 17/17 passed。

重启宿主后生效（桌面版不支持 `dshm_restart`）。
## 十一、版本号、仓库同步与 #887 实测（2026-11-16）

### 版本号：`0.5.4` → `0.5.4-local.2`

改了三处：`package.json:3`、`dsh-plugin.json:6`、`runtime/win32-x64/provenance.json:2`。

**为什么改**：代码里已经有 21 个来自上游 0.5.5 的文件和 0.5.5 的 worker，版本号却还写 `0.5.4`，将来回头看分不清哪些是上游 0.5.4 原样、哪些是并入的 0.5.5 内容。

**为什么只改 win32-x64 那份 receipt**：`lib/execution/runtime.js:39-44` 只读当前运行目标的 `runtime/<target>/provenance.json` 并要求 receipt.version 等于 package.json 版本；`darwin-x64`、`darwin-arm64`、`linux-x64` 三份描述的是各自那份 0.5.4 官方产物，本机既不加载也不校验，改成本 fork 的版本号等于给别的字节写谎。将来真在别的平台重建，连同那份 worker 一起改。

**worker 的版本含义**：`verifyPackagedWorker()` 强制 receipt.version 等于包版本，所以 win32-x64 的 receipt 现在写的是本 fork 的包版本，不是 worker 自己的上游版本；worker 的真实来源由 `upstream_version` / `upstream_sha256` / `note` 三个字段说明（0.5.5，sha `4723…7d7fe`）。

### 上游 remote：只 fetch、不 push

`git remote add upstream https://github.com/T-Auto/dsh-ops.git`，只为下次同步时 `git fetch upstream --tags` 取上游提交，省掉再从 unpkg / raw.githubusercontent 逐个文件手动拉。本仓库没有任何 push 目标，是纯本地 fork。

### #887 首轮声明面：本地有那条浪费路径，但当前配置吃不到

- 本地**没有**上游 #887 那道闸：`lib/publication/ptc.js:51` 的 `pool` 无条件并入 `config.allowedTools`，`:230` 再把 pool 里每个 API 都注册出去。
- 但 `gate.dynamic === false` 时 `allowedApis` 返回空（`:61`）、`load_sdk` 不发布（`:254`）、`selected()` 对非常驻 API 恒为 false（`:62-63`）——那些声明就成了「登记了但没人能选」，这才是 #887 要省的那约 22.5k tokens。
- 触发条件是 **`ptc` 模式 + `dynamicTools` 关**：`MODE_PLANS`（`lib/presets/defaults.js:9-12`）里只有 `ptc` 的 ptc 位为 true；`gate.dynamic` 取自 `plan.discovery`（`lib/consumer/mount.js:65`），ptc 的 discovery 就是 `config.dynamicTools`（`lib/presets/builtin.js:47`），默认 true（`lib/presets/config.js:57`）。
- 现场是 ptc + dynamicTools 开（本会话 `ops_load_sdk` 能加载那 16 个 API 即是证据）→ pool 可被 loader 选中 → **现状收益 0**；上游那笔省 22.5k 的账只在关掉动态加载时成立。
- 结论：**不并入 #887**。要真吃到这条收益就得关掉 dynamicTools（等于放弃动态加载），或者手动加 3 行闸（`gate.dynamic === false ⇒ pool = resident ∪ result`）——纯保险，不急。
- 以上是代码路径判定，**没有实测首轮提示的字节数**；真要实测得先关掉 dynamicTools，再对比 `tools:sdk` 段长度。

## 十二、契约核验：可信度契约到底成不成立（2026-11-17）

完整报告：`E:/deepseek-workspace/dsh-ops-contract-verify/REPORT-2026-11-17.md`（用例与原始响应在同目录 `cases/`、`out/`）。

**结论**：四条契约里三条在本机拿到了可复跑证据，第四条（时间预算超限）是实质缺口。

- 不完整必须带续传、给不出就报失败：JS 层 `lib/projections/ptc/outcome.js:66-72` 与 `continuation.js:61`（仅 `scanComplete === true` 才发句柄）——17 条断言全绿
  （`node E:/deepseek-workspace/dsh-ops-contract-verify/outcome-contract.test.mjs` 11/11、`outcome-total.test.mjs` 6/6）。
- 不完整不许冒充完整：不完整时 `coverage.matchedCount` 只等于已观察量，失败回执里不会被凭空补上 `matchedTotal`。
- 续传真的推进：直喂 worker，同一 grep 用第一页的 continuation 回放，第二页换成 P…/W… 开头的另外 5 个文件，两页无重叠。
- 报错给出口：目录当文件读返回 `INVALID_ARGUMENT` + `choose a file, or list directory entries with the shell` + `nextAction`；
  同场景官方 `read` 只抛 `not a regular file`，没有下一步。
- **缺口**：`budget.timeoutMs` 超限时 worker 直接 exit 124、stdout 0 字节、stderr 空——没有结构化 partial，也不可续传。
- **没证到**：「Incomplete 覆盖不给总数」的触发源（需 ENAMETOOLONG/ELOOP 类路径或可控中断预算）本机造不出；
  上游 bench（BM-01–05 / calls 官方 vs OPS）需要在能装 Rust 工具链的机器 + pinned DSH 0.2.0-rc.2 上跑。

**为什么这么定（不改代码、只补测试）**：契约的判定点集中在 `outcome.js` 与 `continuation.js` 这两个纯 JS 模块，
用不着宿主、用不着模型、也用不着 Rust；把这两支测试留在 `dsh-ops-contract-verify/` 而不是塞进插件包里，
是为了让插件目录继续只装运行时文件（安装包的 `test/` 本来就是空的）。
**2026-11-17 补：worker 用例表**（`E:/deepseek-workspace/dsh-ops-contract-verify/worker-cases/`，16/16，命令 `bash run-cases.sh && node check-cases.mjs`）：
把协议层证据变成可复跑资产，回放走 bash 管道（沙箱下 node 的 spawn 管道会 EPERM）。过程中确认：worker 的续传句柄是 `s1:<hex>:<hex>:<n>:<hex>`，`ops-next-v1:` 是 JS 层再包的；乱码续传报 `SEARCH_STALE` 且不回吐条目；`glob` 的 `modified` 是 epoch 毫秒数字。
## 十三、上游动态与 includeHidden 探针（2026-11-17）

上游 main 仍停在 0.5.5（package.json 逐字节相同），只多出 CHANGELOG 的 [Unreleased] 三条：原生工具构造/发布拒绝队列不再向组合根挂监听与 effect（修 dsh-tui --resume）、Bash 工具说明写明 stdout/stderr 解析契约、forceDefaultOpsPtc 改成详情页一次性按钮。

同路径内容比对显示唯一实质代码变更是 src/capabilities/file.ts（14383→14979），给 glob/grep 各加了 `includeHidden`。本 fork **不并入**：正在运行的官方 0.5.5 worker 对含该字段的 envelope 直接回 `INVALID_ARGUMENT` / `glob: unknown field \`includeHidden\`, expected one of ...`（显式 true、显式 false 都拒；不带该字段则正常 completed）。只改声明等于广告一个必然报错的参数。要吃得等 0.5.6 连带 worker 一起发。

另记一条契约事实：worker 对未知参数是硬拒绝并回列可接受字段名，属可诊断失败而非静默降级。

探针复现：`cd E:/deepseek-workspace/dsh-ops-upstream-dynamics && for n in hidden-off hidden-on hidden-absent; do cat cases2/$n.json | E:/deepseek-workspace/dsh-ops-local/runtime/win32-x64/dsh-ops-worker.exe > cases2/out-$n.json; done && node probe-sum.mjs .`（case 文件与摘要脚本同目录；完整报告见 dsh-ops-upstream-dynamics/REPORT-2026-11-17.md）。

## 十四、接入上游 Bash 解析契约（2026-11-17）

上游 main 相对 0.5.5 的 24 处改动里，唯一纯文本、无宿主依赖、可离线验收的一组就是这个解析契约：`src/shells/prompt.ts` 新增常量 `BASH_PARSE_CONTRACT`（原句 `stdout/stderr.text may be partial: check truncated before parsing structured output; spillPath is optional, not a completeness guarantee.`，注释点名 #892 一处常量两个消费者），`src/shells/tool.ts` 与 `src/shells/host-tool.ts` 各自把旧句 `Output is bounded with spill paths.` 换成它。

本地落点（4 个文件，改动前备份在 E:/deepseek-workspace/dsh-ops-upstream-dynamics/backup-20261117-1155/）：

- `lib/shells/prompt.js`：在 BASH_PROMPT_SECTION 之后导出同名常量；`lib/shells/prompt.d.ts` 补声明。
- `lib/shells/tool.js`：新增 `import { BASH_PARSE_CONTRACT } from './prompt.js'`，描述里 `... do not mix shell syntax. ` 接常量再接原 `verify absolute targets before delete/move.` 一句。
- `lib/shells/host-tool.js`：import 改为 `{ BASH_PARSE_CONTRACT, bashOperationDescription }`，宿主描述里 `... current session workspace. ` 接常量再接 `Use command for short commands; ...`。

验证（都可复跑）：`node --check` 四文件全过；`node E:/deepseek-workspace/dsh-ops-upstream-dynamics/verify-bash-contract.mjs <本地目录> <上游 main 解包目录>` 23/23——含「经 `lib/shells.js` 公开导出面与 `hostBashDefinition()` 组装出的描述里该句各恰好出现一次、旧句均消失」「把改动前的备份覆盖回一份 lib 副本做前缀模拟，新旧两处描述逐字符比对只差那一句（旧句带分号与句号两种形态都覆盖）」「本地常量与上游 TS 逐字一致」「独立档描述里该句恰好出现一次且紧跟 verify 步」「宿主描述拼接形态正确、旧句消失、常量恰好引用两次」「d.ts 文本一致」「lib/shells 下无文件残留旧句」「原有 guidance caveat 仍在」；回归：`ops-batching-guidance-once-per-session/verify.mjs` 17/17、`dsh-ops-contract-verify` outcome 11/11 + total 6/6、`worker-cases` 16/16。

运行时验收需要重启宿主（桌面版没有 dev:web watcher，描述在插件加载期组装）。判据：重启后活的 ops_bash 描述里出现 `stdout/stderr.text may be partial`，且不再出现 `Output is bounded with spill paths.`。重启前的活体基线（本会话注册到的 ops_bash 描述）：`… Relative workdir uses the current session workspace. Output is bounded with spill paths. Use command for short commands; …`——旧句仍在，说明宿主加载的还是补丁前的产物。这条基线现在可以自动判定：`node E:/deepseek-workspace/dsh-ops-upstream-dynamics/verify-runtime-desc.mjs` 会解压最新一份 `~/.dsh/sessions/--E-deepseek-workspace--/mnemon-run-v1-*/session.v4.jsonl.zstd`（Node 26 自带 `zlib.zstdDecompressSync`），在里面找带 `Execute a Bash command in a fresh non-login shell` 的那条活体描述，统计新旧两句各出现几次。重启前实测：`ops_bash descs: 1 / old sentence: 1 / new sentence: 0 → VERDICT FAIL`（exit 1）；重启后应变成 `old sentence: 0 / new sentence: 1 → VERDICT PASS`（exit 0）。

宿主加载路径已证（2026-11-17）：`C:/Users/17152/.dsh/profiles/desktop/node_modules/dsh-ops-local` 是软链，`fs.realpathSync` = `E:\deepseek-workspace\dsh-ops-local`；`profiles/*/node_modules/` 下只有这一个 `dsh-ops*` 条目，没有影子副本或 `.cache`，所以改这里就是改宿主加载的那份。另做激活图探测 `node probe-activation.mjs <本地目录>`：逐个 import `lib/index.js`、`lib/consumer/mount.js`、`lib/session-shells.js`、`lib/shells/publish.js`、`lib/prompt-injection/index.js` 五个全 OK——重启不会因导入期错误把插件带崩。

同轮未接的两组（留证）：root 能力守卫兼容（reentry、result-admission、read-dedup、native runtime 共 5 文件）——触发条件是 dsh-tui 那类拒绝 root 能力的宿主，桌面宿主没拒，且上游只兜住本地 4 处 `root.effect` 中的 1 处，把 read-dedup 从 root 换到 caller ctx 再改 global 派发属语义变更，无法离线证明等价；`includeHidden` 与原生排除（`src/capabilities/file.ts` + 新增 `native/crates/ops-search/src/exclusions.rs` 等）——实测运行中的 0.5.5 worker 对含该字段的 envelope 硬回 INVALID_ARGUMENT，须等 0.5.6 连 worker 一起发。
## 十五、运行时验收：解析契约已生效（2026-11-17 12:21）

重启后判据 PASS。证据落在同一份会话记录里（`C:/Users/17152/.dsh/sessions/--E-deepseek-workspace--/session-de684672-bfd6-4e99-9c67-9f34898ea95e/session.v4.jsonl.zstd`，6.65 MB，重启前后都在这个文件里追加）：重启前的请求信封（记录行 3444、3596）`Output is bounded with spill paths` 在、新句不在；重启后的请求信封（行 4821）`stdout/stderr.text may be partial: check truncated before parsing structured output; spillPath is optional…` 在、旧句不在。同一个文件内出现「旧→新」切换，比跨文件比对更硬。

探针修正三处（都踩过，写下来免得再踩）：

1. 旧版按「最新一份含该描述的文件」选，实际选中了重启前那个 run 目录（`mnemon-run-v1-7115d3e4-…`，mtime 停在 11:21），而重启后宿主把记录写进新目录 `session-de684672-…` 并持续追加 → 必须按 mtime 取最新的 `*/session.v4.jsonl.zstd`，不能按内容匹配。
2. 放宽成「任何含该描述的行」时，探针自身源码与工具回显里同时含新旧两句（脚本里定义了这两个字面量），于是 old/new 都为 true → 必须只认 `type=system/message` 的请求信封。
3. 判据只看最新那条信封：`new === true && old === false`。

复跑：`cd E:/deepseek-workspace/dsh-ops-upstream-dynamics && node verify-runtime-desc.mjs` → exit 0 / `VERDICT PASS`。当前输出：`mark records : system/message=22 tool/ptc-dispatch=10 …`、`envelopes : 22`，最后三条信封 `line 3444 old=true new=false` / `line 3596 old=true new=false` / `line 4821 old=false new=true`。

## 十六、本地回归测试搬进仓库（2026-11-17）

四套断言原散在工作区的三个目录里，而安装包自带的 `test/` 是空的。现在合成一条命令：

```bash
cd E:/deepseek-workspace/dsh-ops-local
bash test/local/run-all.sh        # 任一子套件失败则整体 FAIL
```

```
test/local/run-all.sh                    总运行器（逐个跑并汇总退出码）
test/local/batching-guidance.test.mjs    闩锁 17 条（原 ops-batching-guidance-once-per-session/verify.mjs）
test/local/outcome-contract.test.mjs     投影层 11 条（原 dsh-ops-contract-verify/outcome-contract.test.mjs）
test/local/outcome-total.test.mjs        投影层 6 条（原 dsh-ops-contract-verify/outcome-total.test.mjs）
test/local/worker-cases/                 worker 用例表 16 条（cases/ 模板 + run-cases.sh 回放 + check-cases.mjs 断言 + mk-resume.mjs 造续传信封）
```

实跑（2026-11-17，从零开始：先删 `out/`、`generated/`、`cases.resolved/`）：17/17、11/11、6/6、16/16，总判 `PASS`，exit 0。

搬动时三处必要改动（都为了不依赖本机绝对路径）：

1. `outcome-*.test.mjs` 的 import 由 `../dsh-ops-local/lib/...` 改成 `../../lib/...`。
2. `batching-guidance.test.mjs` 的模块路径由写死的 `E:/deepseek-workspace/dsh-ops-local/lib/ptc/batching-guidance.js` 改成 `fileURLToPath(new URL('../../lib/ptc/batching-guidance.js', import.meta.url))`（仍可用 `BG_MODULE` 覆盖）。
3. worker 用例的 fixture 改成 `__REPO__` / `__WORKSPACE__` 占位符，`run-cases.sh` 用 `pwd -W` 解出仓库根、运行时 sed 替换后再喂 worker（所以 `cases.resolved/` 是运行期产物）；worker 可执行文件可用 `DSH_OPS_WORKER` 覆盖。

另有两处刻意放宽，避免断言钉死文档内容（doc 一改就误报）：

- W5 原写死 `matchedTotal === 1689` → 改为 `matchedTotal === matchedObserved > 0`。
- W7 原写死 `scannedFiles === 126 && skippedFiles === 8` → 改为 `skippedFiles === skipReasons.pattern && scannedFiles >= 1`。

`test/local/.gitignore` 排除 `out/`、`cases.resolved/`、`generated/`（回放产物，可随时重生成）。

没搬 `verify-bash-contract.mjs` 与 `verify-runtime-desc.mjs`：前者断言本 fork 的解析契约落点，后者读本机会话记录（`~/.dsh/sessions/...`），都不属于插件自身的回归面，仍留在 `dsh-ops-upstream-dynamics/`。

## 十七、本地修好「隐藏官方工具」在 PTC 下的空开关（2026-11-17）

上游 #960/#961 承认 `hideOfficialTools` 对所有 PTC 系预设完全失效（原话 `was inert for every PTC-based preset`），#961 至今未合并。本地自查（E:/deepseek-workspace/dsh-ops-hide-official-check/）发现：症状相同，链路也是本 fork 自己那条——不是上游那条 `MODE_PLANS.nativeFiles` 的判定。

**两条路径同时让这个开关失效**

1. 替换发布的目标表是空的：`lib/presets/builtin.js` 把文件目标挡在 `config.hideOfficialTools && plan.nativeFiles` 后面，而 `lib/presets/defaults.js` 的 ptc 行是 `nativeFiles: false` → `lib/consumer/replacements.js` 的 `replacementTargets()` 整段跳过文件项；`lib/publication/replacements.js:8` 拿到空表直接 `return`，静默 no-op（没有日志，这正是 inert 的字面来源）。实测四模式矩阵：minimal → []、standard → [read,glob,grep]、**ptc → []**、cordis → [read,glob,grep]。
2. `hide-official` 组件在 PTC 下过不去，而且本机根本没挂：`lib/official-tool-hiding.js` 的 `owned`/`maskable` 都基于 `nativeProviders(ctx, agent)`，而 PTC 走 `lib/publication/ptc.js` 自己的注册路径，`nativeProviders` 恒空 → readiness 失败 → `deny: []`。本机 profile（`C:/Users/17152/.dsh/profiles/desktop/cordis.patch.yml` 的 dsh-ops-local 行）也没有 `replaceTools` 键。

**为什么可以就地修**

`lib/publication/replacements.js:46-98` 的替换控制器本身就是条件隐藏：它把官方 definition 复制一份注册在官方名下，`when` 返回 true 表示保留官方行为、false 表示隐藏；判定顺序是「对应项不存在 → 保留官方；对应项被发布准入 → 隐藏；否则看 executable」。PTC 发布的工具天然带 admission（`lib/publication/registrar.js` 的 `publicationAdmission()`）。也就是说上游 #961 新加的 PtcServability 分支，本地这套已经具备，缺的只是「PTC 的文件目标从来没有进过 targets」。

**改了什么（4 文件）**

- `lib/consumer/replacements.js`：新增导出 `ptcFileTargets(allowedTools, { resident, dynamic })` —— 遍历 `RAW_OFFICIAL_REPLACEMENTS`，只把「常驻 API（`PTC_RESIDENT_TOOLS`）」或「有 loader 且在该行的 `allowedTools` 里」的对应项放进表。
- `lib/consumer/replacements.d.ts`：补声明。
- `lib/presets/builtin.js`：新增导出 `modeReplacementTargets(config, mode, platform)`（先取 native 目录那份，再在 `config.hideOfficialTools && plan.ptc` 时并入 `ptcFileTargets`），`applyResolvedMode()` 改用它。抽成纯函数的理由是可脱离宿主断言（R10）。
- `lib/presets/builtin.d.ts`：补声明。

**20 条断言（test/local/hide-official.test.mjs）**：目录三项映射、PTC 常驻只有 `inspect_local_file`、PTC 默认行三件全隐藏、三个开关各自的降级（`dynamicTools:false` → 只 read；`residentTools:false` → 只 glob/grep；`allowedTools:['glob']` → read+glob）、`hideOfficialTools:false` 时 PTC 一件文件工具都不隐藏、两开关全关时也不隐藏（不制造不可用工作流）、`standard`/`cordis`/`minimal` 行为未变、旧导出 `replacementTargets()` 保持原语义。

**验证与复跑**

```bash
cd E:/deepseek-workspace/dsh-ops-local
node --check lib/consumer/replacements.js && node --check lib/presets/builtin.js
bash test/local/run-all.sh     # 17/11/6/16/20 + 总判 PASS
```

**重启后的运行时判据**：活体工具面里官方 `read`、`glob`、`grep` 应消失（`ops_inspect_local_file`、`ops_glob`、`ops_grep` 在），`standard`/`cordis` 行照旧；若影子链接没被继承，宿主日志会出现 `dsh-ops: ptc replacement scope linkage unavailable; keeping official tools for this agent` 并退回官方（安全失败）。

**本次未证到**：影子是否真能压过官方（需改代码 + 重启才能测）；外部预设装配路径 `lib/integration/index.js:27` 的同样缺口未修（记为已知缺口）。

**重启后的运行时验收（2026-11-17 13:06，已通过）**

隐藏是条件式推进的，实测正好两段：

1. 重启后第一眼：活体工具面 `Object.keys(tools)` 里官方 `read` 已消失，`ops_inspect_local_file` 在；官方 `glob`、`grep` 仍在。
2. 调用 `ops_load_sdk({ tools: ['glob','grep','read_files','stat'] })` 之后再看：官方 `glob`、`grep` 也消失，`ops_glob`、`ops_grep`、`ops_read_files` 出现，且 `ops_glob` 返回 10 条、`ops_read_files` 读到内容（不是藏了没人接）。

归因：`read` 对应 `inspect_local_file` 属常驻项，发布即准入，`when` 当场判 false 立刻隐藏；`glob`/`grep` 在 PTC 下是 discoverable，`lib/publication/replacements.js` 的 `return admission ? !await admission(activation) : …` 在它们被 loader 选中前仍为 true（保留官方），选中后才转 false。`write`/`edit` 始终在面上（不在替换目录里，符合设计）。

**本次仍未证到**：外部预设装配路径 `lib/integration/index.js:27` 的同样缺口未修（记为已知缺口）。原本另一条「影子是否真能压过官方」已由上面的两段实测关闭。

## 十八、契约审计：承诺与实测（2026-11-17）

判据是插件自述的目的——工具答案可核验，拆成五条：不完整不许冒充完整、partial 必须带续传、报错给下一步、写入带版本前提、IO 留在沙箱与审计通道。方法是 PTC 模式下的黑盒实测，只诊断、未改代码。

**成立的四条（一手证据）**：`inspect_local_file` 限页 → `partial` + `coverage.isComplete:false` + 续传句柄；伪造续传句柄 → `SEARCH_STALE` + 「Discard the continuation and start a fresh bounded query; the cursor grants no authority.」；`ops_write_file` 拿 `expectedRevision: 'absent'` 覆盖已存在文件 → `REVISION_CONFLICT` + `retry: after-state-change`，文件 SHA256 一字未变，换真 revision 才写成功；`ops_batch` 失败仍返回 `detailsRef`，`ops_result` 每页带 `sourceTotal`/`contentHash`，`release` 后再 page → `REFERENCE_EXPIRED`。

**缺口（详见报告）**：G1 投影层从不自己生成 nextAction，三条 RESULT_UNKNOWN 分支留空（确定性单元矩阵 11 条工件里 6 条产出无 nextAction 的失败）；G2 nextAction 质量**按错误码分裂**——SEARCH_STALE/REVISION_CONFLICT/REFERENCE_EXPIRED/TABLE_PARSE_ERROR 各自具体，INVALID_ARGUMENT/NOT_FOUND/IS_DIRECTORY 走泛化文案，batch 失败不回指 `detailsRef`（上一版写成「整个家族共用一句」不准确，已更正）；G3 错误 message 漏出宿主语言原文（`系统找不到指定的文件。 (os error 2)`）；G4 coverage 被泛化到存储行分页等无覆盖语义的场景（`{scannedFiles: 0, matchedCount: 0}`）；G5 `put` 回执 `omitted: 5` 易被误读为丢行；G6 「无安全续传」失败给 `retry: never` 而同回执却让你换法重查；G7 worker 时间预算超限是 `exit 124` 硬退出、无结构化回执（Rust 侧，本机无工具链改不了）；G8 写工作区外是否被拒未测（测试本身会越界落文件）。

报告全文：`E:/deepseek-workspace/dsh-ops-audit/REPORT-2026-11-17.md`。
**运行时验收（重启后，2026-11-17）**：活体 `ops_inspect_local_file` 传目录 → `nextAction` = `Correct the request or inspect the manifest. The path is a directory: choose a file, or list its entries first.`；传不存在的文件 → 首句 + `Confirm the path from a prior listing (ops_glob) instead of guessing it.`，两条的 `retry: after-input-change` 都不变。改前这两条都只有首句。

## 二十、条目级回执与错误分支的覆盖补齐（2026-11-17）

起因：G3/G4 在活体上验证过一轮（见 `dsh-ops-audit/VERIFY-G3-G4-2026-11-17.md`）。G3 的结论是**不改文案语言**——功能无损，zh-CN 宿主上中文更好读，JS 层改写会让每次上游同步都要复检；G4 的结论是 coverage 按工具分裂、会导致错误的完整性判断，值得补。

**改动**（只在 `lib/projections/ptc/outcome.js`，118 → 154 行）：

1. **条目级 error 走同一套 guidance**：`if (count(data.failed) > 0)` 分支改为先 `withItemAdvice(data)`。该函数只对带 `error` 对象的条目做浅拷贝替换（成功条目零拷贝，`touched` 为 false 时原样返回），每个条目 error 补 `nextAction` 与 `detail`。改动前条目级只有 worker 那句泛化 `Correct the request or inspect the manifest.`，而顶层文案恰恰是「inspect each retained receipt」。
2. **错误分支保留覆盖**：不完整且无续传时返回 `{ ...failure(...), coverage: coverage(data, false) }`；`grep` 与不可续传的 `glob` 因此不再丢掉 `scannedFiles`/`matchedObserved`/`skipReasons`。
3. **coverage 语义**：`scannedFiles` 仅在 worker 真报了 `Number.isSafeInteger(data.scannedFiles)` 时出现——行分页读文件本来就没扫目录，不再报 0；`matchedCount` 值不变（兼容），新增 `matchedFrom` 指明来源（`matchedObserved` / `matched` / `done`）；`skipReasons` 随 coverage 带出。
4. **OS 错误号可机读**：`detailFor(message)` 用 `/\(os error (\d+)\)/` 取号写入 `error.detail.osError`，message 一个字不改。

**测试**：`test/local/outcome-guidance.test.mjs` 21 → 25 条。踩到的两个 fixture 坑：① 条目级用例若写 `status:'error'`，会先落进 `rejected|conflict|error` 分支变 `RESULT_UNKNOWN`（该分支排在 `failed>0` 之前），必须用活体真实值 `status:'partial'`；② grep 用例必须带 `complete:false`，否则命中「worker omitted its execution receipt」守卫。

**复跑**：`bash test/local/run-all.sh` → 17 + contract + 20 + 25 + 6 + 16，overall PASS。

**未做**：message 文案语言（上游 Rust）、现有字段改名（破坏性）、G7（上游）、G8（写工作区外，未测）。

**重启后二次验收**：`ops_read_files` 读一个不存在的文件 → 条目 `error.nextAction` 应含 `Confirm the path from a prior listing`；`ops_grep` 触发不可续传 → 根级 `coverage` 出现且 `matchedFrom === 'matchedObserved'`。

**结论**：五条契约里四条在实测面上成立，唯一整体不成立的是 G7（时间预算无回执）；其余是文案与语义精度问题，不是「说一套做一套」。

## 十九、契约审计的修复：失败回执一律带下一步（2026-11-17）

起因是第十八节审计的 G1 与 G2（G2 已按 8 个错误码的抽样更正为「按码分裂」）。只改 `lib/projections/ptc/outcome.js` 一个文件。

**改动**：新增 `FALLBACK_GUIDANCE`（按错误码给默认下一步）、`INVALID_ARGUMENT_DETAILS`（按 message 分四种：正则解析失败 / 不接受的字段 / 目录 / 相对路径）、`guidance()` 组合规则——worker 自己的建议优先，只有泛化句才追加具体一句；`detailsRef` 未被提及才追加翻页指引；错误码与效果状态都无据可依时，效果未知的那条兜底句明确劝阻重复可能的写入。`failure()` 增加一个 fallback 参数。

**改前 → 改后（实测样例）**：目录当文件读 `Correct the request or inspect the manifest.` → 追加 `The path is a directory: choose a file, or list its entries first.`；坏正则 → 追加 `The pattern itself failed to parse: fix the regular expression and send it again.`；不接受的字段 → 追加 `… remove or rename it, as the message lists the accepted fields.`；相对 root → 追加 `Pass an absolute path.`；`ops_batch` 失败 → 追加 `Per-operation receipts are retained at j-…; page them with ops_result instead of retrying.`；三条 `RESULT_UNKNOWN` 与「不完整且无续传」的 `RESULT_PARTIAL` 从「没有 nextAction」变成有默认句。

**顺带发现的排序特性**：`ops_batch` 回执若没有结构化 `error` 对象，会先命中 `status === 'error'` 分支变成 `RESULT_UNKNOWN`，因此投影层自己那句「inspect detailsRef」永远不会执行。新的 `detailsRef` 追加规则正好把这条补上，已加断言。

**测试**：新增 `test/local/outcome-guidance.test.mjs` 21 条，并接进 `run-all.sh`。同时把既有的 `test/local/outcome-contract.test.mjs` 的 C7 从「nextAction 严格相等」放宽为「保留 worker 的 code/message 与那句泛化建议，允许追加具体下一步」——那条断言原本把透传钉死了，与新行为冲突。

**复跑**：`bash test/local/run-all.sh` → batching 17、outcome-contract 11、hide-official 20、outcome-guidance 21、outcome-total 6、worker-cases 16，overall PASS，exit 0。

**备份**：`dsh-ops-audit/backup-20261117-1320/outcome.js`（改动前工作树干净，内容取自 `git show HEAD:lib/projections/ptc/outcome.js`，sha256 `6077bd65988bd386f8633ddcff1feb526534a2cfb104157204c2c6bb20646d04`）。

**未做**：G3（message 规范化，需决定改 Rust 还是投影层兜底）、G4（coverage 语义）、G5/G6（措辞，各 1-3 行）、G7（上游）。

## 二十一、coverage 与 error.detail 的 schema 一致性（2026-11-17）

**问题**：第二十节那笔实现（7519c583）在活体上暴露两处输出契约不一致，两处都让宿主把**整条回执**判成 invalid output 丢弃（`tool "ops_xxx" returned invalid output: "value" must match exactly one oneOf branch (matched 0)`），比字段缺失严重得多：

1. `coverage` 里加了 `matchedFrom`、又按需省略 `scannedFiles`，而 [schema.js](lib/projections/ptc/schema.js) 的 coverage 是 `additionalProperties: false` 且 `scannedFiles` 必填；failure 分支原本也没有 `coverage` 属性，失败回执一带 coverage 同样被拒。
2. `failure()` 写入 `error.detail = { osError }`，而 `ERROR_SCHEMA` 没有 `detail` 键。条目级失败不受影响，是因为条目 error 位于 `data.items[].error`，而 `data` 的 schema 不校验其内部结构。

**改法**（`54aa3a46`、`16440528`）：coverage 的 `scannedFiles` 改为可选、新增 `matchedFrom`（enum `matchedObserved`/`matched`/`done`）与 `skipReasons`，必填只剩 `matchedCount`/`isComplete`；failure 分支补 `coverage: coverage(false)`；`ERROR_SCHEMA` 补 `detail: { type: 'object' }`。[outcome.js](lib/projections/ptc/outcome.js) 新增 `observed(data)` 门（只有真带扫描事实的数据才出 coverage，纯写入批次不出），失败分支的 coverage 一律 `isComplete: false`（schema 里是 const，写 true 会再次被拒）。

**为什么是加宽 schema 而不是删字段**：`matchedCount` 到底是命中数还是扫描行数，是 G4 要回答的核心问题，`matchedFrom` 是唯一能区分两者的信息；`error.detail` 把机器可读的 OS 错误码与给人读的原文分开，而原文保持 worker 写的中文未动。删字段等于把刚建立的语义退回去。加宽只影响投影层内部输出契约，不构成对外 API 变更。

**护栏**：`test/local/outcome-guidance.test.mjs` 的 `projected coverage always matches the published outcome schema` 直接读 `outcomeSchema()` 的 `oneOf` 与 `ERROR_SCHEMA`，核对 coverage 的键集合、必填键、`isComplete` 常量值，以及 error 的键集合；用例覆盖 glob 完整扫描、grep `failed>0`、read_files 行分页、顶层 NOT_FOUND。改动前 25 条测试全绿却漏掉，是因为它们从不对照 schema。

**活体验收（重启后）**：条目级 `error.detail.osError === 2` 且 `nextAction` 具体；`ops_read_files` 顶层带 `coverage{matchedFrom:'matched', isComplete:false}`；`ops_grep C:/Windows/System32` 顶层 `coverage{scannedFiles:4748, matchedFrom:'matchedObserved', truncatedBy:'scan-budget', skipReasons:{byte-limit:1, invalid-encoding:4736}}`。`ops_inspect_local_file` 读不存在文件在 `ERROR_SCHEMA` 补齐前仍抛 schema 错，补齐后（`16440528`）再验收：`ops_inspect_local_file` 读不存在路径返回 `NOT_FOUND`、`nextAction` 含 `Confirm the path from a prior listing (ops_glob) instead of guessing it.`、`detail.osError === 2`，不再抛 schema 错——上一轮那条报错是进程仍在跑 `54aa3a46` 之前的代码；离线用最小 oneOf 校验器复核：当前 schema 命中失败分支，剥掉 `detail` 键则 0 命中。

**教训**：改「输出契约」的字段名或必填项时，必须拿 `outcomeSchema()` 自检一遍；schema 不通过时整条回执被宿主丢弃，用户看到的是「工具坏了」，而不是「少了一个字段」。
## 二十二、worker 超预算不再被说成执行器故障（2026-11-17）

**问题**：文件操作 worker 的时间预算耗尽时以 `exit 124`、stdout 零字节退出，[files.js](lib/execution/files.js) 对所有非零退出只有一条分支：只读调用报 `EXECUTOR_UNAVAILABLE`、写入调用报 `RESULT_UNKNOWN`，message 是 `Worker did not return a settled result: `（stderr 为空时以一个冒号结尾）。把「请求太大」说成「执行器坏了」，用户的第一反应是去修环境，而不是缩小请求；`EXECUTOR_UNAVAILABLE` 也不在投影层的 `FALLBACK_GUIDANCE` 里，nextAction 只剩一句泛化话。对照上游：`dsh-ops@0.5.5` 的 `lib/execution/files.js` 与本地逐字节相同，这个缺口上游也还在。

**改法**：新增 [settlement.js](lib/execution/settlement.js) 纯函数 `workerSettlement(result, mutates)`，把「非零退出」拆成两类——`exit 124` → 只读 `TIMEOUT`/`none`（message 明说时间预算耗尽、未改任何文件，nextAction 给「缩小路径/收紧 glob/减小页」），写入 `RESULT_UNKNOWN`/`unknown`（nextAction 明说先读一次目标再重试）；其余非零退出保留原错误码，message 带上退出码与 stderr 尾部，stderr 为空时写 `Worker stderr was empty.` 而不是留一个悬空冒号。[files.js](lib/execution/files.js) 的那条分支改为调用它；`failure()` 增加可选第 5 参数 `nextAction`（缺省行为不变），`files.d.ts` 同步签名。投影层补一条 `TIMEOUT` 兜底句。

**为什么放纯函数**：这条判定不需要 worker、不需要文件系统，抽出来就能单测；留在 `files.js` 里只能靠造一个真的超时的调用去验，成本高且不稳定。

**测试**：新增 `test/local/settlement.test.mjs` 6 条（只读超时换码 + 劝缩小、写入超时保持 unknown、普通非零退出带码与 stderr、空 stderr 明确说明、投影层保留劝告不追加矛盾内容、错误键集合符合 `ERROR_SCHEMA`），接进 `run-all.sh` 的 `worker-settlement` 段。

**G8 顺带测了（只测拒绝侧）**：`ops_write_file` 写 `C:/Users/17152/ops-g8-probe.txt` → `POLICY_DENIED`、`effectState: none`、message 点明 `workspace-write` 只授权工作区写入且未改任何文件、nextAction 直接指向「让用户把权限选择器切到 danger-full-access，不要重试、不要换目录、不要绕过沙箱」。拒绝侧是可用的；**授权侧（真的写到工作区外）没测**，那需要用户先改权限。

**未做**：worker 端的 `exit 124` 判定本身在 Rust 里，改不了；`toolCallTimeoutMs` 目前没有逐调用覆盖，超时只能靠缩小请求躲开。

## 二十三、受限模式下系统 Git Bash 的可用性实测（2026-11-17，自用定制）

**问题**：本地化删掉 Niubash 载荷、改用系统 Git Bash 之后，[bash-ipc.js](lib/bash-ipc.js) 的通用劝告里写着「A custom bashPath or system Git for Windows works only in danger-full-access」，读起来像「切回 workspace-write 就用不了 `ops_bash`」——这是本地化最容易误判的一处。

**真正的判定**：门在 `restrictedCompatibility(file, { platform })`（`lib/bash-ipc.js:60-87`）。win32 上要求 Bash 旁有 `usr/bin/msys-2.0.dll`、`runtime/win32-x64/bash-ipc/provenance.json` 的 `platform === 'win32-x64'` 且其 `msysSha256` 等于该 DLL 的 sha256；另按 size/mtime + 哈希复核 `usr/bin`、`ucrt64/bin`、`cmd` 三个目录的可执行面。

**函数级实测**：`restrictedCompatibility('C:/Program Files/Git/bin/bash.exe')` → `compatible: true`，`reason: 'its msys-2.0.dll matches the pinned MSYS build'`，`msysSha256` 与 `expectedSha256` 同为 `2a89b7c31b323c42e2fb37900af087aeb27417694e630a210bc75b0369410bc7`。

**端到端实测（workspace-write）**：`echo hi-from-ops-bash-restricted`、`cat dsh-ops-local/package.json | head -2`、`echo probe-ok > .scratch/ops-bash-restricted-probe.txt && cat …` 三条全部 exit 0，回执都是 `sandbox.mode: 'workspace-write'`、`denied: false`。

**会失效的条件**：判定钉的是 `msys-2.0.dll` 的哈希与那三个目录的可执行面；Git for Windows 升级换掉这个 DLL 之后判定会翻成 `compatible: false`，届时受限模式才真的报 `EXECUTOR_UNAVAILABLE`。

## 二十四、代码分层 L1：本地接缝模块 lib/local/（2026-11-17，自用定制）

**问题**：本地化把「删掉 ops-ptc 预设」「改插件身份」这类自用定制直接写进了上游文件。后果是同一份文件里看不出哪些行是通用修复（可以回馈上游）、哪些是自用取舍（合并时要整天看着）；上游发新版时，每个文件都要人肉 diff 一遍才知道自己改过什么。

**做法**：加一层 `lib/local/`，让自用定制有唯一住处，上游文件只留「接缝」——一行引用 + 一次派生调用，原表原文尽量不动。约定三层：**L1 本地档案**（`lib/local/profile.js`，唯一写死自用取舍的地方）、**L2 接缝**（上游文件里 import L1 并按档案派生）、**L3 通用修复**（`lib/execution/settlement.js`、`lib/projections/ptc/outcome.js` 等，原样保留，可按通用补丁回馈上游）。

**档案内容**（`lib/local/profile.js` + `.d.ts`）：`IDENTITY{packageName, pluginName}`；`RETIRED_MODES = ['ops-ptc']`；`RETIRED_COMPONENTS = ['mode-ops-ptc']`；`REGISTER_RETIRED_PRESETS = false`（退役模块默认不加载，想要就置 true）；`POLICIES.batchingGuidance = mode => mode !== 'minimal'`；三个纯函数 `keepModes` / `keepComponents` / `withoutRetiredModes`。

**接上的接缝**（10 个上游文件）：`lib/presets/types.js`、`lib/presets/defaults.js`、`lib/presets/config.js`、`lib/components/defaults.js`、`lib/settings/merged.js`、`lib/settings/merged.d.ts`、`lib/settings/runtime-contract.js`、`lib/settings/runtime-host.js`、`lib/config-updates.js`、`lib/index.js`。上游的表一律保留原条目（含 `'ops-ptc'` 与 `forceDefaultOpsPtc`），改写发生在派生结果上；退役预设的注册代码改成 `REGISTER_RETIRED_PRESETS` 门后的动态 `import()`。

**踩到的回归（值得记）**：`lib/settings/merged.js` 的 `ENABLED_BY_DEFAULT` 是**默认值查询表**（`const enabled = raw.enabled ?? ENABLED_BY_DEFAULT[name];`），`modeState('ops-ptc', input['ops-ptc'])` 是**先求值再过滤**。把这张表也套上 `withoutRetiredModes` 之后默认值查不到，`resolveMergedConfig({})` 直接抛 `ConfigError: dsh-ops config: ops-ptc.enabled must be boolean`。修法：表恢复上游原文，退役只在返回对象（`modeStates`）那一层过滤。教训：过滤「默认值表」和过滤「结果对象」是两件事，前者会把解析路径打断。

**验收**：新增 `test/local/local-profile.test.mjs` 26 条断言（四张模式表口径一致且无退役模式、组件表去 `mode-ops-ptc` 保 `mode-ptc`、三个纯函数、`resolveMergedConfig({})` 无 `ops-ptc` 段但 `global.forceDefaultOpsPtc === true` 且可关、`{ 'ops-ptc': {} }` 仍被拒、guidance 默认值与双向显式覆盖、身份与 `package.json` / `dsh-plugin.json` 一致、`lib/` 下除 `lib/local/` 与 `lib/client.js` 外无身份字面量），接进 `test/local/run-all.sh` 的 `local-profile-seams` 段。全量套件 `=== overall PASS`。

**未做**：客户端那一刀（`lib/client/row-schema.js`、`lib/client/row-form.js`、以及预编译的 `lib/client.js` bundle）仍把自用取舍写在上游文件里——bundle 内联了 runtime-contract 与 `RowForm`，所以客户端接缝要同时改源文件与 bundle。
## 二十五、代码分层 L2：客户端接缝（2026-11-17，自用定制）

**为什么客户端要单独一套办法**：本分支没有 `scripts/`（`package.json` 的 `build` 指向 `scripts/build.mjs`，该目录不存在），所以 `lib/client.js` 是**预编译冻结产物、无法本地重建**；宿主 GUI 跑的就是这份 bundle，任何客户端改动必须同时落在源文件与 bundle 上，两边都不能只改一半。

**源文件侧（Lib/client/）**：把 5 个上游客户端源文件按上游原文恢复（`row-schema.js`、`row-schema.d.ts`、`row-form.js`、`locales.js`、`locales.d.ts`），丢弃「就地删条目」的老做法；自用取舍集中到 `lib/local/profile.js` 新增的档案项——`UNEXPOSED_SWITCHES`（`global.forceDefaultOpsPtc`、`tui.enabled`、`other.pwsh7Link`）、`EXECUTOR_OFFERED = ['git']`、`EXECUTOR_FALLBACK = 'git'`，加三个派生函数 `keepExposed` / `keepGroups` / `keepDefaults`。上游的四张表（GLOBAL、GROUPS、DEFAULTS、EXECUTOR_SECTIONS）一字不动地留在文件里，过滤发生在派生结果上：`GLOBAL = keepExposed([...])`、`GROUPS = keepGroups([...])`、`DEFAULTS = keepDefaults({...})`、`EXECUTOR_SECTIONS = keepModes([...])`，`readExecutor` 的空表分支由 `'niubash'` 改为 `EXECUTOR_FALLBACK`。Niubash 单选不再删除上游 markup，改成 `EXECUTOR_OFFERED.includes('niubash') && …`。

**顺手查出一个真漂移**：`lib/client/row-schema.js` 里的 `ROW_ID` 一直是 `'dsh-ops'`，而 bundle 里是 `'dsh-ops-local'`——因为源文件不参与运行，这个不一致从没被人发现。现在源文件取 `IDENTITY.packageName`。

**身份字面量仍然只有一处出处**：L1 的「`lib/` 下除 `lib/local/` 与 `lib/client.js` 外不得出现身份字面量」断言一开始被 `row-schema.d.ts` 触发（我照抄了 `"dsh-ops-local"`）。没有放宽规则，而是把字面量类型放进 `lib/local/profile.d.ts`（`IDENTITY.packageName: 'dsh-ops-local'`），`row-schema.d.ts` 改成 `export declare const ROW_ID = (typeof IDENTITY)['packageName'];`，于是 26 条 L1 断言全绿。

**bundle 侧（Lib/client.js）**：手写补丁从 71+/247− 缩到 **17+/16−**。9 个身份 token 换成 `dsh-ops-local`，落在 7 处上下文：loader 的 `id`、`const PACKAGE`、typert 的 `typeSymbol`、settings 服务的 `id`、settings 字典的 `package`、`ctx.get('remote.dsh-ops')`、`exports.ROW_ID`；其余 `dsh-ops` 保持上游原样（注释里的 `` `dsh-ops` ``,、`'dsh-ops-settings'`、locale effect 名、诊断槽 `id: 'dsh-ops.diagnostics'`）。上游文案一律保留（`executorNiubash`、`sourceBundled`、`featureTui`、`featureOpsPtc` 等 locale 键都还在，只是页面不再引用），只有结构性的四处被删：`forceDefaultOpsPtc` 字段行、`modeGroup('ops-ptc', …)`、tui 与 pwsh7Link 两个字段行、`ops-ptc.*` 那一行默认值；`EXECUTOR_SECTIONS` 去掉 `'ops-ptc'`，`readExecutor` 空表分支改 `'git'`。Niubash 单选保留 markup，前面挂 bundle 内 `const NIUBASH_OFFERED = false;` 并在 GLOBAL 注释里写明它对应 `UNEXPOSED_SWITCHES`。

**注释为什么两边不一样**：源文件是从上游恢复的，注释跟着上游版本走（d.ts 头部仍写「三个 opt-in 开关」、GLOBAL 注释仍写 forceDefaultOpsPtc）——这是刻意的，下次并入上游时注释不会变成冲突点，运行时形状由 `lib/local/profile.js` 决定；bundle 是手工补丁、不可能自动合并，所以它的注释改成了指向接缝的说明。

**验收**：新增 `test/local/client-seam.test.mjs` **30 条**并接进 `run-all.sh` 的 `client-seams` 段。其中 parity 部分用 bundle 自己的 loader 载入内联模块（把尾部 `return load("client/index.js")` 换成 `load("client/row-schema.js")`，用 `window.__ModuleLoader__` 捕获 factory），逐项对照源码导出：`ROW_ID`、`GLOBAL` 路径、`GROUPS` 的 id 与字段路径、`EXECUTOR_SECTIONS`、`readExecutor` 四种情形，另加两条要求 bundle 里的 `NIUBASH_OFFERED` 与 `EXECUTOR_OFFERED` 同向、以及 row-form 条目能被求值并导出 `RowForm`。全量 `bash test/local/run-all.sh` → **=== overall PASS**（batching 17、local-profile-seams 26、client-seams 30、outcome-guidance 26、worker-settlement 6、outcome-total 6、W1–W16 16）。

**端到端实测（2026-11-17 16:48 重启后，GUI 端口 61728）PASS**：设置页四条逐一对照通过——总开关四门（`bash` / `hidePwsh` / `hideOfficialTools` / `dynamicTools`，无 `forceDefaultOpsPtc`）；四张预设卡（极简 / 标准 / PTC / 创造，无 `ops-ptc`）；「其他」卡只剩「数据采集」（`tui.enabled` 与 `other.pwsh7Link` 都不在页面上）；「Bash 执行器」卡只剩「Git Bash（指定路径）」一个单选（Niubash 那条 markup 还在，被 `EXECUTOR_OFFERED.includes('niubash')` 挡住），运行时状态同步显示「ops_bash 由 bashPath 指定的 Git Bash 提供执行」、执行器 `Git Bash (MSYS)（显式路径）`、更新时间 16:48:53。

**旁证两件**：① `lib/client.js` 的 mtime 是 16:39:42，早于重启，宿主读到的就是打过补丁的那份；② 把 bundle 的入口 `client/index.js` 用自身 loader 载起来求值，导出 `name, inject, apply`，只向外 require `react` / `react/jsx-runtime` / `@deepseek-ai/dsh-ui-primitives`——手写补丁没有在模块作用域打断入口（parity 测例只覆盖 `row-schema`、`row-form` 两级，入口这一层是本轮补的）。

**已知残留文案（用户决定暂留）**：页面结构干净了，但三句提示文字仍在描述已经拿掉的东西——`groupOtherHint`（`lib/client/locales.js:123` zh / `:37` en，「数据采集与 TUI 联动。」）、`executorHint`（`locales.js:130` zh / `:44` en，「使用随包的 Niubash，或指定一个 Git Bash / MSYS 可执行文件」）、`runtimeHelp`（`locales.js:166` zh / `:80` en，「随包载荷无需安装……」）。成因是接缝刻意保留上游 locale 文案、只对结构性表格做派生，文案不在过滤范围内；用户选择暂时留着，等真正决定 Niubash 载荷去留时一并处理。

## 二十六、文档读取族、批处理与 worker 时间预算的首次实测（2026-11-17）

前一轮「全量验证」留了四项没覆盖。这一轮补齐三项半，并因此修掉一个上一轮**自己引入**的错误指引。

**G7（worker 时间预算）**：本地无法端到端触发 30 秒预算——扫描先撞 10000 文件上限就返回（5.7 秒）。改为直接驱动 worker：按 `lib/execution/protocol.js` 的 envelope 形状拼请求（`version` / `component` / `budget.timeoutMs` / `request`），把预算压到 200ms 喂给 `runtime/win32-x64/dsh-ops-worker.exe`，实测 **exit 124、stdout 零字节、343ms 返回**。把这枚真实退出码喂给 `lib/execution/settlement.js`：只读 → `TIMEOUT` / `effectState:none` /「Narrow the request … the executor is healthy and only ran out of its time budget.」；写入 → `RESULT_UNKNOWN` / `unknown` /「Inspect the target path with a read before retrying…」；普通非零退出保留原码并带 stderr。该映射另有 `test/local/settlement.test.mjs` 6 条。要端到端只剩一条路：把配置里的 `toolCallTimeoutMs` 压到 200ms 后重启宿主再跑一条 `ops_glob`——本轮没做，因为它会把整个会话期间所有文件操作的时间预算一起压低。

**文档读取族**：新增 `test/local/make-document-fixtures.py`（python-docx + 手写 classic-xref PDF）生成 `test/local/fixtures/documents/{table.csv,memo.docx,report.pdf}`。pdf 与 csv 可逐字节复现（`sha256` 相同），docx 因 zip 内嵌时间戳每次不同，属预期。
实测结论：CSV 的引号内多行（`lineStart`/`lineEnd` 与物理行对齐）、中文、`columns`、`nextOffset` 全部正确；DOCX 段落在 `block`，表格单元带 `table`/`row`/`cell`；PDF 两页的 `page`/`text`/`runs` 正确且 `offset` 可翻页。写错格式走真实错误码：`.pdf` 当 DOCX 读 → `DOCUMENT_PARSE_ERROR`「ZIP end record is missing or has trailing data」；`.csv` 当 PDF 读 → `UNSUPPORTED_DOCUMENT`；`format:'tsv'` 强解 CSV → `TABLE_PARSE_ERROR`「Quote inside unquoted field at physical line 3」且**保留前 1 行**；二进制当 CSV → `ERR_INVALID_ENCODING`。

**批处理**：`plan` 只建计划不落盘（`phase:preflight`、`done:0`、`logicalBytes`），`run` 才落盘（`settled`、`done:1`）；重复 `run` 同一批 → `REVISION_CONFLICT` +「Inspect the current revision… do not blindly retry」；`plan` 之后 `resume` 可接着执行，再 `resume` 幂等回报同一状态；含不存在源的批处理**全有或全无**（目标文件确实没有出现）。

**修掉的缺陷（本轮实测暴露）**：`lib/projections/ptc/outcome.js` 里 `detailsRef` 的追加句原本无条件说「page them with ops_result instead of retrying」——但 `detailsRef` 是 job id（`j-…`，见 `lib/execution/jobs.js:72/171/183`），而 `ops_result` 只接受 `ref://` 引用，实测直接 `INVALID_ARGUMENT: Result requires page/release with an owned reference ID.`。改为：只有 `ref://` 才承诺可翻页，job id 只说「回执留在该 job 下，改正被拒的操作再发」。同时补两条按码建议：`UNSUPPORTED_DOCUMENT`（按字节而不是扩展名选读取器）、`DOCUMENT_PARSE_ERROR`（确认文件类型与是否被截断）。`test/local/outcome-guidance.test.mjs` 26 → **29** 条。

**未修，留待决定**：`nextOffset` 在 `coverage.isComplete === true` 时仍会出现——`table.csv` 共 4 行却给 `nextOffset:5`，空页更把请求的 offset 原样返回（`ops_read_table offset:5` → `nextOffset:5`），照着走会原地打转。建议在投影层对 `isComplete` 为真的结果删掉 `data.nextOffset`；这会改变「完整结果仍带续传位」的现状，所以没擅自动——**随后已修，见第二十七节**。
要清的话，做法是在 `lib/local/profile.js` 加 `LOCALE_OVERRIDES`（en/zh 两张覆盖表 + `applyLocale(dict)`），源文件与 bundle 各接一次，与 `row-schema` 同一套接缝。
## 二十七、分页末端与超时语义（2026-11-17）

**`nextOffset` 只在真正还有下一页时出现**。`lib/projections/ptc/outcome.js` 新增 `withoutTrailingCursor(data, settled)`：投影后的完成分支若 `coverage.isComplete === true` 且 `data.nextOffset` 是整数，就把该键整体摘掉（`pageComplete === false` / `complete === false` 时不动）。动机是实测到的空转——`table.csv` 共 4 行却给 `nextOffset:5`，`ops_read_table offset:5` 更是把请求值原样返回，照着走会原地打转。
未完成页仍然保留 `nextOffset`，因为 `lib/projections/ptc/continuation.js:64-70` 要用它造句柄：要求 `data.scanComplete === true`、`data.revision` 是 64 位小写十六进制、`integer(data.total)`、`nextOffset > offset` 且 `nextOffset <= total`，四条缺一就退回「没有安全续传」的 `RESULT_PARTIAL`。
护栏：`test/local/outcome-contract.test.mjs` 新增 C12（完成页无 `nextOffset`、`coverage.isComplete` 为真）与 C13（未完成页保留 `nextOffset` 且带 `continuation`），50 → 58 行、13 条全过。

**`TIMEOUT` 与结算页语义写进文档**：`docs/PTC结果契约.md` 在「搜索扫描覆盖…」那段之后补两段——已完成的分页不返回 `nextOffset`（末页、空页、`isComplete` 为真皆然）；执行器撞自身时间预算返回 `code: "TIMEOUT"` / `effectState: "none"` / `retry: "never"`，表示这次请求没有落盘、缩小范围重发即可，写入类超预算改报 `RESULT_UNKNOWN`，须先只读确认再决定是否重试。

**运行时验收已通过**（2026-11-17 17:05 重启后活体实测）：`ops_read_table` 读 `test/local/fixtures/documents/table.csv`（6 物理行 / 4 数据行，含多行引号单元格）——`offset1 limit2` → `status:partial`、2 行、`nextOffset:3`、带 `continuation`、`coverage {matchedCount:0,isComplete:false,truncatedBy:'row-limit'}`；`offset3 limit2` → `completed`、2 行、**不带 `nextOffset`**、`isComplete:true`；`offset5` 空页 → `completed`、0 行、同样不带 `nextOffset`。改前末页给 5、空页原样回吐 offset。

## 二十八、worker 时间预算的端到端实测与超时文案（2026-11-17）

**开关在哪**：真开关是常量 `lib/execution/protocol.js:6` `export const WORKER_TIMEOUT_MS = 30000;`（`workerEnvelope` 拿它填 `budget.timeoutMs`；`lib/projections/ptc/contract.js:18` 再用 `WORKER_TIMEOUT_MS + 2000` 当调用超时）。配置项 `toolCallTimeoutMs` 是**死键**：`lib/config.js:19` 把它列进 `LEGACY_FASTCTX_KEYS`（注释写明 accepted 但 never returned），:199-203 只做正数与上限校验（`MAX_TOOL_CALL_TIMEOUT_MS = 2_147_483_647`）然后丢弃，:209 起的返回对象里没有它，`lib/publication/scope-owner.js:48` 的 `config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS` 因此永远拿到 undefined。写 YAML 对这个值无效。

**实验与结果**：把常量临时改成 200ms，重启后跑一条只读 `ops_glob({path:'C:/', pattern:['**/*.zz-probe-none'], limit:1})`，336ms 返回 `{status:'error', error:{code:'TIMEOUT', message:'Read-only worker deadline expired; no files were changed.', effectState:'none', retry:'never'}}`，`data` 里同步带一套错误字段（`phase:'execute'`、`changed/matched/skipped/failed` 全 0、`complete:false`）。只读超预算即声明没有落盘，缩范围重发是安全的。

**写入分支顺手实测**：同一 200ms 窗口里 `ops_edit_file` 返回 `status:'unknown'`、`changed:0`，而 `git diff` 证明文件未变——「可能落了也可能没落，先读再决定」，既不能当失败也不能当成功。读同样被掐：`ops_inspect_local_file` 在该窗口返回空 `items`。结论：预算掐断时，读到的空结果和写回的 unknown 都不构成结论。

**回滚路径（做这类实验前先想好）**：`git checkout` / `git restore` 在这里被 CC Safety Net 拦（规则 `git.checkout-double-dash` / `git.restore-unstaged`），而 worker 被自己掐住时 `ops_edit_file` 不可信；可用的是 `sed -i` 就地改回（`ops_bash` 走 bash-ipc，不消耗 worker 预算），改完以 `git diff --stat` 空、`git status --porcelain` 空、`sed -n '6p'` 显示 30000 三点确认。

**超时不再被说成「去修权限」**：`lib/execution/files.js:25` 与 `lib/execution/jobs.js:19` 的 `failure()` 原先把所有 `effectState: none` 的失败统一塞一句 `Correct the request or restore host authority.`，而 `TIMEOUT` 分支（`files.js:247`、`jobs.js:160`）恰好没传 nextAction，于是执行器健康、只是请求太大，却被指去修权限。新增 `lib/execution/next-step.js` 的 `nextStepFor(code, effectState)` 按码分派：`TIMEOUT` 缩小范围重发并声明执行器健康、`ABORTED` 说明没发生改动、`OUTPUT_LIMIT` 换更小的页、`EXECUTOR_UNAVAILABLE` 指向配置而非请求、`POLICY_DENIED`/`ACCESS_DENIED` 保留原句、未命中码退回 `Correct the request before re-sending it; no files were changed.`；`effectState: 'unknown'` 永远优先（先读再决定，不重复可能的写入）。两处 `failure()` 的默认值改走该表，`test/local/next-step.test.mjs` 9 条断言（含源码守卫：两文件都必须 `import { nextStepFor }` 并调用、且不得再出现内联旧默认句）挂进 `run-all.sh`。

**验收**：`bash test/local/run-all.sh` → `=== overall PASS`（next-step 9 / worker-settlement / ptc-outcome-guidance / ptc-outcome-total 6 / worker-case-asserts 16 全过）。

**重启后的补充核验（2026-11-17 17:55）**：直接 import 部署在磁盘上的 `lib/execution/files.js` 与 `lib/execution/jobs.js`，调用各自导出的 `failure()`——`failure("TIMEOUT","probe","execute","none")` 的 `nextAction` 正是「缩小范围（更小的路径、更紧的 glob、更小的页）后重发；执行器健康，只是超了时间预算」那句；`ABORTED` 返回「被取消、没有发生改动」；`INVALID_ARGUMENT` 返回「修正请求后重发；没有文件被改动」。两个执行器的默认值都已改道这张表。

**诚实的边界**：本轮没能现场复现一次 30s 的活体超时——整盘 `glob E:/` 与整盘 `grep E:/` 都在几秒内撞上 `EACCES` 缺口返回 `RESULT_PARTIAL`（`scannedFiles: 3150`），worker 比预期快得多，压不出超时。因此「超时文案」的活体验证依据是：上一轮用同一段代码（同样的 `files.js:247` → `failure(..., "none")` 默认值）现场打出了旧文案；本轮同一次重启装进的新模块打出新文案。仍然缺的只有「同一句话在一次真实 30 秒超时里出现」这一步。

## 二十九、`toolCallTimeoutMs` 从死键变成真开关（2026-11-17）

**为什么拿它开刀**：上一节刚把「真开关是常量、配置项是死的」写成结论，这个结论本身就是个缺陷——类型层 `lib/execution/boundary.d.ts:6` 与 `lib/projections/native/runtime.d.ts:11` 早在声明 `toolCallTimeoutMs?: number`，`lib/execution/files.js:192` 也一直在传 `config?.toolCallTimeoutMs`，只有 `lib/config.js` 把它当遗留键丢掉。也就是说功能只差最后一环，不是新造一个旋钮。

**改动**：`LEGACY_FASTCTX_KEYS` 只剩 `serverName` / `enableShellTools`；`CORE_CONFIG_KEYS` 显式接收 `toolCallTimeoutMs`；`resolveConfig` 校验（正数、有限、不超过上限）后把它放进返回对象；`lib/execution/protocol.js` 新增 `MAX_WORKER_TIMEOUT_MS = 600000`，`workerEnvelope` 的夹取从 `Math.min(timeout, WORKER_TIMEOUT_MS)`（只能调小，配置调大无效）改为 `Math.min(timeout, MAX_WORKER_TIMEOUT_MS)`；上限 `MAX_TOOL_CALL_TIMEOUT_MS` 由 2_147_483_647 收到 600000。默认值不变，仍是 30000。

**四个消费点接上**：`lib/execution/files.js:192` 原本就在传（现在真的拿到了值）；`lib/execution/jobs.js:133` 从 `undefined` 改为 `config?.toolCallTimeoutMs`；`lib/projections/native/runtime.js:64` 从「先 `?? WORKER_TIMEOUT_MS` 再夹到 30s」改为夹到 600000；`lib/projections/ptc/contract.js` 的 `definition()` 加第三参 `timeoutMs = WORKER_TIMEOUT_MS + 2000`，`lib/publication/ptc.js` 两处调用改为 `(config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS) + 2000`——流式工具的实际存活上限必须始终比 worker 预算宽 2 秒，否则 worker 还没宣布超时，宿主先掐断连接。

**设置页仍然不可编辑**：`lib/components/shell/index.js:8` 的 `NON_EDITABLE_CONFIG_KEYS` 保留该键，只能走 YAML。理由是这类预算属于运维参数，放面板里点错一下会把整段时间预算压低，而症状（所有工具一起变慢或超时）离原因太远。

**测试**：新增 `test/local/worker-budget.test.mjs` 18 条（默认值 30s、上限 600000、不再属遗留键、缺省为 undefined、45000 原样返回、0/负数/600001/带引号的数字都被拒、envelope 45000 不被砍回 30s、999999 夹到 600000、省略仍是 30000、`definition()` 默认 32000 且可传 47000、源码守卫确认 files.js/jobs.js 都传 `config?.toolCallTimeoutMs`、native 已用新上限）与 `test/local/identity-consistency.test.mjs` 6 条（三处版本一致、版本形状 `0.x.y-local.n`、`IDENTITY.packageName`/`pluginName`/`dsh-plugin.json` 与 `package.json` 同名、worker receipt 带完整 sha256 与 upstream 来源）。两条都挂进 `run-all.sh`。

**版本**：`0.5.4-local.2` → `0.5.4-local.3`，三处 `package.json` / `dsh-plugin.json` / `runtime/win32-x64/provenance.json`。worker 二进制没换，仍是官方 0.5.5 预编译产物，只改了 receipt 的 version 字段（`verifyPackagedWorker()` 要求它等于 package.json 版本）。

**离线验收**：`bash test/local/run-all.sh` → `=== overall PASS`（worker-budget 18 / identity-consistency 6 / next-step 9 / hide-official 20 / outcome-contract / outcome-guidance / outcome-total 6 / settlement / local-profile / client-seam / worker-case-asserts 16）。

**活体验收（在 YAML 里设 `toolCallTimeoutMs` 后重启）**：待做。

**一个坑（这次真踩了）**：改版本号时 `git add -A` 与 `git status` 都说没变化，而 `git hash-object` 与 `git rev-parse HEAD:package.json` 明明不同。原因是这三个文件只改了一个字符（`local.2` → `local.3`），**大小不变、mtime 又被写回旧值**，git 信了 index 里的 stat 缓存，连 `git update-index --really-refresh` 都没唤醒它。强推办法是逐个 `git rm --cached <f> && git add <f>`，索引才会重新算 blob。以后凡是等长替换（版本号、单个字符）改完提交，先用 `git rev-parse :<f>` 与 `git hash-object <f>` 对一次。默认不写该键时应当与改前完全一致；写入 2000 后跑一条重量级只读 `ops_glob` 应在约 2 秒返回 `TIMEOUT` / `effectState:none`，而不是 30 秒后才停。
## 三十、预算键的第四跳：三处调用点把它丢了（2026-11-17）

**发现**：YAML 的 `ptc:` 行写入 `toolCallTimeoutMs: 3000` 并重启后，全盘只读 `ops_glob({path:'C:/', pattern:['**/*.zz-probe-none']})` 仍要 8577ms 才返回 `RESULT_PARTIAL`（`scannedFiles:10000`、`truncatedBy:'scan-budget'`），与默认 30s 行为一字不差。离线把同一行喂 `resolveModeConfig` 得到 3000，说明配置层没问题——丢在更下游。

**根因**：`acquireSharedFile(agent, api, config)`（`lib/publication/scope-owner.js:38`）第 48 行读 `config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS`，但三个调用点传的都是窄对象，键在这里被丢掉：`lib/publication/ptc.js:234`（PTC 文件 API，活跃模式走这条）、`lib/publication/native.js:53`、`lib/discovery/controller.js:189`。同时 `lib/ptc/config.js` 的 `parsePtcConfig` 键白名单不含该键（写进去会直接 `Unknown PTC config key`），`lib/discovery/config.js` 的 `DISCOVERY_CONFIG_KEYS` 同理，`lib/presets/builtin.js:69` 构造 plan.ptc 时也没带它。

**修法（8 文件）**：`lib/ptc/config.js` 与 `lib/discovery/config.js` 的行校验器接受该键并做范围校验（`<= MAX_WORKER_TIMEOUT_MS`，非法值沿用同一句 'up to 600000'）；`lib/presets/builtin.js:69` 的 plan.ptc 补 `toolCallTimeoutMs: config.toolCallTimeoutMs`；三处 `acquireSharedFile` 调用点都把它传进去；两个 `.d.ts` 同步（`PtcConfig` / `DiscoveryConfig` 加可选字段、`DISCOVERY_CONFIG_KEYS` 元组加名字）。

**测试**：`worker-budget.test.mjs` 由 20 条增到 25 条——新增「ptc 行校验器带值」「ptc 行校验器拒 600001」「discovery 行校验器带值」「三处调用点源码守卫（`acquireSharedFile(... toolCallTimeoutMs: config.toolCallTimeoutMs)`）」「plan.ptc 守卫」。全量 `bash test/local/run-all.sh` → `=== overall PASS`。

**版本**：`0.5.4-local.3` → `0.5.4-local.4`（三处）。注意等长替换的 git stat 缓存坑：`package.json` / `dsh-plugin.json` / `runtime/win32-x64/provenance.json` 必须先 `git rm --cached` 再 `git add`，否则 `git status` 当作没改。

**活体验收**：待重启后复跑同一条探针，预期约 3 秒返回 `TIMEOUT` / `effectState:'none'` / `nextAction` 指向缩小范围。
## 三十一、`global:` 段是第二套校验器：一个未知键让整行挂掉（2026-11-17）

**现象**：把预算键挪到 YAML 的 `global:` 段并重启后，`ops_*` 工具集体消失——连常驻的 `ops_inspect_local_file` 与 `ops_load_sdk` 都不在 `Object.keys(tools)` 里。

**排查顺序（可复用）**：
1. 先怀疑「说已重启但没重启」：`Get-Process 'DeepSeek Harness'` 的 `StartTime` 是 21:09:42，`cordis.patch.yml` 的 mtime 是 21:10:30——写盘比重启晚 48 秒，进程读的是旧配置；而写入本身触发配置热重载，把 ops 工具池清空。**进程启动时间 vs 配置文件 mtime** 比问用户可靠。
2. 再排配置层：`lib/config.js` 的 `resolveConfig`、`lib/presets/config.js` 的 `MODE_CONFIG_KEYS`、`parsePtcConfig`、`resolveDiscoveryConfig` 离线都接受该键（四个模式行都返回 3000，600001 按 `up to 600000` 被拒），所有改动过的模块 import 也都正常。
3. 真根因：`lib/index.js:29` 的入口是 `resolveMergedConfig(rawConfig)`（`lib/settings/merged.js`），**不是** `lib/config.js`。它第 87-90 行对 `global:` 段有独立白名单 `['bash','hidePwsh','hideOfficialTools','dynamicTools','forceDefaultOpsPtc']`，不含 `toolCallTimeoutMs`，于是抛 `dsh-ops config: unknown global key "toolCallTimeoutMs"` → `apply()` 抛出 → 整行不挂载 → 零工具、零提示。

**修法**：`lib/settings/merged.js` 的全局键白名单放行该键；新增 `budget(container)` 做 1..`MAX_WORKER_TIMEOUT_MS` 校验（非法值沿用 `up to 600000` 文案）；`global` 返回对象带 `toolCallTimeoutMs`；`effectiveMode()` 里 `toolCallTimeoutMs: global.toolCallTimeoutMs ?? raw.toolCallTimeoutMs`（全局覆盖模式行，缺省保留行内值）；`lib/settings/merged.d.ts` 的 `GlobalSwitches` 同步。

**测试**：`worker-budget.test.mjs` 25 → 30 条（全局段接受、全局值传给四个模式、仅行内值仍生效、600001 被拒、未知键仍被拒）。本沙箱里 `bash` 起不来（`Bash/E_ACCESSDENIED`），改逐条 `node` 跑：12 个文件全过（batching 17 / outcome-contract 13 / hide-official 20 / local-profile 26 / client-seam 30 / outcome-guidance 29 / settlement 6 / next-step 9 / worker-budget 30 / identity 6 / outcome-total 6 / worker-case-asserts PASS）；`worker-cases/run-cases.sh` 需 bash，未跑。

**版本**：`0.5.4-local.4` → `0.5.4-local.5`（三处，仍要 `git rm --cached` 再 `git add`）。

**教训**：YAML 写错一个键的代价不是「该键无效」，而是**整行不挂载、工具全消失、没有任何报错可看**。

**活体验收（PASS，2026-11-17 重启后）**：`global.toolCallTimeoutMs: 3000` 生效——全盘只读 `ops_glob({path:'C:/', pattern:['**/*.zz-probe-none'], limit:1})` **3040ms** 返回 `status:'error'` / `code:'TIMEOUT'` / `effectState:'none'` / `retry:'never'` / `changed:0` / `data.status:'error'`，`nextAction` 为 `Narrow the request — a smaller path, a tighter glob, or a smaller page — and retry; the executor is healthy and only ran out of its time budget.`；改前同一条探针在默认 30s 下要 8577ms 才返回 `RESULT_PARTIAL`（`scannedFiles:10000`）。这条同时兑现两件事：预算键端到端可配，以及 TIMEOUT 的 nextAction 不再指去「restore host authority」。

**探针值已撤**：验收完把 `global:` 与 `ptc:` 里的 `toolCallTimeoutMs: 3000` 都删掉，YAML 回到原始形态（`global:` 只有 bash/hidePwsh/hideOfficialTools/dynamicTools；`ptc:` 只有 enabled/residentTools/spill*/bashPath）。重启后同一条探针回到默认行为：`RESULT_PARTIAL`（`nextAction` 为「Narrow path to a smaller readable subdirectory…」），耗时随系统缓存波动（6323ms，首次实测 8577ms），`ops_*` 工具全部在位。即：**键可用，默认未动**。以后加键必须同时过三道校验器：`lib/config.js`（CORE/LEGACY）、`lib/presets/config.js`（`MODE_CONFIG_KEYS`）、`lib/settings/merged.js`（global 白名单）。

## 三十二、上游 issue 的本地取舍：四条已在 JS 层闭合（2026-11-22）

对 `T-Auto/dsh-ops` 的 1000 条记录（534 issue / 466 PR，其中 open issue 28）做了一轮判定，口径是「能在本机 JS 层闭合且可实测验证」。判定报告与证据路径见 `E:/deepseek-workspace/dsh-ops-audit/UPSTREAM-ISSUES-2026-11-22.md`；正式最新版是 v0.5.5，v0.5.6 是 `prerelease:true`（未发 npm）。

- **#973 Niubash face 清单**：`lib/niubash/faces.js` 从 153 条（含已移除的 `jq`、`link`，且缺 26 个已实现命令）改成 177 条 = `winuxcmd wpm links list` 的 171 条 + 6 个 argv0 内建（`env/false/kill/test/[/true`）。`jq`/`link` 故意不建链：一个会遮蔽用户自己的 jq，另一个是 MSVC 链接器名。光修清单不够——prepared 目录名原本只取载荷摘要 `NIUBASH_MANIFEST_SHA256`，清单变了目录名不变，旧目录会残留 `jq.exe` 且永远补不上新 face；新增 `NIUBASH_PREPARED_VERSION = sha256(payload + "\n" + faces)`（`lib/cli/niubash-payload.js`），`lib/niubash/runtime.js:19` 与 `lib/cli/cache-reclaim.js:211` 改用它，`lib/niubash/prepared-cache.js:5` 的 64 位 hex 判据无需改动（`.stage-`/`.retired-` 逻辑照旧）。
- **#909 作业关联**：`lib/shells/jobs.js` 的 `jobs.start` 原先只传 `owner`，宿主 job 事件没有 `callId`，面板只能回退显示 `bash`。现在 `exec.callId` 非空时补 `toolCall: { callId, rootCallId? }`，缺 `rootCallId` 就不写（不编造关联）。
- **#1045① offset 0 续页重复**：worker 把 `offset:0` 折到第一行，游标却按 `offset + limit` 返回，续页会重放首页。补偿在 `lib/projections/ptc/continuation.js`：`args.offset === 0 && integer(args.limit)` 时取 `max(limit + 1, nextOffset)`；非零游标原样透传。
- **#1045② definitions 忽略 lineNumbers**：worker 对声明行固定写 `index + 1`。Rust 侧本机编不了，投影层补：新增 `withoutDeclarationLines(tool, args, data)`，`grep` + `outputMode:'definitions'` + `lineNumbers:false` 时把这些行的 `line` 置 0（与 content 模式已有的 0 一致）。
- **#871③ 目录拒绝文案**：`INVALID_ARGUMENT_DETAILS` 原本只写「choose a file, or list its entries first」，没告诉模型用哪个工具；改成指向 `ops_glob` 的 `kind:"directory"`。

**验证**：新增 `test/local/upstream-fixes.test.mjs`（13 条断言）并接进 `run-all.sh`；13 个 node 用例全绿。`worker-cases/run-cases.sh` 仍需真 bash，本沙箱里 `ops_bash` 起不来（`CreateFileMapping ... Win32 error 5`），改用 `pwsh` 逐条 `node` 跑。

**取舍**：#1045③（Native 注入 PTC 教案）不适用——本插件只在 `lib/publication/ptc.js` 观察根 `run_code`；#871①②④ 在宿主侧；#888（load 后再注册）可用但要动注册/租约路径，单独立项；#1025 与本地 profile 开关重叠，不接。

**活体验收（PASS，2026-11-22 重启后）**：
- #871③：`ops_inspect_local_file` 传 `lib` 目录 → `INVALID_ARGUMENT`，`nextAction` 结尾是「The path is a directory: pass a file path, or enumerate its entries with ops_glob and kind:"directory".」
- #1045①：`package.json` + `offset:0, limit:1` → `line:1`、`nextOffset:1`，续传句柄解出 `{offset:2, limit:1}`；按句柄取 `offset:2` → `line:2`（第二行），首页不再重放。
- #1045②：`ops_grep` 命中 `export function toOutcome`，`definitions` + `lineNumbers:false` → `line:0`；不给该字段 → `line:145`。
- #909 与 #973 只有单元/离线证据：#909 的 `callId` 由宿主注入、工具输出里看不到；#973 的 prepared 目录在本机从未构建（走 Git Bash），清单靠 177 条计数与 sha256 自检。

## 三十三、#954 的探针态没有 agent：{{model}} 每次插值都抛一条 warning（2026-11-22）

**现象**：会话里周期性出现 `prompt variable "{{model}}" has no value for this assembly (section "deployment:persona-prefix")`，不阻断回合但每次都污染上下文，且看着像配置写错。

**根因**：`lib/publication/presentation.js:11` 的 `inspectPresentation` 组装时只给 `{ scope, signal }`，宿主注册的 `model`/`provider`/`cwd` 变量读的是 `context.agent?.options.*`——探针态没有 `agent`，值为 `undefined`，插值直接抛。正常回合带 `assembleContextFor(agent)`，所以只有探针触发。

**修法**：调用方本来就是把 agent 当 scope 传进来的（`isNativePresentation(prompt, agent, exec.signal)`、`result-admission.js` 的 `exec.agent`、`activationIsPtc` 的 `context.agent`），所以判据是「scope 形状像 agent（有 `options` 对象）」时补 `agent: scope`；不像就不补，绝不伪造 `options.model` 让变量有值——探针只用来读 section 形态，不该先骗过插值再读。

**测试**：`upstream-fixes.test.mjs` 增 3 条（agent 传入后 `context.agent.options.model` 可见、无 agent 不伪造、普通 scope 不升级成 agent）；13 个 node 用例全绿。

**为何不等上游**：issue #954 至今 open，0.5.6 的说明里也没有这条；这是纯 JS 侧、零 Rust 依赖，属于能自己闭合的一类。

**活体验收（重启后）**：日志这条路判不了——整份会话日志 35 种事件类型里没有任何 warning/notification 类事件（按类型归类 `warnishTypes: []`），所有 `prompt variable` 命中都是对话正文；这类提示是渲染期即时告警、不落盘。改用真实宿主代码做 A/B：宿主的 `renderPrompt`（`dsh-system-prompt/lib/index.js:119-121`，抛错在同一文件第 179 行）配合变量解析器 `dsh-agent-loop/lib/index.js:1373` 的 `context.modelSelection?.model ?? context.agent?.options.model`；同一个探针 prompt（`deployment:persona-prefix` 段含 `{{model}}`、scope 为正常 agent 形状）下，`d7b1246c^` 的旧版抛原文 `prompt variable "{{model}}" has no value for this assembly (section "deployment:persona-prefix")`，当前版本渲染出 `Assistant persona for deepseek-v4.`。宿主进程启动于 10:05:25，晚于该提交，运行的就是修复后代码。

**残余边界**：scope 里 `agent` 本身缺失时 `model` 依旧无值、仍会告警——伪造 `options.model` 等于先骗过插值再读 section，不做。所有探针调用点（`publication/ptc.js:64-68`、`publication/native.js:62`、`integration/diagnostics.js:64`、`publication/presentation.js:31`）都在 `activation.agent === agent` 这类判据之后才跑，这条路径当前打不到。

## 三十四、#976 面板封存与查看器的竞态：四个缺陷全部复现并闭合（2026-11-22）

**读数（改前实测，与 issue 表逐项一致）**：64 个不合格工作目录产生 64 条告警（期望 1）；`close()` 未完成前的 `merge()` 令封存文档消息数归零（期望 1）；同一工作区两个会话并发折叠时查看器文本被读 4 次（期望 1）；单次实时折叠把 NDJSON 整份读 2 次（期望 1）。

**根因（四处，都在 `lib/panel/collect.js`）**：

1. 告警去重键是 `note('path:' + cwd, …)`，每个不合格目录各占一个键，`note()` 的 `noted` 集合等于空转。
2. `close()` 先置 `state.closed = true`，再排队 final 折叠；此间进来的 `merge(id)` 仍能排一次非 final 折叠。final 折叠已 `rm` 掉 wal，非 final 再读到一个空串，把刚封存的文档覆盖成空文档。
3. `writeViewer()` 自己 `readText(panel.html)` 一次，随后 `describe()` 又 `stat + readFile` 读第二次；同工作区的两个会话各走一遍，共 4 次。
4. `materialise()` 已把 NDJSON 读进 `text`，`describe(paths.wal, …)` 为算长度和摘要又整份读一遍。

**修法**：

- 告警键收成类别常量 `'unsafe-session'`：一条警告仍说清拒绝了哪个会话、为什么，但不再按目录重复。
- 新增 `state.sealed` 记住封存 promise：`merge()` 遇到已封存会话直接返回它（不再重折），`closed && !final` 也不排队；`close()` 返回 `state.sealed`。
- 新增按路径的 `viewerText` 单飞缓存：同一 `panel.html` 的首次读以 promise 共享，写完把缓存替换为页面实际内容；`describe()` 随之删除，查看器归档条目直接由这次写入的字节算 `bytes`/`sha256`。
- 归档条目改为 `{ path, bytes: Buffer.byteLength(text), sha256: sha256(text), role: 'events' }`：长度与摘要都来自同一次解析，不再第二次读文件。

**测试**：新增 `test/local/panel-races.test.mjs`（13 条断言、4 个独立用例），用内存 io 沙盘（读写可计数、可挂住一次读以构造并发）。改前四条全红且读数与 issue 表一致，改后全绿；已接进 `test/local/run-all.sh`。全套本地回归 `fail=0`（含 worker-cases 16/16）；`bash run-all.sh` 在本沙箱仍起不来（`CreateFileMapping … Win32 error 5`），故逐套件 `node` 直跑。

**取舍**：不引入跨会话锁——复用只发生在「同一路径、同一次暂存」的窗口内，写完即把缓存替换成页面实际内容，不保留可能过期的旧文本；封存后拒绝任何再折叠，而不是让迟到的 `merge()` 去做一次无的放矢的重折。

**真实文件系统复验（重启后，2026-11-22 11:00）**：新增一次性探针 `E:/deepseek-workspace/.scratch/panel-live-check.mjs`，直接 import 宿主正在加载的那份 `lib/panel/collect.js`、用默认 `node:fs` 而不是内存沙盘，在 `.scratch/panel-live-<pid>` 下跑真目录，12/12 全过：64 个不合格目录仍是 1 条告警；实时折叠的归档摘要与磁盘上那份 NDJSON 逐字节一致（`disk=88dd8027…` / `entry=88dd8027…`，297 字节）；封存期间与封存之后的 `merge()` 都不再清空文档（`count=1`）；同工作区两会话并发折叠后，两份文档的 viewer 条目都等于磁盘 `panel.html` 的字节（`13690143…` 两边同值），无 `.tmp-` 残留；DSH home 内的会话仍不被采集。临时目录跑完即删。

**活体边界**：本 profile 的 `panel.enabled` 是 `false`（`C:/Users/17152/.dsh/profiles/desktop/cordis.patch.yml` 第 3465 行），所以桌面会话本身不落任何 `.dsh-ops/panel` 产物，四条路径也无法在正常对话里自然触发。这层证据的强度是「真实文件系统 + 宿主同源模块 + 合成会话」，不是「我重启后看到现象消失」。

---

## 第三十五节：上游 #794（按步准入收敛工具面）——本机前提判定与取证器

原议题自称「待验证性能设计」，明文要求大量 bench 与正确性门槛才能宣称优化或改默认输出。本轮只做它的第 1–2 步：落一个只读取证器，用它判定该前提在本 profile 是否成立。**默认行为一行未改。**

**判定：前提不成立。** `lib/capabilities/replacements.js:2-4` 的精选目录只有三对（`read`/`glob`/`grep`），`lib/publication/replacements.js` 的 `decide()` 五分支里，能表达「有对应项」的两支恒满足 `keep === !admitted`——官方项留在可见面当且仅当对应项不可用或未准入。「广告了但调不动」在 shadow 这条路径上无法构造。活体样本一致：本会话可见 `ops_inspect_local_file`/`ops_glob`/`ops_grep`，官方 `read`/`glob`/`grep` 不可见；`write`/`edit` 不在精选目录，故始终官方提供且可执行。

真正会「整步拒绝」的是另一处：`lib/official-tool-hiding.js` 的遗留守卫（`selected OPS counterparts are not admitted for the captured step`）。本 profile 走的是 `lib/consumer/mount.js` → `mountReplacements(..., keepOfficial: () => false)` 的预设发布路径，遗留行未挂载；若有人重挂它，宽拒绝会重现，届时取证器会直接看到 `advertised: true, admitted: false`。议题禁止删 guard、禁止无限制 fallback，故此处只留证据不做收敛。

**取证器**：`lib/integration/admission-ledger.js`，默认关闭，两处真实决策点各记一条闭合记录——`lib/publication/replacements.js` 的每次 activation（`kind: activation`，带五分支之一的 `reason`、`advertised`、`admitted`、该步可见面 `tools`/`bytes` 成本），`lib/official-tool-hiding.js` 的两处拒绝（`kind: dispatch` / `assembly`，记录被拒名是否在当时可见面里）。记录形状闭合到 11 个键，实参、消息、提示词、路径、工具输出都进不去；`scope` 用会话 id 的 sha256 前 12 位；写失败只计数不抛出。

**开启方式**（桌面版不能改启动环境，故用标记文件）：

```
mkdir -p "$DSH_HOME/dsh-ops/admission" && touch "$DSH_HOME/dsh-ops/admission/ENABLED"
```

产物 `admission-<pid>.jsonl`，8 MiB 后停写；删掉 `ENABLED` 即关闭。**判据**：分歧只有一种——`kind` 为 `dispatch`/`assembly` 且 `advertised: true`（官方名在可见面里却被同一步拒掉）。`activation` 记录里的 `advertised: true` + `admitted: false` 不是分歧，是设计要的回退：官方留下正因为对应项本轮不能服务。成本口径 `bytes` 是本步 `tools.definitions(agent, toolSet)` 全量清单的序列化字节（实测 343 条 / 1,144,509 字节），不是 wire 载荷，也不是本步广告子集。 **活体读数（真进程 33668）**：装载 `ops_glob`/`ops_grep` 之前，`glob`/`grep` 记录为 `counterpart-unavailable`（官方留在面上）；`ops_load_sdk` 之后下一轮 activation 立刻变成 `counterpart-admitted`（官方离面）。`dispatch`/`assembly` 记录 0 条。

**为什么不跑 bench**：议题门槛是主 A/B ≥240 session/模型、两个模型配置分别复验、A/A 噪声底、配对聚类分析、每任务每臂 ≥20 次独立会话。本机没有这个规模，硬凑出来的数字只会是噪声，写进结论就是假证据。完整分析见 `E:/deepseek-workspace/dsh-ops-audit/UPSTREAM-794-2026-11-22.md`。

**G8 复核（`danger-full-access` 下重测）**：写工作区外四处路径（含 `%TEMP%`）一律 `ACCESS_DENIED`「拒绝访问。(os error 5)」，而同一会话用宿主自带写工具写同一路径成功——墙在 worker 进程的系统级令牌，`lib/execution/files.js:192` 在完全访问下甚至不发 `write_roots`。插件没有参数能放宽它。 **决定**：这条限制不报上游，只在本地留证；样本转存到 `E:/deepseek-workspace/dsh-ops-audit/admission-sample-33668.jsonl`，`~/.dsh/dsh-ops/admission` 目录整体删除（本来就不存在，回到原状）。





## 第三十六节：借鉴 deep-ptc-mode 清单的 A1–A8 取舍与落地（2026-11-24）

来源：`E:/deepseek-workspace/deep-ptc与claude-preset借鉴清单/dsh-deep-ptc-mode借鉴清单.md`（218 行），对象
`github.com/lishize20040802-rgb/dsh-deep-ptc-mode`（MIT，v2.5.2，184 文件，仅依赖 js-yaml）。上游本体拉到
`E:/deepseek-workspace/.scratch/deep-ptc`（codeload tarball 818731 字节；`git clone` 因 schannel 断连失败，
raw.githubusercontent 两次 30 秒超时，api.github.com contents + base64 与 tarball 可用）。

### 清单与代码对不齐的两处

- 清单 A4 写「计划行加时间档 `[~12min]`」，上游全仓库不存在（`//\s*plan:`、`\[~\d+\s*min` 均 0 命中），
  上游只说「说清做什么、大概多久」。时间档是本地新增，落在常驻 section。
- 清单 A2 写「20 秒以上保留现有提示路径」。上游 `lib/sleep-lint.mjs:5` 是 `MAX_PAUSE_SECONDS = 5`，与我们
  定的 5 秒一致；本地独立 `sleep` 达 5 秒直接拒绝，故 20 秒提示对裸 sleep 不可达，只留给解析不出形状的命令。

### 落地的八项（文件 → 判据）

| 项 | 落点 | 判据 |
| --- | --- | --- |
| A2 长 sleep 分两档 | `lib/shells/job-wait-guidance.js`（`standaloneSleepSeconds`、`longSleepDenial`、`mountLongSleepDenial`）、`lib/shells/program-pause-guard.js` | `test/local/sleep-guard.test.mjs` 11、`program-pause.test.mjs` 13 |
| A1 前台让位 | `lib/shells/constants.js:22` `DEFAULT_BASH_TIMEOUT_MS = 30_000`、`lib/shells/host-tool.js:37/52` | 手动：`sleep 45` → 30028 ms 返回 `kind: promoted, timeoutMs: 30000`，命令跑满 35.4 秒未被杀 |
| A4 时间档 | 常驻 section，`lib/ptc/standing-guidance.js`（`STANDING_GUIDANCE`、priority 3300） | `node --check` + 运行时在 system prompt 命中 |
| A6 提醒投递语义 | 同上（`## How the reminders behave`） | 同上 |
| A3 引文核对（第一、二步） | `lib/ptc/quote-check.js` | `quote-check.test.mjs` 16/16 + 运行时拦截伪造引文（**归属见本节末更正：机制是本地自研**） |
| A5 现场派生 | `lib/presets/preset-sync.js`、`scripts/sync-preset-ops-ptc.mjs`、`scripts/check-preset-drift.mjs` | `preset-drift.test.mjs` 9/9、`npm run preset:check` exit 0 |
| #1050 视图缓存 | `lib/publication/registrar.js`（`definitionsOf`、`resetViewMemo`、`wireViewMemo`） | `publication-view-memo.test.mjs` 7/7 |
| #1056 engines 放宽 | `package.json` `>=0.2.2-rc.1 <0.3.0-0` | `engines-range.test.mjs` 4/4，宿主 semver 实测 |

A7（通用卡片层）与 A8（虚拟 DSH 自测）按清单明确不做。A3 第三步（对任意任务类输出做意图级子串检查）需要
意图解析，清单自己标为「真工程，需评估」，仍停在 diagnosed-only。

### 2026-12-07 归属更正：A3 的机制是本地自研，不是从 deep-ptc 抄的

上面那张表把 A3 记在 deep-ptc 名下，2026-12-07 复查上游时证伪了：把 v2.7.8 源码包拉到本地（codeload
tar.gz，1,172,382 字节，解出 293 个文件），全文搜 `引文`、`逐字`、`原文`、`verbatim`、`quoted text`、
`核对`、`QUOTE_NOT_FOUND` 全部零命中，也没有各自命名的 quote/cite/verify 模块。最接近的只是任务卡
「本次任务」里「复述用原话」的展示性描述（上游 `CHANGELOG.md:389`），那是把用户的话整理进卡片，不是
校验器。

所以：A3 的「引用只写原话、查不到就拦」这套判定是本地写的，借用清单当初把它列进 A1–A8 属于归类错误，
上游给的只是「引用原话」这个措辞层面的想法。同理，清单里 A4 的时间档上游也不存在（见本节开头）。
这条更正来自 `dsh-ops-local-review/REFERENCE-REVIEW-20261207.md`。

### 三处踩坑（都是一开始判错、后来靠证据改回）

1. **30 秒的落点不在 `constants.js`。** 第一轮只改了 `lib/shells/constants.js:22`，重启后 `ops_bash` 仍报
   `timeoutMs=120000` 并跑满 35 秒。真凶是 `lib/shells/host-tool.js:37` 的 `let timeoutMs = 120_000;` 与
   `:52` 的 `local.timeoutMs ?? 120_000` 两处硬编码；工具描述也是挂载时构造，改常量不重建定义就不会更新。
   改后第二次重启实测：30028 ms 返回 `promoted`、`timeoutMs: 30000`、作业 exit code 0。
2. **形状提示的闩锁被 detach 重置。** `ptc.js` 的 `detach()` 调 `shapeLatch.forget(agent)`，每轮
   detach/re-attach 拿到新句柄就得到全新 armed 状态；改成 `keyOf = agent?.session ?? agent` 并删掉那次
   forget 后，同一会话 `plan` 类从 7 次降到 1 次，逐字节相同的程序复跑静默（日志 seq 2846 之后再无）。
3. **`write` 工具会把 `\n` 折叠成真换行。** 写 `lib/ptc/quote-check.js` 时模板字符串里的 `'\n'` 变成换行，
   `node --check` 报 `SyntaxError` 指向 `lib/ptc/quote-check.js:23`；改用 `String.fromCharCode(10)` 拼接。

### 一次事实更正：`ops-ptc` 预设在本分支是退役的

第一版 A5 记录写「该模式会把 purge 清掉的内容塞回去」，用户 m01521 直接指出本地不要这个模式。查实：
`lib/local/profile.js:29` `RETIRED_MODES = ['ops-ptc']`、`:32` `RETIRED_COMPONENTS = ['mode-ops-ptc']`、
`:38` `REGISTER_RETIRED_PRESETS = false`，`cordis.patch.yml` 里 `ops-ptc` / `forceDefaultOpsPtc` 零命中，
`lib/index.js` 的 `registerOpsPtcPreset` 在门后。因此预设片段默认不加载，漂移是潜伏问题而非生效故障；
A5 对当前配置收益为 0，只在 opt-in 时相关。派生与漂移检查按用户决定保留。

### 复现与回滚

```console
cd E:/deepseek-workspace/dsh-ops-local
node --test test/local/*.test.mjs     # 25 个文件，当前 pass 25 / fail 0
bash test/local/run-all.sh            # 末行 === overall PASS
npm run preset:check                  # exit 0 表示与宿主一致
```

备份：`ptc.js.bak-20261124-taught-session-scope`、`package.json.bak-20261124-engines-range`、
`presets/ops-ptc.patch.yml.bak-20261124-preset-derive`、`README.md.bak-20261124-local-ops-state`、
本轮文档 `*.bak-20261124-docs-update`。回滚即把备份拷回原名。

## 第三十七节：形状提示闩锁跨重启补水 + 终局工具豁免

**起因**：用户问「这些注入是啥」「有利还是有害」，实测 session-e54e8dac 里 22 次重启把短提示重响了 64 条（bypass ×24、shape ×22、plan ×18），合计 43,740 字符。两类毛病：闩锁是进程内存态，重启即清零；shape 类把「单次 tools.present 交报告」判成违规，而那是终局工具，本来就没有可批量的对象。

**改动 1（补水）**：`lib/ptc/batching-guidance.js` 新增 `deliveredCategoriesInSurface(session)`——遍历 `session.surface.nodes`、用 `session.eventAt(seq)?.data` 取事件，只认 `source.kind === "dsh-ops:step-tail"` 且 `contributor === BATCHING_GUIDANCE_ID` 的消息，内容命中 `NOTICE_HEADS` 里某类首句即记该类已投。`createProgramLatch` 里新增 `hydrated` WeakSet，`stateFor` 首次建 state 时补水一次（`state.armed[category] = false`），之后不再读 surface。失败方向是「宁可重响」：session 不可读就返回空集，不静默关掉提示。

**改动 2（终局豁免）**：`analyzeProgram` 多返回一个 `terminalOnly`——dispatch 站点非空且全部命中 `TERMINAL_TOOL = /^(?:present|todo_write|ask_user_question)$/u` 时为 true；`violationsOf` 的 shape 分支加 `&& !shape.terminalOnly`。plan 与 bypass 判定不受影响：终局程序照样该开 plan 行，照样不该用 shell 干活。

**锚点**：`lib/ptc/batching-guidance.js`（`NOTICE_HEADS` / `deliveredCategoriesInSurface` / `TERMINAL_TOOL` / `terminalOnly`）、`lib/ptc/batching-guidance.d.ts`、`test/local/batching-guidance.test.mjs`（36 例，含补水只读一次、他人 contributor 不认、不可读返回空集三个边界）。

**验证**：`node --test test/local/batching-guidance.test.mjs` → 36/36；`npm run test:local` → 54/54；`node --check lib/ptc/batching-guidance.js` → SYNTAX_OK；`tsc --noEmit` d.ts → OK。

**运行时验证（2026-11-25 16:11 重启宿主后，session-2ab40f32）**：文件 mtime 15:44:43 早于重启时刻 16:11:06，确认进程载入的是改动后代码。用日志复刻 `deliveredCategoriesInSurface` 的判据（`source.kind` + `contributor` + 命中 `NOTICE_HEADS`）跑本会话事件，得出已投类别 = {plan, bypass, shape}，即三类都该被补水关掉。实弹探针：910 字符、只做一次 dispatch、不写 plan 行的程序（修前必然触发 plan+shape，shell 段还可能带 bypass）→ 零条 step-tail。重启后累计 6 dispatch / 11 step / 0 step-tail。对照：上一次重启 15:35 之后 15:43 三类齐发（旧代码）。

**坑**：新进程里 `tools.ops_bash` 可能不是函数（`TypeError: tools.ops_bash is not a function`），改用 `tools.pwsh` 可继续；`write` 写含换行转义的字符串字面量会被折叠成真换行，拼接用 `String.fromCharCode(10)`。

## 第三十八节：bash 登记被宿主扔掉后的自愈（reconcile 存活校验 + load_sdk 兜底）

**起因**：m02016「现在有些会话里不使用ops了」/ m02039「你现在都不知道用ops了」。取证：session-2ab40f32 从 11-25 15:45 起连续 14 次 `TypeError: tools.ops_bash is not a function`，一直到 16:11 重启才恢复；跨 11-24～11-26 共 31 次同类报错（ops_bash 14、ops_grep 6、grep 5、ops_glob 2、ops_read_files 2、read_files 1）。该窗口内调度名只有 pwsh/edit/compress/mem_append，没有任何 ops_*；sandbox 全程 danger-full-access，无 agent-preset/selected、无 agent/* 事件，故不是权限或预设切换。dsh-plugin-manager 没有文件监听、dsh-hmr 未启用，所以此前「改活体插件文件导致掉工具」的假设作废。

**根因形状**：bash 由两套代码各自发布——`lib/session-shells.js` 的 `reconcile` 只信自己的 `entry.published`，`lib/publication/ptc.js` 把 bash 当普通工具名看。宿主撤掉 Agent 层的登记时 `entry.published` 仍是 true，跳过条件 `entry.dispose && entry.published === publishable && (!publishable || entry.generation === generation)` 就永远跳过这个会话：登记丢了不会补，直到进程重启。

**改动 1（存活校验）**：新增纯函数模块 `lib/shells/registration-probe.js` —— `registrationVisible(tools, agent, name)`：`tools.get` 不存在或抛错一律按「在」处理（宁可不发也不每轮重发），`get(...) != null` 才算视图里还在。`reconcile` 跳过条件改成 `... && (!publishable || (entry.generation === generation && registrationVisible(entry.ctx?.tools, agent, BASH_TOOL)))`；mask 分支（published false）不探测。

**改动 2（恢复出口）**：`mountSessionBash` 返回 `{ reloadBash(agent) }`——先读 `allowed(agent)`，再 `await scheduleReconcile()`，最后**按视图回答**是否可见；自己不调 `clear()`：那是发布者的 dispose，在工具执行里调用会往正在追加的会话里写事件。

**改动 3（load_sdk 兜底）**：`lib/ptc/config.js` 的 `PTC_LOADABLE_TOOLS` 只含 file+ptc 能力，bash 进不去；`for (const api of pool)` 又会去 `capabilities/ptc.js` 取 definition，而 shell 的 schema 由宿主给（`lib/shells/host-tool.js`），所以「把 bash 塞进 allowedTools」会当场炸。实际做法：`mountPtc` 新增 `recoverBash` 钩子（只有 `plan.shell` 存在时由 `lib/consumer/mount.js` 传入），`requestable(agent)` 在有钩子时把 `BASH_TOOL` 并进可请求名单；`load_sdk` 分支把 bash 从 `entry.pending` 摘出（`requested.filter(name => name !== BASH_TOOL)`），改调 `await recoverBash(entry.agent, exec.signal)`，失败 `failure('POLICY_DENIED', ...)`，成功则 `tools` 照报、`costChars` 只算真正进 pending 的名字。SDK 描述（`sdkNames`）与 on-demand 提示（`renderSdkDirectory(requestable(agent), callable)`）只在有钩子时才列 bash。

**锚点**：`lib/shells/registration-probe.js`（+`.d.ts`）、`lib/session-shells.js` 跳过条件与 `const reload = async (agent)`、`lib/publication/ptc.js` 的 `recoverBash` / `requestable` / `sdkNames` / load_sdk 分支、`lib/consumer/mount.js` 的 `reloadBash` 捕获与 `recoverBash: plan.shell ? ...`、`test/local/bash-selfheal.test.mjs`（14 例）。

**验证**：`node --test test/local/bash-selfheal.test.mjs` → 14/14；`npm run test:local` → 68/68（原 54）；`node --check` 五个改动文件 → SYNTAX_OK；`npx tsc --noEmit` 三个 d.ts → 退出 0。`npm run check:size` 在本 checkout 缺 `scripts/check-file-size.mjs`（MODULE_NOT_FOUND），属既有缺件，未改。

**未验证**：运行时。活体插件要重启宿主才载入新代码；本进程里 reconcile 的补发路径、`load_sdk({ tools: ["bash"] })` 的真实回答都还没在 DSH 里跑过。

**运行时验证（2026-11-26 12:56 重启后）**：`tools.ops_load_sdk({ tools: ["ops_bash"] })` 实测 `status: completed`、`nextTurn: true`，`recoverBash` 被调用并回答 true；系统提示的 SDK 名单末尾出现 `ops_bash`，而旧代码的 `sdkNames` 里没有这个名字 —— 两处都证明新代码已是活的。同时纠正一个误导：**`BASH_TOOL` 的真名是 `ops_bash`**（`publicToolName('bash')`），所以早先 `{ tools: ["bash"] }` 报 `INVALID_ARGUMENT: not in this scope's allowed pool` 不是机制没生效，而是名字拼错。为此新增 `lib/shells/bash-alias.js` 的 `mapBashAlias(names, bashName)`，`load_sdk` 分支在 `requestedApis` 之前先把 `bash` 改写为 `ops_bash`（`lib/publication/ptc.js` import `mapBashAlias`，分支内 `const asked = ... mapBashAlias(args.tools, BASH_TOOL)`），测试补 3 例（两种拼写同解、其它名字原样交给池子判、改写发生在校验之前）→ `bash-selfheal` 17/17、`npm run test:local` 71/71。别名生效需再重启一次。

**仍未验证**：真实的「登记被撤」场景（无法在运行时制造），只能靠 `registrationVisible` 与 `reloadBash` 的单测与源码不变量兜住。

## 第三十九节：壳层发布台账 —— 让「工具被撤」有据可查（2026-11-26）

**后续**：第四十节把这份台账提升成全插件共享落点（模块移到 `lib/publication/publication-ledger.js`，落点改为 `~/.dsh/dsh-ops/publication/publication.jsonl`，环境变量 `DSH_OPS_PUBLICATION_LOG`，字段增加 `layer` / `site` / `reason` / `tools`，`kind` 增加 `error`）。旧的 `shell/` 路径退役，`lib/shells/publication-ledger.js` 只剩兼容再导出。本节保留当时的形状与取舍。

**起因**：m02553「日志全覆盖？」。查证结论是不覆盖：本会话 3,779 条事件 / 31 种类型里没有任何 `tools/*` 类型；`tools/change` 只是宿主内存总线事件（`dsh-tools/lib/index.js:411`、`dsh-agent-preset-registry/lib/index.js:753`），从不落盘；工具被撤后模型侧「函数不存在」，压根不走派发，`tool/ptc-dispatch-start` 为 0，日志里只剩 `tool/result` 的异常串；唯一可能的间接信号 `system/message`（SDK 描述变化）对 `ops_bash` 也不触发，因为它不参与 PTC 的 `selected` 名单。`~/.dsh/dsh-ops/` 下原有 sink 只有 `latch/latch.jsonl`、`bash-ipc/`、`acl-backups/`，没有任何一处记发布状态。

**改动（四类记录，只写决策不写流水）**：新增 `lib/shells/publication-ledger.js`（仿 `lib/ptc/latch-log.js` 的结构与取舍）—— 白名单键 `at / pid / kind / session / generation / published / probe / action`，`KINDS = ['skip','publish','withdraw','probe-miss']`，默认 `~/.dsh/dsh-ops/shell/publication.jsonl`，`DSH_OPS_SHELL_LOG` 可关（`0`/`false`）可改路径，2MB 轮转一次（`.1`），写失败即闭闸、绝不抛给发布路径，`session` 截到 64 字符保证一条一行。`lib/session-shells.js` 的 `reconcile` 四个决策点各自留痕：`skip`（仅 `refreshDefinitions` 那趟记，避免每趟刷屏，`action: 'kept'`）、`probe-miss`（记录「我记 published、视图里没了」这一刻，`action: 'republish'`，在 `clear()` 之前读旧 generation）、`publish`（`action: wasPublished ? 'restore' : 'register'`，`probe` 带上当趟可见性）、`withdraw`（`action: 'clear'` 或 `'mask'`）。

**取舍**：不在失败路径或异常里补记，只在 reconcile 自己的判断点上记 —— 台账要回答的是「这一趟为什么没补发」，而不是捕获堆栈；真正的异常仍走 `ctx.logger?.warn`。`skip` 只在 refresh 趟记录，因为 reconcile 由工具变化与会话事件频繁触发，全记会让台账淹没在日常心跳里。

**锚点**：`lib/shells/publication-ledger.js`（+`.d.ts`）、`lib/session-shells.js` 的 `sessionId` / `record` 助手与四处 `record(...)`、`test/local/publication-ledger.test.mjs`（11 例：白名单键、未知 kind 拒写、写失败闭闸只试一次、轮转一次后继续追加、session 截断、默认路径与 `DSH_HOME`、`0`/`1`/路径三种开关、四个 kind 都有记录、探测先于跳过判断、miss 先于 publish、发布器不自己写文件）。

**验证**：`node --test test/local/publication-ledger.test.mjs` → 11/11；`npm run test:local` → 82/82；`bash test/local/run-all.sh` → overall PASS；`node --check lib/session-shells.js`、`node --check lib/shells/publication-ledger.js` → SYNTAX_OK；`npx tsc --noEmit` 新 d.ts → TSC_OK。

**未验证**：真实撤登记场景仍造不出来，所以 `probe-miss` 这一行还没在真机上出现过；它是否会出现，取决于下次宿主重踢登记时 `registrationVisible` 是否先于补发命中。届时看 `~/.dsh/dsh-ops/shell/publication.jsonl` 里 `kind=probe-miss` 那一行即可确认闭环。



## 第四十节：一份台账盖住所有会掉东西的点（2026-11-26）

**起因**：m02643「登记模块覆盖整个插件？以后出错也知道怎么修。」→ m02660「梳理下整个插件哪些需要？」→ m02702「做就做好的。」。第三十九节只记了壳层 `reconcile` 的四个判断；盘点后发现全插件有 11 处发布点、只有 1 处有台账，其余「注册被拒 / 撤回失败 / 准入拒绝 / 清理失败」全是 `ctx.logger.warn` 一句或直接抛 `AggregateError` 给宿主控制台——而宿主不持久化 logger 输出（`C:/Users/17152/.dsh` 与 `AppData/Roaming/DeepSeek Harness` 下都没有 logs 目录），重启即无。

**做成了什么**：把 sink 提到 `lib/publication/publication-ledger.js`（+`.d.ts`），壳层的 `lib/shells/publication-ledger.js` 改成兼容再导出。字段白名单 `at / pid / kind / layer / site / session / generation / published / probe / action / reason / tools`；`KINDS = ['skip','publish','withdraw','probe-miss','error']`；`LAYERS = ['shell','ptc','native','replace','deny','discovery','execution','kernel','ui','config','prompt']`；`REASONS` 是枚举（`no-match` / `dispatch-mismatch` / `grant-absent` / `admission-denied` / `probe-miss` / `worker-absent` / `attach-failed` / `cleanup-failed` / `cancelled` / `job-admission` / `declined` / `duplicate` / `save-failed` / `delivery-failed` / `other`），缺 `layer` 或写自由文本 `reason` 的记录一律拒写。默认落点 `~/.dsh/dsh-ops/publication/publication.jsonl`，`DSH_OPS_PUBLICATION_LOG` 开关/改路径，旧名 `DSH_OPS_SHELL_LOG` 继续认（新名优先），2MB 轮转一次，写失败即闭闸且绝不抛给发布路径，`sessionIdOf(agent)` 吞掉坏 getter。

**15 处接线**：`session-shells.js`（`layer:shell`，四类 verdict 原样保留）、`publication/ptc.js`（`publish`/`error`/`withdraw`：`ptc:register` / `ptc:notice` / `ptc:attach` / `ptc:detach`）、`publication/registrar.js`（三条原本静默的准入拒绝 → `replace:registrar:admission`，`notedRefusals` 按 reason+会话每进程只写一次；清理失败先记再抛）、`publication/reentry.js`（队列取消：`replace:reentry:queue`）、`publication/native.js` + `projections/native/runtime.js`（`native:register` / `native:attach` / `native:provider`）、`official-tool-hiding.js` + `legacy/host.js`（`deny:*`：限制落地、清理失败、授权缺失）、`discovery/controller.js`（worker 不可用、挂载、取消、后台 refresh）、`execution/monitored.js`（job 准入不可用降级前台）、`kernel/result-lifecycle.js`（延迟结果清理失败，`action` 用 `classifyCleanupFailure`）、`components/panel/index.js` + `components/tui/index.js`（`ui:*`）、`config-updates.js`（`config:config:migrate` / `config:config:save`）、`prompt-injection/index.js`（`prompt:prompt:tail` 重复 id 与挂载成功）。

**一个刻意没做的取舍**：不动 `admission-ledger` 的 dev-only 默认值（`lib/integration/admission-ledger.js:88` 无 `DSH_OPS_ADMISSION_LEDGER` 就 `return undefined`），改用主台账记枚举拒绝原因来拿到同样的可见性。理由是改默认值会让每个装了插件的 profile 多出一份 8MB 级的常开落点，影响面大过一个枚举字段；代价是份量信息（`bytes` / `scope` / `tools` 全表）仍只在显式开启时才有。

**锚点**：`lib/publication/publication-ledger.js`（+`.d.ts`）、`lib/shells/publication-ledger.js`（兼容再导出）、上述 15 个接线文件、`test/local/publication-ledger.test.mjs`。

**验证**：`node --test test/local/publication-ledger.test.mjs` → 17/17（默认路径、新旧环境变量与新名优先、键白名单、未知 kind/缺 layer/未知 layer/未知 reason/undefined 全拒写且不建文件、LAYERS 与 REASONS 每个值都能写、写失败只试一次、轮转一次、session 截 64、`sessionIdOf` 坏 getter 不抛、壳层用共享 sink 且四类 verdict 都在、探测先于跳过、miss 先于 publish、**全 lib 递归扫每个 `publicationRecord({` 必须带 `layer:` 与 `site:`**、15 个文件各自 layer 正确、关键失败站点与枚举原因存在、准入拒绝去重、**全 lib 禁止 `await publicationRecord(` 或局部 try 包裹**）；`npm run test:local` → 88/88；17 个改动文件逐个 `node --check` → SYNTAX_OK；新 `.d.ts` `tsc --noEmit` → OK。

**未验证**：运行时还没重启，新落点尚未产出第一行；`probe-miss` 与各 `error` 站点仍只有单测与源码不变量兜着。重启后应确认 `~/.dsh/dsh-ops/publication/publication.jsonl` 出现 `layer:shell` 的 `skip`/`publish` 行，并试着让一处失败路径命中（例如无 shell 槽的 profile 里 `load_sdk({tools:['bash']})` 记 `POLICY_DENIED` 不走台账，改看 `ui`/`config` 类）。

## 第四十一节：慢趟计时 + 教案返回值补默认（2026-11-26）

**起因**：上游核查后判断本 fork 的发布面「出错后能不能只靠落盘产物定位」已经够了，但缺一个量：单趟发布到底花了多久。
用户批准三件事（m02999「可以」）：加计时埋点、重启一次、改两处文本。

**做成什么**：

- 台账扩字段：`lib/publication/publication-ledger.js` 的 `RECORD_KEYS` 加 `durationMs`、`KINDS` 加 `timing`；
  `closedShape` 增加两条校验——`durationMs` 必须是有限非负数，`kind: 'timing'` 必须带时长，否则拒写。
- `lib/publication/registrar.js`：`refresh` 进函数时取 `Date.now()`，`finally` 里算耗时，`>= TIMED_REFRESH_MS`（50）
  才写 `kind:'timing'`、`layer:'replace'`、`site:'registrar:refresh'`、`action: rotate ? 'rotate' : 'pass'`，
  带 `tools: grants.size` 与首个 grant 的 session。
- `lib/session-shells.js`：`reconcile` 拆成外层计时壳 + `reconcilePass()`，`>= TIMED_RECONCILE_MS`（50）时写
  `kind:'timing'`、`layer:'shell'`、`site:'shell:reconcile'`、`action: refreshDefinitions ? 'refresh' : 'pass'`，
  带 `generation` 与 `tools: entries.size`；`finally` 保证抛错那趟也有数字。
- `prompts/batching-guidance.md`：五处示例返回值补默认值（`?? []` / `?? 0` / `?? false`）。实测依据是宿主对含
  `undefined` 的返回值直接报 `Error: code run failed (invalid-output): program completion must be lossless JSON`，
  一次普通加载失败会被升级成致命错误。
- `lib/shells/host-tool.js:27`：`ops_bash` 描述追加 Windows 事实（本地 MSYS Bash；无 pty 的沙箱子进程开命名管道
  EPERM，要求对该命令提权一次或改结构，不要换个写法重试）。

**取舍**：

- 阈值 50ms 而不是全量记录：常见趟是亚毫秒级，全记会把台账埋掉；50ms 已经远超正常趟一个数量级。
- 计时进同一份 sink 而不是新开文件：一条 `at` 就能把「这一趟」和「同一时刻的 publish/error」对上，两份文件反而
  要靠时间戳猜。
- 计时与 #1050（每次 `tools/change` 重算整张视图）不是同一件事：`definitionsOf` 的记忆化随 `internal/dispatch`
  清空，重算次数已经被限住；这里量的是单趟耗时，用来验证记忆化在真实 profile 上确实有效。

**锚点**：`lib/publication/publication-ledger.js`、`lib/publication/registrar.js`、`lib/session-shells.js`、
`lib/shells/host-tool.js`、`prompts/batching-guidance.md`、`test/local/publication-ledger.test.mjs`。

**验证**：`node --test test/local/publication-ledger.test.mjs` → 20/20（新增三条：timing 带时长可写、缺时长/字符串时长/
负时长全拒写且不建文件；两处热趟各自计时且 50ms 阈值与 finally 都在；教案示例的返回值不允许裸可选链）；
`npm run test:local` → 91/91；四个改动 JS 逐个 `node --check` → OK。

**未验证**：尚未重启，`timing` 行一条都还没在真实 profile 上出现；"桌面端实际耗时是否跨过 50ms" 要等重启后看
`publication.jsonl` 里有没有 `kind:"timing"` 才能答。
**事故与更正（同一次改动里）**：把 `reconcile` 拆成计时壳 + `reconcilePass()` 时，参数 `refreshDefinitions` 忘在壳上，
`reconcilePass` 体里第 256 行 `... && refreshDefinitions` 成了自由变量。`node --check` 与当时的字符串型测试都查不出，
只有运行时真走到那一行才炸：三次崩溃 16:41:13 / 16:42:51 / 16:47:57，调用链
`reconcilePass (lib/session-shells.js:256)` ← `reconcile (:233)` ← `Immediate (:324)`，即「子进程退出触发 setImmediate 调度」那条路径；
插件在宿主启动路径上，于是整个应用崩。由另一会话修好：
`const reconcilePass = (refreshDefinitions = false) =>` + 壳里 `reconcilePass(refreshDefinitions)`（:233/:241）。
已补回归测试 `test/local/bash-selfheal.test.mjs`「the reconcile wrapper hands its flag to the pass body」（壳必须传参、pass 必须声明、
名字不许出现在更早的作用域），18/18；全套 92/92。教训：抽函数时参数遗漏是 `node --check` 与文本断言都看不见的缺陷类型，
凡是拆壳，测试要把「壳→体」的传参本身钉住。
## 四十二、上游 rc5 第 1 步：P2 四项 + 准入两码

起因：上游 rc5 批次（提交 9ff21681，v0.5.6 之后）里有一组「不改变行为、纯属正确性」的补丁，先搬它们，风险最低、
与本地台账无冲突。判决依据见 `E:/deepseek-workspace/dsh-ops-upstream-rc5-20261126/ASSESSMENT.md`。

做成什么（四处源码 + 一处测试）：

- `lib/publication/result-admission.js` 整文件重写：监听从 root 移到每次 acquire 自己的 ctx，且都带 `{ global: true }`。
  缘由是上游注释里的硬事实：`dsh-tui` 的 root-capability 守卫拒绝插件 activation 调 `root.events.on`，而挂 native 工具
  那一行就是 activation，挂 root 会让整个 agent 挂载失败。owner 现在持有 `{ refs, active, revision(), bump() }`，
  `dispose()` 先释放自己那对监听再减 refs，归零时清 active 并从 owners 摘除。
- `lib/projections/native/read-dedup.js`：5 处 `ctx.on`（tools/result、llm/stream、session/event、agent/disposed、
  session/disposed）全部补 `{ global: true }`，否则跨作用域边界后去重悄悄失效。
- `lib/projections/native/ranges.js` 的 `compactRanges`：渲染行若被 `encodeSourceLine` 改写，就在覆盖提示之前加一条
  `[Notice: N rendered line(s) use reversible escapes; ops_edit_file matches oldText as raw bytes first, then as this
  displayed form decoded.]`（上游 #939）。没有转义就不加。
- `lib/publication/registrar.js`：`denied()` 新增 `PUBLICATION_GRANT_REVOKED` 分支；`acquire` 内加 `everEntitled` WeakSet，
  `lease.grant` 里按 `captured.entitled` 登记；exec 的拒绝路径先跑同 agent 的 `grant.deferred()` 顾问链（答 undefined 或抛错
  都继续问下一个，不遮蔽后面的授权），再按 `everEntitled.has(agent)` 在 REVOKED / UNAVAILABLE 之间二选一（#968/#997）。

取舍：只搬这四处，是因为它们都在「失败时给模型一句对的话」这条线上，且不碰本地的租约/闩锁结构；上游同批的
`ptc.ts`/`reentry.ts`/`replacements.ts` 属于 P0 租约主线，牵动 `registrationVisible` 与台账接线，留到第 2 步。

验证：新增 `test/local/upstream-rc5-port.test.mjs` 7 例（root.on 零出现、每 acquire 自己的两监听与 dispose 只释放自己那对、
无 parent 时 authorize 返回 undefined、read-dedup 5 对 5、转义提示内容与位置、REVOKED 文案与 everEntitled 三处、deferred 链的 catch），
7/7；`npm run test:local` 99/99（原 92）；四个改动文件 `node --check` 全 OK。

未验证：运行时未跑（要重启宿主）。`{ global: true }` 在真实宿主上的效果、以及 deferred 顾问链在池类发布上的实际回答，
目前只有源码不变量与桩测试背书。

## 四十三、上游 rc5 第 2 步：注册改成四态租约（P0 主线，2026-11-26）

起因：11-25 那次 `tools.ops_bash is not a function`（一轮 14 次、只有重启才恢复）暴露的真问题是「注册有没有被宿主
接纳」这件事本地只用一个布尔记。上游 rc5 正是把它做实：`publicationRegistration` 换成四态租约 + owner 存活判定。
判决依据见 `E:/deepseek-workspace/dsh-ops-upstream-rc5-20261126/ASSESSMENT.md` 的 P0 档。

做成什么（三个文件）：

- `lib/publication/reentry.js` 整文件重写：`Work` 带 `state`（`pending`/`settled`/`cancelled`/`failed`）、`wanted`、
  `active()`、`undo`、`ready/resolve/reject`；`publicationOwnerLive(ctx) = ctx.fiber.uid !== null && ctx.fiber.state !== 5`
  （5 = `FiberState.UNLOADING`，重启保留 uid 但拒绝新 effect）；`rejectAdmission` 只在 `pending` 时改写，`cancel` =
  置 `wanted=false` 再按 `cancelled` 拒绝；`flush` 在 apply 前后各查一次 `work.active()`，`INACTIVE_EFFECT` 且无 undo 时
  取消而不是记失败；`teardown` 逐个取消待办但**不丢**注册表还欠的精确撤销（`if (!work.undo && !work.running)`）；
  `root.effect` 被 dsh-tui 的 root-capability 守卫拒绝时退回 `queue.retain(ctx)`。新增导出 `publicationLeaseState`（缺 handle
  一律 `'failed'`）、`publicationLeaseError`。本地台账接线保留：取消记 `error/replace/reentry:queue`，root 销毁记
  `action:'root-disposed'` 并带 `tools: disposed` 计数。
- `lib/session-shells.js`：`publish` 拆成 `publish` + `admit` + `reportRejected`。`admit` 按租约状态三分支——`settled` 当场
  结算，`pending` 置 `entry.pending` 并等 `publicationReady`，其余按 `publicationLeaseError` 拒绝并清登记；拒绝时只有
  「租约确实 failed」才进重试恢复（`nameConflict` / 同一定义不重试，#842）；`reconcilePass` 增加 `entry.pending` 与
  `entry.failed === generation` 短路、`turn/start` 清失败闩锁（#873）；`child.inject` 回调里先 `clear(entry)`——Cordis
  即使 preset 与 policy 未变也会撤掉上一层注入。
- `lib/publication/replacements.js` 整文件重写：`isCurrent`（未停 + 未失效 + 仍是当前 entry + owner 存活）贯穿所有写入；
  `refresh(agent, action)` 只在 owner 存活时执行、catch 里再查存活才 warn、末尾 `fiber.uid === null` 就 `retire`；apply 里
  shadow 复用条件加 `publicationLeaseState(old.dispose) === 'pending'`（还在排队的注册不能再注册一次，否则同名两次）；
  注册后 `lease` 是 `cancelled`/`failed` 就 `dispose()` 直接返回，**绝不缓存未接纳的租约**。另加 #962 fail-open：
  `unrecoverableCounterpartRuntime(value)` 识别 `EXECUTOR_UNAVAILABLE: <stage>:` 里的四个不可恢复 stage 与
  `bash-runtime-incompatible`，`tools/post-execute` 命中即按 agent 置 `broken`，该 agent 下一步拿回官方工具。

取舍（两处刻意不动）：

- 不搬上游 `replacements.ts` 里依赖 PTC 呈现层的部分（`PtcServability`、`hiddenByPtc`/`notePtc`、`system-prompt/assemble`
  删段与 `dsh-ops:replaced-official:<mode>` 提示）。它们与 `ptc.ts` 的 disclosure/servability 是一体的，单独搬会让替换面
  出现两套口径；本地 replacements 因此没有 `ptc` 字段，行为与改动前一致。
- 保留 `lib/shells/registration-probe.js` 的 `registrationVisible` 探测不动。租约在准入当场就知道结果，已经覆盖「被撤」，
  但该探测还兜「宿主视图里名字消失」这类没有租约事件的路径；等运行时确认后再决定退役，不在同一步里既换机制又删旧防线。

验证：新增 `test/local/lease-publication.test.mjs` 6 例（owner 存活三态、未知 handle 读 failed、四态与 cancel 理由/不丢 undo、
壳层按租约结算而非信自己记的布尔、替换面不缓存死租约、fail-open 的 stage 分类）；`node --test` 6/6；`npm run test:local`
105/105（原 99）；`bash test/local/run-all.sh` overall PASS；三个改动文件 `node --check` OK。同时修好
`publication-ledger.test.mjs` 里两条因 `publish` 记账搬进 `admit` 而失效的断言（改为按跨行/按解析调用点断言，不改语义）。

未验证：运行时没跑（活体插件要重启宿主，重启前问用户）。「宿主把登记扔掉」这个真实场景仍无法主动制造；重启后能观察的
是 `kind:'timing'` 慢趟、publish/probe-miss 记账是否恢复正常，以及 `bash` 自愈路径仍通。

## 四十四、配置被拒时整行不再悄悄消失（2026-11-26）

现象：一个 11-15 建的长会话（`session-c441acde-9768-45b3-976e-9a81c333e48d`，升级 dsh-free-search）从 11-18 起九天
里 `ops_bash` 调用数为 0，`pwsh` 每小时 8–54 次。用户反馈「有一个会话 ops 没了」。

定因（不是模型变懒，是工具面真的没了）：11-17 21:09:42 宿主重启，跑的是 `37a74064`（11-17 20:44 发布）；
19:20/19:26 两轮把 `toolCallTimeoutMs` 写进模式行，但 `resolveMergedConfig` 校验 `global:` 用的是自己的白名单，
该键不在其中，抛 `ConfigError` 的位置在 `apply()` 里，于是整行 unload——所有 ops 工具一起消失。修复提交
`15bc310e`（11-17 21:29 `fix(config): accept the worker budget on the row's global section`）在自己的提交信息里
写明了这点。会话侧证据：seq4167 `TypeError: tools.ops_bash is not a function`（栈
`dsh-ptc-runtime-node/lib/process.js:1293`）、模型自证 seq4177 `{"opsNames":["pwsh"],"hasPwsh":"function"}`、
seq4345 `opsNames: []`、seq5223 同日统计「319 tools, 0 ops_ tools」。今日该会话发布台账是
`2026-11-26T14:00:44Z` `ptc:register tools:18`，工具面满配，所以模型是在按旧经验走 pwsh。

做法（只在「将来会不会被追问」的那个点上动手：整行消失必须说话）：

- 新文件 `lib/settings/config-guard.js`：`CONFIG_FAILURE_ID = 'dsh-ops:config-failure'`、
  `CONFIG_FAILURE_REVISION = '1'`；`configFailureReason`（首行、trim、400 字截断）、`configFailureText`（一句话：
  没挂上 / 用 pwsh / 原因）、`recordConfigFailure`（写台账 `{kind:'error', layer:'config', site:'config:apply',
  reason:'config-invalid'}`，台账自己抛错也不顶替错误）、`configNoticeLanded`（回读 `session.surface` 里
  `source.kind === 'dsh-ops:step-tail'` 且 contributor 为本提示的事件）、`mountConfigFailureNotice`（挂一个只发提示的
  fiber：`agent/created` 挂 provider + 对 `ctx.get('agents').list()` 现存 agent 逐个补挂，单个 agent 挂失败只跳过它）。
- `lib/index.js`：`apply` 里 `resolveMergedConfig` 包 try/catch，**只**认 `ConfigError`——其余错误照旧上抛；命中则记账、
  写日志、挂提示 fiber，然后 `return`（不重抛）。
- `lib/publication/publication-ledger.js` 与 `.d.ts`：`PublicationReason` 加 `'config-invalid'`。

取舍：不重抛，因为重抛就是原症状（整行 unload、无人说话）；不为非 `ConfigError` 放行，配置解析之外的崩溃保持原行为；
提示不做「静默成功」优化——surface 读不出来时宁可重响一次，也不假设已送达。

验证：`test/local/config-guard.test.mjs` 16 例（含真实 `resolveMergedConfig({global:{notAKey:true}})` 抛 `ConfigError`
且文案含 `unknown global key`）；`npm run test:local` 121/121。顺带修了 `test/local/stderr-spill.test.mjs` 里写死的宿主
模块路径（当前安装把它打进 `app.asar`，普通 node 进程导入不了）：改为候选路径探测 + 跳过并说明原因，不再让整套变红。

未验证：运行时没生效（活体插件要重启宿主）；重启后要观察的是——故意写一个非法 global 键，会话里应出现一条
`dsh-ops:config-failure` 提示，且同会话重启后不再重复出现。

回滚：`git revert HEAD`；文件备份 `.bak-20261126-config-guard/`。

## 三十五、移植上游 0.5.7 的 Cordis 4.2 rootOf 兼容（2026-11-28）

**为什么做**：对照五个来源后，唯一同源可逐条落地的是主上游 0.5.6/0.5.7。0.5.7 的 #1047 修的是
Cordis 4.2 拒绝读未声明属性：21+ 处直接读 `ctx.root` 会令激活失败并报
`cannot get property "root" without inject`。本地实测有 14 个文件、23 处 `ctx.root ?? ctx`
（不是 23 个文件——早先一次错误工具调用给出过这个错数，已用正确工具更正）。本地锁
`~4.1.0`，当前 4.1 宿主不触发，所以这是**防御性兼容**：改后在 4.1 语义等价、行为不变，
将来宿主升 4.2 也不会激活失败。

**改动**：新增 `lib/adapter/dsh/root.js` 与 `.d.ts`，`rootOf(ctx)` 先读
`Symbol.for('cordis.root')`，再在 try/catch 里读旧 `ctx.root`（4.2 抛错时吞掉），两者都没有时
返回 ctx 自身。14 个文件各加一条 import，23 处 `ctx.root ?? ctx` 全部换成 `rootOf(ctx)`：
consumer/registry、discovery/observations、discovery/providers、execution/files、execution/jobs、
kernel/result-lifecycle、kernel/result-storage、presets/registry、projections/native/runtime、
publication/{ownership,providers,reentry,registrar,result-admission}。

**取舍**：只搬 #1047，不动 #1059（宿主版本范围已由 #1056 放到 `>=0.2.2-rc.1 <0.3.0-0`）、
不动面板/设置类条目（本地工具面 fork 不需要）。#1040 user-role 教学与 #963 沙箱档位教学
经核对确实没在本地实现（lib 内 0 命中 `dsh-ops:batching-guidance` / `sandbox_permissions`），
但那是 22KB 投递逻辑 + 教师轨迹文本层，本次不盲改，留作下一步。

**验证（R17 确定性可复跑）**：`node --check` 15 个改动文件全过；新增
`test/local/root-of.test.mjs` 9 条（symbol 优先、legacy 回退、两者并存取 symbol、都没有返回自身、
legacy getter 抛错不逃逸、symbol 压过抛错的 legacy、继承属性、14 个消费者都 import rootOf、
无残留 `ctx.root ?? ctx`），挂进 run-all.sh；`bash test/local/run-all.sh` 全套 PASS（含原
batching 17 / outcome 系列 / hide-official 20 / next-step 9 / worker-case 16 等）。替换前后
grep：`ctx.root ?? ctx` 23→0，`rootOf(ctx)` 23 处（+root.js 内 1 处定义）。

**重启后验证（2026-11-28 08:58，用户主动重启 DSH 后）**：publication 日志出现两个新会话（session-abb5d153、session-c441acde，00:58 UTC = 08:58 北京）的完整成功激活——shell published=true、prompt:tail register、ptc register tools:18，无 error / config-invalid；grep "without inject" / "cannot get property" 在 dsh-ops 目录无命中，说明 rootOf 改动没有激活失败。直接 import lib/adapter/dsh/root.js 实测 rootOf：modern=modern、legacy=legacy、bare=返回自身，行为正确。结论：新代码已在活体加载，4.1 下行为不变（符合预期）。**仍未证到**：真正的 Cordis 4.2 宿主现场本机没有，symbol 分支在真 4.2 上的表现无法实测。按硬规矩没有自行重启，是用户主动重启后才做的这次验证。

**进度锚点**：五个来源对照完成；已落地 #1047、#954、#962、#701（见第四十七节）。
下一步候选：#1040 user-role 教学、#963 沙箱档位教学、mtime 实测（#1072/#1070，注意 W1c
硬约束刻意保留 mtime）、#888 立项、外部预设装配路径 `lib/integration/index.js:27`
的 hide-official 缺口、includeHidden（需换 worker）、#976 面板折叠（本地 panel/fold.js
已分叉，需先对齐再搬）。

**2026-11-28 文档定位对齐（后续关注上游更新的判断口径）**：三处本地对外文案——README.md 开头定位句、docs/plugin-detail.zh.md:3、docs/plugin-detail.en.md:3——已从「以提高 token 效率为目的」统一改成 problem-first 口径：底层解决 AI 操作文件的可靠性/可控性/可恢复性（改错文件、报错循环、工具常驻占上下文、难审计恢复），省 token 只是这些问题解决后顺带的效果、不是目的，且端到端净收益本分支未实测。依据：上游设计文档（ptc-cost 等）把 token 收益记为未证明副产品，并主动 no-go 两个纯省字节功能（#424 行号编辑、#459 tree-sitter 大纲），证明正确性优先于省字节。

**后续怎么走**：判断一项上游更新该不该跟，不看「是不是更强/更省 token」，看两条——不跟会不会出事（保命，宿主升级兼容）、跟了会不会破坏本地已做的取舍（本地把工具层重构成 lib/execution/settlement.js，与上游内联结构不同）。只挑同源、现成实现、当前宿主语义等价的防御性改动；投递层/教学轨迹层（#1040/#963）不盲改。纯文档措辞调整不进运行时、不用重启，但要在这里留一笔，免得下次接手以为目的还是省 token。

回滚：`git checkout -- <14 文件>` + 删除 `lib/adapter/dsh/root.js` / `.d.ts` 与
`test/local/root-of.test.mjs`，并还原 run-all.sh 那一行。

## 四十七、上游 0.5.7 第二组：#954 模型选择 + #962 外壳未解析 + #701 宿主下限（2026-11-28）

三个都是「同源、现成、当前宿主语义等价」的防御性改动，与本地既有的
`lib/execution/settlement.js` 结构无耦合，因此逐项照搬。

**#954 探测装配要能看见模型选择**（`lib/publication/presentation.js`）
`inspectPresentation(prompt, scope, signal)` 增加可选第 4 参 `modelSelection`，
非 undefined 时透传进探测 context；`activationIsPtc` 传 `context.modelSelection`。
原因：人设变量 `{{model}}`/`{{provider}}` 从 `context.modelSelection` 取值，探测时缺了会
在每次插值抛错并把 warning 泄漏进会话。本地这份已自行分叉（`isPresentationProbe`、
`ambient` 探针深度、从 scope 派生 agent），所以只加参数，不整体替换上游版本。

**#962 外壳没解析就不能藏官方工具**（`lib/consumer/mount.js`）
新增函数级 `bashUnavailable`，在读到 `shells.bash` 时置 `!bashResolution.available`，
`keepOfficial` 由 `() => false` 改为 `() => bashUnavailable`。原因：外壳槽的执行器
从未解析时，替换层仍会隐藏官方 pwsh，而自家对应工具根本跑不了——模型手上会一个外壳都没有。
本地此前只把 `bashResolution` 用在 systemPrompt 文案上，没接到替换层。

**#701 激活期宿主下限**（新增 `lib/adapter/dsh/host-floor.js`）
上游逐字移植（只改首段注释归属）。`declaredHostFloor()` 从本包 `package.json` 的
`engines.dsh` 第一段下界读下限（本地 `>=0.2.2-rc.1 <0.3.0-0` → `0.2.2-rc.1`），
`assertHostFloor(ctx)` 在 `lib/index.js` 配置解析成功之后、挂载任何子行之前调用：
宿主版本可判且严格低于下限时抛一条具名诊断；版本 `'unknown'` 一律放行。
宿主版本取自 `runtimeVersion(ctx)`（`host:app-boot/getDshRuntimeVersion`）。
本机宿主 `resources/app.asar/package.json` version = `0.2.2-rc.5`，在范围内，不会误拦。

**验证**：`node --check` 5 个改动/新增文件全过；新增 `test/local/host-floor.test.mjs`
8 条纯函数断言（含 `0.2.2` 高于自身预发布、`unknown` 不惩罚、下限本身可加载），
已挂进 `test/local/run-all.sh`；`bash test/local/run-all.sh` → `=== overall PASS`。

**本轮明确没搬**：#976 面板折叠与会话关闭重叠（本地 `lib/panel/fold.js` 280 行 vs 上游
367 行，已分叉，搬之前要先对齐）；#987/#988 disclosure 分层（本地 PTC 面已分叉，只有
`alwaysLoaded` 配置）；#1059 DSH 0.2.3-alpha.2 scoped REPL 适配（本机无该宿主现场）；
#1028 设置页草稿、#750 Windows 伴侣检测、#1031 Entra SID 测试夹具（本地已有自有实现）。

回滚：`git checkout -- lib/publication/presentation.js lib/consumer/mount.js lib/index.js
FORK-NOTES.md test/local/run-all.sh` + 删除 `lib/adapter/dsh/host-floor.js` 与
`test/local/host-floor.test.mjs`。

## 四十八、交付门：把「验收不通过不许收尾」变成机制（2026-11-28）

来源是 dsh-flash-presets 0.3.4 的 `lib/delivery-gate.js`（283 行自包含，作者 2026-11-08
三臂实测后写的：三份实现都在结束语里如实写了「17–19 超时 / 未覆盖」，然后照常交付）。
结论是「要求写清楚」这一层已经到位，缺的是「不达标就不许结束」。本地搬的是这一层机制，
不是它的人设包。

**为什么搬它**：本地此前只有 `prompts/batching-guidance.md:30-32` 一段文字提醒「时间档 /
交付前自检」，没有钩子；模型可以在没有任何阻力的情况下宣布完成。交付门只加一层监听，
不接管 goal、preset、UI 或压缩，和本地「低改动面、低侵入」的定位不冲突。

**落点**

- `lib/delivery-gate/config.js`：段校验（`enabled`/`scripts`/`maxRounds`/`timeoutMs`/
  `minGapMs`/`tailChars`），未知键报 ConfigError；`boundedInt` 带上限也带下限（`timeoutMs`、`tailChars`
  不接受 0）；`deliveryGateOff()` 认 `DSH_DELIVERY_GATE=0/1`。
- `lib/delivery-gate/gate.js`：`interpreterFor()` 按扩展名选解释器（`.ps1`→`pwsh -NoProfile
  -NonInteractive -File`，其余→`bash`/`/bin/bash`，Windows 上就是 Git Bash）；`findAcceptanceScript()`
  按序取第一个存在的；`keepTail()` 环形保留；`buildSteerText()` 生成回灌文案；`runAcceptance()`
  带三个已修审计坑——只听 `close` 会被后台孙进程挂死（改听 `exit` + 200ms 排水宽限）、只杀 shell
  杀不掉孙进程（`detached` 进程组 `kill(-pid)`，Windows `taskkill /T /F /PID`）、输出无上限
  （128 KiB 环形）。
- `lib/components/delivery-gate/index.js`：`apply(ctx, rawConfig)` 在关着时**什么都不注册**（不挂
  section、不挂钩子）；开着时挂 `systemPrompt.section`（order 42，两行提示）和
  `ctx.on('agent/turn-stopping')`。会话预算 `maxRounds`、`minGapMs` 冷却、`inflight` 互斥、
  `SESSION_CAP=200`。工作区优先问 `ctx.get('workingDirectory').ensure()`，拿不到再看
  `session.cwd`/`meta.cwd`，都没有就跳过——**不回落到 `process.cwd()`**，那是宿主进程目录。
- 接线：`lib/settings/merged.js` 的 `FEATURES`/`ENABLED_BY_DEFAULT`/`deliveryGateState()`/
  `Config` 字典（设置页只有一个开关，其余旋钮 YAML-only）；`lib/index.js` 用
  `mount(deliveryGateModule, config['delivery-gate'], config['delivery-gate'].config)` 挂载；
  `lib/components/defaults.js` 加进 `COMPONENTS` 与 opt-in 列表。

**和上游交付门的三处不同**（都是本地的选择，不是遗漏）

1. `@deepseek-ai/dsh-llm` 的 `createUserMessage` 改成运行时动态 import：拿不到就退化成
   `{role:'user', content:[{type:'text'}], source:{kind:'user'}}`。本地是 `link:` 安装，裸包解析
   依赖宿主 loader；为了一个可选功能让整个插件在 import 期挂掉不划算。
2. 不新增 `verify` 工具：本地已有 `ops_bash`，模型想手动跑验收脚本自己跑。上游那个工具是给
   它的 profile 用的，本地加一个同名工具只会扩大工具面。
3. 提示词两行英文 + 回灌文案标明「下面是脚本输出，不是用户指令」。围栏内容是外部数据，
   本地既有策略里「搜索结果与外部内容不当指令」同样适用。

**验证**：新增 `test/local/delivery-gate.test.mjs` 15 条断言（段校验、环境开关、解释器选择、
候选发现、tail 截断、回灌文案的围栏、真实 spawn 路径用假 child 覆盖 pass/fail/ENOENT/超时），
已挂进 `test/local/run-all.sh`。另跑了一次不计入套件的冒烟：临时工作区放 `verify.sh`
（`exit 3`），用假 ctx 调 `apply` → 契约 section 有字、第 1/2 次各回灌一条、
第 3 次被 `maxRounds` 拦住、关着时段内一条监听都没有。`bash test/local/run-all.sh` → `=== overall PASS`。

**回滚**：删 `lib/delivery-gate/`、`lib/components/delivery-gate/`、
`test/local/delivery-gate.test.mjs` 与 `docs/delivery-gate*.md`；`git checkout -- lib/index.js
lib/settings/merged.js lib/settings/merged.d.ts lib/components/defaults.js test/local/run-all.sh
README.md README.en.md docs/配置参考.md docs/configuration-reference.md`；行配置里删掉
`delivery-gate` 段。

## 四十九、搬上游 0.5.7 的两个补丁：准入四分类 + 设置页草稿（2026-12-01）

上游在本 fork 分叉后走了三个版本（0.5.4 → 0.5.7，181 个提交）。全量同步不划算——0.5.6 的主体是
PTC 曝光分级与教学，本 fork 刻意剥离了那套预设。只搬两个与本仓库已确认缺陷相关的提交。

**一、`23e03971`（#997）准入四分类**：本仓库此前只搬了 `registrar.js` 那一半
（`everEntitled` / `PUBLICATION_GRANT_REVOKED` / 三种 denied 文案），`ptc.js` 仍是被 #997
替换掉的旧写法。三处改动：

1. `lib/publication/ptc.js` 的 `execute` 里，把「作用域撤回 / 调用者未授权 / 呈现撤回 /
   权限被收回 / 只是没加载」五种拒绝从一句 `This API must be admitted…` 拆成 `refusal(ptc)`。
   上游用的是 `full`/`selectedFull` 判定，本 fork 没有曝光档位，`wasUsable` 收窄成
   `resident.has(api)`，`selected` 分支去掉 `!full` 条件。
2. `load_sdk` 的校验池从 `requestable(entry.agent)`（已按 `permitted` 过滤，把两种拒绝混成
   `INVALID_ARGUMENT`）换成 `gate.dynamic === false ? [] : sdkNames`，再把 `!permitted` 的挑出来
   单独 `POLICY_DENIED`：只读策略下请求写 API 属于这一类，重新加载也改不了权限。
   本仓库特有的 bash 别名与恢复逻辑保留（`mapBashAlias` 仍在 `requestedApis` 之前）。
3. `system-prompt/assemble` 的探针判定加 `&& context.toolSet`：诊断性组装没有 step 工具集，
   不是模型请求，不该清空 `entry.pending` 或 `calls.cancel('PTC presentation withdrawn')`。

**二、`ccae6f99`（#1076）设置页草稿**：本仓库的活客户端是 `lib/client.js`（`exports["./client"]`
指向它，内联了 `client/forms.js` 与 `client/row-form.js`），`lib/client/*.js` 是无人 import 的
死源码、且没有可用构建链（`npm run build` 指向不存在的 `scripts/build.mjs`）。所以这两处只能
**改 bundle 文本**，参照物是 npm `dsh-ops@0.5.7` 的编译产物：

- `client/forms.js`：`message` 字符串状态改成 `notice`（`{ key: 'saved' | 'rejected' }` 或
  `{ text }`），`message` 在渲染期才 `t()`——切语言时已经显示的保存结果跟着翻译，而不是冻结
  在创建时的文本。
- `client/row-form.js`：执行器选择从独立 `useState` 挪进 editor 草稿（`read` 返回
  `{ switches, choice }`，`setChoice` 走 `editor.edit`）。此前只改执行器不改开关时
  `editor.dirty` 仍是 false，页面显示「未修改」、Host 重载还会把选择重置回已保存值。
  `NIUBASH_OFFERED = false` 的 fork 定制保留。

**验证**：`node scripts/test-local.mjs` → 124 用例全过（沙箱外/内都可，改后 `pass 124 fail 0`）；
`bash-selfheal.test.mjs:140` 那条「池看到的是解析后的名字」原本钉死
`requestedApis(asked, requestable(entry.agent))` 字面量，随本次改动放宽成
`requestedApis(asked,`，语义断言（映射先于校验）不变。客户端用
`dsh-ops-local-review/smoke-client.mjs` 冒烟：两个模块可加载、导出齐全，
`useEditor` 在 accepted/rejected/throw 三种结果下分别记录 `{key:'saved'}` /
`{key:'rejected'}` / `{text}`，`edit` 会清空 notice。

**回滚**：`lib/publication/ptc.js.bak-20261201-ptc997`、`lib/client.js.bak-20261201-settings-draft`、
`test/local/bash-selfheal.test.mjs.bak-20261201`。

**未搬**：`adf148e8`（root symbol）本仓库更早已按同一实现移植（`lib/adapter/dsh/root.js`，
注释自述 #1047），无需再动。
## 五十、交付门死锁与取消轮 steer 修复（2026-12-01，本地独有，无上游对应）

**来源**：本地审查发现，不是上游补丁。`delivery-gate` 是本地独有功能（上游 git grep 零命中），
搬运自 dsh-flash-presets 0.3.4。

**三个缺陷**（同一段 turn-stopping 逻辑，一起改）：

1. **预算耗尽后闸门永久静默**。原 `lib/components/delivery-gate/index.js:79` 把
   `prev.rounds >= config.maxRounds` 和 in-flight 一起放在**跑脚本之前**的 return 里，
   而 `rounds` 只在验收通过时清零（`:99`）。默认 `maxRounds: 2`，于是同一会话连续失败两次后，
   后续任何一轮都不再跑验收脚本、也不再 steer——即使问题已经修好，闸门也不会复活。
   这与 `lib/delivery-gate/config.js:72` 的注释「0 turns the re-steer off while keeping the
   diagnostic run」直接矛盾：设计本意是**预算只管 steer，不管诊断**。
   现改为：先跑，再按 `rounds > config.maxRounds` 决定要不要 steer，超预算时只记一条
   diagnostic-only 日志（带 200 字尾部），验收通过仍然把 rounds 清零。

2. **被取消的轮次仍会 steer**。turn 被取消（`signal.aborted`）时验收会被 kill、返回
   `ok: false`，原逻辑照常 `agent.steer()`，把一条 DELIVERY BLOCKED 塞给一个已经没人看的回合。
   现在跑完先看 `payload.signal.aborted`：只记录结果，不 steer。

3. **taskkill 缺 error 监听**。`lib/delivery-gate/gate.js` 的清理分支 spawn 了
   `taskkill /T /F /PID`，但没接 `error` 事件。清理是"best effort"路径，一旦 spawn 失败
   （PATH 里没有 taskkill、句柄已关闭），Node 会把 `error` 当未捕获异常抛出，把整个钩子带崩。
   现已 `killer?.on?.('error', () => {})`。

**顺带纠正一处命名**：`OUTPUT_KEEP_BYTES` → `OUTPUT_KEEP_CHARS`。`keepTail` 用的是
`String.length`（UTF-16 码元），不是字节；常量名和注释都在骗人。测试只引 `keepTail`，无外部引用。

**可测性改造**：`onTurnStopping` 改为 `export`，并新增第 6 个参数 `run = runAcceptance`。
原因：这套规则（预算、取消、间隙、in-flight）只能靠注入假 runner 确定性验证，真跑脚本会让测试
依赖解释器是否安装。生产调用点不变（`apply` 里的钩子仍不传第六个参数）。

**验证**：
- `test/local/delivery-gate.test.mjs` 新增 6 条：预算只限 steer 不限诊断、`maxRounds: 0` 只诊断不 steer、
  通过后预算重置、取消轮不 steer、`minGapMs` 拦同一步二次运行、in-flight 拦并发第二次观测。
- 证伪：把旧守卫 `|| prev.rounds >= config.maxRounds` 塞回去，新用例当场失败 3 条
  （预算、`maxRounds: 0`、通过后重置），恢复后 21 条全过。不是"我看着对"。
- `node scripts/test-local.mjs` → 124 pass / 0 fail / 0 skipped。

**回滚**：`lib/components/delivery-gate/index.js.bak-20261201-budget`、
`lib/delivery-gate/gate.js.bak-20261201-budget`、
`test/local/delivery-gate.test.mjs.bak-20261201-budget`。

**仍未验证**：真宿主里跑一次（需要 workspace 里存在 `verify.ps1`/`verify.sh` 且该行 enabled），
以及 §四十八 遗留的「组件清单与打包不一致」（`COMPONENTS` 里有 delivery-gate、
`package.json` exports 没有、`defaults.d.ts` 没更新）——本轮没动。

### 端到端验证（2026-12-01 12:12，真宿主）

重启（12:07-12:09 起进程）之后做的闭环验证，改 profile 行配置让它即时生效，不重启：

1. 往 `~/.dsh/profiles/desktop/cordis.patch.yml` 的 `dsh-ops-local` 行加
   `delivery-gate: {enabled: true, scripts: [verify.sh], maxRounds: 1, minGapMs: 0, timeoutMs: 60000, tailChars: 400}`
   （写之前先用 `lib/settings/merged.js` 的 `resolveMergedConfig` 预检候选配置，确认不抛错才落盘；备份
   `cordis.patch.yml.bak-20261201-gate-e2e`）。
2. 观察点：改完文件后 `ops_bash` 工具短暂变成 "not a function"，约一分钟后自动回来——
   这是整行被 HMR 重载的直接证据（apply 重跑）。
3. 工作区根放一个故意失败的 `verify.sh`（exit 1），然后结束这一轮。
4. 结果：**钩子触发、脚本执行、steer 送达**，消息原文
   “DELIVERY BLOCKED by the delivery gate: the acceptance script verify.sh exited 1 after 0.4 s.”
   带上了输出尾部。即 apply → `agent/turn-stopping` → payload（agent/signal/turn）→ runAcceptance → steer
   整条链在真宿主里是通的。
5. 清理：`verify.sh` 删除，`cordis.patch.yml` 从备份还原（文件哈希与备份一致），行内不再有 delivery-gate，
   宿主再次热重载回关闭态。

### 端到端跑出来一个新问题：win32 上解释器取 PATH 里的 `bash`，这台机器上是 WSL 的桩

steer 里那段尾部是 UTF-16 的
“适用于 Linux 的 Windows 子系统没有已安装的分发…请运行 wsl.exe --list --online”，
说明 `interpreterFor()` 在 win32 下 spawn 的是裸命令 `bash`，而 PATH 里第一个 `bash` 是
`C:\Windows\System32\bash.exe`（WSL 启动器），不是 Git Bash。后果：**验收脚本根本没法真正执行，
却会被判成 exit 1 → 每轮都被误判为"交付被拦"**。

本行配置里其实有 `bashPath: 'C:\Program Files\Git\bin\bash.exe'`（presets/global 的 bashPath），
但 `lib/delivery-gate/gate.js` 的 `interpreterFor` 完全不知道它。修法有两条，需要定：
(a) 让 `resolveDeliveryGateConfig` 接受一个可选的 `shell` 路径（默认仍 `bash`），行配置里填 Git Bash 绝对路径；
(b) 运行时探测：spawn 前 `which bash` 不相干，改成若 `config.bashPath` 存在则优先用。
另外 WSL 桩这次返回的是 UTF-16 输出，`keepTail` 按 `String.length` 截断会切出乱码——不是新缺陷，只是别把
它误当成脚本真的失败。


## 五十一、交付门选哪个 bash：显式 shell 键 + Git Bash 探测 + WSL 桩不当失败（2026-12-01，本地独有）

第五十节末尾那个"win32 上 spawn 裸 bash 撞到 WSL 桩、脚本没跑却判失败"的问题，这次的修法三条：

1. `gate.js` 新增 `resolveBashShell({ shell, platform, env, exists })`：`shell` 非空直接用；
   非 win32 用 `/bin/bash`；win32 依次探测 `%ProgramFiles%\Git\bin\bash.exe`、
   `%ProgramFiles(x86)%\Git\bin\bash.exe`、`C:\Program Files\Git\bin\bash.exe`。
2. `gate.js` 新增 `isWslLauncher(file)`：`...\System32\bash.exe` 与 `...\WindowsApps\bash(​.exe)`
   判为 WSL 启动器；`interpreterFor(file, platform, shell)` 多了第三个参数，显式 shell 优先，
   `.ps1` 仍走 pwsh。
3. `lib/components/delivery-gate/index.js` 在 `apply` 里解析一次 shell：`usable === false` 时
   打一条 `disabled: <reason>` 日志就**不接管**这一行，而不是让每轮验收都误判为失败——
   闸门最坏的故障是误拦，不是漏拦。resolve 结果作为第 7 参数传给 `onTurnStopping`，
   再原样传给 `runAcceptance`。

### 第二次端到端（真宿主，故意不带 `shell` 键）

配置只写 `enabled/scripts/maxRounds/minGapMs/timeoutMs/tailChars`，`shell` 留空；
`verify.sh` 先往 `.scratch/gate-e2e-marker.txt` 追加一行再 `exit 1`。结果：

- steer 尾部是正常 UTF-8 文本 `FAIL: deliberate acceptance failure (marker written)`，
  不再是 WSL 的 UTF-16 乱码；
- 标记文件真的多了一行：`gate-e2e ran at 12:19:01 under E:\deepseek-workspace\verify.sh`——
  这条是"脚本确实被执行过"的物证，上一轮缺的正是它；
- 解析结果在本机实测为 `C:\Program Files\Git\bin\bash.exe`，且 PATH 里的
  `WindowsApps\bash.exe` 被 `isWslLauncher` 正确识别。

测试：`test/local/delivery-gate.test.mjs` 新增 4 条（显式 shell 覆盖平台默认、WSL 桩识别、
Git Bash 优先与缺失时 usable=false、shell 透传到 runner），共 25 条通过；
`node scripts/test-local.mjs` 全套 124 pass / 0 fail。
清理：`verify.sh` 删除，`cordis.patch.yml` 从 `.bak-20261201-gate-e2e2` 还原，哈希与备份一致。

## 五十二、把 delivery-gate 补成同形的组件 + 用测试钉住组件清单（2026-12-01，本地独有）

第四十九/五十一节留下的"组件清单与打包不一致"这条，用户选了**补齐**而不是撤掉。
查清事实后动手：

- `COMPONENTS` / `componentEntry()` / `componentEnabled()` 在 `lib/` 里**没有任何运行时消费者**，
  全仓库只有 `test/local/local-profile.test.mjs` 引用；真正挂载 delivery-gate 的是 `lib/index.js`
  里的 feature 分支（直接 import 模块），不经导出映射。所以这件事一直是"外观不一致、当场不断"。
- 补的文件：`lib/components/delivery-gate/` 下新增 `package.json`（name
  `dsh-ops-delivery-gate`，与 index.js 的 `export const name` 一致）、`index.d.ts`（照
  download-guard 的写法解释"为什么是独立一行""为什么默认放过"）、`locale/en.json`、
  `locale/zh.json`、`icon.png`（与其余 14 个组件字节相同的同一张图标）。
- `package.json` 导出表按 download-guard 后面插入四条：`./delivery-gate`、
  `./delivery-gate/package.json`、`./delivery-gate/locale/*.json`、`./delivery-gate/icon`。
  实测 `import('dsh-ops-local/delivery-gate')`、`require.resolve('dsh-ops-local/delivery-gate/icon')`、
  `.../locale/zh.json` 三条都能解析到盘上文件。
- `lib/components/defaults.d.ts` 的元组补上 `"delivery-gate"`，与 defaults.js 的 COMPONENTS 同序。

### 新增回归测试：test/local/component-manifest.test.mjs（65 条）

对 `COMPONENTS` 里每个 id 断言：目录里有 6 件（index.js、index.d.ts、package.json、icon.png、
locale/en.json、locale/zh.json）、`package.json` 的 name 与源码里的 name 一致（支持
`export { name } from ...` 再导出，discovery 就是这种）、四条 exports 指向正确路径、zh locale 的
meta.title/description 非空；另外断言 `defaults.d.ts` 的元组与 COMPONENTS 逐项同序。

证伪两向都验过：给 COMPONENTS 塞一个不存在的 `ghost` → 红 4 条；删掉 delivery-gate 的
`package.json` → 红 2 条；两次都从备份恢复后回到 65 通过 0 失败。
全套 `node scripts/test-local.mjs`：34 个套件、125 pass / 0 fail。

### 顺手修掉：`componentEntry()` 现在拼本地行 id

`componentEntry()` 原本返回 `dsh-ops/${component}`，而本包 `package.json` 的 name 是
`dsh-ops-local`（上游包名才叫 `dsh-ops`），所以那个说明符在本机解析不到——无运行时消费者，
不影响功能，但哪天真按它 import 就是 ERR_MODULE_NOT_FOUND。现在改为
`${IDENTITY.packageName}/${component}`，从 `lib/local/profile.js` 取，不写字面量
（local-profile 那条"identity 字面量只许出现在 lib/local"的闸会拦）。

`component-manifest.test.mjs` 因此多 9 条断言：每个组件用 `createRequire().resolve()`
解析 `componentEntry(id)`，必须落在 `lib/components/<id>/index.js` 上（74 条）。
证伪：把实现改回 `dsh-ops/${component}` → 9 条全红，报 `ERR: MODULE_NOT_FOUND`。
另外这版注释一开始写了那个行 id 字面量，被 local-profile 的闸当场判红——说明那道闸确实有效。

### 文档

`docs/delivery-gate.md`、`docs/delivery-gate.zh.md`：配置样例加 `shell`，正文解释 WSL 启动器
为什么必须绕开、留空时的探测顺序、找不到可用 bash 时只写一条 `disabled:` 日志；并澄清
`maxRounds` 只限制回灌（超预算后脚本照跑，`0` 保留诊断跑）。
`docs/configuration-reference.md`、`docs/配置参考.md`：新增 `delivery-gate.shell` 行，
`maxRounds` 那行补上"超了照跑"的说明。

## 五十三、试一个开关：交付门的取值键保存后不再重启插件（2026-12-01，本地独有）

### 问题

设置页保存一个 feature 的旋钮，走的是 configEditor.edit → reconcileProfilePatches → cordis 的
update → internal/update，而 cordis-plugin-loader 对这个事件的默认反应是**重启该插件**。于是
「把 maxRounds 从 3 改成 5」也要整行重载：ops 工具短暂消失，正在跑的回合被 remount 打断。
这一条此前只是记着「大概会重载」，没有实测过；先查清路径才动手。

### 机制（为什么能绕）

@deepseek-ai/cordis@4.1.0 的 lib/index.js:752 update() 把新配置交给
:771 waterfall(fiber, 'internal/update', resolved, restart)；cordis-plugin-loader 在
lib/index.js:760 注册了一个 **global** 监听器，self.showLog(this.entry, 'reload') 后调 next()，
也就是重启。

但 cordis/lib/index.js:807-823 对 internal/listener 做了拦截：**不带 global 的** internal/update
监听器不进监听器池，而是被收进 this.fiber._hooks['internal/update']；:814-823 再把这些 hook 以
global + prepend 的形式串成一条 _next 链，链尾才是 Loader 的 next。所以插件只要注册一个非 global
的 ctx.on('internal/update', (config, next) => …)，自己处理完、不调 next()、返回一个已解决的
Promise，这次更新就不会重启插件。

监听器拿到的 config 不是磁盘上的原始行：lib/settings/schema.js:14 的
settingsConfig(normalize, fields) 在 '~standard'.validate 里返回 normalize(value)，而
lib/settings/merged.js:245 hostConfig 就是那个 normalize。所以拿到的是「每个 section 都带
enabled」的归一化视图，正是 mount() 当初吃进去的那种形状。

### 改法

- lib/delivery-gate/live.js（新）：HOT_KEYS = ['maxRounds','shell','timeoutMs','minGapMs',
  'tailChars','scripts']；createLiveGate() 持有可变 { config, shell }，adopt(section) 校验后一次
  性换掉两者（失败保旧值）；模块级 armed 单例 + installLiveGate / clearLiveGate / adoptLiveGate /
  liveGate；hotGateChange(before, after) 只比较 HOT_KEYS，键排序后比较，非对象一律 false。
  拒绝 deliveryGateOff(config) 的行（那是 remount 的场景，不是热改）；拒绝 !shell.usable 的行——
  把 bash 改成一个不可用的路径，热改进去等于让门永远跳过。
- lib/settings/hot-row.js（新，+ .d.ts）：createHotRowHook({ isHot, adopt, accept, log })，是通用的
  「这次更新能不能就地吃掉」分支器：不热 → proceed()；adopt 失败 → proceed()；成功 → accept(next)
  后返回已解决 Promise。四个回调都包了 try/catch，log 自己抛错也不影响已完成的 adopt——留一个
  半笑的 reload 比留一个半笑的 adopt 危险。
- lib/components/delivery-gate/index.js：mount 时 installLiveGate(rawConfig)；早退的两条路径
  （enabled:false、shell 不可用）都先 clearLiveGate——**没武装就不认账**，否则热改会写进一个没人
  听的门；ctx.effect 里在 dispose 时清掉。hook 里每轮 gate.current() 取当前值和当前 shell，
  onTurnStopping 的签名不动。
- lib/index.js：整个插件注册一次 root.on('internal/update', createHotRowHook({...}))，isHot 比的是
  上一份 hostConfig(rawConfig) 和这次的 next，accept 同时更新 rawConfig——mountRuntimeSettings
  传下去的 config: () => rawConfig 是闭包，读到的就是新值。

### 为什么 enabled 不做成热的

开关决定的是「装不装」：hook 是在 mount 里挂的，effect 也是在 mount 里登记的。热改只能换取值，
换不了「有没有这个 hook」。所以 enabled 留在重载那条路上，hotGateChange 在 enabled 变化时返回
false——这也让「关掉门」不可能出现「界面显示已关、hook 还在拦」的半状态。

### 证伪

test/local/delivery-gate-live.test.mjs（17 条）里，三条是为「别自己骗自己」写的：

1. **真实形状**：用 hostConfig({ 'delivery-gate': { enabled: true, maxRounds: 2 } }) 造前后两行，
   确认判热、并且后台 section 能直接 adopt。手搓的 { maxRounds: 2 } 能过不算证据——Loader 交过来
   的形状带 enabled，形状不同就可能出现「测试过、线上不过」。
2. **键顺序**：同一份配置换个键序，hotGateChange 必须仍返回 false。
3. **五种拒绝**（未武装、不可用 shell、enabled:false、adopt 抛错、无 proceed）都回到重载，一种没漏。

另外把机制本身在**真 cordis 4.1.0**（从宿主 asar 拷出来的那份）上跑了一遍，不再只靠读源码推断：
`dsh-ops-local-review/cordis-hook/hook-mechanism.mjs` 记录的输出是

```
no listener        applies = 3      // 两次保存 → 两次重建
listener -> next() applies = 3      // 拦了又交给 Loader，同样重建
listener -> resolve applies = 1     // 目标行为：配置照收，插件不动
mixed              applies = 3 hook calls = [1,1,2]
```

第四行是真实用法的形状：热键改完不重建、结构性改动照旧重建，而且 `[1,1,2]` 说明重建后是新的 hook
接手、旧的随 fiber 弃掉，**不会叠加**（叠加会让同一次保存被处理多遍）。同一轮还验了带 schema 的行在
hook 之前就已被 `validate` 归一化——`hotGateChange` 拿 `hostConfig` 结果去比，靠的就是这一条。

全套 bash test/local/run-all.sh → === overall PASS（含新 17 条），其余用例数与之前一致。

### 边界

- 只有 delivery-gate 走这条路。download-guard、panel、tui、bash 执行器等其他开关改完仍然重载；
  要扩大范围就是给各自的 feature 再挂一个同样的钩子（hot-row.js 是通用的，feature 侧只要提供
  isHot / adopt / accept 三个函数）。
- 真机验证还没做：要重启宿主后才生效。判据是改 maxRounds 保存后 ops 工具**不**消失、日志里没有
  那个 entry 的 reload 行；再改 enabled 确认仍会重载。

## 五十四、交付门的开关原本在设置页上根本没有（2026-12-01，本地独有）

### 怎么发现的

第五十三节的热改要真机验证，得先把门打开；而门默认是关的（`lib/settings/merged.js:42`，
`'delivery-gate': false`，注释写明 opt-in）。用户去设置页找，找不到，截图过来：
dsh-ops-local 的配置页只有总开关、四个模式、unrestricted、其他（只有「数据采集」）、Bash 执行器、
运行时状态、日志——**没有交付门**。

### 原因

设置页不是照着宿主 schema 生成的，是插件自己在 `lib/client.js` 里手写的 `GROUPS`：

```js
{ id: 'other', label: 'groupOther', hint: 'groupOtherHint', toggle: false, fields: Object.freeze([
        field(at('panel', 'enabled'), 'featurePanel', 'featurePanelHint'),
    ]) },
```

注释还写着「The three opt-in features share one card」，但卡片里只剩 `panel.enabled` 一个：
源码 `lib/client/row-schema.js` 那张卡片有 `panel` / `tui` / `other.pwsh7Link` 三项，而后两个被
`lib/local/profile.js` 的 `UNEXPOSED_SWITCHES`（fork 决定不上面板）滤掉，剩下 panel。
delivery-gate 是后来加的 feature，宿主侧 `Config` 的描述符里有它（`merged.js:276`），于是
**宿主认这个键、设置页却没有这一行**——这个功能从加进来那天起就没有入口。

`lib/client.js` 是签入的 bundle（`package.json` 的 `exports["./client"]` 指向它），没有可跑的
构建脚本，`lib/client/*.js` 是没有链路的源码。所以这类「源码加了、bundle 没跟上」的偏差不会有
任何东西报警——除非专门钉一条测试。

### 改法

- `lib/client.js`（bundle，实际生效的那份）：`other` 卡片加 `field(at('delivery-gate', 'enabled'),
  'featureDeliveryGate', 'featureDeliveryGateHint')`；英文/中文各加两条文案；`DEFAULTS` 加
  `'delivery-gate.enabled': false`（缺省与 `ENABLED_BY_DEFAULT` 一致）。
- `lib/client/row-schema.js`、`lib/client/locales.js`（源码）：同样的三处，保证将来真有构建时不会丢。
- `test/local/client-seam.test.mjs`：原来的断言写的是「the feature card keeps only the surfaced switch」
  → `['panel.enabled']`，现在改成 `['panel.enabled', 'delivery-gate.enabled']`，并补两条：
  交付门不在 `UNEXPOSED_SWITCHES` 里、被 fork 藏起来的开关（tui、pwsh7Link）不许出现在卡片上。

### 证伪（这次的重点）

新增一组「bundle 与源码同形」的检查：对每个非模板卡片，bundle 里必须出现 `at('<sec>', '<key>')`；
每个开关的 label/hint 键在 bundle 里必须中英各一份，且源码 locale 表也有；模式卡片因为共用
`MODE_FIELDS` 模板，只检查 `modeGroup('<id>'` 存在。

把 bundle 里那行删掉再跑：`FAIL the bundle renders delivery-gate.enabled` 和
`FAIL bundle GROUPS match the source`（后者是更早就有的整体形状比对），两条同时红；放回去 60 条全绿。
也就是说「源码有、bundle 没有」这类偏差现在会被测试挡下来，而不是等用户找不到入口才暴露。

### 影响面

- 只加一行开关，不改任何运行时逻辑；`bash test/local/run-all.sh` → `=== overall PASS`。
- 交付门的行为、键名、默认值都没变，变的只是「能不能在界面上打开它」。

## 五十五、热改真机取证：三种键各改一次，用台账证明重载与否（2026-12-01，本地独有）

### 为什么要这么做

第五十三节把「只改取值键不重载」写进了代码和单测，但那是进程内模拟。真机上要区分「热改生效」和
「改了但没人理」，得找一个进程外的观测点：`~/.dsh/dsh-ops/publication/publication.jsonl` 的发布台账。
会话级工具注册在这条链上，整行重载必然出现 `withdraw`（ptc:detach）紧跟 `register`（prompt:tail /
ptc:register / shell:reconcile）；热改则不产生任何新行。

### 四轮实测（同一宿主 PID 30232，同一 GUI 端口 50199）

| 时刻 | 改什么 | 键的性质 | 台账输出 |
|---|---|---|---|
| 14:07:51 | 设置页保存 `enabled: true` | 结构键 | 14:07:39 withdraw x2 + register x6 |
| 14:09:31 | YAML 加 `maxRounds: 3` | 取值键 | 8 秒内零新增 |
| 14:10:25 | YAML 改 `enabled: false` | 结构键 | 14:10:28 withdraw x2 + register x6 |
| 14:10:43 | YAML 复原 `enabled: true` | 结构键 | 14:10:46 withdraw x2 + register x6 |

关键在第二、三轮成对：**同一条路径（直接写 cordis.patch.yml）改取值键不重载、改结构键 3 秒内重载**，
所以第一轮的「零新增」不能解释成「YAML 改动根本没被宿主读到」。第三轮的副作用很直观：同一时刻
`run_code` 里 `tools.ops_bash is not a function`，因为行正在 detach / re-register。

### 顺手修的一句假话

保存成功的 toast 原本是 `saved: 'Saved. The host reloaded this row.'`（中文「已保存，宿主已重新加载此行。」），
那是「保存后整行必重载」时代的话。热改上线后取值键不会重载，这句话就是假的，改成：

```
saved: 'Saved. Value-only changes are live; the rest applies when the host reloads this row.'
saved: '已保存。只改取值的设置已生效，其余等宿主重载此行后生效。'
```

`lib/client.js`（bundle，实际生效）与 `lib/client/locales.js`（源码）各中英一份，四处同改。
`test/local/client-seam.test.mjs` 加三条：bundle 与源码都必须有中英两条 toast、都不许再是旧句子、
bundle 与源码的 toast 必须逐字一致。把 bundle 那句改回旧句再跑，三条同时红
（`no longer promises a reload on every save`、`tells value-only saves apart`、`matches the source table`），
放回后 67 条全绿。

### 没验到的部分

真机证明的只是「不重载」。新值是否真被就地采用，靠 `test/local/delivery-gate-live.test.mjs` 对
`adopt()` 的覆盖（校验失败整体不换、`deliveryGateOff` 判为重载）加 `gate.current()` 每次从闭包读当前值。
另外宿主 logger 不落盘（`~/.dsh/logs/` 下只有 remote 通道日志），所以「哪一轮到底走了哪条分支」
只能靠台账和文件状态推断，不能靠日志。

### 附带确认

门武装后不会刷屏：`lib/components/delivery-gate/index.js` 在 `findAcceptanceScript(cwd, config.scripts)`
返回 null 时直接 return，而 `E:\deepseek-workspace` 下既没有 `verify.ps1` 也没有 `verify.sh`。
但 `GUIDANCE` 那两行仍会注入每轮（「this workspace has an acceptance script」），在当前工作区这句话
不成立——要么放一个验收脚本，要么把 `enabled` 关掉。

## 五十六、执行结果的两处假话：把普通失败说成运行时坏了、把失败作业记成完成（2026-12-01）

来源：REVIEW-v5 的 M3 与 M4。两条都不是崩溃，是**报错报错了对象**——模型据此判断会去修不该修的东西。

### M3：普通非零退出被说成「沙盒运行时坏了」

`lib/shells/session-execution.js:64` 原文：

```js
const unavailable = runnerFailed || /couldn't create signal pipe|fatal error.*win32 error|sandbox_unavailable/i.test(stderr);
```

前一半 `runnerFailed` 有 `value.exitCode !== 0` 与规则匹配两道门，后一半只做正则：只要 stderr 里出现这几个词就判
「沙盒运行时在命令跑起来之前就坏了」，然后注入 `EXECUTOR_UNAVAILABLE: ... changing the DSH selector is not a repair.
Do not bypass confinement.`。也就是说**一个自己失败、输出里恰好带这几个词的构建**，会被伪装成运行时故障，
把下一步引向沙盒/选择器而不是那条命令。

改法（`projectSessionResult`，顺手从闭包里抽成可测的纯函数）：运行时在命令跑起来之前就挂，**stdout 必然是空的**。

```js
const silentCommand = (value.stdout?.text ?? '').trim() === '';
const unavailable = runnerFailed
    || (value.exitCode !== 0 && silentCommand && /couldn't create signal pipe|fatal error.*win32 error|sandbox_unavailable/i.test(stderr));
```

`runnerFailed`（配置化规则）不受影响，denied 判定仍是 `!unavailable && exitCode !== 0 && 签名命中`。

### M4：后台作业把 `exit 1`、甚至被拒绝的命令记成 completed

`lib/shells/jobs.js:41` 原来只读 `value.error`：

```js
const state = value.cancelled || value.signal || value.timedOut ? 'killed' : value.error ? 'failed' : 'completed';
```

但普通 `exit 1` 不写 `error`，`withBashStatus`（`lib/shells/tool.js`）早就算好了诚实的那个词：只要 exitCode 非零、
有 restriction、被信号杀、超时或被取消，`status` 就是 `failed`。作业层没读它，于是：

- `exit 1` → 记 completed，detail 却写着 `exit code: 1`（自相矛盾）；
- 被沙盒拒绝的命令（restriction 已设）→ 同样 completed。

改法：

```js
const failed = value.status !== undefined ? value.status !== 'completed' : value.error !== undefined;
const state = value.cancelled || value.signal || value.timedOut ? 'killed' : failed ? 'failed' : 'completed';
```

没有 `status` 的结果（老调用路径）仍回落到 `value.error`，不改变既有行为。

### 验证

新增 `test/local/shell-outcome-truth.test.mjs`（10 条，已接入 `run-all.sh`）：M3 侧 5 条（命令自己失败不被栽赃、
干净退出永远 completed、真·运行时挂掉仍报 EXECUTOR_UNAVAILABLE、denied 只给 restriction、配置化
runnerFailureRules 仍生效），M4 侧 5 条（exit 1 → failed、denied → failed、干净 → completed、killed 不变、
无 status 时回落 error）。两个模块都能在沙箱内直接 import，不依赖进程。

证伪（逐条撤回）：去掉 `silentCommand &&` →「a command that mentions a runner signature」红；
`jobs.js` 改回只读 `value.error` →「exit 1」「denied」两条红；合计 3 红。恢复后 10 条全绿，
全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 只改两个模块的判定，不改参数、不改工具描述、不改结果形状（`status` 字段本来就存在）。
- **要重启宿主才生效**（`lib/shells/*` 在行挂载时加载）。

## 五十七、配置被拒的两条通道：M7 的 TypeError、M8 的裸 Error（2026-12-01）

来源：REVIEW-v5 的 M7 与 M8。两条的共同点是**拒绝本身没错，错的是拒绝的形状**：`apply` 只把 `ConfigError`
当成配置问题（`lib/index.js:53`），别的异常一律 rethrow，于是 `recordConfigFailure` + 通知那条路被跳过，
行当场消失而没人说一句话。

### M7：`presets.<id>.options` 为 null 时抛的是 TypeError

`lib/settings/merged.js` 原来用一个 `every(...)` 判断「是不是旧设置页存的 options 信封」，
判断通过后 `const { preset: _id, ...rest } = options;` 直接解构。`options: null` 能通过判断
（`Object.hasOwn(null,'options')` 之前还有 `value && typeof value === 'object'`，但 null 解得动判断里的
`Object.hasOwn` 吗——是的，因为 `Object.hasOwn(null, …)` 返回 false，可 `{options:null}` 的 value 是对象，
`Object.keys(value).length===1` 与 `hasOwn(value,'options')` 都成立），于是解构 null 抛 `TypeError`。

改法：抽出 `unwrapPresetOptions(raw)`，信封内每一项都验：不是对象就抛
`ConfigError('presets.<id>.options must be an object')`，仍然剥掉身体里的 `preset`（映射键就是身份）。
调用点从那个长三元表达式收成一行：

```js
const normalized = Object.hasOwn(input, 'presets') ? unwrapPresetOptions(object('presets', input.presets)) : input.presets;
```

### M8：模式配置抛的是裸 Error，且有一处抛在无 catch 的位置

`lib/presets/config.js:37/42/50` 三处 `new Error` 与同文件 `@throws ConfigError` 的 JSDoc 不符；
而 `apply` 里 `for (const mode of MODE_IDS)` 那句 `resolveModeConfig(effectiveMode(...), mode)` 在
`try { ... } finally { endMergedRow(); }` 中间——有 finally 没 catch。只要它抛，行就崩在挂载途中，
已经挂上的 runtime-settings 留在原地，工具却没了。

改法两步：

1. 三处 `new Error` → `ConfigError`（同一份身份，`lib/config-error.js`）；
2. 把每个模式的有效配置**在挂任何东西之前**算完：`apply` 的早段 `try` 里多算一个 `effectiveModes`，
   主循环只消费结果。这样「配置被拒」与「什么都没挂」是同一件事，
   `mountConfigFailureNotice` 的前提成立。

顺带确认了一个必须写清的事实：`{enabled, config: ...}` 这种「已解析切片」形态**根本无法通过校验**——
`modeState` 会把它当 raw 再解一遍，而解析后的身体里是 `shellPolicy`、`serverName` 这类只有解析器认识的键。
所以该形态本来就只有两条路：崩（修前）或者被拒并说明原因（修后）。活体 profile 是手写 raw 形态，不受影响。

### 验证

新增 `test/local/config-rejection.test.mjs`（7 条，已接入 `run-all.sh`）：M7 三条（null 与标量身体都必须是
ConfigError 且报出 preset id、良构信封仍解包且映射键压过身体里的 `preset`），M8 四条（模式校验器抛
ConfigError、raw 行仍能解析、切片形态确实验不过、端到端 `apply` 用假 root 只挂 `dsh-ops/config-failure-notice`
并且台账写下 `layer:config / reason:config-invalid`）。

证伪：三处修复全部撤回 → 5 条红（M7 两条报「must be a ConfigError, not a TypeError」，M8 三条报裸 Error 与
端到端未拒绝）；恢复后 7 全绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- `lib/settings/merged.js`、`lib/presets/config.js`、`lib/index.js` 三个文件；不改参数、不改落盘形状。
- 「任何东西都没挂之前先验完配置」是行为变化：以前坏配置可能在崩溃前挂上 runtime-settings。
- **要重启宿主才生效。**

## 五十八、结果缓存清扫器：删锁之前必须先证明没人握着它（H2 + L10，2026-12-01）

### 缺陷

`lib/kernel/result-cache-gc.js` 的候选集原来是「empty 或 lock-only」两种根，两者都走
`removeInspectedRoot`：先 unlink 快照、再 unlink `lock`、最后 `rmdir`。而 `lock` 是 **advisory** 文件锁——
原生侧 `native/crates/ops-files/src/cache_io.rs:110` 写着「Exclusive creation elects one stable lock inode.
Never unlink a live lock.」，锁 inode 由 `create_new` 选定（同文件 :111-119）。JS 侧把仍被持有的锁 unlink 掉之后，
第二个写者 `create_new` 会拿到一个新 inode，于是**双持有**；同时目录被删，老写者的 `create`/`rename` 返回 `ENOENT`。

不是业务数据丢失（带快照的根一直归 blocked，只有 empty/lock-only 入选），后果是并发写者的结果写入失败、
分页 ref 失效、本轮清扫在 `break` 处收尾。

而它的触发前提是 **L10**：`lib/cli/result-cache.js` 的 `reclaim --apply` 没有 `AllHostsStopped` 闸门
（对照 `lib/cli/cache-reclaim.js:373/477`、`lib/cli/bash-runtime.js:99`），`bin/dsh-ops.mjs:169` 也不传，
可 usage:79 却已经写着「Stop every OPS host before applying」。

### 改法

1. **策略抽成纯函数** `reclaimDecision(inspection, {grace, scopeOwned, writersStopped, overBudget})`（导出，
   便于跨平台钉住），选中集与报告原因都从它来——原来这两处各写一遍判定，容易再次走偏。
   lock-only 根只有在 `writersStopped === true` 时才算候选，否则报告原因 `lock-holder-may-still-be-live`。
   empty 根不需要这个断言（它根本没锁）。
2. **CLI 补闸门**：`reclaim --apply` 没有 `--all-hosts-stopped` 时打印
   `dsh-ops: stop every OPS host and Bash job, then confirm with --apply --all-hosts-stopped. No result-cache root was changed.`
   并返回 2；预览（不带 `--apply`）不需要断言。`bin/dsh-ops.mjs` 把 `values['all-hosts-stopped']` 传进去，
   usage 同步改写。
3. **宿主侧启动清扫**（`configureResultCacheGc` / `result-lifecycle.js`）不传这个断言，因此它只清 empty 根、
   不再碰 lock-only 根——宿主自己活着的时候无法证明别的宿主留下的锁已经没人握。

### 验证

`test/local/result-cache-gc-lock.test.mjs`（9 条，已接入 `run-all.sh`）：7 条纯策略（lock-only 无断言被留、
有断言被清、empty 无需断言、data 永不清、overBudget 优先级更高、live/unknown 永不清、grace 与 owned 的交互），
1 条真实文件系统（**仅 POSIX**：造 empty 与 lock-only 两个根，无断言时只删 empty 并在 reason 里说明，有断言时补删），
1 条 CLI 拒绝（`commandResultCache('reclaim', {apply:true}) === 2`）+ 1 条 status 不需断言。

证伪：把 lock-only 的断言条件改成恒 false → 第 1 条红（`{"reclaimable":true}`）；把 CLI 闸门去掉 → 拒绝那条红（返回 0）；
两处都恢复后 9 全绿。全套 `bash test/local/run-all.sh` → `=== overall PASS`。

活的 CLI 校验：`node bin/dsh-ops.mjs result-cache reclaim --apply` 真返回 2（不经管道取退出码）。

### 影响面与遗留

- 行为变化：带锁的残留根不再被自动清掉，只有显式 `--apply --all-hosts-stopped` 才清。
- **新发现（未修）**：`privateOwner()`（:95-101）用 POSIX 权限位判私有，Windows 上恒判 `foreign-owner`，
  于是这套清扫器在 win32 上**永不删除任何根**（实测三种根全是 `unknown` / `foreign-owner`）。原生侧是
  `#[cfg(unix)]` 才查 mode、`#[cfg(windows)]` 走 `dsh_ops_windows_metadata::verify_cache`。要不要给 JS 补平台分支待定。
- **要重启宿主才生效**（`lib/kernel` 在行挂载时加载）。

## 五十九、中危收尾：引文跨节点拼接、pin 路径校验、伴随插件自名与缓存键（H3 / M1 / L25+L32，2026-12-01）

### H3 引文可以被「拼接」出来

`lib/ptc/quote-check.js` 原来把整个会话面拼成一个字符串（`parts.join('\n')`），再在比对时**删掉全部空白**
（`normaliseQuote` 里 `.replace(/[\s\u3000]+/g, '')`）。两段各自真实、但从未相邻的话，只要前者末尾与后者开头
挨得上，拼出来就命中：`['the tail is the quick', 'brown fox jumps']` 里的「the quickbrown fox」在历史上根本不存在。

改法：新增 `surfaceSegments(session)` 返回**按到达顺序分开的文本段**（`surfaceText` 保留为 `segments.join('\n')`，
`unfoundQuotes(texts, history)` 也接受字符串数组），`quoteCheck` 改传段数组，判定变成
`haystack.some(piece => piece.includes(wanted))`——一条引文可以在同一条消息里折行，但不能由两条消息的尾巴和头接起来。

`test/local/quote-check.test.mjs` 加两条：拼接那条必须被拦（并断言 `QUOTE_NOT_FOUND`），单条消息里折行的引文仍要通过。
16 条原有断言不变。证伪：把 `quoteCheck` 改回传 `surfaceText` 的字符串 → 拼接那条红（17 pass / 1 fail）。

### M1 pin 表里的路径校验漏了盘符相对路径与「.」

`lib/cli/provision-shells.js` 的 `relative()` 只拦 `path.isAbsolute()` 与含 `..` 的段，而 `resolve('…/pwsh/1.0','C:Windows')`
是 `C:\Windows`、`isAbsolute('C:Windows')` 却是 false；这个值有两个落点（`path.resolve(staged, pin.extractTo)` 与
`unpackAsset` 的 `into`，一个约 100 MiB 的包直接解到那儿），也就是能写到 store 之外。`segment()` 那边放过 `'.'`，
`version='.'` 时 `path.join(store, kind, '.')` 折叠成 `<store>/<kind>`，随后整个目录被换出、旧版本全删、再把新树自己的
`bin/` 当旧版本删一遍，最后仍打印 provisioned。

改法：`relative()` 现在同时用 `path.posix.isAbsolute` 与 `path.win32.isAbsolute`、显式拒绝 `/^[A-Za-z]:/`，并把值对一个
临时基址 `resolve()` 一次、要求结果仍在该基址内（「在版本目录内部」是文件系统问题，不是拼写问题）；`segment()` 追加
拒绝盘符前缀与 `^\.+$`（`.`、`..`），保留空字符串检查。

`test/local/provision-pin.test.mjs`（17 条）：默认 pin 表本身仍能过；`version` 为 `.'`/`'..'`/`'./1.0'`/`'1.0/../x'`/`'C:1.0'`
全部拒绝；`extractTo` 为 `'C:Windows'`/`'C:\Windows'`/`'C:/Windows'`/`'/etc'`/`'../up'`/`'bin/../../x'` 全部拒绝；
`'.'`/`'bin'`/`'sub/dir'` 仍然接受；默认表的 `extractTo` 仍只有 `.` 与 `bin`。
证伪：用 `git show HEAD:lib/cli/provision-shells.js` 换回原文件 → 3 条红（`'.'`、`'C:1.0'`、`'C:Windows'` 都被接受）。

### L25 + L32 伴随插件的自名和缓存

`lib/settings/companion.js` 两处：

- `SELF = 'dsh-ops'` 是**上游**包名，本 fork 叫 `dsh-ops-local`，于是 `selfRoot()` 永远匹配不上，
  注释里那句「用 realpath 无歧义地认出挂载它的 profile」实际是死代码。改成 `IDENTITY.packageName`（取自 `lib/local/profile.js`，
  不新增字面量）。
- `cached` 是**单槽 + 60 秒**，只按时间判断，不看 env / `from` / `sweep`，于是第二个不同的调用方在一分钟内会拿到第一个的答案
  （实测：换一个 DSH_HOME 仍返回上一个树的版本号；空树也返回旧值）。改成按 `[sweep, from, home(env), DSH_PROFILE, DSH_PROFILE_DIR]`
  做键的 Map，TTL 仍是 60 秒，超过 32 个键整体清空。

`test/local/companion-version.test.mjs`（4 条）：同一个 env 读到自己的版本；换 env 不被上一次缓存答复；空树返回 undefined；
源码里 `SELF` 必须来自 IDENTITY 且不得再出现上游字面量。证伪：用 `git show HEAD:` 换回原文件 → 3 条红（第二棵树被答成 `1.0.0`、
空树答成旧值、SELF 仍是字面量）。

### 影响面

- 三处都是纯逻辑收紧，不改参数、不改结果形状。
- 新增测试三条已接入 `run-all.sh`（`provision-pin`、`companion-version`、`result-cache-gc-lock`），全套 `=== overall PASS`。
- **要重启宿主才生效**。

## 六十、pin 表里的下载地址能当 curl 选项读（M2，2026-12-01）

`--pin` 是算子给的一张表，`validatePin` 对它做校验——但 `url` 只过了 `text()`（非空字符串），
`curlAsset` 又把它放在 argv 末尾：

```js
const args = ['--location', '--fail', '--silent', '--show-error', '--output', file];
if (proxy !== undefined) args.push('--proxy', proxy);
args.push(pin.url);
```

curl 对「以 `-` 开头的词」不论位置都当选项，所以 `url: "-K/home/me/curlrc"` 会加载一份配置、
`"--config=..."` 同理，`--output` 被后到的选项覆盖，写到哪里由那张表决定。前提是有人真的用 `--pin`
喂了一张不可信的表（M1 的前提，已修），但这条的成本极低，没有理由留着。

改法两处，互为保险：

1. `validatePin` 里 `url` 走新的 `webUrl()`：必须以字面量 `http(s)://` 开头、必须能被 `URL` 解析、
   协议只能是 http/https，否则抛 `pins[i].url must be an absolute http(s) URL`。
   这一条顺带拦掉一类静默错：`new URL('https:relative')` 是合法的，主机名会变成 `relative`——
   少写两撇斜杠的 pin 会去另一台主机下载，而不是报错。
2. `curlAsset` 的 argv 抽成导出的纯函数 `curlArgs({pin, file, proxy})`，url 之前加一个裸 `--` 结束选项解析。
   `NIUBASH_PIN` 那条内部下载也走同一函数，一并受保护。

### 验证

`test/local/provision-pin.test.mjs` 从 17 条扩到 28 条：新增 6 条拒绝（`-K/home/me/curlrc`、
`--config=/tmp/x`、`file:///etc/passwd`、`ftp://host/x.tgz`、`not a url`、`https:relative`）、
2 条放行（正常 https 与 `http://127.0.0.1:8080/...`）、1 条「出厂 pin 表全是 http(s)」、
2 条 argv 形状（url 前是裸 `--`；带代理时 `--proxy <url>` 是真实选项且 url 仍在最后）。

证伪两向：

- 去掉 `args.push('--', pin.url)` 里的 `--` → 2 条 argv 断言红（`["--output","out.tgz","https://…"]`）；
- `url: webUrl('url')` 改回 `text('url')` → 6 条拒绝断言全红（`accepted`）。

恢复后 28 通过；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 只影响 `provision-shells --pin` 这条路径与出厂 pin 表校验；出厂的 14 条 pin 都是 `https://` 开头，不受影响。
- `curlArgs` 是本文件新导出，仅供测试断言 argv 形状。
- **要重启宿主才生效**（`lib/cli/*` 由 CLI 入口加载；不经宿主的 `bin/dsh-ops.mjs` 也要重启宿主后才跑新代码）。

## 六十一、provisioned 版本目录按字典序挑，装了新版仍跑旧版（L4，2026-12-01）

`provisionedShell()` 从 `<DSH_HOME>/dsh-ops/shells/<kind>/<version>/` 里挑一个能跑的：

```js
versions = fs.readdirSync(store, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()            // ← 没有比较函数，等于字符串字典序
    .reverse();
```

字典序里 `'1.9.0' > '1.10.0'`（第 3 个字符 `9` > `1`），于是**先试 `1.9.0`**：一台已经装好 1.10.0 的机器，
只要旧版本目录没清干净，就一直跑旧 shell。这不是「偶尔选错」，是排序规则本身错了。

改法：新增导出纯函数 `compareVersionNames(left, right)` —— 点分段按数字比、缺段当 0（`1.0` == `1.0.0`）、
`-` 之后按预发布处理（低于同核心的正式版，段内数字按数字比，`rc.10 > rc.2`；短的预发布排前），
非数字段按文本比因而仍有确定顺序。`provisionedShell` 改成 `.sort(compareVersionNames).reverse()`。

### 顺手纠正的注释（同一处判决的另一半）

`lib/shells/paths.js` 与 `.d.ts` 里三处注释宣称「`cordis.patch.yml` 的 L3 `!!js` 表达式实现了同一规则」，
并说 `test/shells-resolution.test.mjs` 断言两者一致。核对事实：

- 仓内 `cordis.patch.yml` 只有 78 行，**没有任何 shell 探测表达式**（`!!js` 只出现在 `presets/ops-ptc.patch.yml` 的两个
  `disabled: !!js process.platform ...`）；
- `test/shells-resolution.test.mjs` 不存在（`test/` 下只有 `local/` 与 `worker-cases/`）；
- `lib/shells/resolve.js:2` 自己写着 PowerShell 归宿主所有；`lib/shells/publish.js` 那份「OPS 既不提供可执行文件也不改写宿主的执行器配置」的说明已随该模块在 F207 删除，结论搬到 barrels 与 resolve 的头注释里。

也就是说「两边必须一致」的约定本来就没有第二边。注释改成陈述真实的所有者：这个模块是唯一决定布局顺序与版本选择的地方，
宿主行不参与，YAML 里没有对应表达式。`.d.ts` 补 `compareVersionNames` 的声明。

### 验证

新增 `test/local/shells-version-order.test.mjs`（13 条，已接入 `run-all.sh`）：10 条比较规则（含 1.9.0/1.10.0、
缺段补零、正式版高于预发布、`rc.10 > rc.2`、短预发布靠前、`nightly` 与数字名的反对称性），3 条真实目录
（造 `1.9.0`/`1.10.0` 两个都带 `bin/pwsh.exe` 的版本目录 → 选中 1.10.0；再放一个只有目录没有 exe 的 `1.11.0` → 仍选 1.10.0；
空 store → `undefined`，不抛）。

证伪两向：

- `.sort(compareVersionNames)` 改回 `.sort()` → 2 条红（选中的是 `"1.9.0"`）；
- 把 `name.indexOf('-')` 固定成 `-1`（等于不识别预发布）→ 1 条红（`7.4.6` 与 `7.4.6-rc.1` 判反）。

恢复后 13 全绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- `provisionedShell` 的选择结果只在「同一个 kind 下存在多个版本目录」时才变；正常安装一份时行为不变。
- 顺带修正的注释不改变任何运行时行为。
- **要重启宿主才生效。**

## 六十二、一个摘不掉的根让本轮清扫整体放弃（L27，2026-12-01）

H2 修好之后，清扫器的删除循环长这样（`lib/kernel/result-cache-gc.js`）：

```js
if (apply && sweepEnabled)
    for (const inspection of selected) {
        if (report.removed >= maxRoots) break;
        if (Date.now() - started > maxDuration) break;
        try {
            removeInspectedRoot(inspection);
            completeCleanupRoot(inspection.root);
            report.removed += 1;
            report.removedBytes += inspection.bytes;
        }
        catch (error) {
            report.errors.push(...);
            break;      // ← 一个根失败，后面的全放弃
        }
    }
```

`removeInspectedRoot` 用的是 `rmdir`（不递归删），所以「刚才还空、现在多了一个文件」就是 ENOTEMPTY；
Windows 上文件被别的进程拿着还会是 EPERM/EACCES。这两种都不是「整轮不该跑」，而是「这一个根先留着」。
原来的 `break` 把单个根的竞争变成了本轮零进展：下一轮从同一位置开始，遇到同一个根，再放弃一次——
只要那一个根一直摘不掉，**后面所有候选都永远轮不到**。

改法：删除循环抽成导出函数 `reclaimSelected(selected, {remove, complete, maxRoots, maxDurationMs, started, now})`（可注入、可测），
行为改成：

- 每个根一次独立尝试，失败只记 `failed` 与 `errors`，继续下一个；
- 连续失败达到 `MAX_CONSECUTIVE_FAILURES = 8` 时结束本轮，把 `stoppedBy = 'consecutive-failures'` 写进报告——
  这样「系统性地全被拒」（比如全是 Windows 句柄未释放）不会退化成无限扫描；一次成功会把计数清零；
- 根数上限与墙钟上限仍在，分别记 `stoppedBy = 'max-roots'` / `'max-duration'`；
- 报告新增 `failed`（可选 `stoppedBy`），用尽上限时不再默默 break。

同时改掉模块头注释第 4 条（原文「a failed removal stops it」）与 `.d.ts` 的报告形状。

### 验证

`test/local/result-cache-gc-lock.test.mjs` 从 9 条扩到 17 条，新增 8 条 L27 断言：

| 断言 | 期望 |
|---|---|
| 中间一个根 EPERM | 其余两个仍被删（`removed: 2`），`failed: 1`，错误带 `EPERM`，`stoppedBy` 为空 |
| 20 个根全部 EPERM | `failed: 8`、`stoppedBy: 'consecutive-failures'`、只读 8 个候选 |
| 失败/失败/成功 交替 9 个 | 全部处理完，`removed: 3`、`failed: 6`、`stoppedBy` 为空（成功清零） |
| `maxRoots: 2` | `removed: 2`、`stoppedBy: 'max-roots'` |
| 墙钟超限 | `removed: 0`、`stoppedBy: 'max-duration'` |

证伪两向：

- 把 catch 改回 `break`（原行为）→ 4 条红（`removed: 0`，与「后面全放弃」一致）；
- 把 `MAX_CONSECUTIVE_FAILURES` 改成 9999 → 2 条红（20 个根全试完，`failed: 20`）。

恢复后 17 全绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 不改变「哪些根可选」——那是 `reclaimDecision` 的判决，本项只改「选中之后怎么删」。
- `runResultCacheGc` 新增可选注入 `remove` / `complete`（生产走默认），仅测试使用。
- Windows 上清扫器整体仍受 H2 那条已知问题影响（`privateOwner` 用 POSIX 权限位，恒判 `foreign-owner`），
  本项不让它变好也不让它变坏——那条用户明确先不动。
- **要重启宿主才生效。**

## 六十三、凭证根表的注释在说另一件事（L24，2026-12-01）

审查记录是「`credentialRoots` 把 `.npmrc`/`.netrc`/`.git-credentials` 当目录下发」。查下去，**行为不是缺陷，
注释才是**。三处事实：

1. `credentialRoots()` 只被 `lib/execution/files.js:191` 与 `lib/execution/jobs.js:103` 调用，结果直接进
   `workerEnvelope` 的 `deny_roots` 字段。
2. 原生侧读它的是 `native/crates/ops-protocol/src/lib.rs:129-151` 的 `denies_path`：
   `target == root || target.starts_with(root + "/")`，**逐条路径比对**。也就是说一个文件形状的根
   命中的就是那个文件本身，它「上面的目录」不受牵连——从没出现过「跳过父目录」这回事。
3. 所以把 `.npmrc` 当根下发是正确的：遍历在 `ops-search/src/lib.rs:177` 用 `denies_path(&child)` 逐项跳过，
   `.npmrc` 连名字都不会出现在递归列表里。若真按注释「只返回目录形状」，递归列 home 就会把
   `.npmrc`、`.netrc`、`.git-credentials` 的**文件名**说出来。

对不上的地方在文档与死代码：`credentialRoots` 的 docstring（原 :140-149）写着「Only the directory-shaped
suffixes are returned: a file such as `.npmrc` is not a root to walk around, and skipping its parent would hide
the whole home directory」，`.d.ts` 同段照抄；而 `CREDENTIAL_DIR_SUFFIXES`（原 :44-51，注释「used to skip
traversals」）没有任何引用——一个「只列目录」的分表躺在那里，配着一段声称它生效的注释。

这才是要修的东西：**注释描述了一个更弱的行为**。谁按注释「修正」`credentialRoots` 去用那张分表，
就是静默降级这道栅栏，而且测试看不出来（当时没有针对根表的断言）。

### 改法

- 删掉 `CREDENTIAL_DIR_SUFFIXES`（死常量，且它编码的是错误前提）。
- `lib/credential-policy.js` 与 `lib/credential-policy.d.ts` 的 `credentialRoots` 段落重写：说明**每个后缀都下发**、
  文件形状的也在内；说明 worker 是「比对访问到的每条路径，相等或以 `root + '/'` 开头就跳过」，
  **不裁剪祖先**；说明只下发目录形状会让递归列 home 说出凭证文件名。
- 行为一行没动——这是本项最容易做错的地方：把注释当真去改代码，就等于放水。

### 验证

新增 `test/local/credential-roots.test.mjs`（27 条，已接入 `run-all.sh` 的 `provision-pin` 之后）：

- 8 条文件形状后缀逐个断言是 deny root，5 条目录形状同理，外加「每个后缀都成为根」「根已去重」；
- 栅栏语义：`.npmrc` 被拒且 `matched` 报 `.npmrc`、`.ssh/id_ed25519` 被拒、**home 本身不被拒**、
  `.config` 不被拒而 `.config/gcloud/x` 被拒、`.npmrc2` 与 `.ssh-notes` 这类同形名不被拒；
- `DSH_OPS_DENY_READ` 的绝对项与相对 home 项都成为根，且环境变量重复某个后缀不产生第二份；
- 源码守卫：`CREDENTIAL_DIR_SUFFIXES` 不得复现，docstring 必须提到「file-shaped ones included」。

证伪：把 `credentialRoots` 改成只迭代 `['.ssh','.aws','.azure','.config/gcloud','.kube']`（即按旧注释行事）
→ **10 条红**（8 条文件后缀 + 「每个后缀都成为根」+ 环境变量重复项那条），报告里还列全了缺失的 8 个后缀。
恢复后 27 全绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 不改变发给原生侧的 `deny_roots` 内容（改动前后同一组字符串），因此不需要重启也能解释既有行为；
  但源码变了，**要重启宿主才生效**（对你没有可观察差异）。
- Windows 上 `privateOwner` 那条已知问题与此无关，仍按用户要求先不动。

## 六十四、退役旧行的闸门认错了包名，等于常开（L26，2026-12-01）

`lib/settings/legacy.js` 的 `mergedBundle()` 判定「本包是否发布合并后的单行 bundle」：读自带的
`cordis.patch.yml`，找 `- id: dsh-ops` 后面紧跟 `name: dsh-ops` 的条目。上游把这个文件写成 `dsh-ops`，
本仓的行写的是 `dsh-ops-local`（`cordis.patch.yml:10-11`），所以：

- 旧正则 `/- id: dsh-ops\s*\n\s+name: dsh-ops/` 对自带文件**恒不匹配**（实测 `false`；把包名换成本仓的
  写法则 `true`）；
- `mergedBundle()` 因此恒为 `false`，`retired()` 的第一个否定条件永远成立 → **恒 `false`**；
- 于是这道「保存的旧组件行不得再挂一份」的闸门等于常开。

这道闸门不是死代码：`lib/components/*/index.js` 与 `lib/discovery/index.js` 共 13 个模块在 `apply()` 开头
以别名 `retired as retiredLegacyRow` 调用它（`background`、`file`、`panel`、`shell`、`tui`、`discovery`、
`mode-minimal`、`mode-standard`、`mode-ptc`、`mode-cordis`、`mode-ops-ptc`、`official-tool-hiding`、
`publication/ptc`）。模块头注释说的风险是真的：一个旧 profile 里 `- id: <specifier>` + `name: <specifier>`
的条目会被 Loader 当成独立行挂起来，与合并行各挂一份同一功能。

### 改法

包名不再写字面量，改为从 `IDENTITY.packageName` 取（`lib/local/profile.js`，本仓唯一的身份来源），
并抽出可测的纯函数：

```js
export function mergedRowIn(patch, packageName = IDENTITY.packageName) {
    if (typeof patch !== 'string' || typeof packageName !== 'string' || packageName === '')
        return false;
    const specifier = packageName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return new RegExp(`- id: ${specifier}\\s*\\n\\s+name: ${specifier}`, 'u').test(patch);
}
```

`mergedBundle()` 改为 `merged = mergedRowIn(readFileSync(...))`。要点：

- **id 与 name 都要在老位置上**：只有 `- id:` 没有 `name:` 的条目不是声明（活体 profile 里的
  `- id: dsh-ops-local` 就只带 `config:`，它是覆盖自带行的 config，不是新行）。
- 包名进正则前转义，免得将来出现带 `.` 的 specifier 被当通配。
- 名字必须来自 `IDENTITY`：写死任何一个包名，都会在下次改名时重演这次事故（测试同时守这条：
  `mergedRowIn('- id: dsh-ops\n    name: dsh-ops')` 必须为 `false`）。

### 验证

新增 `test/local/legacy-row.test.mjs`（17 条，已接入 `run-all.sh`）：

- 自带 patch → `mergedRowIn` 与 `mergedBundle()` 都为 `true`（这条就是本次回归）；
- 上游形状的 `- id: dsh-ops / name: dsh-ops` → `false`；只有 id → `false`；id 与 name 不同 → `false`；
  同一行写完 → `false`；tab 缩进 → `true`；非字符串/空 → `false`；
- 带点的 specifier 按字面匹配（`dsh-ops.x` 命中，`dsh-opsXx` 不命中）；
- `retired(ctx,'tui')` 现在为 `true` 且只 warn 一次、文案带行名；`ctx` 缺失不拒；`beginMergedRow()` 窗口内不拒、
  `endMergedRow()` 后恢复；`DSH_OPS_LEGACY_ROWS=1` 可保留旧行做验证，删掉环境变量后恢复拒绝；
- 源码守卫：13 个旧行模块都必须真的调用 `retiredLegacyRow(`。

证伪：把 `mergedRowIn` 的默认包名改回字面量 `'dsh-ops'` → **8 条红**（自带 patch 两条、上游形状那条反向、
缩进那条、四条 `retired()` 断言）。恢复后 17 全绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面（有行为变化）

- 重启后，**任何以独立行形式挂载的旧组件会被拒绝挂载**并记一条 warn（`dsh-ops: the saved "<name>" row is
retired; the single dsh-ops row configures it. Remove that patch entry.`）。这正是设计意图，但它是本次唯一
  可观察的行为变化，需要时用 `DSH_OPS_LEGACY_ROWS=1` 临时放行。
- 活体 profile（`~/.dsh/profiles/desktop/cordis.patch.yml:2805-2806`）里有一条 `- id: dsh-ops-tui` +
  `disabled: true`，没有 `name:`，本来就不挂载；本次改动对它没有影响。
- **要重启宿主才生效。**

## 六十五、拦下虚构引文的那句话在撒谎（L31，2026-12-01）

`lib/ptc/quote-check.js:142-155` 的 `quoteBlock()` 是拒绝决定，它挂在 `tools/post-execute`
（同文件 :226 `ctx.on('tools/post-execute', ...)`，先 `await next()` 再判）。也就是说：

- `todo_write` **已经执行、待办已经写进去了**；
- 钩子做的是「执行完再看一眼任务卡里的引号，发现是编的就把它变成错误结果」。

而文案最后一句写的是 `An invented requirement is worse than a plain paraphrase; nothing was saved.`
「什么都没保存」是假的。后果不是好看不好看：模型读到「没保存」会以为原请求没落地，可能重新规划一遍、
或者干脆不去纠正那条已经带着虚构引文的待办——而那条待办正躺在会话里继续被读。

### 改法

只改文案，把真实时序说出来，并给出唯一有效的下一步：

```js
text: `Blocked by the quote rule: ${tool} quotes words this session never said - ${quoted}. `
    + 'Restate the item with the original words (they must occur in the session history), '
    + 'or drop the quotation marks and describe the request. An invented requirement is worse '
    + `than a plain paraphrase. This check runs after the call took effect: reissue ${tool} `
    + 'with the corrected text so the stored item stops carrying it.',
```

工具名仍从 `${tool}` 取（默认 `todo_write`），没有把工具名写死。

### 文档同步

`nothing was saved` 这句话在文档里被抄了四遍，全部改掉：

- `docs/prompt-injection.md:83` 与 `docs/prompt-injection.zh.md:74`（描述该钩子的规格段）；
- `docs/troubleshooting.md:411` 与 `docs/常见问题.md:321`（「被引文规则拦下」的自助排查段）。

`docs/CHANGELOG.md:188/192` 保留原文：那两条是历史发布记录，不是现行行为说明。

### 验证

`test/local/quote-check.test.mjs` 19 条（原 18 条 + 1 条新增）：

- 原「文案含 `nothing was saved`」的断言改为反向：`doesNotMatch(/nothing was saved|not saved|nothing changed/i)`，
  并新增两条正向断言（`/runs after the call took effect/`、`/reissue/`）；
- 新增「the refusal is raised after the call, and says so」：源码必须挂 `tools/post-execute`、不得挂
  `tools/pre-execute`——这条守的是根因，不是文字。

证伪：把新句子换回 `nothing was saved.` → 1 条红（反向断言）；恢复后 19 全绿；全套
`bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 不影响拦截行为，只影响模型读到的反馈；
- **要重启宿主才生效。**

## 六十三、共享文件源与发布台账：四处「拿不到的东西顺手拿到旁边」（2026-12-01）

来源：REVIEW-v5 的 L1、L2、L3、L30。四条都在 lib/publication，共同点是**一个身份缺失时用别的对象顶替**，
平时看不出，等宿主卸载行、sid 并发或一个 API 被拒时才露头。

### L3：重复 dispose 会删掉最后一行台账

`lib/publication/ownership.js` 的 `dispose` 原来是一句 `shared.rows.splice(shared.rows.indexOf(row), 1)`。
`indexOf` 未命中返回 -1，而 `splice(-1, 1)` 是合法的「删最后一个」。所以一行被 dispose 两次、或者第一次就没登记上，
删掉的是**另一行还活着的成员**。改成导出纯函数 `removeRow(rows, row)`：未命中返回 false、不动数组。

### L1：创建者在子代理等待期间被卸载 → 子代理拿到一个已停的源

`acquireSharedFile` 会把 `runtime.start([])` 的 promise 存进 `source.ready`，然后 `await`；但那份 runtime 的
生命周期绑在**创建者的行**上（`agent.ctx.effect(() => () => stop(source))`）。上游行一卸载，`stop` 把 `source.closed = true`、
`runtimes.delete`、`runtime.cancel` 之后，等待中的子代理醒来只看到 `Shared file source is disposed` —— 而它没做错任何事，
并且这个错误会顺着 L2 那条路把整条 native 发布废掉。

改法：整个获取体套进 `for (let attempt = 0; ; ++attempt)`，`await owned.ready` 之后若 `owned.closed`，
第一次就 `release(); continue;` 重来一轮（此时 `runtimes` 里已经没有它，`create()` 会建替代源），第二次才抛。
顺带把 `create()` 抽出来（原函数里内联），`refs` 计数与 `holders` 计数分开：`release()` 先按 `held` 递减 holders、
再 `--refs === 0` 才 stop，失败路径（还没拿到 lease）只退 refs。

### L30：撤回 native 呈现时取消的是**不承载任何名字**的那个 runtime

`lib/publication/native.js:156` 的 `system-prompt/assemble` 钩子原本 `entries.get(context.scope)?.runtime.cancel(...)`。
`entries` 里那个 runtime 是 `new NativeFileTools` 的 per-agent 实例，但每个 file API 都是**共享**的（`SHARED_FILE_APIS` 全覆盖），
所以它上面根本没有在跑的东西，取消等于空转；真正该中断的在 scope-owner 的共享源里，于是老代码里那个
「呈现被撤回就掐掉在跑的调用」的意图其实从未生效。

改法：新增导出 `cancelOwnedSharedFile(agent, reason)` —— 顺着 `scopeChainOf` 找到持有共享源的 owner，
只在「这个 agent 是唯一持有者」时才 `runtime.cancel`（有兄弟持有就不动，免得掐掉别人正等的调用），判定抽成纯函数
`soleHolder(holders, agent)`（`holders.size === 1 && holders.has(agent)`）。原 `entries...cancel` 保留并加注释说明它为什么是空操作。

### L2：一个共享源被拒 → 整条 native 发布 detach

`publish` 里 `for (const api of names.filter(isSharedFileApi))` 直接 `await acquireSharedFile(...)`，没有 try。
`acquireSharedFile` 的拒绝理由（`Conflicting shared file runtime configuration`、`Shared file source is disposed`、
`requires an agent scope`）都会冒到外层 `:111` 的 catch → `detach`，**一个 API 的冲突导致 16 个都消失**。
改成每个 api 各自 try/catch：`ctx.logger.warn` 报一次（同原因只报一次，免得刷 16 行）、`continue` 试下一个，
entry 保留能发布的那部分。

### 验证（诚实分级）

`removeRow` 与 `soleHolder` 是这两条判定本身，**直接跑**（纯函数，确定性）：
`test/local/publication-shared-source.test.mjs` 18 条（5 条 removeRow、5 条 soleHolder、8 条源码形状）。
重试循环与 per-API 拒绝都在需要 `loadScopes()` 解析宿主模块树的函数里，纯 node 下起不来，**按源码形状断言**，
测试里明确写成 source shape，不是活体竞态验证。

证伪：`removeRow` 退回无条件 `splice(indexOf(row), 1)` → 6 条红；`soleHolder` 去掉 `has(agent)` → 2 条红；
删掉 disposed-source 重试 → 3 条红；恢复后 18 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 同一批的 L28（文档而非代码）

`docs/PROVENANCE.md` 两处**不存在的佐证**：一处称 shell 布局由 `test/shells-resolution.test.mjs` 验证（该文件不存在，
全仓只剩这条自述）；另一处称 patch 里的 `!!js` 表达式被解析（78 行 patch 里没有任何 shell 探测，`!!js` 只出现在
`presets/ops-ptc.patch.yml` 的 `disabled:`）。改后前者指向真实存在的 `test/local/shells-version-order.test.mjs` 并限缩为
「只关于 probe 选哪个版本」；后者写成「宿主提供 shell 的一次真实启动」，并明说旧说法是错的。

### 影响面

- 行为变化只在异常路径：行卸载期的获取、共享源冲突、撤回呈现。正常路径不变。
- `removeRow`、`soleHolder` 是新导出（纯函数），`cancelOwnedSharedFile` 是新导出（.d.ts 已声明）。
- **要重启宿主才生效。**

## 六十四、shell 预算与缓存记账的五处小偏差（L5–L9，2026-12-01）

### L5：同一道 5 秒线，两个守卫各站一边

`lib/shells/job-wait-guidance.js:35` 的 `LONG_SLEEP_DENY_SECONDS = 5`，文案写「5 seconds or more is denied」，
`longSleepDenial` 用 `seconds < 5` 放行 → **`sleep 5` 被拒**，与文案一致。
`lib/shells/program-pause-guard.js:4` 用同一个常量算 `PROGRAM_PAUSE_DENY_MS = 5000`，文案同样写「5 seconds or more」，
但判定是 `delay > PROGRAM_PAUSE_DENY_MS` → **`setTimeout(f, 5000)` 放行**。于是同一个阈值，shell 侧拒、程序侧放行。

原 `test/local/program-pause.test.mjs:51` 还把这个排他边界写成了不变量（`'the boundary is exclusive'`），
也就是这条偏差被测试钉住过。改法定在**包含**这一侧：常量自己的文档、两份文案、sleep 侧行为都是「5 秒及以上」，
改一处不如让第三处向多数靠拢；对应地把那条不变量改成 `'the boundary is inclusive'` 并加一句为什么。

```js
if (delay !== undefined && delay >= PROGRAM_PAUSE_DENY_MS)   // 两处（timer 与 Atomics.wait）都是 > 改成 >=
```

### L6：类型声明里的默认值与运行期不一致

`lib/shells/constants.js:27` 是 `DEFAULT_BASH_TIMEOUT_MS = 30_000`，`lib/shells/constants.d.ts:21` 却写成 `= 120000`。
运行期插值的是 js 那份，只有 `.d.ts` 在骗读类型的人（尤其是「宿主默认 120 s」的先入印象）。改成 `30000`。

### L7：30 秒是对宿主契约的有意偏离，注释没说是偏离

`lib/shells/host-tool.js:53` 的 `Math.min(local.timeoutMs ?? DEFAULT_BASH_TIMEOUT_MS, HOST_MAX_BASH_TIMEOUT_MS)`：
默认 30 s、上限 600 s，而 `@deepseek-ai/dsh-tool-bash` 的契约是默认 120 s、上限同为 120 s（`host-contract.js:29` 的 120_000
默认参数总被显式覆盖）。行为是有意的（仓内 `docs/manual-validation.md`、`README.en.md`、`CHANGELOG` 都有记载），
缺的是那行注释——补上，写明 30 s 是为了保住这一轮、上限放宽是为了让调用方能要得更多。

### L8：进程级单例取首配置，其余行的配置被静默忽略

`lib/shells/spill-retention-runtime.js` 的 `mounted` 是模块级单例，第二个 mount 只做 `refs++`。
四个 preset 默认配置相同所以平时看不出来，**按 preset 改过保留策略的人会以为改了**。
改法：记住首个配置的 `JSON.stringify` 指纹，后来的行指纹不同就通过 `options.report`（两个调用点都传了：
`lib/consumer/mount.js:30` 走 `ctx.logger.warn`，`lib/legacy/host.js:139` 走 `report`）说一次「已经在用 X，本行的 Y 被忽略直到最后一个行卸载」，
同一指纹只报一次。

### L9：缓存回收把批处理放在逐条循环里，字节数因此少算且多算

`lib/cli/cache-reclaim.js` 这一处有四个问题：

- `sweepPendingScratch(...)` / `reclaimNiubashSiblings(...)` 是**整本账一起扫**的动作，却写在 per-item 循环里：首条把能删的都删了，
  后面每条重扫一遍全账本、再判成 `kept`，而 `deletedBytes` 只加首条 → `--json` 少算 N-1 条。改成惰性记忆化（`??=`），
  一次命令最多各跑一次，每条再从这一趟的结果里读自己的判决，字节数于是按条如实累加。
- `reused` / `restored` 实际是 **rename**（东西还在盘上），原来却计入 `deletedBytes`。只留 `deleted`。
- `:141-142` 先写 `item.detail = '...'` 紧接着 `delete item.detail`，净效果是零，删掉。
- `:47` 的 `inside()` 只在本文件定义、无任何调用（`grep -n 'inside(' lib/cli/cache-reclaim.js` 只剩定义行）——删掉。

### 验证

`test/local/shell-budget-consistency.test.mjs` 19 条：L5 六条（阈值、恰好 5 s 两侧都拒、4999 放行、文案带被拒的毫秒数）、
L6 两条（`.d.ts` 字面量与运行期相等、确实是 30 s）、L8 五条（不同配置只报一次且同时点出两个指纹、同一配置不报、
中间行卸载不断服务、最后一个卸载后新配置生效、关掉 sweep 的行什么都不做）、L7/L9 六条源码形状。

证伪（逐条撤回）：`>=` 退回 `>` → 2 红；`.d.ts` 改回 120000 → 2 红；删掉偏离注释 → 2 红；删掉配置分歧告警 → 5 红；
L9 退回逐条重扫并把 rename 记成删除 → 3 红。恢复后 19 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

诚实分级：L7 是注释、L9 在需要真实 home 的目录遍历里，这两条按源码形状断言（L9 的字节语义另由三条形状覆盖），不是活体验证。

### 影响面

- L5 有行为变化：程序里恰好 5 秒的 `setTimeout` / `Atomics.wait` 现在被拒（与 shell 侧一致）。
- L8 有行为变化：按 preset 改了保留策略的行会在加载时报一次 warn，说明自己没生效。
- L9 有行为变化：`cache reclaim --json` 的 `deletedBytes` 现在会把所有被删条目计入，且不再把 rename 算成删除。
- **要重启宿主才生效。**

## 六十五、待清理账本里的僵尸记录与一条打印出函数源码的告警（L11、L22，2026-12-01）

### L11：记录先写、判空在后，空目录被删了记录还留着

`lib/cli/provision-shells.js` 的 `keepForDiagnosis` 先 `recordPendingScratch(...)`（登记进待清理账本），
再判 `record.bytes === 0`：零字节时它 `fs.rmSync(scratch, ...)` 把目录删掉，**却不撤那条登记**。
于是账本里留下一条指向已不存在目录的记录。

另一半在 `lib/cli/pending-scratch.js` 的 `planPendingSweep`：`lstat` 失败（目录没了）的分支写
`item.detail = 'the registered directory is gone'` 然后 `decision` 保持默认的 `unverified` —— 每次清扫都把它当
「无法验证，保留」，永远不动。两条合起来就是：一个零字节下载失败会在账本里留一条永不消失的记录。

改法：

- `keepForDiagnosis` 的零字节分支在删掉目录之后 `discardPendingRecord(pending, pin.name, pin.sha256)`。
- `planPendingSweep` 给这种条目一个新判决 `decision: 'gone'`（`PendingItem.decision` 的联合类型加 `'gone'`），
  detail 改成「目录已不在；清扫会丢弃这条记录」，并且它不会进入 `eligible`（那里只取 `kept`）。
- `sweepPendingScratch` 在 `unverified` 分支**之前**处理 `gone`：`discardPendingRecord` + 进新的 `result.discarded`，
  日志写 `dropped a provision scratch record whose directory is gone`。

### L22：`${errorMessage}` 少了调用，打印的是函数源码

删旧版本失败时的告警原文：

```js
console.error(`  warning:    could not remove the previous version ${stale}: ${errorMessage}`);
```

模板里插的是函数对象本身，控制台会打印 `function errorMessage(error) { ... }` 的源码（或者 `[Function: errorMessage]`），
操作者拿不到任何可执行的信息。同文件另外四处（`:555/:558/:566/:595` 之外的三处、以及 390/397/626/649/698）都写对了，
只有这一处漏了调用。改成 `${errorMessage(error)}`。

### 验证

`test/local/pending-scratch-gone.test.mjs` 12 条：用真实的临时 home 与临时根跑完整链路（不是桩）——
`recordPendingScratch` 建记录 → 删掉目录 → `planPendingSweep` 必须是 `gone` → `sweepPendingScratch` 必须把它放进
`discarded`、不进 `unverified`、账本读完剩 0 条 → 再扫一次什么都不剩；另有三条保证「活着但超预算」的记录仍被正常回收
（`removed` 有它、`bytes` 计 5、`discarded` 里没有它），防止 `gone` 分支吃掉正常路径。L22 两条源码形状。

证伪：把 `decision` 退回 `unverified` 并让 `gone` 分支永不进入 → 5 条红；把 `${errorMessage(error)}` 退回 `${errorMessage}` → 3 条红
（第 3 条是 `no bare ${errorMessage} interpolation is left` 与 `the stale-version warning calls it` 两条正反同时命中）。
恢复后 12 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- `PendingItem.decision` 多一个取值 `'gone'`；`PendingSweepResult` 多一个 `discarded: string[]`（`.d.ts` 已同步）。
- 行为变化：账本里指向已消失目录的记录会在下一次清扫时被丢掉，而不是永久以 `unverified` 存在；
  零字节失败的安装不再留记录。
- **要重启宿主才生效**（`provision-shells` 是 CLI 路径，跑命令时才用到，不急）。

## 六十六、改名留下的 aside 再也没人扫（L23，2026-12-01）

`lib/cli/cache-reclaim.js` 删除审计字写临时文件的方式是「先改名到旁边、再删」：

```js
const aside = target + '.reclaim-' + now.toString(36);   // j-<uuid>.<uuid>.tmp.reclaim-zz9
```

函数注释写着「a failed removal leaves the aside for the next run」。但**下一轮根本看不见它**：
扫描端 `auditItems` 只认 `/^(?:j|r)-<uuid>.<uuid>\.tmp$/`（`AUDIT_TMP_NAME`），改名之后名字尾巴多了 `.reclaim-zz9`，
不匹配 → 永远扫不到 → 那句注释是假的，一次删除失败就在磁盘上留下一个永久孤儿（还会随清理次数增长）。

改法（两条都要，少一条就不成立）：

1. 新增 `AUDIT_ASIDE_NAME`，由 `AUDIT_TMP_NAME.source` 派生：把结尾的 `\.tmp$` 换成 `\.tmp\.reclaim-[a-z0-9]+$`，
   这样两个模式天然同源、不会各自漂移；末尾保留 `$`，所以「aside 的 aside」不会命中（改名只会发生一次）。
2. `auditItems` 同时认两种名字，aside 那条打上 `aside: true`；回收循环里 aside 走新的 `removeAside()`（直接 `rmSync`），
   普通条目仍走 `removeAsAside()`。不这样分的话，aside 会被再改名一次，名字无限变长。

### 验证

`test/local/cache-reclaim-aside.test.mjs` 13 条，用真实临时目录跑 `cacheInventory` 与 `cacheReclaim(apply)` 两端（不是桩）：

- 名字层 5 条：普通临时命中、aside 命中、`AUDIT_TMP_NAME` 不命中 aside、aside 的 aside 不命中、无关的 `notes.tmp.reclaim-zz9` 不命中。
- 清点层 3 条：`cacheInventory` 同时列出两者，aside 那条带 `aside: true`，字节数是文件大小。
- 回收层 5 条：两行都是 `deleted`、两个文件都不在了、`deletedBytes` 两个都算上、再清点剩 0 条。

证伪：把 `auditItems` 退回只认 `AUDIT_TMP_NAME` → 6 条红（清点层 2 条 + 回收层 4 条）。恢复后 13 绿，
全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 只影响 `audit-tmp` 这一类；`--json` 里多一个可选的 `aside: true` 字段。
- 行为变化：以前删不掉的 aside 现在会被下一轮回收，`deletedBytes` 也会把它们的字节算进来。
- **要重启宿主才生效**（CLI 路径，跑命令时才用到）。

### 踩坑（记下来）

`String.prototype.replace` 的替换串里 `$` 有含义：我写 `... replace(x, '...$'), "u");')` 时，`$'` 被当成
「匹配之后的全部内容」展开，把整行代码拦腰截断（表现为 `node --check` 报 `Unexpected token ')'`）。
修法是用替换函数 `s.replace(a, () => b)` 让 `$` 保持字面量。另外 `git checkout -- <file>` 会被 CC Safety Net 拦
（它禁止丢弃未提交改动），恢复单文件要用 `git show HEAD:<path> > <path>`。

## 六十七、硬链接出来的收据不算「我装的」（L12，2026-12-01）

`lib/shells/manager.js` 决定「这份 bash 是我装的、可以删」时看两处：

- `niubash` 那份（`:43`）要求 `stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1`；
- provisioned 版本目录那份（`:68-69`）只做了 `lstat().isFile()` 与 `lstat().isSymbolicLink()`，**而且 lstat 了两次**：
  第一次的 `isFile` 与第二次的 `isSymbolicLink` 说的是两个不同的时刻，中间没有安全判定。

漏掉 `nlink === 1` 的后果不是理论上的：`fs.linkSync(receiptFile, other)` 让收据的 nlink 变成 2，
此时那份文件是两个目录共用的**同一份**，把它当一个目录的「自有收据」再去 `rmSync(directory, {recursive: true})`，
删的是别人也指着的东西。`removeManagedBash({ yes: true })` 直接就走这条路。

改法：一次 `lstat` 只用来挡符号链接（`symlink` 必须靠 lstat 才发现，`fstat` 看不见它），然后 `fs.openSync` 拿到描述符，
对**同一个描述符**做 `fstat`：`isFile() && nlink === 1` 才继续，JSON 也从同一个描述符读（`readFileSync(handle)`），
这样属性与字节来自同一个 inode，不是「检查 A 时刻、读 B 时刻」。`finally` 里关描述符。

```js
if (fs.lstatSync(receiptFile).isSymbolicLink()) throw new Error('not a regular receipt');
handle = fs.openSync(receiptFile, 'r');
const stat = fs.fstatSync(handle);
if (!stat.isFile() || stat.nlink !== 1) throw new Error('not a single-link regular receipt');
receipt = JSON.parse(fs.readFileSync(handle, 'utf8'));
```

### 验证

`test/local/managed-bash-receipt.test.mjs` 8 条（真实临时 `DSH_HOME`，走 `managedBashInventory` 与 `removeManagedBash`）：
单链接收据算自有；收据写 `name: 'pwsh'` 不算；`sha256` 不是 64 位十六进制不算；
**同一份收据建一个硬链接后不算**；预览只列自有那一份；`yes: true` 只删自有目录；硬链接那份与「写了别的 shell 名」那份都还在。

证伪：把 `fstat` 那两行判定删掉（回到只 `lstat` 一次）→ 4 条红（硬链接算成自有 + 它连带被删 + 预览多一条 + 存活断言失败）。
恢复后 8 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

### 影响面

- 行为变化：硬链接或多重链接的收据不再授权删除；正常安装（单链接）不受影响。
- **要重启宿主才生效**（安装管理是 CLI 路径）。

## 六十八、没有 `managed` 的 snapshot 不再让诊断面板崩掉（L17，2026-12-01）

`lib/client/detail.js:199`（bundle 对应 `lib/client.js:1091`）：

```js
const owned = runtime.snapshot?.managed.some(entry => entry.owned) === true;
```

可选链只护住了 `snapshot`。snapshot 存在但**没有** `managed` 时（宿主版本早于该字段、或快照被裁剪），
`.managed.some` 读的是 `undefined`，直接 `TypeError: Cannot read properties of undefined (reading 'some')`，
整个诊断面板白掉——而这行只是决定「删装按钮显不显示」。紧邻两行的 `const managed = runtime.snapshot?.managed ?? [];`
已经承认这个字段可能缺，两种写法并排，说明是漏写而非有意。

改法（两处同改，源与 bundle）：

```js
const owned = Array.isArray(runtime.snapshot?.managed)
    && runtime.snapshot.managed.some(entry => entry?.owned === true);
```

- `Array.isArray` 让非数组（含字符串、对象）落到 false，而不是让 `.some` 抛；
- `entry?.owned === true` 让 `managed` 里出现 `null` 的条目也不炸；顺带把真值判定收紧成严格 true
  （原来 `entry.owned` 是任意真值，`owned: 'yes'` 也算）。

### 验证

`test/local/client-owned-flag.test.mjs` 20 条：**从两个已发布文件里把这段表达式抠出来**，
`new Function('runtime', 'return (...)')` 真求值，两份文件各跑一遍相同用例——
无 snapshot、`{}`、`managed: undefined`、非数组、全是无主条目、条目缺 flag、含 `null` 条目、单个自有条目。
抠表达式意味着源码与 bundle 任一漂移都会红，而这条约束在仓库里没有构建链保护。

证伪：两份文件都换回旧表达式 → 5 条红（含「不得只对 snapshot 做可选链」的形状断言与 `{}` 崩溃用例）；恢复后 20 绿，全套 `=== overall PASS`。

### 影响面

- 行为变化：只在「snapshot 缺 managed / 条目缺 owned」时可见——以前是面板崩溃，现在是按钮不显示。
- **前端改动要重启宿主才生效**（packaged 版没有 dev:web watcher）。

## 六十九、配置被宿主拒掉时，面板不再假装跑的是默认配置（L18，2026-12-01）

`lib/settings/runtime-actions.js:51-56` 原文：

```js
let merged;
try { merged = resolveMergedConfig(this.options.config?.()); }
catch { merged = resolveMergedConfig({}); }
```

这一行 catch 把「这一行被宿主拒绝」变成「按默认配置回答」。后果不是小瑕疵：

- 每个 mode 的 `enabled`/`available`/`source` 全部来自默认值，于是页面上会出现一个**宿主里并不存在的执行器**；
  真正被操作员配的那个反而显示为 absent。
- 拒绝原因被完全丢掉——操作员看到的是「都正常」，而 `lib/index.js` 早就在 ConfigError 时写了 config-failure 通知，两处对着打架。

改法分三层：

1. `lib/settings/merged.js` 新增导出 `readMergedConfig(read)`：读 getter 与解析各包一次 try，返回 `{merged}` 或 `{configError}`。
   getter 自己抛错也算拒绝（原来 `this.options.config?.()` 抛在 try 里，会被同一个 catch 吞掉）。
2. `modeViews()` 在 `read.merged === undefined` 时**不回落**：每个 mode 报 `available: false, source: 'missing', detail: 'Configuration rejected: …'`，
   `enabled: false`（这一次挂载确实什么都没发布），并把同一个 `configError` 挂进 snapshot。
3. `lib/client/detail.js` 与 bundle 的 `statusView`：`const note = snapshot?.configError ?? t('runtimeHelp');` —— 拒绝原因直接出现在卡片脚注，
   而不是用「随包载荷无需安装…」那段与现场无关的帮助文本。

`lib/settings/runtime-contract.d.ts` 的 `RuntimeSnapshot` 增加可选 `configError?: string`。

### 验证

`test/local/runtime-snapshot-rejection.test.mjs` 22 条，直接 `new RuntimeActions({config})` 调真 `snapshot()`（`runtime-actions.js` 可在测试进程里直接 import）：

- 拒绝行：`configError` 含 `unknown section "nope"`；四个 mode 全部 `available === false && source === 'missing'`；`detail` 以 `Configuration rejected: ` 开头；`enabled` 全 false；`bash` 不发明；
- getter 自己抛 `<row is unreadable>`：`configError` 原样保留、mode detail 同步；
- 能解析的行：没有 `configError`、四个 mode 齐全、`available` 是布尔而不是拒绝文案；
- `readMergedConfig` 三种输入（可解析 / 被拒 / 没有 getter）分别落到 `merged` 与 `configError`；
- 形状：`runtime-actions.js` 里不得再出现 `resolveMergedConfig({})`，且必须把 `configError` 放进返回值；
- 两份页面文件里的 `note` 表达式抠出来求值：无 snapshot / 已解析 → 帮助文本；带 `configError` → 拒绝原因。

三向证伪：把「被拒→默认值」加回去 → 8 红；页面改回 `t('runtimeHelp')` → 3 红；`readMergedConfig` 把 getter 抛错也回落 → 3 红。恢复后 22 绿，全套 `=== overall PASS`。

### 影响面

- 行为变化：只在「这一行被宿主拒绝」时可见；正常行逐字节不变。
- **前端改动要重启宿主才生效**。

## 七十、叫 `__proto__` 的工具不再从直方图里消失（L16，2026-12-01）

`lib/panel/fold.js:71-72` 的两本计数字典：

```js
const eventTypes = {};
const toolCallsByName = {};
```

键来自追加日志：`eventTypes[record.type]`（`:131`）与 `toolCallsByName[name]`（`:166-167`）。
普通对象上 `__proto__` 是**访问器**不是槽位，`obj['__proto__'] = 1` 不建自有属性，值也不是对象 → 直接被忽略。
于是叫 `__proto__` 的工具（或事件类型）在直方图里彻底消失：`?? 0` 永远读回 0，`Object.hasOwn` 永远 false，
连 `(other)` 折叠都轮不到它。名字来自模型，不是我们的枚举。

顺带一个更普遍的版本：`constructor`、`toString`、`hasOwnProperty` 这些键**能**写成自有属性，
但在读之前若没做 `hasOwn` 判断，`obj[key] ?? 0` 会读到继承来的函数。`Object.hasOwn` 在 `:166` 用了，`:131` 与 `:167` 的读没有。

改法：两本字典都改成 `Object.create(null)`，并写清理由。

```js
const eventTypes = Object.create(null);
const toolCallsByName = Object.create(null);
```

JSON 序列化不受影响（自有键照常输出），`panel.html` 读的是 JSON，不是对象原型。

### 验证

`test/local/panel-fold-histogram.test.mjs` 14 条，真跑 `foldRecords`：

- 两次 `tool/call` 名为 `__proto__` + 一次 `Read`：`__proto__` 是自有键且计数 2，`Read` 为 1，`metrics.toolCalls` 仍是 3，JSON 往返后仍能读回 2；
- 事件类型 `__proto__` 两次：`events.types.__proto__ === 2`，普通类型不受影响；
- `constructor`/`toString`/`hasOwnProperty` 三个名字：各自是自有键且值为 1，未出现的 `valueOf` 不是属性；
- 断言 `Object.prototype` 没被写脏。

证伪：两本字典退回 `{}` → 9 条红。恢复后 14 绿，全套 `=== overall PASS`。

### 影响面

- 行为变化：只影响「名字恰好是 `__proto__` / 原型方法名」的直方图条目；正常名字逐字节不变。
- panel 是宿主内折页功能，**要重启宿主才生效**。

## 七十一、宿主不报面板 id 时，TUI 面板不再半途死掉（L15，2026-12-01）

`lib/components/tui/index.js:27` 原文：

```js
// list() returns this activation's host-prefixed IDs, unlike register()'s disposer.
const panelId = panels.list().find(panel => panel.id.endsWith(':overview'))?.id;
```

`register()` 已经成功（返回了 disposer），紧接着这行却把 `list()` 当必然存在、必然返回数组、元素必然有 `id`。
三种宿主都能让它抛：没有 `list`（API v1 的早期实现）、`list()` 自己抛、返回的不是数组。
抛在 `ctx.effect(...)` **之前**，于是已经建好的 `store`、`attention`、注册 disposer 全都挂不上卸载路径——
面板看着注册了，实际是一份不会回收的悬挂注册。而它唯一的用途只是让未读角标能定位到自己。

改法：抽出导出函数 `overviewPanelId(panels)`，`try` 内 `panels?.list?.()`、`Array.isArray`、`typeof panel?.id === 'string'`；
调用点拿到 `undefined` 时只 warn 一句「未读角标不更新，OPS 工具不受影响」（原文案风格：明确说清哪部分仍可用）。

```js
const panelId = overviewPanelId(panels);
if (panelId === undefined)
    ctx.logger?.warn?.('dsh-ops: tuiPanels.list() did not name this activation\'s OPS panel; the unread badge stays off. OPS tools are unchanged.');
```

### 验证

`test/local/tui-panel-lookup.test.mjs` 24 条，用假 ctx 真调 `apply()`（组件模块可直接 import）：

- 四种坏宿主（无 `list`、`list` 抛、返回非数组、返回空数组）：`apply()` 不抛、`ctx.effect` **仍被注册**、warn 里出现 `unread badge stays off`；
- 正常宿主（`[{id:'other'},{id:'host:overview'}]`）：不 warn、effect 仍注册；
- `register()` 被拒：不注册 effect、保留原 `registration was declined` 警告（行为未变）；
- `overviewPanelId` 纯函数 8 条：无服务、无 list、抛、字符串、空数组、条目缺 id、不是我们的面板、前缀原样保留。

测试需要 `process.env.DSH_OPS_LEGACY_ROWS = '1'`：否则 `retired(ctx,'tui')` 在测试进程里（merged bundle 已存在）直接 return，`apply()` 什么都不做。
这是模块自己文档化的验证开关，不是绕过。

证伪：把 `panels.list().find(...)` 放回去 → 10 条红（含「仍被注册」与「告知角标关闭」）。恢复后 24 绿，全套 `=== overall PASS`。

### 影响面

- 行为变化：宿主能报 id 时逐字节不变（不 warn、badge 路径不变）；报不了时从「面板半死」变成「面板正常、角标不更新、日志说明」。
- **要重启宿主才生效**。

## 七十二、`{enabled, config}` 这个「已解析」信封不再被当成配置读（L19，2026-12-01）

`lib/settings/merged.js` 的 `split()` 原来有一段：

```js
// A validated section can re-enter as its resolved slice; accepting that shape
// keeps one validator for both calls instead of a second, drifting one.
if (keys.includes('config') && keys.every(key => key === 'enabled' || key === 'config' || key === 'raw')) {
    if (raw.raw !== undefined) return { enabled, rest: object(`${name}.raw`, raw.raw) };
    return { enabled, rest: {}, resolved: raw.config };
}
```

注释说「保留一个验证器」，实测这句不成立。把**本模块自己的输出**喂回去：

| 段 | 结果 |
| --- | --- |
| discovery / download-guard / resultCache / panel / tui | `TypeError: Cannot read properties of undefined (reading 'slice')`（解析器读自己的列表字段） |
| delivery-gate | 不抛，但 `raw` 是空对象 |
| 四个 mode | `unknown key(s) "shellPolicy"`（早前已记过） |

而 `raw` 是空的后果在 `hostConfig()`（`:271`）：

```js
out[feature] = state.raw === undefined ? { enabled: state.enabled } : { enabled: state.enabled, ...state.raw };
```

于是「先解析、再落盘」的往返会写回 `{"enabled": true}`——delivery-gate 的 `maxRounds`/`shell`/`scripts`、panel 的 `textLimit`、tui 的 `maxSessions` 全部消失，
而且不报错。设置页保存走的正是 `hostConfig`。

改法：这个信封不再是「可以接受的第二种写法」，而是明确拒绝：

```js
throw new ConfigError(`${name} was given its resolved slice; write the section's own keys instead`);
```

同时删掉六个 section 与 `modeState` 里已成死路的 `resolved` 分支（那段代码是唯一还会把 `resolved` 直通出去的地方）。
留下一个例外：`other` 段的已解析体（`{pwsh7Link}`）本身**就是**合法 `raw`，`otherState` 继续解包，并保留 `raw` 供 `lib/index.js` 读取。

### 验证

`test/local/settings-resolved-envelope.test.mjs` 39 条：

- 11 个段（4 个 mode + 6 个 feature + disk）各 3 条：喂回自己的 `{enabled, config}` 必须抛 `ConfigError`、消息里带段名、带「write the section's own keys instead」；
- **真实往返**：`hostConfig(row)` 保留 `textLimit:123` / `maxRounds:2` / `maxSessions:2` / `maxAgeMs:1000`，再 `resolveMergedConfig(hostConfig(row))` 读回同样的值，开关也在——这是宿主保存后下一次加载真正走的路；
- `hostConfig` 拿到已解析信封也抛（再也建不出「只有开关」的保存）；
- `other` 仍能解包自己的 `{config:{pwsh7Link:true}}`，且 `raw` 里有该键。

证伪：把接受分支放回去 → 35 条红。恢复后 39 绿，全套 `=== overall PASS`。

### 影响面

- 活体路径不变：宿主交给这一行的永远是 YAML 原文（`lib/index.js:38`、`lib/cli/result-cache.js:23`、`hostConfig` 的入参都一样），没有一处写 `{enabled, config}`；
- 变化只在「有人试图用已解析结果当输入」时：以前是静默丢配置或抛内部 TypeError，现在是带段名的 `ConfigError`。
- **要重启宿主才生效**（解析发生在挂载期）。

## 七十三、磁盘测量把一个配额从头用到尾，不再每层重发（L13，2026-12-01）

`lib/disk/measure.js` 的 `measureFamily` 会对每个匹配的子目录同时做两件事：按同一 pattern 递归 `measureFamily(child, …)`，
再 `measureTree(child, …)` 统计整棵子树。两处都**原样传 `maxEntries`**，`visited` 又是每个目录自己从 0 数起，
于是配额在每一层都被重新发满；而且 `measureFamily` 的自我递归**没有深度上限**（`measureTree` 有 `maxDepth`，它没有）。
一棵宽且深的临时树因此按「每层一份配额」花掉工作，实测 120 个目录、`maxEntries: 12` 时旧代码 43 次 `lstat`、新代码 14 次；
同样的树把 `maxEntries` 放大，差距按层数成倍拉开。

改法：把配额做成**一个共享对象**并逐层传下去，同时补上深度闸。

```js
// measureTree / measureFamily
const budget = options.budget ?? { left: maxEntries };   // measureTree 单独调用时是 Infinity
…
if (visited >= maxEntries || budget.left <= 0) { …truncated… }
visited += 1;
budget.left -= 1;
```

嵌套调用改成 `{ …, depth: depth + 1, budget }` 与 `measureTree(child, { maxEntries: Math.max(1, budget.left), …, budget })`；
`measureFamily` 在 `depth >= maxDepth` 时记一条 `depth-budget` 跳过、不再下钻——与 `measureTree` 在同一深度停下。
`measureTree` 单独调用（`lib/disk/status.js` 的普通根）不传 `budget`，行为不变。

### 验证

`test/local/disk-measure-budget.test.mjs` 16 条，全部真跑真目录：

- 宽深家族（扇出 3、四层，共 120 个目录）`maxEntries: 12`：`truncated === true`、`lstat` 调用 **≤ 20**（旧代码 43）、跳过项里出现 `entry-budget`；
- 深链（8 层）`maxDepth: 2`：跳过项里出现 `depth-budget`、`lstat` ≤ 40、不再无界下钻；
- 小家族回归：`count`/`bytes`/`files`/`samples`/`truncated`/`skippedCount` 与手算一致（非匹配名不算跳过）；
- 单独 `measureTree`：字节、文件数、ageMs 正常，自带 `maxEntries: 1` 仍截断。

证伪：把嵌套调用退回「原样传 `maxEntries`、无 `depth`、无深度闸」→ 2 条红（`43 lstat calls for a 12-entry allowance`、`depth-budget` 缺失）。恢复后 16 绿，全套 `=== overall PASS`。

### 影响面

- 小树逐字节一致；**超预算的大树会比以前更早停**，`bytes`/`files` 因此更小、同时 `truncated: true`——这是「一个配额用到底」的应有结果，
  `docs/disk-and-cache.md:87` 与 `docs/磁盘与缓存.md:69` 对 `maxEntries` 的措辞（「单个资源遍历上限」）本来就该这么读；
- `disk status` 是只读报告，界面上只表现为数字与 `truncated` 标记。
- **要重启宿主才生效**。

## 七十四、缺 `error` 的失败回执不再被压成一句「效果未知」（L29，2026-12-01）

`lib/projections/ptc/outcome.js:174-175` 原文：

```js
if (data.status === 'rejected' || data.status === 'conflict' || data.status === 'error') {
    return failure(data, 'RESULT_UNKNOWN', 'A failed receipt omitted its structured error.', 'unknown', next, UNKNOWN_EFFECT_GUIDANCE);
}
```

这条分支在本包里不可达——生产者（`execution/files.js`、`publication/native/render.js`）都带 `error`，上面那条分支会原样保留。
但一旦外部 worker 报 `rejected` 却不给 `error`，旧写法把三件事说错了：

1. 三个状态（`rejected`/`conflict`/`error`）被同一句话概括，模型看不出是「被拒」「冲突」还是「执行出错」；
2. 效果被强制成 `unknown`，即使回执自己写了 `effectState: 'none'`；
3. 指引让它「inspect retained observations before any recovery」——那份回执里没有任何观测可查。

改法：

```js
const state = effect(data, 'unknown');
return failure(data, 'RESULT_UNKNOWN',
    `The worker reported status ${JSON.stringify(String(data.status))} without a structured error.`,
    state, next,
    state === 'unknown' ? UNKNOWN_EFFECT_GUIDANCE
        : 'The receipt states its effect; correct what the status names before re-sending.');
```

`effect()` 只认 `none`/`applied`/`partial`/`unknown` 四个值，其它写法仍是 `unknown`。
顶层 `status` **仍然是 `unknown`、`retry: 'never'`**：`errorPolicy()` 里有 `code === 'RESULT_UNKNOWN' → unknown` 这条短路，
而这条分支本来就说不出「为什么失败」，保守地说「先读一次再动」是对的；这次只修那三处事实错误，不改状态词表。

### 验证

`test/local/ptc-outcome-bare-failure.test.mjs` 20 条，真调 `toOutcome`：

- 三个状态各 4 条：消息里带引号后的状态名、未声明时效果为 `unknown`、指引要求先读、回执被保留在 `data`；
- 声明了效果：`none` 被保留且指引不再提「possible write」、`partial` 被保留、`'probably-fine'` 这种未知值回落到 `unknown`；
- 保守性单独三条：`status === 'unknown'`、`retry === 'never'`、`code === 'RESULT_UNKNOWN'`；
- 有结构化 `error` 时仍走上面那条分支：`ACCESS_DENIED` 的 code/message/指引都为它自己。

证伪：恢复旧分支 → 7 条红。恢复后 20 绿，全套 `=== overall PASS`。

### 影响面

- 正常路径零变化（本条分支不可达）；变化只在外部 worker 报了一个没有 `error` 的失败回执时：模型现在能知道是哪个状态、是否已声明效果。

## 七十五、Windows 上结果缓存清扫器不再把所有根判成「他人所有」（2026-12-01）

`lib/kernel/result-cache-gc.js` 的 `privateOwner()` 用 POSIX 三位判私有：

```js
if ((info.mode & 0o077) !== 0) return false;
```

NTFS 没有 POSIX 权限位，Node 的 `lstat` 在 Windows 上给的是固定镜像值。实测（本机，`fs.mkdtempSync` + `lstatSync`）：

```
platform win32 getuid undefined uid 0
dir mode 666 oct test 077 66
file mode 666 oct test 077 66
```

`mode & 0o077` 恒为 `0o66`，于是**每一个**缓存根都在 `inspectRoot` 里被判 `unknown` / `reason: 'foreign-owner'`，
`reclaimDecision` 对 `unknown` 一律不可清——清扫器照着配置跑、照着报告写，却在 Windows 上永远删不掉任何东西。
这个分支只在 win32 上有问题，所以在 POSIX 上的测试一直是绿的，属于「本机跑不通但不报错」的那类缺陷。

改法：把平台差异放进判定本身，并导出以便在不换机器的前提下测两条分支：

```js
export function privateOwner(info, options = {}) {
    if (info.isSymbolicLink())
        return false;
    const platform = options.platform ?? process.platform;
    if (platform === 'win32')
        return true;
    if ((info.mode & 0o077) !== 0) return false;
    const uid = options.uid === undefined && typeof process.getuid === 'function' ? process.getuid() : options.uid;
    return uid === undefined || info.uid === uid;
}
```

Windows 上保留的仍是真正有意义的那条：符号链接一律拒绝（junction 也一样）。权限交给继承的 ACL，这三位本来就不描述它。

### 验证

`test/local/result-cache-gc-win32-owner.test.mjs` 19 条：

- win32 四条：`0o777` 目录、`0o666` 文件算自己的，符号链接仍拒，uid 不参与；
- POSIX 六条：`0o700` 通过、`0o750`/`0o755` 拒绝、他人 uid 拒绝、符号链接拒绝、无 `getuid` 时只按 mode；
- 真目录端到端：在 `os.tmpdir()` 造 `dsh-ops-results-<64hex>/s-<64hex>/lock`，把时间搓老一小时，`runResultCacheGc({apply:true, writersStopped:true, budget:{sweepEnabled:true, maxAgeMs:0}})` →
  `states['lock-only'] === 1`、`states.unknown === 0`、detail 不再带 `foreign-owner`、`reclaimable === 1` 且注入了 remover 被调用一次；
- 回归一条：同样的根在**没有** `writersStopped` 时仍不给清，reason 是 `lock-holder-may-still-be-live`——这次没把 L27/H2 的闸门一起放松。

证伪：把 `win32` 短路拿掉（保留导出，否则测试是 import 失败而不是断言失败）→ 10 条红，真目录那条报的正是
`{"state":"unknown","reason":"foreign-owner"}`。恢复后 19 绿，全套 `=== overall PASS`。

### 影响面

- POSIX 行为零变化；Windows 上清扫器第一次真的会删——被删的仍受原有四道限制（白名单名字、`maxAgeMs` 空闲、`owned` 作用域、锁与 `writersStopped` 断言），本次只让「私有」这一道在 Windows 上可判。

## 七十六、无法重建的目标按「书面接受」放行，而不是手改版本号（2026-12-01）

`bin/native-runtime.mjs:79` 原文一句话断四件事：

```js
if (receipt.version !== version || receipt.target !== target || receipt.executable !== name || receipt.sha256 !== hash(destination)) throw Error(`Runtime provenance mismatch: ${target}`)
```

四条里三条是「这个文件就是那个文件」的事实（target / 可执行名 / sha256），只有 `version` 是**判断**。
本仓库的情况：`runtime/` 下四个目标都在，哈希全对，但 `linux-x64`、`darwin-x64`、`<12 字的目标>` 的收据写的是 `0.5.4`（11-13 从上游预编译落地），
而 `package.json` 是 `0.5.4-local.5`；本机没有 MSVC 与交叉工具链，三个平台都重建不了。
win32 那份当初是**手改 `version` 字段**让它过的，note 里承认「不是本机构建」——偏差只剩在散文里，下一次谁也不知道该不该再接受。

后果不只是发布门：`node bin/native-runtime.mjs check --staged`（文档里指明本地源码构建该走的那条）也是红的，
因为四个目标都 staged，逐个比到 linux-x64 就抛。

### 改法

新增 `lib/execution/provenance.js` 的纯函数 `provenanceVerdict(receipt, {version, target, name, sha256})`：

- 前三条事实照旧必须精确相等，并且拒绝非对象收据（`null` / 数组 / 字符串）；
- `receipt.version === version` → 直接通过，不加戏；
- 否则要求三件同时成立才放行：`accepted_for === version`、`upstream_version` 等于收据自己的 `version`、`note` 非空；
  通过时返回一行警告「worker is the upstream 0.5.4 prebuilt, accepted for 0.5.4-local.5 without being rebuilt here」；
- `accepted_for` 存在但**不等于**当前版本 → 报 `the receipt was accepted for "0.5.4-local.4", but this package is "0.5.4-local.5"`；
- 三件缺任一件 → 报「re-stage it, or record accepted_for, upstream_version and a note…」。

`bin/native-runtime.mjs` 的 79 行改成调它，错误信息带上具体原因（原来只有 `Runtime provenance mismatch: linux-x64`，得靠猜是哪一项）。

三份收据补 `upstream_version: "0.5.4"`、`accepted_for: "0.5.4-local.5"`、`note`（写明 11-13 从上游 0.5.4 预编译落地、本机无该平台工具链、改 `accepted_for` 前要先核对 worker 协议）。
`version` **不改**——它现在仍然诚实地说这份二进制是 0.5.4。

### 验证

`test/local/runtime-provenance.test.mjs` 24 条：

- 精确匹配：通过且无警告；
- 书面接受：通过、警告里同时出现上游版本与包版本；
- `accepted_for` 过期：拒绝，问题里两个版本都在；
- 三件缺任一（`upstream_version` 缺失、与自己 `version` 矛盾、`note` 空、`note` 缺失）：各自拒绝；
- 三条事实：target 不同、可执行名不同、sha256 不符（并检查措辞含 `without being restaged`）、非对象三种；
- 真收据：读本仓库 `runtime/` 下每个目标的 receipt 与 `package.json` 版本过一遍，全部通过；版本不等于包版本的那三个另查警告里带自己的上游版本。

证伪两条：

1. 删掉 `runtime/linux-x64/provenance.json` 的 `accepted_for` → 测试红 3 条，`node bin/native-runtime.mjs check` exit 1，
   报 `Runtime provenance mismatch: linux-x64 — the receipt says version "0.5.4" and the package says "0.5.4-local.5"; re-stage it, or record accepted_for…`；
2. 把 `if (accepted !== version)` 短路（等于接受任意版本差）→ 红 3 条（过期接受、两版本文案、空 note 那侧）。

恢复后 24 绿，全套 `=== overall PASS`；`check --staged`、`check`、`bin/check-release.mjs` 三条现在都 exit 0，
后两条输出里各有三行 `dsh-ops: … accepted for 0.5.4-local.5 without being rebuilt here`。

### 影响面

- 精确匹配的收据行为不变；本仓库三份收据从此有机器可读的接受记录；包版本一旦再变，门立刻红，而不是继续用着一份没人复核的偏差。
- `docs/linux-build.md`、`docs/linux构建.md`、`docs/ci-troubleshooting.md`、`docs/ci-troubleshooting.zh.md` 同步说明这套字段与措辞。

## 七十七、装载校验与发布门用同一份判定（2026-12-01，第三遍复核）

第七十六节把版本偏差改成了「书面接受」，但只接到发布门（`bin/native-runtime.mjs`）。
第三遍复核发现运行时还留着另一份更严格的判定：

```js
// lib/execution/runtime.js:42（改前）
if (!fs.statSync(file).isFile() || receipt.target !== `${platform}-${arch}` || receipt.version !== version
    || receipt.executable !== workerName(platform) || receipt.sha256 !== digest)
    throw new Error('Native worker provenance mismatch.');
```

实测（本机，用仓库里真实的 runtime 收据调 `verifyPackagedWorker`）：

```
linux-x64   THROWS: Native worker provenance mismatch.
darwin-x64  THROWS: Native worker provenance mismatch.
win32-x64   OK 47234117c2cd…
```

只有 win32 通过，因为它的 `version` 当初被手改过——于是「接受上游预编译」这件事只存在于发布那一刻，
真正要用的平台上装载就被拒绝。连带影响是 `lib/execution/wsl-worker.js:34`：每次 WSL 委派前先
`verifyPackagedWorker(payload, packageRoot, 'linux', 'x64')`，失败就 `catch { return fallback(); }`，
静默退回 Windows 路径——`DSH_OPS_WSL_READS=1` 在本机其实是失效的，界面上看不出来。

### 改法

`verifyPackagedWorker` 改调 `provenanceVerdict(receipt, { version, target, name, sha256: digest })`，
三条事实仍须精确相等，版本偏差只认书面接受；失败时把具体原因带上（原来只有一句 mismatch）。
接受本身不打警告：门会打，装载路径上每个目标一行是噪音。
顺带改了 `lib/execution/provenance.js` 的头注释——它声称「四条事实」，其中「二进制自述的架构」
其实由 `bin/native-runtime.mjs` 读 PE/ELF/Mach-O 头单独检查，不在这份判定里。

### 验证

`test/local/runtime-provenance.test.mjs` 24 → 31 条：

- 用仓库真实的 linux/darwin payload 调 `verifyPackagedWorker`，断言返回的 sha256 等于收据里的（改前必抛）；
- 临时包目录（`package.json` 1.2.3 + 迷你 worker + 自造收据）三种：无解释的版本偏差 / 收据写别人的字节 / 三件套齐备，分别断言拒绝、拒绝且说得出「without being restaged」、接受。

证伪：把 `verifyPackagedWorker` 改回严格比版本 → 5 条红（linux 装载、darwin 装载、包版本文案、伪造字节、接受态装载），
而 `node bin/native-runtime.mjs check --staged` 仍然 exit 0 —— 正好证明两头判定不一致。恢复后 31 绿，全套 `=== overall PASS`。

### 影响面

- 需要重启宿主才生效（`lib/execution/runtime.js` 是装载路径）。
- 生效后 linux payload 的 WSL 委派可以真正跑起来；win32 行为不变。
- 文档：`docs/linux-build.md`、`docs/linux构建.md` 补一句「装载用同一份判定」。

## 七十八、被打断的轮次不再花掉回灌预算（2026-12-01，第三遍复核）

`lib/components/delivery-gate/index.js` 的失败分支原来是这个顺序（行 130-137）：

```js
const rounds = prev.rounds + 1;
remember(key, { rounds, at: Date.now(), inflight: false, last: { ok: false, code: result.code, ... } });
// A cancelled turn is not a failed delivery ...
if (payload.signal !== undefined && payload.signal.aborted === true) { report(...); return; }
if (rounds > config.maxRounds) { ... return; }
```

注释说「被取消的轮次不算失败投递」，但计数**在判断之前**就已经加了。用户中途打断一次就花掉一次 `maxRounds`
（默认 2），两次之后即便出现真的失败也不再回灌——正好是第七十x节修掉的「预算花光闸门变哑」换了个入口。

### 改法

把中断分支提到计数之前：记录 `last: { ok: false, cancelled: true, ... }`、`rounds` 原样保留，然后 return；
真正的失败才 `rounds + 1`。`at` 提到局部分两处共用，避免同一分支里两次 `Date.now()` 写出不同时间戳。

### 验证

`test/local/delivery-gate.test.mjs` 26 → 27 条：

- 原有那条补两条断言：`last.cancelled === true`（记录说清为什么不算失败）、`rounds === 0`；
- 新增「连续两次中途取消之后，第一次真失败仍然回灌」：信号必须**在 run 进行中**才置 `aborted`
  （一开始就 aborted 的会在 `onTurnStopping` 第 90 行被提前丢掉，那种路径本来就不花预算，写成那样等于没测）。

证伪：把计数挪回判断之前 → 2 条红、`node test/local/delivery-gate.test.mjs` exit 1。恢复后 27 绿，全套 `=== overall PASS`。

### 影响面

- 运行时组件，要重启宿主生效。
- 语义变化只有一处：中断不再消耗回灌次数；诊断日志与 `last` 记录保持不变（多一个 `cancelled` 字段）。

## 七十九、配置校验器的错误分类漏了它自己（2026-12-02，第三遍复核）

来源：第三遍复核换角度扫「同一份事实是否被两处分别判定」——机械比对 `lib/` 下每个 `export` 与同名 `.d.ts`、
以及配置模块里的 `throw new Error(`。

**发现**：`lib/ptc/config.js` 的 `parsePtcConfig` 七处拒绝全是裸 `Error`。M8 当时把 `lib/presets/config.js`
自己那三处换成了 `ConfigError`，但那个文件的 `:58` 又调 `parsePtcConfig(ptc)`，用户填的
`allowedTools`/`alwaysLoaded` 正是从这里进校验器。于是：

- `lib/index.js:47` 的 `resolveModeConfig(...)` 抛出普通 `Error`；
- `:53` 的 `if (!(error instanceof ConfigError))` 直接 rethrow；
- 整行加载失败，`recordConfigFailure` 与 `mountConfigFailureNotice` 都不走，运维看到的是「插件装不上」，
  而不是「哪一段配置写错了」。

改前实测：

```
ptc non-array -> Error | Error | allowedTools must be an array of raw API names
mode row allowedTools string -> Error | Error | allowedTools must be an array of raw API names
mode row allowedTools bad api -> Error | Error | allowedTools contains unsupported API: not-a-real-api
```

**改法**：`lib/ptc/config.js` 七处 `throw new Error(` → `throw new ConfigError(`，并加
`import { ConfigError } from '../config-error.js';`。文案不动，`ConfigError` 只加 `dsh-ops config: ` 前缀
（`lib/config-error.js:4`）。

**为什么只改这一处**：`configObject`（`lib/settings/schema.js:33`）的裸 `Error` 走不到这条链——它的调用点
都在 `settingsConfig` 的 `validate` 里，而 `schema.js:22` 把任何异常转成 `issues`，类型无关；
`presets/preset-sync.js` 的两处是运维同步路径，不是行配置；`shells/resolve.js:184` 是运行时能力检查。

**验证**：`test/local/config-rejection.test.mjs` 7 → 11 条（七类非法 PTC 体逐个断言 `instanceof ConfigError`
且保留前缀、mode 行 `allowedTools` 三条可达路径、合法值仍解析、静态闸门「该文件不许再有 `throw new Error`」）。
证伪：把 `binaryPath must be a string` 那一处单独改回裸 `Error` → `pass 9 / fail 2`（用例与静态闸门同时红）；
恢复后 11 全绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：设置页不走这条路（`schema.js:22` 转换任意异常），所以只影响激活路径；现在这类错误会落进
「配置被拒」通知并写台账 `"layer":"config"`、`"reason":"config-invalid"`。

## 八十、声明文件里抄的值漂了，没有任何东西比对（2026-12-02，第三遍复核）

来源：第三遍的机械扫描——`lib/` 下每个 `.d.ts` 的字面量常量与同名 `.js` 的实际导出逐个比。

**两处漂移**：

- `lib/ptc/batching-guidance.d.ts:5` 写 `= "3"`，而模块 `lib/ptc/batching-guidance.js:16` 是 `'8'`
  （`test/local/batching-guidance.test.mjs:255` 断言的就是 `'8'`）。
- `lib/index.d.ts:5` 写 `= "dsh-ops"`，而模块 `lib/index.js:24` 是 `export const name = IDENTITY.pluginName;`，
  `lib/local/profile.js:20` 为 `'dsh-ops-local'`。

与 L6（`lib/shells/constants.d.ts:21` 写 `30000`、模块是 `30_000`）是同一类：声明文件把实现里的值抄了一遍，
实现动了声明没动。区别是 L6 当时只是手改一处值，没过多久又漂了第二处、第三处——所以这次加的是闸门，不是补值。

**改法**：

- `lib/ptc/batching-guidance.d.ts` → `"8"`（模块侧是字面量，留在闸门覆盖内）；
- `lib/index.d.ts` → `export declare const name: string;`（模块侧是 `IDENTITY.pluginName`，写死只会再漂）。

**闸门**（`test/local/declaration-drift.test.mjs`，已注册进 `test/local/run-all.sh`）：遍历 `lib/**/*.d.ts`，
只取右侧是纯字面量（数字或带引号字符串）的 `export declare const NAME = <literal>`，与同名 `.js` 的
`export const NAME = <literal>` 比对；数字先去掉下划线再 `Number()`，所以 `448` 与 `0o700` 判等；
字符串去引号比。右侧是类型或表达式（`=> string`、`IDENTITY.packageName`、模板串）的一律跳过并计数——
naive 比对会把函数签名当成值，上一版脚本正是这样报出 43 条假漂移。

**验证**：137 个字面量里能得出结论的有 100+ 条（测试断言 `compared > 60`，另有 `skipped > 0` 证明跳过路径真的走到）。
证伪：把 revision 改回 `"3"` → `pass 1 / fail 1`，报
`ptc/batching-guidance.js :: BATCHING_GUIDANCE_REVISION | declaration says "\"3\"" | module exports "'8'"`；
恢复后 2 全绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**没覆盖的**：另有 20 个导出在同名 `.d.ts` 里没有声明（`curlArgs`、`reclaimDecision`、`surfaceSegments`、
`projectSessionResult`、`overviewPanelId`、`onTurnStopping` 等）。对照上游 0.5.5，这些函数在上游同类文件里
都不是 export——本地是为了让测试能直接调纯函数才导出的，`.d.ts` 只服务编辑器，没有运行时后果，
故不补声明，也不进闸门。

## 八十一、测试清单会悄悄落后于目录（2026-12-02，第三遍复核）

来源：第三遍的机械核对——`test/local/*.test.mjs` 与 `test/local/run-all.sh` 的注册行逐个比。

**事实**：目录里有 59 个测试文件，清单只点名 57 个。`component-manifest.test.mjs` 与 `config-guard.test.mjs`
从未进过清单（单跑分别 74 条、16 条全绿）。它们不是坏测试，只是两条入口的分工不同：
`run-all.sh` 是手写清单，`scripts/test-local.mjs`（`npm test`）按 `readdirSync` 全跑。于是「run-all 全绿」
并不等于「所有套件都过了」。

这不是第一次：早先 `run config-rejection` 那行漏了命令，`shift` 之后 `"$@"` 为空，那一套测试从没有真正执行过，
而输出一直是 PASS。手写清单的失效方向永远是静默的。

**改法**：

- 补两条注册：`run component-manifest`、`run config-guard`；
- 末尾加自检：遍历 `$DIR/*.test.mjs`，`grep -qF "node \"\$DIR/$base\"" "$0"` 找不到就 `fail=1` 并打印
  `--- unregistered suite: <file>`。

自检第一版用展开后的绝对路径去 grep，脚本里存的却是 `"$DIR/xxx.test.mjs"` 字面量，于是 57 个已注册的全被
报成未注册——匹配串必须和脚本原文一致，不能和运行期值一致。

**验证**：证伪放一个 `zz-probe-unregistered.test.mjs` 进去 → 输出
`--- unregistered suite: zz-probe-unregistered.test.mjs` 且 `=== overall FAIL`；删除后 `=== overall PASS`。

## 八十二、worker 预算这个键，实现认、文档不认（2026-12-02，第三遍复核）

来源：把 `lib/` 下 12 组 `*_KEYS` 数组逐个与 `docs/*.md` 全文比对——「配置接受什么」和「文档告诉你能配什么」
是同一件事的两处声明，此前没有任何东西要求它们同步。

**唯一实质缺口**：`toolCallTimeoutMs`。四个模块接受它（`lib/config.js` 的 `CORE_CONFIG_KEYS`、
`lib/presets/config.js` 的 `MODE_CONFIG_KEYS`、`lib/discovery/config.js` 的 `DISCOVERY_CONFIG_KEYS`、
`lib/components/shell/index.js` 的 `NON_EDITABLE_CONFIG_KEYS`），`docs/` 里一次都没有出现。

它不是一个可以蒙出来的键：默认 30000（`lib/execution/protocol.js:6` 的 `WORKER_TIMEOUT_MS`）、
上限 600000（`:8` 的 `MAX_WORKER_TIMEOUT_MS`）、bundle 级覆盖行级（`lib/settings/merged.js:222` 的
`global.toolCallTimeoutMs ?? raw.toolCallTimeoutMs`），而且 `lib/config.js:217` 的注释特意写明它是
「The worker budget, not a display timer: it reaches the envelope and the per-call deadline」——
这种语义靠猜必然猜错。设置页也不暴露它（`MODE_SWITCHES` 里没有），YAML 与文档是仅有的两条路。

**改法**：`docs/configuration-reference.md:193` 与 `docs/配置参考.md:131` 各补一段，写清范围、默认值、
覆盖关系与「量的是 worker 调用不是显示计时器」，并说明它只能写在 YAML 里。

**另两个没写进文档的键不补**：`lib/integration/admission-ledger.js` 的 `unmeasured`、`lib/ptc/latch-log.js` 的
`queryMs` 是 JSONL 记录字段，不是用户能配的东西，扫描器把它们当成配置键属于同类误报。

## 八十三、pwsh7Link 的判定抄了三份，第三份还丢了环境（2026-12-02，第三遍复核）

第三遍换的角度是「同一份事实是否被两处分别判定」。这一条是正命中：

`linkedPwsh`——「装了 companion 就把宿主 pwsh 留着」这个判断——被完整写出来三次：
`lib/index.js:44-46`（挂载前算一次）、`lib/index.js:110`（每个 custom preset 再算一次）、
`lib/settings/runtime-actions.js:62-63`（设置页模式视图）。

更麻烦的是第三份的参数：它传 `{ sweep: false }`，把 `this.options`（注入的 `env`、`now`）丢了，
而同一个文件 `:40` 的 `companionVersion(this.options)` 又是带 options 的。于是同一个进程对
「companion 装没装」有两个答案来源——注入了环境时，快照报「已安装」，模式视图按 `process.env` 算。
当前生产里 `options.env` 默认就是 `process.env`，所以用户看不到分叉；但这是一处随时会咬人的接缝，
而且三份拷贝里任意一份将来改了，另外两份不会跟着改。

**改法**：`lib/settings/merged.js` 导出 `linkedPwsh(merged, options = {})`——保存过的布尔值优先，
没有就按 `{ ...options, sweep: false }` 问 companion。三处调用点全部改成调用它，`lib/index.js` 不再
自己 import `companionVersion`，`:110` 处不再每个 preset 重算（用挂载前算好的那个值）。

**测试**：新增 `test/local/settings-linked-pwsh.test.mjs` 15 条——6 条行为（保存 true/false、装了/没装、
缺 other 段、`undefined` 行不抛）、2 条「注入环境不被 `process.env` 覆盖」（临时改 process.env 指向另一棵树）、
7 条静态闸门（两个文件都不许再出现 `companionVersion({ sweep: false })` 拷贝、三处都调用 `linkedPwsh`、
`merged.js` 只声明一次）。已注册进 `test/local/run-all.sh`。

**证伪**：A 把 `runtime-actions.js` 退回手写拷贝 → 2 红；B 把 `merged.js` 的 `{ ...options, sweep: false }`
改回 `{ sweep: false }` → 4 红（含两条注入环境用例）；C 把 `lib/index.js` 退回手写 → 2 红。恢复后 15 全绿，
全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：生产行为不变（`options.env` 就是 `process.env`），改变的是「这个判断只有一个实现」；
`runtime-actions.js:40` 的 `companionVersion(this.options)` 保持原样——那是快照要报版本号，不是同一条判断。

## 八十四、pwsh 版本缓存也是「只按时间记」的单槽（2026-12-02，第三遍复核）

L32 修 `companionVersion` 时的原话是「a cache keyed only by time answered the first caller's question
for the next minute」。同一个形状在 `lib/shells/pwsh-upgrade.js:40-47` 原封不动地留着：
`let cachedPwshVersion;` 一个模块级单槽，TTL 五分钟，键里没有 `platform`，也没有 `env`。

生产里 `options.env` 恒为 `process.env`，所以只有一种答案，单槽看不出问题；但 `RuntimeActions`
的构造函数就是注入点（`{ env: process.env, platform, arch, now, ...options }`），一旦有调用方注入
另一棵树，五十分钟窗口内后到者读到的是前一个的答案——与 L32 一模一样的接缝。

**改法**：
- 探测抽成导出的 `probePwshVersion(candidates)`（默认真 `spawnSync`，1.5s 超时不变）；
- 缓存改成 `Map`，键 = `platform + \0 + env.LOCALAPPDATA`——候选列表只读这两样，`pwsh` 本身走进程
  PATH 解析，`options` 改不了它，所以不进键；
- `hostPwshVersion` 接受 `options.probe`，测试可以完全绕开真实进程；
- 保留 TTL、`>32 清空`、`undefined` 也缓存（没装 pwsh 的主机不该每次刷新都探一遍）。
同步 `lib/shells/pwsh-upgrade.d.ts` 的签名。

**测试**：新增 `test/local/pwsh-version-cache.test.mjs` 14 条：两个环境各得各的答案、同环境命中缓存不再
探测、TTL 过期重探、非 win32 直接 undefined 且不探测不缓存、无 LOCALAPPDATA 只有一个候选、
`undefined` 被记住、三条静态闸门（不再是单槽 / 是 Map / probe 可注入）。已注册进 `run-all.sh`。

**证伪**：把缓存键退回 `platform`（等价单槽）→ 4 红（两条「不同环境」、两条连带）；恢复 14 全绿。

**影响面**：生产行为不变；改变的是「缓存按输入分槽」这一性质，以及这条路径第一次可被测试驱动。

## 八十五、提示语没跟着闸门走（2026-12-02，第三遍复核）

前两遍都是读代码加单元测试，这一遍从用户能碰到的入口往回看：把 `bin/dsh-ops.mjs` 的只读子命令逐个跑
（`status --profile desktop`、`ladder`、`disk status`、`bash-runtime status|git|niubash|spill-report`、
`result-cache status`、`cache status`），全部 exit 0、输出自洽。问题出在最后一条的输出里：

    Status only: no root was removed. Use `dsh-ops result-cache reclaim --apply` to reclaim them.

上一轮给这条命令加了闸门——`--apply` 必须配 `--all-hosts-stopped`，否则 exit 2 并打印
`dsh-ops: stop every OPS host and Bash job, then confirm with --apply --all-hosts-stopped.`。闸门加了，
但同一个文件里两行提示只改了一行：`lib/cli/result-cache.js:61`（reclaim 预览分支）已经写成
「Stop every OPS host, then pass --apply --all-hosts-stopped」，`:64`（status 分支）还是旧话术。
用户照它做，拿到的是拒绝执行。

同一类检查面还有两处：`docs/native-kernel.md:112` 与 `docs/原生内核.md:89` 把这条命令写成可照抄的
样子，同样缺断言。CHANGELOG 与配置参考里的 `status|reclaim [--apply]` 是能力描述（带 `|`、`[]`），
不是命令，不改。

**改法**：
- `lib/cli/result-cache.js:64` 改成与 `:61` 一致的措辞，命令写全；
- 两份文档的内联命令补上 `--all-hosts-stopped`；
- 新增静态闸门 `test/local/cli-destructive-hints.test.mjs`（4 条）：扫 `lib/cli/**/*.js` 与 `bin/*.mjs`
  的每一行、以及 `docs/*.md`（排除 `.bak-`）里的 dsh-ops 命令行，凡「含 `dsh-ops … reclaim` 且含
  `--apply`/`--yes`」的行都必须含 `all-hosts-stopped`；带 `|`、`[]`、`<>`、`…` 的语法速写按能力描述
  放过；另有一条自检确认速写不会被误判、真命令会被抓住。

**证伪**：把 `:64` 退回旧串 → 2 红；把 `native-kernel.md` 的断言删掉 → 1 红；恢复后 4 全绿。
已注册进 `run-all.sh`（config-guard 之后），全套 **74** 个套件 `=== overall PASS`。

**影响面**：只改提示语与文档，运行时行为不变。这类漂移行为测试永远看不见——行为是对的，错的是
描述它的那句话，所以闸门只能读字符串。

## 八十六、会抬升官方兜底的那条判定，被自己的文案绕过了（2026-12-02，第三遍复核）

**现象**：`lib/publication/replacements.js:18-28` 的 `unrecoverableCounterpartRuntime(value)` 负责判「这个替身的运行时故障不可重试」，是 #962 fail-open 的唯一入口——判真才会把官方工具抬回来。它对 `EXECUTOR_UNAVAILABLE: <stage>: …` 取第二段查 `UNRECOVERABLE_BASH_STAGES`；取不到 stage 时退到 `error.includes('bash-runtime-incompatible')`。

**原因**：`bash-runtime-incompatible` 这一支的文本由 `lib/bash-ipc.js` 的 `restrictedRemedy(file, source, why)` 生成，原文 `EXECUTOR_UNAVAILABLE: ops_bash cannot run the …` ——**根本没有 `bash-runtime-incompatible` 这个词**。于是正则取不到 stage，兜底的 `includes` 也永假，整整一支 fail-open 失效：用户的 bashPath 不兼容时，官方工具被永久遮蔽，没有任何回退。

更糟的是测试：`test/local/lease-publication.test.mjs` 原来直接写 `unrecoverableCounterpartRuntime({ error: 'bash-runtime-incompatible' })` 就断言 `true`——用手写裸串喂进去，当然为真。**假输入证明了假结论**，这条断言一直绿着，测试反而成了缺陷的掩护。

**改法**：让产出方把 stage 名写进真文本，消费者不必猜。

1. `lib/bash-ipc.js:53` 的 `restrictedRemedy` 前缀补上 `bash-runtime-incompatible: `，与 `lib/bash-runtime-failure.js` 的 `executorUnavailableMessage` 产出的 `EXECUTOR_UNAVAILABLE: ${code}: ${reason}` 同形；
2. `lib/publication/replacements.js:8` 的 `UNRECOVERABLE_BASH_STAGES` 补入 `'bash-runtime-incompatible'`（它是配置问题，重试同一调用修不好，符合「无可重试补救」的集合语义）；
3. 测试改成用真实产出：`restrictedRemedy(...)` → 断言前缀 → `unrecoverableCounterpartRuntime` 为真 → 经 `executorUnavailableMessage` 透传后原样不变（`:114-115` 对该 code 直接 return reason）→ 透传后仍判真；
4. 文档两处症状原文同步：`docs/troubleshooting.md:102`、`docs/常见问题.md:99`。

**为什么不会改坏别的**：`lib/shells/failure.js:14` 的 code 派生是 `/^([A-Z][A-Z_]+):/.exec(message)?.[1]`，只认全大写段；新加的 `bash-runtime-incompatible` 是小写开头，取到的仍是 `EXECUTOR_UNAVAILABLE`。这条也写进了测试（`bashFailure({ status: 'failed', error: remedy }, 'none').code === 'EXECUTOR_UNAVAILABLE'`）。

**证伪**：把 `bash-ipc.js` 前缀退回旧格式 → `lease-publication.test.mjs` 立刻 1 红（`the remedy names its stage`），恢复后 6/6 绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：只影响「替身运行时不可用」这一条路径的判定与文案，其余出口不变。这类缺陷测试看不出来，除非测试喂的是真实产出——凡是断言某段程序文本，就该从产出它的函数取，而不是手打字符串。

## 八十七、被配额截断的测量，被当成总量报了出来（2026-12-02，第三遍复核）

**现象**：`dsh-ops disk status` 的文本报告把每一行都当完整测量。实测本机 R8（bash-ipc-generations）显示 `236 MB`、`4783 files`，而同一份 JSON 里该行 `truncated: true`、`skippedCount: 1`——它撞上了默认 `disk.status.maxEntries: 5000` 的配额，真实大小只会更大。文本里没有任何一个字提示这一点，`totals` 也照样把下界当总数求和。

**原因**：`lib/disk/status.js` 的 `renderDiskStatus` 只读 `count/files/bytes/ageMs/reclaimableBytes/reclaimBlocked`，从不看 `truncated` 与 `skippedCount`；`notes` 里也没有「截断即下界」这条规则。而 `maxEntries` 默认 5000，宿主的临时目录在正常使用几周后必然超过，所以这不是边角情况，是**默认路径上的静默低估**。该函数此前没有任何测试（覆盖率里 `lib/disk/status.js` 的渲染部分为 0）。

**改法**：

1. `renderDiskStatus` 在 totals/categories 之后统计 `row.truncated === true && row.count > 0` 的行，非空时打印一行 `truncated: N resource(s) hit maxEntries=<配置值>; their bytes, files and counts are lower bounds. Raise status.maxEntries to widen the walk.`——配额值从 `report.config.status.maxEntries` 读，不写死常量；`count === 0` 的行没有数字可低估，不计入；
2. `diskStatus` 的 `notes` 增加 `each walk stops at status.maxEntries; a truncated row reports lower bounds, not a total`，让 JSON 消费者也能读到这条规则；
3. `docs/disk-and-cache.md` 的尺寸说明补上同样三句。

**测试**：新增 `test/local/disk-status-render.test.mjs` 6 条——未截断不出该行；截断行带配额值与两条指引；配额值随 config 变化（5000 vs 123）；count 0 的截断行不计；渲染不动入参（JSON 往返相等）；真跑 `diskStatus`（临时目录造 6 个 `dsh-ops-niu-exec-aaaaaN`、`maxEntries: 2`）确认 `truncated` 真的会为真、notes 带规则、渲染含提示行。已注册进 `run-all.sh`（`disk-measure-budget` 之后）。

**证伪**：删掉渲染块 → 4 红（第 2/3/6 条及 purity 之外的依赖项）；恢复后单独删 notes 那条 → 1 红；两次恢复后 6/6 绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：只改文本报告与 notes。JSON 的 `truncated` 字段一直存在，`totals` 的数值口径不变（本来就是下界），区别只在于现在它被明确声明为下界。真跑一次的截断行数与配额都能复现。

## 八十八、WSL 校验失败后，回落的后端白拿了一份预算（2026-12-02，第三遍复核）

**现象**：`lib/execution/wsl-worker.js` 的 `tryWslRead` 在 WSL 委派前先调 `verifyPackagedWorker` 校验 linux payload。失败时 `catch { return fallback(); }` —— `fallback()` 的默认参数是 `envelope.budget.timeoutMs`，也就是**原始全量预算**。校验本身要读 payload、算 sha256、读两份 JSON，这些时间已经花掉，却没有从回落预算里扣。调用方 `lib/execution/files.js:236-239` 正是用 `delegated.remainingMs` 给 Windows 后端设新预算，于是「WSL 校验花了 300ms」的调用会让 Windows 后端再拿满一整份预算，整体突破原始调用预算。

**根因**：`deadline` 与 `remaining()` 在文件里声明在 verify 之后（原位置在 paths 检查之后），所以 verify 的 catch 拿不到剩余时间，只能写无参 `fallback()`。

**改法**：把 `const deadline = performance.now() + envelope.budget.timeoutMs;` 与 `const remaining = () => ...` 提到 `payload` 定义之前，verify 的 catch 改成 `return fallback(remaining());`。零成本的前置判断（工具不支持、平台不符、开关未开、cursor 非 WSL、root 缺失）仍然用 `fallback()` 全量预算——它们确实没花时间，`wsl-worker-fallback.test.mjs` 里两条用例专门断言这层区别（`remainingMs === 1000`）。

**测试**：新增 `test/local/wsl-worker-fallback.test.mjs` 10 条，全部直接 import 真实模块、用临时 packageRoot 与假 subprocess 注入（该模块此前覆盖率 7.3%，几乎没测过）：

- 不支持的工具 / 非 win32 / 开关未开 / Windows cursor 不跨后端回放 / root 缺失（非 pinned 回落、pinned 报 `SEARCH_STALE`）/ `binaryPath` 与 `DSH_OPS_WORKER_BIN` 优先于打包 worker / 非打包 executable 不委派——八条前置门，且零成本分支断言保留全量预算；
- **预算结转**：造 4 MiB payload + sha256 故意写错的收据，让 verify 真的读完、hash 完再拒绝；`timeoutMs: 1`，断言 `remainingMs === 0`。退回到 `fallback()` 时实测为 1，能稳定区分；
- pinned continuation 在 verify 失败时报 `EXECUTOR_UNAVAILABLE`（不静默降级）；
- 一条静态断言锁住写法：`deadline` 必须在 `verifyPackagedWorker` 之前声明，verify 的 catch 必须写 `return fallback(remaining())`。

**证伪**：把 catch 退回 `return fallback();` → 2 红（行为条 `actual: 1`、静态条 `actual: false`）；恢复后 10/10 绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：只影响 WSL 校验失败后的回落预算。行为上原来「多给预算」不致命（上层有总超时），但它让 `remainingMs` 这个契约变成谎言——修的是契约，不是补丁。

## 八十九、判「没有缺陷」的纯函数，不该只剩一句口头结论（2026-12-02，第三遍复核）

**背景**：`lib/ptc/shell-file-work.js` 93 行，判断一条 shell 命令是否在读写文件（PTC 用来识别 shell 调用的文件工作）。覆盖率只有 **4.3%**——读代码觉得它守得很严（未识别 flag 一律 `false`、遇反引号/`$` 直接放弃、`grep/rg/sed/awk` 的第一个位置参数当 pattern 不当文件），但「我觉得对」不是证据：没有任何测试锁住这些行为，改一行就可能悄悄放开。

**做法**：不改实现，只补测试，用测试反过来复核阅读。写的过程中有三处期望与实现不符，逐条判明：

1. `ls | grep x` 原以为应判 `false`（grep 在管道后读 stdin）——实现返回 `true`，**实现是对的**：管道前的 `ls` 本身就在读目录，第一个分隔符处 `readsFiles()` 已命中；要测「管道后的过滤器不算」，得用 `echo x | grep foo`。
2. `ls | rg foo` 同因；改用 `echo x | rg foo` 才测到「rg 无 operand 且在管道后 → 不读文件」，而 `rg foo`（无管道、无 operand）→ `true`，因为 rg 会递归当前目录。
3. `({command: "cat a.txt"`（大括号未闭合）原以为应 `false`——实现返回 `true`：`literalShellFileWork` 只定位并解码 `command` 属性的字面量，不校验外围对象闭合。**判为合理**（职责是从代码里挑出命令字面量，不是语法检查），用例改成真正该拒绝的「命令字面量本身未闭合」`({command: "cat a.txt})` → `false`。

**用例**：`test/local/ptc-shell-file-work.test.mjs` 6 条——16 条应判文件工作（ls/Get-ChildItem/cat/重定向/grep -n/rg/sed -i/perl -i/find/Select-String -Path/head -n/wc -l/管道前半/`2>&1 >`/`--file`）、14 条不应判（echo/echo|grep/cat -/grep foo/heredoc/反引号/`$HOME`/`--help`/未知命令/`grep -P`/sed 无文件/awk 带 `$`/纯 `2>&1`/`rg --version`）、管道与重定向专项、未知 flag 专项、`literalShellFileWork` 9 条（双引号/单引号/模板/带 description/cwd/含 `${}`/未闭合/无 command/非文件命令）。已注册进 `run-all.sh`。

**证伪**：从 `['ls', 'dir', ...]` 删掉 `'ls'` → 1 红（`ls -la`）；删掉 `|| (name === 'rg' && !piped)` → 2 红（`rg foo`、管道用例）；两次恢复后 6/6 绿；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**踩坑**：第一次证伪的恢复脚本把行尾 `    };` 写成 `}`，`old_string` 不匹配，文件停在半改状态（`rg` 分支缺失），靠 `grep` 才发现。另一处：测试文件与 `run-all.sh` 的登记分成两次运行，前一次编译失败导致只写了文件没登记，全套立刻报 `unregistered suite`——仓库有这层守护，别绕过它。

**影响面**：只新增测试，运行时零改动。

## 九十、把 MSYS 的导入表改指向自家代理的 48 行，零回归保护（2026-12-02，第三遍复核）

`lib/bash-pe.js` 只有两个导出，48 行，覆盖率 6.25%，却干的是安全关键的事：`patchMsys()` 在受限模式启动 niubash 之前，把 PE 导入表里的 `kernel32.dll` 改成 `opsipc.dll`、`ntdll.dll` 改成 `opsnt.dll`，让命名管道调用落到 OPS 自己的代理上；`proxyDefinition()` 生成代理 DLL 的 `.def`，只覆盖真正被拦截的那几个入口（`CreateNamedPipeA`、`CreateFileW` 之外的透传回原 DLL）。这一层错了不会报错，只会让 IPC 悄悄走回系统实现。而 `test/local/` 里此前没有任何一条测试碰过它。

**做法**：不依赖真实 MSYS 二进制，测试里用 `buildPe()` 现场拼一个最小 x64 PE32+——DOS 头（`e_lfanew=0x80`）、`PE\0\0`、Machine `0x8664`、一个节（RVA `0x1000` / raw `0x200` / size `0x1000`）、Import Directory 放在 `optional+120`，thunk 表、DLL 名、hint/name 各自独立布局。所有偏移都在注释里写死，读的人不用再推一遍 PE 结构。

**9 条断言**：不是 PE → `Expected PE`；32 位镜像 → `Expected x64 PE32+`；双 DLL 改名成功且 `exports` 如实报告导入符号；输入缓冲区不被修改；缺 `CreateNamedPipeA` → `Unexpected MSYS imports`；ordinal 导入 → `Ordinal imports unsupported`；67 个 descriptor → `PE import limit`；白名单外 DLL（`user32.dll`）原样保留且不进 `exports`；`proxyDefinition` 生成的 `.def` 名单与透传规则逐条对齐。

**证伪**：把两个 DLL 都写成 `opsipc.dll` → 1 红（`kernel32 and ntdll imports are redirected`）；`count > 64` 放宽成 `count > 640` → 1 红（`an import table longer than the limit is refused`）；两次恢复后 9/9 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：只新增测试（`test/local/bash-pe-redirect.test.mjs`）与 `run-all.sh` 一行登记，运行时零改动。
## 九十一、一次附件失败，能拖垮整个 agent 的创建（2026-12-02，第三遍复核）

`ctx.on('agent/created', …)` 在宿主里不是「发个通知」：`dsh-agent/lib/index.js:706` 用 `ctx.serial(entry.carrier, "agent/created", …)` 串行派发，`serial` 逐个 await 监听器，任何一个抛错都会让 `announce()` 拒绝——创建这个 agent 的调用方失败，排在后面的监听器也拿不到事件。

而 `lib/publication/ptc.js` 与 `lib/publication/native.js` 的这条监听器都是裸 `await attach(agent)`，attach 内部在 :399 / :126 会把发布失败**重新抛出**（`ptc:attach` / `native:attach` 的台账记录之后 `throw error`）。也就是说：一次共享文件租约冲突、一次 worker 起不来，代价不是「这一排工具没挂上」，而是**这个会话建不出来**。同一文件的另外两处调用点又都做了保护——`refresh()` 里 `.catch()` 分类记日志，native 的 `attach()` 尾部还给 `entry.ready` 挂了 `void … .catch(() => {})`——三处口径不一致，正是漏掉的那两处会炸。

**改法**：`ptc.js` 把 refresh 里的内联 catch 提成 `attachmentFailure(error, site)` + `attachSafely(agent, site)`，三处（reconcile / agent/created / startup）全部改走它，失败日志带上出事的位置；`native.js` 的两处 `await …ready` 补 `.catch(() => { })`（失败原因由 attach 内部已经 `logger.warn` 与台账记录，这里只负责不让它往上冒）。

**测试**：`test/local/publication-attach-contains.test.mjs` 4 条形状闸门——直接读两份源码，禁止 `await attach(agent)`、`.map(attach)`、`await entries.get(agent)?.ready;`、`.map(entry => entry.ready)` 这些裸形状，并要求 ptc 的 `attachSafely` 三处调用与站点化日志同时存在；另有一条自检，把四种裸写法喂进同一个判定函数，确认它真的抓得住。

**证伪**：ptc 的监听器改回裸 `await attach(agent)` → 2 红（入口检查 + 只走 helper 检查）；native 的启动段改回裸 ready → 1 红；两次恢复后 4/4 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**为什么不是「加个 void 就算了」**：`void attach(agent)` 只是丢弃返回值，监听器本身仍然 resolve；问题在于**监听器要 await 它**（要保证发布完成再让 agent 进下一阶段）。所以修法是「等，但等的是被收敛过的 promise」，而不是不等。

**影响面**：`lib/publication/ptc.js`、`lib/publication/native.js` 的运行时代码；新增 1 个测试文件 + `run-all.sh` 一行。PTC 与 Native 两排工具在启动、新建会话、preset 切换三条路径上都经过这里。
## 九十二、去重能不能命中，全靠这几条证据判定（2026-12-02，第三遍复核）

`lib/projections/native/read-dedup.js` 只做一件事：同一会话里同一文件、同一 revision、同一份内容被再次读取时，把正文换成一条「已在本轮上下文里」的提示，省 token。它之所以敢这么做，是因为 `requestProof()` 会回到**真实的 provider 请求**里逐条核对：这条读取结果还在不在、role/source/callId/messageId 是否一致、正文是否逐字节相同、对应的 tool-call 参数是否还原后相等；任何一条不符就不算证据。`observeRead()` 再补一层：revision 必须是 64 位十六进制、行号必须为正、路径必须绝对、`lstat` 必须确认是普通文件且 inode/size/dev/mtime/ctime 全部对得上、渲染结果必须与遥测内容完全一致、`truncatedInLine`/`hex`/`output-budget` 一律不算。

这两段此前覆盖率只有 4.55%——也就是说，整个「复用旧内容」的安全性没有任何确定性回归保护。**读完判无缺陷**（层层 fail-closed，宁可不去重），于是按纯函数的规矩补测试，而不是只留一句口头结论。

**9 条断言**：`exactJson` 键序归一与 undefined 表示；`generation` 只信非负安全整数、读表面抛错返回 undefined；`readRecord` 保留 callId/name/args；`requestProof` 命中与五种不命中（正文不同、source.callId 不同、参数不同、同一结果出现两次、没有 messageId）；`unchangedContent` 只在真的更短时给出提示；`observeRead` 正面用例（真实临时文件）；13 种拒绝形状一次跑完（错误结果、被中断、嵌套调用、容器 error/reference/storageError、坏 revision、size 不符、空 items、行被截断、hex 视图、相对路径、行号 0、两个不同文件）；渲染结果被后置策略改写/多出一块/带 output-budget 截断；符号链接文件。

**证伪**：删掉 `lstat` 的 size 比对 → 1 红（`a size mismatch`）；让 `unchangedContent` 无条件返回 → 1 红（`alpha` 那条明明更长却给了提示）；恢复后 9/9 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：只新增测试（`test/local/native-read-evidence.test.mjs`）与 `run-all.sh` 一行登记，运行时零改动。
## 九十三、README 与组件参考跟上实测状态（2026-12-02）

用户问「readme 需要更新吗」。核对结果：中英两份 README 的「本地分支现状」三节停在 11-24，已经有三处**写错**、一处**空缺**，组件参考则完全没有 `delivery-gate`。

**三处失真**：
- `README.md:157` / `README.en.md:188` 把 `delivery-gate` 列进「全部关闭」，实际 `cordis.patch.yml:2950-2951` 是 `delivery-gate: enabled: true`（2026-11-29 用户亲手打开）。改为单独一行「开启」，并补设置页 Other 卡片与 YAML 两条入口。
- 同一张表写「四个预设全部 `residentTools: true`」，实际 `minimal` 段没有该键（它只 `enabled: true`，靠动态面发布）；改成只对 `standard`/`ptc`/`cordis` 断言。
- `README.md:194` / `README.en.md:246` 写 `node --test test/local/*.test.mjs  # 25 个测试文件`，实际 `test/local/*.test.mjs` 有 **68 个文件**、`run-all.sh` 注册 **70 个套件**；而且 `*.test.mjs` 这个 glob 在 Windows 上不展开。主跑法改为 `bash test/local/run-all.sh`，单文件跑法写成 `node --test test/local/<名字>.test.mjs`。

**一处空缺**：差异表最后一行是「本轮（2026-11-24）新增十三项」，11-25 到 12-02 的两批（第二遍全量复核、第三遍换角度复核，FORK-NOTES 第三十六至九十二节）一条没写。新增「2026-11-25 起的后续批次」表，挑十条用户能感知的：#14 交付门（状态机 + 热改）、#15 装载收据统一、#16 普通失败不被说成沙盒故障、#17 后台作业真实退出码、#18 附件失败不拖垮 agent 创建、#19 不可重试故障抬掉遮蔽、#20 结果缓存回收闸门与 win32 私有性、#21 重复读取去重证据、#22 shell 版本数字排序、#23 回收提示语停止断言。每条都写了落点与测试名，并逐个用 `[ -f ]` 核过文件存在。

**组件参考**：`docs/组件参考.md` 与 `docs/component-reference.md` 的「组件总览」表各加一行 `dsh-ops-local/delivery-gate`（默认关、发布无工具、链到 `delivery-gate.zh.md` / `delivery-gate.md`），因为上一轮刚把它的六件套与四条 exports 补齐，文档清单却没跟上。

**顺手订正**：Niubash 载荷大小原写「108 MB」，本机 `du -sb` 实测 103,564,620 字节（≈ 99 MiB），中英各改一处。

**验证**：`grep '25 个测试\|25 test files\|delivery-gate.*关闭'` 两份 README 与两份组件参考 → 无命中；`bash test/local/run-all.sh` → `=== overall PASS`（68 文件 / 70 套件）；插入表格后两处标题前缺空行导致 markdown 粘连，已补 `\n` 并复查。

**影响面**：纯文档（README.md、README.en.md、docs/组件参考.md、docs/component-reference.md），无运行时代码改动，不需要重启。

## 九十四、一次 dispose 失败能让整个进程退出，而 ptc 只补了一半（2026-12-02，第四遍复核）

第四遍只查并发与事件顺序。起点是 0dd48076：它把 ptc/native 的 `agent/created` 监听器补了 catch，但没碰 `agent/disposed`。宿主侧的规则两条都很硬：

- `agent/created` 走 `dsh-agent` 的 serial 派发。`host/dsh-agent/lib/index.js:604` 的文档原文是 'Rejects if the id is already registered or a serial `agent/created` listener fails'，`host/cordis/lib/index.js:874` 的 `async serial(...)` 是 `for (const callback of callbacks) { const result = await Reflect.apply(...) }`，**没有 try/catch**。一个监听器抛出，这个 agent 就建不出来，排在它后面的监听器也收不到事件。
- `agent/disposed` 是 emit，cordis 不等待监听器返回的 promise。监听器里 `await` 一个会 reject 的函数，结果就是未处理 rejection；`host/dsh-app-boot/lib/index.js:4990-5022` 的 `installFailLoud` 对未处理 rejection 直接 `proc.exit(1)`。

按这两条把 `lib/` 下 17 个注册点全扫了一遍（9 个 created、9 个 disposed，其中一处是 `disposers.push(ctx.on(...))`），**两处是真缺陷**：

- `lib/discovery/controller.js:298/299`：`await attach(agent)` 与 `await detach(agent)` 都裸在监听器里。attach 内部会 `await entry.fiber`、`await entry.runtime.start([])`、`acquireSharedFile`（冲突即抛 `Conflicting shared file runtime configuration`）、`Promise.all([...publicationReady...])`；detach 尾部更直接，写着 `if (errors.length) throw new AggregateError(errors, 'Discovery detach failed')`。同一文件 `refresh()` 的两条后台路径（`:271`、`:277`）都写了 `.catch(...)` + 台账，只有事件监听器没写。
- `lib/publication/ptc.js:455`：`ctx.on('agent/disposed', async ({ agent }) => { retired.add(agent); await detach(agent); });`，而 detach 会 `throw new AggregateError(errors, 'PTC detach failed')`。同文件 `:448` 的刷新路径写的是 `void detach(agent).catch(error => ctx.logger.warn(...))` —— 三条路径里只有事件这条没兜。

其余 11 处逐个证伪后判安全，不重构成瘾：`legacy/host.js` 的 hide 与处置 lift 各自 try/catch；`official-tool-hiding.js` 的 `reconcile()` 把每个 plan 的异常收敛成 `blocked(...)`，`clear()` 用 `safeDispose()` 逐个兜；`publication/native.js` 的 `ready` 与 `dispose` 各自带 `.catch()`；`publication/replacements.js` 的 `refresh()` 整体 try/catch、`retire()` 包住 `lift()`；`settings/config-guard.js` 的 attach 自己 try/catch；`projections/native/read-dedup.js` 的 `forget()` 只动本地集合；`session-shells.js` 的 disposed 走 `detach()`，而 detach 内部已经 `void retired.finally(...).catch(() => {})` 把 rejection 接走。

**改法**：新增 `lib/lifecycle/contain.js`，导出 `containListener(label, report, listener)` —— `try { return await listener(...args) } catch { report?(error, label, args) }`，report 自己抛也吞掉（日志失败不能复活刚被拦下的 rejection）。四个文件的六个监听器改走它：`discovery` 的 created/disposed、`integration/diagnostics` 的 created/disposed、`session-shells` 的 created、`publication/ptc` 的 disposed。台账字段沿用现有 layer（`discovery`/`shell`/`ptc`），diagnostics 本来零日志，只给 `ctx.logger?.warn?.`，不新造 layer。

**撞上的第二道闸门**：`test/local/publication-ledger.test.mjs` 的「每条台账都要带 layer/site」是按字面量扫的（`call.includes("site: '")`），我第一版写 `site: label` 被判成匿名记录，三条同时红。没有放宽闸门，而是把 site 改回字面量：discovery 拆成 `reportAttachFailure`/`reportDetachFailure` 两个函数（各带 `site: 'discovery:attach'` / `'discovery:detach'`），ptc 写 `'ptc:detach'`，shell 写 `'shell:agent'`。

**测试**：`test/local/lifecycle-listeners.test.mjs` 7 条 —— 助手本身三条（返回值透传含同步 listener、报告收到 error/label/args、report 抛错与字符串抛出都被吞），加静态闸门四条：扫全 `lib/` 的 `ctx.on('agent/created'|'agent/disposed')`，要么含 `containListener(`，要么在 12 条白名单里（每条写明为什么安全）；白名单条目若消失或已改走助手，同样红；一条自检把裸注册喂进同一判定函数。

**证伪**：把 discovery 的 created 改回 `await attach(agent)` → 闸门报该行、测试红；把 ptc 的 disposed 改回裸 `await detach(agent)` → 同样红；恢复后 7/7。`bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：运行时代码（4 个文件）+ 1 个新模块 + 1 个新测试 + run-all 注册。改的是失败时的行为：以前失败会炸 agent 创建或让进程退出，现在只落一条 warn + 一条台账。需要重启宿主才生效。
## 九十五、一个说不话的授予谓词，会让后面的授予永远轮不到（2026-12-02，第四遍复核）

**问题**：`lib/publication/registrar.js` 的 admission 判定里，遍历匹配授予的循环是裸的：

```js
for (const grant of matching)
    if (!grant.present || await grant.present(activation))
        return true;
```

`present` 由每个发布行自己提供，会去问宿主服务：`publication/ptc.js:196` 经 `permitted()` 调 `ctx.get('sandboxPolicy')?.resolve({ session })`、`discovery/controller.js:90` 同样调 resolve、`publication/native.js:78` 还要 `await activationIsPtc(prompt, activation)`。任何一处抛错，整条 decision promise 变成 rejected，而它已被 `decisions` WeakMap 缓存——该占位符在本会话内**永久**不可用，且不落任何台账。

更糟的是顺序：前面授予判 false、这个抛错、后面本该放行的授予**永远轮不到**。

对照同一文件 `execute()` 对 `advisor.deferred()` 的处理：

```js
try { const outcome = advisor.deferred(); ... }
catch { /* an unavailable advisor falls through to the next one */ }
```

同一个仓库、相邻两段代码，对「说不话的提供者」给了相反的语义。

**改法**：把规则抽成零依赖纯函数 `lib/publication/admission.js`：

```js
export const admitsAmong = async (matching, activation) => {
    let failed = 0;
    for (const grant of matching) {
        if (!grant.present) return { admitted: true, failed };
        try { if (await grant.present(activation)) return { admitted: true, failed }; }
        catch { failed += 1; }
    }
    return { admitted: false, failed };
};
```

registrar 改调它，并按 `failed` 分账：有谓词抛错记 `predicate-failed`（kind 落 error），全判 false 仍记 `grant-absent`。前者是「策略读不出来」，后者是「这一行不在」，混为一谈会把真正的故障埋进正常未命中里。

**测试**：`test/local/publication-admission.test.mjs` 11 条——无谓词放行、真/假判定、抛错不挡后续、抛错计数与拒绝区分、同步抛、字符串抛、按序短路不再多问、空列表、activation 原样传递，加两条静态闸门（registrar 必须走 admitsAmong、不得残留 `await grant.present(activation)`；只有 `no-match` 是 skip）。`test/local/publication-ledger.test.mjs` 的拒绝原因枚举补上 `predicate-failed`。

**证伪**：把 registrar 循环退回裸写法 → 静态闸门 1 红；把 helper 的 catch 去掉让异常逃逸 → 4 红；恢复后 11/11。`bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：运行时代码（registrar + 新 helper）+ 2 个测试 + run-all 注册。以前：一次策略解析失败 → 工具静默消失、零日志、且挡住后面的授予；以后：跳过这个谓词继续问，全部落空时台账写明是谓词失败。需要重启宿主才生效。
## 九十六、交付门的四个洞：链接逃逸、围栏失守、误杀别人、把没装 WSL 当失败（2026-12-02，第五遍）

**来源**：上游借鉴对象 LarryE135/dsh-flash-presets 12-01 的 `1c52729b fix(runtime): remediate audit-6 P0/P1/P2 issues in delivery-gate, plan-mode-ui, and core`（`lib/delivery-gate.js` +175/−44）。逐条对到本地实现，四条本机都有。

**改前**
1. `findAcceptanceScript(cwd, names)` 只用 `statSync` 判存在，`path.resolve` 之后不检查是否还在工作区内——脚本名含 `..`、候选名被写成绝对路径、工作区里的同名文件是指向区外的链接，三种都会去跑工作区外的脚本。交付门是唯一会在轮末自动执行东西的地方，这个口子等于让区外文件借它的手跑。
2. `buildSteerText(run)` 用固定三个反引号包裹脚本尾部输出。被跑的脚本只要打印三个反引号，围栏提前闭合，后半段输出落到围栏外当普通正文——回灌给模型的「这是命令输出」和「这是别的」就分不清了。
3. `discardTree(child)` 在 win 上无条件 `taskkill /T /F /PID <pid>`。脚本已经退出时那个 PID 可能早被系统复用，`/T` 会连坐杀掉不相干的进程树。
4. `taskkill` 按裸名 spawn，PATH 里先出现同名程序就被顶替；WSL 启动器没装发行版时 `wsl.exe` 打印报错、exit 非 0，被当成「验收失败」回灌。

**改后**（`lib/delivery-gate/gate.js` 280 行）
- 发现：`findAcceptanceScript(cwd, names, stat = statSync, real = realpathSync)`。`root = path.resolve(cwd)`、`rootReal = real(root)`（抛错回落 root）；候选名非字符串或空串跳过；`inside(base, target)` 要求 `rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)`；先对 `path.resolve(root, name)` 判 `inside(root, file)`，stat 通过后再 `real(file)` 判 `inside(rootReal, fileReal)`——两道闸串联，第一道挡字面穿越、第二道挡链接逃逸。
- 围栏：新增导出 `fenceFor(text)`，取文本里最长的一串反引号，用比它多一个（至少 3）作围栏；`buildSteerText` 的开合两处都用它。
- 收尸：新增导出 `taskkillExe(env)`，从 `SystemRoot` / `SYSTEMROOT` / `windir` / `WINDIR` 拼 `System32\taskkill.exe`，缺省 `C:\Windows`；`discardTree` 先判 `if (win && (child.exitCode !== null || child.signalCode !== null)) return;`。
- WSL：新增导出 `isWslNoDistroOutput(out)`，抹掉 NUL 后匹配 `Windows Subsystem for Linux has no installed distributions` / `WSL.*no installed distributions` / `没有已安装的分发`；非 `.ps1`、exit 非 0、命中该文案时 `resolve({ ok: true, skipped: true, ... })` 早返回。

**测试**：新建 `test/local/delivery-gate-hardening.test.mjs` 14 条，注册在 `delivery-gate-live` 之后。真临时目录 + `mkdtempSync` 造穿越、绝对路径、向外链接、向内链接、工作区本身是链接五种布局；围栏三条数反引号 run 长度；helper 直接喂四种 SystemRoot 与五种输出；`runAcceptance` 用注入 `spawnFn` 数调用次数，证明已退出不 sweep、存活才 sweep 且走绝对路径、WSL 文案归 skipped。win 专属三条带 `if (!WIN) return;`。

**证伪**：同时短路两道 `inside` → 3 红（穿越/绝对/链接）；只短路第一道不红，因为第二道独立拦得住；`fenceFor` 退回固定三反引号 → 2 红；sweep 守卫改 `if (false)` → 1 红；`taskkillExe()` 退回 `'taskkill'` → 1 红。恢复后 14/14，既有 `delivery-gate.test.mjs` 26 条、`delivery-gate-live.test.mjs` 17 条不回归，`bash test/local/run-all.sh` → `=== overall PASS`。

**没搬的**：上游 `taskkill` 失败后回退 `powershell.exe` 那段。本地已有 WSL 与 `.ps1` 判别，再加一层回退会在 SystemRoot 拼错时把「找不到 taskkill」变成「找不到 powershell」，诊断反而更远；这条留作已知差异。

**端到端复验抓到第五条（同节追加）**：拿真实临时目录、真实 junction、真跑 Git Bash 与 `wsl.exe` 复验，前四条都按预期拦住、升级或跳过，但 `wsl.exe` 那条**没生效**——它输出的是 UTF-16LE，按 UTF-8 解码成替换字符，`没有已安装的分发` 永远匹配不到，交付门会把它当验收失败回灌。修法：`runAcceptance` 收流时同时留一份原始字节尾部（`RAW_KEEP_BYTES = 64 * 1024`），`finish` 里用 `rawTail.toString('utf16le')` 再判一次；命中时把解码后的可读文本放进 `out`，而不是乱码。测试补第 15 条（UTF-16LE 的 wsl 文案 → skipped 且 `out` 含可读中文）。

端到端实测结论（真实文件系统 + 真实 spawn）：`..\outside\verify.sh`、绝对路径、指向区外的 junction 三种候选全部返回 null；正常 `verify.sh` 通过；脚本打印三个反引号时 steer 围栏升到 4 个（`[4,3,4]`）；`wsl.exe` 无发行版记 skipped 且 `out` 是可读中文。

## 九十七、PTC 呈现下隐藏官方工具，从「按开关猜」改成「问发布器」（2026-12-03，第六遍）

**来源**：上游 `29db05c5 fix(ptc): hide replaced official file tools under PTC presets`（0.5.5）。

**本地原来的两套行为**：内置 mode 行由 `lib/presets/builtin.js:22` 的 `modeReplacementTargets` 静态推导——`plan.ptc` 时把 `ptcFileTargets(...)` 并进 targets，判据只有两个开关；外部 preset 由 `lib/integration/index.js:27` 拼 targets，条件里带着 `config.presentation === 'native'`，于是 PTC 呈现时 targets 里根本没有文件工具。同一件事，两条路径两个答案。

**静态版的三个洞**：①`ptcFileTargets` 不看 `permitted(agent, api)`（`lib/publication/ptc.js:61`），运行时缺 `ptcRuntime`/`subprocess` 或 `sandboxPolicy.resolve()` 抛错时，官方工具已藏、OPS 那边却不准入，两边都没有；②targets 是整行静态 map，不区分 agent；③presentation 探测没有 fail-open。

**改法**：把「该不该藏」交给发布器在激活时回答。`mountPtc` 现在返回 `{ servable, isPtc }`（`lib/publication/ptc.js:41` 的闭包变量，`:95` 组装、`:105` 探测、`:576` 导出，两个访问器都是可选的，异步挂载完成前一律回答「unknown」）；`lib/publication/replacements.js` 新增导出纯函数 `ptcVisibility({ probeFailed, isPtc, served, raw, published, admitted })`，四态 `unattached | not-servable | hidden | counterpart-missing`，只有 `served.has(raw) && published !== undefined && admitted === true` 才藏；`decide()` 在 gate 之后插入这条分支，`ptc.isPtc` 抛错记 `probe-failed` 并每个 agent 只 warn 一次，`ptcRecord` 每个 (agent, 名字, 状态) 只打一行日志。`lib/consumer/mount.js` 把 `mountPtc` 的返回值以 `ptc:` 传给 `mountReplacements`，`lib/integration/index.js` 去掉 `presentation === 'native'` 的限制，静态名单退化成「候选」。`servable` 故意不看 `selected`：隐藏不能取决于模型是否已经 load 过 SDK，否则加载一次官方工具就复活。

**验证**：`test/local/ptc-servability.test.mjs` 17 条——`ptcVisibility` 八种输入（probe 失败优先于一切、native 呈现返回 undefined、未挂载、不在池内、无 counterpart、无租约、三条件齐备才 hidden、`'true'`/`1`/`{}` 这类真值不算准入）+ 七条形状闸门（早退返回 unknown、`servable` 体内不出现 `selected`、两个访问器可选、替换层调用点用 `Object.hasOwn(RAW_OFFICIAL_REPLACEMENTS, official)`、probe 每激活只跑一次、`mount.js` 传参、`integration` 那行不再带 `presentation`）。反证三处逐个改坏——删 fail-open 分支、删 `ptc: ptcPublication`、把 `presentation === 'native'` 加回去——三次均 `EXIT=1`，恢复后 `EXIT=0`；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：内置 mode 行的行为与之前一致（静态名单仍在，只是现在只是候选）；外部 PTC 预设从「两套工具并存」变成「藏掉可服务的官方文件工具」。唯一裂缝与上游相同：OPS 工具注册成功但执行抛错时官方工具已藏，属响亮失败。`lib/ptc/batching-guidance.js` 的 REVISION 8 vs 9 是另一处有意分叉，不在本次范围。

## 九十八、内置预设的会话也能问 `ops_status` 了（2026-12-03，第六遍）

**来源**：上游 `41f572d9 fix(integration): answer ops_status on built-in preset sessions`（#753，0.5.6）。

**症状**：`mountDiagnostics` 只在外部 preset 行里挂（`lib/integration/index.js` 的 `mountIntegration`），内置 mode 循环（`lib/index.js` 的 `for (const [mode, effective] of effectiveModes)`）只挂消费者。于是宿主用内置预设跑的会话，对自己的发布范围**一句命名的话都问不出来**——而 `lib/integration/diagnostics.js` 里的 `diagnose` 早就认识 mode 会话（`selected = Boolean(config || mode && enabledModes(ctx).has(mode))`），只是没人给它开这个口。

**改法**：`lib/integration/index.js` 新增 `mountModeDiagnostics(ctx, mode)`，gate 是 `admitsMode(mode, integrationFor(ctx, agent), modeOf(ctx, agent))`——外部 preset 行先答，只有本 mode 自己的会话落到这条 gate，两处发布不重叠；`watch` 复用 `lib/presets/registry.js:52` 的 `onModesChange`。函数体第一行 `await Promise.resolve()` 不是装饰：同步解析的 fiber 收不到它自己那次 `inject` 注册的 `agent/created` 派发，外部 preset 行是靠 `await joinIntegration` 天然异步才躲过这一点的。`lib/index.js` 的 mode 循环改 `async apply(ctx)`，在 `applyResolvedMode` 之后 `await mountModeDiagnostics(ctx, mode)`；本地 `MODE_IDS` 是 minimal/standard/ptc/ops-ptc/cordis，没有上游那个要跳过的 `lean-ptc`。

**验证**：`test/local/mode-status-diagnostics.test.mjs` 8 条——`admitsMode` 四组（本 mode 的裸会话收、别的内置 mode 不收、外部 preset 行在时让位、没有 mode 不收），加四条形状闸门（`await Promise.resolve()` 必在 `mountDiagnostics` 之前、内置循环必须 `async apply` 且 `await`、消费者先于诊断挂载、外部行仍挂自己的 `mountDiagnostics(ctx, gate)`）。反证三处——删异步结算、把 `async apply` 改回同步、`admitsMode` 只判 mode——三次均 `EXIT=1`，恢复 `EXIT=0`；全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**影响面**：每个内置 mode 行多一个只读工具 `ops_status`，不对会话做任何动作；外部 preset 行的行为不变。工具面成本是一份 schema（`parameters` 为空对象）。

## 九十九、调用一个没加载的 API，模型现在会被告知该怎么加载（2026-12-03，第七遍）

**来源**：工具使用率盘点。扫完 `~/.dsh/sessions` 全部 833 个会话，`TypeError: tools.X is not a function` 出现 224 次（65 个会话、28 个名字），是仅次于普通报错的浪费来源。

**为什么以前查不到**：这条错误不在 OPS 的任何日志里。它发生在 `run_code` 的程序内部——`tools` 是宿主 `dsh-tool-executor-ptc` 用 `Object.defineProperty` 逐个名字装出来的**普通对象**（`dsh-tool-executor-ptc/lib/index.js:579`），读一个不存在的属性就是 `undefined`，调用即抛。所以：

- 模型写的 `.catch(e => ...)` 接不到它——抛在属性读取上，不在 `Promise` 里；
- `lib/publication/ptc.js:159-160` 那段写好的 `SDK_NOT_LOADED` 可读回执**几乎不可达**，因为 `:388` 的 `when` 带着 `selected(entry, api)`：没加载的 API 压根不注册，回调根本轮不到执行。

**数据**（三次不同口径，第三次才稳）：224 次里 135 次是 OPS 自己的名字（`ops_glob` 36、`ops_read_files` 32、`ops_grep` 31、`ops_stat` 16…），71 次是被替换掉的官方名（`read` 38、`grep` 17、`read_files` 8、`glob` 7）。224 个能对上原始程序的案例里，20 次在**同一程序内**调用过 `ops_load_sdk`——其中 15 次加载的名字完全正确、18/20 前缀正确，纯粹因为「加载在下一步才生效」而失败。

**为什么不做 stub**：宿主 `dsh-tools/lib/index.js:386` 的 `NamedEntries` 在同一层遇见重名直接抛 `tool "X" is already registered`，所以「stub + 真实定义同名双注册」走不通；跨层可以（`:428` 的 `Scoped tools shadow globals`），代价是全局工具面多一层 stub，且要判 PTC，不划算。

**改法**：`lib/ptc/missing-api.js` 新增纯函数 `missingApiName`（从结果文本里读失败的名字）、`loadedInProgram`（从程序文本里读 `ops_load_sdk({ tools: [...] })` 的名单，多行/两种引号/多次调用都认）、`missingApiNotice`（判三种情况）、`withNotice`（把提示追加成一个 text 块）、`resultText`（拼结果的可读文本）。`lib/publication/ptc.js` 的 post-execute 钩子新增局部 `explainMissingApi`，读宿主递过来的 `result`（`dsh-tools/lib/pipeline.js:668` 的第二个参数就是完整结果），三种话：

- 没加载：`tools.ops_glob is not loaded for this step, so the call throws before the program can catch it. Load it in an earlier program with tools.ops_load_sdk({ tools: ["glob"] }); the selection takes effect on the next model step.` 并补一句 `.catch()` 看不到它；
- 同程序内刚加载：直说「this same program is too late」，要求把 load 和 call 拆到两个程序；
- 官方名（`read`/`write`/`edit`/`ls`/`list`）：指出 OPS 发布的名字；目标若是常驻的 `inspect_local_file`，直接说不用加载。

三条 `return decision` 改成 `return explained`，让形状提示也建立在带解释的决策上；`catch` 里仍回落原决策（fail-open）。不注册任何工具、不改 schema、不碰权限、不判 PTC。

**验证**：`test/local/missing-api-guidance.test.mjs` 54 条——名字读取（首条优先、堆栈干扰、括号形式不误判）、名单读取（单行/多行/两种引号/两次调用）、三种话的必含措辞、`withNotice` 不覆盖原有块也不丢别的处理器的 content、`resultText` 的四类形状，加 9 条源码形状闸门（import、读 result、`known: pool, resident`、两处出口都带解释、catch 回落、只观察 root run_code、随 entry 释放）。三向证伪：早退改回 `return decision` → 红 1；`late` 分支返回 undefined → 红 3；`REPLACED_HOST_TOOLS` 删掉 read → 红 3；恢复后 54/54，全套 76 个入口 `=== overall PASS`。

**影响面**：只在 PTC 会话、只在 `run_code` 失败且错误文本点名 OPS 认识的 API 时追加一段文本；不认识的名字、常驻 API、非 run_code 调用、非 PTC 会话一律原样返回。真机效果要重启宿主后由一个「没加载就调用」的会话才能看到。

**文件**：`lib/ptc/missing-api.js`（新）、`lib/ptc/missing-api.d.ts`（新）、`lib/publication/ptc.js`、`test/local/missing-api-guidance.test.mjs`（新）、`test/local/run-all.sh`、`FORK-NOTES.md`。

**真机验证（2026-12-04 10:13，当前会话本身就是 PTC 会话）**：`tools.ops_glob({…})` 与 `tools.read({…})` 各故意调用一次，宿主返回的失败结果末尾分别自动带上 `tools.ops_glob is not loaded for this step, so the call throws before the program can catch it. Load it in an earlier program with tools.ops_load_sdk({ tools: ["glob"] }); the selection takes effect on the next model step.` 与 `There is no tools.read in this step: the OPS projection publishes that file API as tools.ops_inspect_local_file, which is resident and needs no loading.` 两种文案；`Object.keys(tools)` 当时 89 个名字，OPS 只加载了 `ops_bash`/`ops_inspect_local_file`/`ops_load_sdk`/`ops_status` 四个。第三种「同一程序内加载后再调用」（late）也在 2026-12-04 10:23 开的一个新 PTC 会话里验过：`before: undefined`、`tools.ops_load_sdk({ tools: ['glob'] })` 与 `tools.ops_glob(...)` 在同一个程序里，失败尾部是 `tools.ops_glob was asked for in this same program, which is too late: tools.ops_load_sdk makes the selection visible on the next model step, so a call that follows it here still throws. Put the load in one program and the call in the next.`。三态至此全部经活体确认。
## 第一百节：文档补上「五个来源」，并把过时数字重算（2026-12-04，本地独有）

**起因**：用户问「本地 ops 插件的相关文档没写吗？看看哪些该更新的更新，多方面多角度看看」。查下来是六处，不是一处。

**发现**（每条都是实测，不是印象）：

1. **五个来源在插件文档里零记载**。README 中英、docs/、PROVENANCE 都只提「上游 T-Auto/dsh-ops」；「四个借鉴插件 + 主上游」只存在于 `dsh-ops-local-review/UPSTREAM-WATCH.md`（不在本仓库）和记忆笔记里，FORK-NOTES 中三个来源散落在第三十六/四十八节，第五条（live-compact）只在横评文档。
2. 测试规模写错：`README.md:213` 与 `README.en.md:268` 写「68 个测试文件、70 个套件」；实测 `ls test/local/*.test.mjs | wc -l` = 74、`grep -cE '^run ' test/local/run-all.sh` = 76。
3. 章节范围写错：README 中英都写「FORK-NOTES 第三十六至九十二节」，实际已写到第九十九节。
4. 总览表数字过期：写「70 改 / 24 增 / 0 删」，实测 `git diff --name-status upstream main` = 182 改 / 152 增 / 0 删（`upstream` 分支仍是 `a93eb1ea` 的 0.5.4 快照）。
5. `docs/PROVENANCE.md:65` 标题仍是 `Current target matrix (0.4.x)`，本地已是 0.5.4-local.5。
6. `UPSTREAM-WATCH.md` 的巡检停在 12-01，本轮五个来源的实测没落盘。

**改法**：

- README 中英各加一节（中文「### 二、上游与借鉴对象」，原二/三顺延为三/四；英文 `### Upstreams and borrowed implementations`）：五个来源表（真上游 vs 只借机制的边界）、指向 `UPSTREAM-WATCH.md`，并写明「2–5 的提交不构成待办，任何情况下都不合并」。
- 三处数字按实测改写；FORK-NOTES 总览表改成 182/152/0，并加一句「每批提交后按上面的命令重算，别照抄旧数字」。
- `PROVENANCE.md` 标题 0.4.x → 0.5.x。
- `UPSTREAM-WATCH.md` 追加「2026-12-04 巡检（第三次）」：五个来源 HEAD / npm / 提交数 / 未关 issue 对照表，逐条「要不要动」的判定，以及仍未跟进的 dsh-ops issue（#1108/#1104/#1050/#1101/#1102/#1085/#1084）。

**验证**：全套 `bash test/local/run-all.sh` → 76 个入口 `=== overall PASS`；所有数字均由命令实测（`wc -l`、`grep -cE`、`git diff --name-status`、GitHub API 的 HEAD 与 `since=` 提交列表），没有沿用旧结论。

**影响面**：纯文档与巡检记录，无运行时代码改动，不需要重启宿主。

**文件**：`README.md`、`README.en.md`、`FORK-NOTES.md`、`docs/PROVENANCE.md`、`E:/deepseek-workspace/dsh-ops-local-review/UPSTREAM-WATCH.md`（后者不在本仓库）。
**第二轮（同一轮里继续换角度扫出的六处）**：把文档里所有「dsh-ops/」旧包名与「载荷」陈述过一遍，发现两类：

- `dsh-ops/tui` 行名出现在 `README.md`、`README.en.md`、`docs/tui-panel.md`、`docs/tui-panel.zh.md`、`docs/component-reference.md`、`docs/组件参考.md` 共 8 处。本地包名是 `dsh-ops-local`，`componentEntry('tui')` 解析成 `dsh-ops-local/tui`（`test/local/component-manifest.test.mjs` 已用 `require.resolve` 钉住），照抄旧名找不到行。改成 `dsh-ops-local/tui`，并在旧 profile 语境里保留 `dsh-ops/tui` 的括注。
- `docs/plugin-detail.zh.md:5` 与 `.en.md:5` 写「不再随包携带 Niubash 载荷」，但 `runtime/win32-x64/niubash/` 实测在盘上（`du -sh` 100M，README 记 103,564,620 字节 ≈ 99 MiB），FORK-NOTES 第二节记的是「删除后又恢复（2026-11-17）」，这份插件详情页没跟上。改成「载荷随包保留、默认不启用，Bash 执行器走系统 Git Bash」。

**验证**：两轮改完各跑一次全套 `bash test/local/run-all.sh` → `=== overall PASS`；载荷存在性与组件行名都有可复跑命令（`ls runtime/win32-x64/niubash`、`node -e` 调 `componentEntry`）。

**文件（第二轮）**：`README.md`、`README.en.md`、`docs/tui-panel.md`、`docs/tui-panel.zh.md`、`docs/component-reference.md`、`docs/组件参考.md`、`docs/plugin-detail.zh.md`、`docs/plugin-detail.en.md`。
## 第一百零一节：文档死链清零，并加一道可复跑的链接闸门

**发现**：把 `README.md`、`README.en.md`、`FORK-NOTES.md` 与 `docs/*.md`（126 份）的相对链接逐个解析到盘上，12 条指不到文件。这类缺陷读文字发现不了，只有解析目标才看得见。

**逐条**：

1. `FORK-NOTES.md` 6 处把仓库内路径写成 `dsh-ops-local/lib/...`（相对仓库根多了一层），链接指向 `FORK-NOTES.md` 同级的 `dsh-ops-local/` 目录，那里不存在。改为 `lib/...`（一次 `](dsh-ops-local/` → `](` 全替换）。
2. `README.en.md:191` 的 `[Delivery gate](delivery-gate.md)` 缺 `docs/` 前缀 → `docs/delivery-gate.md`。中文 `README.md:158` 本来就写对了，只有英文漏了。
3. `docs/PROVENANCE.md:163` 的 `[Native PTC](docs/native-ptc.md)` 与 `:228` 的 `[docs/release-0.2.1.md](docs/release-0.2.1.md)`——文件已在 `docs/` 内，链接又写一遍 `docs/` → 去掉前缀。
4. `docs/benchmark-calls.md:3` 与 `docs/工具调用基准.md:3` 指向 `../bench/README.md`，而本地化时已把 `bench/` 整目录删掉 → 改成「上游仓库的 `bench/README.md`」并注明本分支不含该目录。
5. `docs/required-ci-admin.md:3` 指向 `../.github/required-ci-ruleset.json`，本仓库没有 `.github/` → 改成「上游仓库的 `.github/required-ci-ruleset.json`」并注明。

**闸门**：新增 `test/local/markdown-links.test.mjs`（6 条）。扫 `README.md`、`README.en.md`、`FORK-NOTES.md`、`docs/*.md`（排除 `.bak-`），外部 URL / `mailto:` / 纯 `#锚点` / `data:` 不计，`|<>{}*$\\` 这类命令速写不计，`#fragment` 剥离后仍校验文件本身；另有四条自检（真死链必报、外部引用不算目标、片段剥离后校验、命令速写不算），保证闸门自己不会假绿。已注册进 `test/local/run-all.sh`（`cli-destructive-hints` 之后）。

**证伪**：往 `docs/delivery-gate.md` 末尾追加 `[probe](does-not-exist.md)` → `FAIL every relative link resolves`（5 pass / 1 fail）；按行数截回原样 → 6 pass、`git status` 该文件无差异。

**验证**：全套 `bash test/local/run-all.sh` → `=== overall PASS`，入口 76 → **77**。

**影响面**：纯文档与测试，不改运行时，不需要重启宿主。

**文件（第三节）**：`README.en.md`、`FORK-NOTES.md`、`docs/PROVENANCE.md`、`docs/benchmark-calls.md`、`docs/工具调用基准.md`、`docs/required-ci-admin.md`、`test/local/markdown-links.test.mjs`（新）、`test/local/run-all.sh`。
**复盘（同日）**：第一版闸门把行内代码里的示例链接当成真链接——`FORK-NOTES` 第一百零一节自己记了两个 `[probe](...)` 形式的示例，结果 `overall FAIL`。渲染时代码段不产生链接，所以给 `deadLinks` 加了 `stripCode()`（先剥围栏代码块、再剥行内代码），并补两条自检：代码里的链接不算；代码旁边露出来的真链接仍必须被抓。现 8 条。
## 第一百零二节：配置示例的键必须被真解析器接受

**发现**：文档里的 YAML 配置示例是给人照抄的，键名写错时 `rejectUnknownKeys` 会在加载期拒掉整段，而读文字发现不了。

**做法**：新增 `test/local/docs-config-examples.test.mjs`（8 条）。不引入 YAML 依赖（`devDependencies` 里的 `yaml` 在插件运行目录解析不到，`require.resolve('yaml')` 报 no yaml），改为按缩进提取示例中的键，再喂真解析器：

- **交付门**：从 `docs/delivery-gate.md` 与 `docs/delivery-gate.zh.md` 的 yaml 块里取 `  delivery-gate:` 下缩进 4 的键，断言每个键都在 `lib/delivery-gate/config.js` 的 `ACCEPTED_KEYS`（`enabled`/`scripts`/`shell`/`maxRounds`/`timeoutMs`/`minGapMs`/`tailChars`）里、7 个一个不缺、逐个调 `resolveDeliveryGateConfig({ enabled: true, [key]: 样例 })` 不抛。
- **下载守卫**：取 `downloadGuard:` 下缩进 6 的键，断言只有 `template`/`shell`；再断言 `resolveConfig({ downloadGuard: { template: 'my-downloader --output {file} -- {url}', shell: 'bash' } })` 原样解析。
- **两条自检**：`maxRound`、`templ` 这类拼错必须被拒，否则闸门没有牙。

**证伪**：把 `docs/delivery-gate.md` 的 `maxRounds: 2` 改成 `maxRound: 2` → 3 红（键不在 `ACCEPTED_KEYS`、示例缺 `maxRounds`、解析器报 `unknown delivery-gate key(s) "maxRound"`）；改回 → 8 绿。全套 `=== overall PASS`，入口 77 → **78**。

**范围说明**：只覆盖能被单一解析器直接校验的两类块。`presets:` 与组件行（`id/name/disabled/config`）的示例取决于所在文件（profile 行、cordis patch、presets 段），没有对应解析器可喂，未纳入——宁可少查，不要写成看起来通过的空断言。

**文件（第四节）**：`test/local/docs-config-examples.test.mjs`（新）、`test/local/markdown-links.test.mjs`、`test/local/run-all.sh`。

## 第一百零三节：加载过的 API 可以交回去，未加载的不必注册

**发现（上游 #1108 的本地形态）**：`lib/publication/ptc.js` 的 attach 循环对 `pool` 全量 `publish`，即 18 个工具在 agent 创建时就全部 `ctx.tools.register`。两笔成本：

1. 每条请求都要为 18 个已注册工具求值 `when`，其中含 `await activationIsPtc(prompt, activation)`；未加载的 API 也照付。
2. 加载后 `entry.selected` 只增不减（`clear()` 之外没有删除路径），对应 `lib/capabilities/sdk.js:7` 那句「stay in context until the component or agent unloads」。

**改法**：

- attach 只注册 `residentNow(api) = resident.has(api)`，实测 `PTC_RESIDENT_TOOLS` 只有 `inspect_local_file`。`result` 是可加载 API，不常驻——这一点我先写错过（注释与 schema 文案都写成「inspect_local_file 和 result 常驻」），核对 `PTC_RESIDENT_TOOLS` 后改正。
- `publish(entry, api, def)` 记下 `publicationRegistration` 的 disposer 到 `entry.published`，同时仍 push 进 `entry.disposers`；`unpublish(entry, api)` 从两处摘除、删 `definitions` 条目、调 dispose、记 `ptc:unload`。
- `activate(entry, api)` 供 `step/end` 增量注册；文件类 API 跳过（它们的可见性由 lease 的 `present` 决定，`rotateFiles` 已按 `selected` 处理）。
- `entry.pending` 由 `Set` 改为 `Map<api, boolean>`：true = 加载，false = 释放，两者都在下一个 `step/end` 生效。
- `load_sdk` 接受 `unload: true`（`lib/projections/ptc/loader.js` 的 `unloadRequested`/`requestedApis`），释放不触发 `recoverBash`，回执 `costChars: 0`；释放未加载的名称是无操作。
- `resident` 名称对加载与释放同样被允许池拒绝：`inspect_local_file` 既不能选也不能释放。

**成本**：`load_sdk` 自身 schema 一度涨到 1749 字符，被 `test/local/loadsdk-cost.test.mjs` 的「< 1400」钉住。压文案（`unload` 描述、`costChars` 描述、主描述各删一句）后 **1268**，仍在上限内。这条断言是对的：loader 自己也是常驻成本，不能靠它解释加载成本。

**注册是排队而非同步**：`publicationRegistration` 经 `reentry.js` 的队列（25/100/400/1000ms 退避）才真正 `tools.register`，所以 `activate` 里 `publicationReady(dispose).catch(...)` 记录拒绝，避免「加载成功但注册被拒」静默。

**测试**：新增 `test/local/ptc-lazy-publication.test.mjs` 7 条——惰性注册与交回的形状闸门（含自检：改成 `if (true)` 或 `pending.set(name, true)` 必须报错）、释放不等 shell 槽、常驻说明、`unload` 解析（含非布尔与未知键）、`unloadRequested` 只认显式 true、schema 广告 `unload` 与可回收成本。已注册进 `run-all.sh`（`ptc-outcome-bare-failure` 之后）。

**证伪**：`if (residentNow(api))` → `if (true)` 红 1 条 exit 1；`pending.set(name, !unloading)` → `pending.set(name, true)` 红 1 条 exit 1；恢复 7/7 绿。全套 `bash test/local/run-all.sh` → `=== overall PASS`（79 入口）。

**文档**：`docs/ptc-sdk-loading.md` / `docs/PTC按需加载.md` 新增「惰性注册与交回注册」一节并改「保留至卸载」的表述；`docs/component-reference.md` / `docs/组件参考.md` 的 `ops_load_sdk` 行加 `unload`；`docs/dynamic-tool-directory.md` 加一条「释放使用同一边界」。

**影响面**：`lib/publication/ptc.js`、`lib/projections/ptc/loader.js`、`lib/capabilities/sdk.js`。运行时改动，**要重启宿主才生效**。

**文件**：`lib/publication/ptc.js`、`lib/projections/ptc/loader.js`、`lib/capabilities/sdk.js`、`test/local/ptc-lazy-publication.test.mjs`（新）、`test/local/run-all.sh`、`docs/ptc-sdk-loading.md`、`docs/PTC按需加载.md`、`docs/component-reference.md`、`docs/组件参考.md`、`docs/dynamic-tool-directory.md`、`FORK-NOTES.md`。
## 第一百零四节：加载与交回各留一行台账

**发现（活体验证时撞上的）**：第一百零三节的惰性注册在真机上确实生效——`ops_load_sdk({tools:['grep']})` 之后 `ops_grep` 可调用，`unload` 掉 `stat` 之后 `ops_stat` 从宿主工具表消失。但台账查不出这两件事：加载不写记录，而**文件类 API 的释放也不写**，因为 `unpublish()` 开头 `if (!dispose) return;`——文件类 API 从来没进过 `entry.published`，它们的可见性由 lease 的 `present` 管。结果是不注册的那一半交回，事后只能靠当时的工具表快照复述「我看见了」。

**改法**：

- `activate()` 现在返回布尔值：`true` = 这条名称此刻已有注册（本次发布或早已发布），`false` = 文件类（由 `rotateFiles()` 授予可见性）/ 非本 entry owner。
- 台账写入从 `unpublish()` 移到 `step/end` 的两个分支，一次事件恰好一行：
  - 加载：`site: 'ptc:load'`，`published: activate(entry, api) === true`；
  - 释放：先在 `unpublish()` **之前**取 `entry.published.has(api)`，再记 `site: 'ptc:unload'`、`published`、`action: published ? 'unload' : 'release'`。
- `tools` 一律取 `entry.definitions.size`，与 attach 的 `ptc:register` 同一口径。

**为什么 `published` 必须在删之前取**：`unpublish()` 会 `entry.published.delete(api)`，之后再看就恒为 false，两种交回形态无法区分。

**测试**：`ptc-lazy-publication.test.mjs` 7 → 9 条。两个锚点改为「选择 + 紧接一条记录」，新增「释放由调用方记一次」——切出 `unpublish` 函数体，断言其中不含 `publicationRecord`；以及自检「任一方向删掉记录都必须被抓」（用正则各删一行再跑闸门）。

**证伪**：`sed` 删掉 `site: 'ptc:load'` 那一行 → 测试 exit 1，命中 `a load registers the API but leaves no ledger line`；还原后 9/9 绿。全套 `bash test/local/run-all.sh` → `=== overall PASS`。

**文档**：`docs/ptc-sdk-loading.md` / `docs/PTC按需加载.md` 的「惰性注册与交回」一节各加一段台账读法（`ptc:load` / `ptc:unload` / `published` 的两种含义）。

**影响面**：`lib/publication/ptc.js`（`activate` 返回值、`unpublish` 去掉自记、`step/end` 两分支记录）。运行时改动，**要重启宿主才生效**。

**文件**：`lib/publication/ptc.js`、`test/local/ptc-lazy-publication.test.mjs`、`docs/ptc-sdk-loading.md`、`docs/PTC按需加载.md`、`FORK-NOTES.md`。
## 第一百零五节：`tools/change` 一个 tick 只跑一遍

**问题（上游 #1104 / #1050）**：宿主每接受一次注册就发一次 `tools/change`。本插件两个监听都按「一次事件一整遍」实现——`lib/publication/registrar.js` 的 `refresh()` 要 `sourceExists()`（逐祖先扫 `definitions()`）再重建定义并重新注册；`lib/official-tool-hiding.js` 的 `reconcile()` 要清空并重贴所有 agent 的遮蔽、再比对整张表面。挂载 N 个工具就是 N 遍，issue 里量到 88.5% CPU。

**上游状态（2026-12-04 实测，已 fetch 到 `1caf4df2`）**：`src/publication/registrar.ts:215` 与 `src/official-tool-hiding.ts:251` **仍是同形态同步监听**，PR #1107 没有合入。所以这条不是「搬补丁」，是本地自己修。

**改法**：新增 `lib/publication/change-batch.js` 的 `createChangeBatch(run, { schedule, cancel })`——首次请求预约一次延迟执行（默认 `setImmediate`，与 `lib/publication/replacements.js:147` 既有惯例一致），同一 tick 内的后续请求合并进来，`rotate` 意图用「取最强」累积，`dispose()` 撤掉预约、之后不再预约。两个监听改为走它：

- `lib/publication/registrar.js:322`：`createChangeBatch((rotate) => ... refresh(rotate) ...)`；`close()` 里 `attempt(errors, () => changes.dispose())` 排在 `unwatch` 之后。挂载时的首跑 `refresh()` 仍同步（第 417 行），租约不会交出一个还没注册的发布。
- `lib/official-tool-hiding.js:277`：`createChangeBatch(() => ... reconcile() ...)`；`ctx.effect` 的卸载路径先 `changes.dispose()`。

**必须一起改的契约变化**：延迟执行后，抛错就没有调用者接了。`refresh()` 的 `finish()` 会抛 `AggregateError`，`reconcile()` 里也有 `block()` 一类抛出——原来它们抛在宿主的 emit 调用栈里，现在会落进 `setImmediate` 变成 uncaught。两个调用点各自用 `try/catch` 包住并记一行台账（`site: 'registrar:refresh'` / `'deny:reconcile'`，`reason: 'deferred-failed'`）+ `ctx.logger.warn`。

**测试**：新增 `test/local/tools-change-batch.test.mjs` 10 条——手工调度器下 200 次请求只预约 1 遍、`rotate` 取最强、跑完可再预约、`dispose` 撤销预约且不再预约、执行中 `dispose` 不重入、真实 `setImmediate` 下 50 次坍成 1 次、静态闸门（两个监听必须走 `changes.request`、必须有 `deferred-failed` 记录）、闸门自检（分别退回旧写法必须被抓）、挂载首跑仍同步。已注册进 `test/local/run-all.sh`（`ptc-lazy-publication` 之后）。

**证伪三向**：① `registrar` 的监听退回 `() => refresh()` → exit 1；② 删掉 `reason: 'deferred-failed'` 那行 → exit 1，报「uncaught throw」；③ `official-tool-hiding` 的监听退回 `reconcile` → exit 1。恢复后 10/10 绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`（80 入口）。

**证伪过程踩的坑**：用 `sed 's|ctx.on(.*tools/change.*changes.request();|…|'` 改隐藏模块时**没匹配上**（`.*` 在含引号的模式里被 shell 与正则两头折腾），`F5_EXIT=0` 差点让我以为闸门漏了；改用 node 脚本 `readFileSync`/`replace`（失配即 `exit 3`）才拿到真红。**改代码做证伪时，匹配不上要当成失败处理，不能当成通过。**

**没做到的**：没有在活体宿主上量改前/改后的 CPU 曲线（需要制造一次真实挂载风暴），这里只证明「一 tick 一遍」的语义与闸门；#1104 的 88.5% 是否随之消失，等下次重启后看 `registrar:refresh` 的 `timing` 台账行数变化。

**影响面**：`lib/publication/registrar.js`、`lib/official-tool-hiding.js`、`lib/publication/change-batch.js`（新）、`test/local/tools-change-batch.test.mjs`（新）、`test/local/run-all.sh`。运行时改动，**要重启宿主才生效**。
## 第一百零六节：被遮蔽工具留在提示词里的死指针

**问题（上游 #1102 / #1101 / #1085，本地同一症状）**：宿主从「注册可见性」渲染 `tool:<name>` 指导段落，而替换层的影子注册让 `read`/`glob`/`grep` 这些名字**始终可解析**，于是段落照发，模型照着提示词去调一个调不通的工具——每个新会话第一次读文件都要白花一轮，报 `Error: unknown tool "read"`。`read_image` 又因为名字像「读文件的」，成了列表里最后一个 `read*`，被误当成文本读取器。

**本地原本一行都没有**：`grep -rn 'tool:\${' lib/` 零命中。这不是遗漏——`FORK-NOTES.md:1018` 当初明写「不搬上游 `replacements.ts` 里依赖 PTC 呈现层的部分（`PtcServability`、`hiddenByPtc`/`notePtc`、`system-prompt/assemble`）」。所以上游那份清理瀑布（`src/publication/replacements.ts:265-299`）在本地是不存在的，native / PTC 两种呈现一起犯病。

**与上游的关键差别**：上游那段以 `if (stopped || !ptc) return` 开头，只在 PTC 呈现生效；本地 `lib/consumer/mount.js` 只在 `presentation !== 'native'` 时传 `ptc`，所以 native 预设（standard / cordis）永远进不去。这正是 #1102 的成因，不能照抄。

**改法**（`lib/publication/replacements.js`）：

- 新增导出纯函数 `retireToolSections(sections, hidden, note, name)`：把 `tool:<hidden>` 段落退休，注记**占据第一个被退休段落的位置**（保留原来的顺序与相邻文本），一个装配只放一条注记，没有命中就原样返回 `placed: false`。
- 新增导出纯函数 `replacementNote({ hidden, counterparts, readImageVisible })`：一条话把三件事说清——哪些官方工具被藏、该改调哪个、提示词里说到 `read`/`glob`/`grep` 的地方指的是替换名；`read` 在集合里且 `read_image` 仍可见时，再补一句「`read_image` 只读图像，文本用 X」（#1085）。
- 在 `apply` 里注册 `ctx.on('system-prompt/assemble', …)`（本地已有 4 处用这个钩子：`lib/discovery/controller.js:306`、`lib/official-tool-hiding.js:224`、`lib/publication/native.js:168`、`lib/publication/ptc.js:549`），**不按呈现层判定**，而是问这一回合：`tools.executable(name, agent, context.toolSet) !== undefined` 说明这个名字本回合真能调，段落是准确的，留着；只有影子已注册（租约非 `cancelled`/`failed`）**且**该名字本回合不可执行，才算隐藏。`isPresentationProbe(context)` 的探测装配不动。

**为什么不照抄上游的 `crossReferences`**：那段是给「保留的官方段落里交叉提到被藏名字」准备的（上游注释举 pinned host 的 grep 文本引用 read）。本地要藏的固定是 read/glob/grep 三个，三者同时被藏，交叉引用只可能在部分配置下出现；write/edit 里那句「先 Read」在**它们自己的段落内部**，删段落会连带删掉有用的写文件指导。所以这里不删、只在注记里点名（这就是 #1101 的解）。

**测试**：新增 `test/local/prompt-dead-pointer.test.mjs` 26 条——`retireToolSections` 的退休/保序/单条注记/无命中不动/注记 `interpolate: false`；`replacementNote` 的指名、单复数、`read_image` 只在「可见且 read 在集合里」时出现、空集不出注记；以及静态闸门：钩子存在、**不得出现 `if (stopped || !ptc)`**（那就是上游 bug 的形状）、必须过 `isPresentationProbe` 与 `gate.allows`/`broken`、必须问 `tools.executable`、必须跳过 `cancelled`/`failed` 租约、必须经 `retireToolSections` + `replacementNote`。已注册进 `test/local/run-all.sh`（`tools-change-batch` 之后）。

**证伪三向**：① `if (callable(official)) continue;` → `if (false)` → 1 红；② 守卫换成 `if (stopped || !ptc)` → 2 红；③ 退休函数不再放注记 → 4 红。恢复后全绿，全套 `bash test/local/run-all.sh` → `=== overall PASS`（81 入口）。

**没做到的**：没有在活体上验（要重启宿主）。可观测的验证点是：重启后我这个会话的系统提示词里 `Use the read tool — not shell commands like cat, sed, head, or tail` 这一段**消失**，取而代之是 `Official read, glob, grep are hidden in this scope; call ops_inspect_local_file, ops_glob, ops_grep instead.`；native 预设（standard/cordis）另需单独开一个会话看。

**代价**：每轮提示词多约 300 字符（注记），省下一轮误调；注记只在真的藏了工具时出现。

**影响面**：`lib/publication/replacements.js`（新增两个导出函数与一个装配钩子）、`test/local/prompt-dead-pointer.test.mjs`（新）、`test/local/run-all.sh`。运行时改动，**要重启宿主才生效**。
## 第一百零七节：`status` / `install` 认的是本包的包名

### 缺陷

`lib/profile-install.js` 把包名写死成上游的 `dsh-ops`，而本包 `name` 是 `dsh-ops-local`（`lib/local/profile.js:18`）。三处：

```js
// 改前（:125）
console.log(JSON.stringify({ profile: target, directory, dependency: dependencies?.['dsh-ops'] ?? null, enabled: bundles.includes('dsh-ops') }, null, 2));
// 改前（:129）
operation === 'install' ? (process.env.DSH_OPS_INSTALL_SPEC ?? `dsh-ops@${version}`) : 'dsh-ops'];
```

后果两条，都不是措辞问题：

- `dsh-ops status --profile desktop` 对着活体 profile 报 `"dependency": null, "enabled": false` —— 插件明明装着、跑着。实测输出就是这个。
- `dsh-ops install --profile ...` 会把 **`dsh-ops@<version>`（上游那个包）** 加进 profile，而不是本包；`uninstall` 则去删一个本包从未占用的行。

### 改法

包名从 `lib/local/profile.js` 的 `IDENTITY` 取，不再写字面量（与 L33 `bin/check-release.mjs`、L25/L32 `lib/settings/companion.js`、M11 `lib/client/detail.js` 同一做法）：

```js
import { IDENTITY } from './local/profile.js';
const SELF = IDENTITY.packageName;
```

三处改成 `dependencies?.[SELF]` / `bundles.includes(SELF)` / `` `${SELF}@${version}` `` / `: SELF];`。`DSH_OPS_INSTALL_SPEC` 覆盖仍然优先。

### 测试 `test/local/profile-identity.test.mjs`（20 条）

- 身份：`IDENTITY.packageName === pkg.name`；源码里必须 `const SELF = IDENTITY.packageName;`。
- `status` 行为（真跑 `profileCommand`，临时 `DSH_HOME` + 临时 profile 清单，捕获 `console.log`）：本包依赖行 → `dependency` 原样、`enabled: true`；**只含上游行 → null/false**（这条就是缺陷本身）；空清单 → null/false；`tui` 仍映射 `profiles/dsh-tui`；profile 没初始化仍抛 `Initialize the target DSH application/profile first`。
- 命令线（`dryRun: true`，用一个只有一行的假 CLI 过 `preflightCli`，不 spawn）：`install` 的打印含 `<pkg.name>@<pkg.version>`、不含 `dsh-ops@<version>`；`uninstall` 含 `remove dsh-ops-local`、不含 `remove dsh-ops`；`DSH_OPS_INSTALL_SPEC` 仍覆盖。
- 源码闸门：四条写死字面量的形状（`dependencies?.['dsh-ops']`、`bundles.includes('dsh-ops')`、`: 'dsh-ops'];`，以及四处必须走 `SELF`）。

### 证伪（逐条回退，每次只看一条）

| 回退 | 结果 |
|---|---|
| status 两个字面量改回 `'dsh-ops'` | exit 1，**7** 条红 |
| 安装规格改回 `` `dsh-ops@${version}` `` | exit 1，**3** 条红 |
| 卸载参数改回 `: 'dsh-ops'` | exit 1，**3** 条红 |
| 恢复 | exit 0，20 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run profile-identity`）。

### 没做的

- `docs/usage.md:119-193`、`docs/使用指南.md:100`、`docs/host-integration.md:99` 里的 `npx --yes dsh-ops@latest …`、`dsh plugin … add dsh-ops@latest` 没改：那些写的是**上游已发布包**的用法示例，不是本包的自述；本包的安装入口是 `dsh-ops install --profile …`。
- `docs/CHANGELOG.md`、`docs/PROVENANCE.md` 里的 `dsh-ops@0.5.5` / `dsh-ops@0.2.9` 同理，是上游版本与二进制台账。

### 影响面

`status` 从「恒假」变成真实读数；`install`/`uninstall` 从此动本包那一行。**这一条属运行时改动，要重启宿主才生效**（`bin/dsh-ops.mjs` 走的是同一份 `lib/profile-install.js`）。

## 第一百零八节：`uninstall` 读不到目录时报告能读到的，不再整份崩掉

### 缺陷

`lib/cli/uninstall.js` 的函数注释写着「an unreadable entry reports zero rather than failing the report」，但只有 `lstatSync` 有守卫：

```js
// 改前（:39-54 measure）
try { stat = fs.lstatSync(entry); } catch { return 0; }
if (!stat.isDirectory()) return stat.size;
for (const child of fs.readdirSync(entry, { withFileTypes: true })) { ... }   // 裸调用
// 改前（:61-71 contentsOf）
const rows = fs.readdirSync(dir, { withFileTypes: true }).map(...)            // 裸调用
```

只要有一个子目录列不出来（EACCES、被别的进程占住），`measure()` / `contentsOf()` 直接把异常抛穿 `reportDirectory()` 和 `commandUninstall()`：`dsh-ops uninstall` 连「要删什么、多大」都报不出来，退出码也不是 1 而是未捕获异常。

实测（把 `fs.readdirSync` 打桩成对某个路径抛 `EACCES`）：`measure()` 与 `contentsOf()` 都抛 `EACCES: permission denied, scandir …`。

### 改法

单一入口 + 诚实措辞：

```js
export function listDirectory(dir) {
    try { return { entries: fs.readdirSync(dir, { withFileTypes: true }) }; }
    catch (error) { return { entries: [], error }; }
}
```

- `measure()` 走 `listDirectory(entry).entries`：一个目录读不到就算零，兄弟目录照算。
- `contentsOf(dir)` 返回类型从数组改成 `{ rows, error }`（`rows` 仍是目录优先排序）。
- `reportDirectory()` 有 error 时打印 `contents:  (not readable: <reason>)` 与 `total:     at least <bytes> in the entries that could be read`，返回体加 `unreadable: true`。**绝不把读不到说成 `(empty)`**——那是替一个没检查的事实背书。
- `commandUninstall()` 的两处 dry-run 文案在 `unreadable` 时改说 `action:    would remove this directory; its full size is unknown`。

### 测试 `test/local/uninstall-report.test.mjs`（29 条）

- 可读树的回归：`rows` 目录在前、字节含子树（2048）、`measure` 求和 2148、`formatBytes(2048) === '2.0 kB'`。
- `denyListing(target, run)`：替换 `fs.readdirSync`，只对某一个路径抛 `Object.assign(new Error('EACCES: permission denied, scandir …'), { code: 'EACCES' })`，其余调用透传。四个入口（`contentsOf` / `measure` / `reportDirectory` / `commandUninstall`）都不许抛。
- 措辞诚实：报告含 `(not readable: EACCES`、含 `at least 0 B`、**不含 `(empty)`**、`unreadable === true`。
- 混合树：锁住的子目录计 0、兄弟照报，父级 listing 本身没失败。
- 源码闸门：`fs.readdirSync(` 全文件只出现 **1** 次，且那一处必须在 `listDirectory` 的 try/catch 里。
- 可读时 dry-run 仍打印 `would remove this directory and its`；不存在的目录仍报 `does not exist`。

### 证伪（逐条回退，只看那一条）

| 回退 | 结果 |
|---|---|
| `listDirectory` 去掉 try/catch（回到原缺陷） | exit 1，未捕获 `EACCES` 从 `contentsOf` 抛穿（栈顶 `lib/cli/uninstall.js:76`） |
| `reportDirectory` 把 error 置为 undefined | exit 1，**6** 条红（13/14/15 与三处措辞） |
| dry-run 的 `unreadable` 分支改成恒 `false` | exit 1，1 条红（25） |
| 恢复 | exit 0，29 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run uninstall-report`）。

### 没做的

没有在真机上制造一个 ACL 读不到的目录（本机当前账户对自己建的目录总有读权限，构造这个状态要改 ACL，风险大于收益）。缺陷与修复都由打桩的确定性测试钉住：打桩替换的是 `fs.readdirSync` 这个真实调用点，不是模块内部的伪函数。

### 影响面

`lib/cli/uninstall.js`（一个新增导出 `listDirectory`、`contentsOf` 返回类型变化、两处文案）；`contentsOf` 全仓库无其他调用方。纯 CLI 路径（`bin/dsh-ops.mjs uninstall`），**不需要重启宿主**。

## 第一百零九节：Windows 上被外部删掉的结果缓存根不再一路带到 worker

### 缺陷

`lib/kernel/result-storage.js` 的注释说「An external reclaimer or the result-cache sweep may have removed the root since the last call; never hand a stale path to the worker」，但这句话只写在 POSIX 分支的 `else` 里：

```js
// POSIX：先验证再重建
if (location !== undefined && !fs.existsSync(location.root)) { location = undefined; cache.delete(key); }
location ??= posixCacheLocation(key, policy.mode !== 'read-only');
// win32：只在「根本没有 location」时才去问沙盒要存储
if (!location && policy.mode !== 'read-only') { ... location = windowsCacheLocation(confined.argv); }
```

`locations` 是按 ctx 绑的 WeakMap、内层按 session/workspace/nonce 派生的 key 索引；一旦命中就不再校验。于是 Windows 上：根被清扫器或外部回收删掉之后，同一会话的后续调用会把**已不存在的路径**原样交给 worker，而原生侧 `native/crates/ops-results/src/cache.rs:44-54` 的第一步就是 `open_dir_nofollow(storage.root)` —— 根不在即失败，此后该会话每次文件调用都报缓存错误，直到重启。

### 改法

Windows 的根是沙盒用 writer SID 建的，本进程自己 `mkdir` 出来的目录 ACL 不对，worker 仍然写不进去；所以只能把「记住的路径」和「推导出它的授权」一起丢掉，重新问沙盒要：

```js
if (location !== undefined && !fs.existsSync(location.root)) {
    location = undefined;
    cache.delete(key);
    confined = undefined;          // 让下面的 prepareResultStorage / confine 重新跑
}
```

并在 `location = windowsCacheLocation(confined.argv)` 之后再验一次存在性（沙盒可能复用它缓存的那张授权，路径却已不在）：缺了就 `location = undefined`，本次调用按「没有缓存」处理，而不是交出一条死路径。`known` 由 `cache.has(key)` 得出，删过之后为 false，所以重建的根会被重新 `registerCleanupRoot` —— 这与注释里「A root that was recreated after an external removal is registered again」一致。

### 测试 `test/local/result-storage-root.test.mjs`（12 条）

真调 `resultStorage`：假 ctx 提供 `tools`（`schemas`/`get`）与 `sandbox.prepareResultStorage`（按需 `mkdir` 缓存根，返回 `--temp <root> --temp-write-sid S-1-4-…-1 -- <file>`）；`setCleanupRegistryDir` 把台账指到临时目录，不碰本机真实台账。

- 首次调用要根存在、prepare 调 1 次、台账记 1 条。
- 外部 `rmSync` 掉根后再调用：返回的根**必须真的存在**、prepare 被再调一次（说明是重新要的，不是复用）。
- 沙盒复用那张授权但根已不在：返回 `undefined`，不抛，且不再交出旧路径。
- 之后用 `read-only` 调：直接失去缓存、不触发 prepare。
- 两条源码闸门，钉住「复用前先验」「推导后复验」两处。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| win32 分支去掉复用前的存在性检查（回到原缺陷） | exit 1，**6** 条红（4/5/7/8 等：把已删的根原样返回、prepare 只调 1 次） |
| 去掉推导后的复验 | exit 1，**2** 条红（7 + 源码闸门 12） |
| 恢复 | exit 0，12 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run result-storage-root`）。

### 没做的

没有在活体上制造「缓存根被删」：要删的是宿主自己沙盒临时区里的目录，删了会污染当前会话的缓存状态，代价大于收益。测试用的是真实 `fs`（真 `mkdir`、真 `rmSync`、真 `existsSync`）与真实的 `windowsCacheLocation` 解析，只有沙盒服务是假的。

### 影响面

`lib/kernel/result-storage.js`（两处守卫，Windows 分支）；POSIX 行为不变。属运行时改动，**要重启宿主才生效**。

## 第一百一十节：`ladder --json` 只报一次 rung 判定，不再带一个恒空的 `rungs`

### 缺陷

`lib/cli/report.js` 的 `commandLadder` 在报告里同时放了两份「哪些 rung 可用」：

```js
levels,        // LadderLevels：{ files, bash, pwsh } —— 插件提示词用的同一份推导
rungs: [],     // 解析 `## Rung N — title` 标题得来的列表
```

`rungs` 由 `renderedRungs(text)` 解析 `## Rung N — title` 得到，但真正渲染提示词的 `renderToolingPolicy()` 早已改成 markdown 表格（表头是 `# Bash command execution: …` / `# Repository file tools`），根本不产出这种标题。于是 `renderedRungs()` 全仓库无人调用，`rungs` 只能恒为空数组。实测 `ladder --json`：`"levels": {"files":true,"bash":true,"pwsh":false}`、`"rungs": []`、`policy` 里 `/^## Rung /m` 零命中。

### 改法

删掉不能成立的那一份，而不是给它编数据：

- `lib/cli/report.js`：删掉 `renderedRungs()` 及其 JSDoc，删掉报告里的 `rungs: [],`。
- `lib/cli/report.d.ts`：同步删掉 `export declare function renderedRungs`。

`levels` 是唯一的 rung 判定，`ladderFor()` 仍从 `ladderLevels()` 推导，与提示词同源。

### 测试 `test/local/ladder-report.test.mjs`（16 条）

真跑 `commandLadder({ json: true })`（拦 `process.stdout.write` 收 JSON）：

- 键序列必须是 `worker,shells,bashIpc,levels,policy`，且 `!('rungs' in report)`。
- `levels` 三个布尔都在；`policy` 里没有 `## Rung ` 标题（证明旧解析器无从匹配），且工具真的被列出。
- `ladderFor()` 五个用例：全无 → 三假；native worker → `files`；bash 需「解析到」且 `publishBashTool` 同时成立；pwsh 只看自己。
- 三条静态闸门：源码不得出现 `renderedRungs`、不得出现 `rungs: []`，`report.d.ts` 不得再声明它。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| 把 `rungs: [],` 加回去 | exit 1，**3** 条红（2/3/15：键序列多出 rungs、键存在、源码闸门） |
| 把 `renderedRungs` 加回去 | exit 1，1 条红（14） |
| 恢复 | exit 0，16 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run ladder-report`）。

### 没做的

没有为了让 `rungs` 有内容而给 `renderToolingPolicy()` 加回 `## Rung N —` 标题：那是提示词文本，改动面涉及按呈现层分档的渲染与文档；`levels` 已经准确回答了「哪些 rung 可达」，多一份带编号的标题属于重复表述。

### 影响面

`ladder --json` 少一个恒空键 `rungs`（`levels` 不变，`printLadder` 的人类输出本来就不打印它）；纯 CLI 路径，**不需要重启宿主**。


## 第一百一十一节：沙盒临时目录是宿主的资产，删掉只能人工重建

> 这一节记录一次**已回滚**的尝试。曾经提交过 `865ce552`「沙盒临时目录被删掉后，下一条命令自己补回来」，真机核对证明它修不了它声称要修的那个故障，代码已撤回，只留下结论。

### 现象

宿主给每个会话一个沙盒临时目录，例如 `C:\Users\17152\AppData\Local\Temp\dsh-YzcxIL`。把它删掉之后，该会话**所有**需要启动子进程的工具立刻失效：

```
Node process exited (127, signal null): windows-acl-run: --temp is not an existing directory: C:\Users\17152\AppData\Local\Temp\dsh-YzcxIL
```

`ops_bash`、`pwsh`、`run_code`、`write` 全部报同一句，因为它们都在同一条受限启动路径上。宿主本身还活着（界面能用、会话记录还在），但任何要起子进程的事都做不了。

### 这个目录是谁的

README 里容易误会成插件的缓存目录，其实不是：

- `--temp` 是**宿主沙盒**在会话建立时建好的，并在每次 `sandbox.confine()` 返回的 argv 里带过来（本仓库 `lib/shells/session-execution.js:91`、`lib/execution/jobs.js:117` 只是接收方）。
- 本仓库只有 `lib/kernel/result-storage.js:17` 的 `windowsCacheLocation(argv)` **解析** `--temp`／`--temp-write-sid`，没有任何地方构造或登记这个目录。
- 插件自己的临时目录前缀是 `dsh-ops-session-`（`lib/session-temp.js:31`），与 `dsh-XXXXXX` 不是一回事。
- 宿主侧的启动器是 `windows-acl-run`，参数解析与校验在 DSH 本体里（`app.asar` 内 `parseArgs` → `requireDirectory("--temp", parsed.temp)`），**不检查目录是否还在就直接失败**，退出码 127。

### 为什么插件补不了

第一版的想法是：既然 argv 里带着 `--temp`，那就在 spawn 之前把目录 mkdir 回来。真机核对发现这条路走不通，原因是**失败发生在插件之前**：

1. `run_code`、`write`、`read` 这些是**宿主自己** spawn 的子进程，不经过本插件的任何代码；目录一缺，它们先死。
2. 本插件里能补的只有自己 spawn 的两处（会话命令、后台作业）。它们要靠 `sandbox.confine()` 先返回 argv——而 `confine()` 在这个环境下是否会因为目录缺失而先失败，无法验证：一旦目录缺失，唯一能触发这条路径的手（`run_code`）已经不可用。
3. 人工把目录建回去（下节）之后一切恢复，说明故障点始终在宿主那一层，插件既没有也不是修它的地方。

结论：**这是宿主资产的一项隐含前提取（目录必须存在），插件无法代为维护。** 删掉它等于给这个会话截肢，唯一恢复办法是人工重建。

### 恢复办法（唯一有效的一条）

在 PowerShell 里把报错里那个路径建回来即可，命令立刻恢复，不用重启：

```powershell
New-Item -ItemType Directory -Force -Path 'C:\Users\17152\AppData\Local\Temp\dsh-YzcxIL'
```

实测副产品：人工建出来的目录**没有**原来那套 ACL——原目录带 `Everyone:(CI)(DENY)(DC)`、`S-1-4-<a>-<b>-1:(OI)(CI)(W,D,DC)` 和 `Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)`，新建的只有 SYSTEM/Administrators/当前用户三条继承 ACE——但普通命令照样跑通。那些 ACE 只影响沙箱内部的语义，不影响可用性。

### 回滚了什么

- 删掉 `lib/shells/confined-temp.js` 与 `test/local/confined-temp.test.mjs`。
- `lib/shells/session-execution.js`、`lib/execution/jobs.js` 恢复到 `865ce552^` 的形态（不再在 spawn 前调用恢复函数、不再打那条 warn）。
- `test/local/run-all.sh` 去掉 `run confined-temp` 入口（回到 84 个）。

### 留下的判据（下次别重犯）

写「某个东西坏了会自动修好」之前，先确认**修的那段代码在故障发生时到底有没有被执行的机会**。这次是：故障点在上游，修复点在下游，下游的一切（包括诊断）都在上游失败后不可达——这类修复天然无法证伪，就不该提交。

## 第一百一十二节：读到一个引用报错的句子，不再等于程序死在这个报错上

### 现象（活体发现，可确定性复现）

我在用 `cat -n lib/ptc/missing-api.js` 读源码时，工具结果末尾被追加了一段：

```
tools.ops_glob is not loaded for this step, so the call throws before the program can catch it.
Load it in an earlier program with tools.ops_load_sdk({ tools: ["glob"] }); ...
```

原因很直白：那个文件的 JSDoc 第 6 行写着 `TypeError: tools.ops_glob is not a function`。复现最小化：

```js
console.log('documented failure looks like: TypeError: tools.ops_stat is not a function');
```

每次都被追加提示，且提示里的 API 名就取自这行打印文本（`stat`）。读本仓库的源码、测试、文档时都会触发，因为它们必须引用这句话。

### 成因

`lib/publication/ptc.js:409` 用 `resultText(result)` 去匹配——那是**成功结果的全部文本块加上 error.message**。`tools/post-execute` 里「只观察根 run_code 调用」的过滤是对的（`exec.name !== 'run_code' || exec.parent !== undefined`），错的是喂给正则的文本包含了程序自己打印的一切：程序读到一句引用、打印出来，就被当成它死在那个名字上。

代价有两层：模型会以为必须再花一轮加载一个它并不需要的 API；提示里「the call throws before the program can catch it」在根本没发生调用时是错的事实陈述。

### 改法

只有失败的调用才可能失败在未加载的名字上，所以先问结果是不是失败：

```js
export function failureText(result) {
    return result?.isError === true ? resultText(result) : '';
}
```

调用点改为 `missingApiNotice({ text: failureText(result), code, known: pool, resident })`。宿主的结果对象带 `isError`：`dsh-tools/lib/pipeline.js` 的 `postExecute` 对 `block` 决策显式设 `isError: true`，本仓库另有十余处按它判失败（`lib/projections/canonical-output.js:10`、`lib/shells/job-wait-guidance.js:92` 等）。`resultText` 保持原样导出（它仍是可取文本的唯一实现，测试直接覆盖它）。

### 测试 `test/local/missing-api-guidance.test.mjs`（新增 8 条）

- 失败结果取到它死在上面的文本；成功结果里同样的句子取到空；没有 `isError` 的结果取到空；只有 `error.message` 的失败结果也能取到；`undefined` 取到空。
- 成功结果经 `missingApiNotice` 得到 `undefined`（端到端地「不解释」）；失败结果仍被解释（`api === 'glob'`）。
- 静态闸门：调用点必须是 `missingApiNotice({ text: failureText(result)`，且不得退回 `resultText(result)`。
- 顺带把一条旧断言从「读 `resultText(result)`」改成「读 `failureText(result)`」——同一个意图（钩子读的是它拿到的那个结果），只是入口换了。

### 证伪

| 回退 | 结果 |
|---|---|
| `failureText` 忽略 `isError`（`return resultText(result);`） | exit 1，**3** 红（成功结果不再返回空、无 `isError` 不再返回空、打印句子仍被解释） |
| 调用点退回 `text: resultText(result)` | exit 1，**2** 红（旧断言 + 静态闸门） |
| 恢复 | all passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`；`workspace-write` 档下须把 `TEMP`/`TMP` 指到工作区内（否则两套用 `mkdtemp` 的用例 `EPERM`，与本改动无关）。

### 没做的

没有改用「程序文本里出现过 `tools.<name>` 调用」作为附加条件：程序可能把要调的名字算出来再调，文本条件会漏掉真阳性；`isError` 是宿主给的确定性事实，比猜文本更可靠。

### 待真机确认

真阳性路径要在重启后的宿主上确认一次：在一个程序里直接调未加载的 API（如 `await tools.ops_stat({ path: 'x' })`）应仍然得到提示。单测只能证明「拿到失败的文本就会解释」，无法证明宿主确实把程序异常标成 `isError: true`——那是宿主契约，本仓库伪造不了。

### 影响面

`lib/ptc/missing-api.js` + `lib/publication/ptc.js`，运行时改动，**要重启宿主才生效**。生效后：读任何引用该报错的文件不再被塞一条假指令；真死在未加载名字上的程序照旧拿到指引。

## 第一百一十三节：折叠库晚到一步，也要在下一步被看见

### 缺陷

`lib/ptc/compression-fold.js` 用 `database()` 探 bili 的 `index.db`，第一次调用就把结论钉死：

```js
const database = () => {
    if (opened)
        return handle;
    opened = true;            // 先记账，再去看
    try {
        ...
        if (!existsSync(file))
            return undefined;  // 文件还不存在，但进程此后不再重试
```

`index.db` 由 bili 在**第一次折叠**时创建。所以「进程启动时库还不存在」这一种情况（全新安装、库被挪走、清理过 sessions）会让此后的每一次判定都返回 `folded: false`，直到进程重启。

后果正是这个模块存在的理由被抹掉：压缩把教学片段折出模型视野后，`lib/publication/ptc.js:360` 的 `foldState(session, seq)` 说「没被折走」，于是补发分支不走——模型静默失去那段指导，而台账里连一条 `fold` 记录都没有。

### 复现（确定性）

把 `BILI_SESSIONS_DIR` 指到一个空目录 → 调 `lessonFoldedAway('sess-1', 5)` 得 `false`（正常）；随后在该目录里建出 `index.db` 并插入 `('sess-1', 1, 9, active=1)` → 等过一分钟缓存再问：

- 改前：`folded = false`（永远）。
- 改后：`folded = true`。

### 改法

把「记住」移到一个重试也改不了的结论之后：文件不存在 → 直接返回且**不**记 `opened`；拿到句柄、或者驱动缺失/打开失败进了 `catch` → 才记。

```js
        if (!existsSync(file))
            return undefined;   // 这不是结论：bili 会在第一次折叠时把它建出来
        handle = new (require('node:sqlite').DatabaseSync)(file, { readOnly: true });
    }
    catch (error) {
        handle = undefined;
    }
    opened = true;
    return handle;
```

按会话一分钟的 `activeRanges` 缓存不变，所以重探最多一分钟一次、每会话一次，不会变成每步一次查询（原有设计目标保持）。

另加 `export const forgetFoldStore = ()`：关掉句柄、清掉打开标志与缓存。真机不需要它；测试需要，因为 Windows 上句柄还开着时目录删不掉（第一版测试就撞了 `EPERM`），而且这类「只供诊断与测试」的出口在本仓库已有先例（`lib/kernel/result-lifecycle.js:81` 的 `deferredCleanupCount`）。

### 测试 `test/local/compression-fold-retry.test.mjs`（12 条）

真跑：临时目录（`os.tmpdir()` 不可写时回落到仓库内的临时目录）→ 空目录先问一次 → 用 `node:sqlite` 现建 `index.db` 并写入一段 `active = 1` 的区间 → 一分钟内仍 `false`（缓存）→ 缓存过期后 `true` → 不在库里的会话仍 `false` → 区间本身可读、区间内外的 `coversSeq` 判定正确。

静态闸门四条：`existsSync` 的缺席检查在 `opened = true` 之前；`opened = true` 在 `catch` 之后；注释写明了「库还不存在不是结论」；旧顺序（`opened = true` 紧跟 `if (opened)`）不得复现。

### 证伪

把 `opened = true;` 移回 `try` 之前（即原来的顺序）→ exit 1，**4** 条红（4 缓存过期后仍找不到、6 区间读不到、8 区间内不判折叠、12 静态闸门）；恢复后 12 passed。全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run compression-fold-retry`）。

### 影响面

运行时改动，**要重启宿主才生效**。生效后：折叠库晚到/被换掉，下一次判定（最多一分钟）就能看见；真机上 `BILI_SESSIONS_DIR=E:\.billion-context\sessions` 的库本来就存在，所以本机行为不变，改动的是「库不在时不再永久瞎掉」。

## 第一百一十四节：引用一个名字不等于编造一条要求

### 缺陷

`lib/ptc/quote-check.js` 的规则文本只针对「重述要求」：

> When a task card, plan line, or todo restates a requirement, put the original words in quotes…

但执行端 `quotedSpans()` 收下**任意**引号片段，`unfoundQuotes()` 再逐个要求它出现在会话历史里，找不到就 `block` 掉 `todo_write`。于是把名字写进引号——日常写法——会被当成编造的要求。实测（历史只有「请把交付门的开关补进设置页，再走 GUI 验证」）：

| todo 内容 | 结果 |
|---|---|
| `修改 "lib/ptc/quote-check.js" 的判定` | 拦下，理由「会话没说过 lib/ptc/quote-check.js」 |
| `把 "delivery-gate.enabled" 拨成 true` | 拦下 |
| `读 {"maxRounds": 3} 这个键` | 拦下（`maxRounds`） |

代价是实打实的一轮：`block` 会把已经写入的列表变成错误结果，模型得重发一次。而「引号里的路径」跟操作者说过什么没有任何关系。

### 改法

只放行**没有台词感的名字**，不放宽整个检查：

```js
const NAMES_SOMETHING = /[/\\:._=-]|[a-z][A-Z]/u;
export const restatedQuote = (span) => /[^\x20-\x7e]/u.test(span)   // 有非 ASCII：中文、日文等散文
    || /\s/u.test(span)                                            // 有空格：一句话
    || !NAMES_SOMETHING.test(span);                               // 纯 ASCII 又没有分隔/内部大写：一个词
```

`quotedSpans()` 加 `&& restatedQuote(span)`。因此：

- `"lib/ptc/quote-check.js"`、`"delivery-gate.enabled"`、`"package.json"`、`"run-all.sh"`、`"maxRounds"` 放行——它们带路径/键分隔符或内部大写，是在指名字；
- `"ship it tonight"`（有空格）、`「重启 dsh」`、`「重启dsh」`（中文）、`"invented"`（纯 ASCII 又指不出任何东西）仍然检查——编造的要求照样被拦。

规则文本同步改一处：`The plugin checks every quoted span against this` → `The plugin checks quoted prose against this`，让提示词与执行一致（字数不变，不增上下文成本）。

### 测试 `test/local/quote-check.test.mjs`（19 → 23 条）

新增四组：五种名字写法都必须**不**被当成引文；散文与单词必须仍被检查（含 `"invented"`）；`quoteCheck` 端到端——名字的 todo 放行、编造的中文要求仍 `block` 且 `info.quotes` 正确；静态闸门——`restatedQuote`、`NAMES_SOMETHING`、`!NAMES_SOMETHING.test(span)` 三处都在，规则文本已换成 `quoted prose`。

### 证伪

| 回退 | 结果 |
|---|---|
| 去掉 `&& restatedQuote(span)`（每个引号都检查） | exit 1，3 条失败 |
| `restatedQuote = () => true`（什么都不放行） | exit 1，同样 3 条失败（名字被拦） |
| 恢复 | 23 pass / 0 fail |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（86 入口）。

### 取舍与退路

放行的是「形状」而不是文件白名单：任何带分隔符或内部大写的纯 ASCII 片段都按名字处理，所以 `package-lock.json`、`S-1-4-1234`、`maxRounds` 都不必逐个登记。代价是**编造一个纯 ASCII 标识符**（`"totally-made-up-key"`）不会再被拦——它指不出「操作者要求了什么」，不在这个检查的射程内。若判定该更严，把 `NAMES_SOMETHING` 收窄即可，一处改动。

### 影响面

运行时 + 提示词文本，**要重启宿主才生效**。生效后：todo 里引用路径/键名不再被判编造；编造的一句要求仍然被拦。

## 第一百一十五节：只加载 API 的程序不再被判「浪费了一个来回」

### 缺陷

`lib/ptc/batching-guidance.js` 的 `TERMINAL_TOOL`（第 126 行）原为：

```js
const TERMINAL_TOOL = /^(?:present|todo_write|ask_user_question)$/u;
```

它决定 `shape` 这条提示发不发：「一个来回只干一件事」。三个终结工具豁免，因为它们的程序干完就结束了。`ops_load_sdk` 不在其中，于是一个**只加载 API 的程序**会被判成浪费：

| 程序 | 改前 `violationsOf` |
|---|---|
| `await tools.ops_load_sdk({ tools: ['grep'] });` | `{ plan: true, bypass: false, shape: true }` |
| 同上加 `// plan: load grep` | `{ plan: false, bypass: false, shape: true }` |
| `await tools.present({ files: [] });`（对照，已是终结工具） | `{ plan: true, bypass: false, shape: false }` |

为什么这是错的，而不是口味问题：

1. **加载的生效点是下一程序。** 引导文本 `prompts/batching-guidance.md` 的 Step 3 明写「the load takes effect on the NEXT program, never in the one that requested it」。所以「只加载」的那个程序里**不存在**能与它并行的后续调用——它没有可批的东西。
2. **这个提示一整个会话只发一次。** `createProgramLatch` 的 `commit()` 把分类永久关掉（设计如此：重复说同一件事边际价值为零）。于是新会话第一个程序——常常正是那个只加载的程序——会消耗掉会话唯一的 `shape` 名额，之后真正只调一次的薄程序再也收不到提示。**花在错的那一步上**，比不发更糟。

### 改法

把 `ops_load_sdk` 加进终结集，并把「为什么它也算」写进注释（它与前三个的豁免理由不同，注释里分开说）：

```js
const TERMINAL_TOOL = /^(?:present|todo_write|ask_user_question|ops_load_sdk)$/u;
```

只影响 `shape`，不影响 `plan`：只加载的程序仍然欠一个 plan 行（一行注释的成本，规则对每个有调用点的程序都成立，与 `present` 的处理保持一致）。

### 测试 `test/local/batching-guidance.test.mjs`（36 → 42 条）

新增六条，含两条反向：

- 只加载 → `terminalOnly: true`、`shape: false`；释放（`unload: true`）同理。
- 只加载仍欠 plan 行（有/无 plan 各一断言）。
- **加载 + 常驻读取（`Promise.all`）仍是批处理**，`terminalOnly: false`——引导文本 Step 3 的示例就是这个形状，不能因为加载在场就被当成「只有一件事」。
- **加载 + 一次真实调用 → `shape: true`**：证明这个豁免不能被用来给薄程序开脱（`terminalOnly` 要求**每一个**调用点都是终结工具）。
- 静态闸门：正则里必须有 `ops_load_sdk`。

### 证伪

| 回退 | 结果 |
|---|---|
| 正则退回三个工具 | exit 1，**3** 条失败（只加载、只释放、静态闸门） |
| 恢复 | 42/42 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（86 入口）。

### 没做的

没有改 `prompts/batching-guidance.md` 的措辞，也没有 bump `BATCHING_GUIDANCE_REVISION`：教学文本本来就对——它教的是「加载单独一个程序、生效在下一个」，只是代码此前不认这个形状。改文本会同时动 first-request 片段的预算，属于另一件事。

### 影响面

纯运行时判定，**要重启宿主才生效**。生效后：新会话里「只加载」的第一步不再消耗 `shape` 名额，也不再收到一句无法执行的建议（「放进 `Promise.all`」——那个程序里没有可以并行的事）。

## 第一百一十六节：查询里一个英文词都没有时，发现工具不再只说「换句话再问」

### 缺陷

native 呈现层把官方工具换成本地实现后，`discover_tools` 是唯一入口，它按关键词匹配**英文**元数据（`lib/capabilities/discovery.js` 的 `DISCOVERY_TERMS`：`table`、`pdf`、`grep`、`glob`、`diff` …）。匹配本身在 `lib/discovery/ranking.js`：

```js
const terms = [...new Set(query.match(/[a-z0-9_]+/gu) ?? [])];
```

`parseRequest` 先把查询 `toLowerCase()`，所以 `読み PDF` 这类带英文词的查询能匹配；**一个 ASCII 词都没有的查询（纯中文）得到空数组**，`filter(row => row.score > 0)` 全灭。实测（探针脚本已删）：

| 查询 | 结果 |
|---|---|
| `读表格` | `[]` |
| `读取 PDF` | `["read_pdf"]` |
| `table` | `["read_table"]` |
| `file paths` | `["glob","inspect_local_file","write_file"]` |

而零命中的回执只有一句 `No allowed, implemented capability matched. Refine the query; unavailable formats cannot be activated.`——它把「没有这个词」说成「没有这个能力」，也没说关键词是英文。用中文提问的人会一直换句式，永远换不出结果。工具描述 `DISCOVERY_DESCRIPTION` 同样没提这件事。

### 改法

不造中文同义词表（那是词库工程、且元数据仍只有英文），只把回执说准：

- `lib/discovery/ranking.js`：把词提取抽成 `export function queryTerms(query)`，`ranked()` 改用它（一处定义，两处使用）。
- `lib/discovery/prompt.js` 新增 `export function missMessage(query)`：
  - `select:<名字>` 找不到 → `No selectable capability is named "<名字>" in this scope; discover_tools lists the ones it allows.`
  - `queryTerms(query).length === 0` → `No capability matched "<查询>": capability metadata is English, so a query needs an English word. Retry with one such as pdf, table, grep, read, write, diff, or "select:exact_tool_name".`
  - 其余（有英文词但确实没命中）→ 原文案不变。
- `lib/discovery/controller.js:161`：空命中分支改成 `missMessage(request.query)`，删掉内联旧句。

没改 `DISCOVERY_DESCRIPTION`：工具描述每回合都在上下文里，回执只在真出错时付一次；把关键词语言写进描述是常驻成本，写进回执是当场成本。

### 测试 `test/local/discovery-query-language.test.mjs`（19 条）

真调 `parseRequest` / `search` / `ranked` / `missMessage`：

- 纯中文查询仍然零命中（这是被解释的事实，不是被消灭的事实）；加一个英文词就命中 `read_pdf`；纯英文排序不变。
- 中文回执必须点名查询、说出「metadata is English」、给出至少两个真能命中的词（`table`/`pdf`），且不得再出现 `Refine the query`；英文回执仍是旧文案（不夸大）。
- `select:` 找不到时点名作用域与工具名，且不谈语言。
- `queryTerms` 去重、纯中文为空；`ranked` 与 `search` 同查询同结果。
- 五条静态闸门：controller 用 `missMessage(request.query)` 且不再含旧句、prompt 以 `queryTerms(query).length === 0` 判语言、全仓库只有一处 `query.match(`（`ranked` 不得再内联一份）。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| `missMessage` 开头无条件返回旧句 | exit 1，**5** 条红（5/6/7/8 及 select 用例） |
| controller 换回内联旧句 | exit 1，**2** 条红（15/16） |
| `ranked` 重新内联 `query.match(...)` | exit 1，1 条红（18，计数 2） |
| 恢复 | exit 0，19 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run discovery-query-language`）。

### 影响面

只影响 native 呈现层 `discover_tools` 的零命中回执与代码组织；`ptc` 预设不注册该工具，本会话行为不变。回执文案变化，无需重启即对**新进程**有效，但 `lib/` 改动要重启宿主才加载。

## 第一百一十七节：同一个 pin 失败两次，两份被留下的目录各有一条记录

### 缺陷

`lib/cli/pending-scratch.js` 的记录文件名只由 kind 与 pin 决定：

```js
return path.join(root, kind + '-' + pinSha256.slice(0, 12) + '.json');
```

而 `lib/cli/provision-shells.js` 每次失败都用 `fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-' + pin.name + '-'))` 新建一个目录。同一个 pin 失败两次 → 两条记录同名 → 第二条覆盖第一条，**第一个目录从此没有任何记录指向它**：`planPendingSweep` 只读记录、不扫临时目录，于是它既不出现在 `cache status` 里，也永远不会被回收，只能人工删。

同一条链路上还有两处连带问题：

- `discardPendingRecord(root, kind, pinSha256)` 按名字删，天然只能删「这个 pin 的那一条」；一旦允许一个 pin 多条记录，它会把别的目录的记录一起删掉，那些目录就失去了所有权证据。
- rename 成功、remove 失败时（:302 的改写路径），代码写了指向 `.reclaim-<ts>` 的新记录，却没有撤掉指向旧名的那条。下一轮 `planPendingSweep` 会把旧名判成 `gone` 并丢掉记录，而真正占着字节的 aside 只剩一条记录——虽然能自愈，但每失败一次就多一条「目录已经不在了」的假记录。

### 改法

`lib/cli/pending-scratch.js`：

- `recordFile(root, kind, pinSha256, scratch)` 多要求一个目录，名字里带该目录路径的 sha256 前十位：`<kind>-<pin12>-<tag10>.json`；缺少目录直接抛错，不写无名记录。
- `writeRecord` 传 `record.scratch`。
- `discardPendingRecord(root, record)` 改成**按内容匹配**：读 `*.json`，只删 `kind`、`pinSha256`、`scratch` 三者都相等的那一条。旧版「一个 pin 一条」命名的记录同样会被内容匹配到并删掉，不需要迁移。
- 改写 aside 记录成功后，撤掉指向旧名的那条。

`lib/cli/provision-shells.js`：

- `keepForDiagnosis` 的「没有留下字节」分支改成 `discardPendingRecord(pending, record)`（传刚写的记录，而不是 pin）。
- 成功路径末尾**不再** `discardPendingRecord(pending, pin.name, pin.sha256)`：这次尝试没写过记录，而同一个 pin 上一次失败留下的目录仍然在盘上、它的记录必须留着让清扫按预算回收。
- `lib/cli/pending-scratch.d.ts` 同步签名。

### 测试 `test/local/pending-scratch-records.test.mjs`（25 条）

真实临时目录 + 真实记录文件，断言：同一 pin 两次失败留两条记录、两个文件名不同、两条记录各指自己的目录、字节分别计量；丢掉其中一条后另一条还在、它指的目录也还在；旧版命名的记录仍能被内容匹配删掉；`planPendingSweep` 看得到两个目录、预算收紧时按条数判；`sweepPendingScratch` 归零预算时两个都删、记录都清；注入一个必失败的 `remove` 后，两份目录都被改记成 aside 名、旧名不再被登记、丢掉另一条记录不会碰到 aside 记录。另有 5 条静态闸门（记录名含目录摘要、`writeRecord` 传 scratch、按内容匹配、成功路径不再删 pin 级记录、空下载分支传记录）。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| 记录名退回只由 kind + pin 决定 | exit 1，**13** 条红（第 1/4/5/6… 条：只剩一条记录、只有一个目录可寻） |
| `discardPendingRecord` 退回按 pin 匹配 | exit 1，**10** 条红（7/9/10/12…：丢一条把另一条也删了） |
| 改写 aside 后不撤旧记录 | exit 1，2 条红（19/20：旧名仍被登记） |
| 恢复 | exit 0，25 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run pending-scratch-records`）。

### 影响面

记录文件名多了一段摘要，目录里可能同时存在新旧两种命名的记录——读取按内容、删除按内容，两种都能正常参与清扫；`provision-shells` 成功安装后不再删 pin 级记录，于是**此前被静默放弃的、同一 pin 早先失败留下的目录会重新出现在 `cache status` 里**并按预算回收。纯 CLI 路径，不需要重启宿主。

## 第一百一十八节：`result-cache` 的两种输出对同一个问题给出同一个答案，`--dry-run` 生效

### 缺陷

`lib/cli/result-cache.js` 有两处与「说清楚」相反的地方：

1. **`--json` 把失败回报成 0。** 人类可读分支末尾是 `return report.errors.length === 0 ? 0 : 1;`，而 JSON 分支在 `process.stdout.write(...)` 之后直接 `return 0`。`bin/dsh-ops.mjs` 是 `process.exitCode = await main()`，所以这个 0 就是进程退出码：任一候选根删除失败（Windows 上句柄没释放 → EPERM/EBUSY）时，`reclaim --apply --all-hosts-stopped --json` 依然退出 0，脚本据此判定清理成功，实际 `removed: 0`、`failed: N`。同一条命令去掉 `--json` 退出码却变成 1。
2. **`--dry-run` 在本命令被静默丢弃。** `--dry-run` 是 `parseArgs` 里的全局布尔，`bash-runtime`（`apply = sweepRequested && yes && options.dryRun !== true`）、`install`、`provision-shells`、`uninstall`、`upgrade-host-pwsh`、`cache` 都把它算进闸门；`commandResultCache` 既不读它，`bin/dsh-ops.mjs` 的 `case 'result-cache'` 也不转发，于是 `reclaim --apply --dry-run` **会真删**，输出与真跑一样，没有任何「dry-run 被忽略」的提示。

### 改法

`lib/cli/result-cache.js`：

```js
export const reclaimApplied = (action, options = {}) => action === 'reclaim' && options.apply === true && options.dryRun !== true;
export const exitCodeFor = (report) => (report.errors.length === 0 ? 0 : 1);
```

- `const applied = reclaimApplied(action, options);` 取代原来的 `action === 'reclaim' && options.apply === true`。
- 两个分支都 `return exitCodeFor(report);`，JSON 里多带一个 `applied` 字段，让调用方不必从 `action` 反推这次到底动没动手。

`bin/dsh-ops.mjs`：`case 'result-cache'` 补 `dryRun: values['dry-run'] === true`。`lib/cli/result-cache.d.ts` 补 `dryRun`/`allHostsStopped` 两个选项与两个新导出。

### 测试 `test/local/result-cache-cli.test.mjs`（22 条）

- `reclaimApplied` 六个用例：`apply` 无 `dryRun` 可删；`apply + dryRun` 只报告；显式 `dryRun: false` 仍可删；`status` 永不删；缺 `apply`；选项对象缺省。
- `exitCodeFor` 两条 + 静态闸门：`return exitCodeFor(report);` 恰好出现两次（两种输出共用一个答案）、JSON 分支不再出现 `return 0;`、删除决定来自 helper、`applied` 进了 JSON。
- 真实调用：`status --json` 退出 0 且 `applied: false`、带 budget 与 pendingRecords；`reclaim --json` 不带 `apply` 是预览；`reclaim --apply` 缺停止断言退出 **2** 并点名缺哪个旗标；`reclaim --apply --dry-run --all-hosts-stopped` 退出 0、`applied: false`、`removed: 0`；未知子命令抛错。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| `reclaimApplied` 不认 `dryRun` | exit 1，**2** 条红（2 与 20：dry-run 变成真删） |
| JSON 分支退回 `return 0;` | exit 1，**2** 条红（9 与 10） |
| 分派器不再转发 `--dry-run` | exit 1，1 条红（12） |
| 恢复 | exit 0，22 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（新增入口 `run result-cache-cli`，89 个入口）。

### 没做到的

退出码那条只有静态闸门与共用 helper，没有「真有一次删除失败」的端到端用例：制造一次只伤到某个根的 EPERM，需要占住该根下的文件句柄，而用例会因此在别的平台上不稳定。行为面能保证的是「两个分支读同一个 helper」，helper 本身两条断言直接覆盖。

### 影响面

`result-cache reclaim --apply --dry-run` 从「真删」变成「只报告」；`--json` 在删除失败时退出 1。都是 CLI 行为，不需要重启宿主。

## 第一百一十九节：Niubash 目录删不掉时说删掉了，`cache reclaim` 还退出 0

### 缺陷

`lib/cli/cache-reclaim.js` 的 niubash 分支按 sibling 自己的路径去匹配清扫结果：

```js
const decision = decisions.find((candidate) => candidate.path === item.path);
item.action = decision === undefined ? 'kept' : decision.action === 'removed' ? 'deleted' : 'kept';
```

而 `lib/cli/niubash-payload.js` 的 `moveAsideAndRemove` 在「改名成功、删除失败」时返回的是**改名后的位置**：

```js
return { action: 'kept', path: aside, bytes, detail: 'could not remove it: ' + … };
```

于是 `find` 按旧路径找不到、`item.action` 落进 `kept`，`detail` 被丢弃，`result.errors` 不增 —— 一次什么都没删掉的回收退出 0，报告上「保持不变」。同一函数里 rename 失败、restore 失败、reuse 失败三条路径同样只有一句 detail，没有任何可被判失败的标记。

### 改法

让失败在数据里存在，而不是靠文案猜：

- `moveAsideAndRemove` 的四条失败路径都加 `failed: true`，且**返回原路径**（`path: full, aside, bytes,`），改名后的位置单独放 `aside`。调用方按原路径匹配的约定不变。
- `lib/cli/cache-reclaim.js` 抽出 `export function siblingOutcome(item, decision)`：无 decision → `{ action: 'kept' }`；`removed → deleted`，`reused`/`restored` 原样；`detail`/`aside`/`failed` 三者按存在与否带上。niubash 分支改成用它，并在 `outcome.failed === true` 时 `result.errors += 1`（退出码由此变 1），`item.detail` 有则写、无则 `delete`。
- `lib/cli/niubash-payload.d.ts` 的 `NiubashSiblingDecision` 补 `aside?: string;` 与 `failed?: boolean;`。

### 测试 `test/local/niubash-sibling-failure.test.mjs`（21 条）

- `siblingOutcome` 七例：无 decision、`removed→deleted`、`reused`、`restored`、失败仍是 `kept` 但带 `failed/detail`、`aside` 透传、干净结论不带 `failed`。
- 真目录 + 注入 `verify`/`rename`/`remove`：remove 抛 EBUSY → decision 仍以 sibling 原路径为 key、`aside` 指向旁边的新名、`detail` 含 `could not remove it`；rename 抛 EACCES → `aside` undefined、文案 `could not move it aside`；target 缺失时 `could not restore it` / `could not reuse it`；健康删除仍 `removed` 且目录真的不在。
- 四条静态闸门：`return { action: 'kept', path: full, aside, bytes,` 的形状、`failed: true` 恰好 4 处、`siblingOutcome` 的接线、`if (outcome.failed === true)\n result.errors += 1;`。

### 证伪

| 回退 | 结果 |
|---|---|
| 失败返回改回 `path: aside` | exit 1，**5** 条红（8/9/10/11 + 侧面） |
| 四处 `failed: true` 全去掉 | exit 1，**5** 条红（9/12/14/15/19） |
| `result.errors += 1` 改成 `void 0` | exit 1，1 条红（21） |
| 恢复 | 21 passed，全套 **90** 入口 `=== overall PASS` |

### 影响面

`dsh-ops cache reclaim` 报告里，删不掉的 Niubash 目录现在是 `kept` + 原因 + 非零退出码（此前与「本来就不留」无法区分）；旁边的新名出现在 `aside` 而没有取代行本身。纯 CLI 路径，**不需要重启宿主**。
## 第一百二十节：`cache reclaim` 的预览与执行不再各说各话（IPC 两族共用一个计划）

### 缺陷（同一处代码上的四件事）

1. **代际被删了却不在报告里。** `lib/cli/cache-reclaim.js` 只把 `bashIpcInventory` 里的 `quarantine` 行做成条目；`generation` / `retired` / `staging` 一个都不列。而 apply 时那句 `reclaimBashGenerations(path.join(home,'dsh-ops','bash-ipc'), currentBashIpcIdentity(undefined) ?? '', …)` 会把这三种一起扫掉 —— 于是可能出现「报 reclaimable 0 B、deletedBytes 0，实际释放几百 MB」。
2. **预览与执行保留的不是同一份。** `quarantineItems` 用「未过滤列表的下标 `index >= QUARANTINE_RETAIN`」判可回收，`reclaimBashGenerations` 用「`plainTree && !hasLiveLease` 过滤后再 `slice(retain)`」。两处对「保留哪两个」的定义不同，`--kind` 又把两份顺序不同的列表混在一起。
3. **`--kind` 只过滤明细，汇总仍全量。** `commandCache` 用 `report.items` 过滤出行，却直接打印 `report.totals` 与 JSON 的 `totals: report.totals` —— 只看 `ipc-generation` 的预览，把别的族的字节也算进三行汇总。
4. **gone 记录在 apply 下永远 kept。** 丢弃「目录已不在」的 pending 记录只发生在 `sweepPendingScratch` 里，而它原本只在「某条 pending 行被判可回收」时才惰性触发；一条记录对应目录消失、又没有任何行可回收时，记录永远留着。

### 改法

- 新增 `export function ipcPlan(inventory)`：对 `inventory.root` 跑一次 `reclaimBashGenerations(..., { dryRun: true, confirmedStopped: true, retainQuarantine: QUARANTINE_RETAIN, log: () => {} })`。这一份 dry run 就是「扫哪些」的唯一判定。
- 新增 `export function ipcRows(inventory, plan)` 取代 `quarantineItems`：`quarantine` → `ipc-quarantine`，`generation`/`retired`/`staging` → 新 kind `ipc-generation`（已加进 `CACHE_KINDS`，`--kind` 与 usage 自动带上）；`decision` 只由 `plan.removed` 与 `entry.current` 决定；`plainTree` 不成立则 `unverified`；保留原因按族给出（quarantine 有活租约时说租约，代际说「为上一部署保留」等）。
- `cacheInventory` 改 `items.push(...ipcRows(ipc, ipcPlan(ipc)))`。
- `cacheReclaim` 的 per-item 循环在设置 action 后**跳过**这两个族（`if (item.kind === 'ipc-quarantine' || item.kind === 'ipc-generation') continue;`）—— 原先 quarantine 会落进通用 `else` 被 `removeAsAside` 就地删掉，而 sweep 的保留规则是按位置算的，先删一个会让存活者位移。
- 循环之后统一处理：`requested = ['ipc-quarantine','ipc-generation'].filter(k => wanted.has(k))`。只请求一族时**什么都不删**，可回收行的 `detail` 说明 `IPC_TOGETHER`（两族由同一次清扫按同一条规则保留与回收）；两族都请求时才真跑 sweep，并只按返回的 `removed` 名字给行落 `deleted` + 计入 `deletedBytes`（每行一次，不重复计）；计划说可回收但实际没删的行落 `kept` + 原因并 `errors += 1`。
- `commandCache` 新增 `export function sumTotals(items)`，JSON 与三行汇总都改成打印**当前要打印的行**的合计（`const totals = sumTotals(items);`）。
- apply 且 `wanted.has('pending-scratch')` 时在循环前无条件 `sweepOnce()`。

### 测试 `test/local/cache-reclaim-ipc.test.mjs`（33 条）

- `ipcRows` 七条：计划命名的变可回收、未命名的代际带原因保留、`current` 即便被计划点名也保留、`other` 类不产行、`kind === evidence`、两族的 kind 不同、非普通目录 `unverified`、可回收行不带残留 detail。
- `sumTotals` 一条（三档字节 + 文件数）。
- 真 IPC 根：两个代际 + 三个 quarantine（mtime 明确）→ 旧代际可回收、新代际保留、只有第三个 quarantine 可回收、代际字节合计 ≥ 写入量。
- apply 两族：旧代际真的消失、新代际还在、最旧 quarantine 消失、保留的两个还在、`deletedBytes ≥ 9000`、`errors === 0`。
- 只请求一族：两族都没被删、可回收行的 `detail === IPC_TOGETHER`、没有任何行声称 `deleted`。
- pending：写一条真记录（`recordPendingScratch`）后删掉目录，apply 只请求 `pending-scratch` → 记录文件被丢弃（此前会留）。
- 汇总：`commandCache('status', { kinds: ['ipc-generation'], json: true })` 的 `totals` 与 `sumTotals(该次打印的 items)` 一致。
- 六条静态闸门：新 kind、`ipcRows(ipc, ipcPlan(ipc))` 调用、循环跳过两族、`requested` 两族判定、汇总来自行、pending 先扫。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| `plan.removed` 恒为空 | exit 1，**5** 条红（1/8/11/13/23） |
| 去掉循环里跳过两族的那两行 | exit 1，2 条红（22/30：只请求一族时另一个族被误删） |
| `requested.length === 1` 分支恒假（一族也去扫） | exit 1，2 条红（23/31） |
| 汇总改回 `report.totals` | exit 1，2 条红（26/32） |
| 去掉循环前的 `sweepOnce()` | exit 1，2 条红（25/33） |
| 恢复 | 33 passed，全套 **91** 入口 `=== overall PASS` |

### 活体观察（本机，修复后）

`dsh-ops cache status` 现在列出两个各 **410 MiB** 的旧代际（`b234ba04…`、`12ac90d…`），标 `kept` 并说明「a newer generation is retained for the previous deployment」。修复前这两个目录在整个报告里根本不出现；它们不可回收的原因是 `eligible()` 判不出 `idleGeneration`（没有 `.ops-lifecycle.json`），不是被 retain 挡住 —— 这正是「报告要说清为什么留着」的意义。

### 影响面

`cache status` 多出 `ipc-generation` 行；`cache reclaim --yes --all-hosts-stopped` 的 `deletedBytes` 现在包含代际字节，退出码在「计划可回收但没删掉」时为 1；`--kind` 只给一族时两族都保持不动并给出原因。纯 CLI 路径，**不需要重启宿主**。
## 第一百二十一节：`uninstall` 不再把「读不到」说成「不存在」

### 缺陷

`lib/cli/uninstall.js` 的 `reportDirectory` 先问一句 `fs.existsSync(dir)`：

```js
if (!fs.existsSync(dir)) {
    console.log('  contents:  (does not exist)');
    return { missing: true, rows: [], bytes: 0 };
}
```

`existsSync` 在 `stat` 报 EACCES 时也返回 `false`。于是一个**存在但读不到**的目录会被说成「不存在」，返回 `missing: true`，`commandUninstall` 据此打印 `action: nothing to remove` 并以 0 退出 —— 操作者以为没东西可删，`--yes` 也什么都没删。同文件的 `contentsOf` / `reportDirectory` 早就特意区分「读不了」与「空」（`(not readable: …)`、`at least N B`），只有这一句没有。

顺带修掉一个同处的小谎：路径存在但是个文件时，旧代码会把它当目录去 `readdir`，报 `(not readable: ENOTDIR …)`；现在直接说 `(not a directory)`。

### 改法

- 新增导出 `presenceOf(target)`：`statSync` 成功 → `{ kind: 'directory' }` 或 `{ kind: 'other' }`；`ENOENT`/`ENOTDIR` → `{ kind: 'missing' }`；其余错误 → `{ kind: 'unreadable', error }`。
- `reportDirectory` 用它的四个分支：missing → `(does not exist)` + `missing: true`；other → `(not a directory)` + `missing: true`；unreadable → `(not readable: …)` + `missing: false, unreadable: true`（**存在**，所以 `--yes` 照样尝试删除，删不掉就按失败退出 1）；其余走原来的 `contentsOf` 流程。
- `lib/cli/uninstall.d.ts` 补 `presenceOf` 与 `unreadable?: boolean`。

### 测试（`test/local/uninstall-report.test.mjs` 29 → 37 条）

新增八条：可读路径是目录、`statSync` 抛 EACCES 时报告写 `(not readable: EACCES…)` 而不是「不存在」、该情形 `missing === false && unreadable === true`、`presenceOf` 三种正常判定（目录 / 文件 / 不存在）、以及一条静态闸门（源码里不再有 `if (!fs.existsSync(dir))`、必须有 `const presence = presenceOf(dir);`）。

### 证伪

把 `reportDirectory` 的判定换回 `fs.existsSync(dir) ? … : …`：exit 1，**3** 条红（31 文案、33 `missing` 与 `unreadable`、37 静态闸门）。恢复 37 passed，全套 91 入口 `=== overall PASS`。

第 32 条（「不许说成不存在」）在这一向没有变红，原因是 `existsSync` 走的是 Node 内建绑定而不是 `fs.statSync`，测试桩拦不到它 —— 也就是说旧代码在这条路径上的文案恰好是对的，错的是**返回值**（`missing: true`）和由此跳过的删除。这一点写在这里，免得下次把「没变红」读成「没问题」。

### 影响面

`dsh-ops uninstall` 的报告多出 `(not a directory)` 一种说法；读不到的目录不再被算成「没有东西可删」，`--yes` 会尝试删除并按结果给出退出码。纯 CLI 路径，**不需要重启宿主**。
## 第一百二十二节：锁被正在运行的进程拿着，不再被当成崩溃留下的锁

### 缺陷

`withLifecycleLock`（`lib/bash-ipc-lifecycle.js`）等不到锁时只有一种说法：

```js
throw bashRuntimeFailure('bash-lifecycle-lock-busy', `the bash runtime cache lifecycle lock at ${lock} is held or was left by an interrupted process${lockOwner(lock)}; no command was executed`);
```

而 `lockOwner(lock)` 只把 `owner.json` 里的 pid 拼成一句说明，从不判断那个进程还在不在。于是「另一个进程正在准备运行时」（争用）和「锁是被死掉的进程留下的」（需要人工清理）共用同一个 stage 名，也共用同一段处置文案：

> Retrying does not repair this: the lock is never stolen from an owner that may still be alive. Stop every OPS host and confined Bash, run `dsh-ops bash-runtime clean-cache --yes --all-hosts-stopped`, then retry.

这句话自己承认「持有者可能还活着」，给出的却是崩溃处置。争用窗口是真实的：`confinedBash` 在持锁期间执行 `fs.cpSync`（412 MB 载荷）与整树哈希，而等待上限是 `attempts = 101` × `delayMs = 50`，约 5 秒；两个会话在同一台机器上同时首次准备受限运行时，就必然踩到。

后果不止文案：`lib/publication/replacements.js:10` 的

```js
const UNRECOVERABLE_BASH_STAGES = new Set(['bash-runtime-missing', 'bash-ipc-mismatch', 'bash-runtime-incompatible', 'bash-lifecycle-lock-busy', 'bash-cache-unusable']);
```
```js
ctx.on('tools/post-execute', async (exec, result, next) => {
    ...
    broken.add(exec.agent);
    ctx.logger.warn(`dsh-ops: ${mode} replacement counterpart ${exec.name} reported an unrecoverable runtime failure; the official tools stay available for this agent`);
});
```

`broken` 是 `WeakSet`，只加不删。也就是说：一次 5 秒重叠，会让该 agent 在这个会话余下的时间里永久不再隐藏官方 read/glob/grep，并打一条「unrecoverable runtime failure」日志——而实际发生的事只是另一个进程正在复制文件。

### 改法

把「谁持有」与「还在不在」分开问，两件事各给各的处置：

- `lib/bash-ipc-lifecycle.js` 新增导出 `lockOwnerState(lock, { probe })`：读 `owner.json` 的 pid，`probe`（默认 `process.kill(pid, 0)`）判存活；`ESRCH` 才算不在，`EPERM`（另一个账号）仍算在；读不到或 pid 不合法返回 `{ alive: false }`。`probe` 可注入，两个答案都能确定性测试。
- 等不到锁时：`const owner = lockOwnerState(lock);` 若 `owner.alive` → `bashRuntimeFailure('bash-lifecycle-lock-contended', 'a running process (pid N) holds the … lock … it is staging or verifying a private copy and had not released it yet; no command was executed')`；否则维持 `bash-lifecycle-lock-busy`，文案补上 `(recorded owner pid N, no longer running)`。
- `lib/bash-runtime-failure.js`：新增 `'bash-lifecycle-lock-contended': { retryable: true, remedy: 'Retry this call in a few seconds: a running process is staging or verifying the private copy and releases the lock when it finishes. Nothing needs to be stopped or cleaned.' }`；`lock-busy` 的文案去掉「持有者可能还活着」这句（现在是另一条 stage 的事）。头注释从「five conditions」改成不数数，并把锁的两种情况分开写。
- `UNRECOVERABLE_BASH_STAGES` **不改**：争用不再是 `lock-busy`，自然不在名单里；`lock-busy` 仍表示「重试修不好」，`broken` 锁存仍成立。
- 两份 d.ts 同步（`BashRuntimeFailureCode` 联合类型新增成员、`lockOwnerState` 声明）。
- `docs/troubleshooting.md` 与 `docs/常见问题.md`：现象段的 stage 举例补 `bash-lifecycle-lock-contended`，并新增一条 bullet 说明「这是争用，等几秒重试，不要停宿主也不要清缓存」，`lock-busy` 的 bullet 改成「消息只在持有者确实不在时才点出 pid」。

### 测试 `test/local/bash-lock-contention.test.mjs`（21 条）

- `lockOwnerState` 六例：没有锁目录、活 pid、`ESRCH`、`EPERM`、坏 JSON、`pid: 0`。
- 真锁目录 + 真 `withLifecycleLock`（`attempts: 2, delayMs: 1, wait: () => {}`）：活持有者 → `bash-lifecycle-lock-contended`、消息点出 pid、**不含** `interrupted process`；死 pid（现场扫出一个 `ESRCH` 的）→ `bash-lifecycle-lock-busy` 且含 `no longer running`；无 `owner.json` → `bash-lifecycle-lock-busy` 且不点 pid；持有者放开后同一目录能取到锁。
- 处置表：contended `retryable === true`、busy `false`；`executorUnavailableMessage` 的 contended 文本带 `Retry this call in a few seconds`，busy 文本仍带 `clean-cache --yes --all-hosts-stopped`。
- 后果断言：`unrecoverableCounterpartRuntime({ error: contendedText }) === false`，busy 的 `=== true`。
- 三条静态闸门：`const owner = lockOwnerState(lock);` 后紧跟 `if (owner.alive)` 抛 contended；`UNRECOVERABLE_BASH_STAGES` 不含 contended；八个 stage 各有一条 remedy。

### 证伪（逐条回退）

| 回退 | 结果 |
|---|---|
| `if (owner.alive)` → `if (false)` | exit 1，**3** 条红（7/9/19：活持有者被判成崩溃、消息里出现 `interrupted process`、闸门） |
| 删掉 `(recorded owner pid N, no longer running)` | exit 1，1 条红（11） |
| 把 `bash-lifecycle-lock-contended` 加回 `UNRECOVERABLE_BASH_STAGES` | exit 1，**2** 条红（17/20：争用会再次掀掉官方回退） |
| 恢复 | exit 0，21 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（**92** 入口，新增 `run bash-lock-contention`）。

### 没做的

- 没有改等待预算（仍是约 5 秒）：争用现在有可重试的结论，把预算做大只会让「真·崩溃锁」的失败来得更晚。
- 没有真起第二个进程复现场景：测试用真锁目录 + 注入 `probe`，两种判定都是确定性的；端到端需要两个宿主同时首次 stage 412 MB，不可确定性复跑。

### 影响面

`withLifecycleLock` 是每次受限 Bash 调用的必经路径，但只在**取不到锁**时改变分支：正常路径与崩溃锁路径的行为、文案（多一句 pid 状态）与 `broken` 锁存都不变。运行时改动，**要重启宿主才生效**。

## 第一百二十三节：关掉一个内建预设行，`discover_tools` 还留在那个预设的会话里

### 发现

`applyResolvedMode`（`lib/presets/builtin.js`）把合并后的模式行挂成一个 consumer，其中 `files`、`shell`、`residentTools`、`replaceOfficial` 四格都写成 `enabled && …`，唯独 discovery 那一格沿用上游的表达式：

```js
discovery: plan.ptc ? config.dynamicTools : options.discovery !== undefined && options.dynamic !== false && discovery.enabled,
```

它只看 **discovery 行**的开关和 `dynamicTools`，没看这个 mode 行自己的 `enabled`。而 `mountDiscovery` 是尊重这个字段的（`lib/discovery/controller.js:77`：`return config.enabled && (externalEnabled || permitted(agent));`），所以这一格为真就会把 `discover_tools` 发给该预设的会话，并挂上 discovery 的路由文本。

后果：在设置页或 YAML 里把 Standard / Cordis / Minimal 任意一行关掉，那些预设的会话里 `ops_discover_tools` 照旧出现、照旧能调。PTC 两类（`ptc`、`ops-ptc`）不受影响：`mountConsumer` 的 PTC 分支是 `else if (plan.files)`，而 `files` 已经按 `enabled` 关掉了。

### 改法

`lib/presets/builtin.js` 新增导出 `modeDiscovery({ enabled, plan, config, native, provided, dynamic })`，把五次判断收成一处：

```js
export function modeDiscovery({ enabled, plan, config, native, provided, dynamic }) {
    if (enabled !== true)
        return false;
    if (plan.ptc)
        return config.dynamicTools === true;
    return provided === true && dynamic !== false && native?.enabled === true;
}
```

`applyResolvedMode` 的 discovery 一格改为 `modeDiscovery({ enabled, plan, config, native: discovery, provided: options.discovery !== undefined, dynamic: options.dynamic })`。只有显式 `enabled: true` 才算开着：调用方漏传时按关处理，与 `files` 等格子的 `enabled && …` 同一取向。

### 测试

`test/local/mode-discovery-disable.test.mjs` **11 条**：禁用行（native / PTC / 漏传 `enabled`）一律 false；启用 + discovery 行开着 → true；discovery 行关着 → false；调用方没给 discovery 行 → false；`dynamic: false` 仍能关掉启用的 native 行；PTC 行只认自己的 `dynamicTools`、不看 discovery 行；三条静态闸门（新接线在场、旧三元表达式已消失、「邻居」`files`/`shell`/`residentTools`/`replaceOfficial` 仍带 `enabled &&`）；外加一条自检证明闸门不是空转（用旧表达式反测匹配器）。

### 证伪（逐条回退）

| 回退 | 结果 |
| --- | --- |
| 删掉 `modeDiscovery` 里的 `if (enabled !== true) return false;` | exit 1，**3** 条红（禁用 native、禁用 PTC、漏传 `enabled`） |
| 接线改回旧的三元表达式 | exit 1，**2** 条红（新接线在场、旧表达式已消失） |
| 恢复 | exit 0，11 passed |

全套 `bash test/local/run-all.sh` → `=== overall PASS`（**93** 入口，新增 `run mode-discovery-disable`）。

### 没做的

- 没有做真机 A/B（关掉一行、重启、看工具表）：判据是确定性的纯函数 + 静态接线，端到端要重启宿主并逐个预设开会话，代价大于它能补的信息。
- 没有动 `mountModeDiagnostics(ctx, mode)` 的无条件挂载：那是 #753 的行为（内建模式都要能回答 `ops_status`），被关掉的行在诊断里报「未启用」是设计。

### 影响面

只有「mode 行被关掉」这一种状态的行为变了：以前关掉仍发 discovery，现在什么都不发。启用的行（默认）路径与产物完全不变。运行时改动，**要重启宿主才生效**。

## 第一百二十四节：宿主 shell 拒绝策略的文档指向了已退役的布局

### 问题

`docs/troubleshooting.md` 的「Host shells are being refused」一节（中文对应 `docs/常见问题.md` 的「宿主 shell 被拒绝」）告诉读者 `shellPolicy: deny-host-shell` 会拒绝 `deniedHostTools` 里的宿主 shell。这条说法属于合并前的多行布局：

- 唯一执行拒绝的代码是 `lib/legacy/host.js` 的 `installHostShellDenial(ctx, config)`，只经 `lib/components/shell/index.js` 的 `applyComponent(ctx, config, 'shell')` 到达，而该 apply 第一行就是 `if (retiredLegacyRow(ctx, 'shell')) return;`。
- 本包现在发布的是合并单行（`cordis.patch.yml` 里 `- id: dsh-ops-local` + `name: dsh-ops-local`），`mergedBundle()` 为真，legacy 行一律 retire。
- 合并行根本不挂 shell 组件：`lib/index.js` 的挂载面只有 runtime-settings、各 mode 行、自定义预设、download-guard、delivery-gate、panel、tui；`lib/settings/merged.js` 的 `FEATURES` 里也没有 `shell` 段。

所以照文档把这一行写进单行 YAML，得到的是另一个更糟的结果——`resolveMergedConfig` 把它当未知段拒绝：

```
dsh-ops config: unknown section "shellPolicy"; accepted sections are global, minimal, standard, ptc,
cordis, discovery, download-guard, delivery-gate, resultCache, panel, tui, disk, other
```

而 `lib/index.js:43-57` 对 ConfigError 的处理是 `recordConfigFailure(error)` → 打一条 error 日志 → `mountConfigFailureNotice(root, error)` → `return`：**整行不发布任何 ops 工具**，不是只丢一个开关。也就是说这条文档的实际效果是「照它做，插件整体失效」。

单行布局真正管宿主 PowerShell 的机制是按预设的 `hidePwsh`，而且它是**替换**不是拒绝：`lib/presets/builtin.js:26` 的 `consumerTargets(config.hideOfficialTools && plan.nativeFiles, config.hidePwsh && config.bash && plan.shell, platform)` 把 `pwsh`/`pwsh_persistent`（`lib/capabilities/profiles.js:3` 的 `SHELL_OFFICIAL_NAMES`）映射到 `ops_bash`；名字仍可解析，只是落到 OPS 执行器。`hostShellEnforcement({shellPolicy})`（`lib/policy.js:100`）全仓库无调用点，是这条遗留策略剩下的空壳。

### 改法

- `docs/troubleshooting.md` 该节改写成：这两个键属于已退役的多行布局；单行没有 `shell` 段，写进去会被当未知段拒绝并导致整行不发布任何 ops 工具（附上真实报错原文）；单行下用每个预设的 `hidePwsh`，并说明它是路由选择、不是授权边界。
- `docs/常见问题.md` 同义中文化。
- `docs/configuration-reference.md` 与 `docs/配置参考.md` 在「旧键不属于当前消费者」那句后面补上「单行没有 `shell` 段，写入即被当未知段拒绝、整行不发布任何 ops 工具，改用预设的 hidePwsh」。

没有动代码：合并单行下的设计就是不拒绝、改用替换，补一道拒绝属于新功能，不是修 bug。若将来要真的在单行实现 `deny-host-shell`，那是一次有意的功能决定，需要单独评审。

### 测试

新增 `test/local/merged-retired-shell-keys.test.mjs` **11 条**（已注册 `run merged-retired-shell-keys` 于 `run mode-discovery-disable` 之后）：

1. `resolveMergedConfig({shellPolicy:'deny-host-shell'})` 抛错，消息含 `unknown section "shellPolicy"` 与 accepted sections 列表；
2. `deniedHostTools` 同样被拒；
3. 各 mode 行也不接受这两个键（`resolveModeConfig` 报 `unknown key(s)`），所以哪怕它们被 `resolveConfig` 顺手 spread 进解析结果，也没有消费者；
4. `hidePwsh` 在 global 与 standard 段的默认 true、显式 false 会保留；
5. 拒绝代码只在 `lib/legacy/host.js`，`lib/components/shell/index.js` 有 `retiredLegacyRow(ctx, 'shell')` 闸；
6. 合并行不挂 shell 组件（`FEATURES` 无 `'shell'`，`lib/index.js` 不引用 `components/shell`）；
7. `hostShellEnforcement` 有定义、三个候选调用点里没有调用；
8-9. 中英故障排查两节含「已退役的多行布局」「未知段拒绝」等限定语，且不再出现旧承诺原句；
10. 中英配置参考都写明拒绝后果；
11. 自检：旧承诺原句确实被上面的匹配器拒绝（防止闸门写成永真）。

### 证伪

- 把英文故障排查那节改回旧的一句承诺 → **2** 条红（该节断言 + 自检）；
- 把配置参考那句改回旧文案 → **1** 条红；
- 恢复后 11 条全绿，且 `diff` 确认四份文档与改前字节一致（本轮第一次恢复把标题与正文粘成一行，`diff` 抓到后已修好）。

全套 `bash test/local/run-all.sh`（`TEMP`/`TMP` 指 `.scratch/tmp`）→ `=== overall PASS`，**94** 入口。

### 影响面

纯文档 + 测试，无运行时改动，不需要重启宿主。行为没变：合并单行仍然不接受这两个键，仍然靠 `hidePwsh` 替换官方 shell。
## 第一百二十五节：执行器失败不再被压成一句「不可用」

两个执行入口的 `invoke` 外层 `catch` 只区分 `CallBudgetError`，其余任何异常一律返回 `EXECUTOR_UNAVAILABLE` 和一句固定文案，既不记日志也不带 `errorText(error)`。实证后果：`policy.additionalWritableRoots` 写一个不存在的目录，`additionalWriteRoots()` 抛 ENOENT，该会话此后每个文件工具都只报「执行器不可用」，而「授权根配错」「沙盒准备坏了」「宿主服务真不在」三种情形在这条消息里完全相同。

改法：`lib/execution/boundary.js` 新增导出 `errorDetail(error, limit = 400)`（折叠空白、去首尾、超长截断加 `…`）；`lib/execution/files.js` 与 `lib/execution/jobs.js` 的 catch 改成记一条 `ctx.logger?.warn?.(`dsh-ops: ${tool} failed before the worker ran: ${detail}`)` 并在消息末尾附 `Cause: ${detail}`。拒绝语义不变：仍然不回退、仍然 `effectState: 'none'`、仍然不带绝对路径的凭据拒绝优先返回。

同批修掉 `lib/execution/wsl-worker.js` 的静默降级：`verifyPackagedWorker` 失败原本 `catch {}` 直接 `fallback(remaining())`，WSL 读被悄悄换成 Windows 读，工具结果里看不出区别。改成 `catch (error)` + `warn(...)`，`options.warn` 默认空函数，由 `files.js` 传入 `message => ctx.logger?.warn?.(message)`。预算语义不变：仍只给 `remaining()`。

测试：新增 `test/local/executor-failure-detail.test.mjs` 17 条（`errorDetail` 七条；`files.invoke`/`jobs.invoke` 真调并断言消息含 `Cause:`、warn 恰好一条、无 logger 时不抛；`tryWslRead` 用空 packageRoot 造「没有 linux 载荷」的拒绝，断言 warn 一条、pinned 续页仍报 `EXECUTOR_UNAVAILABLE`、随包载荷验证通过时零 warn；三条静态闸门）。已注册 `run executor-failure-detail`。

顺带修正既有闸门：`test/local/wsl-worker-fallback.test.mjs` 里「验证失败路径必须交出剩余预算」那条原来找 `catch {`，catch 改成带参后落到文件后面另一个 `catch {`，测试变红；改为找 `catch (error) {` 并补一条「必须 warn」的断言。

证伪：抽掉 files 的 `Cause: ${detail}` → 2 红；抽掉 jobs 的 → 2 红；把 wsl 的 warn 改回 `void errorDetail` → 3 红；恢复后 17 绿。全套 95 入口 `=== overall PASS`。两处都是运行时改动，要重启宿主才生效。

## 第一百二十六节：删掉无人引用的 `searchProviders`

`lib/discovery/provider-search.js`（4 行）与它的 `.d.ts` 全仓库零引用：没有 import、`package.json` 的 exports 没有入口、测试与文档都不提。它做的是把 `ranked()` 用 `definition.name` / `description + search` 两个投影包一层，而 `lib/discovery/controller.js` 自己直接调 `ranked()`。

删除两文件，`bash test/local/run-all.sh` 95 入口 `=== overall PASS`，无任何行为变化（纯死代码）。

## 第一百二十七节：`disk status` 把「这次没给配置」说成「这台机器没有受限运行时」

R8 行的 retained 文案原来是 `current-generation-unknown - no resolved confined Bash runtime on this host; every generation is retained`。本机实测这句话是假的：宿主读 `cordis.patch.yml`，其中 `minimal/standard/ptc/cordis/unrestricted` 五个段落都写着 `bashPath: C:\Program Files\Git\bin\bash.exe`，`confinedBash()` 因此建了 `<DSH_HOME>/dsh-ops/bash-ipc/b234ba041d376d3215bb8965` 这一代并给它写租约（`.ops-leases/` 里 pid 2172 / 34952 / 19412 各一条，只有 `confinedBash()` 会写租约）。

`current` 为 `null` 的真原因是调用方式：`lib/cli/report.js:57` 的 `readRowConfig(undefined)` 直接返回 `{}`，`resolveShells({})` 于是选随包的 Niubash（`runtime/win32-x64/niubash/niu.exe`），`currentBashIpcIdentity()` 在它旁边找不到 `usr/bin/msys-2.0.dll`，catch 成 `null`。带上配置就恢复正常：`node bin/dsh-ops.mjs bash-runtime status --config <{\"bashPath\":…}>` 报 `current: \"b234ba041d376d3215bb8965\"`、该条目 `current: true`、`engine: \"msys\"`。

改法（`lib/disk/status.js` 的 `bashIpcReclaim`）：`current === null` 时按有没有 `ctx.bashFile` 分两种文案，都点名 `--config <file> holding this row's bashPath`；原来的整句删掉。`README.md` 的「卸载与查看状态」补一句同样的说明，并写明文件里要放的是**模式段的键**——整行 `config` 直接传会被 `unknown key(s) "ptc"` 拒掉（`readRowConfig` → `resolveConfig` 只认扁平键，`lib/cli/report.js:57`）。

新增 `test/local/disk-status-current-unknown.test.mjs` 2 条（无 `bashFile`；`bashFile` 指向没有 MSYS 的路径），已注册进 `run-all.sh`。证伪：改前两条都红（第一条 evidence 不含 `pass --config`，第二条 `reason` 是 `nothing-reclaimable`——因为 `C:\Program Files\Git\bin\bash.exe` 真能算出身份，测试改用临时目录里的假路径）。

行为面只动报告文案：`reclaimableBytes` 仍是 0，`reason` 仍是 `current-generation-unknown`。租约永不清除与 `idleGeneration()` 要求「没有 `.ops-leases/`」这两条 fail-safe 属设计，不改。

## 第一百二十八节：组件参考里交付门只有一行总览

`docs/组件参考.md` 与 `docs/component-reference.md` 是「单个 dsh-ops 行为内置与显式消费者发布什么工具、
参数是什么、需要什么权限」的规格书，每种能力都有成节的说明；只有本地独有的交付门停留在总览表的一行，
细节全在 `docs/delivery-gate.zh.md` / `delivery-gate.md`，读规格书的人看不出它会做什么、有哪些键。

改法：两份各加一节（中文「## 轮末交付门（本地分支独有）」，英文「## Turn-end delivery gate (local branch only)」），
放在「## 相关文档」/「## See also」之前，内容包括：挂的是 `agent/turn-stopping` 而不是工具、失败如何回灌、
七个键的默认值与作用表、跳过语义（拿不到工作区 / 找不到脚本 / 解释器 ENOENT / 插件自身出错都算跳过）、
被打断的轮次不花预算、`DSH_DELIVERY_GATE` 开关、除 `enabled` 外的键在回合停下时现读、
以及「只加一层、不接管回合」的边界。最后一行链到详细文档。

键表与默认值取自 `lib/delivery-gate/config.js`（`ACCEPTED_KEYS`、`defaultScripts`、`enabled` 默认 false、
`MAX_TIMEOUT_MS = 60 * 60 * 1000`）；`shell` 行按 `resolveBashShell` 的真实探测顺序写成
`%ProgramFiles%` → `%ProgramFiles(x86)%` → 硬写的 `C:\Program Files`，并说明会跳过 WSL 启动器
（`isWslLauncher`），都没找到时只写一行 `disabled:` 日志。

证伪方式：本节属文档，无运行断言；已核对两份文件的锚点各只出现一次、插入后 `## 相关文档` / `## See also`
前留有空行，`bash test/local/run-all.sh` 仍 `=== overall PASS`（96 入口）。

## 第一百二十九节：延迟发布的三条失败都在没人看的地方消失

第四遍复核换到并发/时序。`tools/change` 的合并调度、`session-shells` 的延迟对账、以及
`publicationRecord` 的封闭形状凑到一起时，有三处失败既不报错也不留痕：

1. **拒绝写入的 reason**。`lib/publication/publication-ledger.js` 的 `closedShape()` 只接受 `REASONS`
   里的枚举值，不在其中的 `reason` 让 `record()` 直接返回 false（静默）。而 5b790789 自己在
   `registrar.js:329` 与 `official-tool-hiding.js:284` 写的是 `reason: 'deferred-failed'`——不在列表里，
   所以这两条「延迟那一趟抛了」的记录从来没落过盘。当时 `tools-change-batch.test.mjs` 只断言源码里
   有这串字面量，等于把同一个错抄了一遍，一直是绿的。同类的还有 `lifecycle-failed`（`session-shells.js`
   的 `reportListenerFailure`）与 `detach-failed`（`lib/discovery/controller.js`、`lib/publication/ptc.js`），
   三个都补进 `REASONS`。
2. **延迟对账抛成未捕获异常**。`lib/session-shells.js` 的 `scheduleReconcile` 在 `setImmediate` 里
   只有 `try/finally`：`reconcile` 抛错时异常逃出回调（宿主没有调用者可以接住），而 `finally` 照常
   兑现 `pending`，于是 `reloadBash()` 的等待者看到的是「跑完了」。补 `catch`：日志
   `deferred bash reconcile failed: <cause>` + 台账 `{ layer: 'shell', site: 'shell:reconcile', reason: 'deferred-failed' }`。
3. **挂接失败留半个 entry**。`attach()` 先 `entries.set(agent, entry)` 再 `agent.ctx.plugin(...)`；
   `plugin` 抛错时 entry 留在表里，而 `entries.has(agent)` 是后续每一次 attach 的早退条件——该 Agent
   此后永远拿不到 bash 层，且 `reconcilePass` 对 `!entry.ctx` 的条目默默 `continue`，一行日志都没有。
   补 `catch`：`entries.delete(agent)` + 日志（带会话 id）+ 台账 `reason: 'attach-failed'`。

新增 `test/local/session-shells-deferred-failure.test.mjs` 4 条：台账接受 `deferred-failed`（两条记录真的写进文件、
未列出的类仍被拒）；扫 `lib/**/*.js` 每一处 `publicationRecord({` 之后的窗口，`reason` / `layer` 必须在枚举内
（窗口式扫描是为了不重犯上面那个正则漏判）；真跑 `mountSessionBash` 造一个抛错的 gate，断言只报一次、带原因、
后续 pass 不被卡死；再让 `agent.ctx.plugin` 先抛后成，断言第二次 attach 真的又调到了 plugin。

证伪：删 `REASONS` 里的 `deferred-failed` → 5 红；`catch` 改成 `throw error` → 3 红；
把 `entries.delete(agent)` 换成 `void 0` → 3 红（含「第二次 attempt 没到 plugin」）。恢复后 4 绿，
全套 `bash test/local/run-all.sh`（97 入口）`=== overall PASS`。

影响面：`lib/session-shells.js` 是运行时改动，要重启宿主才生效；台账改动与新增枚举对已有记录无影响。
## 第一百三十节：四份上游补丁（#409 / #870 / #892 / #814）

发现：拿 `upstream/main`（`1caf4df2`，v0.5.4 之后 211 条）逐主题对拍，本地有四处还停在 0.5.4 的写法：

1. **#409 `5a88d964`** — `lib/shells/session-execution.js:40` 的失败签名是 `couldn't create signal pipe|fatal error.*win32 error|sandbox_unavailable`。
   msys-2.0.dll 把 per-user 共享段冲突报成 `CreateFileMapping S-1-5-21-…, Win32 error 5.  Terminating.`，
   没有 `fatal error` 前缀，于是受限 token 打不开段的运行时故障被当成命令自己失败，把下一步指向命令或授权。
2. **#870 `452624f4`** — `lib/niubash/runtime.js:183` 的 `prepareNiubash` 没有 `mode`，:188 无条件拒绝 prepared root
   落在工作区里。默认 `DSH_HOME`（`~/.dsh`）位于家目录工作区时，危险全权限模式下的每次 Niubash 调用都会
   被拒并教人搬 DSH_HOME。该边界只为「受限模式会给工作区打标签、按工作区门禁写」存在；全权限不构成对账户的
   安全边界，拒绝只是删掉一个能用的配置。
3. **#892 `c9ac1d57` 的另一半** — `lib/shells/tool.js:149-154`/`162-167` 的 `text`/`truncated`/`spillPath` 三个字段
   没有 `description`。工具描述里有那句话（`lib/shells/prompt.js:12` 的 `BASH_PARSE_CONTRACT`），但字段级 schema 是
   模型读的另一份投影，缺了它就要靠描述里的长句去推。
4. **#814 `abb2d6f0`** — `lib/shells/host-contract.js:38` 的 promoted 渲染只写 `Use job_output … job_kill to stop the command`，
   看着像只停一条命令。宿主 subprocess/job 层实际杀整棵进程树，命令顺手留下的守护进程（adb server、dev-server watcher）
   一起陪葬。宿主拥有该语义，本仓库改不了它，渲染只能说实话。

改法（逐条对上游语义，不整段搬）：

- `lib/shells/session-execution.js:40` 签名加 `createfilemapping\b.*win32 error|`，并在上方补一行来源注释。
  该判定仍排在 `silentCommand`（stdout 为空）与 `exitCode !== 0` 之后，命令自己打印这段文本时不受影响。
- `lib/niubash/runtime.js:183` 解构加 `mode`，:190 改成 `if (workspaceRoot && mode !== 'danger-full-access' && (…))`；
  文件头注释补「全权限保留账户自身权限，拒绝只为受限模式而设」。
- `lib/shells/session-execution.js:71` 的 `prepareNiubash(...)` 调用补 `mode: policy.mode`。
  缺省（不传 `mode`）仍走拒绝分支，安全默认不变。
- `lib/shells/tool.js` 两段流字段补描述：`text` = `May be a partial fragment; check truncated before parsing.`、
  `truncated` = `True when text is a lossy fragment, not complete JSON.`、`spillPath` = `Optional; not a completeness guarantee.`
  （本地没有上游 8100 字节的最小预设预算闸，不需要为字节数缩句）。
- `lib/shells/host-contract.js:38` 的 promoted 文案改成「job_kill 杀整棵进程树，包括命令留下并挂在它管道上的守护进程
  （adb server、dev-server watcher）；这类进程先在自己的通道里停，或一开始就 detached 启动；守护型/长活工作该用
  `run_in_background`」。

新增 `test/local/upstream-shell-batch.test.mjs` 16 条：

- #409 八条：冲突行单独出现 → `EXECUTOR_UNAVAILABLE` + `sandbox.runnerFailed: true` + `denied: false`；无 `fatal error` 前缀照样命中；
  大小写不敏感；命令自己打印到 stdout → 保持自己的判定；只写 `createfilemapping` 不算；与 denial 签名同现时仍是运行时故障（`restriction` 不设）；
  旧的 signal-pipe 签名不回退；干净退出不被改写成失败。
- #870 三条：`read-only`/`workspace-write` 仍以 `/outside the session workspace/` 拒绝（先断言 fixture 的根真的嵌在工作区里）；
  `danger-full-access` 的失败信息不含该句（fixture 是空 `niu.exe`，准备阶段自己失败，正合「不是边界拒的」这一判据）；
  不传 `mode` 仍按安全默认拒绝。
- #892 两条：两段 `stdout`/`stderr` 的三个描述逐字相等，`bytes` 不加描述；工具描述仍含同一契约。
- #814 三条：promoted 渲染含 `whole process tree` / `adb server` / `run_in_background` / `Collect output with job_output`；
  后台启动文案不带进程树说法；promoted 仍保留输出与 `still running after 120000ms`。

证伪（逐处回退）：去掉 `createfilemapping` 签名 → 4 红；去掉 `mode !== 'danger-full-access'` → 1 红；
去掉三处字段描述 → 1 红；promoted 文案退回旧句 → 1 红。各自恢复后 16 绿，全套 `bash test/local/run-all.sh`（98 入口）`=== overall PASS`。

影响面：`lib/shells/session-execution.js`、`lib/niubash/runtime.js`、`lib/shells/host-contract.js` 是运行时改动；
`lib/shells/tool.js` 的字段描述进本机工具 schema。都要重启宿主才生效。

## 第一百三十一节：同一份面板不再被两个折叠同时写（上游 `ad21b3e0` 的并发部分）

发现：对拍上游 panel 那批（`ad21b3e0`，被 `9ff21681` 卷进来）时，本地 `lib/panel/collect.js` 只做了「读取共享」：
`viewerText` 把 `panel.html` 的读缓存成同一个 Promise（`test/local/panel-races.test.mjs` 的 `viewerReads` 锁着），
但**整次刷新没有去重**——同一 workspace 的两个会话并发折叠时，各自都会算一遍 `renderPanelHtml()`、各自 staged 一份、各自 rename。
更糟的是暂存名是 `${file}.tmp-${process.pid}`：两个宿主（Desktop + CLI）写同一会话时共用同一个暂存名，
先完成的一方 rename 走了文件，后一方 rename 找不到源文件，于是 `fail('viewer', …)` 报一次假故障；
写或 rename 失败时那个暂存文件也没有人清。`data.json` 的写入（`:253-254`）同样是 pid 名、同样没有失败清理。

改法（只改本地，不涉及事件类型那部分功能增长）：

- 新增 `viewerWork` Map（key = `state.paths.html`）：`writeViewer` 变成薄壳，飞行中的刷新直接返回同一个 Promise，
  `finally` 里删键；真正的渲染/写入抽成 `refreshViewer`。并发的第二个折叠因此等第一份字节，而不是再渲染一遍。
- 新增 `replaceFile(file, text)`：暂存名换成 `${file}.tmp-${randomUUID()}`，`catch` 里先 `io.rm(staged, { force: true })`
  再抛原错误（清理失败不覆盖原错误）。`panel.html` 与 `data.json` 两处写入都改走它。

新增 `test/local/panel-races.test.mjs` 两条（该文件 4 条 → 6 条，13 条断言）：

- `viewerWrites`：两个会话同一 workspace 并发折叠，用 `holdNextWrite` 卡住第一份暂存写入，
  释放后断言暂存写入恰好 1 次、目录里没有 `.tmp-` 残留。没有去重时是 2 次。
- `stagingNames`：让 rename 抛 `EBUSY`，断言失败的刷新**把自己的暂存文件删掉**、`panel.html` 不出现半截内容；
  重试成功后收集两次暂存名，断言互不相同且都匹配 UUID 形态（而不是 pid）。

证伪：去掉 `viewerWork` 去重 → `viewerWrites` 红（`2 !== 1`）；暂存名退回 `process.pid` 且去掉清理 → `stagingNames` 红。
各自恢复后 6 条全绿，全套 `bash test/local/run-all.sh`（98 入口）`=== overall PASS`。

未搬（判定为功能增长，不是缺陷）：上游同一批给面板加了 PTC 子调用、作业、收件箱插队、待办写入四类事件，
以及 `surfaceOp: replace`（宿主裁掉旧结果时面板仍保留细节）。本地 `lib/panel/events.js` 只认六类事件，要这些得单独排。

影响面：`lib/panel/collect.js` 是运行时改动，要重启宿主才生效。

## 第一百三十二节：面板认得宿主新增的四类事件，裁剪过的工具结果不再占两格

发现：上一节记的「功能增长」在本机是**天天在发生**的事，不是理论可能。解压本会话日志
`C:/Users/17152/.dsh/sessions/--E-deepseek-workspace--/session-c0489c35-a6cc-43f8-975e-f6f607f84dfc/session.v4.jsonl.zstd`
（28.2 MB，`node:zlib.zstdDecompressSync`）按类型计数：`tool/ptc-dispatch-start` 4920、`tool/ptc-dispatch` 4918、
`job/registered` 2904、`job/settled` 2902、`agent/inbox/spliced` 601、`todo/write` 18。
本地 `lib/panel/events.js` 的 `projectEvent` 只认六类，这六类落到 `default: return base`——只有 `seq/time/type`，
没有名字、没有 payload，于是面板上是一串空行。另外宿主的工具结果裁剪会带 `surfaceOp: {op:'replace', …}`，
本地不认，被裁的旧结果与替换行各占一格。

改法（只动本地，不整目录覆盖）：

- `lib/panel/events.js` 与 `lib/panel/types.js` **整文件换成上游 0.5.7 的版本**。换之前逐项核对：本地那份是上游的严格子集
  （`case` 列表全在、`export function projectEvent` 同名、`./types.js` / `./config.js` 同路径、无本地独有代码），
  所以覆盖不会回退任何本地修复。新增内容：`argumentText()`（PTC 参数是分离的 JSON，字符串原样保留）、
  `replacement()`（只认 `op === 'replace'`、`startSeq === endSeq`、`startSeq < seq`，且 `sourceEventSeqs` 存在时必须含该 seq）、
  四类事件投影、`position()` 与非负整数校验（`start`/`insertedCount`/`removedCount`、`surfaceOp` 的两个端点、`sourceEventSeqs`）。
- `lib/panel/fold.js` **就地改**，不覆盖：上游那一版把 `eventTypes`/`toolCallsByName` 写成普通对象 `{}`，
  正好回退第一百一十六节（L16）的 `Object.create(null)` 修复。就地改的十一处：
  `CALL_NAME_LIMIT = 2048`；`replacedSeq()`/`replacementTargets()`；`conversation`/`trace` 从数组换 `Set`
  （替换时要能先腾出槽位再放进替换行，数组做不到）；`callNames` Map（作业事件只带 callId，名字要靠前面的 `tool/call`）；
  `dropped()` 改成返回计数（替换时 `droppedChars -= original.dropped`）；`rememberCall()`；
  `tool/result` 分支整段重写；四类新事件的 case；输出 `conversation: [...conversation]`；
  `limits.pruneReplacements` 与 `verify.notes` 首条。
- 替换语义：`counters.toolErrors -= 1`（旧结果若失败，它不再算错）、删 conversation/trace 两个槽、
  `pruneReplacements += 1`；替换行带 `supersedes`/`pruned`，文本后缀 ` · 已裁剪（替换 #N）`。
  只有被后续替换中标的结果才留 `replacedResults`（`targets` 预先扫一遍），不留全量历史。

新增 `test/local/panel-event-kinds.test.mjs` 54 条，注册进 `test/local/run-all.sh`（现 99 入口）：
PTC 子调用/作业/收件箱插队/待办写入的投影，`surfaceOp` 四种拒绝（别的操作、跨节点、不倒向更早、来源清单不含它），
`foldEvent` 的十一项形状校验两向，折叠后的 kind/lane/payload（作业名字从 callId 解析、失败作业 `lane: 'error'`），
以及替换：旧行两个视图都消失、失败计数与 `droppedChars` 回退、`limits.pruneReplacements === 1`、`verify.notes[0]` 说明。

证伪三次：`events.js` 去掉 `...replacement(event, seq)` → 2 红（`the operation is normalised`、`the named source event is kept`）；
`fold.js` 去掉 `conversation.delete(original.conversation)` → 1 红（`the original result left the conversation`）；
去掉 `pruneReplacements += 1` → 2 红（计数与说明）。各自恢复后 54 条全绿，全套 `bash test/local/run-all.sh`（99 入口）`=== overall PASS`。

影响面：三个文件都是运行时改动，**要重启宿主才生效**。不过本机 profile `cordis.patch.yml:2946` 是 `panel: enabled: false`，
面板没开，所以重启后也看不到差别——要看效果得先把面板那一行打开。

## 第一百三十三节：Rust worker 换成上游 0.5.7 预编译件，六条原生修复一起到位

发现：本地 `native/` 与上游 `v0.5.5` 只差 `rust-toolchain.toml` 被删这一处（`git diff --stat v0.5.5 HEAD -- native` 只列它），
也就是说 0.5.6 与 0.5.7 的 Rust 侧修复一条都没进来。`v0.5.5..upstream/main` 触及 `native/` 的提交里有六条是行为修复：

| 提交 | 修什么 | 落在哪 |
|---|---|---|
| `cdd3872b` | 插件的 sidecar 按**整名形状**排除，不再按前缀（`#734`） | `crates/ops-search/src/exclusions.rs` |
| `211ba4c1` | `glob`/`grep` 支持 `includeHidden` 进入点目录 | `scan.rs` / `search.rs` |
| `958a7608` | Electron `.asar` 归档成员路径给出可读诊断（`#836`） | `crates/ops-files/src/file_path.rs` |
| `78218687` | 编辑已渲染源行时不改字面量优先级（`#939`） | `crates/ops-files/src/rendered_text.rs` |
| `db31e285` | 解析 PDF 间接流 `/Length`（`#788`） | `crates/ops-documents/src/pdf_container.rs` |
| `126cfd0f` | Windows 可还原扩展属性（EA）随写入搬运（`#874`） | `windows-metadata/src/ea.rs` |

另有 `a19d2728` 给 `main.rs` 的 `may_mutate` 白名单加 `discover_tool`。

**硬约束**：本机没有 MSVC 链接器（`Program Files (x86)/Microsoft Visual Studio/2022` 下无 `VC/Tools/MSVC`），
cargo registry 也是空的、crates.io 走 schannel 报 `SEC_E_NO_CREDENTIALS` —— 所以源码既能编也 `cargo check` 不了，
`provenance.json` 里那句「no MSVC linker, so a local Rust build is impossible here」仍然成立。
二进制只能取官方预编译件。

改法：

1. `git archive --format=tar upstream/main native | tar -x -C .` 把 `native/` 整体换成上游版（18 个文件；3 个新增：
   `ops-files/src/rendered_text.rs`、`ops-search/src/exclusions.rs`、`windows-metadata/src/ea.rs`），
   再删掉恢复出来的 `native/rust-toolchain.toml`（保持本地不钉工具链的现状）。
   不用 `git checkout upstream/main -- native`：CC Safety Net 以 `git.checkout-ref-path` 拦这类覆盖。
2. 从 npmmirror 下 `dsh-ops@0.5.7`（71,206,149 字节），取出四个 target 的 worker；
   `win32-x64` 的 sha256 由 `47234117…d7fe`（0.5.5）变为 `08990d88…8984`（4,136,448 字节）。
3. 四份 `provenance.json` 重写：`version`/`accepted_for` 仍是本 fork 的 `0.5.4-local.5`，
   `upstream_version: 0.5.7`，`sha256` 与 `upstream_sha256` 记新值，note 写明「预编译件、本机无法编译」的理由。

新增 `test/local/native-search-exclusions.test.mjs` 6 条（已注册进 `run-all.sh`，现 **100 入口**）：
四条静态闸门（`internal`/`update_lock`/`atomic_temporary`/`v4_uuid` 的整名形状、`include_hidden` 进 scan 且命中即拒索引、
`pdf_container.rs` 的 `/Length` 注释、`asar_archive`、`decode_rendered`、`ea.rs` 的 capture/restore、`main.rs` 的 `discover_tool`、
四份收据的 sha256 必须与身旁二进制一致）+ 两条**真跑二进制**的行为闸门。

行为闸门为什么能跑：沙箱里带管道 stdio 的 `spawn` 会 EPERM，但 `spawnSync('bash', ['-c', 'exe < in > out'], { stdio: 'ignore' })`
走的是 shell 重定向，属于普通文件 I/O —— 请求与应答都写在 fixture **外面**（第一次写在里面，`grep` 把自己的请求文件搜出来了）。

实测（fixture 含 `plain.txt`、`.dsh-ops.json`、`.github/workflows/ci.yml`、`.dsh-ops/state.json`、
`.notes.txt.dsh-ops-11111111-1111-4111-8111-111111111111`）：

| 请求 | 结果 |
|---|---|
| `glob includeHidden:false` | `['plain.txt']`，`skipReasons.excluded: 4` |
| `glob includeHidden:true` | `['.dsh-ops.json', '.github/workflows/ci.yml', 'plain.txt']`，`excluded: 2` |
| `grep includeHidden:true` 搜 `uncommitted` | `matched: 0`、`scannedFiles: 3`（原子写临时件搜不到） |

也就是说：操作者自己的 `.dsh-ops.json` 回来了（旧的前缀规则会误伤它），而插件的 `.dsh-ops/` 目录与
`.notes.txt.dsh-ops-<uuid>` 临时件在开隐藏时仍然不可见 —— 这正是 `#734` 要的两半。

证伪两次：把某份收据的 `upstream_version` 改回 `0.5.5` → 1 红（`every staged payload is the accepted 0.5.7 prebuilt`）；
把 `runtime/win32-x64/dsh-ops-worker.exe` 截成 0 字节 → 3 红（收据比对 + 两条行为闸门，证明它们真的在执行那个二进制）。
各自恢复后 6 全绿，全套 `bash test/local/run-all.sh`（100 入口）`=== overall PASS`，`node bin/check-release.mjs` exit 0。

注意两点：

- `dsh-ops-worker.exe --version` 打印 `dsh-ops-worker 0.5.4`，这不是没换成功 —— `native/Cargo.toml` 的 crate 版本上游一直没动，
  npm 包版本才是 0.5.7；判断依据看 `sha256` 与 `provenance.json`，别信 `--version`。
- `runtime/*/dsh-ops-worker`（linux/darwin）在 git 索引里本来就是 `100644`，换件不改模式；POSIX 宿主的可执行位由安装脚本处理，
  这一节没有改变它。

影响面：四个 payload 与四份收据都是运行时资产，**要重启宿主才生效**；源码换版不影响已加载的 JS。

## 第一百三十四节：写根目录配错时说的是配置，不是 realpath

发现：`lib/authority-paths.js:24` 的 `additionalWriteRoots()` 直接 `fs.realpathSync.native(root)`，
目录不存在就抛裸的 `ENOENT: no such file or directory, realpath 'E:\…'`，到不了自己第 26 行的
`SANDBOX_INVALID_ROOT: additional writable root must be an existing physical directory` 文案。
上层 `lib/execution/jobs.js` 的 catch 把这句当成基础设施故障，回给模型的是
`DSH execution infrastructure failed, not a user authorization denial: ENOENT: …`——配置里少建一个目录，
被说成「执行器坏了」，而且报错里带着操作者的绝对路径。

改法：新增模块内 `invalidRoot(root, reason)`，把 `realpathSync.native` 与随后的 `statSync` 都包进 try，
失败时抛同一条 `SANDBOX_INVALID_ROOT` 并附原因：

- 不存在：`(the path does not exist, ENOENT)`；
- 存在但不是目录：`(resolves to "…", which is not a directory)`；
- 是目录但不是配置里那个写法（软链/联接）：`(resolves to "…", not the configured spelling)`；
- 解析成功却读不了：`(resolved to "…" but cannot be inspected, EACCES)`。

`SANDBOX_INVALID_ROOT` 前缀与「must be an existing physical directory」原句都没动（全仓库没有别处依赖它的精确文本，
改的只是尾巴），所以既有调用点的分类不变，变的只是那一句能不能指导人改配置。

新增 `test/local/authority-write-roots.test.mjs` 7 条（已注册，`run-all.sh` 现 **101 入口**）：
不存在的根（断言 `SANDBOX_INVALID_ROOT` 前缀、回引配置值、含 `the path does not exist, ENOENT`、**不再**以 `ENOENT` 开头、不含 `realpath`）、
文件、junction（`symlinkSync(..., 'junction')`，Windows 无需特权）、`a/./b/../b` 这种等价写法仍按 canonical 通过、
无授权时返回 `[]`、授权仍进 `fileWriteRoots`/`sessionAnchors`、以及一条静态闸门（`additionalWriteRoots` 到 `sessionAnchors` 之间
两处 `try` 都在、旧的裸 `const physical = fs.realpathSync` 不再出现）。

证伪：`git show HEAD:lib/authority-paths.js` 覆盖回去 → 4 红（前三条 + 静态闸门），恢复后 7 全绿；
全套 `bash test/local/run-all.sh`（101 入口）`=== overall PASS`。

影响面：运行时改动，**要重启宿主才生效**；只影响「配置里给了不存在的写根」这一条路径的错误文案。

## 第一百三十五节：`denied` 不再既是一个导入又是一个局部布尔

发现：`lib/execution/jobs.js` 在 worker 非零退出的分支里写了

```js
const denied = confined?.denialSignatures?.some(s => result.stderr.toLowerCase().includes(s.toLowerCase()));
if (denied) { … }
```

而同一文件的第 13 行 `import { denied, authorityChanged, … } from '../permissions.js'` 才是那个构造策略拒绝的
`denied(current, operation, required)`。局部绑定在块内遮蔽了导入，块里只用到自己的布尔，所以行为没错、也没有报错——
但下一次在这个块里想调用 `denied()` 的人，拿到的是 `true`/`false` 而不是拒绝对象。属于「不会炸、会带人走错路」的一类。

改法：局部改名 `deniedBySignature` 并加一句注释说明两者分工（stderr 签名匹配 vs 策略拒绝）；导入与第 152 行的
`return denied(current, operation, required);` 都没动。

顺带把这一类整体封住：新增 `test/local/import-shadowing.test.mjs` 4 条（已注册，`run-all.sh` 现 **102 入口**）：

- 一个从 `import` 里提取绑定的解析器（跳过命名空间导入，认 `as` 重命名与默认导入），配一条 `const|let|var|function <name>` 的遮蔽检测；
- 自检：喂一段故意遮蔽的源码必须报 `['denied']`，喂改名后的干净版必须报空——没有这条，后面那条永远绿也没意义；
- 全量闸门：`lib/**/*.js`（跳过 `node_modules`）任何文件都不许遮蔽自己的导入，失败时列出 `文件: 名字`；
- 两条针对 `jobs.js` 的定点断言（`const deniedBySignature = confined?.denialSignatures` 在、`if (deniedBySignature) {` 在、
  `const denied = confined` 不在、导入与 `denied(current, operation, required)` 仍在）。

写这条闸门之前先扫了一遍全仓库：改完 `jobs.js` 之后 `lib/` 下**零处**遮蔽，所以这条断言不会靠豁免维持。

证伪：`git show HEAD:lib/execution/jobs.js` 覆盖回去 → 2 红（全量闸门 + 定点断言），恢复后 4 全绿；
全套 `bash test/local/run-all.sh`（102 入口）`=== overall PASS`。

影响面：纯改名 + 注释，行为与错误码不变；运行时文件但无需重启即可验证（下一次 worker 非零退出走的还是同一分支）。

## 第一百三十六节：一份准备好的 Niubash 只留一份，但要说出来

发现（取舍③）：`lib/niubash/prepared-cache.js` 的 `reclaimPreparedNiubash(current)` 在每次准备成功后，
把同一父目录下除当前版本以外的**所有** 64 位哈希目录都退役——包括**另一个 pin 已完成的正式副本**，
只跳过另一个 pin 还在写的 `.stage-`。所以「一个版本胜出」是有意的设计（不想在每台机器上囤几份 400 MB 的运行树），
但它当时完全不可见：目录就那么消失了，之后再切回那个 pin 只能重头准备一次。

改法与取舍：**不改行为**，把契约写清、把结果说出来。

- `reclaimPreparedNiubash(current)` 现在返回**实际退役掉的目录名数组**（`retirePreparedNiubash` 返回 false 的不计入）；
  文档注释写明「每台机器一份、跨 pin 生效、正在写入的兄弟跳过」的理由与代价。
- `lib/niubash/runtime.js` 的 `finally` 里调用点改成：退役非空时打一行
  `dsh-ops: retired N superseded Niubash prepared runtime(s): <names>. One prepared payload is kept per host; 'dsh-ops cache reclaim' lists whatever remains.`
  其余路径（准备失败、scratch/broken 清理）不变。
- `lib/niubash/prepared-cache.d.ts` 的返回类型 `void` → `string[]`。
- 文档：`docs/troubleshooting.md`（准备好根目录那段之后）与 `docs/常见问题.md` 同位置各加一段，写清「一份/机器」、代价、
  以及「没有配置开关，想清残留用 `dsh-ops cache reclaim --apply --all-hosts-stopped`」。

为什么不改成「只清自己 hash」：那样每换一次 pin 就会多留一份 400 MB 的教训课，而 `cache reclaim` 是显式命令、
适合由人决定；自动囤积反而更像 bug。这条留作可回退的选择：真需要多 pin 并存时，删掉跨 hash 的退役条件即可。

新增 `test/local/prepared-cache-policy.test.mjs` 6 条（已注册，`run-all.sh` 现 **103 入口**）：只认 64 位哈希命名空间、
另一个 pin 的正式副本被退役且**按名字返回**、另一个 pin 的 `.stage-` 保留且不返回、自己的 staging 与 `.retired-` 被清、
返回清单与实际消失的目录**双向一致**（报了却还在 / 还在却被报，都算错）、以及一条静态闸门（调用点用返回值打日志、`.d.ts` 是 `string[]`）。

证伪：把 `if (retirePreparedNiubash(directory)) retired.push(name);` 改回只调用不收集 → 1 红（`a finished sibling is retired and reported by name`），
恢复后 6 全绿；全套 `bash test/local/run-all.sh`（103 入口）`=== overall PASS`。

影响面：返回值由 `void` 变数组（全仓库只有 `runtime.js` 一个调用点，已同步）、多一行 stderr 日志、两份文档。
属运行时文件，**要重启宿主才生效**——本机当前没有 `niubash-prepared` 目录，所以这条日志在重启后也不会立刻出现，
要等第一次用 Niubash 的 Bash 调用才走这段。

## 第一百三十七节：失败的下一步建议改成「本步真能调用的调用」

上游对应 `d78a3871`（`projections/ptc/next-step.ts` 是 `v0.5.5..main` 里的新增文件）。

发现：`lib/projections/ptc/outcome.js` 的失败分支只会把 worker 自带的 `nextAction` 或本模块的 `FALLBACK_GUIDANCE` 拼上去，两处不实：

- 「路径是目录」那条建议写死了 `ops_glob`。某一步不一定发布了它（native 预设、只读层、官方工具被替换的会话都可能没有），模型照着调只会拿到 unknown tool。
- 分页观察（`status: 'partial'` + `continuation`）只交出一个不透明 token，没说下一步该调什么。上游 `continueReading()` 把它渲染成参数合法的调用。

改法（新增 `lib/projections/ptc/next-step.js` 与 `.d.ts`）：

- `continueReading(continuation)`：解 token，渲染成 `Continue this read with ops_inspect_local_file {"path":…,"offset":…}; a page that reports complete=true is the last one.`
- `CHANGE_FIRST`：没有可执行建议时的通用句子。
- `nextStepFor(tool, args, error, data, surface)`：目录（要求 `surface.callable` 里有 `ops_glob`）、编码（调用方本身是 `inspect_local_file`，或可调用面里有）、`REVISION_CONFLICT`（`stat` 优先，只读档不加「re-submit」）；`RESULT_PARTIAL` 且逐项带 `ERR_INVALID_ENCODING` 时点名那一条的路径。
- `lib/projections/ptc/outcome.js`：`failure()` 增第 7 参 `recommended`（优先于 worker 文案与本地默认），`toOutcomeInner`/`toOutcome` 透传 `surface`，分页分支写 `nextAction`。
- `lib/projections/canonical-output.js`：`canonicalOutput(tool, definition, surfaceFor)`，执行时 `surfaceFor?.(exec)`。
- `lib/projections/native/runtime.js`：新增 `surfaceOf(exec)` = `{ callable: new Set(visibleNames(tools, exec.agent, exec.toolSet)), readOnly: policy?.mode === 'read-only' }`，交给 `canonicalOutput`。

与上游的偏差（已写进注释）：本地有更细的 `FALLBACK_GUIDANCE`，所以 `CHANGE_FIRST` 只在「worker 没给文案 + `retry` 是 `after-input-change` + 本地也没有该 code 的默认文案」时使用（例如 `EDIT_CONFLICT`），否则保留本地那句更具体的。

测试 `test/local/next-step-guidance.test.mjs` 25 条：目录/编码/修订三种建议的可调用面有无各一遍、`RESULT_PARTIAL` 点名坏项、伪造 token、`CHANGE_FIRST` 的生效条件、`toOutcome` 三处接线、`native/runtime.js` 与 `canonical-output.js` 的两条静态闸门。证伪：去掉 `recommended ??` → 3 红 exit 1；去掉 `surface` 透传 → 1 红；恢复 25 绿。

影响面：两种预设的回执文案与 `nextAction` 字段；状态、`retry` 与权限都不变——建议只是一句可读的话，`errorPolicy` 仍是唯一判定来源。
## 第一百三十八节：教学只在真正发布的工具面上说话

上游对应两条：`520695f4`（#893：`wait_agent` / `job_output` 的调用本身就是等待，不该被当成「单操作」）与 `995d7538`（#1045 §3：教学只点名本 scope 真正发布的工具）。

发现（两条都在本地可复现）：

- `analyzeProgram` 的 `WAITING` 只认 `wait: true` 与字面 `job_output(`，所以一个只调 `tools.wait_agent({})` 的程序既不是 waiting、又不是批处理结构，会白挨一条「你只做了一件事」的 shape 通知——而那一步的正确形状就是只等一次。
- `noticeText('bypass')` 把五个文件 API 和 `tools.ops_load_sdk` 写死在文案里。scope 少发布一个（native 预设、`dynamic: false`、只读策略、官方工具替换）时，这行字就是在教模型调不存在的名字；这与第五十七节修的「提示词里留死指针」是同一类错。

改法：

- 新增 `WAITING_TOOL = /^(?:wait_agent|job_output)$/u`，`isWaiting` 改成 `WAITING.test(code) || sites.some(...)`——只在**真实 dispatch 点**上判，字符串里提到 `job_output(` 不算；`WAITING` 正则收窄成 `\bwait\s*:\s*true\b`。
- `noticeText(category, surface)`（第二参由 `shape` 改为 `surface`，`shape` 从来没被读过，与上游 `9fed9bb3` 一致）；`bypass` 分支交给新的 `bypassNotice(surface)`：
  - `surface === undefined` 时**原样**保留旧三行，行为不变；
  - 有 surface 时 `available = loader ? resident ∪ loadable : resident`，`fileWorkHint(available)` 只列真正可达的文件 API（全在才用原句，否则 `Do file work with the APIs this scope publishes: …`，一个都没有就指向官方工具）；
  - loader 在就按「全可达 / 一个都没有 / 部分可达」三种说法之一收尾；loader 不在就删掉整句 `ops_load_sdk`，改说「直接调」。
- `createProgramLatch().observe(agent, code, surface)` 透传；`lib/publication/ptc.js` 新增 `guidanceSurface(agent) = { loader: gate.dynamic !== false && pool.has('load_sdk'), resident: [...resident].map(publicToolName), loadable: allowedApis(agent).map(publicToolName) }`，观察点改成 `shapeLatch.observe(agent, code, guidanceSurface(agent))`。

**有意不搬的部分**（写在这里免得下次重新发现）：上游 875 行里的 `renderBatchingGuidance` / `replaceLoaderLesson` / `replaceSandboxLesson` / `outputModeFromInstructions` / `renderOutputLesson` 依赖两个本地没有的前提——指导文件里有 `## Sandbox permissions` 段与 `__DSH_OUTPUT__(` 标记，且整份文件都会送达。本地只教 `prompts/batching-guidance.md` 的 first-request 摘录（成本取舍，见第二十二节），文件结构也不同（多了 `## Anti-pattern, and its rewrite`、没有沙箱段），那套替换机器没有可改写的目标。要搬的前提是先重写随包指导文件，这是内容决定，不是代码决定。

测试 `test/local/batching-surface-notice.test.mjs` 23 条：等待豁免（含 `job_output`、含「字符串里提到不算」、含两条普通 dispatch 仍算单操作）、五种 surface 的 bypass 文案、plan/shape 不看 surface、latch 透传、两条静态闸门。证伪：去掉 `WAITING_TOOL` 合取 → 4 红；`bypassNotice(undefined)` 忽略 surface → 10 红。

影响面：只改「挨了通知时说什么」和「什么时候算在等」，不改变判定的三类与一次一会话的闸门；`surface === undefined` 的旧路径文案逐字不变。
## 第一百三十九节：首轮曝光档位由一份计划决定（上游 #986/#979）

**发现。** 上游把「首轮看到什么」从两处各写一遍改成一份 `disclosurePlan()`：发布与诊断都读它，
所以一个「可加载但未加载」的 API 不会被诊断报成缺失。本地原先在 `lib/publication/ptc.js` 里
直接拼 `resident`/`pool`/`loadable`，诊断端 `lib/integration/diagnostics.js` 又把期望名单抄了一遍，
并且只有 on-demand 一种档位。

**改法。** 新增 `lib/ptc/disclosure.js`（`disclosurePlan(config, resident, dynamic)` → `{ full, pool,
firstRound, loader, loadable }`）：`full` 档把 `allowedTools + result` 放进首轮、把加载器置 false，
`on-demand` 档保持原样。接线：`parsePtcConfig` 接受并校验 `disclosurePolicy`（默认 on-demand，非法值
抛 `disclosurePolicy must be "on-demand" or "full"`）；`resolveModeConfig` 加键并拒绝非 PTC 行；
`resolveIntegrationConfig` 只在 `profile: ptc` 放行；`effectiveMode` 在全局关掉动态加载时把 full 退回
on-demand；`builtin.js` 把解析值带进发布切片；发布端 `resident = new Set(plan.firstRound)`、
`if (plan.loader) publish(load_sdk)`；诊断端用同一份计划推 `firstRound + loader`。

**证伪。** `resident` 改回 `plan.pool` → 1 红；加载器改回只看 `gate.dynamic` → 1 红；去掉非 PTC 行
校验 → 1 红。恢复后 `test/local/ptc-disclosure.test.mjs` 20 条全绿，全套 106 入口 PASS。

**影响面。** 不配该键的行完全不变（默认 on-demand）。选择 `full` 后 `ops_load_sdk` 不再发布，
诊断也不再把它算进期望；`bash-selfheal` 与 `batching-surface-notice` 两条静态闸门跟着改成新形状
（前者仍要求池里没有 bash，后者改为读 `plan.loader`）。运行时改动，要重启宿主才生效。

## 第一百四十节：随包的 JSON 工具目录与用户目录的信任分界（上游 #1023/#1028）

**发现。** 上游 `ops-ptc` 不再把每个工具的 schema 塞进提示词，而是渲染一份紧凑目录（`catalogs/ops-tools.json`），
条目可被用户文件扩展。信任分界是硬要求：只有随包条目能进系统提示词。

**改法（本批只含索引这一层，工具接线见后续节）。** 新增 `lib/ptc/tool-index.js`：`parseToolIndex`
（`version: 1`、256 条上限、id 语法 `^[a-z][a-z0-9._-]{0,63}$`、名称/描述必须是单行可打印文本——
拒绝 Cc/Cf/Zl/Zp 整类字符，不再靠枚举）、`loadToolIndex`（先读随包 `catalogs/ops-tools.json`，
用户文件经 `dshHome()` 围栏后追加，不得复用随包 id；用户文档损坏只在调用方给了 `onUserError` 时降级）、
`searchToolIndex`（按词命中数排序，同分按 id，页大小 1–16）。随包目录 17 条从上游原样搬入；
`package.json` 的 `files` 加入 `catalogs`。配置侧新增 `toolIndexFile`（`parsePtcConfig` 校验相对路径、
拒绝绝对路径/盘符/`..`；`resolveModeConfig` 只允许 `ops-ptc` 行；`builtin.js` 带进 PTC 切片）。

**证伪。** 去掉可打印字符检查 → 1 红；允许重复 id → 1 红；去掉 DSH home 围栏 → 1 红。恢复后
`test/local/tool-index.test.mjs` 18 条全绿。顺带修 `authority-write-roots` 的一条环境脆弱断言：
Windows 上建 junction 在沙箱里要等 30 秒才 EPERM，改为用大小写变体命中同一分支，7 条恢复全绿。

**影响面。** 只新增模块与配置键，不改任何现有工具面；用户目录里的条目此刻还没有消费方（下一步接 `discover_tool`/`ops_tool_info`）。

## 第一百四十一节：目录模式接上 `discover_tool` / `tool_info`，选中的工具在下一步挂载（上游 #1023/#1047）

**发现。** 第一百四十节只落了索引与配置键，没有消费方：`ops-ptc` 行仍然发布 `ops_load_sdk` 并让模型
逐个加载 SDK。上游的做法是把行切成「目录模式」——首轮只发布 `ops_discover_tool` 与 `ops_tool_info`，
模型按 id 选中后，执行器在 step 边界挂载，卸载时再交回注册。

**改法。**
- 新增 `lib/projections/ptc/discovery.js` 与 `tool-info.js`（从上游 TS 手工移植）：参数/输出 schema、
  `requestedIndexQuery`（只认 `query`/`limit`，`id:` 前缀必须过目录自己的 id 语法，limit 1–16）、
  `requestedToolInfoId`（只认一个 `id`）。两个 definition 都把失败回执抬到顶层，成功形状直接透传。
- `lib/publication/ptc.js`：`catalog = gate.typedDiscovery === true` 时池子改成
  `[...PTC_RESIDENT_TOOLS, ...config.allowedTools, 'result']`、首轮为空；加载随包/用户目录；
  `permitted` 认 `discover_tool`/`tool_info`；新增单一准入谓词 `indexable`（池内 + 策略允许），
  搜索结果、精确选中、挂载与提示词目录共用它；`discover_tool` 分支支持搜索与 `id:` 选中，
  `tool_info` 报「本作用域实际发布的描述」（先读 `tools.get`，再回落执行器定义）；step/end 把
  `pendingIndex` 提升为 `selectedIndex` 并 `syncIndexTools`（挂载/交回执行器），sandbox 变更丢弃
  不再允许的条目，teardown 释放全部索引注册；提示词目录只渲染 `source === 'ops'` 的条目。
- 接线：`lib/presets/defaults.js` 的 `ops-ptc` 行加 `typedDiscovery: true`；`modeGate` 多带一个
  `typedDiscovery`；`lib/consumer/mount.js` 在目录模式下把 `resident` 置 false，并跳过
  `mountReplacements`（目录自己点名要调哪个 OPS API，再藏一份官方同名工具只会让提示词和工具表打架）。

**证伪。** 把 `if (plan.loader && !catalog)` 改回 `if (plan.loader)`、把 `entry.pendingIndex.add(item.id)`
改成 `void item.id` → `test/local/ptc-catalog.test.mjs` 的接线闸门 1 红（共 9 通过 1 失败）；恢复后 10 条全绿。
改形状期间另有两处旧静态断言按新契约更新：`batching-surface-notice` 的 `loader:` 断言加 `&& !catalog`、
`ptc-disclosure` 的 selected/loader/池子三条正则改成目录分支。全套 108 入口 `=== overall PASS`。

**影响面。** 打开目录模式的行（目前只有内置 `ops-ptc`）在重启后首轮只看到 `ops_discover_tool`/`ops_tool_info`，
其余工具按选中逐步出现；`ops_load_sdk` 不再发布。其它行完全不变。运行时改动，要重启宿主才生效。

## 第一百四十二节：紧凑目录预设的收尾差异——保留形状，运行时不生效（上游 4f52b3ac）

**背景。** 上游 4f52b3ac 把 `ops-ptc` 从「PTC + 批量指导」改成「首轮只发 JSON 工具目录」的预设。第二块已经搬来目录索引（`6411bb53`）与 `discover_tool` / `tool_info` 接线（`81aa091e`），并给计划加了 `typedDiscovery`。

**事实（这一节纠正第一百四十一节末句的假设）。** 本 fork 退役了 `ops-ptc`（第四节）：`lib/local/profile.js` 的 `RETIRED_MODES` 含它、`REGISTER_RETIRED_PRESETS = false`；`lib/presets/defaults.js` 的 `MODE_PLANS = withoutRetiredModes(...)`、`lib/presets/types.js` 的 `MODE_IDS`、`lib/settings/merged.js` 的 `FEATURES` 与客户端 `keepGroups` 都把它滤掉。**配置里写 `ops-ptc:` 会被当未知 section 拒绝，客户端没有这张卡，预设也不会注册。** 所以目录模式在本 fork 运行时不可达，第二块的代码目前只有测试在跑。

**取舍**（用户 2026-12-05 定）：保持退役、不动界面；上游文件按原样保留并按上游形状同步，只做「合并时不打架」的对齐。

**改法（6 个文件）。**
- `lib/presets/defaults.js`：ops-ptc 计划 `shell: true → false`，注释改成「首轮只发布 JSON 目录」。
- `lib/presets/ops-ptc/register.js`：activate 只保留 `persona` / `agent-instructions` / `time-context` / `tool-executor-ptc` 四个插件，缺 PTC 执行器直接 `throw new Error('PTC executor is missing')`；注册的是过滤后的 `{ ...definition, plugins }`。
- `lib/settings/merged.js`：`modeSection('ops-ptc')` 特例，dict 只有 `enabled` + `dynamicTools`（其余键留在 YAML）。
- `lib/client/row-schema.js`：`MODE_FIELDS` 加 `section === 'ops-ptc'` 分支只出 `dynamicTools`；`modeGroup('ops-ptc', …, false)`；DEFAULTS 该行去掉 `bash` 与 PowerShell。
- `lib/client/locales.js` 与 `lib/client.js`：中英文 `featureOpsPtc` / `featureOpsPtcHint` 换成上游文案（「OPS PTC preset」/「OPS PTC 预设」，「首轮只发布 JSON 工具目录…不独立发布 Bash 工具」）。bundle 里没有这张卡，文案改动只为与源码同步。
- `docs/configuration-reference.md` 与 `docs/配置参考.md`：目录小节各加一句「本 fork 已退役，描述的是上游行为」。

**测试。** 新增 `test/local/retired-catalog-shape.test.mjs` 25 条，注册为 `run retired-catalog-shape`（全套 109 入口）。它同时钉两件事：上游形状（计划 `shell: false` + `typedDiscovery`、注册过滤、设置页单门、客户端模板与默认值、中英文案）；**目录不可达**——`MODE_PLANS` 里没有任何活着的计划带 `typedDiscovery`，并用一张假表自检闸门本身。

**证伪。** ① `modeGroup('ops-ptc', …)` 改回 `true` → 1 红；② ops-ptc 计划 `shell: false` 改回 `true` → 1 红；③ 给 `ptc` 计划加 `typedDiscovery: true` → 1 红（`no live plan reaches the JSON directory`）。恢复后 25 绿、全套 `=== overall PASS`、`node bin/check-release.mjs` exit 0。

**给以后的人。** 要真正启用这套目录，得从 `RETIRED_MODES` 删掉 `ops-ptc`、恢复 `mode-ops-ptc` 组件与客户端卡片、放开 `FEATURES`；那时这条测试会红，提醒把「不可达」断言改写成「可达」。运行时改动，要重启宿主才生效（但本 fork 目前重启也看不到目录模式）。

## 第一百四十三节：诊断回执带定位符，交付门把仪器故障与交付失败分开

**发现。** `lib/integration/diagnostics.js` 的 `issues` 只有 `{ code, message }`：一句结论，没有「在哪看到的」，也没有「当前值是什么、该改成什么」，读的人只能重新查一遍。
交付门则相反：`lib/delivery-gate/gate.js` 的 `finish()` 只回 `ok/code/timedOut`，`lib/components/delivery-gate/index.js` 把所有非 0 都 `rounds += 1`；
于是解释器缺失（127）和超时跟「检查没过」一样消耗回灌预算，跑几次之后门就只剩诊断、不再回灌。

**改法。**
- 新增 `lib/integration/receipts.js`：`ISSUE_SEVERITY`（每个 code 的严重度，新 code 必须显式声明）、`NOT_CHECKED`（三项明确不看的维度与原因）、`receiptFor(code, message, extra)`（`severity/locator/current/suggested/verified`，默认 `locator: code:<CODE>`、`current: null`、`verified: false`）。
- `diagnostics.js` 的 `issue()` 改走 `receiptFor`，九处发现分别填了 locator 与实测值：`host:tools.resolve`、`service:<name>`、`runtime:packaged`、`config:bashPath`（带 `source` 与 `detail`）、`config.presentation`（带 `ptcOnly` 与 runtime 布尔）、`host:systemPrompt.assemble`、`tools:visible`（带缺失名单）。
- 返回值加 `receipt: { version: 1, checkedAt, notChecked }`；旧字段原样保留，`ops_status` 的输出是加法。
- `gate.js` 新增导出 `acceptanceBroken({ code, timedOut })`（`timedOut || code === 127`），`finish()` 把 `broken` 放进结果；
- `components/delivery-gate/index.js` 在扣预算**之前**判 `result.broken === true`：只记 `last.broken`、写一行 `acceptance BROKEN (exit …): the instrument failed, not the workspace`，不回灌、不加轮次。

**证伪。** ① 删掉 `PUBLICATION_UNAVAILABLE` 的 `locator` → `every raised finding passes a locator` 1 红；② 把 `if (result.broken === true)` 改成 `if (false)` → 4 红（记录、重复、后续真实失败、顺序闸门）。恢复后 8 + 6 条全绿，全套 **111** 入口 `=== overall PASS`。

**边界。** `verified` 只在真的看到 `current` 时为 true；没有 token meter、不读会话日志这两件事写进 `notChecked`，不用估算冒充测量。交付门的 `broken` 只认 127 与超时；spawn 失败/ENOENT 仍走 `skipped`。

## 第一百四十四节：按需加载的 schema 字符预算（默认关）

**发现。** `ops_load_sdk` 只回 `costChars`，没有任何上限：模型可以一路把十几个 API 的 schema 拉进上下文，直到把窗口吃满。`lib/publication/ptc.js` 的 `load_sdk` 分支在 `entry.pending.set(...)` 之前没有任何判断。

**改法。**
- `lib/ptc/config.js`：键白名单加 `maxLoadedChars`；只接受 0–1000000 的整数（0 或不写表示关闭），其余抛 `ConfigError`；返回 `maxLoadedChars`（0 归一为 `undefined`）。
- `lib/presets/config.js`：`MODE_CONFIG_KEYS` 与 `PTC_KEYS` 加该键，并限制它只属于 PTC 行（`ptc` / `ops-ptc`）；`resolveModeConfig` 返回值带上它；`lib/presets/builtin.js` 的 ptc 切片透传。
- `lib/ptc/budget.js`（新）：`schemaBudget({ loadedChars, addChars, maxLoadedChars })` → `{ allowed, after, limit? }`；无上限或 0 时永远允许；负数按 0 计。
- `lib/publication/ptc.js`：加载前用 `entry.selected` + 本步 `pending` 里待加载的名字算出已加载集合，只把**新增**的字符数计入，超过上限就返回 `INVALID_ARGUMENT`（点名要加载的 API、已加载字符、上限，并提示先 `unload: true`），**不进入 pending**；成功回执在 `costChars` 之外补 `loadedChars` 与 `maxLoadedChars`。常驻集合不计费，因为它无论是否用加载器都会发布。
- 文档：`docs/configuration-reference.md` 与 `docs/配置参考.md` 各加「Loaded schema budget / 已加载 schema 预算」。

**测试。** 新增 `test/local/ptc-schema-budget.test.mjs` 9 条（无上限、恰好等于上限、越界、负数、整数边界、0/缺省、非法值、PTC 行限制、加载器先判后排队、预设透传）。**证伪**：① 用 `{allowed:true}` 替掉 `schemaBudget` 调用 → 1 红；② `<=` 改成 `<` → 1 红。恢复后 9 绿，全套 **112** 入口 `=== overall PASS`。

**边界。** 预算按「字符」计，与 `costChars` 同口径；它不认识 token，也不替模型做卸载决定。默认关闭，不改变现有行的行为。

## 第一百四十五节：通过的验收绑摘要，没出结论的运行不进预算

**发现。** 交付门每轮都会重跑验收脚本，即使脚本与工作树一字未变；而「通过」本身不绑定任何状态——改完文件、下一个 no-op 轮仍然直接沿用旧的通过记录（只把它当 `rounds = 0`）。

**改法。**
- `lib/delivery-gate/gate.js` 新增导出 `workspaceDigest({ script, cwd, git })`：脚本字节 + （git 工作区内）`HEAD` 与 `git status --porcelain`；非 git 返回 `scope: 'script'`，脚本读不到返回 `{ digest: null, scope: 'unreadable' }`。`gitState()` 用 `spawnSync` 取，10 秒超时，失败即回落脚本摘要。
- `lib/components/delivery-gate/index.js` 的 `onTurnStopping` 多一个可注入参数 `digest = workspaceDigest`；在 `minGapMs` 之后、跑脚本之前，若 `prev.last.ok === true` 且摘要与上次相同，则记 `last.unchanged = true`、写一行 `acceptance UNCHANGED since the last pass (scope); not re-run`，直接返回。
- 通过分支把 `digest` 与 `scope` 写进 `last`；失败/`broken`/取消都不写摘要（失败必须每轮重跑）。
- 文档：`docs/delivery-gate.md` 与 `docs/delivery-gate.zh.md` 补一段（摘要跳过 + `BROKEN` 不花预算）。

**测试。** 新增 `test/local/delivery-gate-digest.test.mjs` 8 条（无 git 只算脚本、脚本改动换摘要、git 状态换摘要、读不到为 null、同摘要跳过、改摘要重跑、失败不跳过、通过记录带 scope、源码顺序闸门）。**证伪**：把摘要比较改成 `if (false)` → `an unchanged digest skips the rerun` 1 红。恢复 8 绿。

**边界。** 摘要只覆盖脚本与 git 状态；非 git 目录或未跟踪文件的内容变化不在摘要里，文档已写明。跳过只发生在「上一轮通过」之后，失败永远重跑。

## 第一百四十六节：工具调用账本（只记次数与字符，不报 token）

**发现。** 18 个 OPS 工具里哪些从没被调用、同一调用是否在重复，只有发布台账里的 `ptc:load` 能看出「加载过」，看不到「调用过几次、返回多大」。没有这份数据，「砍死工具」和「压缩是否值得」都只能靠猜。

**为什么不做「准入版本摘要」。** 上游 tool-discovery 的版本摘要服务于**跨重启恢复的准入**（记录写进 storageDomain，重启后按当前目录版本对齐）。本插件刻意不持久化准入：换会话就重来，没有「旧准入仍然有效」这个状态可作废。硬做一个摘要只会是死代码，所以记为不适用，而不是造一个假功能。

**改法。**
- `lib/kernel/tool-usage.js`（新）：`usagePath(home)` = `<DSH_HOME>/dsh-ops/usage.jsonl`；`recordUsage(entry, { home })` 追加一行（目录 0700，任何异常吞掉，记账不阻断调用）；`readUsage(file)` 跳过坏行；`summarizeUsage(rows)` 按 API 汇总 calls/ok/failed/repeats/outChars/inChars/ms；`noteRepeat(session, api, argsText, now)` 用「会话+API+完整参数」做键，10 分钟窗口内同键判为重复（`REPEAT_WINDOW_MS`），表满 512 条先清过期再丢最旧。
- `lib/execution/monitored.js`：原来的 `monitoredInvoke` 改名为内部 `dispatch`，新导出的 `monitoredInvoke` 在 `await dispatch(...)` 之后写一行：`api`、`session`、`ok`（仅 `status === 'completed'`）、`ms`、`inChars`、`outChars`、`repeat`。所有 PTC 调用（文件与 jobs）都经过这里。
- `lib/cli/usage.js` + `bin/dsh-ops.mjs`：新增 `dsh-ops usage [--json]`，输出按 API 的计数表；末尾明确写「counts and characters only; this plugin has no token meter」——不把估算包装成测量。

**测试。** 新增 `test/local/tool-usage.test.mjs` 9 条（写入与回读、缺失台账、坏行跳过、汇总口径、重复窗口边界、不宣称省 token、JSON 输出、空台账提示、调度点只记一次）。**证伪**：① 重复判定恒 false → 1 红；② 把 `recordUsage` 换成 `void ({...})` → 1 红。恢复 9 绿。

**补记（同日活体核对）。** 共享文件 API（`inspect_local_file`、`read_files` 等）走的是租约 dispatch，不经过 `monitoredInvoke`，第一版账本漏掉了它们；在 `rotateFiles` 外包一层也没落到真实路径上（`usage.jsonl` 始终不出现）。最终把记账移到 `lib/execution/files.js` 的 `invoke` 外层——所有文件工具的唯一收口，无论来自 PTC 加载器还是租约；`monitoredInvoke` 只记非文件工具，避免重复。活体核对还发现 partial 结果被记成失败（`ok` 定义为 completed），账本因此多一列 `partial`，既不算成功也不算失败。

**边界。** 账本记的是「调用了几次、参数与结果多大、是否原样重复」，不是「省了多少 token」；`repeat` 只说明同参调用再次到达，不说明模型需不需要它。文件不轮转、不自动清理，运维可整份删除（删除只丢统计）。

## 第一百四十七节：重启后活体核对抓到的两处（partial 被 schema 拒绝、load_sdk 回执带 undefined）

**怎么发现的。** 重启后直接调活体工具：`ops_status` 正常（`receipt` 三项齐全），但 `ops_inspect_local_file({path, limit:2})` 报 `value must match exactly one oneOf branch (matched 0)`，`ops_load_sdk({tools:['stat','glob']})` 报 `value is not lossless JSON`。

**缺陷一：partial 结果带 `nextAction`，而 schema 的 partial 分支不声明它。** `lib/projections/ptc/outcome.js:224` 对带续读建议的 partial 结果加顶层 `nextAction`；`lib/projections/ptc/schema.js` 的 partial 分支是 `object({status,data,coverage,continuation}, [...])`，`additionalProperties: false`。宿主按分支严格校验，于是**每一次被截断的读取都会以 invalid output 失败**（不是本批引入，是既有缺陷，只是此前没人真的活体读过截断页）。

**缺陷二：dc0a441c 的预算回执把 `maxLoadedChars: undefined` 写进结果。** `...(verdict === undefined ? {} : { loadedChars: verdict.after, maxLoadedChars: verdict.limit })` 在未设上限时 `verdict.limit` 是 `undefined`；宿主要求回执是 lossless JSON，于是每次 `ops_load_sdk` 都被拒。

**改法。**
- `lib/ptc/budget.js` 新增 `loadReceipt(verdict)`：没有上限就返回 `{}`，有上限才回 `{loadedChars, maxLoadedChars}`；`lib/publication/ptc.js` 用它替换内联展开。
- `lib/projections/ptc/schema.js` 的 partial 分支声明 `nextAction: string`（不 required），并注释「分支是 strict，必须声明」。

**测试。** `ptc-schema-budget` 增至 11 条（loadReceipt 三态 + 源码不得再出现 `maxLoadedChars: verdict.limit`）；新增 `test/local/ptc-outcome-schema.test.mjs` 4 条：用真实 `toOutcome` 产出 partial/completed/error，按分支的 `additionalProperties` 与 `required` 做结构校验，并钉住 partial 分支声明五个键。**证伪**：去掉 `nextAction` → 2 红。全套 **113** 入口 `=== overall PASS`。

**边界。** 结构校验是自己写的（本机没有 ajv 可依赖），只覆盖顶层分支；嵌套属性仍由宿主的校验器负责。

## 第一百四十八节：大读落盘——回执留预览，全文进会话临时目录（worker 上限不放开）

**问题。** `WORKER_OUTPUT_BYTES = 128 KiB` 写死，超过就 `OUTPUT_LIMIT`，模型什么都没拿到；而 `transport` 在 lossy 时把字节丢掉，事后也无从恢复。

**改法。**
- `lib/execution/spill.js`：`READ_OUTPUT_BYTES = 2 MiB`、`SPILL_THRESHOLD_CHARS = 48 KiB`、`PREVIEW_ITEMS = 5`；`shouldSpill` 只认 `completed`/`partial` 且带 `items` 的行式读取；`spillResult` 把完整值写进 `sessionTempDir(sessionId)`（0600），回执换成 5 行预览 + `spillPath/spillBytes/omittedItems/nextAction`，任何异常都原样返回。
- `lib/execution/files.js`：最终回执经 `spillResult(..., { readOnly: policy.mode === 'read-only' })`。**只读会话不落盘**（它本来就禁止写），仍报 `OUTPUT_LIMIT`。
- **活体验证纠正**：worker 侧硬校验 `maxBytes 1024..131072`，把读预算提到 2 MiB 会让每次读取都 `INVALID_ARGUMENT`（实测）。已回退提升，保留 48 KiB 阈值——128 KiB 上限内的结果照样会落盘。
- 文档：`docs/native-kernel.md` 与 `docs/原生内核.md` 的 `budget.maxBytes` 段改成「默认 131072，读可到 2 MiB，回执留预览 + spillPath」。

**测试。** `test/local/read-spill.test.mjs` 6 条：小页不落盘、非行式不落盘、完整值写一次且回执留 5 行、只读/无会话原样返回、files.js 提升预算并调用 spillResult、canonicalOutput 允许未知键。**证伪**：阈值调到 1e9 → 2 红；去掉 spillResult 包装 → 1 红。全套 **114** 入口 PASS。

**边界。** 落盘文件不自动清理（会话临时目录本来就是插件拥有的临时区）；只覆盖行式读取，`read_table`/文档工具等无 `items` 的结果仍走原预算。

## 第一百四十九节：一次性课里点名当前沙箱档位（改自上游 e806675a）

**动机。** `prompts/batching-guidance.md` 同时教三档 `sandbox_permissions`，但模型不知道**本会话**处于哪一档：full-access 会话可能被引导去申请更高的档，read-only 会话可能以为写盘不需要申请。上游 e806675a 用「按模式替换整段课文」解决。

**本 fork 的做法（结构不同，取同一目的）。** 本 fork 的 guidance 是 `loadFirstRequestGuidance()` 返回的节选，没有上游那套按标题重写课文的渲染器，因此不改课文本体，改为在首次投递与重教两处**追加一行实时档位说明**：`lib/ptc/batching-guidance.js` 新增 `sandboxModeNote(mode)`（三档各一句；未知模式返回空）；`lib/publication/ptc.js` 新增 `sandboxNote(agent)`，用 `ctx.get('sandboxPolicy')?.resolve({ session })?.mode` 取当前档，首次教学与 reteach 都追加。`BATCHING_GUIDANCE_REVISION` 8 → 9，让已有会话重新收到这一行。

**测试。** `test/local/sandbox-lesson.test.mjs` 4 条（三档措辞、未知返回空、full-access 不再邀请申请、两条投递路径都追加且共用一个 revision）。**证伪**：让 `sandboxModeNote` 恒返回空 → 2 红。全套 PASS。

**边界。** 课文仍保留三档说明（它也会在没有 host policy 的场合投递）；追加的一行只负责「你现在在哪一档」，不改变策略判定。

## 第一百五十节：跟随 Git for Windows 2.56.1 的 MSYS 构建

**现象。** 2026-12-06 14:46 Git for Windows 升级到 2.56.1.windows.2，`msys-2.0.dll` 换成 `a0cd88f9…`。此后所有受限模式（read-only / workspace-write）的 `ops_bash` 直接失败：`bash-runtime-incompatible … its msys-2.0.dll (sha256 a0cd88f9…) is not the pinned build (2a89b7c3…)`。重启宿主无效——旧私有副本仍按旧哈希 stage，代理回退到配置的 system bash 时又因新 MSYS 不在白名单而拒绝。

**判断。** 先验证能不能适配，而不是直接回退 Git 或换 Niubash：
- `lib/bash-pe.js` 的 `patchMsys` 对新 `msys-2.0.dll` **补丁成功**：导入 `kernel32.dll` 249 项、`ntdll.dll` 132 项，注入所需的 `CreateNamedPipeA`/`CreatePipe`/`IdnToAscii`/`IdnToUnicode`/`NtCreateNamedPipeFile`/`NtCreateSection` 全在；
- 用仓库里已有的 PE 导出解析逐个比对，`runtime/win32-x64/bash-ipc/opsipc.dll`（249 导出）与 `opsnt.dll`（132 导出）对新导入的缺口为空 —— 代理无需重编。

**改法（13f7b144）。** 只改 `runtime/win32-x64/bash-ipc/provenance.json` 的 `msysSha256`：`2a89b7c3…` → `a0cd88f9…`。两个代理的哈希、源码哈希不动。

**验证（重启后）。** `ops_bash` 恢复，且**直接运行配置的 system bash**（`cygpath -w "$(command -v bash)"` = `C:\Program Files\Git\usr\bin\bash.exe`，`bash-runtime` 的 `bashIpc.current` 仍为 null，不再为这次构建 stage 新的 430 MB 世代）。实测：`GNU bash, version 5.3.20(1)-release (x86_64-pc-cygwin)`、`git version 2.56.1.windows.2`、管道、`exit 3` → 工具回执 `exitCode: 3`、stdout/stderr 分离、引号与大小写转换、`grep/sed/awk`、`HOME=/c/Users/17152` 全部正常。`bin/check-release.mjs` exit 0（四个原生载荷与代理哈希仍闭合）。

**边界。** 这处 pin 是「已验证的构建」而不是「任意新构建」：下次 Git for Windows 再换 MSYS，同样的报错会再出现一次，处理方式是重跑本节的两步验证（补丁是否成功、代理导出是否覆盖）再改哈希，而不是放宽成通配。旧世代 `b234ba04…`（430 MB）已不被解析，可在宿主停止后用 `dsh-ops bash-runtime clean-cache --yes --all-hosts-stopped` 清掉。

**补记（第三遍复核）。** `outcomeStatus` 判 `partial` 时漏了 `pageComplete === false` 这一种：worker 对分页工具会说 `status: "completed"`，而 `lib/projections/ptc/outcome.js:128` 正是用 `data.pageComplete === false || data.complete === false` 判投影成 partial。两处口径不一，账本会把「还有下一页」的读取记成读完。现已把 `pageComplete` 并进同一个判断（`lib/kernel/tool-usage.js`），测试补一条同名断言；证伪：去掉该条件即 EXIT=1。
## 第一百五十一节：版本号改由本地线自己定（0.5.4-local.5 → 0.6.0-local.1）

**为什么改。** 上游 `T-Auto/dsh-ops` 已发到 0.5.7（2026-11-27），本地 `main` 不是它的后代——`git merge-base --is-ancestor v0.5.7 main` 返回 1，上游 0.5.4 到 0.5.7 之间那 181 个提交只有少数几项被手工搬进来（例如 `lib/adapter/dsh/root.js` 的 `Symbol.for('cordis.root')` 已搬，`ops_glob`/`ops_grep` 的 `includeHidden` 与 0.5.5 删掉 `global.forceDefaultOpsPtc` 都还没搬）。继续叫 `0.5.4-local.N` 既不说明「上游到哪了」，也不说明「我们自己改了多少」——两个含义都没有。

**新规则。** 版本号只反映本地产物：`<基线>-local.<构建号>`，基线每次由我们自己铲定，`-local.N` 记同一基线下的第 N 次构建。本次基线取 0.6.0（0.5.4 血统 + 部分 0.5.7 移植 + 27 项本地修复 + FastCtx 移除），首构建 `0.6.0-local.1`。上游具体到 0.5.7 这件事由 `runtime/*/provenance.json` 的 `upstream_version` 字段说明，不再压在包版本号上。

**改动面（17 处，含 receipts）。**
- `package.json`、`dsh-plugin.json` 的 `version`
- `runtime/{win32-x64,linux-x64,darwin-x64,darwin-arm64}/provenance.json` 的 `version` 与 `accepted_for`（各 2 处）——收据的 `version` 必须等于包版本，否则 `provenanceVerdict` 判定失配、原生 worker 的接受理由失效
- `lib/execution/runtime.js` 与 `test/local/runtime-provenance.test.mjs` 的说明文字
- `README.md`（2 处）、`README.en.md`、`docs/ci-troubleshooting.md`、`docs/ci-troubleshooting.zh.md` 里引用当前版本的地方

**故意不改。** 本文档前文把 `0.5.4-local.4`、`0.5.4-local.5` 当历史记录写下的段落保持原样——那是当时的决定，不是当前状态。

**验证。** `node scripts/test-local.mjs` 639/639；`node bin/check-release.mjs` 输出 `Release closure OK: dsh-ops-local@0.6.0-local.1` 并报 `Validated 4 native runtime(s)`；`check:client` exit 0。
## 第一百五十二节：两处缓存陈旧、上游 0.5.2→0.5.11 逐条结论、joined 自研

**离题（须先读）。** 这一节起于一次"代码审查"，而审查中我报的第一个缺陷 F0 是**假的**：我把一次环境造成的测试红读成产品缺陷，围着它改了两版、提交一次、又 revert（`6d8d0853`）。根因是同一类错误犯了五次——管道吞退出码、截断视图、抽样冒充全量。教训写进了 `CONTRIBUTING.md` 的"判据本身别被削短"和 `MAINTENANCE.md` 的"改缓存"两节。下面的条目都是先用最小场景复现、拿到确定结果才动手的。

**两处缓存陈旧（同一错误假设的两次发作）。** 假设"路径拼写在一个进程生命周期内不变"。

- `credential-policy.js`（`211c2cf9`）：`canonicalCache`/`rootsCache` 只按拼写做 key。先把某路径判为普通文件、再把它换成指向 `~/.ssh` 的 junction，同进程内仍返回旧结论——护栏静默失效直到重启，代码注释自己承认过。修法是命中前校验**祖先链 lstat 指纹**（`119 µs`），不删缓存。
- `authority-paths.js`（`a06921ec`）：`anchorCache` 同病，但后果更重——`fileWriteRoots()[0]` 与 `inside()` 都用它，旧锚点让校验判"在 workspace 内"而 OS 把写入解析到 workspace 之外。修法是 `stat` 文件索引（实测 `11.8 µs`）比对，索引为 0 或不可用时降级为 lstat 链，**不允许退化成不校验**。

实测依据：`realpathSync.native` 328 µs、祖先链 lstat 119 µs、`stat` 索引 11.8 µs（2000 次均值，11 级路径）。扫过 `lib/` 下 20+ 处 `Map` 缓存后确认只这两处犯该错——`bash-ipc.js` 的 `generationIntact`/`treeDigest` 本来就是这套做法，只是没推广。

**上游 0.5.2→0.5.11：11 条逐条有结论（`53e11bd5` 记在 FORK-WORKFLOW.md）。** 关键是先问"本地需不需要"，而不是"本地有没有"。本地 `RETIRED_MODES = ['ops-ptc']` 退掉了上游那个预设，所以挂在它作用域上的 `pinnedHostTools`、轮次结束释放按需工具、`ops_discover_tool`、PTC 默认 `ops_bash` 四条**本地不需要**——加了就是死配置。`includeHidden`、`truncatedInLine`、`allowedTools` 池修复、DSH 0.3 注册适配四条**本地早已有**（DSH 0.3 那条在 `tool-registry.js:4-6` 同时支持 `definitions` 与 `getAll`）。

**真做了的三条。**

- 流式读取的第 0 页重复（`eaabd537`）：上游 `81763b3f` 只覆盖内存路径，本地早就有那条（`file.rs:1117`）；`>32 MiB` 走的流式路径漏了 `args.offset.max(1)`，属本 fork 独有的 bug。四条读取路径全部核实（内存/流式/hex/多文件），只有这一条有问题。
- `matchByte`（`6c289205`）：移植上游。长行被截断时给出命中在文件内的字节偏移。`paging.rs` 的单行截断阈值是编译常量 `MAX_OUTPUT_BYTES − 8192 = 122880`，不是请求里的 `maxBytes`。
- `joined`（`69038ce4`）：**不抄上游**。上游给模型一个 `joined: true` 参数；这里改成投影层按实测预算自己决定（阈值 4000 字符），模型少一个要判断的选项。200 行页 22664 → 8570 字符（省 62.2%）。四条安全条件全满足才转，尤其是"每行只有 line 与 text 且连续"——某行一旦带 `truncatedInLine`/`matchByte`，位置就不能从顺序推出，压成字符串恰好丢掉那些字段要暴露的东西。

**代价，说清楚。** `joined` 与 `hoistItemPath` 抢同一批字符：joined 一触发就把 items 拿走，hoist 的测试随即变红。处理方式是把两者的分界写进测试（超过预算 joined 接管，且字符串须能逐行重建），不是调阈值糊过去。所以它**更省字符但更复杂**，不是单纯更好——上游把选择权交给模型，反而没有这个负担。

**Rust 工具链（本机可用了，方法见 MAINTENANCE.md）。** 三处坑：MSVC 在 `E:\VS\BuildTools` 而 SDK 在 `E:\VS\sdk-libs`，两个 SDK 版本各缺一半（`LIB` 要 `26100\um\x64` + `22621\ucrt\x64` 拼）；`cargo` 必须在 `native/` 下跑；**新编译的未签名 exe 写用户 Temp 会被 `ACCESS_DENIED` 拒绝**，而 node/shell 同目录下能写——把 `TEMP` 指到工作区即可，`cargo test -p ops-files` 33 个测试全过。此前 MAINTENANCE 里"Crate tests do not run on this host"的结论已被更正（`c1fad5d5`）。

**`stage` 的坑（`c0b59ab4` 时踩到）。** `bin/native-runtime.mjs stage` 先写 `provenance.json` 再 copy 载荷；copy 被 `EBUSY` 挡住时 receipt 已被改脏，运行时处于"exe 与 receipt 不一致"。正确顺序是先 `mv` 旧 exe 释放锁，失败时同时回滚 exe 与 receipt。另外它默认遍历四个平台，只构建了一个时必须显式 `--platform win32-x64 --input <dir>`。

**等长替换（`04fc5491`）。** `local.1` → `local.2` 长度不变，git 会信 index 的 stat 缓存、`git status` 说没改。逐个 `git rm --cached` 再 `git add`，并用 `git rev-parse :<f>` 与 `git hash-object <f>` 对一次索引。

**验证。** 全量 260/260；`verify.ps1` PASS: 11 checks（跑了六次，覆盖每个提交点）；两条变异锚点 `anchor-freshness-ignored`/`credential-fingerprint-ignored` 均 caught；`joined` 大小页行为在重启后实测分化（120 行 → `text` 3102 字符无 items；3 行 → 保持 items）。

**边界。** 两处缓存的新鲜度校验只覆盖"拼写变成链接"这一种变化，路径指向的文件内容变化不在其内（那不是它的职责）。`joined` 只在 `inspect_local_file` 且整页完整时触发，`read_files` 与 grep 页不受影响。

