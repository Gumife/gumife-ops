# 覆盖台账：这次审查到底覆盖了什么

这份文件回答一个问题：**ops 插件被审到什么程度了**。它按证据等级记录，不作「已全部审完」的暗示。

## 三级判据

| 级别 | 含义 | 可否复跑 |
|---|---|---|
| **通读** | 逐行读过该文件，理解分支与守卫 | 否，但每条结论标了行号可复查 |
| **定向证伪** | 针对一个具体怀疑，构造输入或读关键段并给出反例/确认 | 是，命令与输入写在结论里 |
| **模式扫描** | 全仓按模式统计危险调用点，逐个确认守卫形状 | 是，见文末复跑命令 |

「扫描过 26 处 rmSync」不等于「读过 26 个文件」。下表严格区分。

## 仓库规模（本轮实测）

- `lib/` 287 个模块，38 634 行，28 个顶层目录 + 7 个根级文件
- `test/local/` 264 个套件，1 264 个测试，54.5 秒（4 并发）
- 100 个模块不被任何测试 import（多为平台分支与错误路径）

## 已通读

| 文件 | 行数 | 结论 |
|---|---|---|
| `cli/cache-reclaim.js` | 412 | 先 rename 后 rm、拒符号链接、apply 需离线确认、每项带 ownership 证据 |
| `cli/provision-shells.js` | 777 | 下载后校验 sha256（:504-509）；`--` 终止选项解析（:127）；`validatePin` 拒非 http(s)（:304-306）；只经携带 receipt 的完整树 rename 替换（:512） |
| `cli/uninstall.js` | 276 | 删除范围硬编码 `<DSH_HOME>/dsh-ops` 与 `~/.fastctx`；dryRun 为默认 |
| `kernel/call-budget.js` | 214 | abort 三处竞态都堵（:15、:53-66、:71）；release 幂等；lane 在 active=0 且队列空时删除 |
| `kernel/tool-usage.js` | 268 | status 归一、`repeatDigest` 取 32 位 sha256 前缀、分页字段 |
| `shells/paths.js` | 187 | 纯只读探测；不改 PATH、不 chdir |
| `shells/output-tail.js` | 96 | `room < MIN_HEAD` 守卫挡负切片（:17）；含 NUL 数据原样透传（:33）；丢截断产生的坏首字符（:51-52） |
| `shells/json-digest.js` | 141 | 0 字节读即 break（:82）；`O_NOFOLLOW`（:74）；读后复检 size/mtime/ctime/ino/dev（:87-88） |
| `publication/replacements.js` | 668 | retire 顺序正确；`canShadow` 防同作用域抢注；重注册守卫（:1044）；绝不缓存宿主未接纳的租约 |
| `delivery-gate/gate.js` | 1 160（整目录） | 与上游 0.4.4 对照确认等价 |
| `publication/registrar.js` | 445 | `viewMemo` 以底层 service 而非 proxy 身份作 key，`internal/dispatch` 前置换 epoch；`execute` 的 `finally` 摘掉两个 listener 并 `active.delete`；`close`/`revoke` 均幂等；清理失败聚合成 `AggregateError`（:185-189） |
| `publication/reentry.js` | 299 | 只有宿主 append 拒绝才进重试队列，索引退避 25/100/400/1000ms；`publicationOwnerLive` 同时看 `uid !== null` 与 `state !== UNLOADING`；被取消/失败的lease 绝不被当作已落地 |
| `publication/changes.js` | 63 | 作用域归因三态（host/local/undefined）；任一空列表即视为全局（保守）；按 args 数组 WeakMap 记忆 |
| `publication/change-batch.js` | 63 | 一次 tick 只跑一趟；`rotate` 取最强意图；`dispose` 后不再接新通知 |
| `publication/ownership.js` | 65 | 同一显式作用域内最后挂载者胜，卸载回退上一行；`removeRow` 按 `indexOf` 定位（`splice(-1,1)` 会误删末尾幸存者） |
| `publication/surface.js` | 43 | `\\`/`\0`/`\1` 转义成对可逆；name 与 identity 以 `\u0001` 分隔、行间以 `\u0000` |
| `publication/identity.js` | 33 | 0.2.x 用 captured set + `executable()` 精确证明；0.3.0 退化为「同一未撤回收到的闭包」，并在注释里写明为何仍要拒 |
| `publication/admission.js` | 25 | 谓词抛错不等于拒绝：一个说不了话的谓词不得遮蔽后面能说话的 grant |
| `publication/scope-owner.js` | 158 | 共享文件运行时按 `refs` 归零才 `stop`；`identity` 用 JSON 串比对，`required` 不参与身份；owner 卸载后其后代重试一次换新源而不是整个发布失败 |
| `publication/providers.js` | 160 | 按名取最高优先级（同优先级后者胜）；`publish` 先置空 `dispose` 再 `remove`（可重入）；`ready()` 用 `current === dispose` 处理等待期间被替换 |
| `publication/presentation.js` | 93 | `hasPtcSection` 以 `text.trim()` 判空（0.3.0 每步渲染，空串等于没有）；`revisionMemo` 只缓存已完成的探测，避免嵌套 await 自锁 |
| `execution/resident-health.js` | 175 | 修掉的缺陷：`pendingPool` 全仓 4 处引用全是写（声明、两处清零、一处置 true），从无读取——注释承诺的「延后冲洗」并不存在；连带只被它使用的 `moved` 一起删除，注释改写为真实边界（窗口内变化由关闭窗口的下一帧写出，完全空闲的通道保留旧数字直到再次使用）。`DSH_OPS_RESIDENT_HEALTH=off` 或测试进程直接不落盘；空池强制立即写（退休正是运维要找的信号） |
| `execution/resident.js` | 274 | 无缺陷。retire 先把 `dead` 置真再 terminate，所以自然退出才计 `deaths`、主动退休会计入 `idleCloses`/`restartLimit`；`settle` 先清 timer 再 resolve，`drain` 只把非空行交给 pending；缓冲超 4MB 截最后 1MB 的隐患被 `JSON.parse` + `record(value)` 形状校验挡住（坏行计失败而不是被当成答案）。记下政策选择：worker 自报 `TIMEOUT`（:255）会 retire 该 worker 但随后把 `consecutiveFailures` 归零——工具超时不算 worker 故障，杀它是因为超时后内部状态不可信 |
| `publication/deferred.js` | 73 | `teardownDeferred` 用 `ctx.tools` 必备访问器探测（`ctx.get` 对缺失服务返回 undefined，永远测不出拆卸，注释附实测）；栈帧放 `note` 前是因为台账截 120 字符 |
| `publication/native.js` | 240 | 共享文件源被拒只报一次同类原因并继续其余 API；每个 `execute` 前查 `entries.get(agent)===entry`、`cover`、`exec.agent`、presentation、`matchesDefinition` 五重；`agent/created` 里 `await entry.ready` 是因为宿主串行派发，reject 会中断后续监听器 |
| `publication/result-admission.js` | 70 | `ops_result` 的 TOCTOU 栅栏：按 `exec.token` 记活跃 `run_code`，`authorize` 在异步探测后用 `revision`+父链+双信号复核，最后返回 `current` 闭包供调用方做最终校验；`system-prompt/change` 一变即作废 |
| `execution/files.js` | 367 | 预算梯度与续读契约的落点：`outChars` 按预算裁剪，续读按 `offset` 识别；三个预算常量已收敛到 `lib/result-budget.js` 单一来源 |
| `execution/transport.js` + `service-spawner.js` | 31 + 20 | 一次性子进程路径：`interrupted`／`lossy`／`exitCode!==0` 任一成立就不解析 JSON；`serviceSpawner` 允许注入替代 spawn，默认落到 `subprocess.spawn` |
| `execution/host-smoke.js` | 336 | 挂载自检：`spawn → pipes → frame → terminate` 四步各自计时入账，`record.ok` 要求每步为真；`DSH_OPS_SMOKE_FILE=off` 或测试进程直接不落盘；非 win32 记 `skipped` 而不是留空；回复超过 256KB 保留尾部并只认第一个非空行 |
| `execution/resident-client.js` | 296 | 无缺陷。`foldCounters` 在 `close()` 之前把累计值并入 `carried` 再丢弃 resident，所以 `poolCounters` 不会重复计数；`entry.probing` 不会被污染成 rejected promise——`readCapability`／`probeCapabilities`／`writeCapability`／`binaryFingerprint` 四者都自己吞异常，无抛出口；`stats.restartLimit` 是计数（`resident.js:214` 处 `+= 1`）不是配置上限，否则 `:264` 分支会恒真 |
| `execution/jobs.js` | 240 | 无缺陷。权威链在每个 `await` 之后重查 `admission()`；`:144` 再次 `policyService.resolve` 并用 `sameAuthority` 比对，变了就按新策略重新判定或报 `authorityChanged`；`requiredModeFor` 用 `canonicalAnchor` 消解符号链接后再判包含；`args.root` 必须是绝对路径；read-only 下只放行 `result.page`；`credentialPath(operationRoot)` 只是廉价早筛，真正的 `deny_roots` 随信封下发由 worker 执行；resident 池仅在未受限时启用（`enabled: confined === undefined`），因为沙箱按调用包装 argv，池化进程无法携带逐调用约束 |

## 已定向证伪（结论：均非缺陷）

| 怀疑 | 实测 |
|---|---|
| 深嵌套/未闭合输入会让 `program-pause-guard` 卡死 | 10 例病态输入（200 KB 未闭合字符串/注释/模板、斜杠歧义、深括号、超长单行、NUL、反斜杠）全部终止，最慢 87.4 ms，无抛错 |
| 两个 tokenizer 正则 `/(?:[^\s"']+|"[^"]*"|'[^']*')+/g`（`config.js:186`、`download-guard/detect.js:185`）回溯爆炸 | 6 例 20 万字符实测 0.3–3.3 ms。该正则无失败后缀，指数路径不存在 |
| 22 处模块级 Map/Set 会无界增长 | 键都是有界维度（root、root\|identity、reason:session），6 处有显式淘汰 |
| 磁盘写满时 spill 失败会让调用失败 | 不会，返回原值；worker 已把结果裁到预算内 |
| 单引号/track 用 `==` 比错值 | 全仓仅 `panel/types.js` 一处 `== null`，是有意的空值惯用法 |
| `registrar` 每次调用都 `caller.addEventListener('abort')` 却不摘，长寿命信号会累积监听器 | 不成立：`finally`（:268-270）同时摘 `caller` 与 `controller` 两个监听器，并 `active.delete`。轮换中 `rotate` 抢先时 `cancellation` 保持 pending，无监听器残留 |
| 为统计序列化整个结果太贵 | 98 K `stringify` 0.11 ms；2 MB 参数哈希 1.13+1.66 ms，占比 < 10% |

## 已修（本轮及此前，均有测试）

- `990e4321` 五个模块的 `DSH_HOME` 读取统一走 `dshHome()`（空串曾变成相对路径）
- `b6841db0` `publication/ptc.js` 的 `releaseFile` 两段 try 分离（revoke 抛错曾跳过 dispose，文件 API 永久不可用）
- 此前 48 条见 `git log`，含凭据缓存祖先链指纹、锚点 `stat` 校验、分页预算统一契约、`repeatDigest`、错误码补齐 38→44 等

## 发现但未改（附理由）

| 事实 | 证据 | 为什么不改 |
|---|---|---|
| `publication/providers.js` 的 `revisions`（WeakMap）、`globalRevision`、`selections` 三者在 `lib/` 内只写不读 | `grep -rn 'globalRevision\|\.revisions\|selections' lib/` 除 providers.js 自身外零命中；`nativeProviders` 全部以 2 个参数调用，`respectSelections` 恒为 `false` | 真正的遮蔽在 `official-tool-hiding.js`（`tools.restrict` + `nativeProviders` 取自有 definition），与 `selections` 无关。清掉要连带改 `.d.ts` 导出面，功能收益为零，按「小收益不许伤稳定性」不动 |
| `scope-owner.js` 在 `attempt>0` 且新源 `ready` 期间被关掉的路径上直接 `throw`，漏掉 `release()`，`refs` 多留 1 | `:95-101` | 该源已 `closed` 并已被 `stop()` 从 `runtimes` 摘除，不留任何资源；且这条路径本身就是「重试一次仍失败」的终止点 |
| `execution/host-smoke.js` 在 `terminate()` 抛错时直接 `return`，既不升级到 `kill()`，此后也不再观察 `handle.done` | `:244-250` | 未改。要判定这是不是漏子进程，得知道宿主 `done` 会不会 reject；仓内无该契约（`app.asar` 不是普通目录，bash 进不去），按「禁止猜测」只记录不定性。注意该步失败时 `record.ok` 必为 false，记录本身不会谎报整体通过 |
| `execution/jobs.js:130` 用 `.catch(() => undefined)` 把 `resultStorage` 的失败吞成 `undefined`，无 `logger.warn` | `:130` | 未改。只有 `result put`／`ref://` 会因此报 `EXECUTOR_UNAVAILABLE`，其余工具照常；属于诊断缺口而非行为错误，改日志无法用测试钉住 |
| `execution/jobs.js` 的 `runnerFailure` 分支用 `failure()` 而非 `errorResult()`，丢掉 `detailsRef`（与相邻分支不一致） | `:182-184` | 未改。该分支语义是「runner 在执行 worker 之前就失败」，此时 manifest 尚未写入，没有可供 inspect 的作业，丢 `detailsRef` 反而是对的 |
| `execution/resident-client.js` 在 `needed='bash'` 且缓存里 `bash` 为 `undefined`（二进制未声明该能力）时，`capabilityVerdict` 返回 `unknown`，永不复用缓存，每次 bash 调用都多一次 `--capabilities` 探测 | `:62`、`capability-cache.js:85` | 未改。`unknown` 与 `false` 语义不同（未声明 vs 明确不支持），把 `unknown` 当 `false` 缓存会把「漏报」固化成「不支持」；代价是未声明能力的二进制每次都探一次 |

## 未覆盖（诚实清单）

按行数降序。**这些文件没有逐行读过**，只参与了下节的模式扫描。

| 目录 | 文件 | 行数 |
|---|---|---|
| `publication/` | 2 | 1 068（`ptc.js` 只读了 40-175、218-232、259-330 约 300 行——准入与四类拒绝路径完整，装配与 rotate 段未读；`publication-ledger.js` 只读关键段） |
| `execution/` | 16 | 1 367 |
| `projections/` | 23 | 1 774 |
| `ptc/` | 11 | 1 484 |
| `client/` | 9 | 1 193 |
| `settings/` | 12 | 1 060 |
| `presets/` | 9 | 1 053 |
| `panel/` | 7 | 1 064 |
| `shells/` | 29 | 4 483 |
| `cli/` | 13 | 3 241 |
| `discovery/` | 10 | 645 |
| `adapter/` | 8 | 500 |
| `components/` | 16 | 708 |
| `capabilities/` | 11 | 423 |
| `tui/` | 4 | 415 |
| `consumer/` | 7 | 392 |
| `download-guard/` | 2 | 373 |
| `niubash/` | 4 | 348 |
| `review/` | 4 | 226 |
| 其余（`prompt-injection`/`legacy`/`local`/`lifecycle`/`compat`/`disk`/`delivery-gate`/`integration`/`kernel`） | 25 | 1 500 |

## 模式扫描（覆盖全部 287 模块）

| 模式 | 结果 |
|---|---|
| `rmSync(` | 26 处，全部属「只删自建目录」「先改名后删」「有前置确认」之一 |
| `spawn`/`spawnSync` | 分布于 25 个文件，`child_process` 的 `shell: true` 为 **零** |
| 命中 `shell: true` 的 5 处 | 全是 `presets/defaults.js`、`consumer/options.js` 的功能开关，不是 spawn 选项 |
| `exec(`/`execSync(` | 39 处命中全是 `RegExp.prototype.exec`，无 `child_process.exec` |
| `process.env.DSH_HOME ??` | 已归零（由 `test/local/dsh-home.test.mjs` 持续断言） |

## 自带检查器（每次改动后必跑）

```bash
npm run -s check:catches      # 静默 catch 必须带注释
npm run -s check:types        # 760 声明 / 239 模块
npm run -s contracts:check    # 20 工具 / 44 错误码
npm run -s check:client       # 11 个前端模块
npm run -s test:local         # 1264 个测试，54 秒
```

`preset:check` 在打包版退出码为 2 是预期行为：宿主 preset 源在 asar 内，需 `--root` 或 `DSH_HOST_PACKAGES_DIR` 才可校验。

## 复跑

```bash
# 模式扫描
grep -rn 'rmSync(' lib/ | wc -l
grep -rn 'shell: *true' lib/
grep -rn 'execSync(\|[^a-zA-Z]exec(' lib/ | grep -v execFile

# 仓库级不变式
node --test test/local/dsh-home.test.mjs
```
