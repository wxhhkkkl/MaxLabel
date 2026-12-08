// ---------- 新北洋 BPLA 状态查询与解析 ----------
//
// SOH A/F/G/H 的响应解析（手册 p8–11）。查询指令本身在 bplaCommands.ts；
// 这里只做纯解析，便于渲染层/主进程共用并单测。

export interface BplaStatus {
  interpreterBusy?: boolean
  paperOut?: boolean
  ribbonOut?: boolean
  /** 手册 SOH A/F 第 4 位，保留固定为 N。 */
  reservedD?: boolean
  /** 是否已打印测试样张（SOH A/H bit0）。 */
  testSamplePrinted?: boolean
  printerBusy?: boolean
  paused?: boolean
  labelMissing?: boolean
  commError?: boolean
  initFlag?: boolean
  headOverheat?: boolean
  headUp?: boolean
  cutterTimeout?: boolean
  lostLabel?: boolean
  headDamaged?: boolean
  raw: string
  source: 'soh-a' | 'soh-f' | 'soh-g' | 'soh-h'
}

export type BplaStatusKind = 'a' | 'f' | 'g' | 'h'

export type BplaStatusParseResult =
  | { ok: true; kind: BplaStatusKind; status: BplaStatus }
  | { ok: false; kind: BplaStatusKind; reason: 'short' | 'invalid'; raw: string }

function stripTrailing(raw: string): string {
  return raw.replace(/[\r\n]+$/, '')
}

/** 固件可能回显查询指令或带前导噪声：取末段固定长度。 */
function tail(value: string, length: number): string | undefined {
  return value.length >= length ? value.slice(-length) : undefined
}

function yn(value: string): boolean | undefined {
  if (value === 'Y') return true
  if (value === 'N') return false
  return undefined
}

function parseFixed(raw: string, kind: 'a' | 'g'): BplaStatusParseResult {
  const length = kind === 'a' ? 8 : 16
  const fragment = tail(stripTrailing(raw), length)
  if (!fragment) return { ok: false, kind, reason: 'short', raw }
  if (!/^[YN]+$/.test(fragment)) return { ok: false, kind, reason: 'invalid', raw }
  const flags = [...fragment].map(yn)
  const status: BplaStatus = {
    source: kind === 'a' ? 'soh-a' : 'soh-g',
    raw,
    interpreterBusy: flags[0],
    paperOut: flags[1],
    ribbonOut: flags[2],
    reservedD: flags[3],
    testSamplePrinted: flags[7],
    printerBusy: flags[4],
    paused: flags[5],
    labelMissing: flags[6]
  }
  if (kind === 'g') {
    status.commError = flags[8]
    status.initFlag = flags[9]
    status.headOverheat = flags[10]
    status.headUp = flags[12]
    status.cutterTimeout = flags[13]
    status.lostLabel = flags[14]
    status.headDamaged = flags[15]
  }
  return { ok: true, kind, status }
}

export function parseBplaStatusA(raw: string): BplaStatusParseResult {
  return parseFixed(raw, 'a')
}

export function parseBplaStatusG(raw: string): BplaStatusParseResult {
  return parseFixed(raw, 'g')
}

function parseBytes(raw: string, kind: 'f' | 'h'): BplaStatusParseResult {
  const clean = stripTrailing(raw)
  const length = kind === 'f' ? 1 : 2
  const fragment = tail(clean, length)
  if (!fragment) return { ok: false, kind, reason: 'short', raw }
  const first = fragment.charCodeAt(0) & 0xff
  const status: BplaStatus = {
    source: kind === 'f' ? 'soh-f' : 'soh-h',
    raw,
    interpreterBusy: (first & 0x80) !== 0,
    paperOut: (first & 0x40) !== 0,
    ribbonOut: (first & 0x20) !== 0,
    reservedD: (first & 0x10) !== 0,
    printerBusy: (first & 0x08) !== 0,
    paused: (first & 0x04) !== 0,
    labelMissing: (first & 0x02) !== 0,
    testSamplePrinted: (first & 0x01) !== 0
  }
  if (kind === 'h') {
    const second = fragment.charCodeAt(1) & 0xff
    status.commError = (second & 0x80) !== 0
    status.initFlag = (second & 0x40) !== 0
    status.headOverheat = (second & 0x20) !== 0
    status.headUp = (second & 0x08) !== 0
    status.cutterTimeout = (second & 0x04) !== 0
    status.lostLabel = (second & 0x02) !== 0
    status.headDamaged = (second & 0x01) !== 0
  }
  return { ok: true, kind, status }
}

export function parseBplaStatusF(raw: string): BplaStatusParseResult {
  return parseBytes(raw, 'f')
}

export function parseBplaStatusH(raw: string): BplaStatusParseResult {
  return parseBytes(raw, 'h')
}

/** SOH E：返回批处理中未打印的标签数量（4 位数字）。 */
export function parseBplaBatchCount(raw: string): number | undefined {
  const match = /(\d{4})\s*$/.exec(stripTrailing(raw))
  if (!match) return undefined
  const value = Number(match[1])
  return Number.isFinite(value) ? value : undefined
}
