# ops 插件审查覆盖台账

这份文件回答一个问题：**「整个 ops 过一遍」到底过了多少**。它记录覆盖边界和每个面的结论，不宣称「没有问题」——只宣称「这些地方被读到了、这样验过、结论是这个」。

下一次接着审，从这里往下走；怀疑某个点之前，先看「已证伪清单」，那里列的都是查过一遍、确认不是缺陷的。

## 一、事实基线（2026-12-24 实测）

| 项 | 值 | 怎么测的 |
|---|---|---|
| `lib/` 模块数 | 287 | `find lib -name '*.js' -o -name '*.mjs' \| wc -l` |
| `lib/` 总行数 | 38634 | 同上 `xargs wc -l` |
| 子目录数 | 28（另有 `modes/`、`file/` 两个无 JS 的目录） | 逐目录统计 |
| 根级文件 | 7 个，5782 行 | `find lib -maxdepth 1 -type f` |
| 测试文件 | 263，全在 `test/local/` | 目录清点 |
| 无任何测试 import 的模块 | 100 | 扫 263 个测试的 import 路径反查 |

自带检查器当前全部通过（exit=0）：

- `check-client`：11 个前端模块边界一致
- `check-catches`：0 处未标注的吞异常
- `check-types`：760 条类型声明覆盖 239 个模块
- `contracts`：20 个工具、44 个错误码，Rust 与 JS 两侧一致

`preset:check` 在打包版 DSH 下 exit=2 属预期——宿主 preset 源在 `app.asar` 里，要加 `--root` 或设 `DSH_HOST_PACKAGES_DIR` 才能比对。

## 二、覆盖分级

三级，含义固定：

- **A 通读**：逐行读完整个文件，可疑点做了最小复现或压测证伪。
- **B 定向**：按风险模式（执行/删除/网络/外部输入/文件读）扫全仓并抽验命中点，没有逐行读业务逻辑。
- **C 未触碰**：只统计了规模，一个字节没读。

### A 级：通读过的面

| 面 | 结论 | 关键证据 |
|---|---|---|
| `execution/files.js` | 分页预算梯度与续读契约自洽 | 32K/64K 文件预算、按 `offset` 识别续读、`outChars` 与实际输出对齐 |
| `kernel/tool-usage.js` | 统计字段只记事实 | status 归一、`repeatDigest` 用 32 位 sha256 前缀、`paged` 标记 |
| `kernel/call-budget.js` | 并发许可无泄漏 | `abort` 三处竞态都堵（进入前、排队中、发放后）、`release` 幂等、lane 空即删 |
| `kernel/presentation-outcome.js` | 只放行白名单字段 | 计数器要求非负安全整数，错误码走正则 |
| `authority-paths.js` / `credential-policy.js` | 缓存键有界，指纹防越权 | LRU 命中即 move-to-end，键含祖先链指纹与 `stat.ino` |
| `disk/`（spill 相关） | 落盘失败不伤调用 | 失败时返回原值，worker 侧已裁到预算内 |
| `delivery-gate/` | 与上游 0.4.4 等价 | 逐条对照判定条件，无额外放宽 |
| `ptc/missing-api.js` | 官方名替换已实现 | 不需要再补映射表 |
| `settings/merged.js` | 分段合并逻辑正确 | section 与 key 的分层与文档描述一致 |
| `ptc/batching-guidance.js` | 计划行解析无退化 | `PLAN_LINE` 正则逐行匹配，无重叠回溯 |
| `result-budget.js` | 预算常量单一归属 | 原先分散三处的常量已收到这里 |
| `cli/cache-reclaim.js` | 清理路径安全 | 先 rename 再 rm、拒符号链接、`apply` 需显式确认、每项带 ownership 证据 |
| `cli/provision-shells.js` | 下载后校验闭合 | 下载后比对 sha256（`:504-509`）；`--` 终止选项解析（`:127`）；`validatePin` 拒非 http(s)（`:304-306`）；只通过携带 receipt 的完整树 rename 替换（`:512`）；本地归档路径跳过哈希校验（`:682-685` 注释写明这是刻意边界：能设该环境变量的人本就能以该用户身份执行代码） |
| `cli/uninstall.js` | 删除范围硬编码 | 只删 `<DSH_HOME>/dsh-ops` 与 `~/.fastctx`；`dshHome` 空值回退并经 `resolve`；`dryRun` 默认 |
| `shells/`（33 个文件） | 全部读完，无缺陷 | 逐文件结论见第三节 |

### B 级：定向扫过、未逐行读

| 风险模式 | 扫描结果 | 抽验结论 |
|---|---|---|
| 删除 | 26 处 `rmSync` | 全部属三类：只删自建目录、先改名后删、有前置确认 |
| 子进程 | 25 个文件含 spawn | **0 处** `child_process` 的 `shell: true`（`presets/defaults.js` 里 5 处 `shell: true` 是 preset 的功能开关字段，不是 spawn 选项） |
| 走 shell 的执行 | **0 处** `child_process.exec`/`execSync` | 39 处 `.exec(` 全部是 `RegExp.prototype.exec` |
| 模块级缓存 | 22 处 | 键都是 `root` / `root|identity` / `reason:session` 这类有界维度；6 处有显式淘汰 |
| 路径穿越 | `result-cleanup-registry` 用 root 的 sha256 作文件名 | 无拼接用户输入 |
| 正则退化 | 两处 tokenizer `/(?:[^\s"']+|"[^"]*"|'[^']*')+/g` | 6 组 20 万字符输入实测 0.3–3.3ms，无回溯爆炸（该正则无失败后缀，指数路径不存在） |
| 宽松相等 | 全仓仅 `panel/types.js` 一处 `== null` | 是刻意的 null/undefined 同判写法 |

### shells/ 逐文件结论（全部证伪，均非缺陷）

| 文件 | 曾怀疑什么 | 实测 |
|---|---|---|
| `output-tail.js` | 负切片 | `:17` 有 `room < MIN_HEAD` 守卫，切不到负值 |
| `output-tail.js` | 含 NUL 的数据会被吞 | `:33` 原样透传 |
| `output-tail.js` | 截断后留下坏首字符 | `:51-52` 主动丢掉 |
| `json-digest.js` | 空文件读循环转不停 | `:82` `if (!read.bytesRead) break` |
| `json-digest.js` | 符号链接绕过 | `:74` 用 `O_NOFOLLOW` |
| `json-digest.js` | 读时被替换（TOCTOU） | `:87-88` 读后复检 size/mtime/ctime/ino/dev |
| `program-pause-guard.js` | 病态输入卡死 | 10 例 200KB 病态输入（未闭合字符串/注释/模板、斜杠歧义、深括号、超长单行、NUL、反斜杠）全部终止，最慢 87.4ms，无抛错 |
| `paths.js` | 偷偷改 PATH 或 chdir | 文件头 `:7-8` 自己声明不改环境，全仓 grep 未见 PATH 赋值或 `process.chdir` |

### C 级：未触碰（按规模排序）

| 目录 | 文件 | 行数 |
|---|---|---|
| `cli/`（除上述 3 个） | 15 | ~3100 |
| `publication/` | 17 | 3554 |
| `execution/`（除 files.js） | 23 | ~2700 |
| `kernel/`（除上述 3 个） | 6 | ~1200 |
| `projections/` | 23 | 1774 |
| `ptc/`（除 2 个） | 11 | ~1200 |
| `client/` | 9 | 1193 |
| `delivery-gate/` 之外的门控 | — | — |
| `settings/`（除 merged.js） | 12 | ~900 |
| `panel/` | 7 | 1064 |
| `presets/` | 9 | 1053 |
| `components/` | 16 | 708 |
| `discovery/` | 10 | 645 |
| `adapter/` | 9 | 557 |
| `integration/` | 4 | 449 |
| `capabilities/` | 11 | 423 |
| `tui/` | 4 | 415 |
| `consumer/` | 7 | 392 |
| `download-guard/` | 2 | 373 |
| `niubash/` | 4 | 348 |
| `review/` | 4 | 226 |
| `prompt-injection/` | 2 | 169 |
| `legacy/` | 1 | 169 |
| `local/` | 1 | 141 |
| `lifecycle/` | 2 | 87 |
| `compat/` | 1 | 19 |

C 级不是「没问题」，是「没读」。风险最高的三块按顺序：`publication/`（工具发布面，3554 行）、`cli/` 剩余 15 个文件（含安装/卸载/诊断等破坏性操作）、`execution/` 剩余 23 个（真实读写盘）。

## 三、已证伪的怀疑

下面每一条都查过一遍，**确认不是缺陷**。再怀疑之前先看这里，别重复劳动。

| 怀疑 | 实测 |
|---|---|
| `presets/preset-sync` 是死代码 | 不是。被 `scripts/check-preset-drift.mjs` 与 `scripts/sync-preset-ops-ptc.mjs` 引用，是构建期模块，不进运行时 |
| `kernel/outcome.js` 只有 `export {}` 是空壳 | 不是。被 `.d.ts` 以 `import type` 引用，是类型/运行时分离的刻意写法 |
| `effectState` 默认 `none` 会让模型以为没生效而重试 | 不会。写操作幂等，`replacement` 有 `expectedRevision` CAS |
| 磁盘满时 spill 失败会让调用失败 | 不会。返回原值，worker 已裁到预算内 |
| 为统计序列化整个结果、为 repeat 哈希 2MB 参数太贵 | 98K 的 `stringify` 0.11ms、2MB 哈希 1.13+1.66ms，占比 <10% |
| `repeat` 的 11% 重复率是浪费 | 字段只记事实，注释明确说不代表浪费；要分辨靠 `repeatDigest` |
| `lib/client.js.bak-20261201-settings-draft` 会被发布出去 | 不会。`.gitignore` 有 `*.bak-*`，`git ls-files` 空、`git status` 干净，它只是本地 92KB 残留。**属遗留垃圾，不是缺陷**；要不要删见第四节 |
| `presets/defaults.js` 里 5 处 `shell: true` 是命令注入面 | 不是。是 preset 的功能开关字段，与 `child_process` 选项无关 |

## 四、待决定事项

| 事项 | 现状 | 建议 |
|---|---|---|
| `lib/client.js.bak-20261201-settings-draft`（92KB，11-17） | 本地残留，被 gitignore 挡在版本库与发布包外，不进运行时 | 删。但它未被版本控制，删了不可恢复——需人点头 |
| `docs/configuration-reference.md` 把 section 与 section 内 key 混在同一张表 | 代码侧 `FEATURES = [...MODES, 'discovery', 'download-guard', 'delivery-gate', 'resultCache', 'panel', 'tui', 'disk', 'other']` 是 22 项平铺 | 发现但未改：要重排文档结构，风险大于收益 |

## 五、怎么复跑

```bash
# 门禁（11 项）
pwsh -NoProfile -File ./verify.ps1

# 全量测试（263 套件，4 并发约 52 秒）
cd dsh-ops-local && find test/local -name '*.test.mjs' \
  | xargs -P 4 -I{} node --test {}

# 自带检查器（都在 bin/，不在 scripts/）
cd dsh-ops-local && node bin/check-client.mjs \
  && node bin/check-silent-catches.mjs \
  && node bin/check-types.mjs \
  && node bin/gen-tool-contracts.mjs --check
```

注意两条环境限制：

1. 测试 runner 在沙箱里跑不了（`spawnSync` 管道的 `EPERM`），必须分进程跑。
2. 判退出码单独取，不要 `... | tail` 后再看 `$?`——那是 `tail` 的退出码。
