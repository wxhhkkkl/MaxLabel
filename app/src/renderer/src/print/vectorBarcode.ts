import type { BarcodeOptions } from '../types'
import { BARCODE_HRI_LINE_HEIGHT, barcodeHumanTextOffsetMm } from '../../../shared/domain/objects'
import { isSquareMatrixCode } from '../editor/barcodeTypes'
import {
  BARCODE_PIXELS_PER_MM,
  BARCODE_RENDER_SCALE,
  MAX_TEXT_CANVAS_SIDE,
  barcodeTargetWidthMm,
  barcodeHumanTextAvailableMm,
  clampBarcodeHumanTextStyle,
  humanTextBlockMm,
  loadBwip,
  displayBarcodeText,
  resolveBarcode,
  toBwipOptions,
  type BarcodeTextStyle
} from '../editor/barcode'
import { fitBarcodeHumanText } from '../../../shared/print/barcodeHri'

export interface VectorBarcodeOptions {
  barcodeOptions?: BarcodeOptions
  moduleWidthMm?: number
  wideRatio?: number
  reductionMm?: number
  showText?: boolean
  color?: string
  backgroundTransparent?: boolean
  humanTextStyle?: BarcodeTextStyle
  /** 对象框宽度（毫米）：「X 尺寸 = 固定宽度」或用户横向拉伸时用它决定条码宽度。 */
  widthMm?: number
  /** 一维码横向连续拉伸（码区精确铺到对象框宽度）。 */
  barcodeStretch?: boolean
  /** 目标打印机 DPI：一维码按整数打印点取整，与原生 BARCODE 同宽。 */
  renderDpi?: number
}

export interface VectorBarcodeFragment {
  markup: string
  width: number
  height: number
  /** 码区（不含人读文字）的自然高度，用于“码区 = 对象框”的等比放置。 */
  symbolHeight?: number
  /** 条码柱体（不含人读文字/静区）的自然宽度（像素）。 */
  symbolWidthPx?: number
}

let vectorBarcodeSerial = 0

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function parseViewBox(markup: string): { width: number; height: number } {
  const match = /viewBox\s*=\s*"0\s+0\s+([\d.]+)\s+([\d.]+)"/i.exec(markup)
  if (!match) throw new Error('条码 SVG 缺少 viewBox')
  return { width: Number(match[1]), height: Number(match[2]) }
}

function namespaceIds(markup: string, prefix: string): string {
  return markup
    .replace(/\bid="([^"]+)"/g, `id="${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
    .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`)
}

function innerSvg(markup: string): string {
  return markup.replace(/^[\s\S]*?<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '')
}

interface HumanTextMetrics {
  text: string
  font: string
  fontSizePx: number
  glyphWidthPx: number
  textWidth: number
  textHeight: number
  gap: number
  above: boolean
  chars: string[]
  spacing: number
  widthScale: number
}

function measureHumanText(symbology: string, rbText: string, style: BarcodeTextStyle, options: VectorBarcodeOptions): HumanTextMetrics | null {
  if (options.showText !== true || options.barcodeOptions?.humanPosition === 'none') return null
  const measure = document.createElement('canvas').getContext('2d')
  if (!measure) throw new Error('无法创建条码文字度量上下文')
  const text = displayBarcodeText(symbology, rbText, options.barcodeOptions)
  const fontSizePx = Math.max(1, (style.fontSize ?? 8 * 25.4 / 72) * BARCODE_PIXELS_PER_MM)
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${fontSizePx}px ${JSON.stringify(style.fontFamily ?? 'Arial')}`
  measure.font = font
  const chars = Array.from(text)
  const spacing = (style.charSpacing ?? 0) * BARCODE_PIXELS_PER_MM
  const glyphWidthPx = measure.measureText(text).width
  const textWidth = Math.max(1, glyphWidthPx + Math.max(0, chars.length - 1) * spacing)
  return {
    text,
    font,
    fontSizePx,
    glyphWidthPx,
    textWidth,
    textHeight: Math.ceil(fontSizePx * BARCODE_HRI_LINE_HEIGHT),
    gap: Math.max(0, Math.round(barcodeHumanTextOffsetMm({ symbology }, options.barcodeOptions) * BARCODE_PIXELS_PER_MM)),
    above: options.barcodeOptions?.humanPosition === 'above',
    chars,
    spacing,
    widthScale: Math.max(0.1, style.fontWidthScale ?? 1)
  }
}

function humanTextMarkup(metrics: HumanTextMetrics, style: BarcodeTextStyle, color: string, left: number, textY: number): string {
  const family = style.fontFamily ?? 'Arial'
  const fill = style.reverse ? '#ffffff' : color
  const node = (x: number, value: string): string =>
    `<text x="${x}" y="${metrics.fontSizePx * 0.1}" font-family="${escapeXml(family)}" font-size="${metrics.fontSizePx}" font-weight="${style.bold ? 'bold' : 'normal'}" font-style="${style.italic ? 'italic' : 'normal'}" fill="${escapeXml(fill)}" dominant-baseline="text-before-edge">${escapeXml(value)}</text>`
  let body = ''
  if (metrics.spacing === 0) body = node(0, metrics.text)
  else {
    const measure = document.createElement('canvas').getContext('2d')
    if (!measure) throw new Error('无法创建条码文字度量上下文')
    measure.font = metrics.font
    let x = 0
    for (const char of metrics.chars) {
      body += node(x, char)
      x += measure.measureText(char).width + metrics.spacing
    }
  }
  const decorations = [
    style.underline ? metrics.fontSizePx * 1.02 : undefined,
    style.strikeout ? metrics.fontSizePx * 0.6 : undefined
  ]
    .filter((value): value is number => value !== undefined)
    .map((y) => `<line x1="0" y1="${y}" x2="${metrics.textWidth}" y2="${y}" stroke="${escapeXml(fill)}" stroke-width="${Math.max(1, metrics.fontSizePx / 16)}"/>`)
    .join('')
  const reverse = style.reverse
    ? `<rect x="0" y="0" width="${metrics.textWidth}" height="${metrics.textHeight}" fill="${escapeXml(color)}"/>`
    : ''
  return `<g transform="translate(${left} ${textY}) scale(${metrics.widthScale} 1)">${reverse}${body}${decorations}</g>`
}

/**
 * Vector barcode fragment for driver printing. Bars come from bwip-js SVG;
 * the human-readable text mirrors `drawHumanText`'s canvas metrics so the
 * vector and raster paths keep the same box for fit/align.
 */
export async function barcodeToSvgFragment(
  symbology: string,
  text: string,
  heightMm: number,
  options: VectorBarcodeOptions = {}
): Promise<VectorBarcodeFragment> {
  const bwipjs = await loadBwip()
  const rb = resolveBarcode(symbology, text, options.barcodeOptions)
  const hriText = displayBarcodeText(symbology, rb.displayText ?? rb.text, options.barcodeOptions)
  const hriSource = options.humanTextStyle as (BarcodeTextStyle & { rotation?: number }) | undefined
  const hriStyle = hriSource
    ? clampBarcodeHumanTextStyle(hriSource, hriText, barcodeHumanTextAvailableMm(hriSource, options.widthMm, heightMm))
    : undefined
  const metrics = hriStyle ? measureHumanText(symbology, hriText, hriStyle, options) : null
  const customText = metrics !== null
  const xmod: Record<string, unknown> = {}
  if (options.moduleWidthMm && options.moduleWidthMm > 0) xmod.xsize = options.moduleWidthMm
  if (options.wideRatio && options.wideRatio > 0) xmod.w2n = options.wideRatio
  const toSvg = (bwipjs as unknown as { toSVG: (options: Record<string, unknown>) => string }).toSVG
  if (typeof toSvg !== 'function') throw new Error('当前 bwip-js 版本不支持矢量条码')
  const symbolSize = Math.max(2, heightMm - (metrics && !isSquareMatrixCode(symbology, options.barcodeOptions) ? humanTextBlockMm({ ...hriStyle!, symbology }, options.barcodeOptions) : 0))
  const targetWidthMm = options.barcodeStretch && options.widthMm
    ? options.widthMm
    : barcodeTargetWidthMm(bwipjs, symbology, rb, options, options.widthMm, options.renderDpi)
  // PDF417 高度由「层数 × 层高 × X 尺寸」自然决定，不能把 `height` 传给 BWIPP：
  // BWIPP 会用它覆盖整符号高度，导致列数/层数变化时宽高比失真（列数多就被压成细条）。
  const naturalHeightCode = symbology === 'pdf417'
  const svg = toSvg({
    bcid: rb.bcid,
    text: rb.text,
    scale: BARCODE_RENDER_SCALE,
    ...(naturalHeightCode ? {} : isSquareMatrixCode(symbology, options.barcodeOptions) ? { width: symbolSize, height: symbolSize } : { height: symbolSize }),
    ...(targetWidthMm ? { width: targetWidthMm } : {}),
    includetext: customText ? false : options.showText === true,
    ...xmod,
    ...toBwipOptions(rb.bcid, rb.text, { ...options, bwipjs })
  })
  const prefix = `mlvb${vectorBarcodeSerial++}_`
  const namespaced = namespaceIds(svg, prefix)
  const bar = parseViewBox(namespaced)
  const barInner = innerSvg(namespaced)
  const color = options.color ?? '#000000'
  const transparent = options.backgroundTransparent === true
  const textExtra = metrics ? metrics.textHeight + metrics.gap : 0
  // 用户拉伸手柄时，外层 SVG 把码区精确缩放成对象框宽度；人读文字不跟着横向变形。
  const renderBarWidth = options.barcodeStretch && options.widthMm
    ? Math.max(1, Math.round(options.widthMm * BARCODE_PIXELS_PER_MM))
    : bar.width
  const justify = options.barcodeOptions?.humanAlign === 'justify'
  if (metrics) {
    const fit = fitBarcodeHumanText({
      glyphWidthPx: metrics.glyphWidthPx,
      charCount: metrics.chars.length,
      spacingPx: metrics.spacing,
      widthScale: metrics.widthScale,
      frameWidthPx: renderBarWidth,
      justify
    })
    metrics.spacing = fit.spacingPx
    metrics.widthScale = fit.widthScale
    metrics.textWidth = fit.textWidthPx
  }
  const textWidth = metrics ? metrics.textWidth * metrics.widthScale : 0
  const width = Math.ceil(Math.max(renderBarWidth, textWidth) - (justify ? 1e-4 : 0))
  const height = Math.ceil(bar.height + textExtra)
  // 这里输出的是 SVG 片段，不是位图画布：大条码的 viewBox 可以到 7k×5k，
  // 面积大不代表分配了内存。只保留单边上限，避免真正异常的坐标/字号。
  if (!Number.isFinite(width) || !Number.isFinite(height) || width > MAX_TEXT_CANVAS_SIDE || height > MAX_TEXT_CANVAS_SIDE) {
    throw new Error('条码文字图片尺寸超限，请减小字号、字宽、间距或导出分辨率')
  }
  const barX = (width - renderBarWidth) / 2
  const barY = metrics?.above ? textExtra : 0
  const textLeft = metrics
    ? options.barcodeOptions?.humanAlign === 'left' || justify
      ? 0
      : options.barcodeOptions?.humanAlign === 'right'
        ? width - textWidth
        : (width - textWidth) / 2
    : 0
  const textY = metrics ? (metrics.above ? 0 : bar.height + metrics.gap) : 0
  const humanText = metrics ? humanTextMarkup(metrics, hriStyle!, color, textLeft, textY) : ''
  const background = transparent ? '' : `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${background}<svg x="${barX}" y="${barY}" width="${renderBarWidth}" height="${bar.height}" viewBox="0 0 ${bar.width} ${bar.height}">${barInner}</svg>${humanText}</svg>`
  return { markup, width, height, symbolHeight: bar.height, symbolWidthPx: bar.width }
}
