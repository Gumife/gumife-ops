# 维护手册

这座插件是活体：`~/.dsh/profiles/desktop/node_modules/dsh-gumife-ops` 是指向本目录的 `link:`。改名、移动、归档都会当场断链。

## 1. 东西都在哪

| 位置 | 是什么 | 能不能手改 |
|---|---|---|
| `lib/` | 运行时 JS，约 287 个文件 | 能。`lib/local/profile.js` 是本 fork 与上游的接缝层：本 fork 决定得不一样的东西（退役模式、未暴露开关、执行器梯子、策略函数）都在这一个文件里 |
| `lib/client/` | 设置页的源模块 | 能 |
| `lib/client.js` | 上面那些源模块的**打包产物** | 不能。改完源跑 `node bin/build-client.mjs` 重烘 |
| `native/crates/` | Rust：索引、搜索、文档解析等，测试在同目录 `*_tests.rs` | 能 |
| `runtime/win32-x64/` | 编译好的 `dsh-ops-worker.exe` | 不手改，由 `scripts/build-native-worker.sh install` 生成 |
| `test/local/` | 264 个套件，`scripts/test-local.mjs` 是总入口 | 能 |
| `docs/AUDIT-COVERAGE.md` | 覆盖台账的覆盖说明；`check-aux` 要求每个读过的文件在这里被点名 | 能 |

## 2. 改一处要做什么

**只改常量/开关（最常见）**：改 `lib/local/profile.js` → 若影响页面则重烘 → 跑 `test/local/client-seam.test.mjs`、`client-baseline`、`client-bundle-drift`。这三个测试会把旧常量钉死，不同步改断言必然红。

**改页面结构**：改 `lib/client/*.js` → `node bin/build-client.mjs` → `node bin/check-client.mjs`（校验模块表、导入映射、导出是否与源一致）→ 同上的三个测试。

**改 Rust**：改 `native/crates/...` → `cargo test`（或 `scripts/build-native-worker.sh test`）→ 要上线则 `scripts/build-native-worker.sh install`。

改任何 `lib/` 文件前先问一句：**运行时真的走这条路径吗**。本轮就栽过——设置页写着用系统 Git Bash，`lib/shells/resolve.js` 实际优先取随包 niubash 且找不到就 fail-closed。只按界面文案改会改错地方。

## 3. 五个门禁，缺一不可

```
node ops-coverage/check.mjs            # 清单 vs 磁盘，打印 audited share
node ops-coverage/check-js-ranges.mjs  # read 必须覆盖 1..N（含末尾无换行的最后一行）
node ops-coverage/check-rust.mjs       # 190 文件 / 52,002 行
node ops-coverage/check-aux.mjs        # 306 文件，且必须在 AUDIT-COVERAGE.md 被点名
powershell -File verify.ps1            # 交付门：PASS: 11 checks
```

全量测试：`cd dsh-gumife-ops && node scripts/test-local.mjs`（1296 项，约 50 秒）。

## 4. 台账纪律（踩过两次，都是静默丢行）

- **只追加，或按 path 整行替换。绝不读回整个 CSV 再写回**：字节预算会截断读取，写回就少行，而 `check-js-ranges` 当时仍报 PASS（它只校已存在的行）。两次分别丢了 18 和 20 条。
- `lib/` 文件行数一变，必须同步 `ops-coverage/js-ranges.csv`，否则 `check-js-ranges` 直接 FAIL。算行数用脚本里的 `countLines()`，别用 `wc -l`：末尾无换行的文件会差一行。
- `manifest.csv` 的 `lines` 列现在是**会被对磁盘校验**的。历史上它有 20 行腐烂过（`consumer/registry.js` 记 44、实际 71），而那一列正是合计与份额的分子分母。
- Rust 台账的 source of truth 是 `ops-coverage/build-rust.mjs` 里的 MAP，改它之后按序重建：`node --check ops-coverage/build-rust.mjs` → `node ops-coverage/build-rust.mjs` → `node ops-coverage/gen-rust-ledger.mjs` → `node ops-coverage/check-rust.mjs`。
- `check-aux` 的文件集合来自 `git ls-files`：**新加的文件必须先 `git add`**，否则台账里那一行会被判成 `stale manifest row`，而文件明明存在。
- 收尾把三本 csv 整份复制到 `docs/coverage/`，用 `cmp` 确认一致。

## 5. 改完什么时候生效

- **JS（`lib/`）**：重烘后要刷新页面；宿主缓存过模块就得重启。
- **Rust**：必须先 `Stop-Process -Name dsh-ops-worker -Force` 再替换 payload——运行中的 `.exe` 被映像锁住，直接 `cp` 报 `Device or resource busy`。换完**必须重启宿主**。
- **不要自行重启 DSH**。只有用户明确说重启才重启。

## 6. 提交

这个仓库只覆盖 `dsh-gumife-ops/`。`ops-coverage/` 的四个门禁脚本和 `verify.ps1` 在工作区根，工作区没有 git，**没有版本历史**——改坏了无法回退，改之前先想清楚。

## 6.5 许可义务（唯一会违法的改动面）

上游没有 CONTRIBUTING、SECURITY 或商标条款，fork 不需要额外声明什么。硬约束只有两层：

- **MIT（`LICENSE`）**：所有副本或实质性部分保留版权与许可声明。改名、闭源、商用都可以，署名不能去掉。
- **`NOTICE`**：分发打包运行时才触发，而这个仓库**确实提交了** `runtime/`（341 个文件、166 MB），所以义务是实的：
  - **不可删**：`NOTICE`、`licenses/`、`runtime/win32-x64/niubash` 下的 provenance/校验清单。
  - `gawk`(GPL-3.0-or-later)、`niugit`(GPL-2.0-only) 这类 GPL 组件随二进制分发，必须同时给出许可文本与源码指针。
  - PowerShell 在上游就**不随包分发**，同样不许塞进本仓库。
- 首页必须继续声明「不是上游官方仓库」——MIT 不授予商标权，这句话是唯一防止误解的地方。

删一个 `licenses/` 文件不是「整理目录」，是破坏再分发条件。

## 7. 已知未决

见 `AUDIT-REPORT.md` 的「待决项」与「记录但未改」两节。当前挂着的两条：mac 侧 FSEvents 未接进 `MacFsSource`（M2 特性，不是缺陷）、`ops-win-index` 冷扫描用 `len=0` 表示长度未知（字段是 `u64` 不是 `Option`，改动面大）。
