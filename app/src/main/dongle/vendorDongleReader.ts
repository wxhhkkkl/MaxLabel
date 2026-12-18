import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DongleInvalidReason } from '../../shared/domain/entitlement'
import type { VendorAuthorizationReader } from './dongleReader'
import { resolveVirboxConfig, type VirboxConfig } from './virboxConfig'

/**
 * Virbox 精锐5 厂商读取器（026）
 *
 * 通过已打包的 koffi 加载开发者专属 `slm_runtime.dll`：
 *   slm_init → slm_login(licenseId) → slm_get_info(LOCK_INFO / LICENSE_INFO, JSON)
 *   → slm_check_module(handle, 1) → slm_logout
 * 发布构建只接受真实厂商校验结果；任何失败都返回具体无效原因，绝不回退到卷标/本地文件。
 */

export interface VirboxDongleRaw {
  present: boolean
  valid: boolean
  reason?: DongleInvalidReason
  lockNo?: string
  expiresAt?: string
}

const SS_OK = 0
const SLM_CALLBACK_VERSION02 = 2
const SLM_LOGIN_MODE_AUTO = 0
const INFO_FORMAT_JSON = 2
const INFO_FORMAT_STRUCT = 3
const INFO_TYPE_LOCK = 1
const INFO_TYPE_LICENSE = 3
const SLM_DEV_PASSWORD_LENGTH = 16
const ST_INIT_PARAM_SIZE = 40
const ST_LOGIN_PARAM_SIZE = 392
const LOGIN_TIMEOUT_SECONDS = 600

const ERROR_LICENSE_EXPIRED = new Set([0x22000012, 0x22000034, 0x51004005, 0x31001003, 0x30000012])
const ERROR_NO_LOCK = new Set([0x05000005, 0x0500001f, 0x05000004])
const ERROR_LIC_NOT_FOUND = 0x13000020
const ERROR_LICENSE_MODULE_NOT_EXISTS = 0x13000037
const ERROR_SERVICE_UNAVAILABLE = new Set([
  0x02000002,
  0x02000003,
  0x13000007,
  0x13000038,
  0x13000039,
  0x0000004d,
  0x00000009,
  0x0000004a,
  0x00000040
])

export function mapVirboxError(code: number, present: boolean): DongleInvalidReason {
  if (ERROR_LICENSE_EXPIRED.has(code)) return 'expired'
  if (ERROR_NO_LOCK.has(code)) return 'absent'
  if (code === ERROR_LICENSE_MODULE_NOT_EXISTS) return 'rejected'
  if (code === ERROR_LIC_NOT_FOUND) return present ? 'unwritten' : 'absent'
  if (ERROR_SERVICE_UNAVAILABLE.has(code)) return 'unreadable'
  if (code === 0x2200000e || code === 0x2200000f || code === 0x22000010 || code === 0x2200005f) {
    return 'rejected'
  }
  return present ? 'rejected' : 'absent'
}

export function parseLockInfoJson(raw: string | null | undefined): { shellNumber?: string } {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const shell = parsed.shell_num ?? parsed.shellNumber ?? parsed.shell_no
    return typeof shell === 'string' && shell.trim() ? { shellNumber: shell.trim().toUpperCase() } : {}
  } catch {
    return {}
  }
}

export function parseLicenseInfoJson(raw: string | null | undefined): {
  licenseId?: number
  endTime?: number
  enable?: boolean
  lockTime?: number
} {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const endTime = Number(parsed.end_time ?? parsed.endTime)
    const licenseId = Number(parsed.license_id ?? parsed.licenseId)
    return {
      ...(Number.isFinite(licenseId) && licenseId > 0 ? { licenseId } : {}),
      ...(Number.isFinite(endTime) && endTime > 0 ? { endTime } : {}),
      ...(typeof parsed.enable === 'boolean' ? { enable: parsed.enable } : {}),
      ...(Number(parsed.lock_time) > 0 ? { lockTime: Number(parsed.lock_time) } : {})
    }
  } catch {
    return {}
  }
}

export function parseEnumDeviceJson(raw: string | null | undefined): { shellNumbers: string[] } {
  if (!raw) return { shellNumbers: [] }
  try {
    const parsed = JSON.parse(raw) as unknown
    const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : []
    const shellNumbers = rows
      .map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>).shell_num ?? (row as Record<string, unknown>).shellNumber : null))
      .map((value) => (typeof value === 'string' ? value.trim().toUpperCase() : ''))
      .filter(Boolean)
    return { shellNumbers }
  } catch {
    return { shellNumbers: [] }
  }
}

export function formatExpiresAt(epochSeconds: number | undefined): string | undefined {
  if (!epochSeconds || epochSeconds <= 0) return undefined
  const date = new Date(epochSeconds * 1000)
  if (Number.isNaN(date.getTime())) return undefined
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function hexToPasswordBytes(password: string): number[] {
  const hex = password.trim()
  if (/^[0-9a-fA-F]{32}$/.test(hex)) {
    return Array.from({ length: SLM_DEV_PASSWORD_LENGTH }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
  }
  const source = Buffer.from(hex, 'utf-8')
  const bytes = new Array<number>(SLM_DEV_PASSWORD_LENGTH).fill(0)
  for (let i = 0; i < SLM_DEV_PASSWORD_LENGTH; i += 1) bytes[i] = source[i] ?? 0
  return bytes
}

interface VirboxApi {
  init(): number
  login(loginBuf: Buffer, format: number, handleOut: [number], auth: null): number
  getInfo(handle: number, type: number, format: number, resultOut: [unknown]): number
  checkModule(handle: number, moduleId: number): number
  logout(handle: number): number
  free(pointer: unknown): void
  enumDevice(resultOut: [unknown]): number
  decodeString(pointer: unknown): string | null
}

let cachedConfig: VirboxConfig | null | undefined
let cachedApi: VirboxApi | null | undefined

function loadVirboxApi(config: VirboxConfig): VirboxApi | null {
  const dllPath = join(config.dllDir, 'slm_runtime.dll')
  if (!existsSync(dllPath)) return null
  try {
    // 让同目录的依赖 DLL（ssc_service / libeay32 等）可被 Windows 加载器找到
    const pathValue = process.env.PATH ?? ''
    if (!pathValue.includes(config.dllDir)) {
      process.env.PATH = `${config.dllDir};${pathValue}`
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const koffi = require('koffi') as typeof import('koffi')
    const lib = koffi.load(dllPath)
    const slmInit = lib.func('uint32 __stdcall slm_init(void *)')
    const slmLogin = lib.func('uint32 __stdcall slm_login(void *, uint32, _Out_ uint32 *, void *)')
    const slmGetInfo = lib.func('uint32 __stdcall slm_get_info(uint32, int32, int32, _Out_ void **)')
    const slmCheckModule = lib.func('uint32 __stdcall slm_check_module(uint32, uint32)')
    const slmLogout = lib.func('uint32 __stdcall slm_logout(uint32)')
    const slmFree = lib.func('void __stdcall slm_free(void *)')
    const slmEnumDevice = lib.func('uint32 __stdcall slm_enum_device(_Out_ void **)')

    let initialized = false
    const ensureInit = (): number => {
      if (initialized) return SS_OK
      const initBuf = Buffer.alloc(ST_INIT_PARAM_SIZE)
      initBuf.writeUInt32LE(SLM_CALLBACK_VERSION02, 0)
      initBuf.writeUInt32LE(0, 4)
      initBuf.writeBigUInt64LE(0n, 8)
      initBuf.writeUInt32LE(7000, 16)
      const password = hexToPasswordBytes(config.apiPassword)
      for (let i = 0; i < password.length; i += 1) initBuf.writeUInt8(password[i], 20 + i)
      const ret = slmInit(initBuf)
      if (ret === SS_OK) initialized = true
      return ret
    }

    return {
      init: () => ensureInit(),
      login: (loginBuf, format, handleOut, auth) => slmLogin(loginBuf, format, handleOut, auth),
      getInfo: (handle, type, format, resultOut) => slmGetInfo(handle, type, format, resultOut),
      checkModule: (handle, moduleId) => slmCheckModule(handle, moduleId),
      logout: (handle) => slmLogout(handle),
      free: (pointer) => { try { slmFree(pointer) } catch { /* ignore */ } },
      enumDevice: (resultOut) => slmEnumDevice(resultOut),
      decodeString: (pointer) => {
        if (!pointer) return null
        try {
          return koffi.decode.string(pointer as never) as string
        } catch {
          return null
        }
      }
    }
  } catch {
    return null
  }
}

function getApi(): VirboxApi | null {
  if (cachedApi !== undefined) return cachedApi
  cachedConfig = resolveVirboxConfig({ packaged: true, resourcesPath: process.resourcesPath })
    ?? resolveVirboxConfig({ packaged: false })
  cachedApi = cachedConfig ? loadVirboxApi(cachedConfig) : null
  return cachedApi
}

function readInfoString(api: VirboxApi, handle: number, type: number): string | null {
  const out: [unknown] = [null]
  const ret = api.getInfo(handle, type, INFO_FORMAT_JSON, out)
  if (ret !== SS_OK || !out[0]) return null
  const text = api.decodeString(out[0])
  api.free(out[0])
  return text
}

export function readVirboxDongleRaw(configOverride?: Partial<VirboxConfig> | null): VirboxDongleRaw {
  if (process.platform !== 'win32') return { present: false, valid: false, reason: 'unsupported' }
  if (configOverride === null) return { present: false, valid: false, reason: 'unsupported' }
  const api = getApi()
  const config = cachedConfig
  if (!api || !config) return { present: false, valid: false, reason: 'unsupported' }

  const initRet = api.init()
  if (initRet !== SS_OK) {
    return { present: false, valid: false, reason: mapVirboxError(initRet, false) }
  }

  const loginBuf = Buffer.alloc(ST_LOGIN_PARAM_SIZE)
  loginBuf.writeUInt32LE(ST_LOGIN_PARAM_SIZE, 0)
  loginBuf.writeUInt32LE(config.licenseId, 4)
  loginBuf.writeUInt32LE(LOGIN_TIMEOUT_SECONDS, 8)
  loginBuf.writeUInt32LE(SLM_LOGIN_MODE_AUTO, 12)
  loginBuf.writeUInt32LE(0, 16)
  const handleOut: [number] = [0]
  const loginRet = api.login(loginBuf, INFO_FORMAT_STRUCT, handleOut, null)
  const handle = handleOut[0]

  if (loginRet === SS_OK) {
    try {
      const lockInfo = readInfoString(api, handle, INFO_TYPE_LOCK)
      const licenseInfo = readInfoString(api, handle, INFO_TYPE_LICENSE)
      const { shellNumber } = parseLockInfoJson(lockInfo)
      const license = parseLicenseInfoJson(licenseInfo)
      const moduleRet = api.checkModule(handle, 1)
      const moduleOk = moduleRet === SS_OK
      return {
        present: true,
        valid: moduleOk && license.enable !== false && license.lockTime === undefined,
        ...(moduleOk ? {} : { reason: 'rejected' as const }),
        ...(shellNumber ? { lockNo: shellNumber } : {}),
        ...(formatExpiresAt(license.endTime) ? { expiresAt: formatExpiresAt(license.endTime) } : {})
      }
    } finally {
      api.logout(handle)
    }
  }

  // 登录失败时仍尝试枚举设备，判断是否插着锁（便于上报“未写入/已过期”等状态）
  const deviceOut: [unknown] = [null]
  const enumRet = api.enumDevice(deviceOut)
  let lockNo: string | undefined
  if (enumRet === SS_OK && deviceOut[0]) {
    const rawDevices = api.decodeString(deviceOut[0])
    api.free(deviceOut[0])
    lockNo = parseEnumDeviceJson(rawDevices).shellNumbers[0]
  }
  const present = Boolean(lockNo)
  return {
    present,
    valid: false,
    reason: mapVirboxError(loginRet, present),
    ...(lockNo ? { lockNo } : {})
  }
}

/**
 * 供 017 `createVendorReader` 注入的厂商读取函数。
 * 只返回 `present/valid/reason/identifier(锁号)/expiresAt`，由 createVendorReader 脱敏后再交给渲染层。
 */
export function createVirboxVendorReader(readRaw: () => VirboxDongleRaw = readVirboxDongleRaw): VendorAuthorizationReader {
  return async () => {
    const raw = readRaw()
    return JSON.stringify({
      present: raw.present,
      valid: raw.valid,
      ...(raw.reason ? { reason: raw.reason } : {}),
      ...(raw.lockNo ? { identifier: raw.lockNo } : {}),
      ...(raw.expiresAt ? { expiresAt: raw.expiresAt } : {})
    })
  }
}

/** 测试用：重置缓存的配置/库 */
export function resetVirboxDongleReaderCache(): void {
  cachedConfig = undefined
  cachedApi = undefined
}

export { resolveVirboxConfig }
