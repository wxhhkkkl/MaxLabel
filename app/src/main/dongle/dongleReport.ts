import type { DongleState } from '../../shared/domain/entitlement'
import { FIXED_MALL_ORIGIN, MALL_TENANT_ID } from '../../shared/config'
import { readMallCredential } from '../mallCredentials'
import { httpRequestJson } from '../net'
import { maskIdentifier } from './dongleReader'
import { readVirboxDongleRaw, type VirboxDongleRaw } from './vendorDongleReader'

export interface DongleReportResponse {
  status?: string
  deny?: boolean
  expectedExpireTime?: string | null
  refreshRequired?: boolean
  message?: string
}

export interface DongleReportControllerOptions {
  readRaw?: () => Promise<VirboxDongleRaw> | VirboxDongleRaw
  fetchJson?: (url: string, method: 'POST', payload: unknown, headers: Record<string, string>, timeoutMs: number) => Promise<{ status: number; body: string }>
  getMemberToken?: () => Promise<string | null>
  appVersion?: string | (() => string)
  /** 上报周期，默认 6 小时 */
  intervalMs?: number
  now?: () => number
}

export interface DongleReportController {
  reportNow(): Promise<DongleReportResponse | null>
  applyState(state: DongleState): DongleState
  start(): void
  stop(): void
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatReportTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** `YYYY-MM-DD HH:mm:ss`（本地时间）→ epoch 毫秒；无法解析返回 undefined */
function localDateTimeToMillis(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = new Date(value.replace(' ', 'T')).getTime()
  return Number.isFinite(parsed) ? parsed : undefined
}

export function buildDongleReportPayload(raw: VirboxDongleRaw, appVersion: string, now = new Date()): Record<string, unknown> | null {
  if (!raw.present || !raw.lockNo) return null
  const expireMs = localDateTimeToMillis(raw.expiresAt)
  return {
    lockNo: raw.lockNo,
    licenseValid: raw.valid === true,
    // yudao 全局把 LocalDateTime 序列化/反序列化为 epoch 毫秒数
    ...(expireMs !== undefined ? { licenseExpireTime: expireMs } : {}),
    appVersion: appVersion || '0.0.0',
    reportTime: now.getTime()
  }
}

export function parseDongleReportResponse(body: string): DongleReportResponse | null {
  try {
    const envelope = JSON.parse(body) as { code?: number; data?: DongleReportResponse }
    if (!envelope || envelope.code !== 0 || !envelope.data) return null
    return envelope.data
  } catch {
    return null
  }
}

async function defaultMemberToken(): Promise<string | null> {
  try {
    const credential = await readMallCredential(FIXED_MALL_ORIGIN)
    return credential?.tokens.accessToken ?? null
  } catch {
    return null
  }
}

export function createDongleReportController(options: DongleReportControllerOptions = {}): DongleReportController {
  const readRaw = options.readRaw ?? readVirboxDongleRaw
  const fetchJson = options.fetchJson ?? httpRequestJson
  const getMemberToken = options.getMemberToken ?? defaultMemberToken
  const intervalMs = Math.max(60_000, options.intervalMs ?? 6 * 60 * 60 * 1000)
  const now = options.now ?? Date.now
  const deniedMasked = new Set<string>()
  const notices = new Map<string, string>()
  let timer: ReturnType<typeof setInterval> | null = null

  const appVersion = () => {
    if (typeof options.appVersion === 'function') return options.appVersion()
    if (typeof options.appVersion === 'string') return options.appVersion
    return process.env.npm_package_version ?? '0.0.0'
  }

  const post = async (payload: Record<string, unknown>, token: string | null) => {
    const headers: Record<string, string> = { 'tenant-id': String(MALL_TENANT_ID) }
    if (token) headers.Authorization = `Bearer ${token}`
    return fetchJson(`${FIXED_MALL_ORIGIN}/app-api/member/dongle/report`, 'POST', payload, headers, 5000)
  }

  const parseResponse = (res: { status: number; body: string }): DongleReportResponse | null => {
    if (res.status < 200 || res.status >= 300) return null
    return parseDongleReportResponse(res.body)
  }

  const controller: DongleReportController = {
    async reportNow(): Promise<DongleReportResponse | null> {
      let raw: VirboxDongleRaw
      try {
        raw = await readRaw()
      } catch {
        return null
      }
      const payload = buildDongleReportPayload(raw, appVersion(), new Date(now()))
      if (!payload || !raw.lockNo) return null
      const masked = maskIdentifier(raw.lockNo)
      const token = await getMemberToken().catch(() => null)
      let response: DongleReportResponse | null = null
      try {
        let res = await post(payload, token)
        if (res.status === 401 && token) {
          // 令牌失效时退化为匿名上报（上报接口 @PermitAll）
          res = await post(payload, null)
        }
        response = parseResponse(res)
      } catch {
        return null
      }
      if (!response) return null
      if (response.deny === true) {
        if (masked) deniedMasked.add(masked)
      } else if (response.status && response.status !== 'DISABLED') {
        if (masked) deniedMasked.delete(masked)
      }
      if (masked) {
        if (response.message) notices.set(masked, response.message)
        else notices.delete(masked)
      }
      return response
    },

    applyState(state: DongleState): DongleState {
      const masked = state.identifierMasked
      if (masked && deniedMasked.has(masked)) {
        return {
          ...state,
          valid: false,
          reason: 'rejected',
          ...(notices.get(masked) ? { notice: notices.get(masked) } : {})
        }
      }
      if (masked && notices.has(masked)) {
        return { ...state, notice: notices.get(masked) }
      }
      return state
    },

    start(): void {
      if (timer) return
      timer = setInterval(() => { void controller.reportNow() }, intervalMs)
      const unref = (timer as unknown as { unref?: () => void }).unref
      if (unref) unref.call(timer)
    },

    stop(): void {
      if (timer) clearInterval(timer)
      timer = null
    }
  }
  return controller
}
