import { dmReductionLimit } from '../../../shared/print/barcodeXSize'
import type bwipjs from 'bwip-js'
import { BARCODE_HRI_LINE_HEIGHT, barcodeHumanTextBlockMm, barcodeHumanTextOffsetMm, itf14BearerModeOf, type BarcodeObj } from '../../../shared/domain/objects'
import { code39HasMod43Check, displayBarcodeText, eanCheckDigit, normalizeBarcodeValue, readableBarcodeText, splitEanAddon, usesTwentyFiveOptions } from '../../../shared/domain/barcodeCharset'
import { PDF417_DEFAULT_ROW_HEIGHT, PDF417_MAX_ROWS, pdf417AutoColumns, pdf417Rows } from '../../../shared/print/pdf417'
import { fitBarcodeHumanText } from '../../../shared/print/barcodeHri'
import { pdf417RawCodewords } from './pdf417Compaction'
import { dmVersionToSize, isSquareMatrixCode, isTwoDimensional } from './barcodeTypes'
import { barcodeHasQrIcon, loadIconImage, qrIconGeometry } from './qrIcon'
import { encodeGbk } from './gbk'

type BwipModule = typeof import('bwip-js')
export const MAX_TEXT_CANVAS_SIDE = 16384
export const MAX_TEXT_CANVAS_PIXELS = 16 * 1024 * 1024

/**
 * 条码位图预览的像素/毫米尺度。正常尺寸维持 70.9px/mm；大尺寸条码（如拉长后的反白一维码）
 * 按物理面积降到面积上限以内，避免画布超过 MAX_TEXT_CANVAS_PIXELS 被判成「条码数据无效」。
 */
function previewPixelsPerMm(widthMm: number, heightMm: number): number {
  if (!(widthMm > 0) || !(heightMm > 0)) return BARCODE_PIXELS_PER_MM
  const area = widthMm * heightMm
  if (!Number.isFinite(area) || area <= 0) return BARCODE_PIXELS_PER_MM
  const maxByArea = Math.sqrt((MAX_TEXT_CANVAS_PIXELS * 0.9) / area)
  return Math.max(1, Math.min(BARCODE_PIXELS_PER_MM, maxByArea))
}

/**
 * 最近一次渲染得到的二维码模组数，按「码制 + 原始文本 + 选项」缓存。
 * 编辑器拖动缩放二维码时需要用「新框宽 / 模组数」反推 X 尺寸，让码区跟着框走；
 * 这个计算发生在同步的 object:modified 里，不能现场跑异步编码。
 */
const qrModuleCache = new Map<string, number>()

function qrModuleKey(symbology: string, text: string, bo?: import('../types').BarcodeOptions): string {
  if (!bo) return `${symbology}\u0000${text}\u0000`
  const sorted = Object.keys(bo).sort().map((key) => [key, (bo as Record<string, unknown>)[key]])
  return `${symbology}\u0000${text}\u0000${JSON.stringify(sorted)}`
}

/** 读取最近一次渲染的二维码模组数（没有缓存时返回 undefined）。 */
export function cachedQrModules(symbology: string, text: string, bo?: import('../types').BarcodeOptions): number | undefined {
  return qrModuleCache.get(qrModuleKey(symbology, text, bo))
}

function rememberQrModules(symbology: string, text: string, bo: import('../types').BarcodeOptions | undefined, modules: number): void {
  if (!Number.isFinite(modules) || modules < 1) return
  if (qrModuleCache.size > 256) {
    const oldest = qrModuleCache.keys().next().value
    if (oldest !== undefined) qrModuleCache.delete(oldest)
  }
  qrModuleCache.set(qrModuleKey(symbology, text, bo), modules)
}
/**
 * bwip-js 的渲染倍率（像素/点）。25 让 10 mil（0.254mm）窄条正好落在 18 个像素上，
 * 预览按「X 尺寸」换算出来的条宽才和打印一致（8 倍时 0.254mm 只能落到 1 点，
 * 一维码会被画宽约 39%，打印出来就与预览、与对象框对不上）。
 */
export const BARCODE_RENDER_SCALE = 25
export const BARCODE_PIXELS_PER_MM = BARCODE_RENDER_SCALE * 72 / 25.4
export type BarcodeTextStyle = Pick<BarcodeObj, 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'underline' | 'strikeout' | 'reverse' | 'fontWidthScale' | 'charSpacing' | 'charTemplate'>

/** 一维码的窄条宽度（毫米）。固定宽度时由对象框决定，不使用这里的值。 */
function barcodeModuleMm(bo?: import('../types').BarcodeOptions): number {
  if (bo?.xSizeMm && bo.xSizeMm > 0) return bo.xSizeMm
  if (bo?.xSizeMil && bo.xSizeMil > 0) return bo.xSizeMil * 0.0254
  return 0.254
}

export interface OneDimensionalGrid {
  /** 符号的模块数（含静区）。 */
  modules: number
  /** 每个模块的打印点/像素宽度。 */
  moduleDots: number
  /** 码区宽度（打印点/像素）。固定宽度时由对象框决定。 */
  widthDots: number
  /** 柱体高度（打印点/像素）。 */
  heightDots: number
  /** bwip-js 源图使用的模块倍率；固定宽度时按 1 倍渲染后再拉伸到框宽。 */
  sourceScale: number
}

/**
 * 一维码的打印点几何（唯一尺寸来源）。
 *
 * bwip-js 对一维码只接受整数模块倍率；直接用 `dpi / 72` 这类非整数倍率会把
 * 10mm 柱体画成 7.26mm，进而让人读文字按偏矮的图定位、压进原生柱体。
 * 这里把 X 尺寸先取整到打印点，码宽 = 模块数 × 模块点数；柱高随后精确拉伸到
 * `symbolMm × dpi`，与 TSPL `BARCODE` 固件实际画出的柱体同高。
 */
export function oneDimensionalGrid(
  modules: number,
  moduleMm: number,
  symbolMm: number,
  dpm: number,
  fixedWidthMm?: number
): OneDimensionalGrid {
  const moduleCount = Math.max(1, Math.round(modules))
  const moduleDots = Math.max(1, Math.round(moduleMm * dpm))
  const fixed = fixedWidthMm !== undefined && fixedWidthMm > 0
  return {
    modules: moduleCount,
    moduleDots,
    widthDots: fixed ? Math.max(1, Math.round(fixedWidthMm * dpm)) : moduleCount * moduleDots,
    heightDots: Math.max(1, Math.round(symbolMm * dpm)),
    sourceScale: fixed ? 1 : moduleDots
  }
}

/**
 * 一维码人读文字在打印画布中的左上角（毫米）。
 *
 * LabelShop 的输出里 HRI 位图顶部 = 原生柱体底部 + 垂直偏移；横向居中在
 * 「对象左边缘起、宽 = 模块数 × X 尺寸」的条码区，而不是整张栅格图或对象框。
 */
export function oneDimHumanTextOrigin(
  bar: Pick<BarcodeObj, 'x' | 'y' | 'w' | 'h' | 'fontSize' | 'barcodeAlign' | 'barcodeOptions'> & { symbology?: string },
  codeWidthMm: number,
  textWidthMm: number
): { xMm: number; yMm: number } {
  const bo = bar.barcodeOptions
  const block = barcodeHumanTextBlockMm(bar, bo)
  const barHeightMm = Math.max(1, bar.h - block)
  const above = bo?.humanPosition === 'above'
  const yMm = above ? bar.y : bar.y + barHeightMm + barcodeHumanTextOffsetMm(bar, bo)
  const align = bar.barcodeAlign ?? 'left'
  const codeLeftMm = align === 'left'
    ? bar.x
    : align === 'right'
      ? bar.x + bar.w - codeWidthMm
      : bar.x + (bar.w - codeWidthMm) / 2
  const humanAlign = bo?.humanAlign
  const xMm = humanAlign === 'left' || humanAlign === 'justify'
    ? codeLeftMm
    : humanAlign === 'right'
      ? codeLeftMm + codeWidthMm - textWidthMm
      : codeLeftMm + (codeWidthMm - textWidthMm) / 2
  return { xMm, yMm }
}

/** 供人识读字符占用的高度（毫米）。对象框高度是**含文字**的整高，柱体要给文字让出这一截，
 *  否则整张图永远比对象框高一个固定字高：拖动缩小后再重建会「长回原高度」。 */
export function humanTextBlockMm(style: Pick<BarcodeTextStyle, 'fontSize'> & { symbology?: string }, options?: { humanOffsetMm?: number; humanPosition?: string; inverse?: boolean }): number {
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

/**
 * 编辑器人读文字的字号只受**画布上限**约束，不再按对象框宽度压缩。
 * 打印路径一直按用户设置的字号输出；编辑器按框压字会导致「画布文字比打印小」。
 * 只有极端字号/超长文本会超过 16k 画布时才压缩，且与框大小无关。
 */
function clampHumanTextToCanvas<T extends BarcodeTextStyle>(style: T, text: string): T {
  const longest = text.split(/\r?\n/).reduce((max, line) => Math.max(max, Array.from(line).length), 0)
  const chars = Math.max(1, longest)
  const pxPerMm = BARCODE_PIXELS_PER_MM
  const maxSideMm = MAX_TEXT_CANVAS_SIDE / pxPerMm
  // 文本块约 chars×0.62×字号 宽、字号×HRI 行高高；像素上限再多留 10% 余量。
  const maxByWidth = maxSideMm / (chars * 0.62)
  const maxByHeight = maxSideMm / BARCODE_HRI_LINE_HEIGHT
  const maxByPixels = Math.sqrt(MAX_TEXT_CANVAS_PIXELS) / pxPerMm / Math.sqrt(0.62 * BARCODE_HRI_LINE_HEIGHT * chars) * 0.9
  const max = Math.max(0.1, Math.min(maxByWidth, maxByHeight, maxByPixels))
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
  /** 人读文字裁切区相对码区原点的偏移（像素）；EAN 标准布局用。 */
  humanTextOriginPx?: { x: number; y: number }
  /** 条码柱体（不含静区）在输出画布里的实际宽度（像素）；EAN 标准布局用。 */
  barWidthPx?: number
}

/** 扫描条码画布的实际墨迹左右边界：bwip 的源图可能带静区/1px 边，直接按画布宽算模块会错位。 */
function barcodeInkBounds(canvas: HTMLCanvasElement): { left: number; width: number } | null {
  const context = canvas.getContext('2d')
  if (!context) return null
  const { width, height } = canvas
  const data = context.getImageData(0, 0, width, height).data
  let left = width
  let right = -1
  const stepY = Math.max(1, Math.floor(height / 40))
  for (let y = 0; y < height; y += stepY) {
    const row = y * width * 4
    for (let x = 0; x < width; x++) {
      const index = row + x * 4
      if (data[index + 3] > 0 && data[index] < 128 && data[index + 1] < 128 && data[index + 2] < 128) {
        if (x < left) left = x
        if (x > right) right = x
      }
    }
  }
  return right >= left ? { left, width: right - left + 1 } : null
}

/** 指定水平范围内最下方的深色像素 y（保护条延伸要从柱体实际底边开始）。 */
function barcodeInkBottom(canvas: HTMLCanvasElement, x0: number, x1: number): number | null {
  const context = canvas.getContext('2d')
  if (!context) return null
  const { width, height } = canvas
  const from = Math.max(0, Math.min(width, Math.round(x0)))
  const to = Math.max(from, Math.min(width, Math.round(x1)))
  if (to <= from) return null
  const data = context.getImageData(0, 0, width, height).data
  let bottom = -1
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4
    for (let x = from; x < to; x += 1) {
      const index = row + x * 4
      if (data[index + 3] > 0 && data[index] < 128 && data[index + 1] < 128 && data[index + 2] < 128) {
        bottom = y
        break
      }
    }
  }
  return bottom >= 0 ? bottom : null
}

/**
 * EAN-13 / EAN-8 / UPC-A 的标准人读文字布局。
 * 与普通一维码不同：首位在条码左侧静区，左右各 6 位分组，保护条延伸到文字区。
 */
export interface EanHriSpec {
  moduleCount: number
  leftQuietModules: number
  rightQuietModules: number
  /** centerModule 以码区左边缘为 0，可为负（左静区）或大于 moduleCount（右静区）。 */
  groups: Array<{ text: string; centerModule: number }>
  /** 需要向下延伸的保护条模块序号。 */
  guardModules: number[]
  /** EAN/UPC 附加码：startModule 以主码左边缘为 0，附带附加码文本。 */
  addon?: { text: string; startModule: number; modules: number }
}

/** UPC-A 左半区 L 码（1=条），用于找出首位/校验位需要延伸的柱体。 */
const UPCA_L_PATTERNS = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011'
]

const EAN_ADDON_GAP_MODULES = 9

export function eanHriSpec(symbology: string, text: string, addonText?: string): EanHriSpec | null {
  const digits = (text ?? '').trim()
  if (!/^\d+$/.test(digits)) return null
  const addonModules = addonText?.length === 2 ? 20 : addonText?.length === 5 ? 47 : 0
  const withAddon = (spec: EanHriSpec): EanHriSpec => {
    if (!addonModules || !addonText) return spec
    return {
      ...spec,
      moduleCount: spec.moduleCount + EAN_ADDON_GAP_MODULES + addonModules,
      addon: { text: addonText, startModule: spec.moduleCount + EAN_ADDON_GAP_MODULES, modules: addonModules }
    }
  }
  if (symbology === 'ean13' && digits.length === 13) {
    return withAddon({
      moduleCount: 95,
      leftQuietModules: 11,
      rightQuietModules: 7,
      groups: [
        { text: digits[0], centerModule: -5.5 },
        { text: digits.slice(1, 7), centerModule: 24 },
        { text: digits.slice(7, 13), centerModule: 71 }
      ],
      guardModules: [0, 2, 46, 48, 92, 94]
    })
  }
  if (symbology === 'ean8' && digits.length === 8) {
    return withAddon({
      moduleCount: 67,
      leftQuietModules: 7,
      rightQuietModules: 7,
      groups: [
        { text: digits.slice(0, 4), centerModule: 17 },
        { text: digits.slice(4, 8), centerModule: 50 }
      ],
      guardModules: [0, 2, 32, 34, 64, 66]
    })
  }
  if (symbology === 'upca' && digits.length === 12) {
    // UPC-A 的保护条延伸：前后各 4 根、中间 2 根。
    // 前后除 101 保护条外，还要把外侧号制位/校验位本身的柱体一起延伸，文字才能连上条码。
    const guard = new Set([0, 2, 46, 48, 92, 94])
    const leftBits = UPCA_L_PATTERNS[Number(digits[0])] ?? ''
    for (let index = 0; index < 7; index++) {
      if (leftBits[index] === '1') guard.add(3 + index)
    }
    const checkBits = (UPCA_L_PATTERNS[Number(digits[11])] ?? '')
      .split('').map((bit) => (bit === '1' ? '0' : '1')).join('')
    for (let index = 0; index < 7; index++) {
      if (checkBits[index] === '1') guard.add(85 + index)
    }
    return withAddon({
      moduleCount: 95,
      leftQuietModules: 9,
      rightQuietModules: 9,
      // UPC-A 的左半区第一位是号制位、右半区最后一位是校验位，二者都印在条码外侧；
      // 中间的 5+5 数据位分别占模块 10..45 / 50..85，中心是 27.5 / 67.5。
      groups: [
        { text: digits[0], centerModule: -4.5 },
        { text: digits.slice(1, 6), centerModule: 27.5 },
        { text: digits.slice(6, 11), centerModule: 67.5 },
        { text: digits[11], centerModule: 99.5 }
      ],
      guardModules: [...guard].sort((a, b) => a - b)
    })
  }
  if (symbology === 'upce' && digits.length === 8) {
    return withAddon({
      moduleCount: 51,
      leftQuietModules: 9,
      rightQuietModules: 7,
      groups: [
        { text: digits[0], centerModule: -4.5 },
        { text: digits.slice(1, 7), centerModule: 24 },
        { text: digits[7], centerModule: 54.5 }
      ],
      // UPC-E 首位不占柱体位，只有起始 101（2 根）和终止 010101（3 根）需要延伸。
      guardModules: [0, 2, 46, 48, 50]
    })
  }
  return null
}

function invertColorHex(color: string): string {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (!match) return '#ffffff'
  const hex = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1]
  return `#${(0xffffff ^ parseInt(hex, 16)).toString(16).padStart(6, '0')}`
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
  const justify = options?.humanAlign === 'justify'
  const fit = fitBarcodeHumanText({
    glyphWidthPx: measure.measureText(text).width,
    charCount: chars.length,
    spacingPx: (style.charSpacing ?? 0) * pixelsPerMm,
    widthScale: Math.max(0.1, style.fontWidthScale ?? 1),
    frameWidthPx: canvas.width,
    justify
  })
  const spacing = fit.spacingPx
  const widthScale = fit.widthScale
  const textWidth = fit.textWidthPx
  const textHeight = Math.ceil(fontSize * BARCODE_HRI_LINE_HEIGHT)
  const gap = Math.max(0, Math.round((options?.humanOffsetMm ?? 0) * pixelsPerMm))
  const width = Math.ceil(Math.max(canvas.width, textWidth * widthScale) - (justify ? 1e-4 : 0))
  const height = canvas.height + textHeight + gap
  if (!Number.isFinite(width) || !Number.isFinite(height) || width > MAX_TEXT_CANVAS_SIDE || height > MAX_TEXT_CANVAS_SIDE || width * height > MAX_TEXT_CANVAS_PIXELS) {
    throw new Error('条码文字图片尺寸超限，请减小字号、字宽、间距或导出分辨率')
  }
  output.width = width
  output.height = height
  const context = output.getContext('2d')!
  const inverse = options?.inverse === true
  // 反白：整个对象（含人读文字块与垂直偏移间隔）统一铺黑底；人读文字用反色。
  if (inverse) {
    context.fillStyle = '#000000'
    context.fillRect(0, 0, output.width, output.height)
  } else if (!transparent) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, output.width, output.height) }
  const above = options?.humanPosition === 'above'
  const barX = Math.round((output.width - canvas.width) / 2)
  const barY = above ? textHeight + gap : 0
  context.drawImage(canvas, barX, barY)
  const left = options?.humanAlign === 'left' || justify ? 0 : options?.humanAlign === 'right' ? output.width - textWidth * widthScale : (output.width - textWidth * widthScale) / 2
  context.translate(left, above ? 0 : canvas.height + gap)
  context.scale(widthScale, 1)
  if (style.reverse) { context.fillStyle = inverse ? invertColorHex(color) : color; context.fillRect(0, 0, textWidth, textHeight) }
  context.font = font
  context.fillStyle = inverse
    ? invertColorHex(style.reverse ? '#ffffff' : color)
    : style.reverse ? '#ffffff' : color
  context.textBaseline = 'top'
  if (spacing === 0) context.fillText(text, 0, fontSize * 0.1)
  else {
    let x = 0
    for (const char of chars) { context.fillText(char, x, fontSize * 0.1); x += context.measureText(char).width + spacing }
  }
  context.strokeStyle = context.fillStyle
  context.lineWidth = Math.max(1, fontSize / 16)
  for (const y of [style.underline ? fontSize * 1.02 : undefined, style.strikeout ? fontSize * 0.6 : undefined]) {
    if (y === undefined) continue
    context.beginPath(); context.moveTo(0, y); context.lineTo(textWidth, y); context.stroke()
  }
  return {
    canvas: output,
    barX,
    barY,
    textLeft: Math.max(0, left),
    textTop: above ? 0 : canvas.height + gap,
    textWidth: Math.max(1, Math.ceil(textWidth * widthScale - (justify ? 1e-4 : 0))),
    textHeight
  }
}

/**
 * EAN/UPC 标准布局：把条码画布扩出左右静区，首位/校验位放在静区，
 * 左右两组文字分别居中在各自半区，保护条向下延伸进文字区。
 */
/**
 * EAN/UPC 人读文字的纵向起点补偿。
 *
 * `fillText(..., textBaseline='top')` 的 y 是字体 em 框顶部，数字墨迹顶部还会再低
 * 「字体上伸 − 字形墨迹上伸」（约 0.2em），于是设置 0.2mm 间隙实际会多出 0.4–0.6mm。
 * 返回负值把绘制原点上移，让**可见间隙**等于「垂直偏移」设置值。
 */
export function eanHriInkTopOffsetPx(fontAscentPx: number, glyphAscentPx: number): number {
  if (!(fontAscentPx > 0) || !(glyphAscentPx > 0) || glyphAscentPx > fontAscentPx) return 0
  return glyphAscentPx - fontAscentPx
}

/**
 * EAN/UPC 人读文字与柱体的可见间隙（像素）：严格按「垂直偏移」设置，不再强加 1mm 最小间距。
 * 标准 EAN/UPC 的 HRI 应紧贴柱体底部、填满保护条脚之间的区间（垂直偏移默认 0；
 * 原版 .lsdx 导入时 EAN/UPC 会写 0.2mm）。
 */
export function eanHriGapPx(requestedMm: number, pixelsPerMm: number): number {
  return Math.max(0, Math.round((Number.isFinite(requestedMm) ? requestedMm : 0) * pixelsPerMm))
}

// Each encoded EAN/UPC digit occupies seven modules. Use the same snapped
// pitch for sizing the text block before drawing bars in preview and print.
// A fixed frame includes both quiet zones. Only the inner width goes to BWIPP.
function eanInnerWidth(spec: EanHriSpec, frameMm: number): number {
  return frameMm * spec.moduleCount / (spec.leftQuietModules + spec.moduleCount + spec.rightQuietModules)
}

function eanTextStyle(
  spec: EanHriSpec, style: BarcodeTextStyle, heightMm: number, dpi: number,
  moduleMm: number, fixedWidthMm?: number, offsetMm = 0
): BarcodeTextStyle {
  const dpm = dpi / 25.4
  const grid = oneDimensionalGrid(spec.moduleCount, moduleMm, heightMm, dpm, fixedWidthMm)
  const pitch = 7 * grid.widthDots / spec.moduleCount / dpm
  const available = Math.max(0, heightMm - Math.max(0, offsetMm))
  // Leave room for the bars even on very wide, short labels.
  const fontSize = Math.max(1 / dpm, Math.min(pitch * 1.5, available * 0.4 / BARCODE_HRI_LINE_HEIGHT))
  return { ...style, fontSize }
}

function drawEanHumanTextLayout(
  canvas: HTMLCanvasElement,
  spec: EanHriSpec,
  pixelsPerMm: number,
  style: BarcodeTextStyle,
  _options?: import('../types').BarcodeOptions,
  color = '#000000',
  transparent = false,
  frameMm?: number
): HumanTextLayout {
  const measureCanvas = document.createElement('canvas')
  const measure = measureCanvas.getContext('2d')!
  const fontSize = Math.max(1, (style.fontSize ?? (8 * 25.4) / 72) * pixelsPerMm)
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${fontSize}px ${JSON.stringify(style.fontFamily ?? 'Arial')}`
  measure.font = font
  const widthScale = Math.max(0.1, style.fontWidthScale ?? 1)
  const textHeight = Math.ceil(fontSize * BARCODE_HRI_LINE_HEIGHT)
  const glyphMetrics = measure.measureText('0')
  const glyphAscentRaw = Number(glyphMetrics.actualBoundingBoxAscent)
  const glyphDescentRaw = Number(glyphMetrics.actualBoundingBoxDescent)
  const glyphAscent = Number.isFinite(glyphAscentRaw) && glyphAscentRaw > 0 ? glyphAscentRaw : fontSize * 0.75
  const glyphDescent = Number.isFinite(glyphDescentRaw) && glyphDescentRaw > 0 ? glyphDescentRaw : fontSize * 0.25
  const inkHeightPx = Math.ceil(glyphAscent + glyphDescent)
  const fontAscentRaw = Number(glyphMetrics.fontBoundingBoxAscent)
  const fontAscent = Number.isFinite(fontAscentRaw) && fontAscentRaw > 0 ? fontAscentRaw : glyphAscent
  // EAN/UPC 标准布局始终让数字贴住柱体底部、填满保护条脚区间（不受旧模板遗留的垂直偏移影响）。
  const requestedGapPx = 0
  const gap = 0
  // bwip 画布可能带左右静区/1px 边：以实际墨迹为条码柱体，否则按整张画布宽算模块会逐列累积错位。
  const ink = barcodeInkBounds(canvas)
  const symbolLeft = ink?.left ?? 0
  const symbolWidth = ink?.width ?? canvas.width
  // bwip 画布的上下可能带留白：保护条必须从**主码柱体实际底边**开始向下延伸，
  // 否则会从画布底边开始，和上方柱体之间空一截（现场「0 后面的杠没连起来」）。
  // 附加码柱体可能比主码更低，不能拿整张画布的墨迹底边当主码底边。
  const modulePx = symbolWidth / spec.moduleCount
  // 只测主码本身。缩放时附加码首列可能比理论起点早一个像素，
  // 把码间空白也计入测量会误把附加码底边当作主码底边。
  const mainModules = spec.addon ? spec.addon.startModule - EAN_ADDON_GAP_MODULES : spec.moduleCount
  const mainInkBottom = barcodeInkBottom(canvas, symbolLeft, symbolLeft + mainModules * modulePx)
    ?? canvas.height - 1
  const quietLeft = spec.leftQuietModules * modulePx
  const quietRight = spec.rightQuietModules * modulePx
  const barX = Math.round(quietLeft)
  const barY = 0
  const width = frameMm && frameMm > 0
    ? Math.max(barX + symbolWidth, Math.round(frameMm * pixelsPerMm))
    : Math.ceil(barX + symbolWidth + quietRight)
  // 保留块仍按用户设置的垂直偏移计算；最小可见间隙只在块内下移文字。
  const height = canvas.height + requestedGapPx + textHeight
  if (!Number.isFinite(width) || !Number.isFinite(height) || width > MAX_TEXT_CANVAS_SIDE || height > MAX_TEXT_CANVAS_SIDE || width * height > MAX_TEXT_CANVAS_PIXELS) {
    throw new Error('条码文字图片尺寸超限，请减小字号、字宽、间距或导出分辨率')
  }
  const output = document.createElement('canvas')
  output.width = Math.max(1, width)
  output.height = Math.max(1, height)
  const context = output.getContext('2d')!
  if (!transparent) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, output.width, output.height) }
  // 附加码的保护条下伸会让主码提前结束。去掉这段额外高度，只沿纵向
  // 补齐柱体，保持主码文字基线、条宽和对象总高度与无附加码时一致。
  const sourceHeight = spec.addon ? mainInkBottom + 1 : canvas.height
  context.imageSmoothingEnabled = false
  context.drawImage(canvas, symbolLeft, 0, symbolWidth, sourceHeight, barX, barY, symbolWidth, canvas.height)
  const guardTop = spec.addon ? canvas.height - 1 : mainInkBottom
  // 保护条向下延伸：只加在 guardModules 的黑色模块列上，文字分组避开这些列。
  // 保护条脚应一直延伸到数字墨迹底部，让数字贴着柱体底边并填满保护条脚之间的区间。
  const guardHeight = Math.min(
    output.height - guardTop,
    Math.max(0, (spec.addon ? canvas.height : mainInkBottom) - guardTop) + gap + inkHeightPx
  )
  if (guardHeight > 0) {
    // 缩减量（BWR）已经把柱体黑条右边缘收窄；保护条脚的宽度也必须取**实际柱体宽度**，
    // 不能按整模块宽度画，否则脚会比上面那条宽（现场 EAN-13 缩减后脚没缩）。
    const sourceContext = canvas.getContext('2d')
    const sourceData = sourceContext?.getImageData(0, 0, canvas.width, canvas.height).data
    const guardRow = Math.max(0, Math.min(canvas.height - 1, Math.floor(mainInkBottom * 0.5)))
    const sourceInk = (x: number): boolean => {
      if (!sourceData || x < 0 || x >= canvas.width) return false
      const i = (guardRow * canvas.width + x) * 4
      return sourceData[i + 3] > 0 && (sourceData[i] < 245 || sourceData[i + 1] < 245 || sourceData[i + 2] < 245)
    }
    const guardRun = (index: number): { start: number; end: number } | null => {
      const moduleStart = Math.round(symbolLeft + index * modulePx)
      const moduleEnd = Math.round(symbolLeft + (index + 1) * modulePx)
      let x = Math.max(0, moduleStart - 1)
      while (x <= moduleEnd + 1 && !sourceInk(x)) x += 1
      if (x > moduleEnd + 1) return null
      let start = x
      while (start > 0 && sourceInk(start - 1)) start -= 1
      let end = x
      while (end < canvas.width - 1 && sourceInk(end + 1)) end += 1
      return { start, end: end + 1 }
    }
    context.fillStyle = '#000000'
    for (const index of spec.guardModules) {
      const run = guardRun(index)
      const x0 = run ? Math.round(barX + (run.start - symbolLeft)) : Math.round(barX + index * modulePx)
      const x1 = run ? Math.round(barX + (run.end - symbolLeft)) : Math.round(barX + (index + 1) * modulePx)
      context.fillRect(x0, guardTop, Math.max(1, x1 - x0), guardHeight)
    }
  }
  // EAN/UPC 附加码：附加码柱体顶部让出文字高度，数字按 HRI 字体居中画在上方。
  if (spec.addon) {
    const addonX0 = Math.round(barX + spec.addon.startModule * modulePx)
    const addonX1 = Math.round(barX + (spec.addon.startModule + spec.addon.modules) * modulePx)
    const addonWidth = Math.max(1, addonX1 - addonX0)
    // 从码间空白内开始清除，避免取整后附加码首列在文字旁残留细线。
    const clearLeft = Math.max(barX, addonX0 - Math.floor(EAN_ADDON_GAP_MODULES * modulePx / 2))
    if (transparent) context.clearRect(clearLeft, 0, output.width - clearLeft, textHeight)
    else { context.fillStyle = '#ffffff'; context.fillRect(clearLeft, 0, output.width - clearLeft, textHeight) }
    context.save()
    context.font = font
    context.fillStyle = color
    context.textAlign = 'center'
    // 以数字墨迹底边定位，避免字体自带的下留白叠加到间隙中。
    context.textBaseline = 'alphabetic'
    const metrics = context.measureText(spec.addon.text)
    const addonGap = Math.min(Math.round(modulePx), Math.max(0, textHeight - inkHeightPx))
    const baseline = textHeight - addonGap - metrics.actualBoundingBoxDescent
    context.translate(addonX0 + addonWidth / 2, baseline)
    context.scale(widthScale, 1)
    context.fillText(spec.addon.text, 0, 0)
    context.restore()
  }
  // 用字母基线定位：基线 = 墨迹顶部（柱底 + 垂直偏移）+ 字形墨迹上伸，数字墨迹顶部严格贴柱底。
  // EAN/UPC 标准布局每位数字居中落在自己的 7 模块字符格内（如 EAN-13 左组 6 位中心分别在
  // 模块 6.5/13.5/.../41.5），数字自然均匀撑满两侧保护条脚之间的区间，不随字号缩小挤在中间。
  const drawGroup = (text: string, centerModule: number) => {
    const chars = Array.from(text)
    const centerX = barX + centerModule * modulePx
    const cellPitch = 7 * modulePx
    const charCenters = chars.length > 1
      ? chars.map((_, index) => centerX + (index - (chars.length - 1) / 2) * cellPitch)
      : [centerX]
    const advances = chars.map((char) => measure.measureText(char).width)
    const glyphLefts = charCenters.map((cx, index) => cx - (advances[index] * widthScale) / 2)
    const glyphRights = charCenters.map((cx, index) => cx + (advances[index] * widthScale) / 2)
    const groupLeft = Math.min(...glyphLefts)
    const groupRight = Math.max(...glyphRights)
    const groupWidth = Math.max(1, groupRight - groupLeft)
    const baseY = canvas.height + gap
    context.save()
    if (style.reverse) {
      context.fillStyle = color
      context.fillRect(groupLeft, baseY, groupWidth, textHeight)
    }
    context.font = font
    context.fillStyle = style.reverse ? '#ffffff' : color
    context.textBaseline = 'alphabetic'
    context.textAlign = 'center'
    for (let index = 0; index < chars.length; index += 1) {
      context.save()
      context.translate(charCenters[index], baseY)
      context.scale(widthScale, 1)
      context.fillText(chars[index], 0, glyphAscent)
      context.restore()
    }
    context.strokeStyle = context.fillStyle
    context.lineWidth = Math.max(1, fontSize / 16)
    for (const y of [
      style.underline ? glyphAscent + fontSize * 1.02 - fontAscent : undefined,
      style.strikeout ? glyphAscent + fontSize * 0.6 - fontAscent : undefined
    ]) {
      if (y === undefined) continue
      context.beginPath()
      context.moveTo(groupLeft, baseY + y)
      context.lineTo(groupRight, baseY + y)
      context.stroke()
    }
    context.restore()
  }
  for (const group of spec.groups) drawGroup(group.text, group.centerModule)
  return {
    canvas: output,
    barX,
    barY,
    textLeft: 0,
    textTop: canvas.height,
    textWidth: output.width,
    textHeight: requestedGapPx + textHeight,
    humanTextOriginPx: { x: 0 - barX, y: canvas.height - barY },
    barWidthPx: symbolWidth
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
  /** 人读文字裁切区相对码区原点的偏移（像素）；EAN 标准布局下文字会伸到条码左侧静区。 */
  humanTextOriginPx?: { x: number; y: number }
}

export interface QrModuleGrid {
  /** bwip 原始矩阵边长（模组数）。 */
  modules: number
  /** 每个模组的整数点/像素宽度。 */
  moduleDots: number
  /** 码区边长（点/像素）= modules × moduleDots。 */
  sideDots: number
}

/**
 * 二维码的物理几何（唯一尺寸来源）：**码区 = 模组数 × 模组宽度**。
 *
 * - 指定 X 尺寸：模组宽度 = X 尺寸（换算成整数点），**始终按 X 照打**；
 *   对象框只是摆位框，是否超出标签由打印阶段判断（超出会被裁切并告警）。
 * - 自动 / 固定宽度：由对象框决定，取框内放得下的最大整数模组。
 *
 * 静区不占对象框，由标签白底提供。编辑器与打印都调用这里，`dpm` 只是各自的像素/打印点密度。
 */
export function qrModuleGrid(
  modules: number,
  frameWidthMm: number,
  frameHeightMm: number,
  dpm: number,
  requestedModuleMm?: number
): QrModuleGrid {
  const moduleCount = Math.max(1, Math.round(modules))
  // 对象框的打印点数按四舍五入取整：LabelShop 实测 18.14mm @203dpi = 145 点，
  // 29×5 点正好落满；用 floor 会少算 1 点。
  const availableDots = Math.round(Math.min(frameWidthMm, frameHeightMm) * dpm)
  const moduleDots = requestedModuleMm && requestedModuleMm > 0
    ? Math.max(1, Math.round(requestedModuleMm * dpm))
    : Math.max(1, Math.floor(availableDots / moduleCount))
  return { modules: moduleCount, moduleDots, sideDots: moduleCount * moduleDots }
}

/**
 * 把二维码点阵画到画布。`scale` 用于编辑器：把打印机整数点放大到编辑器画布分辨率，
 * 保持与打印完全相同的模组边界。
 */
function drawQrModules(
  context: CanvasRenderingContext2D,
  matrix: { pixx: number; pixy: number; pixs: number[] },
  moduleDots: number,
  color: string,
  offsetX = 0,
  offsetY = 0,
  scale = 1
): void {
  context.fillStyle = color
  for (let y = 0; y < matrix.pixy; y++) {
    for (let x = 0; x < matrix.pixx; x++) {
      if (!matrix.pixs[y * matrix.pixx + x]) continue
      const left = offsetX + Math.round(x * moduleDots * scale)
      const top = offsetY + Math.round(y * moduleDots * scale)
      const right = offsetX + Math.round((x + 1) * moduleDots * scale)
      const bottom = offsetY + Math.round((y + 1) * moduleDots * scale)
      context.fillRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top))
    }
  }
}

/**
 * 一维码栅格：按打印点整数模块宽度生成，再精确拉伸到目标柱高。
 *
 * bwip-js 的 `width`/`height` 受整数模块倍率限制，不能直接得到 203dpi 的物理尺寸；
 * 先按 `moduleDots` 倍率生成源图（模块边界整齐），再缩放到「模块数×moduleDots」宽、
 * `symbolMm×dpm` 高。条码柱体是竖直线，纵向拉伸不会改变可读性。
 */
function renderOneDimensionalCanvas(opts: {
  bwipjs: BwipModule
  bcid: string
  text: string
  barcodeOptions?: import('../types').BarcodeOptions
  moduleMm: number
  symbolMm: number
  dpm: number
  printerDpi: number
  fixedWidthMm?: number
  color: string
  backgroundTransparent: boolean
  xsizeOverride?: number
  wideRatio?: number
  /** 缩减量（毫米）：只缩黑条，白空/条码总宽不变。 */
  reductionMm?: number
}): { canvas: HTMLCanvasElement; widthDots: number; heightDots: number; moduleDots: number } {
  const moduleMm = opts.xsizeOverride && opts.xsizeOverride > 0 ? opts.xsizeOverride : opts.moduleMm
  const modules = barcodeSymbolModules(opts.bwipjs, opts.bcid, opts.text, { barcodeOptions: opts.barcodeOptions }, {
    ...(opts.xsizeOverride && opts.xsizeOverride > 0 ? { xsize: opts.xsizeOverride } : {}),
    ...(opts.wideRatio && opts.wideRatio > 0 ? { w2n: opts.wideRatio } : {})
  }) ?? 1
  const printerDpm = opts.printerDpi / 25.4
  const grid = oneDimensionalGrid(modules, moduleMm, opts.symbolMm, printerDpm, opts.fixedWidthMm)
  const widthPx = Math.max(1, Math.round(grid.widthDots * opts.dpm / printerDpm))
  const heightPx = Math.max(1, Math.round(opts.symbolMm * opts.dpm))
  const source = document.createElement('canvas')
  opts.bwipjs.toCanvas(source, {
    bcid: opts.bcid,
    text: opts.text,
    // 整数倍率：bwip-js 对一维码只认整数模块宽度。
    scale: grid.sourceScale,
    height: opts.symbolMm,
    includetext: false,
    foregroundcolor: opts.color.replace('#', ''),
    ...(opts.xsizeOverride && opts.xsizeOverride > 0 ? { xsize: opts.xsizeOverride } : {}),
    ...(opts.wideRatio && opts.wideRatio > 0 ? { w2n: opts.wideRatio } : {}),
    ...toBwipOptions(opts.bcid, opts.text, { barcodeOptions: opts.barcodeOptions })
  } as unknown as bwipjs.RenderOptions)
  const canvas = document.createElement('canvas')
  canvas.width = widthPx
  canvas.height = heightPx
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建一维码打印点阵')
  if (!opts.backgroundTransparent) {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.imageSmoothingEnabled = false
  // BWIPP can pad odd-width symbols to an even canvas width. Rescaling that
  // transparent column with the bars steals one dot from an interior module.
  let sourceWidth = source.width
  if (sourceWidth === grid.modules * grid.sourceScale + 1) {
    const edge = source.getContext('2d')?.getImageData(sourceWidth - 1, 0, 1, source.height).data
    if (edge?.every((value, index) => index % 4 !== 3 || value === 0)) sourceWidth--
  }
  // EAN/UPC 带附加码时，bwip 生成的源图画布比主码柱体高（附加码柱体画得更长），
  // 直接整张拉伸会把主码柱体压矮、底部留白，HRI 文字就被挤到下方形成空隙。
  // 这里按主码柱体实际底边裁掉源图多余的底部再缩放到目标高度，主码柱体填满文字区上方的码高。
  let sourceDrawHeight = source.height
  if (['ean13', 'ean8', 'upca', 'upce'].includes(opts.bcid) && /\s/.test(opts.text)) {
    const sourceContext = source.getContext('2d')
    if (sourceContext) {
      const sourceData = sourceContext.getImageData(0, 0, source.width, source.height).data
      const isInk = (index: number): boolean => {
        if (sourceData[index + 3] <= 128) return false
        return !(sourceData[index] > 245 && sourceData[index + 1] > 245 && sourceData[index + 2] > 245)
      }
      let firstInkColumn = -1
      for (let x = 0; x < source.width && firstInkColumn < 0; x += 1) {
        for (let y = 0; y < source.height; y += 1) {
          if (isInk((y * source.width + x) * 4)) { firstInkColumn = x; break }
        }
      }
      if (firstInkColumn >= 0) {
        let bottom = -1
        for (let y = source.height - 1; y >= 0; y -= 1) {
          if (isInk((y * source.width + firstInkColumn) * 4)) { bottom = y; break }
        }
        if (bottom > 0 && bottom + 1 < source.height) sourceDrawHeight = bottom + 1
      }
    }
  }
  context.drawImage(source, 0, 0, sourceWidth, sourceDrawHeight, 0, 0, widthPx, heightPx)
  // BWR：按选中的缩减量缩黑条；上限由最细黑条决定（至少留 5mil）。
  // 实际窄条 = 打印机整数点取整后的宽度；BWR 上限也必须按它算。
  const actualModuleMm = opts.fixedWidthMm && opts.fixedWidthMm > 0 && modules > 0
    ? opts.fixedWidthMm / modules
    : grid.moduleDots / (Math.max(1, opts.printerDpi) / 25.4)
  const maxReductionMm = Math.max(0, actualModuleMm - 5 * 0.0254)
  const effectiveReductionMm = Math.min(Math.max(0, opts.reductionMm ?? 0), maxReductionMm)
  if (effectiveReductionMm > 0) applyBarWidthReduction(canvas, effectiveReductionMm * opts.dpm)
  // ITF14 保护框/保护条：真机「保护框」三项（无/方框/保护条）+「粗细」「空白区」X 比值。
  // 保护条只画上下两条；方框再加左右两边；左右各留「空白区」× X 的空白（真机截图）。
  if (opts.bcid === 'itf14') {
    const bo = opts.barcodeOptions
    const mode = itf14BearerModeOf(bo)
    if (mode !== 'none') {
      const quietPx = Math.max(0, Math.round((bo?.itf14QuietRatio ?? 10) * actualModuleMm * opts.dpm))
      const ratio = bo?.itf14BearerRatio && bo.itf14BearerRatio > 0 ? bo.itf14BearerRatio : 5
      const thickness = Math.max(1, Math.min(
        Math.round(ratio * actualModuleMm * opts.dpm),
        Math.floor(Math.min(canvas.width, canvas.height) / 2)
      ))
      // 方框的左右竖条画在空白区**外侧**：空白区宽度保持不变，竖条额外占厚度。
      const sidePx = mode === 'box' ? thickness : 0
      const margin = quietPx + sidePx
      let bearerCanvas = canvas
      if (margin > 0) {
        const widened = document.createElement('canvas')
        widened.width = Math.max(1, canvas.width + margin * 2)
        widened.height = canvas.height
        const widenedContext = widened.getContext('2d')
        if (widenedContext) {
          if (!opts.backgroundTransparent) {
            widenedContext.fillStyle = '#ffffff'
            widenedContext.fillRect(0, 0, widened.width, widened.height)
          }
          widenedContext.drawImage(canvas, margin, 0)
          bearerCanvas = widened
        }
      }
      const context2 = bearerCanvas.getContext('2d')
      if (context2) {
        context2.fillStyle = opts.color ?? '#000000'
        context2.fillRect(0, 0, bearerCanvas.width, thickness)
        context2.fillRect(0, bearerCanvas.height - thickness, bearerCanvas.width, thickness)
        if (mode === 'box') {
          context2.fillRect(0, 0, thickness, bearerCanvas.height)
          context2.fillRect(bearerCanvas.width - thickness, 0, thickness, bearerCanvas.height)
        }
      }
      return { canvas: bearerCanvas, widthDots: grid.widthDots + margin * 2 * printerDpm / opts.dpm, heightDots: heightPx, moduleDots: grid.moduleDots }
    }
  }
  return { canvas, widthDots: grid.widthDots, heightDots: heightPx, moduleDots: grid.moduleDots }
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
  const oneDim = !isTwoDimensional(bar.symbology)
  // 方形矩阵码（QR / 微型 QR / 汉信码 / Data Matrix 方形版本）：人读文字画在框外下方；
  // 码区由 X 尺寸或对象框决定，显式 X 时可能超出对象框。
  // 只有一维码/矩形码才从对象框高度里给文字留位置。
  // 一维码柱高与 TSPL 原生 BARCODE 同口径（框高 − 文字块），不再扣 reduction。
  const hriText = customText ? displayBarcodeText(bar.symbology, rb.displayText ?? rb.text, bo, bar.charTemplate) : ''
  const ean = customText && bo?.humanPosition !== 'above' && !bo?.inverse ? eanHriSpec(bar.symbology, hriText, rb.addonText) : null
  const fixedWidthMm = bo?.xSizeFixed && ean ? eanInnerWidth(ean, bar.w)
    : bo?.xSizeFixed || bar.barcodeStretch ? bar.w : undefined
  const style = ean && (bar.barcodeStretch === true || bo?.xSizeFixed === true)
    ? eanTextStyle(ean, bar, bar.h, dpi, barcodeModuleMm(bo), fixedWidthMm, bo?.humanOffsetMm)
    : bar
  const reservedText = customText && !square ? humanTextBlockMm(style, bo) : 0
  const availableHeightMm = bar.h - reservedText
  const symbolMm = square ? availableHeightMm : Math.max(oneDim ? 1 : 2, availableHeightMm)
  const scale = Math.max(1, dpi / 72)
  const targetWidthMm = oneDim ? undefined : barcodeTargetWidthMm(bwipjs, bar.symbology, rb, { barcodeOptions: bo }, bar.w)
  const dpm = dpi / 25.4
  const bwipOptions = toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo, bwipjs })
  const rawOptions = { bcid: rb.bcid, text: rb.text, ...bwipOptions }
  let canvas: HTMLCanvasElement
  if (square) {
    canvas = document.createElement('canvas')
    const [matrix] = bwipjs.raw(rawOptions) as Array<{ pixx: number; pixy: number; pixs: number[] }>
    if (!matrix?.pixx || matrix.pixx !== matrix.pixy || matrix.pixs?.length !== matrix.pixx * matrix.pixy) {
      throw new Error('矩阵码编码器未返回完整点阵')
    }
    rememberQrModules(bar.symbology, text, bo, matrix.pixx)
    const requestedMm = bo?.xSizeFixed ? undefined : bo?.xSizeMm ?? (bo?.xSizeMil === undefined ? undefined : bo.xSizeMil * 0.0254)
    const grid = qrModuleGrid(matrix.pixx, bar.w, symbolMm, dpm, requestedMm)
    if (grid.moduleDots < 4) onQualityWarning?.('二维码模组不足 4 个打印点，建议增大二维码或减少数据')
    canvas.width = canvas.height = grid.sideDots
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建二维码打印点阵')
    if (!bar.backgroundTransparent || bo?.inverse) {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    drawQrModules(context, matrix, grid.moduleDots, bar.color ?? '#000000')
    if (bar.symbology === 'datamatrix') applyDmReduction(canvas, bar.reductionMm, dpm, bar.backgroundTransparent, 1, grid.moduleDots)
  } else if (oneDim) {
    canvas = renderOneDimensionalCanvas({
      bwipjs,
      bcid: rb.bcid,
      text: rb.text,
      barcodeOptions: bo,
      moduleMm: barcodeModuleMm(bo),
      symbolMm,
      dpm,
      printerDpi: dpi,
      fixedWidthMm,
      color: bar.color ?? '#000000',
      backgroundTransparent: bar.backgroundTransparent === true,
      reductionMm: bar.reductionMm
    }).canvas
  } else {
    canvas = document.createElement('canvas')
    bwipjs.toCanvas(canvas, {
      bcid: rb.bcid,
      text: rb.text,
      scale,
      ...(bar.symbology === 'pdf417' ? {} : square ? { width: symbolMm, height: symbolMm } : { height: symbolMm }),
      ...(targetWidthMm ? { width: targetWidthMm } : {}),
      includetext: false,
      foregroundcolor: (bar.color ?? '#000000').replace('#', ''),
      ...(bar.backgroundTransparent ? {} : { backgroundcolor: 'FFFFFF' }),
      ...bwipOptions
    } as unknown as bwipjs.RenderOptions)
  }
  if (!square && bar.symbology === 'datamatrix') applyDmReduction(canvas, bar.reductionMm, dpm, bar.backgroundTransparent)
  if (bo?.truncated === true && rb.bcid === 'pdf417') {
    const modules = pdf417Modules(bwipjs, rawOptions)
    if (modules) canvas = truncatePdf417Stop(canvas, modules)
  }
  let out = bo?.inverse === true ? invertBarcodeCanvas(canvas) : canvas
  await drawQrIconOnCanvas(out, bar.symbology, bo, canvas.width, rawOptions)
  let symbolLeftPx = 0
  let symbolTopPx = 0
  let symbolWidthPx = out.width
  const symbolHeightPx = out.height
  let humanTextPx: BarcodeCanvasResult['humanTextPx']
  let humanTextOriginPx: BarcodeCanvasResult['humanTextOriginPx']
  if (customText) {
    const layout = ean
      ? drawEanHumanTextLayout(out, ean, dpm, style, bo, bar.color ?? '#000000', false, bo?.xSizeFixed ? bar.w : undefined)
      : drawHumanTextLayout(out, hriText, dpm, bar, bo, bar.color ?? '#000000', false)
    out = layout.canvas
    symbolLeftPx = layout.barX
    symbolTopPx = layout.barY
    if (layout.barWidthPx) symbolWidthPx = layout.barWidthPx
    humanTextPx = { left: layout.textLeft, top: layout.textTop, width: layout.textWidth, height: layout.textHeight }
    if (layout.humanTextOriginPx) humanTextOriginPx = layout.humanTextOriginPx
  }
  return { canvas: out, symbolLeftPx, symbolTopPx, symbolWidthPx, symbolHeightPx, humanTextPx, humanTextOriginPx }
}

let loadedBwip: BwipModule | null = null

export async function loadBwip(): Promise<BwipModule> {
  if (loadedBwip) return loadedBwip
  const module = await import('bwip-js')
  loadedBwip = module.default
  return loadedBwip
}

/** 同步取已加载的 bwip-js（未加载时返回 null），供对话框内同步计算二维码模组数。 */
export function loadedBwipModule(): BwipModule | null {
  return loadedBwip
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

/**
 * 图书馆专用校验码（WH 0501—1995《图书馆行业条码》附录 A）：
 * 从左向右数位，奇数位 ×2，偶数位不变；乘积 ≥10 时把十位与个位相加（等于减 9）；
 * 全部求和后对 10 取余，再用 10 减余数得到校验位（余数 0 时校验位为 0）。
 */
export function libraryCheckDigit(text: string): string {
  const digits = text.replace(/[^0-9]/g, '')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const d = parseInt(digits[i], 10) || 0
    const weighted = i % 2 === 0 ? d * 2 : d
    sum += weighted >= 10 ? weighted - 9 : weighted
  }
  return String((10 - (sum % 10)) % 10)
}

type Code128Set = 'a' | 'b' | 'c'

/** Code 128 字符在 A/B 字符集里的码值；不可表示时返回 null。 */
function code128Value(char: string, set: 'a' | 'b'): number | null {
  const code = char.charCodeAt(0)
  if (!Number.isFinite(code) || code > 127) return null
  if (set === 'a') {
    if (code <= 31) return code + 64
    return code <= 95 ? code - 32 : null
  }
  return code >= 32 ? code - 32 : null
}

function code128StartCode(set: Code128Set): number {
  return set === 'a' ? 103 : set === 'b' ? 104 : 105
}

function code128SwitchCode(set: Code128Set): number {
  return set === 'a' ? 101 : set === 'b' ? 100 : 99
}

/** BWIPP raw 模式的码字格式：每个码字写成 ^NNN（0–106）。 */
function code128RawText(codes: number[]): string {
  return codes.map((code) => `^${String(code).padStart(3, '0')}`).join('')
}

export interface Code128Codewords {
  codes: number[]
  displayText: string
}

/**
 * Code 128「字符集 A/B/C / 手动」→ 原始码字（不含校验字符与 STOP，BWIPP raw 会补）。
 *
 * - A/B：以所选字符集起始；遇到该集合不能表示的字符时切到另一个 A/B 集合；
 * - C：按两位数字编码；遇到单个数字或非数字时切到 A/B；
 * - 手动：`^A/^B/^C` 表示 START/CODE A/B/C，`^1–^4` 表示 FNC1–FNC4，`^^` 表示字面 `^`。
 *
 * 返回的人读文字会去掉手动模式的控制符；无法编码（非 ASCII）时返回 null，交给自动模式。
 */
export function buildCode128Codewords(
  input: string,
  charset: 'a' | 'b' | 'c' | 'manual',
  gs1 = false
): Code128Codewords | null {
  const codes: number[] = []
  let current: Code128Set | null = null
  const startWith = (set: Code128Set): void => {
    codes.push(code128StartCode(set))
    current = set
  }
  const switchTo = (set: Code128Set): void => {
    if (!current) { startWith(set); return }
    if (current !== set) { codes.push(code128SwitchCode(set)); current = set }
  }
  const pushFallback = (char: string): boolean => {
    const target: 'a' | 'b' = char.charCodeAt(0) <= 31 ? 'a' : 'b'
    const value = code128Value(char, target)
    if (value === null) return false
    switchTo(target)
    codes.push(value)
    return true
  }
  /** 消费一个数据字符（C 下两位数字算一个码字），失败返回 false。 */
  const consume = (text: string, pos: { i: number }, display: string[]): boolean => {
    const char = text[pos.i]
    if (current === 'c') {
      const next = text[pos.i + 1]
      if (char >= '0' && char <= '9' && next >= '0' && next <= '9') {
        codes.push(Number(char) * 10 + Number(next))
        display.push(char, next)
        pos.i += 2
        return true
      }
      if (!pushFallback(char)) return false
      display.push(char)
      pos.i += 1
      return true
    }
    if (current) {
      const value = code128Value(char, current)
      if (value !== null) {
        codes.push(value)
        display.push(char)
        pos.i += 1
        return true
      }
    }
    if (!pushFallback(char)) return false
    display.push(char)
    pos.i += 1
    return true
  }

  const display: string[] = []
  const pos = { i: 0 }
  if (charset === 'a' || charset === 'b' || charset === 'c') {
    startWith(charset)
    if (gs1) codes.push(102)
    while (pos.i < input.length) {
      if (!consume(input, pos, display)) return null
    }
    return { codes, displayText: display.join('') }
  }

  // 手动：未以 ^A/^B/^C 开头时默认从字符集 B 开始。
  const startMatch = /^\^([ABC])/.exec(input)
  if (startMatch) {
    startWith(startMatch[1].toLowerCase() as Code128Set)
    pos.i = 2
  } else {
    startWith('b')
  }
  if (gs1) codes.push(102)
  while (pos.i < input.length) {
    const char = input[pos.i]
    if (char !== '^') {
      if (!consume(input, pos, display)) return null
      continue
    }
    const next = input[pos.i + 1]
    if (next === '^') {
      if (!pushFallback('^')) return null
      display.push('^')
      pos.i += 2
      continue
    }
    if (next && 'ABC'.includes(next)) {
      switchTo(next.toLowerCase() as Code128Set)
      pos.i += 2
      continue
    }
    if (next && '1234'.includes(next)) {
      if (next === '1') codes.push(102)
      else if (next === '2') codes.push(97)
      else if (next === '3') codes.push(96)
      else {
        // FNC4 在 A=101、B=100；C 下先切到 A。
        if (current === 'c') switchTo('a')
        codes.push(current === 'a' ? 101 : 100)
      }
      pos.i += 2
      continue
    }
    // 未知的 ^x：把 ^ 当普通数据字符处理。
    if (!pushFallback('^')) return null
    display.push('^')
    pos.i += 1
  }
  return { codes, displayText: display.join('') }
}

/**
 * 真机「字符编码」下拉出现在这些 2D 码上；缺省 = ANSI（简体中文 CP936/GBK）。
 * UTF-8 由 bwip-js 按默认编码处理；ANSI 则先把文本转成 GBK 字节再交给 `binarytext`。
 */
const ANSI_ENCODED_SYMBOLOGIES: ReadonlySet<string> = new Set(['qrcode', 'microqrcode', 'datamatrix', 'hanxin', 'pdf417'])

/**
 * 根据各码制专属选项解析实际渲染用码制与文本：
 * - RSS 类型映射为对应 GS1 DataBar 变体 bcid
 * - Codabar 起始/终止符与校验字符附加到文本
 * - Code39 校验字符附加到文本
 * - 25 码（Code25 / ITF25 / Matrix25 / 中国邮政码）共用的「校验字符」选项（模10）附加到文本
 * - 2D 码的 ANSI 编码转为 GBK 字节（LabelShop 简体中文系统的 ANSI 代码页）
 */
export function resolveBarcode(
  symbology: string,
  text: string,
  bo?: import('../types').BarcodeOptions
): { bcid: string; text: string; displayText?: string; addonText?: string } {
  let bcid = symbology
  // 先按 LabelShop 定长口径拆出主码数据与附加码，再做码制级规范化；
  // 附加码不参与主码的补位/校验位计算。
  const eanAddon = splitEanAddon(symbology, text, bo?.eanAddon)
  const addonText = eanAddon.addon
  // 先做码制级规范化（Code 39 大写、定长数字码补前导 0 / 截前部），
  // 后续的 UPC-E / GS1 DataBar 前缀处理才能基于正确的长度。
  let t = normalizeBarcodeValue(symbology, eanAddon.main, bo)
  let displayText: string | undefined
  if (symbology === 'codabar') bcid = 'rationalizedCodabar'
  // Pharmacode 的「双轨」在 bwip-js 里是另一个 bcid（pharmacode2）。
  if (symbology === 'pharmacode' && bo?.pharmacodeTwoTrack === true) bcid = 'pharmacode2'
  if (symbology === 'databaromni' && bo?.rssType && bo.rssType !== 'omni') {
    const map: Record<string, string> = {
      truncated: 'databartruncated',
      stacked: 'databarstacked',
      stackedomni: 'databarstackedomni',
      limited: 'databarlimited',
      expanded: 'databarexpanded',
      expandedstacked: 'databarexpanded'
    }
    bcid = map[bo.rssType] || symbology
  }
  if (symbology === 'databaromni') {
    const value = t.trim()
    // 扩展式/层排扩展式的 GS1 DataBar Expanded 要求 AI 01 带 14 位 GTIN（含校验位）；
    // RSS-14 系列则接受 13 位数据由编码器补校验位。
    const expanded = bo?.rssType === 'expanded' || bo?.rssType === 'expandedstacked'
    const gtin = (digits: string) => expanded && digits.length === 13 ? digits + eanCheckDigit(digits) : digits
    if (/^\d{13,14}$/.test(value)) t = `(01)${gtin(value)}`
    else if (/^01\d{13,14}$/.test(value)) t = `(01)${gtin(value.slice(2))}`
  }
  if (symbology === 'codabar') {
    const start = bo?.codabarStart ? bo.codabarStart.toUpperCase() : 'A'
    const stop = bo?.codabarStop ? bo.codabarStop.toUpperCase() : 'A'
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
      // 交叉25按两位一组编码：加上校验字符后总位数必须为偶数；
      // 奇数时在最前面补 0（LabelShop：1234567890 + 校验 5 → 012345678905）。
      if (symbology === 'interleaved2of5' && t.length % 2 !== 0) t = `0${t}`
    }
  }
  // Code 128 字符集 A/B/C / 手动控制符：生成 BWIPP raw 码字（校验与 STOP 由编码器补）。
  // 非 ASCII 内容（ANSI/UTF-8 中文）无法按 A/B/C 手工编码，交给自动模式处理。
  if (symbology === 'code128' && bo?.charset && bo.charset !== 'auto') {
    const built = buildCode128Codewords(t, bo.charset, bo.gs1 === true)
    if (built) return { bcid, text: code128RawText(built.codes), displayText: built.displayText }
  }
  // LabelShop 的 UPC-E：号制位固定为 0；6 位输入全部当数据；7 位输入**丢弃首位**，
  // 后 6 位当数据（校验位由条码引擎按数据重算）。bwip-js 只接受 7/8 位，
  // 因此都补一个 0 号制位后再编码；人读文字保留 LabelShop 的原始位序给 displayBarcodeText。
  if (symbology === 'upce') {
    if (/^\d{6}$/.test(t)) {
      displayText = t
      t = `0${t}`
    } else if (/^\d{7}$/.test(t)) {
      displayText = t
      t = `0${t.slice(1)}`
    }
  }
  if (ANSI_ENCODED_SYMBOLOGIES.has(symbology) && bo?.encoding !== 'utf8') {
    // ANSI = 简体中文系统代码页（CP936/GBK）。bwip-js 用 binarytext 接收 8 位字符串，
    // 供人识读文字仍用原始 Unicode 文本。
    const display = displayText ?? t
    const bytes = encodeGbk(t)
    let binary = ''
    for (let index = 0; index < bytes.length; index++) binary += String.fromCharCode(bytes[index])
    t = binary
    displayText = display
  }
  // GS1 模式（QR / Data Matrix）：标准要求 FNC1 位于数据首位。LabelShop 的帮助只说明
  // 这是一个开关、没有 AI 解析，所以这里按 GS1 符号标识加 FNC1；人读文字仍是原始数据。
  // BWIPP 通过 parsefnc 识别 ^FNC1，见 toBwipOptions。
  if (bo?.gs1 === true && (symbology === 'qrcode' || symbology === 'datamatrix')) {
    const original = displayText ?? t
    if (!t.startsWith('^FNC1')) t = `^FNC1${t}`
    displayText = original
  }
  // PDF417 调试压缩模式：按选定模式强制生成数据码字（raw）；不适用时回退自动。
  if (symbology === 'pdf417' && bo?.pdf417Compaction && bo.pdf417Compaction !== 'auto') {
    const original = displayText ?? t
    const bytes = ANSI_ENCODED_SYMBOLOGIES.has(symbology) && bo.encoding !== 'utf8'
      ? Array.from(t, (char) => char.charCodeAt(0) & 0xff)
      : Array.from(new TextEncoder().encode(t))
    const raw = pdf417RawCodewords(bo.pdf417Compaction, original, bytes)
    if (raw) {
      t = raw
      displayText = original
    }
  }
  return {
    bcid,
    text: addonText ? `${t} ${addonText}` : t,
    ...(displayText || addonText ? { displayText: displayText ?? t } : {}),
    ...(addonText ? { addonText } : {})
  }
}

/** 将各码制专属选项映射为 bwip-js 渲染参数 */
export function toBwipOptions(symbology: string, text: string, opts?: { barcodeOptions?: import('../types').BarcodeOptions; bwipjs?: BwipModule }): Record<string, unknown> {
  const bo = opts?.barcodeOptions
  const o: Record<string, unknown> = {}
  // EAN-8 附加码在 BWIPP 里属于“非标准用法”：不加 permitaddon 会直接抛
  // ean8badAddOnLength（现场 1234567890 + 2 位附加码显示“条码数据无效”）。
  if (['ean13', 'ean8', 'upca', 'upce'].includes(symbology) && /\s/.test(text)) {
    if (symbology === 'ean8') o.permitaddon = true
    o.addongap = EAN_ADDON_GAP_MODULES
  }
  // ITF14 的保护框/保护条由应用层按真机的模式与粗细绘制，关掉 BWIPP 默认整框。
  if (symbology === 'itf14') o.showborder = false
  // Code 93 requires both C and K. BWIPP otherwise treats the payload as complete.
  if (symbology === 'code93') o.includecheck = true
  // GS1 DataBar 扩展式/层排扩展式共用 databarexpanded，靠 format 选择是否层排。
  if (symbology === 'databarexpanded' && opts?.barcodeOptions?.rssType === 'expandedstacked') o.format = 'expandedstacked'
  // 强制字符集/手动模式下，text 是 ^NNN 形式的原始码字，交给 BWIPP raw 模式绘制。
  const code128Raw = symbology === 'code128' && bo?.charset !== undefined && bo.charset !== 'auto' && /^(?:\^\d{3})+$/.test(text)
  if (code128Raw) o.raw = true
  const pdf417Raw = symbology === 'pdf417'
    && bo?.pdf417Compaction !== undefined
    && bo.pdf417Compaction !== 'auto'
    && /^(?:\^\d{3})+$/.test(text)
  if (pdf417Raw) o.raw = true
  // ANSI（缺省）2D 文本已经在 resolveBarcode 里转成 GBK 字节：告诉 bwip-js 按 8 位二进制处理，
  // 不要再按 UTF-8 编码一次。UTF-8 选项保持原来的 parse/alttext 路径。
  if (ANSI_ENCODED_SYMBOLOGIES.has(symbology) && bo?.encoding !== 'utf8' && !pdf417Raw) o.binarytext = true
  if (!bo) {
    applyPdf417AutoColumns(opts?.bwipjs, symbology, text, o)
    return o
  }
  // 真机 `X 尺寸(&X):` 的 `固定宽度` 档（下拉最后一项）＝**不指定窄条宽度**，由对象宽度决定；
  // 其余 60 个 mil 档按 mil → mm 转发（`probe-sym-pdf417-combos.txt` combo[2]）。
  if (!bo.xSizeFixed) {
    if (bo.xSizeMm && bo.xSizeMm > 0) o.xsize = bo.xSizeMm
    else if (bo.xSizeMil && bo.xSizeMil > 0) o.xsize = bo.xSizeMil * 0.0254
  }
  if (bo.w2n && bo.w2n > 0) {
    if (symbology === 'pdf417') {
      // 真机 PDF417 的「条宽比(W)」是**条宽倍数**：3X→9X 横向约 3 倍宽，
      // 1X→3X 纵向（层高随 X 放大）约 3 倍高。BWIPP 没有 w2n，它按 xsize 画模块，
      // 所以把有效 X 尺寸按 W/3 缩放（默认 3X = 原始 X 尺寸）。
      if (!bo.xSizeFixed) {
        const base = bo.xSizeMm && bo.xSizeMm > 0
          ? bo.xSizeMm
          : bo.xSizeMil && bo.xSizeMil > 0 ? bo.xSizeMil * 0.0254 : undefined
        if (base) o.xsize = base * bo.w2n / 3
      }
    } else {
      o.w2n = bo.w2n
    }
  }
  // PDF 417 的 `层数(&R):` / `列数(&C):`（真机 89 项 / 31 项下拉，`自动` = 不指定）。
  // bwip-js 的 pdf417 编码器接受 `rows` / `columns`（实测两者都会改变输出）。
  if (symbology === 'pdf417') {
    // 帮助 label_object_page_barcode_pdf417.html：层数 = 每层的高度（默认 X 的三倍），
    // 不是行数。BWIPP 对应 rowmult；之前误传 rows 会把「层 3」变成只有 3 行，
    // 和 LabelShop 的自动行数（按数据/纠错/列数计算）完全不同。
    if (bo.pdf417Rows && bo.pdf417Rows > 0) o.rowmult = Math.max(1, Math.min(50, bo.pdf417Rows))
    if (bo.pdf417Columns && bo.pdf417Columns > 0) o.columns = bo.pdf417Columns
    // 注意：不能转成 BWIPP 的 compact——compact 会连右侧行指示符一起删掉；
    // LabelShop 的「截短型」只把最右侧终止符替换成一根竖条，行指示符保留。
  }
  if (bo.humanPosition === 'above') o.textyoffset = 1
  if (bo.humanPosition === 'none') o.includetext = false
  // 'default'（真机「供人识读字符 · 位置」的第一项）= 由码制默认决定，不额外设置
  if (bo.humanAlign) o.textxalign = bo.humanAlign
  if (bo.humanOffsetMm !== undefined) o.textyoffset = bo.humanOffsetMm
  // BWIPP 的 code128 有 gs1 选项；QR / Data Matrix 没有，必须用 parsefnc 解析
  // resolveBarcode 加在首位的 ^FNC1，否则勾选 GS1 后编码结果完全不变。
  if (bo.gs1 && symbology === 'code128' && !code128Raw) o.gs1 = true
  if ((symbology === 'qrcode' || symbology === 'datamatrix') && (bo.gs1 === true || /^\^FNC1/.test(text))) o.parsefnc = true
  if (symbology === 'datamatrix') o.eclevel = 'S' // DataMatrix page only exposes ECC200.
  // 纠错级别按码制校验后再转发：真机各码制的取值集不同（QR/Micro QR `L|M|Q|H`、
  // PDF 417 `自动|0…8`、汉信码 `1…4`），「自动」在真机是不设值交给编码器（`probe-sym-pdf417-combos.txt`
  // combo[4] = `自动 / 0 / 1 … 8`、`probe-sym-hanxin-combos.txt` combo[2] = `1 / 2 / 3 / 4`）。
  // 不校验就转发会把 `auto` 之类送进 bwip-js（PDF 417 期待数值）→ 这里按各码制的合法集过滤。
  if (bo.eclevel) {
    if (symbology === 'qrcode' && /^[LMQH]$/.test(bo.eclevel)) o.eclevel = bo.eclevel
    else if (symbology === 'pdf417' && /^[0-8]$/.test(bo.eclevel)) {
      o.eclevel = bo.eclevel
      // 手动纠错级别必须固定：BWIPP 默认会把选中的级别「机会性提高」到矩阵能容纳的最大值，
      // 与 LabelShop 的手动级别不一致，导致同一数据生成不同码字。
      o.fixedeclevel = true
    } else if (symbology === 'hanxin' && /^[1-4]$/.test(bo.eclevel)) o.eclevel = 'L' + bo.eclevel
    else if (symbology === 'datamatrix') o.eclevel = 'S' // ECC200
  }
  if (symbology === 'code39') {
    // BWIPP 的 hidestars 才是「人读文字里隐藏 * 启始/终止符」的开关；
    // 自绘 HRI 走 displayBarcodeText，这里同步一份以防走 bwip 文本通路。
    o.hidestars = bo.code39Stars === false
    if (bo.code39Check === 'mod43') {
      // 数据末尾已带校验字符时让 BWIPP 校验并剥离（validatecheck），否则由编码器追加。
      if (code39HasMod43Check(text)) o.validatecheck = true
      else o.includecheck = true
    }
  }
  if (bo.encoding === 'utf8' && !code128Raw && !pdf417Raw) {
    o.parse = true
    // ^FNC1 是编码控制符，不应出现在供人识读文字里。
    o.alttext = text.replace(/^\^FNC1/, '')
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
  applyPdf417AutoColumns(opts?.bwipjs, symbology, text, o)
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

/** DM 码在反白、文字合成之前按打印点缩减，画布尺寸不变。 */
function applyDmReduction(
  canvas: HTMLCanvasElement, reductionMm: number | undefined, printDpm: number,
  transparent = false, scale = 1, moduleDots?: number
): void {
  if (!reductionMm || reductionMm <= 0) return
  const requested = Math.round(reductionMm * printDpm)
  if (!requested) return
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  const image = ctx.getImageData(0, 0, width, height)
  const pixels = image.data
  const isInk = (i: number) => pixels[i + 3] > 0 && (pixels[i] < 255 || pixels[i + 1] < 255 || pixels[i + 2] < 255)
  // Rectangular symbols and batch exports come from BWIPP. Measure their
  // narrowest run rather than counting margins as part of the module grid.
  if (moduleDots === undefined) {
    let narrowest = Infinity
    const columns = new Uint32Array(width)
    for (let y = 0; y < height; y++) {
      let row = 0
      for (let x = 0; x < width; x++) {
        if (isInk((y * width + x) * 4)) {
          row++
          columns[x]++
        } else {
          if (row) narrowest = Math.min(narrowest, row)
          if (columns[x]) narrowest = Math.min(narrowest, columns[x])
          row = columns[x] = 0
        }
      }
      if (row) narrowest = Math.min(narrowest, row)
    }
    for (const length of columns) if (length) narrowest = Math.min(narrowest, length)
    if (!Number.isFinite(narrowest)) return
    moduleDots = Math.round(narrowest / scale)
  }
  // At half a module the alternating timing pattern can no longer be read
  // reliably. Keep a majority of the module and at least 5 mil in device dots.
  const cut = Math.min(requested, dmReductionLimit(moduleDots, printDpm * 25.4))
  if (cut <= 0) return
  // Split the reduction over opposing edges in whole printer dots. Shrink
  // contiguous runs, keeping the solid finder and adjacent cells connected.
  const trim = (dots: number, reverse: boolean) => {
    const amount = Math.round(dots * scale)
    if (!amount) return
    const vertical = new Uint32Array(width)
    for (let row = 0; row < height; row++) {
      const y = reverse ? height - 1 - row : row
      let horizontal = 0
      for (let col = 0; col < width; col++) {
        const x = reverse ? width - 1 - col : col
        const i = (y * width + x) * 4
        if (!isInk(i)) {
          horizontal = vertical[x] = 0
          continue
        }
        horizontal++
        // Vertical erosion must use the horizontally trimmed mask. Counting
        // removed pixels here leaves an ink square at each inside corner.
        vertical[x] = horizontal <= amount ? 0 : vertical[x] + 1
        if (vertical[x] <= amount) {
          pixels[i] = pixels[i + 1] = pixels[i + 2] = 255
          pixels[i + 3] = transparent ? 0 : 255
        }
      }
    }
  }
  trim(Math.floor(cut / 2), false)
  trim(Math.ceil(cut / 2), true)
  ctx.putImageData(image, 0, 0)
}

/**
 * 条宽缩减（BWR）：只把每根黑条的右边缘收窄，白空和条码总宽保持不变。
 * 按目标画布像素裁切；每根条至少保留 1px，避免低 DPI 下整根消失。
 */
function applyBarWidthReduction(canvas: HTMLCanvasElement, reductionPx: number): void {
  const cut = Math.max(0, Math.round(reductionPx))
  if (cut <= 0) return
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height } = canvas
  const image = context.getImageData(0, 0, width, height)
  const data = image.data
  const isInk = (index: number) => data[index + 3] > 0 &&
    (data[index] < 245 || data[index + 1] < 245 || data[index + 2] < 245)
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4
    let x = 0
    while (x < width) {
      if (!isInk(row + x * 4)) { x += 1; continue }
      let end = x + 1
      while (end < width && isInk(row + end * 4)) end += 1
      const remove = Math.min(cut, end - x - 1)
      for (let k = end - remove; k < end; k += 1) data[row + k * 4 + 3] = 0
      x = end
    }
  }
  context.putImageData(image, 0, 0)
}

/**
 * LabelShop「截短型 PDF417」：保留右侧行指示符，只把最右侧 18 模块的终止符
 * 裁成 1 模块竖条（帮助：条码符号右侧的终止符将被替换成一个竖条）。
 * BWIPP 的 compact 会连右侧行指示符一起删掉，和真机不一致，不能直接用。
 */
function truncatePdf417Stop(canvas: HTMLCanvasElement, modules: number): HTMLCanvasElement {
  const stopModules = 18
  if (!Number.isFinite(modules) || modules <= stopModules + 1) return canvas
  const modulePx = canvas.width / modules
  const cropPx = Math.round((stopModules - 1) * modulePx)
  if (cropPx <= 0 || cropPx >= canvas.width) return canvas
  const output = document.createElement('canvas')
  output.width = canvas.width - cropPx
  output.height = canvas.height
  const context = output.getContext('2d')
  if (!context) return canvas
  context.drawImage(canvas, 0, 0, output.width, output.height, 0, 0, output.width, output.height)
  return output
}

function pdf417Modules(bwipjs: BwipModule, options: Record<string, unknown>): number | null {
  try {
    const raw = (bwipjs as unknown as { raw: (options: Record<string, unknown>) => Array<{ pixx?: number }> }).raw(options)
    const modules = raw?.[0]?.pixx
    return typeof modules === 'number' && modules > 0 ? modules : null
  } catch {
    return null
  }
}

/**
 * 从 BWIPP 的点阵行数反推 PDF417 的数据/纠错码字数。
 *
 * 固定列数渲染一次即可：行数 = ceil((数据 + 纠错 + 长度) / 列数)，补位码字
 * 少于列数，所以总码字落在 [列数×行数−列数+1, 列数×行数]。列数为 1 时是精确值；
 * 数据大到超过 90 行时改试 4/8/16 列（自动列数下纠错至少 8 个码字，不会触发 3 行下限）。
 */
function pdf417CodewordCounts(
  bwipjs: BwipModule,
  text: string,
  options: Record<string, unknown>
): { data: number; ec: number } | null {
  const manualLevel = options.eclevel === undefined ? null : Number(options.eclevel)
  if (manualLevel !== null && (!Number.isInteger(manualLevel) || manualLevel < 0 || manualLevel > 8)) return null
  const manualEc = manualLevel === null ? null : 2 ** (manualLevel + 1)
  // BWIPP 的自动纠错级别：数据码字 ≤40 → 2 级，41…160 → 3 级，161…320 → 4 级，321+ → 5 级。
  const autoLevels: Array<{ ec: number; min: number; max: number }> = [
    { ec: 8, min: 0, max: 40 },
    { ec: 16, min: 41, max: 160 },
    { ec: 32, min: 161, max: 320 },
    { ec: 64, min: 321, max: Number.POSITIVE_INFINITY }
  ]
  const probeRows = (columns: number): number | null => {
    try {
      const raw = (bwipjs as unknown as { raw: (options: Record<string, unknown>) => Array<{ pixy?: number }> }).raw({
        ...options,
        bcid: 'pdf417',
        text,
        columns,
        rowmult: 1
      })
      const rows = raw?.[0]?.pixy
      return typeof rows === 'number' && rows > 0 ? rows : null
    } catch {
      return null
    }
  }
  for (const columns of [1, 4, 8, 16]) {
    const rows = probeRows(columns)
    if (!rows) continue
    const slotsHigh = columns * rows
    const slotsLow = slotsHigh - columns + 1
    if (manualEc !== null) {
      const dataHigh = slotsHigh - manualEc - 1
      const dataLow = Math.max(0, slotsLow - manualEc - 1)
      if (dataHigh < 0) continue
      return { data: Math.max(0, Math.round((dataLow + dataHigh) / 2)), ec: manualEc }
    }
    for (const level of autoLevels) {
      const dataHigh = slotsHigh - level.ec - 1
      const dataLow = slotsLow - level.ec - 1
      if (dataHigh >= level.min && dataLow <= level.max) {
        return { data: Math.max(0, Math.round((dataLow + dataHigh) / 2)), ec: level.ec }
      }
    }
  }
  return null
}

/**
 * 自动列数：LabelShop 帮助要求「自动」时整个符号宽高比接近 2:1。
 * BWIPP 自带的公式在小数据时明显偏扁（如 10 位数字约 5:1），所以由应用层选定列数。
 */
function applyPdf417AutoColumns(
  bwipjs: BwipModule | undefined,
  symbology: string,
  text: string,
  options: Record<string, unknown>
): void {
  if (!bwipjs || symbology !== 'pdf417') return
  const counts = pdf417CodewordCounts(bwipjs, text, options)
  if (!counts) return
  // 手动列数在容量上可行时优先保留；若该列数需要超过 90 层（例如纠错级别 8 需要
  // 512 个纠错码字，3 列至少 173 层），原版 LabelShop 会自动放宽列数而不是报错，
  // 这里同样回退到 2:1 自动列数，避免显示「条码无效」。
  if (options.columns !== undefined) {
    const requested = Math.floor(Number(options.columns))
    if (Number.isFinite(requested) && requested >= 1 && pdf417Rows(counts.data, counts.ec, requested) <= PDF417_MAX_ROWS) return
  }
  const rowHeight = typeof options.rowmult === 'number' && options.rowmult > 0
    ? options.rowmult
    : PDF417_DEFAULT_ROW_HEIGHT
  const columns = pdf417AutoColumns(counts.data, counts.ec, rowHeight)
  if (columns > 0) options.columns = columns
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
  rawOptions: Record<string, unknown>,
  symbolOffset?: { x: number; y: number }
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
  const centerX = (symbolOffset?.x ?? 0) + symbolPx / 2
  const centerY = (symbolOffset?.y ?? 0) + symbolPx / 2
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
  /** 可变数据条码在对象框内的水平对齐（QR 的码区按它摆放）。 */
  barcodeAlign?: 'left' | 'center' | 'right'
  /** 一维码按对象框宽度连续拉伸（打印转位图），用于所见即所得的手柄缩放。 */
  barcodeStretch?: boolean
  /**
   * 编辑器预览使用的打印机 DPI：二维码按这台打印机的整数点生成码区，
   * 与打印/打印预览完全同一口径（默认按 1800dpi 的标称尺寸）。
   */
  renderDpi?: number
}


function barcodeSymbolModules(bwipjs: BwipModule, bcid: string, text: string, opts?: BarcodeRenderOptions, extra?: Record<string, unknown>): number | null {
  try {
    const raw = (bwipjs as unknown as { raw: (options: Record<string, unknown>) => Array<{ sbs?: number[] }> }).raw({
      bcid,
      text,
      ...toBwipOptions(bcid, text, { ...opts, bwipjs }),
      ...extra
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
  fixedWidthMm?: number,
  dpi?: number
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
  if (!modules) return undefined
  if (dpi && dpi > 0) {
    // 矢量/画布必须和原生 BARCODE 一样按整数打印点取整；否则编辑器按名义 X 画得更宽，
    // 新建后实测框又与实际码宽对不上，越界红框会误报。
    const dpm = dpi / 25.4
    const moduleDots = Math.max(1, Math.round(moduleMm * dpm))
    return modules * moduleDots / dpm
  }
  return modules * moduleMm
}

/**
 * 编辑器预览的二维码：与打印共用 `qrModuleGrid`。
 * 码区按打印机整数点生成；画布取「对象框 / 码区」的较大者：
 * - 码区 ≤ 框：画布=框，码区按 barcodeAlign 画在框内（透明区域用于摆位/命中）；
 * - 码区 > 框：画布=码区，允许 X 尺寸取整造成的少量溢出（与 LabelShop 一致）。
 * 静区不占框。
 */
async function renderQrPreviewCanvas(
  bwipjs: BwipModule,
  symbology: string,
  text: string,
  rb: { bcid: string; text: string; displayText?: string },
  heightMm: number,
  opts: BarcodeRenderOptions | undefined,
  hriText: string,
  hriStyle: BarcodeTextStyle | undefined,
  customText: boolean,
  dpm: number
): Promise<HTMLCanvasElement> {
  const bo = opts?.barcodeOptions
  const rawOptions = { bcid: rb.bcid, text: rb.text, ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo, bwipjs }) }
  const [matrix] = bwipjs.raw(rawOptions) as Array<{ pixx: number; pixy: number; pixs: number[] }>
  if (!matrix?.pixx || matrix.pixx !== matrix.pixy || matrix.pixs?.length !== matrix.pixx * matrix.pixy) {
    throw new Error('二维码编码器未返回完整点阵')
  }
  rememberQrModules(symbology, text, bo, matrix.pixx)
  const frameWidthMm = opts?.widthMm && opts.widthMm > 0 ? opts.widthMm : heightMm
  const frameHeightMm = symbology === 'datamatrix' ? heightMm : Math.max(0.1, heightMm - (opts?.reductionMm ?? 0))
  const requestedMm = bo?.xSizeFixed ? undefined : bo?.xSizeMm ?? (bo?.xSizeMil === undefined ? undefined : bo.xSizeMil * 0.0254)
  // 码区按选定打印机的整数点取整；画布再按 1800dpi 放大，模组边界与打印位图一致。
  const printDpm = opts?.renderDpi && opts.renderDpi > 0 ? opts.renderDpi / 25.4 : dpm
  const grid = qrModuleGrid(matrix.pixx, frameWidthMm, frameHeightMm, printDpm, requestedMm)
  const scale = dpm / printDpm
  const framePx = Math.max(1, Math.round(heightMm * dpm))
  const codePx = Math.max(1, Math.round(grid.sideDots * scale))
  const overflow = codePx > framePx
  const canvas = document.createElement('canvas')
  // 方形画布：码区放得下时取对象框（码区在框内对齐），略超时取码区（溢出由摆位处理）。
  canvas.width = Math.max(framePx, codePx)
  canvas.height = canvas.width
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建输出画布')
  if (!opts?.backgroundTransparent || bo?.inverse === true) {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  const offsetX = overflow
    ? 0
    : opts?.barcodeAlign === 'left'
      ? 0
      : opts?.barcodeAlign === 'right'
        ? framePx - codePx
        : Math.floor((framePx - codePx) / 2)
  drawQrModules(context, matrix, grid.moduleDots, opts?.color ?? '#000000', offsetX, 0, scale)
  if (symbology === 'datamatrix') applyDmReduction(canvas, opts?.reductionMm, printDpm, opts?.backgroundTransparent, scale, grid.moduleDots)
  const rendered = bo?.inverse === true ? invertBarcodeCanvas(canvas) : canvas
  await drawQrIconOnCanvas(rendered, symbology, bo, codePx, rawOptions, { x: offsetX, y: 0 })
  if (!customText) return rendered
  // 人读文字的排版基准是「码区」而不是对象框：与打印位图走同一个 drawHumanText，
  // 文字贴着码区、水平位置也相对码区（不再被框宽推走）；框只用于选中/命中。
  const codeCanvas = document.createElement('canvas')
  codeCanvas.width = codePx
  codeCanvas.height = codePx
  const codeContext = codeCanvas.getContext('2d')
  if (!codeContext) throw new Error('无法创建输出画布')
  codeContext.drawImage(rendered, offsetX, 0, codePx, codePx, 0, 0, codePx, codePx)
  const withText = drawHumanText(codeCanvas, hriText, dpm, hriStyle!, bo, opts?.color, opts?.backgroundTransparent)
  const above = bo?.humanPosition === 'above'
  if (overflow) return withText
  const barX = Math.round((withText.width - codePx) / 2)
  const textBlockPx = Math.max(0, withText.height - codePx)
  const finalHeight = above
    ? textBlockPx + Math.max(framePx, codePx)
    : Math.max(framePx, codePx + textBlockPx)
  // 对象框必须在图片里水平居中，摆位公式才能按 barcodeAlign 还原码区位置；
  // 文字可能比框宽，所以两侧对称补白。
  const requiredWidth = Math.max(
    framePx,
    framePx - 2 * offsetX + 2 * barX,
    -framePx + 2 * offsetX - 2 * barX + 2 * withText.width
  )
  const finalWidth = Math.max(1, Math.ceil(requiredWidth) + 2)
  const frameLeft = Math.floor((finalWidth - framePx) / 2)
  const composed = document.createElement('canvas')
  composed.width = finalWidth
  composed.height = finalHeight
  const composedContext = composed.getContext('2d')
  if (!composedContext) throw new Error('无法创建输出画布')
  if (!opts?.backgroundTransparent || bo?.inverse === true) {
    composedContext.fillStyle = bo?.inverse === true ? '#000000' : '#ffffff'
    composedContext.fillRect(0, 0, composed.width, composed.height)
  }
  composedContext.drawImage(withText, frameLeft + offsetX - barX, 0)
  return composed
}

/** 条码画布（含人读文字 / 中心图标）的唯一渲染路径：dataURL 与尺寸测量共用。 */
async function renderBarcodeCanvas(symbology: string, text: string, heightMm: number, opts?: BarcodeRenderOptions): Promise<{ canvas: HTMLCanvasElement; symbolLeftPx: number; symbolWidthPx: number; pixelsPerMm: number }> {
  const bwipjs = await loadBwip()
  const rb = resolveBarcode(symbology, text, opts?.barcodeOptions)
  const bwipOptions = toBwipOptions(rb.bcid, rb.text, { ...opts, bwipjs })
  const hriText = displayBarcodeText(symbology, rb.displayText ?? rb.text, opts?.barcodeOptions, opts?.humanTextStyle?.charTemplate)
  const bo = opts?.barcodeOptions
  const ean = opts?.showText && bo?.humanPosition !== 'above' && bo?.humanPosition !== 'none' && !bo?.inverse
    ? eanHriSpec(symbology, hriText, rb.addonText) : null
  const printerDpi = opts?.renderDpi && opts.renderDpi > 0 ? opts.renderDpi : 203
  const fixedWidthMm = bo?.xSizeFixed && ean && opts?.widthMm ? eanInnerWidth(ean, opts.widthMm)
    : bo?.xSizeFixed || opts?.barcodeStretch ? opts?.widthMm ?? heightMm : undefined
  const hriStyle = ean && opts?.humanTextStyle && (opts.barcodeStretch === true || bo?.xSizeFixed === true)
    ? eanTextStyle(ean, opts.humanTextStyle, heightMm, printerDpi, opts.moduleWidthMm || barcodeModuleMm(bo), fixedWidthMm, bo?.humanOffsetMm)
    : opts?.humanTextStyle ? clampHumanTextToCanvas(opts.humanTextStyle, hriText) : undefined
  const customText = opts?.showText === true && opts.barcodeOptions?.humanPosition !== 'none' && hriStyle !== undefined
  const oneDim = !isTwoDimensional(symbology)
  const squareMatrix = isSquareMatrixCode(symbology, opts?.barcodeOptions)
  const textBlockMm = customText && hriStyle ? humanTextBlockMm({ ...hriStyle, symbology }, bo) : 0
  // 大尺寸一维码/方形矩阵码按物理面积降低预览分辨率；其余码制保持原尺度。
  const frameWidthMm = opts?.widthMm && opts.widthMm > 0 ? opts.widthMm : 0
  let naturalWidthMm = 0
  if (oneDim) {
    const xsizeOverride = opts?.moduleWidthMm
    const modules = barcodeSymbolModules(bwipjs, rb.bcid, rb.text, { barcodeOptions: bo }, {
      ...(xsizeOverride && xsizeOverride > 0 ? { xsize: xsizeOverride } : {}),
      ...(opts?.wideRatio && opts.wideRatio > 0 ? { w2n: opts.wideRatio } : {})
    })
    naturalWidthMm = fixedWidthMm && fixedWidthMm > 0
      ? fixedWidthMm
      : modules ? modules * (xsizeOverride && xsizeOverride > 0 ? xsizeOverride : barcodeModuleMm(bo)) : 0
  }
  const dpm = oneDim || squareMatrix
    ? previewPixelsPerMm(Math.max(frameWidthMm, naturalWidthMm) || heightMm, squareMatrix ? heightMm + textBlockMm : heightMm)
    : BARCODE_PIXELS_PER_MM
  // 方形矩阵码（QR / 微型 QR / 汉信码 / Data Matrix 方形版本）共用「模组数 × X 尺寸」
  // 的整数点阵几何；Data Matrix 选矩形版本时仍走下面的普通二维码路径。
  if (squareMatrix) {
    const qrCanvas = await renderQrPreviewCanvas(bwipjs, symbology, text, rb, heightMm, opts, hriText, hriStyle, customText, dpm)
    return { canvas: qrCanvas, symbolLeftPx: 0, symbolWidthPx: qrCanvas.width, pixelsPerMm: dpm }
  }
  /** 反白：白码黑底。 */
  const inverse = opts?.barcodeOptions?.inverse === true
  const reservedText = customText
    ? humanTextBlockMm({ ...hriStyle!, symbology }, opts?.barcodeOptions)
    : 0
  const symbolSize = Math.max(oneDim ? 1 : 2, heightMm - reservedText)
  let canvas: HTMLCanvasElement
  if (oneDim) {
    canvas = renderOneDimensionalCanvas({
      bwipjs,
      bcid: rb.bcid,
      text: rb.text,
      barcodeOptions: opts?.barcodeOptions,
      moduleMm: barcodeModuleMm(opts?.barcodeOptions),
      symbolMm: symbolSize,
      dpm,
      printerDpi,
      fixedWidthMm,
      color: opts?.color ?? '#000000',
      backgroundTransparent: opts?.backgroundTransparent === true,
      xsizeOverride: opts?.moduleWidthMm,
      wideRatio: opts?.wideRatio,
      reductionMm: opts?.reductionMm
    }).canvas
  } else {
    canvas = document.createElement('canvas')
    const xmod: Record<string, unknown> = {}
    if (opts?.moduleWidthMm && opts.moduleWidthMm > 0) xmod.xsize = opts.moduleWidthMm
    if (opts?.wideRatio && opts.wideRatio > 0) xmod.w2n = opts.wideRatio
    const targetWidthMm = barcodeTargetWidthMm(bwipjs, symbology, rb, opts, opts?.widthMm)
    bwipjs.toCanvas(canvas, {
      bcid: rb.bcid,
      text: rb.text,
      scale: BARCODE_RENDER_SCALE,
      // 方形二维码必须同时给 width/height：只给 height 时 bwip 会把 QR 横向固定、纵向拉成矩形
      // （实测 height=10 → 84×42，新建出来就是“扁的”）。
      // PDF417 高度由层数/层高/X 尺寸自然决定，传 height 会把整符号压成与对象框等高的扁条。
      ...(symbology === 'pdf417' ? {} : isSquareMatrixCode(symbology, opts?.barcodeOptions) ? { width: symbolSize, height: symbolSize } : { height: symbolSize }),
      // 一维码按「X 尺寸」锁定总宽，避免预览把 10 mil 画成 1 点（0.353mm）。
      ...(targetWidthMm ? { width: targetWidthMm } : {}),
      includetext: opts?.showText === true,
      foregroundcolor: (opts?.color ?? '#000000').replace('#', ''),
      // 透明底**不能**写成 `FFFFFF00`：bwip-js 不接受 8 位带 alpha 的颜色，会把**整张图渲染成全黑**
      // （round-63 实测：透明像素 0%、暗像素 100%，表现为「新建条码全黑」——新建的条码默认 backgroundTransparent=true）。
      // 要透明底就**不传 backgroundcolor**（bwip 会保留画布透明底：实测 透明 53.2% / 暗 46.8%，条码正常）。
      ...(opts?.backgroundTransparent ? {} : { backgroundcolor: 'FFFFFF' }),
      ...xmod,
      ...bwipOptions,
      ...(customText ? { includetext: false } : {})
    } as unknown as bwipjs.RenderOptions)
  }
  if (symbology === 'datamatrix') {
    const printDpm = printerDpi / 25.4
    applyDmReduction(canvas, opts?.reductionMm, printDpm, opts?.backgroundTransparent, dpm / printDpm)
  }
  if (symbology === 'pdf417' && opts?.barcodeOptions?.truncated === true) {
    const modules = pdf417Modules(bwipjs, { bcid: rb.bcid, text: rb.text, ...bwipOptions })
    if (modules) canvas = truncatePdf417Stop(canvas, modules)
  }
  const rendered = inverse ? invertBarcodeCanvas(canvas) : canvas
  await drawQrIconOnCanvas(rendered, symbology, opts?.barcodeOptions, rendered.width, {
    bcid: rb.bcid,
    text: rb.text,
    ...bwipOptions
  })
  if (!customText) return { canvas: rendered, symbolLeftPx: 0, symbolWidthPx: rendered.width, pixelsPerMm: dpm }
  // EAN/UPC：标准首位/分组/静区/保护条布局；条码柱体尺寸不变，画布向左右扩出静区。
  if (ean) {
    const layout = drawEanHumanTextLayout(rendered, ean, dpm, hriStyle!, opts?.barcodeOptions, opts?.color, opts?.backgroundTransparent, bo?.xSizeFixed ? opts?.widthMm : undefined)
    return { canvas: layout.canvas, symbolLeftPx: layout.barX, symbolWidthPx: layout.barWidthPx ?? rendered.width, pixelsPerMm: dpm }
  }
  return {
    canvas: drawHumanText(rendered, hriText, dpm, hriStyle!, opts?.barcodeOptions, opts?.color, opts?.backgroundTransparent),
    symbolLeftPx: 0,
    symbolWidthPx: rendered.width,
    pixelsPerMm: dpm
  }
}

/** 生成条码图片 dataURL（PNG） */
export async function barcodeToDataURL(symbology: string, text: string, heightMm: number, opts?: BarcodeRenderOptions): Promise<string> {
  try {
    return (await renderBarcodeCanvas(symbology, text, heightMm, opts)).canvas.toDataURL('image/png')
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err))
  }
}

/** 编辑器位图通路需要知道码区在图片里的左偏移（EAN 标准布局的静区）。 */
export async function barcodeImageWithMeta(
  symbology: string,
  text: string,
  heightMm: number,
  opts?: BarcodeRenderOptions
): Promise<{ url: string; symbolLeftPx: number; symbolWidthPx: number; pixelsPerMm: number }> {
  const result = await renderBarcodeCanvas(symbology, text, heightMm, opts)
  return { url: result.canvas.toDataURL('image/png'), symbolLeftPx: result.symbolLeftPx, symbolWidthPx: result.symbolWidthPx, pixelsPerMm: result.pixelsPerMm }
}

/**
 * 新建一维码时用的实测尺寸（毫米）：编辑器按 1:1 毫米宽度画一维码，真实条宽由
 * 码制 / 数据 / 窄条宽度决定，跟写死的对象框（44mm）对不上；这里按同一渲染路径
 * 反推，让新建对象的框就是条码的实际大小。二维码按对象框等比缩放，不需要测量。
 */
export async function measureBarcodeFrameMm(bar: BarcodeObj, text: string, dpi = 203): Promise<{ widthMm: number; heightMm: number } | null> {
  if (isTwoDimensional(bar.symbology) || isSquareMatrixCode(bar.symbology, bar.barcodeOptions)) return null
  const extra = bar as BarcodeObj & { moduleWidthMm?: number; wideRatio?: number }
  try {
    const rendered = await renderBarcodeCanvas(bar.symbology, text, bar.h, {
      humanTextStyle: bar,
      barcodeOptions: bar.barcodeOptions,
      moduleWidthMm: extra.moduleWidthMm,
      wideRatio: extra.wideRatio,
      reductionMm: bar.reductionMm,
      showText: bar.showText,
      color: bar.color,
      backgroundTransparent: bar.backgroundTransparent,
      widthMm: bar.w,
      renderDpi: dpi
    })
    // 对象框按「码区宽」量（EAN 的静区/HRI 溢出框外），高度仍含人读文字。
    return { widthMm: rendered.symbolWidthPx / BARCODE_PIXELS_PER_MM, heightMm: rendered.canvas.height / BARCODE_PIXELS_PER_MM }
  } catch {
    return null
  }
}

/**
 * 同步版一维码码区宽度（毫米）：优先用已加载的 bwip-js 按同一套模块数/整数打印点
 * 口径立即算出，用于属性页改 X 尺寸后同步收对象框，避免标尺/选框与条码实际宽度不一致。
 */
export function measureLinearBarcodeFrameWidthMmSync(bar: BarcodeObj, text: string, dpi = 203): number | null {
  if (isTwoDimensional(bar.symbology) || isSquareMatrixCode(bar.symbology, bar.barcodeOptions)) return null
  const bwip = loadedBwipModule()
  if (!bwip || !text.trim()) return null
  try {
    const bo = bar.barcodeOptions
    const rb = resolveBarcode(bar.symbology, text, bo)
    const extra = bar as BarcodeObj & { moduleWidthMm?: number; wideRatio?: number }
    const moduleMm = extra.moduleWidthMm && extra.moduleWidthMm > 0 ? extra.moduleWidthMm : barcodeModuleMm(bo)
    const modules = barcodeSymbolModules(bwip, rb.bcid, rb.text, { barcodeOptions: bo }, {
      ...(extra.moduleWidthMm && extra.moduleWidthMm > 0 ? { xsize: extra.moduleWidthMm } : {}),
      ...(extra.wideRatio && extra.wideRatio > 0 ? { w2n: extra.wideRatio } : {})
    })
    if (!modules) return null
    const dpm = dpi / 25.4
    const moduleDots = Math.max(1, Math.round(moduleMm * dpm))
    return modules * moduleDots / dpm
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
    let canvas = document.createElement('canvas')
    const scale = (opts.dpi / 25.4) * (opts.zoom ?? 1)
    const rb = resolveBarcode(symbology, text, opts.barcodeOptions)
    const bwipOptions = toBwipOptions(rb.bcid, rb.text, { barcodeOptions: opts.barcodeOptions, bwipjs })
    const hriText = displayBarcodeText(symbology, rb.displayText ?? rb.text, opts.barcodeOptions, opts.humanTextStyle?.charTemplate)
    const hriSource = opts.humanTextStyle as (BarcodeTextStyle & { rotation?: number; barcodeStretch?: boolean }) | undefined
    const hriStyle = hriSource
      ? clampBarcodeHumanTextStyle(hriSource, hriText, barcodeHumanTextAvailableMm(hriSource, opts.widthMm, heightMm))
      : undefined
    const customText = opts.showText && opts.barcodeOptions?.humanPosition !== 'none' && hriStyle !== undefined
    const inverse = opts.barcodeOptions?.inverse === true
    if (customText && !inverse && opts.barcodeOptions?.humanPosition !== 'above' && eanHriSpec(symbology, hriText, rb.addonText)) {
      const dpi = scale * 25.4
      const { canvas: symbol } = await renderBarcodeCanvasAtDpi({
        ...hriSource, id: 'export', type: 'barcode', symbology, showText: true,
        x: 0, y: 0, w: opts.widthMm ?? heightMm, h: heightMm, rotation: 0,
        source: { kind: 'constant', value: text }, reductionMm: opts.reductionMm,
        barcodeOptions: opts.moduleWidthMm && opts.moduleWidthMm > 0
          ? { ...opts.barcodeOptions, xSizeMm: opts.moduleWidthMm } : opts.barcodeOptions
      }, text, dpi)
      const mx = Math.max(0, Math.round(opts.marginMm * scale))
      const my = Math.max(0, Math.round((opts.marginTopBottomMm ?? opts.marginMm) * scale))
      if (!mx && !my) return symbol.toDataURL('image/png')
      canvas.width = symbol.width + 2 * mx
      canvas.height = symbol.height + 2 * my
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(symbol, mx, my)
      return canvas.toDataURL('image/png')
    }
    bwipjs.toCanvas(
      canvas,
      {
        bcid: rb.bcid,
        text: rb.text,
        scale,
        ...(() => {
          if (symbology === 'pdf417') return {}
          const symbolSize = Math.max(2, heightMm - (customText && !isSquareMatrixCode(symbology, opts.barcodeOptions) ? humanTextBlockMm({ ...hriStyle!, symbology }, opts.barcodeOptions) : 0))
          return isSquareMatrixCode(symbology, opts.barcodeOptions) ? { width: symbolSize, height: symbolSize } : { height: symbolSize }
        })(),
        includetext: opts.showText,
        backgroundcolor: 'FFFFFF',
        paddingx: opts.marginMm * scale,
        paddingy: (opts.marginTopBottomMm ?? opts.marginMm) * scale,
        ...(opts.moduleWidthMm && opts.moduleWidthMm > 0 ? { xsize: opts.moduleWidthMm } : {}),
        ...(opts.wideRatio && opts.wideRatio > 0 ? { w2n: opts.wideRatio } : {}),
        ...bwipOptions,
        ...(customText ? { includetext: false } : {})
      } as unknown as bwipjs.RenderOptions
    )
    // 缩减量：只缩黑条（BWR），白空/总宽不变；bwip 把 HRI 画进画布时不动文字。
    if (symbology === 'datamatrix') applyDmReduction(canvas, opts.reductionMm, scale)
    const canvasHasText = opts.showText && !customText
    if (!isTwoDimensional(symbology) && !canvasHasText && (opts.reductionMm ?? 0) > 0) {
      const moduleMm = opts.moduleWidthMm && opts.moduleWidthMm > 0 ? opts.moduleWidthMm : barcodeModuleMm(opts.barcodeOptions)
      const maxReductionMm = Math.max(0, moduleMm - 5 * 0.0254)
      const reductionMm = Math.min(Math.max(0, opts.reductionMm ?? 0), maxReductionMm)
      if (reductionMm > 0) applyBarWidthReduction(canvas, reductionMm * scale)
    }
    if (symbology === 'pdf417' && opts.barcodeOptions?.truncated === true) {
      const modules = pdf417Modules(bwipjs, { bcid: rb.bcid, text: rb.text, ...bwipOptions })
      if (modules) canvas = truncatePdf417Stop(canvas, modules)
    }
    const rendered = inverse ? invertBarcodeCanvas(canvas) : canvas
    await drawQrIconOnCanvas(rendered, symbology, opts.barcodeOptions, rendered.width, {
      bcid: rb.bcid,
      text: rb.text,
      ...bwipOptions
    })
    return (customText ? drawHumanText(rendered, hriText, scale * 72 / 25.4, hriStyle!, opts.barcodeOptions) : rendered).toDataURL('image/png')
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err))
  }
}
