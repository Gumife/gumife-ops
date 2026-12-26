# dsh-gumife-ops

[English](README.en.md) | 中文

把 [`dsh-ops`](https://github.com/T-Auto/dsh-ops) 改成我日常顺手样子的一份自用 fork，用 `link:` 装进本机 DSH profile 直接跑。不发布 npm，改动由 AI 按我的要求完成——不承诺可用性，别用于生产。有问题欢迎开 issue，但我不承诺修，也不接 PR。

## 基线

- **版本**：本地 `0.6.0-local.7`，上游 `main` 当前 `0.5.11`。本地版本号在基线上独立递增，**不等于**上游任一 tag。
- **安装**：只能 `link:` 进 profile。上游文档里的 `npm i dsh-ops` 和插件市场装的是上游包，装不到这份代码。

## 和上游的区别

所有**决策值**都在 `lib/local/profile.js` 一个文件里，上游合并时只撞这一处；决策生效要落到别处实现（比如执行器梯子由 `lib/shells/resolve.js` 解析）。

| 改了什么 | 位置 | 效果 |
|---|---|---|
| 退役 `ops-ptc` 预设及其组件 | `RETIRED_MODES` / `RETIRED_COMPONENTS` / `REGISTER_RETIRED_PRESETS = false` | 注册表不再收到它，文件仍留在树里 |
| 三个开关保留可解析、不上页面 | `UNEXPOSED_SWITCHES` | 删键会让已保存的配置失效，所以只隐藏 |
| `batchingGuidance` 除 `minimal` 外全开 | `POLICIES.batchingGuidance` | 上游只对 ops-ptc 开 |
| 执行器梯子跟随真实运行时 | `EXECUTOR_OFFERED` / `EXECUTOR_FALLBACK` | Windows 默认就是随包 Niubash，设置页现在也这么显示 |
| 批次教学判据改读会话 surface | 见 [PREVIOUS-README.md](PREVIOUS-README.md) | 压缩折叠或宿主重启都不会让它重投 |

## 用起来有什么不同

- **常驻 worker 真的能用**：发布包里的 `runtime/win32-x64` 是**本机构建**的 worker，带 `--serve` 帧协议；上游 `0.5.7` 预编译版 stdin 读到 EOF 才回话，拿不住帧流，常驻执行在每个目标上都退回「每次起一个进程」。省下的是每次约 16 ms（本机 15 次实测：中位 16.3 ms、冷启动 138 ms，`node bin/measure-worker-spawn.mjs`），不是几百毫秒——这个数很容易被说大。
- **教学不会重复投递**：判据读会话 surface，压缩折叠或宿主重启都不会让它再教一遍。
- **设置页与实际一致**：执行器两档都列出来，选哪个就跑哪个。

## 覆盖记录

起因很具体：记录「哪些行读过」的 CSV 被整文件重写过两次，每次都因读取被截断而少几十行，校验脚本当时还报 PASS。于是把「读没读过」做成可校验的东西。

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md)：修掉的缺陷、核对后撤回的判断、故意不动的观察项
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md)：786 个文件逐个点名
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md)：改哪里、跑什么、什么时候生效

数字（脚本输出，不是质量证明）：JS 287 文件 / Rust 191 文件 / 其余 308 文件，共 786 个文件、约 12.2 万行，`partial` 与 `unread` 均为 0；本地套件 1302 项、0 失败。

## 跑起来

```bash
git clone --depth 1 https://github.com/Gumife/gumife-ops.git
cd ~/.dsh/profiles/<profile>   # 先把下面两处改好
pnpm install
```

必须用 **pnpm**，不要用 npm：npm 不认 `link:` 协议，会报 `EUNSUPPORTEDPROTOCOL`。DSH 的运行时目录里自带 pnpm。

**不想克隆就用 Release 页的 `.zip`**（约 14 MB，已含构建好的 worker）：解到任意目录，`link:` 指向它即可——不需要克隆，也不需要 Rust 工具链。

**克隆只给要改代码的人**：仓库不含 `runtime/`（那是构建产物，166 MB 的第三方二进制不该进版本库），所以 clone 之后没有 worker，要先自己产出一份再 stage。`node bin/native-runtime.mjs stage --input <dir> --platform win32-x64`，其中 `<dir>/win32-x64/dsh-ops-worker.exe` 就是 `native/target/release` 里刚构建的那个。

装完自检：

```bash
node bin/dsh-ops.mjs doctor     # 应看到 ok，没有 fail
node bin/dsh-ops.mjs provision-shells --bash --dry-run   # 看 bash 载荷状态；去掉 --dry-run 才会装
```

载荷有两个位置：`provisioned`（`<DSH_HOME>/dsh-ops/shells/niubash`，解析优先用它）与 `bundled`（包内 `runtime/win32-x64/niubash`）。**从 0.6.0-local.3 起包内不再带载荷**——它占 100 MB，且打包时会把 Niubash 里 174 个硬链接的命令名展开成副本，使包从 30 MB 涨到 431 MB。所以 Windows 上装完先跑一次：`node bin/dsh-ops.mjs provision-shells --bash`，它用平台自带的 `curl` 下载压定版本、校验 sha256、暂存后解包到 provisioned 位置。之后不会再下载。文件工具不需要这一步。

然后在 profile 的 `package.json` 里改**两处**，路径换成你 clone 到的位置：

```json
"dependencies": { "dsh-gumife-ops": "link:C:/Users/you/code/gumife-ops" }

"dsh": { "profile": { "bundles": [ "...", "dsh-gumife-ops" ] } }
```

第一处装包，**第二处才启用**：只加依赖不进 `bundles`，插件不会加载，而且不报错。必须是**绝对路径**、正斜杠（反斜杠形式未验证）。改完重启 DSH，然后运行 `node bin/dsh-ops.mjs doctor`，应看到 `9 ok, 0 warn`。

仓库本身约 11 MB（不含载荷），`--depth 1` 仍然有用：完整历史仍有 117 MB。

- **门槛**：DSH `>=0.2.2-rc.1 <0.4.0-0`、Node `^22.19 || >=24`。不在范围内宿主直接拒载。
- **平台**：win32-x64 / linux-x64 / darwin-arm64 / darwin-x64 都有预编译 worker（随包）；**bash 载荷只有 Windows 有，且不再随包**，装完要跑一次 `provision-shells --bash`。其它平台用系统 bash，找不到时 ops 的 bash 档报缺失，文件工具不受影响。
- **未验证**：只在 Windows x64 上真跑过，也只在这一台机器上。其它平台的 worker 在仓库里但没有实测，换一台机器装也没有实测——这些组合算「存在、未验证」，不当可用承诺。

## 许可

MIT，见 [LICENSE](LICENSE)。`NOTICE` 与 `licenses/` 必读：`runtime/` 随仓库分发第三方二进制，其中 `gawk`、`niugit` 是 GPL，删掉许可或出处就不再满足再分发条件。
