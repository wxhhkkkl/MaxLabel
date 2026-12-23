// 可选：用 Virbox Protector 对原生读锁桥接 DLL 加壳/字符串加密/反调试。
// 需要在环境中提供开发商账号（或本地母锁）凭据，且仅在显式配置时执行：
//   MAXLABEL_VIRBOX_PROTECTOR       virboxprotector_con.exe 路径（默认 SDK 安装路径）
//   MAXLABEL_VIRBOX_PROTECTOR_USER  开发商账号 / 本地母锁 PIN
//   MAXLABEL_VIRBOX_PROTECTOR_PASSWORD
//   MAXLABEL_VIRBOX_PROTECTOR_MODE  cloud（默认）| local
//   MAXLABEL_REQUIRE_PROTECT=1      发布构建要求必须加壳，缺少凭据/失败直接报错
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const dllPath = path.join(appRoot, 'native', 'virbox', 'MaxLabelDongle.dll')
const defaultTool = 'D:/virboxsdk/senseshield/sdk/Tool/VirboxProtect/bin/virboxprotector_con.exe'

const PROTECT_OPTIONS = [
  '--pack=1',
  '--str-enc=1',
  '--detect-dbg=1',
  '--imp-protect=1',
  '--ignore-unsupported=1'
]

function protectVirbox() {
  const requireProtected = process.env.MAXLABEL_REQUIRE_PROTECT === '1'
  const tool = process.env.MAXLABEL_VIRBOX_PROTECTOR || (fs.existsSync(defaultTool) ? defaultTool : '')
  const user = process.env.MAXLABEL_VIRBOX_PROTECTOR_USER || ''
  const password = process.env.MAXLABEL_VIRBOX_PROTECTOR_PASSWORD || ''
  const mode = process.env.MAXLABEL_VIRBOX_PROTECTOR_MODE || 'cloud'
  if (!tool || !user || !password) {
    const message = '[protect-dongle] 未配置 Virbox Protector 凭据（MAXLABEL_VIRBOX_PROTECTOR_USER/PASSWORD），跳过加壳'
    if (requireProtected) throw new Error(message)
    console.warn(message)
    return false
  }
  if (!fs.existsSync(dllPath)) throw new Error('缺少待加壳的 ' + dllPath)
  const output = dllPath + '.protected'
  fs.rmSync(output, { force: true })
  execFileSync(tool, [
    dllPath,
    ...PROTECT_OPTIONS,
    '-c', mode,
    '-u', user,
    '-p', password,
    '-o', output
  ], { cwd: appRoot, stdio: 'inherit', windowsHide: true })
  if (!fs.existsSync(output)) throw new Error('Virbox Protector 未生成输出文件')
  const head = fs.readFileSync(output).subarray(0, 2)
  if (head[0] !== 0x4d || head[1] !== 0x5a) throw new Error('Virbox Protector 输出不是有效 PE 文件')
  fs.copyFileSync(output, dllPath)
  fs.rmSync(output, { force: true })
  console.log('[protect-dongle] 已加壳 ' + dllPath)
  return true
}

if (require.main === module) {
  try {
    protectVirbox()
  } catch (error) {
    console.error('[protect-dongle] 加壳失败：' + (error && error.message ? error.message : error))
    process.exit(1)
  }
}

module.exports = { protectVirbox }
