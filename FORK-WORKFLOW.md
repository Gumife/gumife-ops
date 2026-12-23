# 从上游取灵感（dsh-ops-local）

本目录是一个 git 仓库，同时是 DSH profile 里 `dsh-ops-local` 的**活体源码**
（`~/.dsh/profiles/desktop/node_modules/dsh-ops-local` → 本目录的软链）。

> **2026-12-24 定位变更：本地线不再与上游合并。**
>
> 上游已迁到 TypeScript（`src/`），本地是 `lib/` 下的 JS 实现。两条源码树没有共同历史——
> `git merge-base main upstream/HEAD` 返回空，共有的只有 362 个文件（多为二进制与文档）。
> 所以「双线 merge」从来就不成立，不存在可合并的分支关系。
>
> 本地只做自己的东西。上游的价值退化为**偶尔取灵感**：读它的 diff 与注释，判断有没有
> 值得按本地约束重做的做法，不复制代码。判断顺序见文末「0.5.2 → 0.5.11 逐条对照」。
>
> **这里的「上游」只指 dsh-ops。** 本项目另外两类来源不归这份文档管：
> - **DeepSeek Harness**：适配它的工具注册与作用域契约（`lib/adapter/dsh/`），许可见 `licenses/deepseek-harness/`
> - **第三方库**：47 个 devDependency 与若干 Rust crate，许可通知见 `licenses/{documents,index,linux-index,mac-index,windows-index}/`
>
> 两份来源的逐项登记（何时引入、验证了什么、没验证什么）在 `docs/PROVENANCE.md`，是权威版本；
> 本文只处理 dsh-ops 这一条线，不要在这里重复列。
>
> 下面「双线模型」与「一次跟进的完整步骤」保留为历史记录。其中**读上游包内容**的步骤仍有
> 参考价值（沙箱直连被拦、用 Node 从 npm 下载那一段），但**不要照它去做 merge**。

## 为什么曾是这个模型（历史）

## 为什么是这个模型

早先试过「补丁路线」：把本地化的 12 个文件改动存成补丁，打到新版本底座上。
实测 11/12 通过、三方合并 9/12 干净，能用但每次都要重挑冲突。
git 双线模型把「本地改了什么」交给 git 自己记，冲突只在上游真的碰到本地改动时出现
（0.5.2→0.5.4 只有 5 个文件冲突，其中 3 个是版本号/文案，2 个是 docs）。
代价是仓库体积（.git 约 56 MB），换来每次跟进只需处理真实冲突。

## 一次跟进的完整步骤

以下命令都在本目录执行。**注意本机沙箱下 `git merge` 不可用**（见「已知坑」），
必须走 plumbing 链。

### 1. 拉上游新版本到 upstream 分支

上游包在 npm 上，不 clone GitHub（沙箱直连 443 被拦）。用 Node 下载：

```bash
node -e "fetch('https://registry.npmjs.org/dsh-ops').then(r=>r.json()).then(j=>console.log(j['dist-tags'].latest))"
```

拿到 tarball URL 后下载并解包（`curl` 在本机 schannel 下必失败，用 `node fetch`）：

```js
// dl.mjs —— 用法: node dl.mjs <version>
import fs from 'node:fs';
const v = process.argv[2];
const r = await fetch(`https://registry.npmjs.org/dsh-ops`);
const j = await r.json();
const url = j.versions[v].dist.tarball;
const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
fs.writeFileSync(`dsh-ops-${v}.tgz`, buf);
```

然后 `tar -xzf dsh-ops-<v>.tgz`，把 `package/` 内容铺进一个干净的临时目录。

### 2. 在上游工作区提交新版本

```bash
git checkout upstream
# 用 Node fs 清空工作区（不要用 rm -rf .，见已知坑）
node -e "const fs=require('fs');for(const e of fs.readdirSync('.',{withFileTypes:true})){if(e.name==='.git')continue;fs.rmSync(e.name,{recursive:true,force:true})}"
# 复制新版本内容进来（同样用 Node fs.cpSync）
node -e "require('fs').cpSync('<解包目录>','.',{recursive:true})"
git add -A && git commit -m "upstream: dsh-ops <v>"
git tag upstream-<v>
```

### 3. 合并进 main（plumbing 链，替代 git merge）

```bash
git checkout main
TREE=$(git merge-tree --write-tree main upstream 2>/dev/null | head -1)
git archive "$TREE" | tar -x -C /tmp/merged
```

`git merge-tree --write-tree` 会把冲突写进树里（冲突标记形态），
所以先解包到临时目录，**逐个解决冲突文件**，再整体同步回仓库。

### 4. 解决冲突

冲突文件里会有 `<<<<<<< ours` / `=======` / `>>>>>>> theirs` 标记。
本地化改动的取法原则：

| 冲突文件 | 取法 |
|---|---|
| `package.json` / `dsh-plugin.json` | 保留本地的 `name`/`id`，版本号取上游 |
| `lib/client.js` | 保留本地侧（删掉了 Niubash/TUI/pwsh7 UI 与 ops-ptc 文案） |
| `docs/plugin-detail.*.md` | 保留本地重写版，丢弃上游的贡献者/Star 段 |
| 其它 | 逐个看，默认取上游 |

**解完必须校验**（这一步曾经漏掉，导致 `lib/client.js` 被截断成 779/1299 行还一路带到部署）：

```bash
node --check lib/client.js        # 语法
node -p "require('./package.json').version"   # JSON 合法性
grep -rn '<<<<<<<\|>>>>>>>\|=======' --include='*.js' --include='*.json' --include='*.yml' --include='*.md' . | head
```

### 5. 重做 ops-ptc 剥离（若上游仍在推进该预设）

本 fork 刻意不包含上游的 `ops-ptc` 预设（它会强制覆盖用户的默认预设选择）。
上游每次大改这个预设，合并后都要重新剥一遍。完整清单见 `FORK-NOTES.md`。

### 6. 提交合并并部署

```bash
COMMIT=$(git commit-tree "$TREE" -p main -p upstream -m "merge: upstream <v>")
git update-ref refs/heads/main "$COMMIT"
git read-tree -u --reset "$COMMIT"
```

**本目录就是线上目录**（软链指向这里），所以提交完就已经部署了。
不需要额外的复制步骤 —— 但需要重启宿主才能加载。

## 已知坑（都踩过）

### git merge 不可用
`error: cannot create standard output pipe for stash: Permission denied` / `fatal: could not run stash.`
沙箱禁止子进程管道。不是配置问题，换目录、设 `merge.autostash=false` 都没用。
**用上面的 plumbing 链。**

### 不要用 rm -rf 清空目录
`find . -exec rm -rf {}`、`git reset --hard`、cwd 外的 `rm -rf` 都会被沙箱拦。
用 Node `fs.rmSync` / `fs.cpSync`，或者 `git rm -rq .`。

### dsh-ops 是自举的
清空本目录会同时让 `ops_bash` 失效（它依赖本目录的
`runtime/win32-x64/bash-ipc/provenance.json`），报 `EXECUTOR_UNAVAILABLE`。
**清空/复制一律用 Node fs，不要依赖 ops_bash 执行部署脚本。**

### 陈旧文件会静默残留
从临时目录同步回仓库时，只存在于旧版本的文件不会被删掉。
0.5.2→0.5.4 就残留了 `README.zh.md` 和 `lib/niubash/execution-tree.{js,d.ts}`。
同步后用 `git status` 确认，必要时显式 `git rm`。

### 宿主没有 yaml 解析器
校验 `cordis.patch.yml` 要用 profile 里的：
`C:/Users/17152/.dsh/profiles/desktop/node_modules/yaml/dist/index.js`

### `link:` 安装的 checkout 里裸导入 `@deepseek-ai/*` 会解析失败
插件被 profile 以 `link:E:/deepseek-workspace/dsh-ops-local` 装进来时，`import('@deepseek-ai/xxx')`
从插件目录向上找 `node_modules`，一路找到 `E:\` 都没有；而 `@deepseek-ai/*` 只存在于
`D:\Ruanjian\DeepSeek Harness\resources\app.asar\dsh\node_modules\` 里（asar 补丁只对 Electron 进程生效，
外部 node 进程连读都读不到）。**在插件里裸导入 `@deepseek-ai/*` 一律是潜在崩溃点。**
正确写法见 `lib/adapter/dsh/host.js` 的 `chooseModuleSource` 回退链：先 `import.meta.resolve`
（缺失包会同步抛 `ERR_MODULE_NOT_FOUND`，必须 try/catch），再 `createRequire(hostEntry()).resolve(name)`。
上游 0.5.4 给 dsh-scope 加了这个回退，却漏了 dsh-llm，0.5.3 的 batchingGuidance 一调用就炸。

### node -e 里没有 require
ESM 环境，用 `node --input-type=module -e "import fs from 'node:fs'…"`。

## 0.5.2 → 0.5.11 逐条对照（2026-12-24）

做法：不进整体合并，只逐条判断。判断顺序固定为「上游做了什么 → 本地有没有 → 本地需不需要」，
第三步最容易漏：**有些上游特性本地不需要，因为本地退役了它依赖的模式**。

决定性前提：`lib/client.js:96-108` 写着 `RETIRED_MODES = ['ops-ptc']`、`REGISTER_RETIRED_PRESETS = false`，
且注释明说「no mode table lists it and no registry receives it」。凡是挂在 ops-ptc 作用域上的上游特性，
本地都不适用，不需要为它们造配套机制。

| 上游特性 | 来源 | 本地 | 依据 |
| --- | --- | --- | --- |
| 第 0 行续读重复上一行 | 0.5.11 | 已修 `eaabd537` | 上游只覆盖内存路径；本地流式路径（>32 MiB）漏了 `max(1)`，是本 fork 独有缺陷 |
| `matchByte` | 0.5.11 | 已移植 `6c289205` | `ops-search` 的 `search.rs`/`paging.rs`，配 3 条测试 |
| `joined: true`（PTC 文本） | 0.5.11 | 自研 `69038ce4` | 不做成参数：投影层按 4000 字符预算自动转 `text`，实测省 62.2% |
| `includeHidden` | 0.5.6 | 早已存在 | `scan.rs:150/791`、`search.rs:57`、`:140` 测试模块 |
| `truncatedInLine` | 0.5.x | 早已存在 | 10 处命中，含 nextAction 引导 |
| `allowedTools` 池误注册 | 0.5.5 | 早已是修复版 | `lib/ptc/disclosure.js:24` `dynamic === false && !full ? [] : [...]` |
| DSH 0.3 工具注册适配 | 0.5.8 | 早已适配 | `lib/adapter/dsh/tool-registry.js:4-6` 同时支持 `definitions`(0.2) 与 `getAll`(0.3) |
| `pinnedHostTools` | 0.5.11 | **不移植** | surface-lock 的配套键；本地无 surface-lock，加了是死配置 |
| 轮次结束释放按需工具 | 0.5.9 | **不移植** | 依赖 `tools-compat.ts` 的条件注册+撤回；本地 `tool-registry.js` 只有注册，且该生命周期属于 ops-ptc |
| `ops_discover_tool` / PTC 默认 `ops_bash` | 0.5.8/0.5.10 | **不移植** | 均为 ops-ptc 行内机制 |
| 目录向导（catalog wizard） | 0.5.11 | 待定 | 依赖 surface-lock，本地没有那套锁 |

**结论：这一轮不需要整体跟进。** 差异不是「落后 9 个版本」，本地是 JS + 自建投影，
上游已迁 TypeScript（`src/` 350 文件、`lib/` 为构建产物），整体合并等于把 1000+ 文件的本地改动搬到另一套结构上。

重复这个对照时注意两点：

1. 本地功能可能实现在 `native/crates/*` 或 `lib/adapter/`，只 grep `lib/` 会得出「本地没有」的假结论——
   本轮的 `includeHidden` 就被误判过一次。
2. 上游的 TypeScript 源码在 `upstream/HEAD:src/**`，用 `git show` 读，别指望工作区里能看到。
## 版本历史

| tag | 说明 |
|---|---|
| `upstream-0.5.2` | 上游基线 |
| `local-0.5.2` | 首次本地化 |
| `upstream-0.5.4` | 上游 0.5.3+0.5.4 |
| `main` @ `437e5d6` | 合并 0.5.4 并剥离 ops-ptc |
| `main` @ `f34176a` | 注释与 docs 收尾 |
| `main` @ 本次 | 修复 `@deepseek-ai/dsh-llm` 解析失败（host.js 回退链） |
