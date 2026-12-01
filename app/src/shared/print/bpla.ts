// ---------- 新北洋 BPLA V1.7 指令适配器 ----------
//
// 只消费 ResolvedPrintScene。原生优先（文字 0–9、条码 A–T/a–z、线框圆 X 记录），
// 其余图元用对象位图/整页位图兜底。手册：docs/BPLA编程手册.pdf。

import type { BarcodeObj, EllipseObj, LineObj, RectObj, TextObj } from '../domain/objects'
import type { MonoBitmap } from '../domain/units'
import type { PrinterConfig } from '../domain/printer'
import { barcodeHumanTextBlockMm } from '../domain/objects'
import { centeredObjectBounds, rotatedObjectBounds } from './bounds'
import { mm2dot } from './geometry'
import type { ResolvedPrintScene } from './scene'
import { pushProtocolWarning, type WarningTarget } from './warnings'
import { BPLA_NATIVE_BARCODES, bplaBarcodePayload } from './bplaBarcodes'
import { bplaFontMultipliers, bplaNativeTextEligible } from './bplaFonts'
import {
  BPLA_STX,
  bplaBackSpeed,
  bplaBitMode,
  bplaBarcodeRecord,
  bplaBoxRecord,
  bplaBufferWidth,
  bplaCopies,
  bplaDarkness,
  bplaEllipseRecord,
  bplaEndPrint,
  bplaEnterFormat,
  bplaFeedOffset,
  bplaForwardSpeed,
  bplaInitFlag,
  bplaLineRecord,
  bplaOrientation,
  bplaPaperLength,
  bplaReflectiveSensor,
  bplaSoftDip,
  bplaSpeed,
  bplaTextRecord,
  bplaTransmissiveSensor,
  bplaUnit,
  bplaVerticalAdjust,
  type BplaSpeedIndex
} from './bplaCommands'
const PAD4 = (value: number): string => String(Math.max(0, Math.min(9999, Math.round(value)))).padStart(4, '0')
const RATIO_BARCODES = new Set(['code39', 'interleaved2of5', 'codabar', 'itf14'])

export interface BplaCalibrationProfile {
  id: string
  /** 真机校准后的纵向微调（毫米）；正数向出纸方向。 */
  textOffsetMm: number
  barcodeOffsetMm: number
  imageOffsetMm: number
  imageRowOrder: 'top-down' | 'bottom-up'
  imageInvert: boolean
  widthByteOrder: 'little-endian' | 'big-endian'
}

export const BPLA_GENERIC_PROFILE: BplaCalibrationProfile = {
  id: 'generic',
  textOffsetMm: 0,
  barcodeOffsetMm: 0,
  imageOffsetMm: 0,
  imageRowOrder: 'top-down',
  imageInvert: false,
  widthByteOrder: 'little-endian'
}

/** 真机校准结果登记处；新增机型只加数据，不改业务分支。 */
export const BPLA_CALIBRATION_PROFILES: Record<string, BplaCalibrationProfile> = {
  generic: BPLA_GENERIC_PROFILE
}

/** 校准档案：按 printer.profile 选择；未知档案回落 generic，不在业务层写机型分支。 */
export function bplaProfileFor(printer: PrinterConfig): BplaCalibrationProfile {
  const id = printer.profile?.trim()
  if (!id) return BPLA_GENERIC_PROFILE
  return BPLA_CALIBRATION_PROFILES[id] ?? { ...BPLA_GENERIC_PROFILE, id }
}

function dots(mm: number, dpi: number): number {
  return mm2dot(mm, dpi)
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** 应用速度 1–6 → BPLA A–T 的线性映射。 */
export function bplaSpeedIndex(speed: number): BplaSpeedIndex {
  const index = Math.round((clamp(speed, 1, 6) - 1) / 5 * 19)
  return 'ABCDEFGHIJKLMNOPQRST'[clamp(index, 0, 19)] as BplaSpeedIndex
}

/** 应用浓度 1–15 → BPLA H00–H30。 */
export function bplaDensity(density: number): number {
  return clamp(Math.round((clamp(density, 1, 15) - 1) / 14 * 30), 0, 30)
}

function isBlack(value: string | undefined): boolean {
  const color = (value ?? '').trim().toLowerCase()
  return color === '#000' || color === '#000000' || color === 'black' || color === 'rgb(0,0,0)'
}

function isPaperFill(value: string | undefined): boolean {
  const color = (value ?? '').trim().toLowerCase()
  return color === 'transparent' || color === 'none' || color === '' || color === '#fff' || color === '#ffffff' || color === 'white'
}

function normalizedRotation(value: number): number {
  return ((Math.round(value / 90) * 90) % 360 + 360) % 360
}

function rotationCode(value: number): 1 | 2 | 3 | 4 {
  return ((normalizedRotation(value) / 90 + 1) as 1 | 2 | 3 | 4)
}

function upcEanNarrow(bar: BarcodeObj, dpi: number): { wide: string; narrow: string } {
  const narrowDots = clamp(Math.round(((bar.barcodeOptions?.xSizeMm ?? 0.25) * dpi) / 25.4), 1, 24)
  const narrow = String(narrowDots) as string
  const narrowCode = narrowDots <= 9 ? narrow : String.fromCharCode(55 + narrowDots) // 10→A … 24→O
  if (!RATIO_BARCODES.has(bar.symbology)) return { wide: '1', narrow: narrowCode }
  const wideDots = clamp(Math.round(narrowDots * (bar.barcodeOptions?.w2n ?? 3)), narrowDots, 24)
  const wideCode = wideDots <= 9 ? String(wideDots) : String.fromCharCode(55 + wideDots)
  return { wide: wideCode, narrow: narrowCode }
}

function bitmapBottomOffset(mono: MonoBitmap, dpi: number): number {
  return (mono.height * 25.4) / dpi
}

function emitBitmap(L: string[], mono: MonoBitmap, labelIndex: number, id: string, labelHeightDots: number, dpi: number, offsetMm = 0): void {
  const col = clamp(dots(mono.originXMm ?? 0, dpi), 0, 9999)
  const bottomMm = (mono.originYMm ?? 0) + bitmapBottomOffset(mono, dpi)
  const row = clamp(labelHeightDots - dots(bottomMm, dpi) + dots(offsetMm, dpi), 0, 9999)
  L.push(`1Y11001${PAD4(row)}${PAD4(col)}\r@@BPLA_RAW:${labelIndex}:${id}@@`)
}

function emitPageBitmap(L: string[], pageToken: number): void {
  L.push(`1Y1100100000000\r@@BPLA_PAGE_RAW:${pageToken}@@`)
}

function nativeBarcodeRecord(bar: BarcodeObj, value: string, labelHeightDots: number, dpi: number, humanText: MonoBitmap | undefined, offsetMm = 0): string | null {
  const payload = bplaBarcodePayload(bar, value, bar.showText === true && !humanText)
  if (!payload) return null
  const bounds = Math.abs(bar.rotation % 360) > 0.001
    ? centeredObjectBounds(bar)
    : { x: bar.x, y: bar.y, w: bar.w, h: bar.h }
  const hriBlock = bar.showText && bar.barcodeOptions?.humanPosition !== 'none' ? barcodeHumanTextBlockMm(bar, bar.barcodeOptions) : 0
  const bodyHeightMm = Math.max(0.1, bounds.h - hriBlock)
  const heightDots = clamp(dots(bodyHeightMm, dpi), 1, 999)
  const row = clamp(labelHeightDots - dots(bounds.y + bodyHeightMm, dpi) + dots(offsetMm, dpi), 0, 9999)
  const col = clamp(dots(bounds.x, dpi), 0, 9999)
  const { wide, narrow } = bar.symbology === 'qrcode' || bar.symbology === 'datamatrix' || bar.symbology === 'pdf417'
    ? { wide: '1', narrow: '1' }
    : upcEanNarrow(bar, dpi)
  return bplaBarcodeRecord({
    rotation: rotationCode(bar.rotation),
    code: payload.code,
    wide,
    narrow,
    height: heightDots,
    row,
    col,
    data: payload.data
  })
}

function nativeTextRecord(text: TextObj, value: string, labelHeightDots: number, dpi: number, offsetMm = 0): string {
  const bounds = Math.abs(text.rotation % 360) > 0.001 ? rotatedObjectBounds(text) : { x: text.x, y: text.y, w: text.w, h: text.h }
  const row = clamp(labelHeightDots - dots(bounds.y + bounds.h, dpi) + dots(offsetMm, dpi), 0, 9999)
  const col = clamp(dots(bounds.x, dpi), 0, 9999)
  const { x, y } = bplaFontMultipliers(text, dpi)
  return bplaTextRecord({
    rotation: rotationCode(text.rotation),
    font: text.printerFont!,
    xScale: x as 1,
    yScale: y as 1,
    row,
    col,
    data: value
  })
}

export function bplaNativeRectEligible(rect: RectObj): boolean {
  if (rect.flipX || rect.flipY) return false
  if (rect.cornerRadius && rect.cornerRadius > 0) return false
  if (rect.shape !== undefined && rect.shape !== 'rect') return false
  if (rect.fillEnabled === true && !isPaperFill(rect.fill)) return false
  if (!isBlack(rect.stroke) || rect.strokeWidth <= 0) return false
  const deg = normalizedRotation(rect.rotation)
  return deg === 0 || deg === 180 || deg === 90 || deg === 270
}

function nativeRectRecord(rect: RectObj, labelHeightDots: number, dpi: number): string | null {
  if (!bplaNativeRectEligible(rect)) return null
  const bounds = centeredObjectBounds(rect)
  const row = clamp(labelHeightDots - dots(bounds.y + bounds.h, dpi), 0, 9999)
  const col = clamp(dots(bounds.x, dpi), 0, 9999)
  const w = clamp(dots(bounds.w, dpi), 0, 999)
  const h = clamp(dots(bounds.h, dpi), 0, 999)
  const t = clamp(dots(Math.max(0.1, rect.strokeWidth), dpi), 1, 999)
  return bplaBoxRecord({ row, col, width: w, height: h, topBottom: t, leftRight: t })
}

export function bplaNativeLineEligible(line: LineObj): boolean {
  if (line.flipX || line.flipY) return false
  if (normalizedRotation(line.rotation) !== 0) return false
  if (!isBlack(line.stroke) || line.strokeWidth <= 0) return false
  return line.w >= 0 && line.h >= 0
}

function nativeLineRecord(line: LineObj, labelHeightDots: number, dpi: number): string | null {
  if (!bplaNativeLineEligible(line)) return null
  const row = clamp(labelHeightDots - dots(line.y + line.h, dpi), 0, 9999)
  const col = clamp(dots(line.x, dpi), 0, 9999)
  const w = clamp(dots(line.w, dpi), 0, 999)
  const h = clamp(dots(line.h, dpi), 0, 999)
  return bplaLineRecord({ row, col, width: w, height: h })
}

export function bplaNativeEllipseEligible(ellipse: EllipseObj): boolean {
  if (ellipse.flipX || ellipse.flipY) return false
  const deg = normalizedRotation(ellipse.rotation)
  if (deg !== 0 && deg !== 180 && deg !== 90 && deg !== 270) return false
  if (!isBlack(ellipse.stroke) || ellipse.strokeWidth <= 0) return false
  if (ellipse.fillEnabled === true && !isPaperFill(ellipse.fill)) return false
  return true
}

function nativeEllipseRecord(ellipse: EllipseObj, labelHeightDots: number, dpi: number): string | null {
  if (!bplaNativeEllipseEligible(ellipse)) return null
  const bounds = centeredObjectBounds(ellipse)
  const centerRow = clamp(labelHeightDots - dots(bounds.y + bounds.h / 2, dpi), 0, 9999)
  const centerCol = clamp(dots(bounds.x + bounds.w / 2, dpi), 0, 9999)
  const radA = clamp(dots(bounds.w / 2, dpi), 0, 9999)
  const radB = clamp(dots(bounds.h / 2, dpi), 0, 9999)
  const t = clamp(dots(Math.max(0.1, ellipse.strokeWidth), dpi), 1, 999)
  return bplaEllipseRecord({ thickness: t, row: centerRow, col: centerCol, radA, radB })
}

export function buildBPLA(
  scene: ResolvedPrintScene,
  printer: PrinterConfig,
  warnings: WarningTarget,
  pageToken = String(Math.max(0, scene.labelIndex - 1))
): string {
  const dpi = printer.dpi
  const labelHeightDots = dots(scene.heightMm, dpi)
  const labelWidthDots = dots(scene.widthMm, dpi)
  const profile = bplaProfileFor(printer)
  const L: string[] = []

  // 系统指令：清初始化标志、点制单位、标签长度/缓冲宽度、传感器、出纸模式。
  L.push(bplaInitFlag(0))
  L.push(bplaUnit('dot'))
  L.push(bplaPaperLength(labelHeightDots))
  L.push(bplaBufferWidth(labelWidthDots))
  if (printer.labelType === 'gap') L.push(bplaTransmissiveSensor())
  else if (printer.labelType === 'mark') L.push(bplaReflectiveSensor())
  if (printer.printMode === 'thermal' || printer.printMode === 'transfer') {
    L.push(bplaSoftDip(2, 0x80, printer.printMode === 'transfer' ? 0x80 : 0x00))
  }
  const outputMode = printer.mediaHandle === 'cut' ? 0x00 : printer.mediaHandle === 'peel' ? 0x10 : printer.mediaHandle === 'tear' ? 0x20 : undefined
  if (outputMode !== undefined) L.push(bplaSoftDip(2, 0x30, outputMode))
  if (printer.topOffsetMm) L.push(bplaVerticalAdjust(clamp(Math.round(printer.topOffsetMm), -99, 99)))
  if (printer.backfeedMm) L.push(bplaFeedOffset(clamp(-Math.round(printer.backfeedMm), -99, 99)))

  L.push(bplaEnterFormat())
  L.push(bplaCopies(Math.max(1, scene.copy)))
  L.push(bplaBitMode(2))
  L.push(bplaDarkness(bplaDensity(printer.density)))
  const speed = bplaSpeedIndex(printer.speed)
  L.push(bplaSpeed(speed), bplaForwardSpeed(speed), bplaBackSpeed(speed))
  L.push(bplaOrientation(false))

  if (scene.pageBitmap) {
    emitPageBitmap(L, Number(pageToken))
    for (const primitive of scene.primitives) {
      if (!primitive.overlayNative || primitive.kind !== 'barcode') continue
      const record = nativeBarcodeRecord(primitive.object, primitive.value, labelHeightDots, dpi, primitive.humanTextBitmap, profile.barcodeOffsetMm)
      if (record) L.push(record)
    }
    L.push(bplaEndPrint())
    return L.join('')
  }

  let missing = 0
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'rfid') {
      pushProtocolWarning(warnings, 'bpla-rfid', `BPLA 不支持 RFID 写入（对象 ${primitive.object.id}），已跳过`, 'warning')
      continue
    }
    // 渲染层已为复杂对象准备位图：优先按位图落图，保证画布效果。
    if ('bitmap' in primitive && primitive.bitmap) {
      emitBitmap(L, primitive.bitmap, primitive.labelIndex, primitive.object.id, labelHeightDots, dpi, profile.imageOffsetMm)
      continue
    }
    if (primitive.kind === 'text') {
      if (bplaNativeTextEligible(primitive.object, primitive.value)) {
        L.push(nativeTextRecord(primitive.object, primitive.value, labelHeightDots, dpi, profile.textOffsetMm))
        continue
      }
      pushProtocolWarning(warnings, 'bpla-native-font-fallback', `文字 ${primitive.object.id} 无法用 BPLA 内建字体保真输出，已跳过`, 'error')
      missing++
      continue
    }
    if (primitive.kind === 'barcode') {
      const bar = primitive.object
      if (BPLA_NATIVE_BARCODES.has(bar.symbology)) {
        const record = nativeBarcodeRecord(bar, primitive.value, labelHeightDots, dpi, primitive.humanTextBitmap, profile.barcodeOffsetMm)
        if (record) {
          L.push(record)
          if (primitive.humanTextBitmap && bar.showText) {
            emitBitmap(L, primitive.humanTextBitmap, primitive.labelIndex, `${bar.id}-humantext`, labelHeightDots, dpi, profile.imageOffsetMm)
          }
          continue
        }
      }
      pushProtocolWarning(warnings, 'bpla-native-barcode-fallback', `条码 ${bar.id} 无法原生输出，已跳过`, 'error')
      missing++
      continue
    }
    if (primitive.kind === 'rect') {
      const record = nativeRectRecord(primitive.object, labelHeightDots, dpi)
      if (record) { L.push(record); continue }
      pushProtocolWarning(warnings, 'bpla-native-graphic-fallback', `矩形 ${primitive.object.id} 需要位图输出，已跳过`, 'error')
      missing++
      continue
    }
    if (primitive.kind === 'line') {
      const record = nativeLineRecord(primitive.object, labelHeightDots, dpi)
      if (record) { L.push(record); continue }
      pushProtocolWarning(warnings, 'bpla-native-graphic-fallback', `直线 ${primitive.object.id} 需要位图输出，已跳过`, 'error')
      missing++
      continue
    }
    if (primitive.kind === 'ellipse') {
      const record = nativeEllipseRecord(primitive.object, labelHeightDots, dpi)
      if (record) { L.push(record); continue }
      pushProtocolWarning(warnings, 'bpla-native-graphic-fallback', `椭圆 ${primitive.object.id} 需要位图输出，已跳过`, 'error')
      missing++
      continue
    }
    if (primitive.kind === 'table') {
      pushProtocolWarning(warnings, 'bpla-native-graphic-fallback', `表格 ${primitive.object.id} 需要位图输出，已跳过`, 'error')
      missing++
      continue
    }
    if (primitive.kind === 'image') {
      pushProtocolWarning(warnings, 'bpla-missing-bitmap', `图片 ${primitive.object.id} 缺少预渲染位图，已跳过`, 'error')
      missing++
      continue
    }
  }
  if (missing > 0) {
    pushProtocolWarning(
      warnings,
      'bpla-missing-bitmap',
      `BPLA 页面 ${pageToken} 有 ${missing} 个图元缺少预渲染位图，已跳过；请确认打印预览/位图生成链路`,
      'error'
    )
  }
  L.push(bplaEndPrint())
  return L.join('')
}

/** 供状态/维护页面复用的原始指令前缀。 */
export const BPLA_COMMAND_PREFIX = BPLA_STX
