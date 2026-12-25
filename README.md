# dsh-ops-local

这是我把 [`dsh-ops`](https://github.com/T-Auto/dsh-ops) 改成日常顺手样子之后的那份代码，以及围绕它的审查记录。上游官方仓库不是这里，本仓库也不发布 npm 包。

## 这是什么，不是什么

- **是**：一个人自用的 fork。以 `link:` 装进本机 DSH profile 直接运行，包名 `dsh-ops-local`，版本 `0.6.0-local.3`。
- **是**：`lib/` 287 个文件、`native/` 190 个 `.rs`、`test/`+`bin/`+`scripts/` 307 个文件，共 **784 个文件逐行读过**的代码，配三本台账和五个门禁。
- **不是**：发行版。不打包、不签名、不承诺 API 稳定，也不接受「装到你机器上能跑」的暗示——只在本机 Windows x64 验证过。
- **不是**：上游的功能说明书。上游能力看[上游仓库](https://github.com/T-Auto/dsh-ops)；本次改写之前的本仓库 README 原貌在 [docs/PREVIOUS-README.md](docs/PREVIOUS-README.md)，一字未动，含它自己对 benchmark 的说明。

## 我改了什么

所有与上游不同的决定都收在一个接缝文件 `lib/local/profile.js` 里，好处是上游合并时只会撞到一个地方，而不是散落各处的删除。

| 改动 | 位置 | 实际效果 |
|---|---|---|
| 退役 `ops-ptc` 预设及其组件 | `RETIRED_MODES` / `RETIRED_COMPONENTS` / `REGISTER_RETIRED_PRESETS = false` | 模式表里不再出现；文件留在树里，合并时不丢形状 |
| 三个开关不再上页面 | `UNEXPOSED_SWITCHES` | `global.forceDefaultOpsPtc`、`tui.enabled` 等继续被解析和默认，只是界面不显示——删键会让已保存的配置失效 |
| `batchingGuidance` 默认除 `minimal` 外全开 | `POLICIES.batchingGuidance` | 上游只给 ops-ptc 预设默认开启 |
| 执行器梯子跟随真实运行时 | `EXECUTOR_OFFERED` / `EXECUTOR_FALLBACK`，配合 `lib/shells/resolve.js` | Windows 上取随包的 Niubash payload，缺失时直接报错而不退回 MSYS；页面把 niubash 与显式 Git Bash 两档都列出来，选哪个就跑哪个 |
| 批量调用的教学判据改读会话 surface | 见 [docs/PREVIOUS-README.md](docs/PREVIOUS-README.md) 中「本分支」那条 | 进程内闩锁换成读会话 surface：压缩折叠掉、宿主重启清零进程状态，都不会让它重复投递 |

## 审查记录（这个仓库真正特别的地方）

代码本身不算特别，特别的是它被逐行读过，而且读的证据留在仓库里。起因很具体：台账（记录「哪几行读过」的 CSV）被整文件重写过两次，每次都因为读取被字节预算截断、写回时少了几十行，而当时的校验脚本仍然报 PASS。

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md)：修掉的 7 个缺陷、判断后又撤回的结论、记录但未改的观察项及不修的理由。
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md)：784 个文件逐个点名，配合三本 CSV 说明「读到哪一行」。
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md)：改哪里、跑什么、什么时候生效，包括换 payload 前必须先停 worker 进程这种从代码里看不出来的前提。
- [docs/coverage/](docs/coverage/)：台账快照，让分母可回滚。

## 目录

| 路径 | 内容 |
|---|---|
| `lib/` | 运行时 JS。`lib/client.js` 是打包产物，别手改；改 `lib/client/*.js` 后重烘 |
| `native/` | Rust：索引、搜索、文档解析、IPC。测试在同目录 `*_tests.rs` |
| `test/local/` | 274 个套件，`node scripts/test-local.mjs` 是总入口 |
| `scripts/` `bin/` | 构建、发布检查、改码门禁 |
| `docs/` | 设计文档 + 审查记录 + 台账快照 |

## 怎么跑

```bash
node scripts/test-local.mjs          # 全量：1299 项，约 50 秒
node bin/build-client.mjs            # 改过 lib/client/*.js 之后重烘
node bin/check-client.mjs            # 校验打包产物与源一致
```

覆盖台账与交付门在**运行这个插件的工作区**里，不在本仓库：`ops-coverage/check.mjs`、`check-js-ranges.mjs`、`check-rust.mjs`、`check-aux.mjs`，加上 `verify.ps1`（11 项交付检查）。原因见 MAINTENANCE.md：它们是围绕「读了多少」的度量，跟插件代码分开演进。

## 状态与边界

- 全量测试：**1299 项 / 1296 通过 / 0 失败 / 3 跳过**。
- 覆盖：`lib` 287 文件 38,884 行、`native` 190 文件 52,002 行、其余 307 文件 30,585 行，合计 **784 文件 121,471 行**，`partial` 与 `unread` 均为 0。
- 只在本机（Windows x64）验证。macOS 侧的 FSEvents 有实现但**没有接进 `MacFsSource`**，Linux 侧同理有未实测路径；这些在台账和报告里标为「未验证」，不当结论用。
- 不发布跑分。上游 README 里那两张 benchmark 截图与本仓库无关，`bench/` 也不随包发布，本仓库无法复算。

## 上游与许可

MIT，版权归 `T-Auto and the dsh-ops contributors`（见 [LICENSE](LICENSE)）。上游仓库 `T-Auto/dsh-ops` 在本仓库里配成 `upstream` 远端并禁用了推送，改动不会流回去。
