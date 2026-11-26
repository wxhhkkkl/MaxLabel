import type bwipjs from 'bwip-js'
import { barcodeHumanTextBlockMm, type BarcodeObj } from '../../../shared/domain/objects'
import { displayBarcodeText, normalizeBarcodeValue, readableBarcodeText, usesTwentyFiveOptions } from '../../../shared/domain/barcodeCharset'
import { dmVersionToSize, isSquareMatrixCode, isTwoDimensional } from './barcodeTypes'
import { barcodeHasQrIcon, loadIconImage, qrIconGeometry } from './qrIcon'

type BwipModule = typeof import('bwip-js')
export const MAX_TEXT_CANVAS_SIDE = 16384
export const MAX_TEXT_CANVAS_PIXELS = 16 * 1024 * 1024
/**
 * bwip-js 的渲染倍率（像素/点）。25 让 10 mil（0.254mm）窄条正好落在 18 个像素上，
 * 预览按「X 尺寸」换算出来的条宽才和打印一致（8 倍时 0.254mm 只能落到 1 点，
 * 一维码会被画宽约 39%，打印出来就与预览、与对象框对不上）。
 */
export const BARCODE_RENDER_SCALE = 25
export const BARCODE_PIXELS_PER_MM = BARCODE_RENDER_SCALE * 72 / 25.4
export type BarcodeTextStyle = Pick<BarcodeObj, 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'underline' | 'strikeout' | 'reverse' | 'fontWidthScale' | 'charSpacing'>

/** 供人识读字符占用的高度（毫米）。对象框高度是**含文字**的整高，柱体要给文字让出这一截，
 *  否则整张图永远比对象框高一个固定字高：拖动缩小后再重建会「长回原高度」。 */
export function humanTextBlockMm(style: Pick<BarcodeTextStyle, 'fontSize'>, options?: { humanOffsetMm?: number }): number {
  return barcodeHumanTextBlockMm(style, options)
}

/**
 * 人读文字字号的安全上限：LabelShop 模板里存在 85pt 的条码 HRI 字体，
 * 直接按 70.9px/mm 的矢量尺度画会超过 16k 画布，整条码在编辑器里消失。
 * 按「对象可用宽度 / 字符数」估算，把字号压到能放下的最大值。
 */
export function clampBarcodeHumanTextStyle<T extends BarcodeTextStyle>(
  style: T,
  text: string,
  availableMm: number | undefined
): T {
  if (!availableMm || !Number.isFinite(availableMm) || availableMm <= 0) return style
  const longest = text.split(/\r?\n/).reduce((max, line) => Math.max(max, Array.from(line).length), 0)
  const chars = Math.max(1, longest)
  // 汉字/全角约占 1.0 字宽，拉丁数字约 0.62；按 0.62 估算，宁可多留一点空间。
  const max = Math.max(0.5, availableMm / (chars * 0.62))
  const size = style.fontSize ?? (8 * 25.4) / 72
  return size <= max ? style : { ...style, fontSize: max }
}

/** 旋转 90/270 的条码，HRI 沿对象框高度方向排；其余沿宽度。 */
export function barcodeHumanTextAvailableMm(
  style: BarcodeTextStyle & { rotation?: number },
  widthMm: number | undefined,
  heightMm: number
): number | undefined {
  const rotation = Math.abs((((style.rotation ?? 0) % 360) + 360) % 360)
  return rotation === 90 || rotation === 270 ? heightMm : widthMm
}

export { displayBarcodeText, readableBarcodeText }

interface HumanTextLayout {
  canvas: HTMLCanvasElement
  /** 码区在输出画布里的左上角（像素）—— 供「码区对齐对象框」使用。 */
  barX: number
  barY: number
  /** 人读文字在输出画布里的裁切范围（像素）。 */
  textLeft: number
  textTop: number
  textWidth: number
  textHeight: number
}

function drawHumanText(canvas: HTMLCanvasElement, text: string, pixelsPerMm: number, style: BarcodeTextStyle, options?: import('../types').BarcodeOptions, color = '#000000', transparent = false): HTMLCanvasElement {
  return drawHumanTextLayout(canvas, text, pixelsPerMm, style, options, color, transparent).canvas
}

function drawHumanTextLayout(canvas: HTMLCanvasElement, text: string, pixelsPerMm: number, style: BarcodeTextStyle, options?: import('../types').BarcodeOptions, color = '#000000', transparent = false): HumanTextLayout {
  const output = document.createElement('canvas')
  const measure = output.getContext('2d')!
  const fontSize = Math.max(1, (style.fontSize ?? 8 * 25.4 / 72) * pixelsPerMm)
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${fontSize}px ${JSON.stringify(style.fontFamily ?? 'Arial')}`
  measure.font = font
  const chars = Array.from(text)
  const spacing = (style.charSpacing ?? 0) * pixelsPerMm
  const widthScale = Math.max(0.1, style.fontWidthScale ?? 1)
  const textWidth = Math.max(1, measure.measureText(text).width + Math.max(0, chars.length - 1) * spacing)
  const textHeight = Math.ceil(fontSize * 1.5)
  const gap = Math.max(0, Math.round((options?.humanOffsetMm ?? 0) * pixelsPerMm))
  const width = Math.ceil(Math.max(canvas.width, textWidth * widthScale))
  const height = canvas.height + textHeight + gap
  if (!Number.isFinite(width) || !Number.isFinite(height) || width > MAX_TEXT_CANVAS_SIDE || height > MAX_TEXT_CANVAS_SIDE || width * height > MAX_TEXT_CANVAS_PIXELS) {
    throw new Error('条码文字图片尺寸超限，请减小字号、字宽、间距或导出分辨率')
  }
  output.width = width
  output.height = height
  const context = output.getContext('2d')!
  if (!transparent) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, output.width, output.height) }
  const above = options?.humanPosition === 'above'
  const barX = Math.round((output.width - canvas.width) / 2)
  const barY = above ? textHeight + gap : 0
  context.drawImage(canvas, barX, barY)
  const left = options?.humanAlign === 'left' ? 0 : options?.humanAlign === 'right' ? output.width - textWidth * widthScale : (output.width - textWidth * widthScale) / 2
  context.translate(left, above ? 0 : canvas.height + gap)
  context.scale(widthScale, 1)
  if (style.reverse) { context.fillStyle = color; context.fillRect(0, 0, textWidth, textHeight) }
  context.font = font
  context.fillStyle = style.reverse ? '#ffffff' : color
  context.textBaseline = 'top'
  if (spacing === 0) context.fillText(text, 0, fontSize * 0.15)
  else {
    let x = 0
    for (const char of chars) { context.fillText(char, x, fontSize * 0.15); x += context.measureText(char).width + spacing }
  }
  context.strokeStyle = context.fillStyle
  context.lineWidth = Math.max(1, fontSize / 16)
  for (const y of [style.underline ? fontSize * 1.2 : undefined, style.strikeout ? fontSize * 0.65 : undefined]) {
    if (y === undefined) continue
    context.beginPath(); context.moveTo(0, y); context.lineTo(textWidth, y); context.stroke()
  }
  return {
    canvas: output,
    barX,
    barY,
    textLeft: Math.max(0, left),
    textTop: above ? 0 : canvas.height + gap,
    textWidth: Math.max(1, Math.ceil(textWidth * widthScale)),
    textHeight
  }
}

export interface BarcodeCanvasResult {
  canvas: HTMLCanvasElement
  /** 码区（不含人读文字）在画布里的左上角（像素）。 */
  symbolLeftPx: number
  symbolTopPx: number
  symbolWidthPx: number
  symbolHeightPx: number
  /** 人读文字区域的裁切范围（像素）；没有文字时为 undefined。 */
  humanTextPx?: { left: number; top: number; width: number; height: number }
}

/** Standard QR always reserves four quiet modules on each side. */
export function qrPrintGrid(modules: number, availableDots: number, requestedDots?: number): { moduleDots: number; quietDots: number; side: number } {
  // 自动 X 尺寸放不下时按 1 点/模组兜底：LabelShop 会照打（可能压到对象框外），
  // 不能因为静区不足就把整份打印拒绝掉。
  const moduleDots = requestedDots ?? Math.max(1, Math.floor(availableDots / (modules + 8)))
  return { moduleDots, quietDots: 4 * moduleDots, side: (modules + 8) * moduleDots }
}

/**
 * 按打印 DPI 直接生成二维码画布：`scale = dpi/72`，模组宽度直接落在**整数打印点**上，
 * 不再经过「bwip 8px/mm 图缩到打印 DPI」的重采样 —— 清晰度接近打印机固件原生绘制。
 */
export async function renderBarcodeCanvasAtDpi(bar: BarcodeObj, text: string, dpi: number, onQualityWarning?: (message: string) => void): Promise<BarcodeCanvasResult> {
  const bwipjs = await loadBwip()
  const bo = bar.barcodeOptions
  const rb = resolveBarcode(bar.symbology, text, bo)
  const customText = bar.showText === true && bo?.humanPosition !== 'none'
  const square = isSquareMatrixCode(bar.symbology, bo)
  const qr = bar.symbology === 'qrcode'
  // 方形二维码（QR/Data Matrix）：码区占满对象框，人读文字画在框外下方；
  // 只有一维码/矩形码才从对象框高度里给文字留位置，否则打印位图会比画布短一截。
  const availableHeightMm = bar.h - (bar.reductionMm ?? 0) - (customText && !square ? humanTextBlockMm(bar, bo) : 0)
  const symbolMm = qr ? availableHeightMm : Math.max(2, availableHeightMm)
  const scale = Math.max(1, dpi / 72)
  const targetWidthMm = barcodeTargetWidthMm(bwipjs, bar.symbology, rb, { barcodeOptions: bo }, bar.w)
  const canvas = document.createElement('canvas')
  const dpm = dpi / 25.4
  const rawOptions = { bcid: rb.bcid, text: rb.text, ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo }) }
  let quietDots = 0
  let qrFixedDots: number | undefined
  let quietOverflow = false
  let quietTargetDots: number | undefined
  if (qr) {
    const [matrix] = bwipjs.raw(rawOptions) as Array<{ pixx: number; pixy: number; pixs: number[] }>
    if (!matrix?.pixx || matrix.pixx !== matrix.pixy || matrix.pixs?.length !== matrix.pixx * matrix.pixy) {
      throw new Error('二维码编码器未返回完整点阵')
    }
    const requestedMm = bo?.xSizeFixed ? undefined : bo?.xSizeMm ?? (bo?.xSizeMil === undefined ? undefined : bo.xSizeMil * 0.0254)
    let requestedDots = requestedMm && requestedMm > 0 ? Math.max(1, Math.round(requestedMm * dpm)) : undefined
    qrFixedDots = requestedDots
    const availableDots = Math.floor(Math.min(bar.w, symbolMm) * dpm + 1e-9)
    if (requestedDots && matrix.pixx * requestedDots > availableDots) {
      // 连码区本身都放不进对象框：只能回退到对象框尺寸并告警。
      const requiredMm = Math.ceil((matrix.pixx + 8) * requestedDots / dpm * 100) / 100
      onQualityWarning?.(`按指定 X 尺寸打印时，二维码与四周静区至少需要 ${requiredMm} mm 的宽和高；已按对象框自动缩小`)
      requestedDots = undefined
      qrFixedDots = undefined
    } else if (requestedDots && (matrix.pixx + 8) * requestedDots > availableDots) {
      // 码区本身放得下、只是 4 模组静区放不进对象框（现场 37×37 / 14.78mil / 13.89mm 模板）。
      // 原版按 X 尺寸照打，静区由标签白底提供；这里保持模组点数不变，画布只补到对象框，
      // 不能把模组降到 2 点（否则 13.89mm 的二维码会打印成 9.26mm）。
      quietOverflow = true
    }
    const grid = qrPrintGrid(matrix.pixx, availableDots, requestedDots)
    if (grid.moduleDots < 4) onQualityWarning?.('二维码模组不足 4 个打印点，建议增大二维码或减少数据')
    quietDots = grid.quietDots
    if (quietOverflow) quietTargetDots = Math.max(matrix.pixx * grid.moduleDots, availableDots)
    canvas.width = canvas.height = matrix.pixx * grid.moduleDots
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建二维码打印点阵')
    if (!bar.backgroundTransparent || bo?.inverse) {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.fillStyle = bar.color ?? '#000000'
    for (let y = 0; y < matrix.pixy; y++) for (let x = 0; x < matrix.pixx; x++) {
      if (matrix.pixs[y * matrix.pixx + x]) context.fillRect(x * grid.moduleDots, y * grid.moduleDots, grid.moduleDots, grid.moduleDots)
    }
  } else bwipjs.toCanvas(canvas, {
    bcid: rb.bcid,
    text: rb.text,
    scale,
    ...(square ? { width: symbolMm, height: symbolMm } : { height: symbolMm }),
    ...(targetWidthMm ? { width: targetWidthMm } : {}),
    includetext: false,
    foregroundcolor: (bar.color ?? '#000000').replace('#', ''),
    ...(bar.backgroundTransparent ? {} : { backgroundcolor: 'FFFFFF' }),
    ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo })
  } as unknown as bwipjs.RenderOptions)
  let out = bo?.inverse === true ? invertBarcodeCanvas(canvas) : canvas
  await drawQrIconOnCanvas(out, bar.symbology, bo, canvas.width, rawOptions)
  if (quietDots) {
    // 模组必须是整数打印点，但对象框尺寸通常不是「(模组数+8) × 整数」。
    // 自动 X 尺寸时用空白把画布补到对象框大小：模组中心对齐、静区只多不少，
    // 二维码既清晰又占满对象框；显式 X 尺寸时保持 (模组数+8) × 指定点宽，
    // 让用户指定的模块宽度严格生效。
    const naturalDots = out.width + 2 * quietDots
    // quietOverflow：码区按指定 X 尺寸画满，静区由对象框外的标签白底提供；
    // 画布最多补到对象框，不能把码区+完整静区的更大画布带进打印落位。
    const targetDots = quietTargetDots ?? (qrFixedDots ? naturalDots : Math.max(naturalDots, Math.round(Math.min(bar.w, symbolMm) * dpm)))
    const padded = document.createElement('canvas')
    padded.width = targetDots
    padded.height = targetDots
    const context = padded.getContext('2d')
    if (!context) throw new Error('无法创建二维码静区')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, padded.width, padded.height)
    const offset = Math.floor((targetDots - out.width) / 2)
    context.drawImage(out, offset, offset)
    out = padded
  }
  let symbolLeftPx = 0
  let symbolTopPx = 0
  const symbolWidthPx = out.width
  const symbolHeightPx = out.height
  let humanTextPx: BarcodeCanvasResult['humanTextPx']
  if (customText) {
    const layout = drawHumanTextLayout(out, displayBarcodeText(bar.symbology, rb.displayText ?? rb.text, bo), dpm, bar, bo, bar.color ?? '#000000', false)
    out = layout.canvas
    symbolLeftPx = layout.barX
    symbolTopPx = layout.barY
    humanTextPx = { left: layout.textLeft, top: layout.textTop, width: layout.textWidth, height: layout.textHeight }
  }
  return { canvas: out, symbolLeftPx, symbolTopPx, symbolWidthPx, symbolHeightPx, humanTextPx }
}

export async function loadBwip(): Promise<BwipModule> {
  const module = await import('bwip-js')
  return module.default
}

/** 模10校验字符（Interleaved 2 of 5 / Code39 / Codabar 通用加权算法） */
export function mod10CheckDigit(text: string): string {
  const digits = text.replace(/[^0-9]/g, '')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const d = parseInt(digits[digits.length - 1 - i], 10) || 0
    sum += i % 2 === 0 ? d * 3 : d
  }
  return String((10 - (sum % 10)) % 10)
}

/** 图书馆用校验码（ISBN-13 风格加权，奇位×1 偶位×3） */
export function libraryCheckDigit(text: string): string {
  const digits = text.replace(/[^0-9]/g, '')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const d = parseInt(digits[i], 10) || 0
    sum += i % 2 === 0 ? d * 1 : d * 3
  }
  const c = (10 - (sum % 10)) % 10
  return c === 10 ? '0' : String(c)
}

/**
 * 根据各码制专属选项解析实际渲染用码制与文本：
 * - RSS 类型映射为对应 GS1 DataBar 变体 bcid
 * - Codabar 起始/终止符与校验字符附加到文本
 * - Code39 校验字符附加到文本
 * - 25 码（Code25 / ITF25 / Matrix25 / 中国邮政码）共用的「校验字符」选项（模10）附加到文本
 */
export function resolveBarcode(
  symbology: string,
  text: string,
  bo?: import('../types').BarcodeOptions
): { bcid: string; text: string; displayText?: string } {
  let bcid = symbology
  let t = text
  let displayText: string | undefined
  if (symbology === 'codabar') bcid = 'rationalizedCodabar'
  // Pharmacode 的「双轨」在 bwip-js 里是另一个 bcid（pharmacode2）。
  if (symbology === 'pharmacode' && bo?.pharmacodeTwoTrack === true) bcid = 'pharmacode2'
  if (symbology === 'databaromni' && bo?.rssType && bo.rssType !== 'omni') {
    const map: Record<string, string> = { truncated: 'databartruncated', stacked: 'databarstacked', stackedomni: 'databarstackedomni', limited: 'databarlimited' }
    bcid = map[bo.rssType] || symbology
  }
  if (symbology === 'databaromni') {
    const value = t.trim()
    if (/^\d{13,14}$/.test(value)) t = `(01)${value}`
    else if (/^01\d{13,14}$/.test(value)) t = `(01)${value.slice(2)}`
  }
  if (symbology === 'codabar') {
    const start = bo?.codabarStart ? bo.codabarStart.toUpperCase() : 'A'
    const stop = bo?.codabarStop ? bo.codabarStop.toUpperCase() : 'B'
    let body = t
    if (bo?.codabarCheck === 'mod10') body += mod10CheckDigit(t)
    else if (bo?.codabarCheck === 'library') body += libraryCheckDigit(t)
    t = start + body + stop
  }
  if (bo) {
    if (symbology === 'code39') {
      if (bo.code39Check === 'mod10') t += mod10CheckDigit(t)
      else if (bo.code39Check === 'library') t += libraryCheckDigit(t)
    } else if (usesTwentyFiveOptions(symbology) && bo.itf25Check) {
      // 帮助 label_object_page_barcode_itl25.html：25 码特殊选项包括 Code25、ITF25、
      // Matrix25 和中国邮政码，内置驱动 中 25 码使用模10校验字符。
      t += mod10CheckDigit(t)
    }
  }
  // UPC-E 的规范编码是「号制 1 位 + 6 位数据」，bwip-js 只接受 7/8 位。
  // LabelShop 允许模板只存 6 位；补前导 0 后编码，供人识读文字仍显示原始 6 位。
  if (symbology === 'upce' && /^\d{6}$/.test(t)) {
    displayText = t
    t = `0${t}`
  }
  // Code 39 只允许大写字母；LabelShop 模板里存在小写内容（如 abc123456789），
  // 打印机按大写编码，这里同样转成大写，避免编码器整份拒绝。
  t = normalizeBarcodeValue(symbology, t)
  return { bcid, text: t, ...(displayText ? { displayText } : {}) }
}

/** 将各码制专属选项映射为 bwip-js 渲染参数 */
export function toBwipOptions(symbology: string, text: string, opts?: { barcodeOptions?: import('../types').BarcodeOptions }): Record<string, unknown> {
  const bo = opts?.barcodeOptions
  const o: Record<string, unknown> = {}
  if (!bo) return o
  // 真机 `X 尺寸(&X):` 的 `固定宽度` 档（下拉最后一项）＝**不指定窄条宽度**，由对象宽度决定；
  // 其余 60 个 mil 档按 mil → mm 转发（`probe-sym-pdf417-combos.txt` combo[2]）。
  if (!bo.xSizeFixed) {
    if (bo.xSizeMm && bo.xSizeMm > 0) o.xsize = bo.xSizeMm
    else if (bo.xSizeMil && bo.xSizeMil > 0) o.xsize = bo.xSizeMil * 0.0254
  }
  if (bo.w2n && bo.w2n > 0) o.w2n = bo.w2n
  // PDF 417 的 `层数(&R):` / `列数(&C):`（真机 89 项 / 31 项下拉，`自动` = 不指定）。
  // bwip-js 的 pdf417 编码器接受 `rows` / `columns`（实测两者都会改变输出）。
  if (symbology === 'pdf417') {
    if (bo.pdf417Rows && bo.pdf417Rows > 0) o.rows = bo.pdf417Rows
    if (bo.pdf417Columns && bo.pdf417Columns > 0) o.columns = bo.pdf417Columns
  }
  if (bo.humanPosition === 'above') o.textyoffset = 1
  if (bo.humanPosition === 'none') o.includetext = false
  // 'default'（真机「供人识读字符 · 位置」的第一项）= 由码制默认决定，不额外设置
  if (bo.humanAlign) o.textxalign = bo.humanAlign
  if (bo.humanOffsetMm !== undefined) o.textyoffset = bo.humanOffsetMm
  if (bo.gs1 && (symbology === 'code128' || symbology === 'qrcode' || symbology === 'datamatrix')) o.gs1 = true
  if (symbology === 'datamatrix') o.eclevel = 'S' // DataMatrix page only exposes ECC200.
  // 纠错级别按码制校验后再转发：真机各码制的取值集不同（QR/Micro QR `L|M|Q|H`、
  // PDF 417 `自动|0…8`、汉信码 `1…4`），「自动」在真机是不设值交给编码器（`probe-sym-pdf417-combos.txt`
  // combo[4] = `自动 / 0 / 1 … 8`、`probe-sym-hanxin-combos.txt` combo[2] = `1 / 2 / 3 / 4`）。
  // 不校验就转发会把 `auto` 之类送进 bwip-js（PDF 417 期待数值）→ 这里按各码制的合法集过滤。
  if (bo.eclevel) {
    if (symbology === 'qrcode' && /^[LMQH]$/.test(bo.eclevel)) o.eclevel = bo.eclevel
    else if (symbology === 'pdf417' && /^[0-8]$/.test(bo.eclevel)) o.eclevel = bo.eclevel
    else if (symbology === 'hanxin' && /^[1-4]$/.test(bo.eclevel)) o.eclevel = bo.eclevel
    else if (symbology === 'datamatrix') o.eclevel = 'S' // ECC200
  }
  if (symbology === 'code128' && bo.charset === 'manual') o.parsefnc = true
  if (symbology === 'code39') {
    if (bo.code39Check === 'mod43') {
      o.includecheck = true
      o.includecheckintext = bo.code39Stars === false ? false : true
    }
  }
  if (bo.encoding === 'utf8') {
    o.parse = true
    o.alttext = text
  }
  // 真机「符号版本」下拉（QR 41 项 / Data Matrix 31 项 / Micro QR 5 项 / 汉信码 85 项）：
  // 选「自动」时不设 version，交给 bwip 自己算。
  if (symbology === 'qrcode' && bo.qrVersion && bo.qrVersion !== 'auto') o.version = parseInt(bo.qrVersion, 10)
  if (symbology === 'datamatrix') {
    // bwip-js 的 datamatrix 版本必须是 "行x列"（如 32x32）；传数字会抛 datamatrixVersionFormat。
    const size = dmVersionToSize(bo.dmVersion)
    if (size) o.version = size
  }
  if (symbology === 'microqrcode' && bo.microQrVersion && bo.microQrVersion !== 'auto') {
    const map: Record<string, number> = { M1: 1, M2: 2, M3: 3, M4: 4 }
    o.version = map[bo.microQrVersion] ?? 1
  }
  if (symbology === 'hanxin' && bo.hanxinVersion && bo.hanxinVersion !== 'auto') {
    const version = parseInt(String(bo.hanxinVersion).replace(/^v/, ''), 10)
    if (Number.isFinite(version)) o.version = version
  }
  return o
}

/** 供人识读文字画出来的宽度（毫米）；与 `drawHumanText` 用同一套字号/字距/宽度缩放。 */
export function measureBarcodeTextWidthMm(text: string, style: BarcodeTextStyle): number {
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return 0
  const fontSize = Math.max(1, (style.fontSize ?? 8 * 25.4 / 72) * BARCODE_PIXELS_PER_MM)
  context.font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${fontSize}px ${JSON.stringify(style.fontFamily ?? 'Arial')}`
  const chars = Array.from(text)
  const spacing = (style.charSpacing ?? 0) * BARCODE_PIXELS_PER_MM
  const pixels = context.measureText(text).width + Math.max(0, chars.length - 1) * spacing
  return (pixels * Math.max(0.1, style.fontWidthScale ?? 1)) / BARCODE_PIXELS_PER_MM
}

/** 反白用：把整张条码画布的黑白像素互换（透明像素按白处理）。 */
export function invertBarcodeCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const output = document.createElement('canvas')
  output.width = canvas.width
  output.height = canvas.height
  const context = output.getContext('2d')
  if (!context) return canvas
  // 先铺白底再画：bwip 的透明底在反相后会被当成黑色，导致白码黑底变成整块黑/整块白。
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, output.width, output.height)
  context.drawImage(canvas, 0, 0)
  const image = context.getImageData(0, 0, output.width, output.height)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i]
    data[i + 1] = 255 - data[i + 1]
    data[i + 2] = 255 - data[i + 2]
    data[i + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return output
}

/**
 * 二维码中心图标：按「图标区域」模块数 + 图标百分比算尺寸，在码区中央铺白块再叠单色图标。
 * `symbolPx` 是码区边长（二维码是正方形）；画布下方可能还有人读文字，不能按整张画布居中。
 */
async function drawQrIconOnCanvas(
  canvas: HTMLCanvasElement,
  symbology: string,
  bo: import('../types').BarcodeOptions | undefined,
  symbolPx: number,
  rawOptions: Record<string, unknown>
): Promise<void> {
  if (!barcodeHasQrIcon(symbology, bo) || symbolPx <= 0) return
  const context = canvas.getContext('2d')
  if (!context) return
  const image = await loadIconImage(bo?.qrIconImage as string)
  const areaModules = Math.max(0, Math.floor(bo?.qrIconAreaSize ?? 0))
  let modulePx = 0
  if (areaModules > 0) {
    try {
      // 模块边长 = 码区宽 / 模块数；模块数从 bwip 的原始点阵行宽（pixs.length 的平方根）得到。
      const bwipjs = await loadBwip()
      const raw = (bwipjs as unknown as { raw: (options: Record<string, unknown>) => Array<{ pixs?: unknown[] }> }).raw(rawOptions)
      const pixels = Array.isArray(raw?.[0]?.pixs) ? raw[0].pixs!.length : 0
      const modules = Math.round(Math.sqrt(pixels))
      if (modules > 0) modulePx = symbolPx / modules
    } catch {
      modulePx = 0
    }
  }
  const { iconPx, whitePx } = qrIconGeometry({ symbolPx, modulePx, areaModules, sizePct: bo?.qrIconSizePct })
  const centerX = canvas.width / 2
  const centerY = symbolPx / 2
  context.fillStyle = '#ffffff'
  context.fillRect(Math.round(centerX - whitePx / 2), Math.round(centerY - whitePx / 2), whitePx, whitePx)
  const naturalWidth = image.naturalWidth || image.width || 1
  const naturalHeight = image.naturalHeight || image.height || 1
  const fit = Math.min(iconPx / naturalWidth, iconPx / naturalHeight)
  const drawWidth = Math.max(1, Math.round(naturalWidth * fit))
  const drawHeight = Math.max(1, Math.round(naturalHeight * fit))
  context.drawImage(image, Math.round(centerX - drawWidth / 2), Math.round(centerY - drawHeight / 2), drawWidth, drawHeight)
}

export interface BarcodeRenderOptions {
  barcodeOptions?: import('../types').BarcodeOptions
  moduleWidthMm?: number
  wideRatio?: number
  showText?: boolean
  color?: string
  backgroundTransparent?: boolean
  reductionMm?: number
  humanTextStyle?: BarcodeTextStyle
  /** 对象框宽度（毫米）：「X 尺寸 = 固定宽度」时用它决定条码宽度。 */
  widthMm?: number
}

/** 一维码的模块数（含静区）——按「X 尺寸」换算条码实际宽度用。 */
function barcodeSymbolModules(bwipjs: BwipModule, bcid: string, text: string, opts?: BarcodeRenderOptions): number | null {
  try {
    const raw = (bwipjs as unknown as { raw: (options: Record<string, unknown>) => Array<{ sbs?: number[] }> }).raw({
      bcid,
      text,
      ...toBwipOptions(bcid, text, opts)
    })
    const widths = raw?.[0]?.sbs
    const total = Array.isArray(widths) ? widths.reduce((sum, value) => sum + value, 0) : 0
    return total > 0 ? total : null
  } catch {
    return null
  }
}

/**
 * 一维码的目标符号宽度（毫米）。
 * bwip-js 默认按 1 点窄条画（0.353mm），与打印指令的「X 尺寸」（默认 10 mil = 0.254mm）
 * 对不上；把总宽度按「模块数 × 窄条宽度」告诉 bwip，预览才会与实际打印等宽。
 * 「X 尺寸 = 固定宽度」时由对象框宽度决定。
 */
export function barcodeTargetWidthMm(
  bwipjs: BwipModule,
  symbology: string,
  resolved: { bcid: string; text: string },
  opts?: BarcodeRenderOptions,
  fixedWidthMm?: number
): number | undefined {
  if (isTwoDimensional(symbology) || isSquareMatrixCode(symbology, opts?.barcodeOptions)) return undefined
  const bo = opts?.barcodeOptions
  if (bo?.xSizeFixed === true) return fixedWidthMm && fixedWidthMm > 0 ? fixedWidthMm : undefined
  const moduleMm = bo?.xSizeMm && bo.xSizeMm > 0
    ? bo.xSizeMm
    : bo?.xSizeMil && bo.xSizeMil > 0
      ? bo.xSizeMil * 0.0254
      : 0.254
  const modules = barcodeSymbolModules(bwipjs, resolved.bcid, resolved.text, opts)
  return modules ? modules * moduleMm : undefined
}

/** 条码画布（含人读文字 / 中心图标）的唯一渲染路径：dataURL 与尺寸测量共用。 */
async function renderBarcodeCanvas(symbology: string, text: string, heightMm: number, opts?: BarcodeRenderOptions): Promise<HTMLCanvasElement> {
  const bwipjs = await loadBwip()
  const canvas = document.createElement('canvas')
  const rb = resolveBarcode(symbology, text, opts?.barcodeOptions)
  const hriText = displayBarcodeText(symbology, rb.displayText ?? rb.text, opts?.barcodeOptions)
  const hriStyle = opts?.humanTextStyle
    ? clampBarcodeHumanTextStyle(opts.humanTextStyle, hriText, barcodeHumanTextAvailableMm(opts.humanTextStyle, opts.widthMm, heightMm))
    : undefined
  const customText = opts?.showText === true && opts.barcodeOptions?.humanPosition !== 'none' && hriStyle !== undefined
  /** 反白：白码黑底。 */
  const inverse = opts?.barcodeOptions?.inverse === true
  const xmod: Record<string, unknown> = {}
  if (opts?.moduleWidthMm && opts.moduleWidthMm > 0) xmod.xsize = opts.moduleWidthMm
  if (opts?.wideRatio && opts.wideRatio > 0) xmod.w2n = opts.wideRatio
  const targetWidthMm = barcodeTargetWidthMm(bwipjs, symbology, rb, opts, opts?.widthMm)
  // 方形二维码：人读文字画在码区下方、不占码高（对象框 = 码区）。
  const symbolSize = Math.max(2, heightMm - (opts?.reductionMm ?? 0) - (customText && !isSquareMatrixCode(symbology, opts?.barcodeOptions) ? humanTextBlockMm(hriStyle!, opts?.barcodeOptions) : 0))
  bwipjs.toCanvas(canvas, {
    bcid: rb.bcid,
    text: rb.text,
    scale: BARCODE_RENDER_SCALE,
    // 方形二维码必须同时给 width/height：只给 height 时 bwip 会把 QR 横向固定、纵向拉成矩形
    // （实测 height=10 → 84×42，新建出来就是“扁的”）。
    ...(isSquareMatrixCode(symbology, opts?.barcodeOptions) ? { width: symbolSize, height: symbolSize } : { height: symbolSize }),
    // 一维码按「X 尺寸」锁定总宽，避免预览把 10 mil 画成 1 点（0.353mm）。
    ...(targetWidthMm ? { width: targetWidthMm } : {}),
    includetext: opts?.showText === true,
    foregroundcolor: (opts?.color ?? '#000000').replace('#', ''),
    // 透明底**不能**写成 `FFFFFF00`：bwip-js 不接受 8 位带 alpha 的颜色，会把**整张图渲染成全黑**
    // （round-63 实测：透明像素 0%、暗像素 100%，表现为「新建条码全黑」——新建的条码默认 backgroundTransparent=true）。
    // 要透明底就**不传 backgroundcolor**（bwip 会保留画布透明底：实测 透明 53.2% / 暗 46.8%，条码正常）。
    ...(opts?.backgroundTransparent ? {} : { backgroundcolor: 'FFFFFF' }),
    ...xmod,
    ...toBwipOptions(rb.bcid, rb.text, opts),
    ...(customText ? { includetext: false } : {})
  } as unknown as bwipjs.RenderOptions)
  const rendered = inverse ? invertBarcodeCanvas(canvas) : canvas
  await drawQrIconOnCanvas(rendered, symbology, opts?.barcodeOptions, rendered.width, {
    bcid: rb.bcid,
    text: rb.text,
    ...toBwipOptions(rb.bcid, rb.text, opts)
  })
  return customText
    ? drawHumanText(rendered, hriText, BARCODE_PIXELS_PER_MM, hriStyle!, opts?.barcodeOptions, opts?.color, opts?.backgroundTransparent)
    : rendered
}

/** 生成条码图片 dataURL（PNG） */
export async function barcodeToDataURL(symbology: string, text: string, heightMm: number, opts?: BarcodeRenderOptions): Promise<string> {
  try {
    return (await renderBarcodeCanvas(symbology, text, heightMm, opts)).toDataURL('image/png')
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err))
  }
}

/**
 * 新建一维码时用的实测尺寸（毫米）：编辑器按 1:1 毫米宽度画一维码，真实条宽由
 * 码制 / 数据 / 窄条宽度决定，跟写死的对象框（44mm）对不上；这里按同一渲染路径
 * 反推，让新建对象的框就是条码的实际大小。二维码按对象框等比缩放，不需要测量。
 */
export async function measureBarcodeFrameMm(bar: BarcodeObj, text: string): Promise<{ widthMm: number; heightMm: number } | null> {
  if (isTwoDimensional(bar.symbology) || isSquareMatrixCode(bar.symbology, bar.barcodeOptions)) return null
  const extra = bar as BarcodeObj & { moduleWidthMm?: number; wideRatio?: number }
  try {
    const canvas = await renderBarcodeCanvas(bar.symbology, text, bar.h, {
      humanTextStyle: bar,
      barcodeOptions: bar.barcodeOptions,
      moduleWidthMm: extra.moduleWidthMm,
      wideRatio: extra.wideRatio,
      reductionMm: bar.reductionMm,
      showText: bar.showText,
      color: bar.color,
      backgroundTransparent: bar.backgroundTransparent,
      widthMm: bar.w
    })
    return { widthMm: canvas.width / BARCODE_PIXELS_PER_MM, heightMm: canvas.height / BARCODE_PIXELS_PER_MM }
  } catch {
    return null
  }
}

/** 按目标 DPI 高分辨率生成条码（用于批量导出），可含边空与内容文字，zoom 为放大倍数 */
export async function barcodeToDataURLEx(
  symbology: string,
  text: string,
  heightMm: number,
  opts: { dpi: number; zoom?: number; marginMm: number; marginTopBottomMm?: number; showText: boolean; barcodeOptions?: import('../types').BarcodeOptions; reductionMm?: number; moduleWidthMm?: number; wideRatio?: number; humanTextStyle?: BarcodeTextStyle; widthMm?: number }
): Promise<string> {
  try {
    const bwipjs = await loadBwip()
    const canvas = document.createElement('canvas')
    const scale = (opts.dpi / 25.4) * (opts.zoom ?? 1)
    const rb = resolveBarcode(symbology, text, opts.barcodeOptions)
    const hriText = displayBarcodeText(symbology, rb.displayText ?? rb.text, opts.barcodeOptions)
    const hriSource = opts.humanTextStyle as (BarcodeTextStyle & { rotation?: number }) | undefined
    const hriStyle = hriSource
      ? clampBarcodeHumanTextStyle(hriSource, hriText, barcodeHumanTextAvailableMm(hriSource, opts.widthMm, heightMm))
      : undefined
    const customText = opts.showText && opts.barcodeOptions?.humanPosition !== 'none' && hriStyle !== undefined
    const inverse = opts.barcodeOptions?.inverse === true
    bwipjs.toCanvas(
      canvas,
      {
        bcid: rb.bcid,
        text: rb.text,
        scale,
        ...(() => {
          const symbolSize = Math.max(2, heightMm - (opts.reductionMm ?? 0) - (customText && !isSquareMatrixCode(symbology, opts.barcodeOptions) ? humanTextBlockMm(hriStyle!, opts.barcodeOptions) : 0))
          return isSquareMatrixCode(symbology, opts.barcodeOptions) ? { width: symbolSize, height: symbolSize } : { height: symbolSize }
        })(),
        includetext: opts.showText,
        backgroundcolor: 'FFFFFF',
        paddingx: opts.marginMm * scale,
        paddingy: (opts.marginTopBottomMm ?? opts.marginMm) * scale,
        ...(opts.moduleWidthMm && opts.moduleWidthMm > 0 ? { xsize: opts.moduleWidthMm } : {}),
        ...(opts.wideRatio && opts.wideRatio > 0 ? { w2n: opts.wideRatio } : {}),
        ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: opts.barcodeOptions }),
        ...(customText ? { includetext: false } : {})
      } as unknown as bwipjs.RenderOptions
    )
    const rendered = inverse ? invertBarcodeCanvas(canvas) : canvas
    await drawQrIconOnCanvas(rendered, symbology, opts.barcodeOptions, rendered.width, {
      bcid: rb.bcid,
      text: rb.text,
      ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: opts.barcodeOptions })
    })
    return (customText ? drawHumanText(rendered, hriText, scale * 72 / 25.4, hriStyle!, opts.barcodeOptions) : rendered).toDataURL('image/png')
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err))
  }
}
