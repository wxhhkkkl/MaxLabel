// ---------- BPLA 状态查询与实时控制（渲染层） ----------
//
// 复用 main 的 printer:query / print:command；不新增 IPC，也不在渲染层解析协议字节。
// 状态字节解析在 shared/print/bplaStatus.ts，供单测与其它调用方复用。

import type { PrinterConfig } from '../../../../shared/domain/printer'
import {
  bplaBatchCountQuery,
  bplaCutterTest,
  bplaFlashModelQuery,
  bplaFlashTest,
  bplaMemoryQuery,
  bplaPause,
  bplaPrintHeadTest,
  bplaRamTest,
  bplaSelfTest,
  bplaSensorValuesQuery,
  bplaSoftReset,
  bplaStatusQueryA,
  bplaStatusQueryF,
  bplaStatusQueryG,
  bplaStatusQueryH,
  bplaStop,
  bplaVersionQuery
} from '../../../../shared/print/bplaCommands'
import {
  parseBplaBatchCount,
  parseBplaStatusA,
  parseBplaStatusF,
  parseBplaStatusG,
  parseBplaStatusH,
  type BplaStatus
} from '../../../../shared/print/bplaStatus'

export type BplaStatusFailure = 'unsupported' | 'timeout' | 'invalid' | 'error'

export interface BplaStatusReading {
  ok: boolean
  status?: BplaStatus
  /** SOH E：批处理中未打印的标签数量；查询失败时省略。 */
  batchCount?: number
  reason?: BplaStatusFailure
  message?: string
}

export type BplaControlAction = 'pause' | 'resume' | 'stop' | 'reset'

export interface BplaControlResult {
  ok: boolean
  reason?: BplaStatusFailure
  message?: string
}

const DIRECT_PORTS = new Set(['tcp', 'com', 'usb', 'bluetooth', 'cloudbox'])

function directPort(printer: PrinterConfig): boolean {
  return DIRECT_PORTS.has(printer.port.type)
}

function maxlabelApi(): typeof window.maxlabel | undefined {
  return typeof window !== 'undefined' ? window.maxlabel : undefined
}

function classify(message: string | undefined): BplaStatusFailure {
  const text = message ?? ''
  if (/不支持|没有开放双向|not support|unsupported/i.test(text)) return 'unsupported'
  if (/超时|timeout/i.test(text)) return 'timeout'
  return 'error'
}

interface QueryResponse {
  ok: boolean
  text?: string
  message?: string
}

async function query(printer: PrinterConfig, text: string, timeoutMs: number): Promise<QueryResponse> {
  const api = maxlabelApi()
  if (!api?.queryPrinter) return { ok: false, message: '当前客户端不支持读取打印机状态，请完全退出并重新启动应用' }
  try {
    return await api.queryPrinter({ text, encoding: 'utf8', port: printer.port, timeoutMs })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** 字节状态要求响应长度精确匹配，避免把回显/噪声误当成有效状态。 */
function exactStatusBytes(raw: string | undefined, length: number): string | undefined {
  if (!raw) return undefined
  const clean = raw.replace(/[\r\n]+$/, '')
  return clean.length === length ? clean : undefined
}

/** 读取 BPLA 状态：优先 SOH G（16 项）/ A（8 项），再退回 H/F 字节状态；批处理数量单独查询。 */
export async function readBplaStatus(printer: PrinterConfig): Promise<BplaStatusReading> {
  if (!directPort(printer)) {
    return { ok: false, reason: 'unsupported', message: '当前端口类型不支持状态查询（请使用 TCP / COM / USB 原生直连）' }
  }
  if (!maxlabelApi()?.queryPrinter) {
    return { ok: false, reason: 'unsupported', message: '当前客户端不支持读取打印机状态，请完全退出并重新启动应用' }
  }

  let failure: QueryResponse | undefined
  const extended = await query(printer, bplaStatusQueryG(), 1500)
  if (extended.ok && extended.text) {
    const parsed = parseBplaStatusG(extended.text)
    if (parsed.ok) return finish(printer, parsed.status)
  } else if (!extended.ok) {
    failure = extended
  }

  const basic = await query(printer, bplaStatusQueryA(), 1500)
  if (basic.ok && basic.text) {
    const parsed = parseBplaStatusA(basic.text)
    if (parsed.ok) return finish(printer, parsed.status)
  } else if (!basic.ok) {
    failure ??= basic
  }

  const twoByte = await query(printer, bplaStatusQueryH(), 800)
  if (twoByte.ok && twoByte.text) {
    const bytes = exactStatusBytes(twoByte.text, 2)
    if (bytes) {
      const parsed = parseBplaStatusH(bytes)
      if (parsed.ok) return finish(printer, parsed.status)
    }
  } else if (!twoByte.ok) {
    failure ??= twoByte
  }

  const oneByte = await query(printer, bplaStatusQueryF(), 800)
  if (oneByte.ok && oneByte.text) {
    const bytes = exactStatusBytes(oneByte.text, 1)
    if (bytes) {
      const parsed = parseBplaStatusF(bytes)
      if (parsed.ok) return finish(printer, parsed.status)
    }
  } else if (!oneByte.ok) {
    failure ??= oneByte
  }

  if (failure) return { ok: false, reason: classify(failure.message), message: failure.message }
  return { ok: false, reason: 'invalid', message: '打印机返回了无法识别的状态数据' }
}

async function finish(printer: PrinterConfig, status: BplaStatus): Promise<BplaStatusReading> {
  const batch = await query(printer, bplaBatchCountQuery(), 800)
  const batchCount = batch.ok && batch.text ? parseBplaBatchCount(batch.text) : undefined
  return { ok: true, status, ...(batchCount !== undefined ? { batchCount } : {}) }
}

/** 实时控制：暂停/继续（同一 SOH B 切换）、停止/取消、软复位。 */
export type BplaMaintenanceAction = 'version' | 'sensors' | 'memory' | 'flash-model' | 'self-test' | 'head-test' | 'ram-test' | 'flash-test' | 'cutter-test'

export interface BplaMaintenanceResult {
  ok: boolean
  text?: string
  reason?: BplaStatusFailure
  message?: string
}

const QUERY_ACTIONS: Partial<Record<BplaMaintenanceAction, string>> = {
  version: bplaVersionQuery(),
  sensors: bplaSensorValuesQuery(),
  memory: bplaMemoryQuery(),
  'flash-model': bplaFlashModelQuery()
}

const SEND_ACTIONS: Partial<Record<BplaMaintenanceAction, string>> = {
  'self-test': bplaSelfTest(),
  'head-test': bplaPrintHeadTest(),
  'ram-test': bplaRamTest(),
  'flash-test': bplaFlashTest(),
  'cutter-test': bplaCutterTest()
}

/** 维护指令：版本/传感器/内存查询回读文本；自检/测试页等直接发送。 */
export async function bplaMaintenance(printer: PrinterConfig, action: BplaMaintenanceAction): Promise<BplaMaintenanceResult> {
  if (!directPort(printer)) {
    return { ok: false, reason: 'unsupported', message: '当前端口类型不支持维护指令（请使用 TCP / COM / USB 原生直连）' }
  }
  const queryText = QUERY_ACTIONS[action]
  if (queryText !== undefined) {
    const response = await query(printer, queryText, 2500)
    return response.ok
      ? { ok: true, text: response.text ?? '' }
      : { ok: false, reason: classify(response.message), message: response.message }
  }
  const sendText = SEND_ACTIONS[action]
  if (sendText === undefined) return { ok: false, reason: 'unsupported', message: '未知的维护指令' }
  return bplaSendMaintenance(printer, sendText)
}

/** 发送自定义 BPLA 维护指令（灰度/水印/时钟/偏移/传感器/默认模块等）。 */
export async function bplaSendMaintenance(printer: PrinterConfig, text: string): Promise<BplaMaintenanceResult> {
  if (!directPort(printer)) {
    return { ok: false, reason: 'unsupported', message: '当前端口类型不支持维护指令（请使用 TCP / COM / USB 原生直连）' }
  }
  const api = maxlabelApi()
  if (!api?.printCommand) return { ok: false, reason: 'unsupported', message: '当前客户端不支持发送维护指令，请完全退出并重新启动应用' }
  try {
    const result = await api.printCommand({ text, encoding: 'utf8', port: printer.port, language: 'zh-CN' })
    return result.ok ? { ok: true } : { ok: false, reason: classify(result.message), message: result.message }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, reason: classify(message), message }
  }
}

export async function bplaControl(printer: PrinterConfig, action: BplaControlAction): Promise<BplaControlResult> {
  if (!directPort(printer)) {
    return { ok: false, reason: 'unsupported', message: '当前端口类型不支持实时控制（请使用 TCP / COM / USB 原生直连）' }
  }
  const api = maxlabelApi()
  if (!api?.printCommand) {
    return { ok: false, reason: 'unsupported', message: '当前客户端不支持发送实时指令，请完全退出并重新启动应用' }
  }
  const text = action === 'stop' ? bplaStop() : action === 'reset' ? bplaSoftReset() : bplaPause()
  try {
    const result = await api.printCommand({ text, encoding: 'utf8', port: printer.port, language: 'zh-CN' })
    if (result.ok) return { ok: true }
    return { ok: false, reason: classify(result.message), message: result.message }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, reason: classify(message), message }
  }
}
