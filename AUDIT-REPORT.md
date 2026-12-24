# dsh-ops 审查报告

日期：2026-12-24。范围：`E:/deepseek-workspace/dsh-ops-local`（活体插件，profile 为 `link:`）。
结论：**修掉 6 个真实缺陷**；已审面 0 剩余缺陷；约 200 个文件、2.9 万行**未逐段读**，不计入完成。

## 方法与口径（先说清楚，再看结论）

「过一遍」= 关键路径逐段读 + 全局模式扫描，不是逐行读完 9 万行。两种记录分开：

| 清单 | 含义 |
|---|---|
| `ops-coverage/js-ranges.csv` | **每文件实际读过的行区间**，86 条（78 read + 8 partial）。这是唯一可引用的覆盖口径。 |
| `ops-coverage/manifest.csv` | 只表示「台账正文提到过这个文件」，287 行全非 unread。**不得单独当作覆盖证据。** |

纪律：任何修复必须能被测试抓住——改完把修复撤掉重跑，看测试是否变红。本轮 6 个修复全部做了这个验证，其中 2 个第一次写的断言是恒真的（`apply:false` 分支里），靠这一步才发现并改正。

## 修掉的缺陷

| 提交 | 位置 | 症状 | 验证 |
|---|---|---|---|
| `8a7d086d` | `execution/files.js` | 结果存储失败被静默吞掉，仅丢失引用 | 单测 + 全量 |
| `7c6cd407` | `cli/doctor.js` | `&&` 应为 `!==`：`bash: 'many'` 这类非布尔缓存值被判为健康 | 撤修复即失败 |
| `20995477` | `kernel/result-cache-gc` | 已结算的空根被再次当回收候选，对已消失目录报 ENOENT，整趟报「失败」 | `apply:true` 用例撤修复即失败 |
| `5e0f09d4` | `panel/collect.js` | 一次瞬时 EACCES 让 `panel.html` 读取 promise 永久 rejected，面板静默停更 | 注入式用例撤修复即失败 |
| `02f60bcb` | `client/detail.js` | 反斜杠路径不匹配，配套插件明明装了却显示未装 | 三例 + 撤修复即失败 |
| `37101186` | `client/locales.js` | 中英字典键集合可能漂移 | 变异加键即失败 |

## 记录但未改（有理由）

- `ops-results/src/spill.rs:154`：`as_object_mut().unwrap()` 假设结果必为对象；`needs_spill` 对超预算标量也成立，但可达性未证。改它要改 spill 语义，属产品决定。
- `client/detail.js` 的 `rebrandPreset` 整段替换上传 preset，而非只改 name/description——侵入性偏高，未动。
- `kernel/result-lifecycle.js` 的 `classifyCleanupFailure` 用正则匹配错误文本（同仓库 `shells/paths.js` 明确反对此做法），仅影响遥测归因。
- `presets/ops-ptc/register.js`(465) 是死代码（`REGISTER_RETIRED_PRESETS=false`）。已补守卫测试：把开关翻真即测试失败，强制先做挂载诊断。

## 已审面（0 剩余缺陷）

`publication/`(17) · `execution/`(19) · `cli/`(22) · `kernel/` · `panel/`(5) · `shells/`(22) · `capabilities/`(11) · `consumer/`(3) · `discovery/`(9) · `settings/`(13) · `presets/`(8) · `integration/`(4) · `projections/`(2) · `client/`(6) · `ptc/`(13) · `delivery-gate/` · `bash-ipc/`(805) · `session-shells/`(558)

## 未读完（如实）

`components/`(15 文件)、`review/`、`tui/`、`niubash/`、`download-guard/`、`providers/`、`local/`，以及 `cli/provision-shells.js`(781)、`cli/cache-reclaim.js`(702) 的正文（仅结构扫描 + 关键函数精读）。

## 复现

```
pwsh -NoProfile -File ./verify.ps1        # PASS: 11 checks
node ops-coverage/check.mjs               # 会同时打印 range record 的数字
node ops-coverage/check-rust.mjs          # Rust 侧 45 条记录，29.8% 行覆盖
```

## 部署提醒（未做，需授权）

JS 与 Rust 改动**需重启 DSH 才在运行中的插件里生效**；Rust 侧尚未重新打包 worker 载荷（`provenance.json` 的 sha256 需同步更新）。
