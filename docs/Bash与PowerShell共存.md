# Bash 与 PowerShell 共存

English: [Bash and PowerShell coexistence](shell-coexistence.md).

`ops_bash` 是独立的 Bash 命令工具。Windows 上由插件选定的本机 bash 执行（见下文「Windows 上跑的是哪个 bash」），不是 Linux、WSL 或 PowerShell；不会改写宿主 OS。内置预设默认仅在 Bash 替代工具可调用时隐藏宿主 PowerShell。

## 默认值与显式选择

- 内置 preset 默认开启 Bash 和 `hidePwsh`；自定义 preset 的 `hidePwsh` 仍默认关闭，不随 `replaceOfficial` 文件工具设置推导。
- `global.hidePwsh` 仍默认开启，但只是允许隐藏的总闸。只有 preset 的隐藏开关开启、总闸允许、Windows 当前 Agent 确实可调用 Bash 且未开启 pwsh7 联动时，才隐藏 `pwsh` 和 `pwsh_persistent`。
- 旧配置中显式保存的 `hidePwsh: false` 或 `true` 均被尊重，不静默迁移；总闸显式关闭可阻止隐藏。Bash 路径缺失或权限/宿主服务使 Bash 无法发布时，保留官方 PowerShell fallback；同时提示词会明确说明该槽位不可用并引用解析的 `source` 与 `detail`（含部署侧修复办法），而不是留下一个空段落让模型以为这里本该没有 Bash。
- `other.pwsh7Link` 开启时保留官方 `pwsh`，让 `dsh-win-pwsh7` 继续管理其 PowerShell 版本。未保存此开关时仍按既有规则检测 companion；显式开/关优先，不要求安装 companion 才能共存。OPS 不修改第三方插件、安装顺序或 profile。

## 提示词与执行契约

OPS 在 Bash 槽位顺序注册自己的 `dsh-ops:tool-bash:<consumer>` 段，仅对实际可调用该工具的 Agent 输出。它不注册或覆盖 `tool:pwsh`；原 PowerShell schema 与提示词仍属于宿主。重载、停用与释放会清理 OPS 工具和段落，不重写共享 registry、不污染其它 Agent。

Bash 使用 Bash 引号、`$VAR`、`$(command)`、重定向和管道；每次是新的非 login shell，状态不跨调用保留。`command` 与 `script_path` 二选一，后者指向既有 Bash 脚本。相对 `workdir` 以当前 session 工作目录为基准；Windows 可写 `D:/repo` 或 `/d/repo`，无驱动器的 `/tmp`、`/` 不是 Windows `workdir`。命令内部使用 MSYS 路径并正确引用空格。

权限仍由宿主 session sandbox 与审批决定，不能换 shell 绕过拒绝。`description` 必填。先检查 `kind`：`foreground` 有 `status`、可能为空的 `exitCode`、stdout/stderr 与失败时的 `failure.code/effectState/retry`；`background` / `promoted` 有 `jobId`，不是执行完成。仅有宿主 jobs 时声明后台参数，使用 `job_output` 收集、`job_kill` 停止；没有 jobs 时前台超时会停止命令。输出有界，截断与 spill 路径不表示内容完整。没有退出码不能当成功；effects unknown 先查后置状态，不盲目重复。不伪造 PowerShell 的退出 marker。

回归测试使用真实 Cordis tools / systemPrompt 注册、assemble 和 Bash subprocess，并包含固定版本第三方 bridge（来源与 MIT 许可证见 `test/fixtures/shell-slot-pwsh7/README.md`）；这不是所有未来 companion 版本的兼容保证。没有修改或部署真实 Desktop/Web/profile。

## Windows 上跑的是哪个 bash

Windows 侧解析**从不看环境 `PATH`**：显式 `bashPath` 指向可执行文件就以其为准（指坏了就 fail closed，
不悄悄换一个），否则用插件自带的固定载荷 `runtime/win32-x64/niubash`。机器上装的 Git Bash 或 MSYS
不在这条阶梯里，所以「这个部署给 agent 用哪个 shell」始终是显式的；`dsh-ops ladder` 会打印解析结果与
`source`。

随包载荷是 Niubash 1.5.0——bash 兼容引擎加它自己的 WinuxCmd coreutils，由
`runtime/win32-x64/niubash/provenance.json` 钉住哈希。它是 Windows 安装唯一能保证存在的 bash，
那 100 MB 换的就是这一点。对 agent 干活有两处真实的缺口：

- **有两处功能要在 Windows 的 `TEMP`/`TMP` 下写文件**——进程替换与 `sort`——而且不读 `TMPDIR`：
  它在那里为 `<( … )` 造出 `/dev/fd/N`，它的 `sort` 也一定走临时文件。`TEMP` 可写时两者与 GNU 工具
  无异：`grep hi <(echo hi)`、`diff <(a) <(b)`、`wc -l <(…)`、`sort <(…)` 都正常。`TEMP` 不可用时
  ——沙箱里把 `TEMP` 写成 `/tmp` 这类 POSIX 路径就是这种情况——`<( … )` 报
  `/dev/fd/63: No such file or directory`，`sort` 报 `cannot create temporary file`，两行输入就能触发。
  脚本这样失败时先看 `TEMP`；Git Bash 不受影响，因为它的 GNU `sort` 小输入是内存排序。

同一台机器实测（各十次）：启动 120 ms（随包）对 140 ms（Git Bash）；常驻私有内存 2.0 MB 对
1.4–6.1 MB。其余探针行为一致：`set -euo pipefail`、函数与 `local`、`[[ ]]`、`shopt`、`readarray`、
`printf -v`、here-doc、here-string、`exec` 打开文件描述符、`find -printf`、`stat -c`、`readlink -f`、
`sed -E`、`grep -P`、`sha256sum`、`tar`、`git`（载荷自带 niu-git，用 git-for-windows 源码构建）。
