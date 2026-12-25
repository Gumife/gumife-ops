# dsh-ops-local

> **这是个人自用的东西，是我让 AI 直接改出来的，不是工程作品。**
>
> 这个仓库里的 fork 部分是我的：改哪些、怎么改、留什么，是我的决定，AI 负责动手。反过来，上游原本的那部分代码不是我写的，我也不掌握它的全部实现——所以别把「这个 fork 能跑」当成「底层没问题」。流程是：我觉得某处不顺手 → 让 AI 去改 → 我验收「是不是我想要的样子」，而不是「它在任何情况下都对」。
>
> 所以：**不要用于生产环境，不要当参考实现，不要拿它判断上游质量。** 发现问题**欢迎开 issue**——别人帮我测出来的 bug 是最有用的东西；但我不承诺修，也不接 PR。历史随时可能被强推重写。

这是把 [`dsh-ops`](https://github.com/T-Auto/dsh-ops) 改成我日常顺手样子之后的那份代码。官方仓库不是这里，本仓库也不发布 npm 包。

## 是什么，不是什么

- **是**：一个人的 fork。`link:` 装进本机 DSH profile 直接跑，包名 `dsh-ops-local`，只有我这台机器在用。
- **是**：改完以后被 AI 通读过一遍的代码，读的过程和结论留在仓库里（见「审查记录」）。
- **不是**：发行版。不打包、不签名、不承诺 API 稳定，也不暗示「装到你的机器上能跑」——只在 Windows x64 上验过。
- **不是**：上游的功能说明书。上游能力看[上游仓库](https://github.com/T-Auto/dsh-ops)。

## 改了什么

跟上游不一致的决定都收在一个文件 `lib/local/profile.js` 里，好处是上游合并时只撞一个地方，而不是散落各处的删除。

| 改动 | 位置 | 实际效果 |
|---|---|---|
| 退役 `ops-ptc` 预设及组件 | `RETIRED_MODES` / `RETIRED_COMPONENTS` / `REGISTER_RETIRED_PRESETS = false` | 模式表里不再出现；文件留在树里，合并时不丢形状 |
| 三个开关不再上页面 | `UNEXPOSED_SWITCHES` | 继续被解析和默认，只是界面不显示——删键会让已保存的配置失效 |
| `batchingGuidance` 除 `minimal` 外默认开 | `POLICIES.batchingGuidance` | 上游只给 ops-ptc 预设默认开启 |
| 执行器梯子跟随真实运行时 | `EXECUTOR_OFFERED` / `EXECUTOR_FALLBACK` + `lib/shells/resolve.js` | Windows 上取随包 Niubash payload，缺失直接报错而不退回 MSYS；页面把两档都列出来 |
| 教学判据读会话 surface 而非进程内闩锁 | `ptc/batching-guidance` 相关模块 | 压缩折叠掉、或宿主重启清零进程状态，都不会重复投递 |

## 审查记录（这仓库真正有点用的部分）

起因很具体：记录「哪几行读过」的 CSV 被整文件重写过两次，每次都因为读取被字节预算截断、写回少了几十行，而当时的校验脚本仍然报 PASS。于是把「读过没有」做成了可校验的东西。

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md)：修掉的 7 个缺陷、**判断后又撤回的结论**、记录但未改的观察项及不修的理由。撤回那部分比修好的部分更值得看——它说明这套通读也会错。
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md) + [docs/coverage/](docs/coverage/)：每个文件读到哪一行，可回滚的快照。
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md)：改哪里、跑什么、什么时候生效（含换 payload 前必须先停 worker 这类从代码里看不出来的前提）。

## 怎么用

```bash
node scripts/test-local.mjs    # 全量：1299 项，约 50 秒
node bin/build-client.mjs     # 改过 lib/client/*.js 后重烘（lib/client.js 是产物，别手改）
```

## 状态（都是脚本输出，不是质量证明）

- 全量测试 1299 项 / 1296 通过 / 0 失败 / 3 跳过。
- 覆盖 784 文件 121,471 行（JS 287 / Rust 190 / 其余 307），`partial` 与 `unread` 均为 0。
- macOS 的 FSEvents 有实现但**没接进 `MacFsSource`**，Linux 有未实测路径——报告里标为「未验证」，不当结论用。

## 许可

MIT，版权归 `T-Auto and the dsh-ops contributors`（[LICENSE](LICENSE)）。`runtime/` 里随包分发了 GPL 组件，[NOTICE](NOTICE) 与 `licenses/` 属于再分发条件，不能删。上游仓库在本仓库里配成 `upstream` 远端并禁用推送，改动不会流回去。
