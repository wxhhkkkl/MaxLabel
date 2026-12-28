import { join } from 'node:path'
import type { DongleInvalidReason } from '../../shared/domain/entitlement'
import type { VendorAuthorizationReader } from './dongleReader'
import { getVirboxRuntime } from './virboxRuntime'

/**
 * Virbox 精锐5 厂商读取器（026 + 防破解加固）
 *
 * 读锁调用由 `MaxLabelDongle.dll` 原生桥接完成：API 密码编译进受保护的原生模块，
 * 不再以明文 config.json 随包发布。JS 只拿回 SDK 原始结果并做纯函数判定。
 */

export interface VirboxDongleRaw {
  present: boolean
  valid: boolean
  reason?: DongleInvalidReason
  lockNo?: string
  expiresAt?: string
}

/** 原生桥接返回的 SDK 原始结果（字段与 native/dongle/main.cpp 输出一致）。 */
export interface VirboxNativeQuery {
  initRet?: number
  loginRet?: number
  lockInfo?: string | null
  licenseInfo?: string | null
  moduleRet?: number
  enumRet?: number
  enumInfo?: string | null
  loadError?: boolean
}

const SS_OK = 0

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

/** 把原生桥接连回的 SDK 原始结果判定为 `VirboxDongleRaw`（纯函数，便于单测）。 */
export function evaluateVirboxQuery(query: VirboxNativeQuery | null | undefined): VirboxDongleRaw {
  if (!query || query.loadError === true) {
    return { present: false, valid: false, reason: 'unsupported' }
  }
  const initRet = Number(query.initRet ?? SS_OK)
  if (initRet !== SS_OK) {
    return { present: false, valid: false, reason: mapVirboxError(initRet, false) }
  }

  const loginRet = Number(query.loginRet ?? 0)
  if (loginRet === SS_OK) {
    const lockInfo = parseLockInfoJson(query.lockInfo ?? null)
    const license = parseLicenseInfoJson(query.licenseInfo ?? null)
    const moduleOk = Number(query.moduleRet ?? 0) === SS_OK
    const expiresAt = formatExpiresAt(license.endTime)
    return {
      present: true,
      valid: moduleOk && license.enable !== false && license.lockTime === undefined,
      ...(moduleOk ? {} : { reason: 'rejected' as const }),
      ...(lockInfo.shellNumber ? { lockNo: lockInfo.shellNumber } : {}),
      ...(expiresAt ? { expiresAt } : {})
    }
  }

  // 登录失败时仍尝试枚举设备，判断是否插着锁（便于上报“未写入/已过期”等状态）
  const lockNo = parseEnumDeviceJson(query.enumInfo ?? null).shellNumbers[0]
  const present = Boolean(lockNo)
  return {
    present,
    valid: false,
    reason: mapVirboxError(loginRet, present),
    ...(lockNo ? { lockNo } : {})
  }
}

interface NativeQueryApi {
  request(): number
  poll(targetGeneration: number, buffer: Buffer, size: number): number
}

let cachedNativeQuery: NativeQueryApi | null | undefined

const NATIVE_QUERY_TIMEOUT_MS = 10_000
const NATIVE_QUERY_RETRY_MS = 25

function parseNativeQueryJson(raw: string): VirboxNativeQuery | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? parsed as VirboxNativeQuery : null
  } catch {
    return null
  }
}

function loadNativeQuery(): NativeQueryApi | null {
  if (cachedNativeQuery !== undefined) return cachedNativeQuery
  try {
    const runtime = getVirboxRuntime()
    if (!runtime) {
      cachedNativeQuery = null
      return null
    }
    const dllPath = join(runtime.dir, 'MaxLabelDongle.dll')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const koffi = require('koffi') as typeof import('koffi')
    const lib = koffi.load(dllPath)
    const request = lib.func('int __stdcall maxlabel_virbox_request()') as unknown as () => number
    const poll = lib.func('int __stdcall maxlabel_virbox_poll(int targetGeneration, void *out, int outLen)') as unknown as (target: number, out: Buffer, size: number) => number
    cachedNativeQuery = {
      request: () => request(),
      poll: (target, buffer, size) => poll(target, buffer, size)
    }
  } catch {
    cachedNativeQuery = null
  }
  return cachedNativeQuery
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

/** 原生 DLL 在工作线程里执行 SDK 调用；这里只异步等待结果，不阻塞主进程事件循环。 */
async function queryVirboxNative(): Promise<VirboxNativeQuery | null> {
  try {
    const api = loadNativeQuery()
    if (!api) return null
    const target = api.request()
    const buffer = Buffer.alloc(64 * 1024)
    const deadline = Date.now() + NATIVE_QUERY_TIMEOUT_MS
    while (Date.now() < deadline) {
      const length = api.poll(target, buffer, buffer.length)
      if (length >= 0) {
        if (length >= buffer.length) return null
        return parseNativeQueryJson(buffer.toString('utf8', 0, length))
      }
      await delay(NATIVE_QUERY_RETRY_MS)
    }
    return null
  } catch {
    return null
  }
}

export interface VirboxRawReaderOptions {
  platform?: NodeJS.Platform
  query?: () => VirboxNativeQuery | null | Promise<VirboxNativeQuery | null>
}

export function createVirboxRawReader(options: VirboxRawReaderOptions = {}): () => Promise<VirboxDongleRaw> {
  const platform = options.platform ?? process.platform
  const query = options.query ?? queryVirboxNative
  return async () => {
    if (platform !== 'win32') return { present: false, valid: false, reason: 'unsupported' }
    let result: VirboxNativeQuery | null
    try {
      result = await query()
    } catch {
      result = null
    }
    return evaluateVirboxQuery(result)
  }
}

export const readVirboxDongleRaw = createVirboxRawReader()

/**
 * 供 017 `createVendorReader` 注入的厂商读取函数。
 * 只返回 `present/valid/reason/identifier(锁号)/expiresAt`，由 createVendorReader 脱敏后再交给渲染层。
 */
export function createVirboxVendorReader(readRaw: () => VirboxDongleRaw | Promise<VirboxDongleRaw> = readVirboxDongleRaw): VendorAuthorizationReader {
  return async () => {
    const raw = await readRaw()
    return JSON.stringify({
      present: raw.present,
      valid: raw.valid,
      ...(raw.reason ? { reason: raw.reason } : {}),
      ...(raw.lockNo ? { identifier: raw.lockNo } : {}),
      ...(raw.expiresAt ? { expiresAt: raw.expiresAt } : {})
    })
  }
}

/** 测试用：重置缓存的原生桥接函数 */
export function resetVirboxDongleReaderCache(): void {
  cachedNativeQuery = undefined
}
