const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

/**
 * 026：把 Virbox 精锐5 运行时 DLL 与配置准备到 native/virbox/（electron-builder extraResources）。
 *
 * 凭据来源（按优先级）：
 * 1. 环境变量 MAXLABEL_VIRBOX_API_PASSWORD / MAXLABEL_VIRBOX_LICENSE_ID
 * 2. 同工作区商城的 .env（../../maxLabelMall/.env 中的 Virbox_API_Secret）
 * 3. 已存在的 native/virbox/config.json
 *
 * DLL 来源：MAXLABEL_VIRBOX_DLL_DIR，默认 D:/virboxsdk/senseshield/sdk/API/C/dll/x64
 * 注意：native/virbox/ 已加入 .gitignore，不提交 SDK 二进制与密码。
 */

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, 'native', 'virbox')

function parseEnvFile(file) {
  const env = {}
  try {
    for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
      const match = line.match(/^\s*([^#=\s]+)\s*=\s*(.*)\s*$/)
      if (match) env[match[1].trim()] = match[2].trim()
    }
  } catch {
    // ignore
  }
  return env
}

function readExistingConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(outDir, 'config.json'), 'utf-8'))
  } catch {
    return {}
  }
}

const siblingEnv = parseEnvFile(path.resolve(appRoot, '../../maxLabelMall/.env'))
const existing = readExistingConfig()

const dllDir = (process.env.MAXLABEL_VIRBOX_DLL_DIR || 'D:/virboxsdk/senseshield/sdk/API/C/dll/x64').replace(/[\\/]+$/, '')
const apiPassword = process.env.MAXLABEL_VIRBOX_API_PASSWORD
  || siblingEnv.Virbox_API_Secret
  || existing.apiPassword
  || ''
const licenseId = Number(process.env.MAXLABEL_VIRBOX_LICENSE_ID || existing.licenseId || 20261208)

if (!apiPassword) {
  console.error('[prepare-virbox] 缺少 Virbox API 密码（MAXLABEL_VIRBOX_API_PASSWORD 或 ../maxLabelMall/.env 的 Virbox_API_Secret）')
  process.exit(1)
}
if (!fs.existsSync(path.join(dllDir, 'slm_runtime.dll'))) {
  console.error(`[prepare-virbox] 找不到 ${path.join(dllDir, 'slm_runtime.dll')}（请设置 MAXLABEL_VIRBOX_DLL_DIR）`)
  process.exit(1)
}

fs.mkdirSync(outDir, { recursive: true })
const files = ['slm_runtime.dll', 'ssc_service.dll', 'libeay32.dll', 'libx509.dll']
for (const file of files) {
  const source = path.join(dllDir, file)
  if (!fs.existsSync(source)) {
    console.error(`[prepare-virbox] 缺少依赖 DLL：${source}`)
    process.exit(1)
  }
  fs.copyFileSync(source, path.join(outDir, file))
}
fs.writeFileSync(path.join(outDir, 'config.json'), JSON.stringify({
  apiPassword,
  licenseId: Number.isFinite(licenseId) && licenseId > 0 ? Math.trunc(licenseId) : 20261208
}, null, 2) + os.EOL, 'utf-8')

const leaked = files.filter((file) => fs.readFileSync(path.join(outDir, file)).includes(Buffer.from(apiPassword)))
if (leaked.length) {
  console.warn('[prepare-virbox] 注意：DLL 中已包含该密码/开发者标识')
}
console.log(`[prepare-virbox] 已准备 ${outDir}（${files.join(', ')}）`)
