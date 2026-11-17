// Local regression: hideOfficialTools must also reach the PTC preset.
//
// The PTC plan carries nativeFiles:false, so its file replacements never arrive
// through the reviewed catalogue path; they are contributed from the publication's
// own servability. This suite pins that matrix without a host.
import { modeReplacementTargets, replacementTargets } from '../../lib/presets/builtin.js'
import { resolveModeConfig } from '../../lib/presets/config.js'
import { ptcFileTargets } from '../../lib/consumer/replacements.js'
import { PTC_RESIDENT_TOOLS } from '../../lib/capabilities/registry.js'
import { OFFICIAL_REPLACEMENTS } from '../../lib/official-tool-catalog.js'

let pass = 0
let fail = 0
function check(name, cond, detail) {
  if (cond) { pass = pass + 1; console.log('PASS ' + name) }
  else { fail = fail + 1; console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)) }
}
const cfg = (raw, mode) => resolveModeConfig(raw, mode)
const ptc = (raw) => modeReplacementTargets(cfg(raw, 'ptc'), 'ptc')
// This suite is about the file trio; the pwsh names ride the same map on win32.
const FILE_NAMES = ['read', 'glob', 'grep']
const files = (map) => FILE_NAMES.filter((n) => map.has(n)).sort().join(',')
const shellNames = (map) => ['pwsh', 'pwsh_persistent'].filter((n) => map.has(n)).sort().join(',')

check('H1 目录里 read/glob/grep 的对应项就是 ops_ 三件', OFFICIAL_REPLACEMENTS.read === 'ops_inspect_local_file' && OFFICIAL_REPLACEMENTS.glob === 'ops_glob' && OFFICIAL_REPLACEMENTS.grep === 'ops_grep', OFFICIAL_REPLACEMENTS)
check('H2 PTC 常驻文件 API 只有 inspect_local_file（说明为什么 resident 分支必须单列）', PTC_RESIDENT_TOOLS.join(',') === 'inspect_local_file', PTC_RESIDENT_TOOLS)
const d = cfg({}, 'ptc')
check('H3 PTC 默认行：hideOfficialTools 真、动态加载开、常驻开、allowedTools 不含常驻项', d.hideOfficialTools === true && d.dynamicTools === true && d.residentTools === true && !d.allowedTools.includes('inspect_local_file'), { hide: d.hideOfficialTools, dyn: d.dynamicTools, res: d.residentTools, has: d.allowedTools.includes('inspect_local_file') })
const k4 = ptc({})
check('H4 修好后 PTC 默认把 read/glob/grep 全部纳入替换', files(k4) === 'glob,grep,read', [...k4])
check('H5 三件都指向 ops_ 对应项', k4.get('read') === OFFICIAL_REPLACEMENTS.read && k4.get('glob') === OFFICIAL_REPLACEMENTS.glob && k4.get('grep') === OFFICIAL_REPLACEMENTS.grep, [...k4])
const k6 = ptc({ dynamicTools: false })
check('H6 关掉动态加载 -> 只有常驻的 read 可服务，glob/grep 保留官方', files(k6) === 'read', [...k6])
const k7 = ptc({ residentTools: false })
check('H7 关掉常驻 -> 只有 glob/grep 可服务，read 保留官方', files(k7) === 'glob,grep', [...k7])
const k8 = ptc({ allowedTools: ['glob'] })
check('H8 allowedTools 只留 glob -> read(常驻)+glob，grep 保留官方', files(k8) === 'glob,read', [...k8])
const k9 = ptc({ hideOfficialTools: false })
check('H9 hideOfficialTools 关 -> PTC 不贡献任何文件隐藏目标', files(k9) === '', [...k9])
const k10 = modeReplacementTargets(cfg({ hideOfficialTools: false, hidePwsh: true }, 'ptc'), 'ptc', 'win32')
check('H10 hideOfficialTools 关 + hidePwsh 开(win32) -> 只隐藏 pwsh 两名，文件官方全留', files(k10) === '' && shellNames(k10) === 'pwsh,pwsh_persistent', [...k10])
const k11 = ptc({ dynamicTools: false, residentTools: false })
check('H11 无可服务对应项时一件文件工具都不隐藏（不制造不可用工作流）', files(k11) === '', [...k11])
const p12 = ptcFileTargets(PTC_RESIDENT_TOOLS, { resident: false, dynamic: false })
check('H12 ptcFileTargets 直接调用：两个开关都关 -> 空', p12.size === 0, [...p12])
const p13 = ptcFileTargets(['glob'], { resident: true, dynamic: false })
check('H13 ptcFileTargets 直接调用：只常驻 -> read', files(p13) === 'read' && p13.size === 1, [...p13])
const std = modeReplacementTargets(cfg({}, 'standard'), 'standard')
check('H14 standard 模式行为未变（nativeFiles 路径照旧）', files(std) === 'glob,grep,read', [...std])
const cord = modeReplacementTargets(cfg({}, 'cordis'), 'cordis')
check('H15 cordis 模式行为未变', files(cord) === 'glob,grep,read', [...cord])
const min = modeReplacementTargets(cfg({}, 'minimal'), 'minimal')
check('H16 minimal 模式仍不发文件工具', files(min) === '', [...min])
check('H17 旧导出 replacementTargets 保持原语义（外部调用方不受影响）', replacementTargets('ptc', 'win32', false).size === 0, [...replacementTargets('ptc', 'win32', false)])
const stdMin = modeReplacementTargets(cfg({ hideOfficialTools: false }, 'standard'), 'standard')
check('H18 standard 关掉 hideOfficialTools -> 空', files(stdMin) === '', [...stdMin])
check('H19 PTC 默认行里 pwsh 两名照旧映射到 ops_bash（shell 侧未被扰动）', k4.get('pwsh') === 'ops_bash' && k4.get('pwsh_persistent') === 'ops_bash', [...k4])
check('H20 本机默认 hidePwsh 与 bash 都为真 -> PTC 默认确有 shell 影子', cfg({}, 'ptc').hidePwsh === true && cfg({}, 'ptc').bash === true, { hidePwsh: cfg({}, 'ptc').hidePwsh, bash: cfg({}, 'ptc').bash })

console.log('--- hide-official-targets ' + pass + '/' + (pass + fail))
process.exit(fail === 0 ? 0 : 1)
