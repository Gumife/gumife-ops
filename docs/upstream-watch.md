# 上游巡检 · 2026-12-01

> 本文件原在仓库外的 `dsh-ops-local-review/UPSTREAM-WATCH.md`；2026-12-24 原样复制进来，
> 因为那份工作区目录属于可归档产物，而 README 的借鉴关系表指着它作依据。仓库外的副本仍在，
> 后续巡检请更新**本文件**。

这份文件回答一个问题：**本地 dsh-ops 这份 fork，上游到底有几个、各自现在走到哪、我们还需要做什么。**

来源不是猜的：五个来源出自会话 `session-400c8f49-5319-4b6a-93a4-597c901ac242`（2026-11-27 那轮，用户口述「四个插件加上主上游五个」），当时逐个数过；本文件是 12-01 用 GitHub API + npmmirror 实测复核的结果。

## 五个来源

| # | 上游 | 仓库 | 本地从它拿走了什么 | 落在哪 |
|---|---|---|---|---|
| 1 | dsh-ops | T-Auto/dsh-ops | 整个 fork 的基线（0.5.4 → 0.5.7 已挑搬 5 个补丁） | FORK-NOTES 三十五/四十七/四十九节 |
| 2 | Deep PTC | lishize20040802-rgb/dsh-deep-ptc-mode | 长 sleep 拒绝（5 秒）、常驻文案进 system prompt 等 A1–A8 | FORK-NOTES 第三十六节 |
| 3 | claude-preset | killher1/dsh-claude-preset | 全局规则启发（"Turns are the cost" 一类） | 借鉴清单文档（**该目录已不在工作区**） |
| 4 | dsh-flash-presets | LarryE135/dsh-flash-presets | 交付门 `lib/delivery-gate.js`（0.3.4 那版） | FORK-NOTES 第四十八节 |
| 5 | dsh-live-compact | Tranquillitatis-Lab/dsh-live-compact | 只做横评对照，结论"不装、抄机制" | 横评文档 |

注意：1 是真上游（我们可以合它的代码）；2–5 是**借鉴对象**，只借机制、不合并代码，也不装。

## 2026-12-01 实测

| 上游 | 最近 push | npm latest | 距 11-26 的提交数 | 结论 |
|---|---|---|---|---|
| T-Auto/dsh-ops | 11-30（main `92754774`，tag v0.5.7） | 0.5.7 | 181（0.5.4→0.5.7） | 已挑搬，见下 |
| dsh-deep-ptc-mode | **11-30**（star 96） | **2.6.4**（11-30） | 12 | 有实质推进 |
| dsh-claude-preset | 11-23（star 68） | 1.0.1（11-23） | 0 | 没动 |
| dsh-flash-presets | 11-27（star 235） | **0.3.4**（11-27） | 26 | 版本没变，改动集中在其自带 fl-bash |
| dsh-live-compact | **11-30**（star 384） | latest 仍 **1.1.14**，但 1.1.15 已于 11-30T11:34Z 发布（dist-tags 未切） | 16 | 有推进，本地不装 |

## 2026-12-24 实测（GitHub API + npm registry，当日）

上一节的数字已过时近一个月，五个来源**全部**有实质变化：

| 上游 | 12-01 记录 | 12-24 实测 | 变化 |
|---|---|---|---|
| T-Auto/dsh-ops | 0.5.7 / 11-30 | **0.5.11** / 12-21 / 6536★ | 4 个版本 |
| dsh-deep-ptc-mode | 2.6.4 / 11-30 / 96★ | **3.0.1** / 12-23 / 135★ | **跨大版本 2.x→3.x** |
| dsh-claude-preset | 1.0.1 / 11-23 / 68★ | **1.0.4** / 12-15 / **226★** | 版本微增，star 三倍 |
| dsh-flash-presets | 0.3.4 / 11-27 / 235★ | **0.4.4** / 12-23 / 420★ | 10 个补丁版本 |
| dsh-live-compact | 1.1.15 | **1.2.3** / 12-23 / 520★ | 版本涨 |

**这条实测只核对了「上游现在走到哪」，没有核对「本地借鉴点是否仍与上游一致」。**
两者不是一回事：版本号变了不等于借鉴的机制变了。按可能失效的幅度排复查优先级：

1. **dsh-deep-ptc-mode 2.6.4 → 3.0.1**：跨大版本，本地借鉴的 A1–A8 最可能已重构或失效，
   复查前不应再按旧结论引用。另注意 A3「引文核对」2026-12-07 已更正为本地自研，不属借鉴。
2. **dsh-flash-presets 0.3.4 → 0.4.4**：本地 `lib/delivery-gate.js` 借的是 0.3.4 那版，
   十个补丁版本之后要重看有没有值得跟的。
3. 其余三条优先级低：dsh-ops 已另行评估至 0.5.11；claude-preset 版本仅微增；
   live-compact 本就只做横评。

### 2026-12-24 复查结果：两条借鉴点都仍然有效

拉包实读（`npm pack` 到 `.scratch/up/`），逐项对照本地实现：

| 借鉴点 | 上游 3.0.1 / 0.4.4 | 本地 | 判定 |
|---|---|---|---|
| A2 长 sleep 上限 | `MAX_PAUSE_SECONDS = 5` | 5 秒 | **一致** |
| 等待的判定范围 | `rules.mjs:13` 明写字符串/注释/参数不算 | `program-pause-guard.js` 词法遮罩 | **同构** |
| 验收节流间隔 | `MIN_GAP_MS = 15000` | `minGapMs` 默认 15000（`config.js:88`） | **一致** |
| 失败后不节流 | `:470` `prev.last?.ok !== false && …` | `components/delivery-gate/index.js:197` `!failureMoved && …` | **等价** |
| 会话数上限 | `SESSION_CAP = 200` | 200 | **一致** |

结论：`deep-ptc` 的 A2 与 `flash-presets` 的 delivery-gate 都**不需要跟**。本地不仅跟上了，
还多了 `shell` 配置项、把脚本执行器单独拆成 `lib/delivery-gate/`（1160 行 vs 上游单文件 523 行）。

**这轮排查本身踩了三次同一个坑，记在这里**：在错误的文件里搜不到，就断定“本地没有”。
① `SESSION_CAP = 200` 被我当成本地缺陷，实际上游也有，是设计；
② 在 `gate.js` 搜 `minGapMs` 无果，准备报“死配置”，实际使用在 `components/delivery-gate/index.js:197`；
③ 按行数断定本地臃肿。搜索范围本身就是结论的一部分——这是本项目第四次栽在同一处。

## 各自改了什么

### 1. dsh-ops（主上游）

0.5.4→0.5.7 共 181 提交，主题是 PTC 曝光分级与教学（本地刻意剥离那一套）、宿主兼容、工程化。**已经搬了五个**：

| 提交 | issue | 本地落点 | 记录 |
|---|---|---|---|
| adf148e8 | #1047 | `lib/adapter/dsh/root.js` | 三十五节 |
| 784a980d | #954 | `lib/publication/presentation.js` | 四十七节 |
| dc3e7725 | #962 | `lib/consumer/mount.js` | 四十七节 |
| f0843dce | #701 | `lib/adapter/dsh/host-floor.js` | 四十七节 |
| 23e03971 | #997 | `lib/publication/ptc.js` | 四十九节（12-01） |
| ccae6f99 | #1076 | `lib/client.js` | 四十九节（12-01） |

> 上面是六个提交、五个功能项：#1047 算宿主兼容，不计入插件功能。

明确不搬（理由见四十七节）：#976 面板折叠、#987/#988 disclosure 分层、#1059 DSH 0.2.3 适配、#750 Windows 伴侣检测、#1031 Entra SID 夹具。

### 2. Deep PTC 2.6.0 → 2.6.4（12 个提交，全部 11-27～11-30）

- **2.6.0**（2a187fa）：brief 源分页与 skill 缓存一致性
- **2.6.2**（4c7987d）：深睡行只保留阶段
- **2.6.3**（5cd14b2）：设置页拆成基础/skill/卡片三个模块；提问批次发出前不显示"本次任务"；"需要调整"的备注原文透传
- **2.6.4**（82a5379）：提示音裁剪不再覆盖其他条目；**深睡开关改成即时生效（设置层常装、用时读值，不重启）**；**removeTree 不再跟随 Windows junction，单文件直接删、链接只删链接**

### 3. dsh-flash-presets（0.3.4 未变，26 个提交）

全部围绕它自带的 `fl-bash`：把 fl-bash 与 flash-sh.exe 打进包（f6a5b75）、0.1.9 合入（148ff94）、待命进程取用后 resume stdout/stderr 修大输出卡死 124（ce617d2 / #53）、组合包里 fl-bash 默认开启（d69f629 / #55）、#45 plan-mode off 释放 native plan、0.3.4 发版前审计。**交付门那部分没有改动**。

### 4. dsh-live-compact 1.1.15（16 个提交）

- 与 Billion Context 分工：`SPINE_STAND_DOWN=1` 时继续返回宿主官方摘要；两者同开时 Billion 负责新压缩、Live 只读恢复既有卡片
- 两个引擎热重载共享工具结果裁剪保护，最后一个退出时还原宿主原方法
- Desktop 从内置 DSH 目录读 ESM provider catalog（支持通配导出），profile 缺宿主包时回落（#77）
- 输出触顶且已安排续跑时保留原始上下文，续跑结束再做轮末小切
- 决策日志独立保留最近 1 MiB；新增只读 `status`、`report --redact`、`search`
- 兼容门禁补 Cordis 4.2 alpha / rc.12

### 5. claude-preset

11-23 之后零提交，无需处理。

## 需要做的（按优先级）

| 判定 | 事项 | 依据 | 落点 |
|---|---|---|---|
| 已验 · 不是缺陷 | 递归删除会不会跟随 junction | 2026-12-01 实测 Node 26.13.0：`rmSync` 不跟随（见验证记录 A） | `lib/bash-ipc.js:362`、`lib/bash-ipc.js:729-762`、`lib/cli/cache-reclaim.js:353`、`lib/cli/niubash-payload.js:240/248` |
| 已验 · 不需重启 | `delivery-gate` 的 enabled 开关改完是否要重启 | 设置页保存走宿主 `form.mutate`，宿主重载该行、apply 重跑（见验证记录 B） | `lib/index.js:104` + `lib/settings/merged.js:160` |
| 不做 | flash-presets 的 fl-bash 改动（待命池、大输出 resume） | 那是它自己的 bash 实现；本地 `ops_bash` 独立，不共享代码 | — |
| 不做 | flash-presets 交付门更新 | 0.3.4 版本未变，本地搬的就是这版 | — |
| 不做 | live-compact 1.1.15 的全部内容 | 本地不装它；其压缩分工与 billion-context 内部策略无关 | — |
| 不做 | deep-ptc 提示音裁剪 / 深睡 UI / skill 可见性开关 | 本地没有对应功能面 | — |

## 下次复查怎么走

1. 仓库状态（curl 需要 `--ssl-no-revoke`，这台机器的 schannel 吊销检查会失败）：
   `curl -s --ssl-no-revoke https://api.github.com/repos/<owner>/<repo>` 看 `pushed_at`/`stargazers_count`
2. 区间提交：
   `curl -s --ssl-no-revoke "https://api.github.com/repos/<owner>/<repo>/commits?since=<上次巡检日>T00:00:00Z&per_page=100"`
3. npm 版本与发布日：`curl -s https://registry.npmmirror.com/<pkg>` 读 `dist-tags.latest` 与 `time`
4. 变更说明优先读各仓库的 `CHANGELOG.md` / `docs/CHANGELOG.md`（flash-presets 的 changelog 不在根目录，根路径 404）

> 环境坑：`github.com` 在本机 hosts 里解析到 127.0.0.1，`git fetch` 必须写成 `https://github.com:443/<owner>/<repo>.git`；全局配置会把 https 改写成 ssh，而 ssh 22 端口被拒。
## 验证记录（2026-12-01）

### A. Windows junction 与递归删除：安全

实测环境 Node v26.13.0，脚本在 `.scratch/junction-test*.mjs`（已清理），junction 用 `mklink /J` 造（`fs.symlinkSync` 在本机报 EPERM，没有开发者模式）。

| 用例 | 结果 |
|---|---|
| `rmSync(parent, {recursive:true})`，parent 里含 junction | 通过；junction 消失，**链接指向的真实目录与其中文件完好** |
| `rmSync(junctionPath, {recursive:true})`（直接删链接本身） | 通过；真实目录完好 |
| `cpSync(src, dst, {recursive:true})`，src 里含 junction | **junction 被解引用成真目录、内容被复制进去** |
| `cpSync`，junction 指向自己的祖先（自环） | 返回成功，未无限递归，只落一层副本 |

结论：**删除侧没有 deep-ptc 那个坑**（Node 的 `rm` 把 junction 当链接 unlink，不进去）；真正的坑在**复制侧**，`fs.cpSync` 在 Windows 上会把 junction 当目录展开复制。本地全仓只有一处 `cpSync`：`lib/bash-ipc.js:734`，它前面 20 行就是 `if (!plainTree(root)) throw Error('Bash IPC refuses symlink/junction payload trees')`，`plainTree`（`lib/bash-ipc-lifecycle.js:47-64`）逐层 `lstat` 拒绝任何 symlink/junction。`reclaimBashGenerations` 另有 `assertNoLinks(root)`（`lib/bash-ipc.js:363`）。所以这条已经是防住的，不需要照 deep-ptc 改。

顺带：`lib/cli/cache-reclaim.js` 的删除只对 `decision === 'reclaimable'` 生效，而 `plainTree` 不过的条目一律标 `unverified` 不动（`lib/cli/cache-reclaim.js:135-141`、`:382`）。`audit-tmp`（`:172`）与 prepared-cache 的 `exec-tree`（`:214`）确实是直接标 reclaimable，但它们删的是单文件与自建缓存目录，加上删除侧本身不跟随链接，没有暴露面。

### B. 设置开关要不要重启：不需要

- 设置页保存走宿主文档契约：`lib/client.js:315-333` 的 `form.mutate(operations, revision)`，接受后显示 `saved`。
- `saved` 的文案本身就是「The host reloaded this row.」（`lib/client.js:128`；中文「已保存，宿主已重新加载此行」，`:214`）。
- 客户端为此专门写了防脏写逻辑：`lib/client.js:280-289` 注释「a Host reload while the page is dirty (another surface saved, the row was re-applied) must not turn an untouched field into a write」，并监听 `form.state.revision` 变化（`:300-306`）。行被重载才会让 revision 变。

即：改 `delivery-gate.enabled` → 保存 → 宿主重载该行 → `apply` 重跑 → `lib/index.js:104` 重新 mount 或不再 mount。**不需要重启宿主**；反之，直接改 profile 里的 YAML 才需要（那是文件级改动，得由 HMR 或重启拾取）。

证据强度：代码路径 + 上游同款文案一致，属契约层结论；没有在 UI 上真点一次开关做端到端复现。


## 2026-12-01 13:00 复核（当天第二次）

| 上游 | HEAD | npm latest | 距上次巡检 |
|---|---|---|---|
| T-Auto/dsh-ops | 9275477（11-30，未动） | 0.5.7 | 无新提交；六个补丁已全部落地（今天提交 96545fbb/15741786/699c7177/b0ef8cef 里） |
| dsh-deep-ptc-mode | cda6886（11-30 13:14Z） | 2.6.4 | 主分支只多了 2.6.4 的合并提交 |
| dsh-flash-presets | 40052db（11-27） | 0.3.4 | 无新提交 |
| dsh-live-compact | 4c27174（11-30） | 1.1.14（1.1.15 有包但 dist-tags 未切） | 无新提交 |
| dsh-claude-preset | 5b7a11f（11-23） | 1.0.1 | 0 提交，没动 |

### 可搬项逐条判定（都落到本地代码上验过，不是照抄结论）

1. **deep-ptc 2.6.4「removeTree 不跟随 Windows junction」→ 本地不适用（已有同类守卫）**
   `lib/bash-ipc-lifecycle.js:16-36` 用 lstat 逐段检查，遇到符号链接/junction 直接
   `throw Error('Bash IPC refuses a symlink/junction cache or payload path')`；
   `lib/bash-ipc.js:733` 复制 payload 前同样拒绝 symlink/junction 树；
   `lib/cli/cache-reclaim.js:82/187/329` 遍历时跳过链接。其余删除走
   `fs.rmSync(..., {recursive:true})`，Node 自身对重解析点是"只删链接"。
   实测受阻：本机 `New-Item -ItemType Junction` 报「拒绝访问」（%TEMP% 与工作区都试过），
   所以这条只能按代码判风险，没能造出 junction 复现。

2. **deep-ptc 2.6.4「深睡开关即时生效（常装、用时读值）」→ 本地确实做不到**
   `lib/index.js:35` 每次 apply 只解析一次 `resolveMergedConfig(rawConfig)`，各行在
   apply 期读自己的 config（如 `:103-104` 把 `config['download-guard'].config`、
   `config['delivery-gate'].config` 直接传进 mount）。**改任何开关都要重启宿主**。
   这是唯一一条真有价值、也真有成本的借鉴项。

3. **deep-ptc #57「skill 目录每步重发」→ 本地不适用**
   `lib/prompt-injection/index.js:53` 只在挂载时调一次 `prompt.section({...})` 注册，
   不像上游那样每步重新发布目录。

4. **flash-presets #53「待命进程取用后没 resume stdout/stderr，大输出卡到 124」→ 本地不适用**
   本地没有待命池（`grep standby|keepalive` 零命中），bash 走常驻 IPC。
   实测：`node -e "process.stdout.write('x'.repeat(4*1024*1024))" | wc -c` 经 ops_bash
   一次返回 4194304、exit 0、未截断。

5. **live-compact 1.1.15**：已发但 dist-tags 仍指向 1.1.14；上游自己的提交说明把 1.1.15 的
   公开基准限定在 GLM-5.3 Flash，并"recommend 1.1.14 for default installs"。本地不装。

6. **flash-presets「旧行 config.enabled:false 迁移时 warn 点名」**：本地 `lib/config-updates.js`
   没有对应概念（grep enabled 零命中），无迁移提示可补。
## 2026-12-04 巡检（第三次）

方法同「下次复查怎么走」：`git ls-remote https://github.com:443/<repo>.git HEAD` 取 HEAD（不耗 API），
`registry.npmmirror.com/<pkg>` 取 npm 版本与发布时间，GitHub API 取 12-01 起的提交与未关 issue
（`since=2026-12-01T00:00:00Z`）。配额 60/小时，本轮用 26 次。

| # | 上游 | 12-01 HEAD → 现在 | npm | 12-01 以来 | 未关 issue |
|---|---|---|---|---|---|
| 1 | T-Auto/dsh-ops | `9275477` → **`1caf4df2`**（12-03 09:07） | 0.5.7（11-27，未变） | **17 提交** | 18（新列 30 条内；含 PR 共 70） |
| 2 | lishize20040802-rgb/dsh-deep-ptc-mode | `cda6886` → **`e5aa626e`**（12-03 20:13） | **2.7.3**（12-03 20:17） | **31 提交**（2.6.5→2.7.3） | 2 |
| 3 | killher1/dsh-claude-preset | `5b7a11f` → **`f2697918`**（12-03 06:08） | 1.0.1（11-23）；仓库已发 v1.0.2，npm 未同步 | 1 提交 | 0 |
| 4 | LarryE135/dsh-flash-presets | `40052db` → **`65d02376`**（12-04 02:10） | 0.3.4（11-27）；仓库已发 0.3.5 | **43 提交** | 1（#72） |
| 5 | Tranquillitatis-Lab/dsh-live-compact | `4c27174`（未动） | 1.1.14 | 0 | 24 |

### 各自改了什么 · 本地要不要动

1. **dsh-ops 17 条**：主体是 ops-ptc 预设与 JSON 工具目录（#1106 合入、目录工具按策略命名、preset 迁移丢的覆盖补回、给 ops-ptc 会话挂 scope diagnosis、JSON 目录信任边界收紧）——**本地剥离了 ops-ptc 预设，整条线不可搬**。另有三条删死代码值得对照：`7312f9e8`（presets 不再 re-export 未使用的 shell official names）、`01480521`（删 settings 里不可达的 mixed disclosure tier）、`279ac82c`（删 execution 死的 discovery worker bridge）。
2. **deep-ptc 31 条**：2.6.5→2.7.3，主体是它自己的结构重构（client 拆侧栏/设置/i18n）+ 契约守卫。单条值得看：`ff1c71c5`「Ride out transient Windows locks when stores rename files」。它的 issue #70（`runtime-context` 每步重发完整快照占 17%–44%）、#69（task_brief 卡片不渲染致整轮挂起）是它自己的做法，本地没有对应面。
3. **claude-preset**：1 个提交修 #1/#2/#7 并发布 v1.0.2。本地只借全局规则启发，无代码依赖，不用跟。
4. **flash-presets 43 条**：全部在自带 fl-bash（进 DSH 沙箱 `ctx.sandbox.confine`、只读命令跳过审批、git 子命令记忆白名单、0.3.5 打包 fl-bash 1.0.2）。**交付门 `lib/delivery-gate.js` 零改动**，本地无可搬项；唯一可对照的是它用 `ctx.sandbox.confine` 包执行这条路，看本地 `ops_bash` 的 policy 是否已等价。
5. **live-compact**：11-30 后零提交，本地不装。

### 仍未跟进（不是本轮的活）

- **#1108 本地已处置（`56d62942` + `577c26f1`，2026-12-04）**：未加载的 API 不再常驻注册，宿主不会在每次请求里为它求值 `when`；`ops_load_sdk({ tools: [...], unload: true })` 把 schema 交回（回执 `costChars: 0`），加载与交回各写一行台账（`ptc:load` / `ptc:unload`）。本插件控制不到的部分：两个方向都会改变宿主看到的工具列表，供应商侧前缀缓存如何反应由宿主决定。真机证据见 `STATUS.md` 的「方案三补丁真机验证」。
- **#1102 / #1101 / #1085 本地已处置（2026-12-04）**：被遮蔽的 `read`/`glob`/`grep` 在系统提示词里留下的 `tool:<name>` 段落会误导模型（首个新会话必有一轮撞 `unknown tool "read"`），本地新增 `system-prompt/assemble` 瀑布把它们退休，并在原位换成一条指名可执行 replacement 的注记；注记同时覆盖宿主有意保留的 write/edit「先 Read」句（#1101）与只看图片的 `read_image`（#1085）。与上游不同，这里不按 PTC 呈现层判定（上游 `if (stopped || !ptc) return` 会让 native 预设永远进不去，正是 #1102 的成因），而是问这一回合的工具集：影子已注册、且该名字在本回合不可执行才算隐藏。
- 仍未跟进：`#1084`（DSH 0.2.3-alpha.3 工具接口重构）。`#1104`/`#1050` 已于 `5b790789` 本地处置（一 tick 一遍，见 FORK-NOTES 第一百零五节），上游仍是同形态、PR #1107 未合。
## 2026-12-04 11:20 复核（只查四个借鉴对象，主上游不含）

用户点名「借鉴对象」，范围收窄为 deep-ptc-mode / claude-preset / flash-presets / live-compact。

| 项目 | HEAD | npm | 12-01 后提交 | 未关闭 |
|---|---|---|---|---|
| lishize20040802-rgb/dsh-deep-ptc-mode | `e5aa626e`（12-03） | **2.7.3**（12-03 20:17） | 31 | 2 issue |
| killher1/dsh-claude-preset | `f2697918`（12-03，v1.0.2） | 1.0.1（11-23） | 1 | 2 PR |
| LarryE135/dsh-flash-presets | `65d02376`（**12-04 03:09**） | 0.3.4（11-27） | 12 | PR #74 + issue #72 |
| Tranquillitatis-Lab/dsh-live-compact | 未变 | 1.1.14（11-26） | 0 | 25（24 issue + PR #79） |

- **flash 当日二次推送**：`ac15a4a8`「fl-bash 审批：base64/tr/fold/nl 带 -o/--output 不算只读（#72 防御性加固）」，经 PR #73 合入。原判定把写盘命令当只读放行，是安全洞。**本地不适用**：`grep -rn 'classifyCommand|readOnlyCommand|isReadOnly' lib/ bin/` 零命中，交付门只跑 verify 脚本、不做命令审批分类。另有 PR #74「只读判定的通配目录扫描不再阻塞」（0.3.5 前性能修复）未合。
- **claude-preset npm 落后仓库**：仓库 `f2697918` 已发 v1.0.2（`fix: resolve issues #1, #2, #7`），npm latest 仍 1.0.1（11-23）。装 npm 版拿不到这三个修复；本地只借预设形态，不跟。
- **deep-ptc #70 与本地 #1108 同病**：`runtime-context` 每次重发完整快照占 17%–44% 上下文；本地是已加载 API 声明整段写进系统提示词、每次 `ops_load_sdk` 让前缀失效。两边上游都没修。另 #69 task_brief 卡片不渲染但等待已登记 → 整轮永久挂起，2.7.1 仍可复现。
- **live-compact**：11-30 后零提交，PR #79「1.1.16 candidate」未合，npm 1.1.14 未变。本地不装，只横评。

## 2026-12-05 复核（按 README「二、上游与借鉴对象」的五个来源）

数据来源：GitHub REST（repo/commits/pulls，未认证）+ 各仓库 `commits/main.atom`（不受 API 配额影响）。本地基线仍是 `0.5.4-local.5`。

| # | 上游 | 最新 | 自 12-01 起提交 | open | 结论 |
|---|---|---|---|---|---|
| 1 | T-Auto/dsh-ops | main `1caf4df2`（12-03，tag v0.5.7） | 17 | 48 issue + 24 PR | 本地落后 211 提交；本轮全是 ops-ptc 的 directory 工具、文档对齐与删死代码，与本地已处置的三条（#1104/#1107/#1108）不重叠 |
| 2 | Deep PTC | `e5aa626e`（12-03，2.7.3） | 31 | 2 issue + 0 PR | 2.7.0 结构重构无功能变更；2.7.1/2.7.2/2.7.3 是通知、回执、侧栏余额。本地已借 A1–A8，不合并 |
| 3 | claude-preset | `f2697918`（12-03，v1.0.2） | 1 | 0 issue + 2 PR | 只修了 issue #1/#2/#7 并发版 |
| 4 | dsh-flash-presets | `57ee08a0`（12-04） | 63 | 0 issue + 1 PR | 全部围绕自带 fl-bash（沙箱路线补问、审批卡中英文案、宿主 owner 鉴权、发版 CI 闸门）；**交付门那段自 0.3.4 起没动** |
| 5 | dsh-live-compact | 11-30 | 0 | 25 issue + 1 PR | 12-01 之后没动；结论仍是「不装、抄机制」 |

补充：`#1107`（perf(publication) 合 #1104）截至 12-05 仍是 open、未合并；本地已用自己的 change-batch 方案处置。

## 2026-12-06 — DSH 宿主升级线侦察
- npm 上 DSH 最新是 **0.2.3-alpha.4**（没有 0.3 线）；本机装的是 0.2.2-rc.5。
- 0.2.3 依赖 `@deepseek-ai/cordis ~4.2.0-alpha.3`（本机 4.1.0）。上游 dsh-ops 的 4e407ac3 记录 0.2.3-alpha.2 的四处差异：Cordis 4.2 用 `Symbol.for("cordis.root")`（保留 4.1 属性回退）；PTC REPL 必须用 `inspect(...)` 而不是顶层 `return`；输出选择改由 provider 的 `executionInstructions` 决定；工作目录适配用注入的 `workingDirectory` 服务。
- 本 fork 现状：`package.json` 的 `engines.dsh`/`peerDependencies` 是 `>=0.2.2-rc.1 <0.3.0-0`，所以 0.2.3-alpha 不会被版本闸拒绝；`lib/adapter/dsh/root.js` 的 `rootOf(ctx)` 已同时兼容 `ctx.root` 与 cordis 4.2 的 root symbol。
- 未验证项：PTC 顶层 `return` 与 `inspect(...)` 的差异、`executionInstructions`、`workingDirectory` 服务。升级到 0.2.3 前需要在一个隔离 profile 里做冒烟（装载 + 一个 PTC 回合）。
## 2026-12-07 实测（上一轮 2026-12-04）

| # | 上游 | 最近 push | 最新版本 | 12-01 时的版本 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | T-Auto/dsh-ops | 11-30（tag v0.5.7） | 0.5.7 | 0.5.7 | 未变；本地已挑搬 6 个补丁 |
| 2 | dsh-deep-ptc-mode | 12-06 | **v2.7.8**（star 115） | 2.6.4 | 39 个提交，全部是卡片/任务/侧栏/TUI |
| 3 | dsh-claude-preset | 12-03 | **v1.0.2**（star 111） | 1.0.1 | 1 个提交：`fix: resolve issues #1, #2, #7` |
| 4 | dsh-flash-presets | 12-07 | **v0.3.5**（star 287） | 0.3.4 | 93 个提交，见下（**交付门有实质变化**） |
| 5 | dsh-live-compact | 12-06 | **v1.1.16**（star 406） | 1.1.15（已撤回） | 4 个提交；本地不装 |

### 需要跟进的（按优先级）

**P1 · dsh-flash-presets 交付门 0.3.4 → 0.3.5**：`lib/delivery-gate.js` 从 283 行 / 11,834 B 涨到 435 行 / 18,723 B，新增 136 行里有七处是我们在本地也踩过的同类坑：

1. Windows PATH 里找**非 System32 的真实 bash**（避免命中没有发行版的 WSL `System32\bash.exe` 桩）
2. 只 kill bash 杀不掉孙进程 → detached 起独立进程组，超时/取消时 `kill(-pid)`；Windows 上子进程存活时走 `taskkill /T /F`
3. Windows 绝不在 exit 后 200ms 对已死亡 PID 调 taskkill（PID 复用误杀），杀树只在子进程仍存活时做
4. 解释器不存在时按候选回落（`pwsh` → `powershell.exe`），都没有则跳过而不是判失败
5. 子代理会话不跑交付门
6. 在 `await resolveCwd` **之前**抢占 inflight 锁，堵住异步窗口里的并发双跑
7. 新回合（turn 变化）清零上一回合回灌计数；节流只在「上次通过/跳过」时生效，上次失败必须立刻复验

第 2、3 条与我们 F13/F14 里查过的 Windows 进程树/句柄问题同源；第 6、7 条是状态机漏洞。结论：**值得逐条对比本地 `lib/delivery-gate/` 现状**，不是整份替换（我们的 `gate.js` 已经本地化，含 digest/验收笔记等改动）。

**P0 安全（无影响，但要知道）**：flash-presets 0.3.4 随包的 `flash-sh.exe`（fl-bash 0.1.9）存在 `${!x}` 间接展开命令执行漏洞，0.3.5 换成 fl-bash 1.0.2。本地 `ops_bash` 用 Git Bash，不经过 fl-bash，未受影响；只要不装 flash-presets 就没有暴露面。

### 只需记录、不需动代码的

- **dsh-deep-ptc-mode 2.6.4 → 2.7.8**：主线上全是卡片结算、任务卡、侧栏、TUI 瘦身（2.7.8 删掉 TUI 的深度创造与虚拟 DSH）。我们借的 A1–A8 机制（长 sleep 拒绝、常驻文案、引文核对、preset 派生、视图缓存）没被推翻。两条值得读、但不是移植对象：`Ride out transient Windows locks when stores rename files`（Windows 瞬时锁重试）、`skip identical card writes`（同内容不重写）。
- **dsh-claude-preset v1.0.2**：修 issue #1/#2/#7，单提交；我们只借了全局规则措辞，不涉及。
- **dsh-live-compact v1.1.16**：1.1.15 因兼容 Billion Context 导致墙钟 +32.7% 被撤回推荐，1.1.16 从 1.1.14 重做；本地不装，无需处理。

### 复跑命令

```bash
for r in T-Auto/dsh-ops lishize20040802-rgb/dsh-deep-ptc-mode killher1/dsh-claude-preset \
         LarryE135/dsh-flash-presets Tranquillitatis-Lab/dsh-live-compact; do
  curl -s "https://api.github.com/repos/$r" | grep -E '"(pushed_at|stargazers_count)"'
  curl -s "https://api.github.com/repos/$r/releases?per_page=2" | grep -E '"(tag_name|published_at)"'
done
```

数据取自 GitHub API 与 registry.npmjs.org（2026-12-07 16:35–16:37，Asia/Shanghai）。

---

## 2026-12-07 22:00 复查（第三次）

取数方式：`curl -s --ssl-no-revoke https://api.github.com/...` 全部可用（`raw.githubusercontent.com` 仍被 reset，别用）；npm 版本走 `registry.npmmirror.com`。

| 上游 | pushed_at | npm latest | 与上一轮（12-07 16:35）比 |
|---|---|---|---|
| T-Auto/dsh-ops | 2026-12-05T04:34 | 0.5.7（11-27 发） | 仓库自 11-27 起有 **30 个提交**，全部落在 11-27～12-03，发版之后未再发版 |
| dsh-deep-ptc-mode | 2026-12-06T08:41 | 2.7.8 | 就是 12-06 那版，没动 |
| dsh-claude-preset | **2026-12-07T12:03** | **1.0.3**（12-07 20:11 发布） | **今天新的**，v1.0.2 → v1.0.3 |
| dsh-flash-presets | 2026-12-07T05:45 | 0.3.5 | 版本未变（0.3.5 已于今天比对过交付门七处） |
| dsh-live-compact | 2026-12-06T11:03 | 1.1.16 | 1.1.16 已记录，本地不装 |

### 今天唯一的新东西：claude-preset v1.0.3（9878fcdb）

两件事：

1. **`disabled: !!js` 自动探测 `@deepseek-ai/dsh-tool-office`（DSH 0.2.2-rc.5 起）与 `@deepseek-ai/dsh-tool-document`（0.2.3 起）**，修的 issue #10：这两个工具包在 0.2.2-rc.1 上不存在，硬写插件名会让整行挂不上。
2. 统一的 compaction 模式开关（`claude`/`weave`/`basic`/`off`），可为 billion-context 完全关掉。**本地不装它，无动作。**

第 1 条对我们的意义：本地 `presets/ops-ptc.patch.yml:146-147` 确实硬写着 `@deepseek-ai/dsh-tool-office`，而它在 profile 的 node_modules 里解析不到（`MODULE_NOT_FOUND`；这台机器根本没有 `@deepseek-ai/dsh-web-app` 包，宿主整棵树在 `app.asar` 内）。**但这不是缺陷**：该片段是从宿主自己的 `presets/ptc.patch.yml` 派生来的，宿主自己就有这一行，行里那个包由 app.asar 内的树提供。真正的风险只出现在「片段比宿主活得久」（宿主降级到 0.2.2-rc.1 那种），而本地预设已退役、不注册。写进 `docs/presets.md` 的「重新启用前」那段即可，不补 `!!js` 探测。

### dsh-ops 那 30 个提交里值得看的三个（11-27～12-03）

| 提交 | 内容 | 对本地 |
|---|---|---|
| 279ac82c | 删 `src/execution/jobs.ts` 里的 `invokeDiscovery` / `invokeDiscoveryTrusted`（39 行死桥） | **不适用**：本地树里 `invokeDiscovery` 零命中，本来就没这段 |
| 01480521 | 删设置页的 `mixed` 披露档（`DISCLOSURE_SECTIONS` 只有 `ptc` 一行，档位永远自相一致，`mixed` 不可达） | **不适用**：本地 `disclosureMixed` 零命中；本地的 `mixed` 是**执行器引擎**那一个（`ExecutorEngine = 'niubash' \| 'git' \| 'mixed'`，`lib/client/row-schema.js:200-209`），页面真的会渲染它（`lib/client/row-form.js:103` 的 `executorMixed` 提示），可达，不能删 |
| 7312f9e8 | `presets/defaults` 不再转出 `SHELL_OFFICIAL_NAMES`（没人从那里拿） | **适用，本地还留着**：`lib/presets/defaults.js:4` 与 `lib/presets/defaults.d.ts:11` 仍转出它；全仓真正用它的是 `lib/consumer/replacements.js:3`，直接从 `capabilities/profiles.js` 取。另 `lib/modes/plan.js:2` 的 `export *` 会把这个死名字继续外扩 |

其余 12-03 的提交（约 19 个）集中在 ops-ptc 的 JSON 目录面、`ptc` 测试与 guidance，**本地刻意不做 ops-ptc**，不搬。

结论：本轮只有一处可搬，且是删一行死转出（`SHELL_OFFICIAL_NAMES`），不涉及行为。

---

## 2026-12-09 00:30 复查（第四次）

取数：`curl -s https://api.github.com/repos/<owner>/<repo>` 与 `/releases?per_page=2` 全部 200；npm 版本走 `registry.npmmirror.com`（`npm view` 必须把 `npm_config_cache` 指到工作区，否则 `C:\Users\...\npm-cache` 报 EPERM）。

| 上游 | pushed_at | npm latest | 与 12-07 22:00 比 | 结论 |
| --- | --- | --- | --- | --- |
| T-Auto/dsh-ops | 2026-12-05T04:34 | 0.5.7（tag v0.5.7，11-26） | 未变（12-05 之后没再 push） | 无动作 |
| lishize20040802-rgb/dsh-deep-ptc-mode | 2026-12-07T19:09 | **2.8.1**（v2.8.1 tag 同刻） | 2.7.8 → **2.8.1** | 卡片/深睡收紧，借用点未受影响，见下 |
| killher1/dsh-claude-preset | 2026-12-07T12:03 | **1.0.3**（无 GitHub release） | 1.0.2 → 1.0.3（11 月那次比对已看过 README 层面） | 本次逐文件 diff 过，无动作 |
| LarryE135/dsh-flash-presets | 2026-12-08T08:14 | 0.3.5（tag v0.3.5，12-05） | 版本未变 | 0.3.5 之后 23 个提交，`lib/delivery-gate.js` 零改动 → 无动作 |
| Tranquillitatis-Lab/dsh-live-compact | 2026-12-08T09:10 | **1.1.17**（v1.1.17 tag 12-08） | 1.1.16 → 1.1.17 | 本地不装，只记录 |

### 1. deep-ptc 2.7.8 → 2.8.1：本地借用的四点都没变

实际解包 `dsh-deep-ptc-mode@2.8.1`（720,821 B）核对：

- `package/lib/sleep-lint.mjs:5` 仍是 `export const MAX_PAUSE_SECONDS = 5;` —— 我们借的「长 sleep 拒绝 5 秒」不变。
- 2.7.9 / 2.8.0 / 2.8.1 三个版本的主题全在它自己的卡片与深睡体系：未互动卡片的等待语义（只认用户消息或卡片操作、非用户消息开启的新回合被挂起）、卡片命令必须带来源 surface、卡片回答记 via、深睡规则从「整段替换」改成「只追加一行」、门禁覆盖 pwsh/apply_patch/workflow。这些本地一处都没借。
- 2.7.9 的「分句/覆盖修复」（点号只在句末拆、冒号不再拆盘符、覆盖要求逐字符引用）在 `lib/quote-*.mjs` 一侧；本地的 `lib/ptc/quote-check.js` 已按上一轮结论认定为**自研**，不存在跟着它改的问题。

### 2. claude-preset 1.0.2 → 1.0.3：逐文件 diff，只动了压缩与探测

`npm pack` 两版解包后 `diff -rq`：只有 `README.md`、`compaction.js`、`cordis.patch.yml`、`package.json` 不同。

- 1.0.3 新增统一的压缩模式开关（`claude`/`weave`/`basic`/`off`，走 `settings.yaml` 的 `claude-code-preset.compaction`），目的是与 `dsh-compaction-weave` / `billion-context` 共存或让位。
- `cordis.patch.yml` 侧把 `@deepseek-ai/dsh-tool-office` / `dsh-tool-document` 改成自动探测（同一件事在 12-07 22:00 已记过 issue #10）。
- 我们借的只有全局规则措辞（「Turns are the cost」一类），文件没变 → 不需要复核。

### 3. flash-presets 0.3.5 之后的 23 个提交：交付门没动

按提交时间列全（`since=2026-12-05T03:00Z`）：全部落在 `plan-mode-ui`（浮层坐标系、assess/inquiry 档、面板锚点、默认关+auto）、`fl-bash`（0.1.9→1.0.3、流式超时标记、spill FIFO 淘汰、stderrSpillPath、workdir 处理）、`core`（`readService` 守卫）、工程化（OIDC provenance、模块拆分、CI 增 sandbox 测试）。没有一个提交触碰 `lib/delivery-gate.js` —— 我们搬过的那七处仍是 0.3.5 的形状。

### 4. 两个「看着相关、核过不需要搬」的

- **`readService` 守卫（d3550ee5）**：它解决的是「真实 Cordis Proxy 在未声明 inject 时读 `ctx.webServer` / `ctx.connection` 会抛错」。本地逐个核过全部服务读取点（`grep` 直接属性读，共 6 处）：`lib/legacy/host.js:52/98/99/139`、`lib/official-tool-hiding.js:224`、`lib/settings/runtime-host.js:28`、`lib/components/delivery-gate/index.js:66` —— **全部在 `inject([...], ctx => …)` 回调内**（`root.inject(['tools','systemPrompt'], …)` 在 `lib/official-tool-hiding.js:29`、`root.inject(['typert','subprocess'], …)` 在 `runtime-host.js:26`），没有一处裸读宿主全局服务。结论：不需要 `readService`，但这条经验值得记——凡是要读宿主服务，先 inject 再读。
- **投影改走 `snapshot()`（a0dd9a4c）**：对应我们 F185（重水合只认 `surface.nodes`）。它是把投影的来源从「直接读节点树」换成宿主给的 `snapshot()`；本地 `lib/ptc/*` 的投影由我们自己维护，没有引用宿主节点树快照，因此不受影响。

### 结论

本轮**零移植**：五个来源里 dsh-ops / flash-presets 版本未变，deep-ptc 与 claude-preset 的新版本都没碰我们借用的部分，live-compact 不装。下次巡检只需要看 `lib/delivery-gate.js`（flash-presets）与 `sleep-lint.mjs` / `rules.mjs`（deep-ptc）两处是否变。
## 2026-12-09 09:45 复查（第五次）

上一次（第四次）是 12-09 00:30。这次用 `api.github.com` 与 `npm view` 取数（两者都通：api 返回 200，npm 返回 dist-tags），
`codeload` 那条路本轮第一次试用了错误路径返回 404，不影响结论。

| 上游 | 现状 | 与第四次比 | 动作 |
| --- | --- | --- | --- |
| T-Auto/dsh-ops | npm `latest` 仍 0.5.7；repo `pushed_at` 2026-12-05T04:34Z | 未变 | 不动 |
| lishize20040802-rgb/dsh-deep-ptc-mode | 最新 Release v2.8.1（12-07T19:09Z），HEAD 提交 00ec2324 | 未变 | 不动 |
| killher1/dsh-claude-preset | 1.0.3（该仓库没有 GitHub Release，只有 tag/提交），12-07T12:03Z | 未变 | 不动 |
| LarryE135/dsh-flash-presets | Release v0.3.5；HEAD 提交 bd8eee07（12-08T08:14Z） | 未变 | 不动 |
| Tranquillitatis-Lab/dsh-live-compact | v1.1.17（12-08T03:33Z） | 未变 | 不装 |

### 两处「下次只需要看」的文件，这次把基线钉成 blob sha

| 文件 | blob sha | 大小 | 与上次结论 |
| --- | --- | --- | --- |
| flash-presets `lib/delivery-gate.js` | `8f8e303b255cee39976b9c563ca86eaf07221e11` | 20,927 B | tag v0.3.5 与 main 同 blob，最后一次改动 12-02（`037b8d3c`）→ 我们搬的七处仍是那版形状 |
| deep-ptc `lib/sleep-lint.mjs` | `dd22b1c273de96c52af8806e56a64cca1fe160cc` | 18,623 B | 内容里 `MAX_PAUSE_SECONDS = 5` 未变 |
| deep-ptc `lib/rules.mjs` | `f8651b278eee918dabdc772f09e001f2d0977036` | 4,398 B | 未改 |

一处口径更正：第四节把 0.3.5 的交付门记成「435 行 / 18,723 B」，那是**打包副本**的数字；
仓库源文件在 tag v0.3.5 上就是 20,927 B（blob 同上），两者不是同一份字节，别再拿体积当版本判据。

下轮巡检的取数命令（都可直接跑）：

```
npm view dsh-ops dist-tags --json
curl -s https://api.github.com/repos/<owner>/<repo>/releases?per_page=1
curl -s "https://api.github.com/repos/LarryE135/dsh-flash-presets/contents/lib/delivery-gate.js"   # 看 sha 是否仍是 8f8e303b
curl -s "https://api.github.com/repos/lishize20040802-rgb/dsh-deep-ptc-mode/contents/lib/sleep-lint.mjs"
```

本轮**零移植**：五个来源一个版本都没动，三个钉住的文件 blob sha 记下来了，下轮一次调用就能比。
## 2026-12-09 23:25 复查（第六次）

上一次（第五次）是 12-09 09:45。这轮 `api.github.com` 与 `npm view`（配 `npm_config_cache` 指到工作区）都通；`raw.githubusercontent.com` 的 fetch 被 reset，改走 contents API 取 base64，不受影响。

| 上游 | 现状 | 与第五次比 | 动作 |
| --- | --- | --- | --- |
| T-Auto/dsh-ops | npm `latest` 仍 0.5.7；repo `pushed_at` 2026-12-05T04:34Z | 未变 | 不动 |
| lishize20040802-rgb/dsh-deep-ptc-mode | **v2.8.2**（12-09T14:52Z），`pushed_at` 12-09T14:51Z；CHANGELOG 写明卡片/任务/深睡/项目卡/来源标记**从零重写** | **变了（大版本）** | 见下，**不移植** |
| killher1/dsh-claude-preset | `pushed_at` 12-07T12:03Z（无 Release） | 未变 | 不动 |
| LarryE135/dsh-flash-presets | Release 仍 v0.3.5（12-05T03:03Z），但 **main 上的 `lib/delivery-gate.js` 变了** | **文件变了** | 见下，**不移植** |
| Tranquillitatis-Lab/dsh-live-compact | v1.1.17（12-08T03:33Z） | 未变 | 不装 |

### deep-ptc 2.8.2：文件搬家 + 一处措辞，阈值没动

- `lib/sleep-lint.mjs` → **`lib/environment/sleep-lint.mjs`**，blob sha 仍是 `dd22b1c2…`、18,623 B，`MAX_PAUSE_SECONDS = 5` 原样（我本地 `sleep 40` 的拒绝阈值就是从它来的）。
- `lib/rules.mjs` → `lib/environment/rules.mjs`，sha `f8651b27`（4,398 B）→ `05635bea`（4,524 B）。逐行 diff 只有一句改：`ask_user` 卡片的等待语义（卡片发出后立即返回、答案在下一步才到），我们这边没有卡片机制，**不涉及**。
- 其余是核心重写（交互账本、步前闸门、Deep 任务系统、子代理任务卡、来源标记、压缩策略）。这些都不是我们借用的点：我们只借了「深睡/长暂停拒绝」这一条规则及其阈值，它没变。

### flash-presets main：注释被压掉，代码零差异

- tag v0.3.5 的 `lib/delivery-gate.js`：blob `8f8e303b…`、20,927 B（就是第五次钉的那版）。
- main 现在：blob **`f1c61b6e…`**、**17,914 B**。
- 逐行比完：差异 **代码 0 行**，`-` 侧全是删掉的 JSDoc 与行内注释（5 行 `/** … */`）。也就是说我们搬过来的七处修复形状未变，**没有新东西可移植**。
- 上一轮那条口径更正继续有效：不要拿体积当版本判据（20,927 是 tag 上的源文件，18,723 是 0.3.5 的打包副本）。

### 下轮的基线（一条命令就能比）

| 目标 | 基线 | 取数 |
| --- | --- | --- |
| flash-presets 交付门 | main `f1c61b6e`（17,914 B） | `contents/lib/delivery-gate.js` |
| deep-ptc 深睡阈值 | `lib/environment/sleep-lint.mjs` `dd22b1c2`（18,623 B，MAX 5 s） | `contents/lib/environment/sleep-lint.mjs?ref=<tag>` |
| deep-ptc 规则文本 | `lib/environment/rules.mjs` `05635bea`（4,524 B） | 同上 |

本轮**零移植**：一个已安装来源的版本没动，两个「看起来变了」的都证明与搬过来的行为无关——一个只是文件搬家加一句卡片措辞，一个只是删注释。

## 2026-12-11 09:30 复查（第六次）

这次不是零移植：两个来源在 12-10 动了。

| 来源 | 12-09 的基线 | 现在 | 对我们 |
| --- | --- | --- | --- |
| T-Auto/dsh-ops（npm） | 0.5.7 | 0.5.7（pushed_at 仍 2026-12-05T04:34Z） | 不动 |
| lishize20040802-rgb/dsh-deep-ptc-mode | v2.8.1 | **v2.8.4**（2026-12-10T13:00Z） | sleep-lint.mjs blob 仍 dd22b1c2（18,623 B，MAX_PAUSE_SECONDS = 5）；rules.mjs 仍是 05635bea（4,524 B）→ 我们搬的行为零变化 |
| LarryE135/dsh-flash-presets | v0.3.5（gate blob 8f8e303b，20,927 B / 435 行） | **v0.4.0**（2026-12-10T08:14Z，gate blob 4db8a063，23,710 B / 520 行） | **有可移植件，见下** |
| killher1/dsh-claude-preset | 1.0.3 | 1.0.3（pushed_at 12-07） | 不动 |
| Tranquillitatis-Lab/dsh-live-compact | v1.1.17 | v1.1.17（pushed_at 12-09） | 不动 |

### v0.4.0 发布说明里与我们无关的部分

fl-bash 升到 1.0.3 并新增受限待命池（沙箱调用 141 ms → 11–13 ms）、自动压缩三档（eager/late/off）、计划模式重构成 assess、
package-checksums.json 升级防覆盖、版本闸放宽 —— 这五项都在它自己的渲染器/外壳/压缩器里，
我们不上 fl-bash、不做压缩档位、不用它的计划模式，**零移植**。

### 交付门 diff 里的五处，逐条对我们核过

| # | 上游改法 | 我们的现状 | 判断 |
| --- | --- | --- | --- |
| A | 起验收脚本时传脱敏环境：按 KEY/PASSWORD/TOKEN/SECRET/CREDENTIAL/COOKIE/JWT/OAUTH 等名字、DSH_/AWS_/GITHUB_/GH_/NPM_CONFIG_ 前缀、带凭据的 URL、连接串（AccountKey= 之类），外加 NODE_OPTIONS / BASH_ENV / LD_PRELOAD / GIT_SSH_COMMAND / BASH_FUNC_* 这类执行劫持变量，一律剥掉 | gate.js:535 的 spawnFn(...) **没有 env**，脚本继承全部环境变量；脚本尾部输出会进 steer 文本、进而进模型上下文 | **移植（价值最高）** |
| B | POST_KILL_DEADLINE_MS = 3000 加 schedulePostKill()：取消后管道迟迟不关，3 秒后销毁 stdout/stderr 并强制结算 | 我们只有 exit+drain 宽限与 killTree()，**没有硬结算兜底**：孙进程攥着管道时 finish() 不跑，回合挂在 turn-stopping 上（与 12-07 挂死 job 同类） | **移植** |
| C | pwsh 也带 -ExecutionPolicy Bypass | 只有 powershell.exe 带（gate.js:126） | **移植（一行）** |
| D | 从 %SystemRoot%\System32\WindowsPowerShell\v1.0\ 取 powershell.exe，不信 PATH | 我们直接 powershell.exe 走 PATH | **移植（与当初 WSL bash 桩同一课）** |
| E | StringDecoder 解码 + sliceTailSafe()（不从低代理项中间切） | keepTail 用 String(chunk) 拼，多字节字符跨 chunk 会坏；slice(-cap) 可能切在代理对中间 | **移植（小）** |

看过但**不搬**：候选脚本扩展名白名单（.sh/.bash/.ps1）与 realpath 后返回真实路径 —— 候选名来自配置、默认两个固定名，加了只更严没有新能力；
isInside 从 startsWith("..") 收紧到 rel 等于 ".." —— 我们是更严的一侧（可能误拒 ..foo），不是漏洞。

### 取数命令（下轮照抄）

```
curl -s https://api.github.com/repos/<owner>/<repo>/releases?per_page=1
curl -s "https://api.github.com/repos/LarryE135/dsh-flash-presets/contents/lib/delivery-gate.js?ref=<tag>"   # sha/size 变没变
curl -s "https://api.github.com/repos/lishize20040802-rgb/dsh-deep-ptc-mode/contents/lib/environment/sleep-lint.mjs?ref=<tag>"
```

环境坑（这次踩到两次）：api.github.com 返回的是**带空格的 pretty JSON**，按 tag_name 直接 grep 无空格写法会空手而归；
contents 的 content 是 base64，解出来才是源码。

## 2026-12-14 巡检（会话 `f0fdede4`）

取数：`git fetch upstream`（本地跟踪引用 `1caf4df2` → 上游 `b828c3a4`）、npmmirror 版本、四个参考包 latest 与基线 tarball 逐文件对拍。

### 主上游 T-Auto/dsh-ops

- 新增 **62 个提交**；`git cherry` 判定**已应用 0 条**（我们历次都是挑搬，不是合并）。
- 主题：35 `fix`、6 `debug`（临时追踪，已被上游 revert 掉一部分）、4 `test`、4 `docs`、2 `feat`、1 `style`、1 `refactor`。
- 未发版：npm 与 tag 都还是 **0.5.7**，这 62 条是主干上未发布的改动。
- 两个 feat：`feat(settings): add the catalog wizard to the plugin detail page`、`feat(ptc): lock the ops-ptc surface to the JSON directory`（#1140 PTC 发布加固）。

与我们直接相关的三条：

| 候选 | 上游证据 | 本地状态（实测） |
|---|---|---|
| glob 花括号/字符类 `4afc2851` + `551f12a5` | 新增 `native/crates/ops-search/src/glob.rs`（555 行） | **缺**：`*.js` 正常，`*.{js,md}`、`*.[jm]*` 都返回空 |
| Windows 文件元数据 `#1072` `dccfcf28`、`#1096` `6734019f`/`c82958ff` | `native/windows-metadata/src/lib.rs` 803 → 996 行 | 本地 803 行，未含这两处 |
| DSH 0.3 运行时兼容（6 条，含 #1129/#1146 系列） | registry 枚举、`setHosts` 识别、scoped tool registries | 宿主在 0.3 线（profile 里 `dsh-subagent-claude-code` 钉 `0.3.0-rc.1`），本地未见对应改动 |

### 参考项目（只借鉴，不合并代码、不装）

| 项目 | 版本 | 结构变化 | 内容 |
|---|---|---|---|
| dsh-deep-ptc-mode | 2.6.4 → **2.9.2** | 125 → 233 文件，扁平 `lib/*.mjs` 拆成 `lib/cards/*` | 子代理权限不再向模型展示提权参数；宿主保护红字（重启当前 DSH 会被拦）；卡片 `actions` 接口替代旧 `stop` |
| dsh-claude-preset | 1.0.1 → **1.0.3** | 文件数不变，改 6 个 | 把 `GLOB_DESCRIPTION`/`GREP_DESCRIPTION` 合并成 `SEARCH_TOOLS_GUIDANCE`（文本重组，无新机制） |
| dsh-flash-presets | 0.3.4 → **0.4.1** | 56 → 70 文件，+14 | 新增 `prompt-cache`、`host-auth`、`package-integrity`、`review-guard`、`fs-lock`、`fl-bash/spill`、`compaction-config`；**交付门文件也变了** |
| dsh-live-compact | 1.1.15 → **1.1.19** | 20 → 19 文件，删 `bin/shadow-diagnostics.js` | 压缩质量三项：平衡右边界二分回缩、单轮 >64K 多趟 drain、尾地板防自锁 |

### 结论

- **glob 花括号与字符类已挑搬**（`0164e06b` + `b5cb4219`）：上游 `4afc2851` 落地，`scan.rs`/`search.rs` 两个调用点手工适配到 `Patterns::compile`，win32-x64 载荷从本树重编（`827d2739…`），探针 `probes/glob-brace.mjs` 三行全部命中；测试 1007/1007、变异 44 抓 0 漏、发布闭包通过。生效要重启宿主。
- Windows 元数据与 0.3 兼容先观察：本地没撞到症状（替换写后的 mtime、retention hint、0.3 registry 枚举都还没出事）。
- 四个参考项目维持 12-01 的结论：不装、不合并；`0.4.1` 的交付门与 `0.3.4` 有差异，将来若要跟进需单独对拍。
- 对拍产物：`.scratch/upstream-survey-20261214/`（八份 tarball、两个探针、diff 脚本）。

## 2026-12-15 巡检（同日续做）

取数：`git fetch upstream`，本地跟踪 `b828c3a4` → 上游 `c875f13e`（**229 个提交**，最新 2026-12-14）。

### 主上游 T-Auto/dsh-ops

- 229 条里碰 `native/` 的 **0 条**（12-14 那批 Windows 元数据已搬完），碰 `src/` 的 **31 条**，其余是 `test/`（209 文件次）、`docs/`、CI 与包配置。
- 31 条：22 `fix`、3 `test`、2 `refactor`、2 `chore`、1 `feat`、1 `docs`。

### 31 条 src 的归位（逐条看过，不是按标题猜）

| 类别 | 条数 | 代表提交 | 本地判定 |
|---|---|---|---|
| DSH 0.3 注册表与发布兼容 | 20 | `becf9071` 双方言 surface、`1dc1277e` 注册与可调用分离、`fe4938dc` rc.1 例外 | **不搬**：本地是独立 JS 实现（`lib/adapter/dsh/host-capabilities.js`、`lib/publication/replacements.js` 的 `restrict` 路径），1000+ 测试与活体验证；上游是 TS，文件级不可移植，整体换实现的风险大于收益 |
| Windows 结果缓存授权 | 1 | `f03ef3e7` | **已搬** `b4ddd71d`：探针证明旧授权会被 `throw`，现改为「忘掉缓存 + 一条 warn」 |
| 批次任务记录 | 1 | `5d57b39b` | **已搬** `b4ddd71d`：探针证明 `wait` 报 `running` 仍 `remove`，现只在 settled 时删 |
| settings 读注册表失败 vs 不可用 | 1 | `60e58b12` | **不适用**：本地没有 wizard 读 catalog 的路径（`grep toolCatalog\|wizardDefinitions lib/` 零命中） |
| 本地已有等价实现 | 1 | `9f5201e7` native 注册的 unload 守卫 | **不搬**：`lib/publication/native.js` 已有 7 处 `stopped` 检查并 `await nativeProviderReady(dispose)`，形态不同、事实相同 |
| 上游自有测试 | 3 | `3671b5a4`、`3924f282`、`19d43f8b` | 不适用（测的是上游 harness 的挂载与视图） |
| client / tui / 依赖 / 文档 | 4+ | `fd1b4232`、`085e256d`、`9ab23f01`、`3d5b35e9`、`fe3283b5` | 不适用：本地客户端是手工补丁 bundle + import map（`check:client` 管一致性），React 19.3 与 DSH 开发包版本不跟 |

### 两条待探（本轮已探完）

- `239bbd9c` consumer 预设身份：上游在 `sessionProjections` **之前**插了 `sessionData.getState(readonlyView(), 'agentPreset')`（`meta.error` 为真时不用），因为失败的选择会把 projection 留在上一个已接受的前缀。本地 `lib/consumer/identity.js` 只有两个来源：`agentPresets.composedPreset` → `sessionProjections.stateOf`。**已探并已搬**（`5421bae5`）：注册表抛错/缺席时，改前本地答投影里的旧值 `ptc`，改后与上游同答 `ops-ptc`；宿主 bundle 里 `sessionData` 390 处、`composedPreset` 26 处、`getState(` 166 处，中间来源在本机真实存在。触发条件：注册表答不出（本地注释：collected generation 不是该 Agent 的 preset）。探针注意：agent 必须带 `readonlyView()`（真实 session 有），否则本地与上游都会跳过该来源。
- `546c84e6` tui 晚到 panel 服务：上游删掉了静态 `inject = ['tuiPanels']`，改成 `waiting/declined/failed/registered` 四态 + 日志。本地 `lib/components/tui/index.js:9` 仍是静态 `inject = ['tuiPanels']`。**已探**：宿主 bundle 里 `tuiPanels` **0 命中**——桌面宿主根本不提供该服务，组件按 inject 永远停在 pending。判定：**不搬**，上游改的是可见性（日志），本机没有可用面板，改了只是多点日志。

### 同日另修两处闸门（与上游无关）

- `stage` 重写 `provenance.json` 会删掉手写的 `upstream_version`/`toolchain`/`note`，每次重建都让两条不相干测试变红 → `buildReceipt()` 合并（`f17ebc01`）。
- 变异闸在锚点失配时 `continue` 跳过了自己的 `results.push`，整条变异静默消失且仍 exit 0 → 改为 harness-error 落表 + 锚点不再用被测字面量（`bd5306a9`）。

### 结论

- **分诊只能按行为做，不能按文件**：上游 TS 与本地 JS 的路径对不上（`git show --name-only` 映射到本地全为 miss），任何「文件级 cherry」都会给出错误结论。可行顺序是：按主题分组 → 找本地等价模块 → 写确定性探针 → 复现了才搬。
- 本轮搬 2 条（缓存授权、批次记录），判不适用/等价 5 类，待探 2 条。
- 探针与产物：`.scratch/upstream-triage-20261215/`（`probe-two.mjs` 可复跑）。
