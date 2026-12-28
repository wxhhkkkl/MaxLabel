const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { buildDongleCore } = require('./build-dongle-core.cjs')
const { protectVirbox } = require('./protect-dongle-core.cjs')

/**
 * 026：把 Virbox 精锐5 运行时 DLL 准备到 native/virbox/（electron-builder beforePack）。
 *
 * 凭据来源（按优先级）：
 * 1. 环境变量 MAXLABEL_VIRBOX_API_PASSWORD / MAXLABEL_VIRBOX_LICENSE_ID
 * 2. 同工作区商城的 .env（../../maxLabelMall/.env 中的 Virbox_API_Secret）
 * 3. 旧的 native/virbox/config.json（仅用于迁移，准备成功后删除明文密码）
 * 4. 已生成的 native/virbox/virbox_secret.generated.h（无需重新提供密码）
 *
 * API 密码不再以明文 config.json 随包发布：生成混淆头文件后编进 MaxLabelDongle.dll，
 * 该 DLL 与厂商运行时 DLL 一起打进 app.asar（受 asar 完整性 fuse 保护）。
 *
 * DLL 来源：MAXLABEL_VIRBOX_DLL_DIR，默认 D:/virboxsdk/senseshield/sdk/API/C/dll/x64
 */

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, 'native', 'virbox')
const secretHeader = path.join(outDir, 'virbox_secret.generated.h')
const legacyConfig = path.join(outDir, 'config.json')
const VIRBOX_FILES = ['slm_runtime.dll', 'ssc_service.dll', 'libeay32.dll', 'libx509.dll']
const PASSWORD_LENGTH = 16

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
    return JSON.parse(fs.readFileSync(legacyConfig, 'utf-8'))
  } catch {
    return {}
  }
}

function passwordBytes(password) {
  const value = String(password ?? '').trim()
  if (/^[0-9a-fA-F]{32}$/.test(value)) {
    return Array.from({ length: PASSWORD_LENGTH }, (_, i) => parseInt(value.slice(i * 2, i * 2 + 2), 16))
  }
  const source = Buffer.from(value, 'utf-8')
  const bytes = new Array(PASSWORD_LENGTH).fill(0)
  for (let i = 0; i < PASSWORD_LENGTH; i += 1) bytes[i] = source[i] ?? 0
  return bytes
}

function writeSecretHeader(password, licenseId) {
  const bytes = passwordBytes(password)
  const key = Array.from(crypto.randomBytes(PASSWORD_LENGTH))
  const obfuscated = bytes.map((value, index) => (value ^ key[index]) & 0xff)
  const format = (values) => values.map((value) => '0x' + value.toString(16).padStart(2, '0')).join(', ')
  const content = [
    '// 自动生成，请勿提交：Virbox API 密码（混淆）与 licenseId。',
    '#pragma once',
    `static const unsigned char MAXLABEL_VIRBOX_PW_OBF[${PASSWORD_LENGTH}] = { ${format(obfuscated)} };`,
    `static const unsigned char MAXLABEL_VIRBOX_PW_KEY[${PASSWORD_LENGTH}] = { ${format(key)} };`,
    `static const unsigned int MAXLABEL_VIRBOX_LICENSE_ID = ${licenseId}u;`,
    ''
  ].join('\n')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(secretHeader, content, 'utf-8')
}

const siblingEnv = parseEnvFile(path.resolve(appRoot, '../../maxLabelMall/.env'))
const existing = readExistingConfig()

const targetArch = process.env.MAXLABEL_VIRBOX_ARCH === 'ia32' ? 'ia32' : 'x64'
const dllDir = (process.env.MAXLABEL_VIRBOX_DLL_DIR || `D:/virboxsdk/senseshield/sdk/API/C/dll/${targetArch === 'ia32' ? 'x86' : 'x64'}`).replace(/[\\/]+$/, '')
const apiPassword = process.env.MAXLABEL_VIRBOX_API_PASSWORD
  || siblingEnv.Virbox_API_Secret
  || existing.apiPassword
  || ''
const licenseId = Number(process.env.MAXLABEL_VIRBOX_LICENSE_ID || existing.licenseId || 20261208)

if (!fs.existsSync(path.join(dllDir, 'slm_runtime.dll'))) {
  console.error(`[prepare-virbox] 找不到 ${path.join(dllDir, 'slm_runtime.dll')}（请设置 MAXLABEL_VIRBOX_DLL_DIR）`)
  process.exit(1)
}

fs.mkdirSync(outDir, { recursive: true })
const passwordHex = String(apiPassword).trim().length === 32 && /^[0-9a-fA-F]{32}$/.test(String(apiPassword).trim())
  ? Buffer.from(String(apiPassword).trim(), 'hex')
  : null

for (const file of VIRBOX_FILES) {
  const source = path.join(dllDir, file)
  if (!fs.existsSync(source)) {
    console.error(`[prepare-virbox] 缺少依赖 DLL：${source}`)
    process.exit(1)
  }
  fs.copyFileSync(source, path.join(outDir, file))
}

if (apiPassword) {
  writeSecretHeader(apiPassword, Number.isFinite(licenseId) && licenseId > 0 ? Math.trunc(licenseId) : 20261208)
} else if (!fs.existsSync(secretHeader)) {
  console.error('[prepare-virbox] 缺少 Virbox API 密码（MAXLABEL_VIRBOX_API_PASSWORD 或 ../maxLabelMall/.env 的 Virbox_API_Secret）')
  process.exit(1)
}

try {
  buildDongleCore(targetArch)
  protectVirbox()
} catch (error) {
  console.error('[prepare-virbox] 构建/加壳 MaxLabelDongle.dll 失败：' + (error && error.message ? error.message : error))
  process.exit(1)
}

if (passwordHex) {
  const leaked = VIRBOX_FILES.filter((file) => fs.readFileSync(path.join(outDir, file)).includes(passwordHex))
  if (leaked.length) {
    console.warn('[prepare-virbox] 注意：DLL 中已包含该密码/开发者标识')
  }
}
// 明文密码不再保留在磁盘上（原生桥接已编入混淆后的凭据）。
if (fs.existsSync(legacyConfig)) fs.rmSync(legacyConfig, { force: true })
fs.writeFileSync(path.join(outDir, 'build-info.txt'),
  `licenseId=${Number.isFinite(licenseId) && licenseId > 0 ? Math.trunc(licenseId) : 20261208}${os.EOL}files=${VIRBOX_FILES.join(',')}${os.EOL}`,
  'utf-8')
console.log(`[prepare-virbox] 已准备 ${outDir}（${VIRBOX_FILES.join(', ')} + MaxLabelDongle.dll）`)
