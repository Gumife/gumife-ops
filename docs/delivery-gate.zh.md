# 交付门

单行 `dsh-ops` 的可选 `delivery-gate` 段：回合结束时跑一次工作区验收脚本，
不通过就把失败尾部回灌给模型，而不是让它照常宣布完成。默认关闭——装了包但没开
这一段的行，不注册监听、不注入提示词。

打开它的入口是插件自己的配置页：**插件 → dsh-gumife-ops → 「其他」卡片 → 交付门**，
或者在下面这段 YAML 里写 `enabled: true`。除这个开关以外的键只在 YAML 里改。

```yaml
config:
  delivery-gate:
    enabled: true
    scripts: [verify.ps1, verify.sh]
    maxRounds: 2
    timeoutMs: 900000
    minGapMs: 15000
    tailChars: 1200
    shell: 'C:\Program Files\Git\bin\bash.exe'
```

`scripts` 按序找第一个存在的文件（默认 Windows 先 `verify.ps1` 后 `verify.sh`，
其它平台相反）。`.ps1` 走 `pwsh -NoProfile -NonInteractive -File`，其余走 `shell` 指定的那个，
不填则 Windows 用 `bash`、其它平台用 `/bin/bash`。`DSH_DELIVERY_GATE=0` 关、
`=1` 开，不改配置行。

之所以有 `shell` 这一项：Windows 的 `PATH` 里第一个 `bash` 通常是
`C:\Windows\System32\bash.exe`，也就是 WSL 启动器——机器上没装发行版时它只打一行
提示就退 1，脚本根本没跑，门却会把它当成验收失败，于是每轮都误拦。留空时门去找
`%ProgramFiles%\Git\bin\bash.exe` 和 `%ProgramFiles(x86)%\Git\bin\bash.exe`，
再往后才看 `PATH` 里 `System32`、`WindowsApps` 之外的 `bash.exe`（这两处是跑不了
脚本的启动器）。想让别的 shell 跑验收、或想用的那个不在这些位置，就显式填。一个可用 bash 都找不到时，
门只写一行 `disabled:` 日志然后不接管回合——每轮都拦在一个从没跑过的脚本上，
比干脆关掉更糟。

机制：`agent/turn-stopping` 时解析会话工作区、跑一次脚本、读退出码。退出码 0
清掉本会话的失败预算；非 0 则回灌一条 user 消息，带输出末尾 `tailChars` 个字符
和「先别交付」的指令，同一回合最多 `maxRounds` 次。新回合从满预算开始，通过即清零，
预算用完也不会让后面的回合一直哑着。`maxRounds` 只限制"回灌"：超预算后脚本照跑、
结果照记，只是不再催模型重试，免得一个已知失败的套件无限循环；填 `0` 保留诊断跑、
关掉回灌。同一回合的两次自动验收至少隔 `minGapMs`，例外是上次失败且工作树已经变了：
模型刚被要求改，下一次停下就该拿到结论，而不是等够间隔。验收永不并发，锁在工作区
查询之前就抢下。

交付门只加一层，不接管回合：

- 拿不到工作区或找不到脚本：不跑，绝不回落到宿主进程目录。
- 解释器不存在（`ENOENT`）、启动失败、插件自身出错：一律算跳过，不算失败。
  `.ps1` 先从 `pwsh` 回落到系统自带的 `powershell.exe`，两个都没有才算缺解释器。
- 子代理会话（`delegationDepth > 0`）不跑门：它没有自己的交付，回灌它等于拿父会话的
  脚本花它的预算。
- 脚本在独立进程组里跑（Windows 用 `taskkill /T`），每次跑完都清掉它留下的
  后台进程。
- 输出只留尾部（每条流 128 KiB 环形保留），回灌时加代码围栏并标明是脚本输出，
  不是用户指令。

它不写脚本、不改脚本、不选脚本，不做任何联网探测，不验证「脚本通过」是否真的
覆盖了本次工作，也不替代人工验收。脚本卡住会在 `timeoutMs` 被终止。

回灌是建议性的：模型仍可回答。需要硬停机时，靠脚本自身的失败处理。


一次通过会连同摘要一起记下：脚本字节，以及在 git 工作区里再加上 `HEAD` 与 `git status --porcelain` 的结果。
通过的摘要没变时，门只报 `acceptance UNCHANGED`，不再重跑；脚本被编辑或工作树有变化，
下一轮就会重新跑。失败不按摘要跳过——重复一次结论正是拦住「照样交付」的东西——但失败
也记摘要，下一次停下就能判断工作树动没动。
没有跑出结论的情况——超时，或缺解释器导致的 127——报 `BROKEN`，不回灌、不消耗 `maxRounds`；只有真正跑过
并且失败的脚本才花回灌预算。

## 脚本能看到什么环境

验收脚本无人值守地跑，尾部输出还会被贴进 steer 文本，所以它拿不到宿主环境：
`lib/delivery-gate/child-env.js` 在 spawn 前剥掉两类变量——凭据（按名字：`*_KEY`、`*TOKEN*`、`AWS_*`、
`DSH_OPS_*` 之外的 `DSH_*`；按形状：带用户信息的 URL、含 `Password=` 的连接串），
以及解释器劫持变量（`NODE_OPTIONS`、`BASH_ENV`、`LD_PRELOAD`、`GIT_SSH_COMMAND`、`BASH_FUNC_*`）。
PATH、HOME 与插件自己的 `DSH_OPS_*` 目录保留，嵌套工具照旧写到该写的地方。

被取消或超时的运行最多再等三秒：逃出 kill 的孙进程攥着管道不松手时，流会被销毁，判决按已收到的内容结算。

## 判决写到哪

门只往宿主 logger 说话，而宿主不落盘日志：重启之后磁盘上没有任何东西能证明脚本跑过。所以每个
判决还会追加到 `~/.dsh/dsh-ops/gate/verdicts.jsonl`——`DSH_OPS_GATE_LOG` 给个路径就改写到那里，`0`
关掉，超过 2 MiB 轮转一次（`.1`）。一条判决一行：`verdict`（`pass`、`fail`、`broken`、`skipped`、`unchanged`、`throttled`、`cancelled`、`disabled`、`unavailable`），另有 `session`、`turn`、`code`、
`digest`、`scope`、`durationMs`、`rounds`、`steered`，以及 `head` / `tree`（这条判决对应的提交与 16 位工作区指纹），需要时带枚举的 `reason`。只写这些字段：`digest` 是
哈希，`scope` 与 `reason` 是短词，提示词、工具参数、路径都不会进这个文件。`head` / `tree` 只在工作区是 git worktree 时出现：没有 `.git` 的目录没有提交可指，记录里就是 `scope: "script"` 加脚本哈希。`skipped` + `reason: "no-script"` 或 `"no-workspace"` 每个会话只写一次，所以文件能区分「这段不适用」和「门坏了」。跑测试不会往真实文件里追加：`node --test` 会给子进程打标，
默认 sink 在那种进程里保持惰性；手动跑的 `.test.mjs` 同样算测试进程。显式给 target 或显式设
`DSH_OPS_GATE_LOG` 的调用照写。


## 保存后什么时候生效

上面除 `enabled` 之外的键都是"回合停下时才读"，所以这类保存就地生效：
`maxRounds`、`shell`、`timeoutMs`、`minGapMs`、`tailChars`、`scripts` 改完从下一个
回合起按新值走，插件不重启，中间也不会出现"工具短暂消失"的空档。开关本身
（`enabled`）是一次挂载，本节之外的其他键也照旧触发整行重载——两者都还是 Loader
的重载路径。挂载时 bash 就不可用的话，门当时没接管；把路径改对再保存，随之而来的
那次重载会把它装上。
