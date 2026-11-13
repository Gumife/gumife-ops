# 跟进上游（dsh-ops-local 维护手册）

本目录是一个 git 仓库，同时是 DSH profile 里 `dsh-ops-local` 的**活体源码**
（`~/.dsh/profiles/desktop/node_modules/dsh-ops-local` → 本目录的软链）。
双线模型：`upstream` 分支只放纯净上游，`main` 分支是本地化版，上游发版后在 `main` 上合并。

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

## 版本历史

| tag | 说明 |
|---|---|
| `upstream-0.5.2` | 上游基线 |
| `local-0.5.2` | 首次本地化 |
| `upstream-0.5.4` | 上游 0.5.3+0.5.4 |
| `main` @ `437e5d6` | 合并 0.5.4 并剥离 ops-ptc |
| `main` @ `f34176a` | 注释与 docs 收尾 |
| `main` @ 本次 | 修复 `@deepseek-ai/dsh-llm` 解析失败（host.js 回退链） |
