// ---------- BPLA 条码映射与数据校验（手册第 3.4 节） ----------
//
// 原生 A–T（带人读文字）/a–z（不带）；V1.9 手册只定义 QR(v) 与 PDF417(z)。
// Data Matrix 在 V1.9 中没有记录定义，必须走位图兜底。

import type { BarcodeObj, BarcodeOptions } from '../domain/objects'

/** 应用码制 → 手册大写代号（一维）或二维代号。 */
export const BPLA_BARCODE_CODES: Record<string, string> = {
  code39: 'A',
  upca: 'B',
  upce: 'C',
  interleaved2of5: 'D',
  code128: 'E',
  ean13: 'F',
  ean8: 'G',
  code93: 'O',
  itf14: 'L',
  codabar: 'I',
  qrcode: 'v',
  pdf417: 'z'
}

export const BPLA_NATIVE_BARCODES: ReadonlySet<string> = new Set(Object.keys(BPLA_BARCODE_CODES))

const TWO_DIMENSIONAL = new Set(['qrcode', 'datamatrix', 'pdf417'])

function rightAngle(rotation: number): boolean {
  const normalized = ((rotation % 360) + 360) % 360
  return Math.abs(normalized % 90) < 0.001
}

function printableAscii(value: string, max = 3000): boolean {
  return value.length > 0 && value.length <= max && /^[\x20-\x7e]+$/.test(value)
}

function moduleWidthDots(options: BarcodeOptions | undefined, dpi: number): number {
  const mm = options?.xSizeMm ?? 0.25
  return Math.max(1, Math.min(10, Math.round((mm * dpi) / 25.4)))
}

/** QR：元素宽度(2) + 符号类型(1) + 语言模式(1) + 数据长度(4) + 数据。 */
export function bplaQrPayload(value: string, options: BarcodeOptions | undefined, dpi = 203): string {
  const width = String(moduleWidthDots(options, dpi)).padStart(2, '0')
  return `${width}20${String(value.length).padStart(4, '0')}${value}`
}

/**
 * Data Matrix：元素宽度(2) + 反色(1) + 形状(1) + 保留(1) + 数据长度(4) + 数据。
 * V1.9 手册没有 Data Matrix 记录定义；保留该构造仅供历史参考，不接入原生映射。
 */
export function bplaDataMatrixPayload(value: string, options: BarcodeOptions | undefined, dpi = 203): string {
  const width = String(moduleWidthDots(options, dpi)).padStart(2, '0')
  return `${width}100${String(value.length).padStart(4, '0')}${value}`
}

/** PDF417：F/T + 纠错级别 + 外观比(2) + 行数(2) + 列数(2) + 数据。 */
export function bplaPdf417Payload(value: string, options: BarcodeOptions | undefined): string {
  const level = /^[0-8]$/.test(options?.eclevel ?? '') ? options!.eclevel! : '2'
  const estimated = Math.max(1, Math.ceil(value.length / 30))
  const rows = Math.max(3, Math.min(90, estimated))
  const cols = Math.max(1, Math.min(30, estimated))
  const truncated = (options as { truncated?: boolean } | undefined)?.truncated === true
  return `${truncated ? 'T' : 'F'}${level}00${String(rows).padStart(2, '0')}${String(cols).padStart(2, '0')}${value}`
}

/** 按码制校验/转换数据；返回 undefined 表示应由位图输出。 */
export function bplaBarcodeData(symbology: string, value: string, options?: BarcodeOptions, dpi = 203): string | undefined {
  if (!value) return undefined
  switch (symbology) {
    case 'code39':
      // 手册合法字符为 0–9、A–Z、$% + - . / 空格；小写交给位图。
      return printableAscii(value) && /^[0-9A-Z\-. $/+%]+$/.test(value) && !value.includes('*') ? value : undefined
    case 'code93':
      // 手册合法字符为 0–9、A–Z、$% + - . / 空格；小写（含特殊控制字符 a–d）交给位图。
      return printableAscii(value) && /^[0-9A-Z\-. $/+%]+$/.test(value) ? value : undefined
    case 'code128':
      // & 是 Code128 的转义前导符，含 & 时交给位图，避免固件把它解释成控制码。
      return printableAscii(value) && !value.includes('&') ? value : undefined
    case 'codabar':
      return printableAscii(value) && /^[0-9\-$:/.+]+$/.test(value) ? value : undefined
    case 'ean13':
      return /^\d{12,13}$/.test(value) ? value : undefined
    case 'ean8':
      return /^\d{7,8}$/.test(value) ? value : undefined
    case 'upca':
      return /^\d{11,12}$/.test(value) ? value : undefined
    case 'upce':
      return /^\d{6,7}$/.test(value) ? value : undefined
    case 'itf14':
      return /^\d{13,14}$/.test(value) ? value : undefined
    case 'interleaved2of5':
      return /^\d+$/.test(value) ? value : undefined
    case 'qrcode':
      return printableAscii(value) && value.length <= 9999 ? bplaQrPayload(value, options, dpi) : undefined
    case 'datamatrix':
      return printableAscii(value) && value.length <= 9999 ? bplaDataMatrixPayload(value, options, dpi) : undefined
    case 'pdf417':
      return printableAscii(value) ? bplaPdf417Payload(value, options) : undefined
    default:
      return undefined
  }
}

function unsupportedOptions(options: BarcodeOptions | undefined): boolean {
  if (!options) return false
  const allowed = new Set([
    'xSizeMm', 'xSizeMil', 'w2n', 'humanPosition', 'humanAlign', 'humanOffsetMm',
    'charset', 'eclevel', 'truncated', 'code39Check', 'codabarStart', 'codabarStop', 'codabarCheck'
  ])
  for (const [key, value] of Object.entries(options)) {
    if (!allowed.has(key)) return true
    if (key === 'charset' && value !== 'auto') return true
    if (key === 'code39Check' && value !== 'none') return true
    if (key === 'codabarStart' && !['a', 'A'].includes(String(value))) return true
    if (key === 'codabarStop' && !['b', 'B'].includes(String(value))) return true
    if (key === 'codabarCheck' && value !== 'none') return true
  }
  return false
}

/** 原生代号：一维码按是否打印人读文字选择大小写；二维码固定小写。 */
export function bplaBarcodeCode(symbology: string, hri: boolean): string | undefined {
  const code = BPLA_BARCODE_CODES[symbology]
  if (!code) return undefined
  if (TWO_DIMENSIONAL.has(symbology)) return code.toLowerCase()
  return hri ? code : code.toLowerCase()
}

export interface BplaBarcodePayload {
  code: string
  data: string
}

export function bplaBarcodePayload(bar: BarcodeObj, value: string, hri = bar.showText === true && bar.barcodeOptions?.humanPosition !== 'none'): BplaBarcodePayload | undefined {
  const code = bplaBarcodeCode(bar.symbology, hri)
  if (!code) return undefined
  const data = bplaBarcodeData(bar.symbology, value, bar.barcodeOptions)
  if (data === undefined) return undefined
  return { code, data }
}

export function bplaNativeBarcodeEligible(bar: BarcodeObj, value: string): boolean {
  if (!BPLA_NATIVE_BARCODES.has(bar.symbology)) return false
  if (bar.flipX || bar.flipY) return false
  if (!rightAngle(bar.rotation)) return false
  if (bar.barcodeStretch) return false
  if (unsupportedOptions(bar.barcodeOptions)) return false
  return bplaBarcodePayload(bar, value) !== undefined
}
