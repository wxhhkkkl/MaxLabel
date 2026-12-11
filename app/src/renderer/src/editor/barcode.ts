import type bwipjs from 'bwip-js'
import { BARCODE_HRI_LINE_HEIGHT, barcodeHumanTextBlockMm, type BarcodeObj } from '../../../shared/domain/objects'
import { displayBarcodeText, normalizeBarcodeValue, readableBarcodeText, usesTwentyFiveOptions } from '../../../shared/domain/barcodeCharset'
import { dmVersionToSize, isSquareMatrixCode, isTwoDimensional } from './barcodeTypes'
import { barcodeHasQrIcon, loadIconImage, qrIconGeometry } from './qrIcon'
import { encodeGbk } from './gbk'

type BwipModule = typeof import('bwip-js')
export const MAX_TEXT_CANVAS_SIDE = 16384
export const MAX_TEXT_CANVAS_PIXELS = 16 * 1024 * 1024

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
export type BarcodeTextStyle = Pick<BarcodeObj, 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'underline' | 'strikeout' | 'reverse' | 'fontWidthScale' | 'charSpacing'>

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
  bar: Pick<BarcodeObj, 'x' | 'y' | 'w' | 'h' | 'fontSize' | 'barcodeAlign' | 'barcodeOptions'>,
  codeWidthMm: number,
  textWidthMm: number
): { xMm: number; yMm: number } {
  const bo = bar.barcodeOptions
  const block = barcodeHumanTextBlockMm(bar, bo)
  const barHeightMm = Math.max(1, bar.h - block)
  const above = bo?.humanPosition === 'above'
  const yMm = above ? bar.y : bar.y + barHeightMm + Math.max(0, bo?.humanOffsetMm ?? 0)
  const align = bar.barcodeAlign ?? 'left'
  const codeLeftMm = align === 'left'
    ? bar.x
    : align === 'right'
      ? bar.x + bar.w - codeWidthMm
      : bar.x + (bar.w - codeWidthMm) / 2
  const humanAlign = bo?.humanAlign
  const xMm = humanAlign === 'left'
    ? codeLeftMm
    : humanAlign === 'right'
      ? codeLeftMm + codeWidthMm - textWidthMm
      : codeLeftMm + (codeWidthMm - textWidthMm) / 2
  return { xMm, yMm }
}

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
}

/** UPC-A 左半区 L 码（1=条），用于找出首位/校验位需要延伸的柱体。 */
const UPCA_L_PATTERNS = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011'
]

export function eanHriSpec(symbology: string, text: string): EanHriSpec | null {
  const digits = (text ?? '').trim()
  if (!/^\d+$/.test(digits)) return null
  if (symbology === 'ean13' && digits.length === 13) {
    return {
      moduleCount: 95,
      leftQuietModules: 11,
      rightQuietModules: 7,
      groups: [
        { text: digits[0], centerModule: -5.5 },
        { text: digits.slice(1, 7), centerModule: 24 },
        { text: digits.slice(7, 13), centerModule: 71 }
      ],
      guardModules: [0, 2, 46, 48, 92, 94]
    }
  }
  if (symbology === 'ean8' && digits.length === 8) {
    return {
      moduleCount: 67,
      leftQuietModules: 7,
      rightQuietModules: 7,
      groups: [
        { text: digits.slice(0, 4), centerModule: 17 },
        { text: digits.slice(4, 8), centerModule: 50 }
      ],
      guardModules: [0, 2, 32, 34, 64, 66]
    }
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
    return {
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
    }
  }
  if (symbology === 'upce' && digits.length === 8) {
    return {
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
    }
  }
  return null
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
  const textHeight = Math.ceil(fontSize * BARCODE_HRI_LINE_HEIGHT)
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
    textWidth: Math.max(1, Math.ceil(textWidth * widthScale)),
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

function drawEanHumanTextLayout(
  canvas: HTMLCanvasElement,
  spec: EanHriSpec,
  pixelsPerMm: number,
  style: BarcodeTextStyle,
  options?: import('../types').BarcodeOptions,
  color = '#000000',
  transparent = false
): HumanTextLayout {
  const measureCanvas = document.createElement('canvas')
  const measure = measureCanvas.getContext('2d')!
  const fontSize = Math.max(1, (style.fontSize ?? (8 * 25.4) / 72) * pixelsPerMm)
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${fontSize}px ${JSON.stringify(style.fontFamily ?? 'Arial')}`
  measure.font = font
  const spacing = (style.charSpacing ?? 0) * pixelsPerMm
  const widthScale = Math.max(0.1, style.fontWidthScale ?? 1)
  const textHeight = Math.ceil(fontSize * BARCODE_HRI_LINE_HEIGHT)
  const gap = Math.max(0, Math.round((options?.humanOffsetMm ?? 0) * pixelsPerMm))
  // bwip 画布可能带左右静区/1px 边：以实际墨迹为条码柱体，否则按整张画布宽算模块会逐列累积错位。
  const ink = barcodeInkBounds(canvas)
  const symbolLeft = ink?.left ?? 0
  const symbolWidth = ink?.width ?? canvas.width
  const modulePx = symbolWidth / spec.moduleCount
  const quietLeft = spec.leftQuietModules * modulePx
  const quietRight = spec.rightQuietModules * modulePx
  const barX = Math.round(quietLeft)
  const barY = 0
  const width = Math.ceil(barX + symbolWidth + quietRight)
  const height = canvas.height + gap + textHeight
  if (!Number.isFinite(width) || !Number.isFinite(height) || width > MAX_TEXT_CANVAS_SIDE || height > MAX_TEXT_CANVAS_SIDE || width * height > MAX_TEXT_CANVAS_PIXELS) {
    throw new Error('条码文字图片尺寸超限，请减小字号、字宽、间距或导出分辨率')
  }
  const output = document.createElement('canvas')
  output.width = Math.max(1, width)
  output.height = Math.max(1, height)
  const context = output.getContext('2d')!
  if (!transparent) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, output.width, output.height) }
  context.drawImage(canvas, symbolLeft, 0, symbolWidth, canvas.height, barX, barY, symbolWidth, canvas.height)
  // 保护条向下延伸：只加在 guardModules 的黑色模块列上，文字分组避开这些列。
  const guardHeight = Math.min(output.height - canvas.height, gap + Math.round(textHeight * 0.35))
  if (guardHeight > 0) {
    context.fillStyle = '#000000'
    for (const index of spec.guardModules) {
      const x0 = Math.round(barX + index * modulePx)
      const x1 = Math.round(barX + (index + 1) * modulePx)
      context.fillRect(x0, canvas.height, Math.max(1, x1 - x0), guardHeight)
    }
  }
  // 让数字墨迹顶部正好落在「柱底 + 垂直偏移」处，而不是文本框顶部。
  const glyphMetrics = measure.measureText('0')
  const textTop = eanHriInkTopOffsetPx(
    Number(glyphMetrics.fontBoundingBoxAscent),
    Number(glyphMetrics.actualBoundingBoxAscent)
  )
  const drawGroup = (text: string, centerX: number) => {
    const chars = Array.from(text)
    const rawWidth = Math.max(1, measure.measureText(text).width + Math.max(0, chars.length - 1) * spacing)
    context.save()
    context.translate(centerX - (rawWidth * widthScale) / 2, canvas.height + gap)
    context.scale(widthScale, 1)
    if (style.reverse) { context.fillStyle = color; context.fillRect(0, 0, rawWidth, textHeight) }
    context.font = font
    context.fillStyle = style.reverse ? '#ffffff' : color
    context.textBaseline = 'top'
    if (spacing === 0) context.fillText(text, 0, textTop)
    else {
      let x = 0
      for (const char of chars) { context.fillText(char, x, textTop); x += context.measureText(char).width + spacing }
    }
    context.strokeStyle = context.fillStyle
    context.lineWidth = Math.max(1, fontSize / 16)
    for (const y of [style.underline ? textTop + fontSize * 1.02 : undefined, style.strikeout ? textTop + fontSize * 0.6 : undefined]) {
      if (y === undefined) continue
      context.beginPath(); context.moveTo(0, y); context.lineTo(rawWidth, y); context.stroke()
    }
    context.restore()
  }
  for (const group of spec.groups) drawGroup(group.text, barX + group.centerModule * modulePx)
  return {
    canvas: output,
    barX,
    barY,
    textLeft: 0,
    textTop: canvas.height,
    textWidth: output.width,
    textHeight: gap + textHeight,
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
  context.drawImage(source, 0, 0, source.width, source.height, 0, 0, widthPx, heightPx)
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
  const qr = bar.symbology === 'qrcode'
  const oneDim = !isTwoDimensional(bar.symbology)
  // 方形二维码（QR/Data Matrix）：人读文字画在框外下方；码区由 X 尺寸或对象框决定，
  // 显式 X 时可能超出对象框。只有一维码/矩形码才从对象框高度里给文字留位置。
  // 一维码柱高与 TSPL 原生 BARCODE 同口径（框高 − 文字块），不再扣 reduction。
  const reservedText = customText && !square ? humanTextBlockMm(bar, bo) : 0
  const availableHeightMm = oneDim
    ? bar.h - reservedText
    : bar.h - (bar.reductionMm ?? 0) - reservedText
  const symbolMm = qr ? availableHeightMm : Math.max(oneDim ? 1 : 2, availableHeightMm)
  const scale = Math.max(1, dpi / 72)
  const targetWidthMm = oneDim ? undefined : barcodeTargetWidthMm(bwipjs, bar.symbology, rb, { barcodeOptions: bo }, bar.w)
  const dpm = dpi / 25.4
  const rawOptions = { bcid: rb.bcid, text: rb.text, ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo }) }
  let canvas: HTMLCanvasElement
  if (qr) {
    canvas = document.createElement('canvas')
    const [matrix] = bwipjs.raw(rawOptions) as Array<{ pixx: number; pixy: number; pixs: number[] }>
    if (!matrix?.pixx || matrix.pixx !== matrix.pixy || matrix.pixs?.length !== matrix.pixx * matrix.pixy) {
      throw new Error('二维码编码器未返回完整点阵')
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
      fixedWidthMm: (bo?.xSizeFixed || bar.barcodeStretch === true) ? bar.w : undefined,
      color: bar.color ?? '#000000',
      backgroundTransparent: bar.backgroundTransparent === true
    }).canvas
  } else {
    canvas = document.createElement('canvas')
    bwipjs.toCanvas(canvas, {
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
    const hriText = displayBarcodeText(bar.symbology, rb.displayText ?? rb.text, bo)
    const ean = bo?.humanPosition === 'above' || bo?.inverse === true ? null : eanHriSpec(bar.symbology, hriText)
    const layout = ean
      ? drawEanHumanTextLayout(out, ean, dpm, bar, bo, bar.color ?? '#000000', false)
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
 * 真机「字符编码」下拉只出现在这几种 2D 码上；缺省 = ANSI（简体中文 CP936/GBK）。
 * UTF-8 由 bwip-js 按默认编码处理；ANSI 则先把文本转成 GBK 字节再交给 `binarytext`。
 */
const ANSI_ENCODED_SYMBOLOGIES: ReadonlySet<string> = new Set(['qrcode', 'microqrcode', 'datamatrix', 'hanxin'])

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
): { bcid: string; text: string; displayText?: string } {
  let bcid = symbology
  // 先做码制级规范化（Code 39 大写、定长数字码补前导 0 / 截前部），
  // 后续的 UPC-E / GS1 DataBar 前缀处理才能基于正确的长度。
  let t = normalizeBarcodeValue(symbology, text, bo)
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
    }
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
  return { bcid, text: t, ...(displayText ? { displayText } : {}) }
}

/** 将各码制专属选项映射为 bwip-js 渲染参数 */
export function toBwipOptions(symbology: string, text: string, opts?: { barcodeOptions?: import('../types').BarcodeOptions }): Record<string, unknown> {
  const bo = opts?.barcodeOptions
  const o: Record<string, unknown> = {}
  // ANSI（缺省）2D 文本已经在 resolveBarcode 里转成 GBK 字节：告诉 bwip-js 按 8 位二进制处理，
  // 不要再按 UTF-8 编码一次。UTF-8 选项保持原来的 parse/alttext 路径。
  if (ANSI_ENCODED_SYMBOLOGIES.has(symbology) && bo?.encoding !== 'utf8') o.binarytext = true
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
      ...toBwipOptions(bcid, text, opts),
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
  customText: boolean
): Promise<HTMLCanvasElement> {
  const bo = opts?.barcodeOptions
  const dpm = BARCODE_PIXELS_PER_MM
  const rawOptions = { bcid: rb.bcid, text: rb.text, ...toBwipOptions(rb.bcid, rb.text, { barcodeOptions: bo }) }
  const [matrix] = bwipjs.raw(rawOptions) as Array<{ pixx: number; pixy: number; pixs: number[] }>
  if (!matrix?.pixx || matrix.pixx !== matrix.pixy || matrix.pixs?.length !== matrix.pixx * matrix.pixy) {
    throw new Error('二维码编码器未返回完整点阵')
  }
  rememberQrModules(symbology, text, bo, matrix.pixx)
  const frameWidthMm = opts?.widthMm && opts.widthMm > 0 ? opts.widthMm : heightMm
  const frameHeightMm = Math.max(0.1, heightMm - (opts?.reductionMm ?? 0))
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
async function renderBarcodeCanvas(symbology: string, text: string, heightMm: number, opts?: BarcodeRenderOptions): Promise<{ canvas: HTMLCanvasElement; symbolLeftPx: number; symbolWidthPx: number }> {
  const bwipjs = await loadBwip()
  const rb = resolveBarcode(symbology, text, opts?.barcodeOptions)
  const hriText = displayBarcodeText(symbology, rb.displayText ?? rb.text, opts?.barcodeOptions)
  const hriStyle = opts?.humanTextStyle ? clampHumanTextToCanvas(opts.humanTextStyle, hriText) : undefined
  const customText = opts?.showText === true && opts.barcodeOptions?.humanPosition !== 'none' && hriStyle !== undefined
  if (symbology === 'qrcode') {
    const qrCanvas = await renderQrPreviewCanvas(bwipjs, symbology, text, rb, heightMm, opts, hriText, hriStyle, customText)
    return { canvas: qrCanvas, symbolLeftPx: 0, symbolWidthPx: qrCanvas.width }
  }
  /** 反白：白码黑底。 */
  const inverse = opts?.barcodeOptions?.inverse === true
  const oneDim = !isTwoDimensional(symbology)
  const reservedText = customText && !isSquareMatrixCode(symbology, opts?.barcodeOptions)
    ? humanTextBlockMm(hriStyle!, opts?.barcodeOptions)
    : 0
  // 一维码柱高与原生 BARCODE 同口径；其它码制保留原来的 reduction 口径。
  const symbolSize = Math.max(oneDim ? 1 : 2, oneDim
    ? heightMm - reservedText
    : heightMm - (opts?.reductionMm ?? 0) - reservedText)
  let canvas: HTMLCanvasElement
  if (oneDim) {
    canvas = renderOneDimensionalCanvas({
      bwipjs,
      bcid: rb.bcid,
      text: rb.text,
      barcodeOptions: opts?.barcodeOptions,
      moduleMm: barcodeModuleMm(opts?.barcodeOptions),
      symbolMm: symbolSize,
      dpm: BARCODE_PIXELS_PER_MM,
      printerDpi: opts?.renderDpi && opts.renderDpi > 0 ? opts.renderDpi : 203,
      fixedWidthMm: (opts?.barcodeOptions?.xSizeFixed || opts?.barcodeStretch) ? (opts?.widthMm ?? heightMm) : undefined,
      color: opts?.color ?? '#000000',
      backgroundTransparent: opts?.backgroundTransparent === true,
      xsizeOverride: opts?.moduleWidthMm,
      wideRatio: opts?.wideRatio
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
  }
  const rendered = inverse ? invertBarcodeCanvas(canvas) : canvas
  await drawQrIconOnCanvas(rendered, symbology, opts?.barcodeOptions, rendered.width, {
    bcid: rb.bcid,
    text: rb.text,
    ...toBwipOptions(rb.bcid, rb.text, opts)
  })
  if (!customText) return { canvas: rendered, symbolLeftPx: 0, symbolWidthPx: rendered.width }
  // EAN/UPC：标准首位/分组/静区/保护条布局；条码柱体尺寸不变，画布向左右扩出静区。
  const ean = opts?.barcodeOptions?.humanPosition === 'above' || opts?.barcodeOptions?.inverse === true ? null : eanHriSpec(symbology, hriText)
  if (ean) {
    const layout = drawEanHumanTextLayout(rendered, ean, BARCODE_PIXELS_PER_MM, hriStyle!, opts?.barcodeOptions, opts?.color, opts?.backgroundTransparent)
    return { canvas: layout.canvas, symbolLeftPx: layout.barX, symbolWidthPx: layout.barWidthPx ?? rendered.width }
  }
  return {
    canvas: drawHumanText(rendered, hriText, BARCODE_PIXELS_PER_MM, hriStyle!, opts?.barcodeOptions, opts?.color, opts?.backgroundTransparent),
    symbolLeftPx: 0,
    symbolWidthPx: rendered.width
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
): Promise<{ url: string; symbolLeftPx: number; symbolWidthPx: number }> {
  const result = await renderBarcodeCanvas(symbology, text, heightMm, opts)
  return { url: result.canvas.toDataURL('image/png'), symbolLeftPx: result.symbolLeftPx, symbolWidthPx: result.symbolWidthPx }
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
