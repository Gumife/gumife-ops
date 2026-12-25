# 方案：把 Niubash 从包里拿出来，改成按需下载

## 要解决什么

`pnpm pack` 产出 431 MB、解包 933 MB，别人装一次等于下半个 GB。根因不是仓库大，而是两件事叠在一起：

1. `runtime/win32-x64/niubash`（330 文件 / 100 MB）是第三方可移植发行版，原样嵌进了 git 和包；
2. 它的 `winuxcmd` 用 busybox 式硬链接——174 个命令名共享一个 4.6 MB inode。打包器不保留硬链接时，174 个名字各存一份，933 MB 就是这么来的。

同一目录用 GNU tar（保留硬链接）压缩只有 **72 MB**，解包 152 MB。

## 范围

**只动 Niubash。** 四个平台的 worker（11 文件 / 20 MB）留在包里：文件工具靠它，必须开箱可用。

| 项 | 现在 | 目标 |
|---|---|---|
| `pnpm pack` | 431 MB | 约 25 MB |
| 克隆（`--depth 1`） | 134 MB | 约 34 MB |
| `ops_bash` 首次可用 | 解包即用 | 需下载 72 MB 或手动放置 |

其余行为不变：`ops_bash` 仍指向 Niubash，仍不退回 MSYS，显式 `bashPath` 仍可覆盖。

## 改动清单（按依赖顺序）

1. **`lib/provenance.js`**：让校验接受“载荷不在包内”的状态，并支持读到远端清单的 sha256。
2. **新增 `lib/native/niubash-download.js`**：从 Release 拉 `niubash-<version>.tar.gz`，流式解包到 `<DSH_HOME>/dsh-ops/runtime/win32-x64/niubash`，校验 sha256 后才把目录改名就位（先落 `.partial`）。
3. **`lib/shells/resolve.js`**：解析顺序改成 显式 `bashPath` → provisioned 下载位置 → 包内（兼容旧装法）→ 系统 Git Bash；`niubash` 这一级的来源要记进状态。
4. **失败路径**：载荷缺失时 `ops_bash` 报可操作的错误（给出下载命令、手动放置路径、以及“文件工具不受影响”），不是笼统的 `SHELL_UNAVAILABLE`。
5. **`lib/shells/disk/status.js`、`cli/report.js`、`cli/cache-reclaim.js`**：把新目录算进统计与回收，否则回收点了没反应。
6. **`package.json` 的 `files`**：去掉 `runtime/win32-x64/niubash`；`.gitignore` 加上下载位置。
7. **`bin/native-runtime.mjs`**：增加 `--niubash` 目标，产出 Release 用的 tar.gz（用 GNU tar，保留硬链接）并写 sha256 到清单。
8. **测试**（每个都要能变红）：载荷缺失 → 明确错误且 `ops_bash` 不可用、文件工具仍可用；sha 不符 → 拒绝就位并保留旧载荷；已在位 → 不再下载；`.partial` 残留 → 下次启动清理。

## 风险

- **R1 首次要联网**：只影响 `ops_bash`，不影响文件工具。缓解：错误信息给出下载地址与手动放置路径，且缓存后不再下载。
- **R2 许可必须随行**：Niubash / WinuxCmd / rubash 是 MIT，`NOTICE`、`licenses/`、`provenance.json` 要一起进 Release 资产，并在下载后落到本地。删许可就是破坏再分发条件。
- **R3 别删历史**：`.git` 的 111 MB（pack 67.9 MB）不会因为 `git rm --cached` 变小，老提交里还有这 330 个文件。真要瘦必须 `git filter-repo` 重写历史并强推——**本方案不做**，单独决定。

## 不做什么

- 不动 worker 的随包策略；
- 不重写 git 历史；
- 不引入 npm 发布流程（包里 25 MB 之后是否发 npm 是另一个决定）。

## 临时替代（不改代码）

急着给别人用时，可以先用 GNU tar 打 Release 资产：`tar -czf niubash-win32-x64.tar.gz -C runtime win32-x64`，72 MB，收件人解包到 `runtime/` 即可。它不解决 npm 不可发的问题，但比 431 MB 好一个量级。

## 完成判据

- `pnpm pack` 后的 tgz < 30 MB，解包 < 60 MB；
- 干净环境里 `ops_bash` 首次调用给出可操作提示，下载后可用；
- 文件工具在载荷缺失时仍全绿；
- `check` / `check-js-ranges` / `check-rust` / `check-aux` / `verify.ps1` 全 PASS。