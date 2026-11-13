# 本地化改动清单（FORK-NOTES）

本文件记录 `main` 相对 `upstream` 分支的**全部**差异。上游发版合并后，
按这份清单复核一遍，确认本地化意图没有在合并中被冲掉。

生成方式（可复跑）：

```bash
cd E:/deepseek-workspace/dsh-ops-local
git diff --name-status upstream main          # 37 改 / 170 删 / 1 增
```

## 总览

| 类别 | 数量 | 说明 |
|---|---|---|
| 修改 | 37 | 本地化改动 + ops-ptc 剥离 |
| 删除 | 170 | 159 个 Niubash 载荷 + 9 个 ops-ptc 相关 + 2 篇 ops-ptc 专文 |
| 新增 | 1 | `.gitignore` |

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

## 二、删除 Niubash 载荷（159 个文件）

`runtime/win32-x64/niubash/` 整目录删除：`niu.exe`、`winuxcmd/bin/bash.exe`、`sh.exe`、
licenses、assets 等。本地版 Bash 直接用系统 Git Bash（`C:\Program Files\Git\bin\bash.exe`）。

**注意**：只删了载荷，`lib/niubash/` 的**代码**还在（`faces.js`、`runtime.js`、`seal.js`、
`prepared-cache.js` 等）。代码在但载荷不在，运行时若真去选 Niubash 执行器会失败 ——
所以 `lib/client/row-form.js` 把 engine 默认值改成了 `'git'` 并去掉了 Niubash 单选。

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

## 五、复核命令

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

# 5. 配置解析器（真实 profile 行）
node --input-type=module -e "
import { resolveMergedConfig } from './lib/settings/merged.js';
import fs from 'node:fs';
const yaml = await import('C:/Users/17152/.dsh/profiles/desktop/node_modules/yaml/dist/index.js');
const arr = yaml.parse(fs.readFileSync('C:/Users/17152/.dsh/profiles/desktop/cordis.patch.yml','utf8'));
const row = arr.find(x => x.id === 'dsh-ops-local');
const out = resolveMergedConfig(row.config);
console.log('sections:', Object.keys(out).join(','));
console.log('minimal/standard/ptc/cordis batchingGuidance:',
  ['minimal','standard','ptc','cordis'].map(m => m+'='+out[m].config.batchingGuidance).join(' '));
console.log('forceDefaultOpsPtc present:', 'forceDefaultOpsPtc' in out.global);
"
```

## 六、宿主版本约束

`package.json` 的 `peerDependencies`：
- `@deepseek-ai/cordis ~4.1.0`
- `@deepseek-ai/dsh >=0.2.2-rc.1 <0.2.3-0`

当前宿主 0.2.2-rc.1，满足。上游发版若抬高这个范围，宿主也得跟着升。
