<p align="center">
  <img src="docs/assets/readme/dsh-ops-header.svg" alt="dsh-ops 表头" width="640">
</p>

<p align="center">
  <strong>中文</strong> | <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/T-Auto/dsh-ops"><img alt="upstream" src="https://img.shields.io/badge/upstream-T--Auto%2Fdsh--ops-6c5ce7?style=flat-square"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-4b6fff?style=flat-square"></a>
</p>

# dsh-ops-local

**这是 [`dsh-ops`](https://github.com/T-Auto/dsh-ops) 的自用 fork，不是上游官方仓库。** 「有界、紧凑、可审计」的工具面设计与功能取舍属于上游；本仓库沿用这套设计，按个人使用方式做修改，以 `link:` 装进本机 profile 直接运行，不发布 npm，不面向第三方分发。

## 这个 fork 是什么

- **形态**：包名 `dsh-ops-local`，版本 `0.6.0-local.3`。不打包分发，装法只有 `link:` 一种。
- **与上游的关系**：`upstream` 指向 `T-Auto/dsh-ops` 且配置为只读（`no_push`），改动不会推回去；`main` 是本 fork 的完整历史。
- **差异在哪**：与上游不同的决定集中在一个接缝文件 `lib/local/profile.js`——退役的预设与组件、不放到页面上的开关、执行器梯子、策略函数。运行时的行为差异逐条记在 [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md)，不靠翻 diff 猜。
- **默认执行器**：Windows 上取随包的 Niubash payload，缺失时直接报错而不是退回 MSYS；只有显式保存的 `bashPath` 能盖过它。设置页把这两档都列出来，选哪个就跑哪个。
- **改动纪律**：`lib/` 287 文件、`native/**/*.rs` 190 文件、`test/`+`bin/`+`scripts/` 307 文件，共 784 个文件逐行读过；三本台账配五个门禁脚本，管的是「再动代码时不静默退化」。流程见 [docs/MAINTENANCE.md](docs/MAINTENANCE.md)。
- **验证边界**：只在本机（Windows x64）验证过。跨平台代码存在但未实测的部分，台账与报告里标注「未验证」，不当结论用；本仓库不发布跑分。
- **上游物料**：上游 README 里那两张 benchmark 截图与本仓库无关，`bench/` 也不随包发布，本仓库无法复算。

## 上游的功能面

下面这些来自上游，描述的是**上游**的能力；本 fork 与它的差异以上一节为准。

以解决 AI 操作文件时出错、报错循环、工具说明常驻占上下文、调用难以审计恢复等实际问题为纲的插件：提供有界、紧凑、可审计的 ops 系列工具，必要时隐藏部分官方工具。省 token 是这些问题被干净解决后带来的效果，不是设计目的本身。插件低改动面、低侵入性，与其他插件广泛兼容。

- Bash 与宿主 Shell 隐藏独立配置；Windows 可用 ops_bash 替代 pwsh，也可保留官方 Shell。
- Native/PTC 消费者预设发布共享的有界工具面；Bash 由单行开关控制，关闭替换时原版工具保持可用。
- 批量调用上下文提示（`batchingGuidance`，默认在标准、PTC、Cordis 三个模式开启）：会话首轮注入一次英文教学（`prompts/batching-guidance.md`，进入历史、不改系统提示词）。**本分支把「是否已教过」判据从进程内闩锁改成读会话 surface**——教学是 durable `user/message`，压缩把它折叠掉、或宿主重启清零进程状态，都不会让它重投；被 billion-context 折叠掉时补投一次。之后按根 `run_code` 程序形状（`bypass`/`plan`/`shape`，每类每个会话只提醒一次，合规不解锁；闩锁按 session 作键，一轮结束的 detach/re-attach 不再重置）以 `additionalContexts` 纠偏、不阻断不改写程序。所有闩锁决策写到 `<DSH_HOME>/dsh-ops/latch/latch.jsonl`（`DSH_OPS_LATCH_LOG` 可改址或设 0 关闭）。时间档与提醒语义不在教学里，走常驻 system prompt section（每请求重渲染、不进历史、压缩不掉）。
- 启用 DSH 预留的 `tools_addition` 动态工具加载，并提供渐进式纰漏的工具，作为高级功能（如pdf、word读取、超多文件批量修改）的加载平台，大大减少常见特定场景的token消耗量，且不会导致系统提示词膨胀
- 为 Native 模式提供返回紧凑、带行号和更好错误回馈的工具以遏制报错循环，减少调用轮次
- 为 PTC 模式提供一些返回结构化 JSON 值的工具以降低 ai 在 ptc 模式下编写 TypeScript 代码的token总量和心智负担
- PTC SDK 目录包含 18 个 API：15 个文件/文档工具，加批处理、结果引用和加载器。

<p align="center">
  <img src="https://github.com/user-attachments/assets/8238e4cd-61aa-4740-83bf-3aa6dd61291b" height="300" alt="dsh token 效率">
  &nbsp;&nbsp;&nbsp;
  <img src="https://github.com/user-attachments/assets/a0c0fdfe-337a-43d5-8ca2-326d9287bfea" height="300" alt="第二张图">
</p>
<p align="center"><em>上图随上游 dsh-ops 0.5.2 一起发布，是上游作者的自用 benchmark 截图。本 fork 里没有那套 <code>bench/</code> 与原始数据（<code>npm run bench:*</code> 会直接提示「bench/ 只存在于仓库、不随包发布」并退出），所以那两张图在本仓库无法复算，也不作为本 fork 的结论。<br>本 fork 只给能当场复算的数字：工具面 schema 体积、首轮教学体积、同一教学的重复投递次数、前台 30 秒转后台、<code>sleep</code> 当场拒绝——见 <a href="docs/性能说明.md">docs/性能说明.md</a>；工具调用耗时见 <a href="docs/usage.md">docs/usage.md</a> 的 <code>dsh-ops usage</code>。<br>本 fork 不做端到端等任务 token 对比，也不宣称任何跑分——英文版写的是同一件事：<em>measurements and log counts, not benchmark scores</em>。</em></p>

交流群：企鹅 1127808570

## 做什么 · 解决什么 · 效果

**做什么**：给 DSH 补一层有界、紧凑、可审计的文件与执行工具面。Native 模式发布 16 个文件/文档工具，
返回带行号的紧凑文本；PTC 模式把同一份 Rust worker 以类型化 API 暴露给 `run_code`（含 `ops_batch`
与按需加载器）；`ops_bash` 提供 Bash 执行器与后台作业。附带两套提示面：会话首轮的批量调用教学
（进历史）与常驻 system prompt section（每请求重渲染、不进历史）。

**解决什么**：

| 痛点 | 处理方式 |
| --- | --- |
| 工具 schema 常驻吃上下文 | 动态工具目录 + `ops_load_sdk`：默认只常驻 `ops_inspect_local_file` 与 `ops_load_sdk`，其余按名加载 |
| 一次调用一回合 | 批量教学要求一个 `run_code` 里并发多调用；`ops_batch` 一次做完多文件操作 |
| 报错循环 | 结构化 Outcome（错误码 + 下一步），返回紧凑带行号，减少重读重试 |
| 盲等 | 前台 30 秒转后台作业；独立 `sleep` 与 `run_code` 定时器 ≥ 5 秒当场拒绝并给替代做法 |
| 提示被压缩吃掉或被重复注入 | 常驻 section 压缩不掉；教学按会话 surface 判重，被折叠时补投一次 |

**效果（本机实测，可复算，不是估算）**：

| 指标 | 数值 | 怎么量的 |
| --- | --- | --- |
| 工具面 schema 成本 | 常驻两个 3,307 字符 ≈ 830 token；全量 20 个 54,679 字符 ≈ 13.7k token | 插件自己的 `capabilitySchemaChars()`，实测与模型看到的是同一串文本，`test/local/loadsdk-cost.test.mjs` 有断言 |
| 首轮教学体积 | 2,624 字符 ≈ 656 token | `loadFirstRequestGuidance().length` |
| 重复教学 | 修前某会话同一课投 45 次（7,782 字符版，约 35 万字符）；修后每会话 1 次 | 日志里 45 条全文相同的 step-tail；修后跨四次重启实测 0 次重投 |
| 形状提示 | 修前 `plan` 类一个会话响 7 次；修后 1 次 | 日志 seq 1404/1511/1799/1880/2129/2152/2735 → 修后仅 1 条 |
| 前台等待 | 35 秒命令 30.0 秒返回并转后台（原跑满 35.4 秒） | 返回 `kind: promoted, timeoutMs: 30000`，命令未被杀 |
| 独立 `sleep` | `sleep 40` 立即拒绝，不再空等 40 秒 | 拒绝文案给出 `job_output({jobId, wait: true})` |

**没有证明的**：端到端的等任务 token 对比本分支没做。上游 `docs/ptc-cost.md` 同样声明 PTC 增强的净收益
未经验证——PTC 里嵌套调用本就本地处理，批量省的是审计与恢复成本，不是必然的 token。上表数字是静态
计量与日志计数，不是跑分。

## 安装、更新、卸载

> **本地分支（`Gumife/dsh-ops-local`）**：包名 `dsh-ops-local`、版本 `0.6.0-local.3`、以 `link:` 挂进 profile，属活体插件（改源码后重启宿主）。相对上游的行为差异、当前工具面开关、验证与回滚方式集中写在[本文「本地分支现状」一节](#本地分支现状gumifedsh-ops-local)——`@latest` 与本文其余段落仍指上游已发布版本。

### 官方插件市场

在目标 DSH 应用的插件市场中输入 npm 包名 **`dsh-ops`**，选择自定义地址，输入 `https://mirrors.huaweicloud.com/repository/npm/`，安装后选择启用。目前不推荐用npmmirror安装，有bug。

当然，如果你确定可以连接 npm 官方源那就选择官方源，如果你不确定那就按教程操作。

![在插件市场中选择自定义地址并填入华为云 npm 镜像](docs/assets/marketplace-huaweicloud-mirror.png)



### npm 一键安装

#### 安装方法

```console
npx --yes dsh-ops@latest install --profile desktop
npx --yes dsh-ops@latest install --profile web
npx --yes dsh-ops@latest install --profile tui
```

必须显式选择目标 profile；`tui` 映射到 **dsh-TUI 产品的 `dsh-tui` profile**，不是旧的 `tui` 目录。请先初始化目标应用。该入口委托官方 DSH CLI 安装，不另写一套 profile 锁与回滚逻辑。

桌面端必须使用桌面应用自带的 CLI；默认探测 `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd`。安装在其它位置时加 `--dsh-cli "<安装目录>\resources\runtime\cli\bin\dsh.cmd"`。Web/TUI 需要可用的 DSH CLI，可同样显式指定。

安装或卸载时可加 `--dry-run` 预演。它按指定路径或 `PATH`（Windows 同时使用 `PATHEXT`）解析 CLI，检查文件、POSIX 执行权限及通过 Node 启动的入口文件，并在预演时同样拒绝不安全的 Windows 命令脚本路径；检查失败返回非零。预演只打印计划，不启动 CLI、不修改 profile。成功表示这些静态检查已通过，不保证所选程序的身份、版本、profile 兼容性或后续安装结果。

也可以直接使用官方命令：

```console
dsh plugin --profile web add dsh-ops
dsh plugin --profile dsh-tui add dsh-ops
"<桌面安装目录>\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add dsh-ops
```

普通 DSH CLI 不能管理保留的 `desktop` profile；不要把它与桌面自带入口混淆。

请安装 registry 发行包，或已完整构建并打包的源码 tarball。直接 `git+https` 安装与未构建的
源码检出缺少完整运行时；见[不支持通过 Git 通道安装](docs/升级与卸载.md#不支持通过-git-通道安装)。

#### 更新方法

宿主支持从 DSH **0.2.2-rc.1** 起；0.5 系列不再支持 0.2.0/0.2.1 或更早的 0.2.2 预览版。保留 DSH adapter 结构，按 0.2.2 原生工具准入和执行器接口接入。
组件图标导出、profile 刷新及配置/schema 检查见
[宿主兼容范围与展示元数据](docs/使用指南.md#宿主兼容范围与展示元数据)。

重新运行相同的 `npx --yes dsh-ops@latest install --profile ...`，或用官方 CLI `add dsh-ops@latest`。按应用提示重载；替换已加载代码时重启应用。

#### 卸载与查看状态

```console
npx --yes dsh-ops@latest status --profile desktop
npx --yes dsh-ops@latest uninstall --profile desktop
```

把 `desktop` 换成 `web` 或 `tui` 即可。也可在市场卸载，或执行官方 `dsh plugin --profile ... remove dsh-ops`。随包二进制由 profile 的包管理器管理；显式 provision 的副本不会随 npm 卸载，先查看 `dsh-ops bash-runtime status`，再用 `dsh-ops bash-runtime remove --dry-run` 预览、`remove --yes` 确认。不要误删系统 shell、其它 profile 或共享缓存。这两条报告默认按 bundled Niubash 解析：`--config <file>` 才会反映宿主的 `bashPath`，文件里放的是**该行对应模式段的键**（例如 `{"bashPath": "C:\\Program Files\\Git\\bin\\bash.exe"}`），整行 `config` 直接传会因 `ptc` / `standard` 这类模式键被拒（`unknown key(s) "ptc"`）；也只有带上它，Windows Bash IPC 缓存才能说出哪一代是当前代；不加它时报告的 `current: null` 只表示这次调用没拿到行配置，不代表机器上没有受限运行时。详见[二进制位置与更新清理](docs/升级与卸载.md#二进制位置与更新清理)。

旧版显式 provision 的 `<DSH_HOME>/dsh-ops/` 文件（provision 的 shell，以及早期版本可 provision 的 FastCtx 运行时）需单独清理：`npx --yes dsh-ops@latest uninstall --yes`。已移除的后台组件留下的 `~/.fastctx/` 状态默认不删；需要时显式加 `--purge-fastctx`。

组件 bundle 只插入一个 `dsh-ops` 行：其中按预设配置常驻、动态加载、Bash、文件替换与宿主 PowerShell 隐藏，并可通过 `presets` 显式接入自定义消费者。内置与外部预设共用装配流程。旧 `mode-*`、`discovery`、`compat`、`panel`、`tui` 及更早的 `shell`、`file`、`ptc`、`hide-official` 行覆盖须迁入单行；兼容开关已移除，改用各项隐藏开关。见[配置参考](docs/配置参考.md)。

原 `dsh-ops/background` 组件（FastCtx 后台任务）已移除。仍保留该行的 profile 照常加载：该行不发布任何工具，只记录一条警告，可直接删除。

## 本地分支现状（Gumife/dsh-ops-local）

这一份不是 npm 上的 `dsh-ops`，而是它在本机的分叉：包名 `dsh-ops-local`，版本 `0.6.0-local.3`，
以 `link:E:/deepseek-workspace/dsh-ops-local` 挂进 `desktop` profile。它是活体插件——源码即运行代码，
改完必须重启宿主。下面三节是「现在到底跑着什么」的实测记录，不是上游承诺。

### 一、当前工具面与开关

单一 `dsh-ops-local` 行，实测生效配置（`~/.dsh/profiles/desktop/cordis.patch.yml`）：

| 项 | 当前值 |
| --- | --- |
| `global.bash` / `hidePwsh` | `true` / `false`（保留宿主 PowerShell） |
| `global.hideOfficialTools` / `dynamicTools` | `true` / `true` |
| 预设 `minimal`/`standard`/`ptc`/`cordis` | 全部 `enabled: true`；`standard`/`ptc`/`cordis` 另有 `residentTools: true`（`minimal` 不常驻，靠动态面） |
| `unrestricted` 预设 | `profile: native` + `replaceOfficial: true` |
| `discovery` / `resultCache` | `enabled: true` / `enabled: true`（`maxAgeMs: 3600000`、`sweepEnabled: true`） |
| `panel` / `tui` / `download-guard` / `disk.retention` | 全部关闭 |
| `delivery-gate` | **开启**（`enabled: true`，2026-11-29 起）：设置页「其他」卡片开关或 YAML；见[交付门](docs/delivery-gate.zh.md) |
| `bashPath` | 四个预设都钉在 `C:\Program Files\Git\bin\bash.exe` |

发布面：16 个 Native 文件/文档工具（`inspect_local_file`、`grep`、`glob`、`replace`、`write_file`、
`edit_file`、`diff`、`stat`、`copy`、`move`、`remove`、`read_files`、`read_table`、`read_docx`、
`read_pdf`、`result`），加 `ops_bash`、`ops_batch`、`ops_load_sdk`、`ops_discover_tools`，共 20 个。

Niubash 1.5.0 载荷保留随包（`runtime/win32-x64/niubash/`，本机实测 103,564,620 字节 ≈ 99 MiB），但**默认不启用**：Bash 执行器走上面
钉住的系统 Git Bash，设置页只提供 Git Bash 单选。留着载荷的两条理由：不依赖本机 Git 安装；Git for Windows
升级换掉 `msys-2.0.dll` 后仍有可用路径（受限模式下两条都已实测可用，见 FORK-NOTES 第二十三、二十四节）。

### 二、上游与借鉴对象

这一份是**五个来源拼起来的**，不是一个上游的分叉。第 1 个是真上游（它的代码可以合并进来）；第 2–5 个只借机制，不合代码、也不安装。

| # | 来源 | 仓库 | 本地从它拿走了什么 | 落在哪 |
| --- | --- | --- | --- | --- |
| 1 | dsh-ops（主上游） | [T-Auto/dsh-ops](https://github.com/T-Auto/dsh-ops) | 整个 fork 的基线；0.5.5/0.5.6/0.5.7 已挑搬 6 个补丁 | `FORK-NOTES.md` 第三十五/四十七/四十九节 |
| 2 | Deep PTC | [lishize20040802-rgb/dsh-deep-ptc-mode](https://github.com/lishize20040802-rgb/dsh-deep-ptc-mode) | 长 `sleep` 拒绝（≥5 秒）、常驻文案进 system prompt 等 A1–A8 | `FORK-NOTES.md` 第三十六节 |
| 3 | claude-preset | [killher1/dsh-claude-preset](https://github.com/killher1/dsh-claude-preset) | 全局规则启发（"Turns are the cost" 一类） | 借鉴清单文档 |
| 4 | dsh-flash-presets | [LarryE135/dsh-flash-presets](https://github.com/LarryE135/dsh-flash-presets) | 交付门 `lib/delivery-gate.js`（0.3.4 那版） | `FORK-NOTES.md` 第四十八节 |
| 5 | dsh-live-compact | [Tranquillitatis-Lab/dsh-live-compact](https://github.com/Tranquillitatis-Lab/dsh-live-compact) | 只做横评对照，结论「不装、抄机制」 | 横评文档 |

注：第 2 行里的 A3「引文核对」2026-12-07 复查后更正为**本地自研**——v2.7.8 源码全文没有对应实现，
详见 `FORK-NOTES.md` 第三十六节末的更正与 `dsh-ops-local-review/REFERENCE-REVIEW-20261207.md`。

名单出自 2026-11-27 的会话口述（「四个插件加上主上游五个」）；巡检记录、逐条复查命令和最近一次的实测结果在 [`docs/upstream-watch.md`](docs/upstream-watch.md)（最近一次 2026-12-07）。**动这些代码前先看那份巡检**：2–5 是灵感来源，它们的提交不构成待办，任何情况下都不合并进本地。

### 三、相对上游的行为差异

早前已提交的部分（上游 issue 在本地 JS 层闭合：#973 #909 #1045 #871、#954、#976，以及 #794 的按步准入
台账、`lib/local/` 与客户端接缝分层、契约审计与失败回执），逐项记录在 `FORK-NOTES.md` 第三十二至三十五节。
本轮（2026-11-24）新增十三项，全部有对应测试：

| # | 行为 | 落点 | 测试 |
| --- | --- | --- | --- |
| 1 | 首轮教学每会话只投一次，判据是会话 surface 里是否已有教学文本，不是进程内闩锁 | `lib/ptc/lesson-latch.js`、`lib/publication/ptc.js` | `taught-latch-scope.test.mjs` |
| 2 | 教学所在区间被 billion-context 折叠掉后补投一次；读 `$BILI_SESSIONS_DIR/index.db` 的 `blocks` 表，只读、60 秒缓存、任何异常按「未折叠」 | `lib/ptc/compression-fold.js` | 同上 |
| 3 | 闩锁决策写 JSONL：`teach`/`latch`/`reteach`/`fold`/`skip`，含 seq、区间、查询耗时 | `lib/ptc/latch-log.js` → `<DSH_HOME>/dsh-ops/latch/latch.jsonl` | 同上 |
| 4 | 时间档（<5 / 5–20 / >20 分钟）与提醒语义改走常驻 system prompt section，教学里已删这两块 | `lib/ptc/standing-guidance.js`、`prompts/batching-guidance.md` | `sleep-guard.test.mjs` |
| 5 | 独立 `sleep` ≥ 5 秒直接拒绝，文案给 `job_output({jobId,wait:true})`、`run_in_background` 替代 | `lib/shells/job-wait-guidance.js` | `sleep-guard.test.mjs` |
| 6 | `run_code` 里 ≥ 5 秒的 `setTimeout`/`setInterval`/`Atomics.wait` 同样拒绝；注释与字符串先遮罩，读不出长度的一律放行 | `lib/shells/program-pause-guard.js` | `program-pause.test.mjs` |
| 7 | `ops_bash` 前台默认等待 30 秒（原 120 秒），到点转后台作业、命令不被杀 | `lib/shells/constants.js`、`lib/shells/host-tool.js` | 手动：`sleep 45` → 30 秒返回 `promoted` |
| 8 | 形状提示闩锁按 session 作键，detach/re-attach 不再重置（此前同类提示一个会话能响 7 次）；首次判定前先从会话 surface 回读已投过的类别，进程重启后不重响；只走终局工具（`present`/`todo_write`/`ask_user_question`）的程序不再算 shape 违规 | `lib/ptc/batching-guidance.js`、`lib/publication/ptc.js` | `batching-guidance.test.mjs` |
| 9 | 工具表现算按 epoch 缓存：同 epoch 同 scope 只重建一次视图，`internal/dispatch` 一到就作废（上游 #1050 的逐次整表重建） | `lib/publication/registrar.js` | `publication-view-memo.test.mjs` |
| 10 | 教学与形状提示只在「本步确实发布 `run_code`」时投递，探针失败即不投；已闩锁会话每 turn 至多探一次折叠（上游 #1045/#1046） | `lib/publication/ptc.js` | `taught-latch-scope.test.mjs` |
| 11 | `engines.dsh` 与 DSH peer 放宽到 `>=0.2.2-rc.1 <0.3.0-0`（原 `<0.2.3-0` 在宿主 0.2.3-alpha 上被整条排除，上游 #1056） | `package.json` | `engines-range.test.mjs` |
| 12 | 引文核对：常驻 section 要求引用只写原话，`todo_write` 的引号内容在会话 surface 里查不到就 block（查不到即放行，不误杀） | `lib/ptc/quote-check.js` | `quote-check.test.mjs` |
| 13 | `presets/ops-ptc.patch.yml` 由宿主现场派生，`ops-ptc.compatibility.json` 记源 sha256 与上游版本；`npm run preset:check` 报漂移（宿主不存在时跳过）。**注意：本分支已退役该预设**（`RETIRED_MODES`/`RETIRED_COMPONENTS` 均含 ops-ptc，`REGISTER_RETIRED_PRESETS = false`，`cordis.patch.yml` 无该节），文件默认不加载，派生与检查只在 opt-in 时才相关 | `lib/presets/preset-sync.js`、`scripts/sync-preset-ops-ptc.mjs`、`scripts/check-preset-drift.mjs` | `preset-drift.test.mjs`、`local-profile.test.mjs` |

### 2026-11-25 起的后续批次

上面十三项之后，11-25 到 12-02 又落了两批（第二遍全量复核、第三遍换角度复核），逐条记录在
`FORK-NOTES.md` 第三十六至九十九节。挑用户能感知的十条：

| # | 行为 | 落点 | 测试 |
| --- | --- | --- | --- |
| 14 | 交付门（本地独有组件）：失败轮末回灌一次、连续失败有上限、**被中断的轮次不花预算**；取值键（`maxRounds`/`shell`/`timeoutMs`/`minGapMs`/`tailChars`/`scripts`）保存后热改不重载插件，`enabled` 仍整行重载 | `lib/delivery-gate/*`、`lib/components/delivery-gate/index.js` | `delivery-gate.test.mjs` |
| 15 | 装载校验与发布门共用同一份收据判定：`linux-x64`/`darwin-x64` worker 不再被严格版本比较挡住，WSL 只读委派不再静默失效 | `lib/execution/runtime.js`、`lib/execution/provenance.js` | `runtime-provenance.test.mjs` |
| 16 | 普通命令失败（exit 1）不再被说成「沙盒运行时故障」，也不会把下一步引向更换沙盒 | `lib/shells/session-execution.js` | `shell-outcome-truth.test.mjs` |
| 17 | 后台作业按真实退出码记账：`exit 1` 与沙箱拒绝都记 `failed`，不再写 `completed` | `lib/shells/jobs.js` | `shell-outcome-truth.test.mjs` |
| 18 | 一次附件/发布失败不再拖垮整个 agent 创建（宿主 `agent/created` 串行派发，监听器抛错会让 agent 建不出来） | `lib/publication/ptc.js`、`lib/publication/native.js` | `publication-attach-contains.test.mjs` |
| 19 | 不可重试的 bash 运行时故障会抬掉工具遮蔽，官方工具不再被永久藏起来 | `lib/bash-ipc.js`、`lib/publication/replacements.js` | `lease-publication.test.mjs` |
| 20 | 结果缓存回收必须先 `--apply --all-hosts-stopped`（缺则 exit 2）；Windows 上清扫器按平台判定私有性，不再把每个根都判成 foreign-owner | `lib/cli/result-cache.js`、`lib/kernel/result-cache-gc.js` | `result-cache-gc-lock.test.mjs`、`cli-destructive-hints.test.mjs` |
| 21 | 重复读取同一文件、同一 revision 时给「内容未变」提示；只有能回到真实请求核对 role/callId/正文/参数，且 `lstat` 五项一致时才这么做 | `lib/projections/native/read-dedup.js` | `native-read-evidence.test.mjs` |
| 22 | 显式 provision 的 shell 版本按数字比较，装了新版不再跑旧版（`1.9.0` vs `1.10.0`） | `lib/shells/paths.js` | `shells-version-order.test.mjs` |
| 23 | 回收/清理类命令的提示语统一带停止断言，照抄也不会误删正在使用的目录 | `lib/cli/result-cache.js` | `cli-destructive-hints.test.mjs` |

### 四、验证与回滚

```console
npm run test:local                       # 同上，脚本自己找文件（无 shell glob，Windows 更稳）
bash test/local/run-all.sh               # 主跑法：74 个测试文件、76 个套件，末行 "=== overall PASS"
node --test test/local/<名字>.test.mjs   # 只跑一个文件；别写 *.test.mjs，Windows 上 glob 不展开
npm run preset:check                     # 预设相对宿主是否漂移（同步时 exit 0）
node --check lib/ptc/lesson-latch.js     # 改动过的文件逐个过一遍
```

闩锁日志的读法：`folded: true` 后紧跟 `kind: reteach` = 教学被折叠、补投一次（第二次记 `skip`）；只有
`fold` 没有 `reteach` = 折叠区间不含教学；完全没有 `fold` = provider 没被调用（先查 `DSH_OPS_LATCH_LOG`
是否被设成 `0`）。

改动前的备份按 `.bak-<日期>-<用途>` 同目录留存（`batching-guidance.js.bak-20261123-first-request`、
`ptc.js.bak-20261124-taught-session-scope`、`README.md.bak-20261124-local-ops-state` 等），回滚即把备份拷回原名。

## 可选 OPS 只读侧栏

在 dsh-TUI 中启用 `dsh-ops-local/tui` 行（旧 profile 里这一行叫 `dsh-ops/tui`）并重启，即可添加 OPS 侧栏；不抢焦点，不执行额外工具调用。没有 `tuiPanels` 的宿主仅让该可选行等待，不影响其它组件。见 [侧栏说明](docs/tui-panel.zh.md)。 聚焦后可用 `f` 筛选、`n`/`p` 本地翻页、`a` 确认跨会话提醒；只浏览有界保留元数据，不拉取结果分页。

## 文档

- [第三方预设集成接口](docs/集成接口.md) · [外部 Native 提供者](docs/外部工具提供者.md) · [作用域诊断](docs/集成诊断.md)

- [使用指南](docs/使用指南.md) · [常见问题](docs/常见问题.md) · [组件参考](docs/组件参考.md) · [配置参考](docs/配置参考.md)
- [Windows 运行时证据](docs/windows-runtime-evidence.zh.md)：载荷兼容、Low 完整性、MSYS 启动及杀软/审批排查。
- [一次调用的成本](docs/性能说明.md)：宿主地板、常驻 worker、少调用几次的收益、刻意不做的三条。
- [PTC 设计与使用](docs/native-ptc.md) · [交付门](docs/delivery-gate.zh.md) · [手动验证](docs/手动验收.md)
- [贡献指南](docs/贡献指南.md) · [路线图](docs/路线图.md) · [变更日志](docs/CHANGELOG.md) · [溯源记录](docs/PROVENANCE.md)
- [CI 排错说明](docs/ci-troubleshooting.zh.md) · [CI troubleshooting](docs/ci-troubleshooting.md)

## 生成物与门禁（维护者）

有两份文件是**生成的**：改它们等于改契约，评审时看 diff 就够了。

- `docs/tool-contracts.md`：由能力目录与 `lib/kernel/errors.js` 的错误表生成（两处的条数不在这里重述，免得写死就过期）。`npm run contracts:build` 重写，`npm run contracts:check` 只比对不写，且已随 `verify:release` 一起跑。
- `test/fixtures/golden/*.json`：12 条原生 worker 帧的归一化结果。`DSH_OPS_UPDATE_GOLDEN=1 node --test test/local/golden-surfaces.test.mjs` 重生成；归一化只抹掉 fixture 根路径、revision、requestId 与时钟，其余逐字节比较。

验全套：`node scripts/test-local.mjs`（823 条），或 `node bin/check-release.mjs`（含原生载荷、类型对账与契约文档校验）。

## Windows Bash 自检

Windows Bash 自检：`dsh-ops ladder` 分别报告映像/祖先路径完整性标签与静态 MSYS
哈希兼容性。Low 标签的可执行文件在 full-access 下仍可能产生 Low 子进程，无法修改
既有 Medium/无标签文件；不可读标签明确为 unknown。详见
[完整性检查](docs/常见问题.md#windows-bash-完整性标签)。

## 许可证

当前 `dsh-ops` 源码以 **MIT** 许可分发，见 [LICENSE](LICENSE)。`0.3.2` 之前的版本曾内置以 Apache-2.0 许可的 FastCtx 源码；该源码随后台组件一并移除，当前发行版不再包含任何 FastCtx 代码或二进制。FastCtx 的许可文本与上游声明保留在 `licenses/fastctx/`，历史归属见 [NOTICE](NOTICE)。

上游发行版随包携带 Niubash 及其 WinuxCmd、Git 等组件，各自遵循上游许可证。本分支保留该载荷，这些第三方二进制及其许可证文本随包分发（以 `licenses/`、`NOTICE` 为准），插件自身源码仍以 MIT 分发（`licenses/fastctx/` 中的 FastCtx 许可文本亦保留）。插件 MIT 许可不替代任何第三方许可；见 [NOTICE](NOTICE) 和[升级与卸载](docs/升级与卸载.md)。

## 联动！

dsh-ops和很多优质的项目互相之间有联动，如果你觉得帮到了你的话，记得给大家star哦~

### 相关dsh插件

dsh-ops与以下dsh插件存在双向之间的代码联动，同时安装并启动后有额外的联动功能

| 插件                                                         | Stars | 介绍                                                         | 联动项                             |
| ------------------------------------------------------------ | ------ | ------------------------------------------------------------ | ---------------------------------- |
| [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI)            | 6k⭐    | DSH 社区内首个被官方推荐的插件！为DSH补上了缺失的TUI，高性能低占用，界面顶级，交互流畅 | 同时开启后在dsh-tui中可显示ops侧栏 |
| [DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget) | 6k⭐    | 可以随时看余额的可爱小鲸鱼！几乎登上所有榜单的DSH必装插件之一！ | 暂时保密~                          |
| ...                                                          |        | ...                                                          | ...                                |

### 相关项目

dsh-ops与以下项目有协作关系

| 项目                                                         | Stars | 介绍                                             | 协作内容                               |
| ------------------------------------------------------------ | ------ | ------------------------------------------------ | -------------------------------------- |
| [dsh-tauri](https://github.com/dsh-tauri/deepseek-harness-desktop) | 3k   ⭐    | 稳定，安全且非常有技术品味的tauri版本dsh客户端！ | dsh-tauri内置了dsh-ops并联合调优       |
| [niubash](https://github.com/unixwin/niubash)                | 300⭐   | 比Git bash更轻量，更高性能的 Bash For Windows    | dsh-ops使用niubash的bash实现并联合调优 |
| ...                                                          |        | ...                                              | ...                                    |

## 致谢

早期版本（`0.3.2` 之前）曾内置并分发 [yc-duan](https://github.com/yc-duan) 的 Codex 插件 FastCtx，并使用其源代码提供 Rust 工具面。FastCtx 源码随后台组件一并移除，当前 `native/` 的 Rust 核心为 dsh-ops 原创的 MIT 代码；FastCtx 的许可文本与需要转载的声明仍保留在 `licenses/fastctx/` 与 [NOTICE](NOTICE) 中，作为对历史版本的归属：

> This product includes FastCtx
> (https://github.com/yc-duan/fastctx), Copyright (c) 2026 yc-duan,
> used under the Apache License 2.0.
>
> FastCtx is redistributed and/or modified here by the maintainer of
> this distribution. Any such change is that maintainer's own work
> and their sole responsibility. It is not endorsed by, not
> supported by, and not attributable to the author of FastCtx, who
> accepts no liability of any kind arising from this distribution or
> from anything built on top of it.

## 维护团队

<table>
  <tbody>
    <tr>
      <td align="center" width="150"><a href="https://github.com/T-Auto"><img src="https://github.com/T-Auto.png?size=160" width="96" height="96" alt="T-Auto"></a><br><a href="https://github.com/T-Auto"><b>T-Auto</b></a></td>
      <td align="center" width="150"><a href="https://github.com/ccch1mneyyy"><img src="https://github.com/ccch1mneyyy.png?size=160" width="96" height="96" alt="ccch1mneyyy"></a><br><a href="https://github.com/ccch1mneyyy"><b>ccch1mneyyy</b></a></td>
      <td align="center" width="150"><a href="https://github.com/Haoming9527"><img src="https://github.com/Haoming9527.png?size=160" width="96" height="96" alt="Haoming9527"></a><br><a href="https://github.com/Haoming9527"><b>Haoming9527</b></a></td>
      <td align="center" width="150"><a href="https://github.com/Thatgfsj"><img src="https://github.com/Thatgfsj.png?size=160" width="96" height="96" alt="Thatgfsj"></a><br><a href="https://github.com/Thatgfsj"><b>Thatgfsj</b></a></td>
    </tr>
  </tbody>
</table>

※ 排名不分先后

---

## 贡献者

[![Contributors](https://contrib.rocks/image?repo=T-Auto/dsh-ops)](https://github.com/T-Auto/dsh-ops)

## Star 趋势

[![Star 趋势图](https://api.star-history.com/svg?repos=T-Auto/dsh-ops&type=Date)](https://star-history.com/#T-Auto/dsh-ops&Date)
