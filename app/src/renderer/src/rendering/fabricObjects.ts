import * as fabric from 'fabric'
import type { BarcodeObj, DataCtx, ImageObj, LabelObject } from '../types'
import { resolveObjectText, resolveObjectColor, resolveColorChangePlan } from '../types'
import { PRINT_BORDER_ID } from '../../../shared/print/layout'
import { hanxinValue } from '../features/printing/hanxin'
import { isHorizontalMultilineText, isSingleLineText, itf14BearerModeOf, lineDashPatternMm, directoryImageAt, resolveImageDataSourcePath, singleLineTextValue, verticalText } from '../../../shared/domain/objects'
import { shapeIsOpen, shapePath } from '../../../shared/domain/shapes'
import { tableColXs, tableRowYs, tableSegmentHidden } from '../../../shared/table'
import { BARCODE_PIXELS_PER_MM, barcodeImageWithMeta, cachedQrModules, humanTextBlockMm, renderBarcodeCanvasAtDpi } from '../editor/barcode'
import { isSquareMatrixCode, isTwoDimensional } from '../editor/barcodeTypes'
import { barcodeToSvgFragment } from '../print/vectorBarcode'
import { barcodeHasQrIcon } from '../editor/qrIcon'
import { VectorUnsupportedError } from '../print/vectorSupport'
import { layoutTextForEditor } from '../print/nativeText'
import { charSpacingPermille, gdiFontFamily, nativeTextAppliesSmall } from '../../../shared/print/nativeText'
import { fitSingleLineJustify } from '../../../shared/print/justifyText'
import { layoutArcText } from '../../../shared/print/arcText'
import { printerFontDisplayFamily, printerFontEntry, printerFontSimulation, tsplBitmapFontDisplayMm } from '../../../shared/print/printerFontCatalog'
import type { PrinterConfig } from '../../../shared/domain/printer'
import { printerBrandOf } from '../features/shell/installedPrinters'
import { buildFragmentOps, drawFragmentOps, type FragmentOp } from './svgFragmentDraw'
import { lineHeightFactorForText } from './textMetrics'
import { imageDrawSize } from './imageFit'
import { PX_PER_MM, round2 } from '../../../shared/domain/units'

export interface ObjectRenderOptions {
  ctx?: DataCtx
  printer?: PrinterConfig
  colorTable?: string[]
  /** Output excludes editor-only objects and fails on missing resources. */
  output?: boolean
  /** Resource access is injected by the host instead of being hard-wired into
   * the geometry factory. This keeps rendering deterministic and testable. */
  resolveImage?: (path: string) => Promise<string>
  /**
   * 条码用矢量表示，而不是 8 px/mm 的位图。
   *
   * - `'svg'`：驱动打印的 SVG 页面，只序列化不栅格化。对象**不带** width/height，
   *   否则 `_toSVG` 输出的变换矩阵会连带平移，打印结果就不一样了。
   * - `'canvas'`：编辑画布与位图打印，由 `_render` 用 Path2D 现画——任意缩放都锐利。
   */
  vectorBarcodes?: 'svg' | 'canvas'
  barcodePrintDpi?: number
  onPrintQualityWarning?: (message: string) => void
  /**
   * 编辑画布专用：会走 GDI 的中文小字改用主进程 GDI 位图（与打印同一套字形/度量），
   * 让编辑器所见即打印所得。打印路径自己合成位图，不传这个开关。
   */
  nativeText?: boolean
  /** 编辑画布 GDI 位图使用的分辨率：与打印同一个打印机 dpi，保证度量完全一致。 */
  nativeTextDpi?: number
}

export function withPrinterDisplayFont<T extends { printerFont?: string; fontFamily?: string; fontSize?: number }>(object: T, printer?: PrinterConfig): T {
  if (!object.printerFont) return object
  const entry = printer && printerFontEntry(object.printerFont, printer.driver, printerBrandOf(printer))
  // 旧模板可能引用自定义固件字库。只有目录匹配或可识别的旧字库名才覆盖文档字体。
  const fontFamily = entry?.displayFamily ?? printerFontDisplayFamily(object.printerFont)
  let next: T = fontFamily ? { ...object, fontFamily } : object
  // 点阵字库的显示字号也要跟打印一致：所有渲染路径（画布、预览、GDI/位图回退）
  // 共用同一个模拟字号，否则预览和画布会一大一小。
  const simulator = printerFontSimulation(object.printerFont)
  if (simulator && typeof object.fontSize === 'number') {
    const dpi = printer?.dpi && printer.dpi > 0 ? printer.dpi : 203
    const tsplMm = printer?.driver === 'tspl' ? tsplBitmapFontDisplayMm(object.printerFont, object.fontSize, dpi) : null
    next = { ...next, fontSize: tsplMm ?? object.fontSize * simulator.heightDots / 16 }
  }
  return next
}

/**
 * fabric 的行高会把每行字身再乘 _fontSizeMult（默认 1.13）：lineHeight=1.16 实际渲染成
 * 1.31 倍字号，多行文本比 LabelShop 高 13%，行数一多就压到下方对象（现场 .lsdx
 * 「99年冰岛宫廷600克」20 行文字压住「净含量」）。这里置 1，让 lineHeight 就是
 * 「字号的倍数」，与 GDI 的 spacingPx/ppem 同一口径。
 */
const FABRIC_TEXT_FONT_SIZE_MULT = 1

/**
 * 多行文本统一按「逐字断行」排版。
 * fabric 的 Textbox 默认只在空格处断词：中文没有空格或英文/数字长串会被当成超长单词，
 * 按 max(desiredWidth, 最长单词) 放宽折行宽度，结果一行冲出对象框、宽度也拉不窄。
 * 开启 splitByGrapheme 后按字素折行，行数与 LabelShop 的 RichEdit 一致。
 */
function wrapsByGrapheme(_text: string): boolean {
  return true
}

/**
 * 按当前文字内容计算对象框尺寸（毫米）：
 * - 单行（非撑满）：外边框随文字多少自动变化，宽高贴合实测字形；
 * - 多行：宽度由用户设定/拉伸，高度随折行自动计算（不能纵向拉伸高度）；
 * - 竖排/圆形/单行撑满保留各自的对象框规则。
 * 测量口径与 makeObject 的渲染参数一致（字体、字宽、字距、行高、打印机字体模拟）。
 */
export function fitTextObjectFrame<T extends LabelObject>(object: T, ctx?: DataCtx, printer?: PrinterConfig): T {
  if (object.type !== 'text') return object
  if (object.vertical || object.arc || object.textType === 'circle') return object
  try {
    const rawText = resolveObjectText(object, ctx)
    const textContent = isSingleLineText(object) ? singleLineTextValue(rawText) : rawText
    const displayTextObject = withPrinterDisplayFont(object, printer)
    const fontSize = Number(displayTextObject.fontSize ?? object.fontSize)
    if (!(fontSize > 0)) return object
    const fontFamily = String(displayTextObject.fontFamily ?? object.fontFamily ?? 'Arial')
    const simulator = object.printerFont ? printerFontSimulation(object.printerFont) : null
    const simulatorScaleX = simulator ? (simulator.widthDots / simulator.heightDots) / 0.6 : 1
    const scaleX = Math.max(0.01, (object.fontWidthScale ?? 1) * simulatorScaleX)
    const lineHeight = object.lineSpacingMm !== undefined
      ? lineHeightFactorForText(fontFamily, fontSize, object.lineSpacingMm, object.bold === true, object.italic === true)
      : (object.lineSpacing ?? 1.16)
    const options = {
      fontSize: Math.max(1, fontSize * PX_PER_MM),
      fontFamily,
      fontWeight: object.bold ? 'bold' as const : 'normal' as const,
      fontStyle: object.italic ? 'italic' as const : 'normal' as const,
      underline: object.underline ?? false,
      linethrough: (object as { strikeout?: boolean }).strikeout ?? false,
      charSpacing: charSpacingPermille(object.charSpacing, fontSize),
      _fontSizeMult: FABRIC_TEXT_FONT_SIZE_MULT,
      lineHeight,
      scaleX
    }
    if (!isHorizontalMultilineText(object)) {
      // 单行撑满以「行宽度」为边框，不随文字宽度自动缩放。
      if (object.align === 'justify') return object
      const probe = new fabric.Text(textContent, options as never)
      const w = round2(Math.max(0.1, (probe.width * scaleX) / PX_PER_MM))
      const h = round2(Math.max(0.1, probe.height / PX_PER_MM))
      if (w === object.w && h === object.h) return object
      return { ...object, w, h } as T
    }
    const wrapWidth = object.lineWidth ?? object.w
    if (!(wrapWidth > 0)) return object
    const wrapWidthScale = Math.max(0.01, object.fontWidthScale ?? 1)
    const probe = new fabric.Textbox(textContent, {
      ...options,
      width: (wrapWidth / wrapWidthScale) * PX_PER_MM,
      minWidth: 1,
      splitByGrapheme: wrapsByGrapheme(textContent)
    } as never)
    const h = round2(Math.max(0.1, probe.height / PX_PER_MM))
    if (h === object.h) return object
    return { ...object, h } as T
  } catch {
    return object
  }
}

type CharBound = { left: number; width: number; kernedWidth?: number }
type FabricTextInternals = {
  _textLines?: string[][]
  __charBounds?: CharBound[][]
  path?: unknown
  direction?: string
  _fontSizeFraction: number
  getHeightOfLineImpl: (lineIndex: number) => number
  _renderChar: (method: string, ctx: CanvasRenderingContext2D, lineIndex: number, charIndex: number, chars: string, left: number, top: number) => void
  _renderChars: (method: string, ctx: CanvasRenderingContext2D, line: string[], left: number, top: number, lineIndex: number) => void
}
const baseTextboxRenderChars = (fabric.Textbox.prototype as unknown as FabricTextInternals)._renderChars

/**
 * 多行「撑满」：fabric 自带的 justify 只扩大**空格**，中文（无空格）不会撑满。
 * - `enlargeSpaces` 按每行的字符间隙均分剩余宽度；
 * - `_renderChars` 再逐字绘制，否则 fabric 会把整行当成一个字符串交给 canvas，
 *   字符盒上的间距根本不会参与绘制（现场截图：撑满后行尾仍留一大截空白）。
 * 只在 textAlign 为 justify 时生效，其它对齐方式保持 fabric 原行为。
 */
/**
 * 单行文本的水平对齐：对象框（模型框）位置与宽度固定，文字在框内按 align 对齐，
 * 超出框的字形照常画在框外（与 LabelShop、打印场景同一口径）。
 * 选框/手柄仍按模型框绘制；getCoords 把溢出字形一起算进交互/对齐/越界包围盒，
 * 这样左对齐的溢出文本从选框左边起、不会像被挤到右边，溢出部分也仍可点选。
 */
class SingleLineFrameText extends fabric.Text {
  /** 模型框宽度（局部文本单位，未乘 scaleX）。 */
  frameWidthLocal = 0
  frameAlign: 'left' | 'center' | 'right' = 'left'
  _getLineLeftOffset(lineIndex: number): number {
    const lineWidth = this.getLineWidth(lineIndex)
    const frameWidth = this.frameWidthLocal > 0 ? this.frameWidthLocal : lineWidth
    const boxWidth = Number(this.width ?? frameWidth)
    const frameLeft = (boxWidth - frameWidth) / 2
    if (this.frameAlign === 'center') return frameLeft + (frameWidth - lineWidth) / 2
    if (this.frameAlign === 'right') return frameLeft + frameWidth - lineWidth
    return frameLeft
  }
  /** 模型框 ∪ 溢出字形的场景包围盒四角（Fabric 命中、对齐与越界提示共用）。 */
  getCoords(): fabric.Point[] {
    const frameWidth = this.frameWidthLocal > 0 ? this.frameWidthLocal : Number(this.width ?? 0)
    const boxWidth = Number(this.width ?? frameWidth)
    const frameLeft = -boxWidth / 2 + (boxWidth - frameWidth) / 2
    let left = frameLeft
    let right = frameLeft + frameWidth
    const textLines = (this as unknown as FabricTextInternals)._textLines
    const lineCount = Math.max(1, textLines?.length ?? 1)
    for (let i = 0; i < lineCount; i += 1) {
      const lineWidth = this.getLineWidth(i)
      const offset = this.frameAlign === 'center'
        ? (frameWidth - lineWidth) / 2
        : this.frameAlign === 'right' ? frameWidth - lineWidth : 0
      left = Math.min(left, frameLeft + offset)
      right = Math.max(right, frameLeft + offset + lineWidth)
    }
    const height = Number(this.height ?? 0)
    const top = -height / 2
    const bottom = height / 2
    const m = this.calcTransformMatrix()
    const point = (x: number, y: number) => new fabric.Point(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
    return [point(left, top), point(right, top), point(right, bottom), point(left, bottom)]
  }
  /** 渲染内容（含溢出字形）的场景包围盒，供越界提示/对齐命令读取。 */
  getContentBounds(): { left: number; top: number; width: number; height: number } {
    const coords = this.getCoords()
    const xs = coords.map((p) => p.x)
    const ys = coords.map((p) => p.y)
    const left = Math.min(...xs)
    const top = Math.min(...ys)
    return { left, top, width: Math.max(1, Math.max(...xs) - left), height: Math.max(1, Math.max(...ys) - top) }
  }
}

class JustifyTextbox extends fabric.Textbox {
  enlargeSpaces(): void {
    const self = this as unknown as FabricTextInternals
    const lines = self._textLines
    const charBounds = self.__charBounds
    if (!lines || !charBounds) return
    const boxWidth = Number(this.width ?? 0)
    if (!(boxWidth > 0)) return
    for (let i = 0; i < lines.length; i += 1) {
      // getLineWidth 会按需测量该行并填充 __charBounds；必须先取宽度再读字符盒。
      const lineWidth = this.getLineWidth(i)
      const line = lines[i]
      const bounds = charBounds[i]
      if (!line || !bounds || line.length < 2) continue
      if (!(lineWidth < boxWidth)) continue
      const gaps = line.length - 1
      const extra = (boxWidth - lineWidth) / gaps
      if (!(extra > 0)) continue
      let shift = 0
      for (let j = 0; j < line.length; j += 1) {
        const bound = bounds[j]
        if (!bound) continue
        bound.left += shift
        if (j < gaps) {
          bound.width += extra
          if (typeof bound.kernedWidth === 'number') bound.kernedWidth += extra
          shift += extra
        }
      }
      const end = bounds[line.length]
      if (end) end.left += shift
    }
  }

  _renderChars(method: string, ctx: CanvasRenderingContext2D, line: string[], left: number, top: number, lineIndex: number): void {
    const self = this as unknown as FabricTextInternals
    const bounds = self.__charBounds?.[lineIndex]
    if (!this.textAlign?.includes('justify') || self.path || (self.direction && self.direction !== 'ltr') || !bounds) {
      baseTextboxRenderChars.call(this, method, ctx, line, left, top, lineIndex)
      return
    }
    // 与 fabric 原实现一致的基线偏移；然后按字符盒的 left 逐字绘制，字符间距才生效。
    top -= self.getHeightOfLineImpl(lineIndex) * self._fontSizeFraction
    ctx.save()
    ctx.textAlign = 'left'
    for (let i = 0; i < line.length; i += 1) {
      const bound = bounds[i]
      if (!bound) continue
      self._renderChar(method, ctx, lineIndex, i, line[i], left + bound.left, top)
    }
    ctx.restore()
  }
}

class SvgFragmentObject extends fabric.Object {
  fragment: string
  private drawOps: FragmentOp[] | null = null
  constructor(fragment: string, options: Partial<fabric.FabricObjectProps>) {
    super(options)
    this.fragment = fragment
  }
  _toSVG(): string[] {
    return ['<g ', 'COMMON_PARTS', '>', this.fragment, '</g>\n']
  }
  /** 画布绘制路径：矢量重放片段，不经过任何位图。 */
  _render(ctx: CanvasRenderingContext2D): void {
    if (this.width <= 0 || this.height <= 0) return
    if (!this.drawOps) this.drawOps = buildFragmentOps(this.fragment)
    ctx.save()
    // fabric 的局部坐标以对象中心为原点，片段自身是从 (0,0) 画到 (width,height)。
    ctx.translate(-this.width / 2, -this.height / 2)
    drawFragmentOps(ctx, this.drawOps)
    ctx.restore()
  }
  /**
   * fabric 默认的 clone 走 classRegistry 按 `type` 找类，认不出自定义类，
   * 会退化成**什么都不画的 FabricObject**——Ctrl+拖拽在条码上就没有影子了。
   * 这里自己实现，保住 fragment。
   */
  clone(propertiesToInclude?: string[]): Promise<this> {
    const options = this.toObject(propertiesToInclude) as Partial<fabric.FabricObjectProps>
    return Promise.resolve(new SvgFragmentObject(this.fragment, options) as unknown as this)
  }
}

export function alignedSymbolLeftMm(o: BarcodeObj, symbolWidthMm: number): number {
  const space = o.w - symbolWidthMm
  if (o.barcodeAlign === 'left') return o.x
  if (o.barcodeAlign === 'right') return o.x + space
  return o.x + space / 2
}

/** Shared barcode fit/align geometry for the raster image and vector fragment paths. */
export function barcodePlacement(
  o: BarcodeObj,
  sc: number,
  naturalWidth: number,
  naturalHeight: number,
  symbolNaturalHeight = naturalHeight,
  _symbol?: { leftPx: number; widthPx: number },
  pixelsPerMm = BARCODE_PIXELS_PER_MM
): { scaleX: number; scaleY: number; left: number; top: number; originY?: 'top' | 'center' } {
  const dw = Math.max(1, o.w * sc)
  const dh = Math.max(1, o.h * sc)
  // 一维码与打印指令保持一致：条高恒定、窄条宽度恒定，数据变长只让条码向右变长。
  // 原来用 Math.min(宽比, 高比)，数据一长就取到宽度那一项，整条被等比压矮 —— 预览和
  // 实际打印（TSPL/ZPL 的 BARCODE 指令只收固定高度与固定窄条宽度）对不上。
  // 二维码必须等比，继续按「装进对象框」处理。
  // 「X 尺寸 = 固定宽度」：宽、高都由对象框锁死，数据变长时横向压缩，整体尺寸不再变。
  // 二维码必须等比，不能拉伸，仍走下面的「装进对象框」。
  const fixedWidth = (o as { barcodeOptions?: { xSizeFixed?: boolean } }).barcodeOptions?.xSizeFixed === true
  if (fixedWidth && !isTwoDimensional(o.symbology)) {
    return { scaleX: dw / naturalWidth, scaleY: dh / naturalHeight, left: o.x * sc, top: (o.y + o.h / 2) * sc }
  }
  // 方形二维码：码区按 1:1 毫米尺度绘制，可能因 X 尺寸取整略大于对象框；
  // 供人识读文字在框外下方溢出（和 1D 条码向右溢出同一口径）。
  if (isSquareMatrixCode(o.symbology, (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions)) {
    // 二维码渲染器已经按打印机整数点生成图片，图内尺寸就是真实毫米尺寸：1:1 落位。
    // 码区可能因 X 尺寸取整略大于对象框（LabelShop 同样照打），此时仍按 barcodeAlign
    // 相对对象框对齐，不再缩回框内。
    const ratio = sc / pixelsPerMm
    const drawnSymbol = symbolNaturalHeight * ratio
    const symbolLeft = alignedSymbolLeftMm(o, drawnSymbol / sc) * sc
    // 图片里的码区是水平居中的：图片左边 = 码区左边 - 图片比码区宽出来的那一半。
    const imageLeft = symbolLeft - (naturalWidth * ratio - drawnSymbol) / 2
    // 码区顶部始终钉在对象框顶部：文字在上方时图片整体上移，让文字溢出到框外上方。
    const above = (o as { barcodeOptions?: { humanPosition?: string } }).barcodeOptions?.humanPosition === 'above'
    const imageTop = above ? o.y * sc - (naturalHeight * ratio - drawnSymbol) : o.y * sc
    return { scaleX: ratio, scaleY: ratio, left: imageLeft, top: imageTop, originY: 'top' }
  }
  const ratio = isTwoDimensional(o.symbology)
    ? Math.min(dw / naturalWidth, dh / naturalHeight)
    : sc / pixelsPerMm
  // LabelShop 条码对象默认「左齐」，未设置时也按对象左边缘起画。
  const barcodeAlign = o.barcodeAlign ?? 'left'
  // EAN/UPC 的图片左右带静区，对象框就是**整条符号（含静区）**的宽度
  // （现场 .lsdx：28.7mm 框 = 11+95+7 模块 × 0.254mm）。因此整张图片对齐对象框，
  // 柱体自然内缩一个左静区；把柱体贴到框左缘会让首位人读文字落到框外，
  // 与 LabelShop 也不一致（现场 `京东面条.lsdx` 差约 2.7mm）。
  const drawnW = naturalWidth * ratio
  const left = barcodeAlign === 'right'
    ? (o.x + o.w) * sc - drawnW
    : barcodeAlign === 'center'
      ? (o.x + o.w / 2) * sc - drawnW / 2
      : o.x * sc
  return { scaleX: ratio, scaleY: ratio, left, top: (o.y + o.h / 2) * sc }
}

/** 逐字符变色：按行写入 fabric 富文本 styles。 */
function applyCharColors(target: fabric.Object, content: string, colors: string[]): void {
  if (!colors.length) return
  const styled = target as unknown as { set: (key: string, value: unknown) => void }
  const styles: Record<number, Record<number, { fill: string }>> = {}
  let index = 0
  content.split('\n').forEach((line, lineIndex) => {
    const row: Record<number, { fill: string }> = {}
    Array.from(line).forEach((_, charIndex) => {
      row[charIndex] = { fill: colors[index % colors.length] }
      index += 1
    })
    styles[lineIndex] = row
  })
  styled.set('styles', styles)
}

/**
 * 单色黑白图片可变颜色：按亮度转成 alpha，再用目标颜色填充。
 * 帮助 color_main.html 限定图片可变颜色仅对单色黑白图有效。
 */
async function tintMonoImage(url: string, color: string): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('图片着色失败'))
    el.src = url
  })
  const width = Math.max(1, image.naturalWidth)
  const height = Math.max(1, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx2d = canvas.getContext('2d')
  if (!ctx2d) return url
  ctx2d.drawImage(image, 0, 0)
  const data = ctx2d.getImageData(0, 0, width, height)
  const rgb = /^#([0-9a-f]{6})$/i.exec(color.trim())
  const [cr, cg, cb] = rgb
    ? [(parseInt(rgb[1], 16) >> 16) & 255, (parseInt(rgb[1], 16) >> 8) & 255, parseInt(rgb[1], 16) & 255]
    : [0, 0, 0]
  for (let i = 0; i < data.data.length; i += 4) {
    const lum = (data.data[i] * 299 + data.data[i + 1] * 587 + data.data[i + 2] * 114) / 1000
    data.data[i] = cr
    data.data[i + 1] = cg
    data.data[i + 2] = cb
    data.data[i + 3] = Math.round((255 - lum) * (data.data[i + 3] / 255))
  }
  ctx2d.putImageData(data, 0, 0)
  return canvas.toDataURL('image/png')
}

/** 条码按区块/渐变变色：以透明底条码位图为蒙版，逐区块着色。 */
async function tintBarcodeBlocks(url: string, colors: string[], rows: number, cols: number): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('条码着色失败'))
    el.src = url
  })
  const width = Math.max(1, image.naturalWidth)
  const height = Math.max(1, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const out = canvas.getContext('2d')
  if (!out) return url
  const region = document.createElement('canvas')
  region.width = width
  region.height = height
  const rc = region.getContext('2d')
  if (!rc) return url
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const color = colors[r * cols + c]
      if (!color) continue
      const x0 = Math.round((width * c) / cols)
      const y0 = Math.round((height * r) / rows)
      const x1 = Math.round((width * (c + 1)) / cols)
      const y1 = Math.round((height * (r + 1)) / rows)
      rc.clearRect(0, 0, width, height)
      rc.globalCompositeOperation = 'source-over'
      rc.drawImage(image, 0, 0)
      rc.globalCompositeOperation = 'source-in'
      rc.fillStyle = color
      rc.fillRect(0, 0, width, height)
      rc.globalCompositeOperation = 'source-over'
      out.drawImage(region, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
    }
  }
  return canvas.toDataURL('image/png')
}

export async function resolveImageSource(o: ImageObj, ctx?: DataCtx, resolveImage?: (path: string) => Promise<string>): Promise<string> {
  if (!o.imgType || o.imgType === 'embed') return o.src
  let path = o.linkPath ?? ''
  if (o.imgType === 'directory') {
    const result = await window.maxlabel.listDirectoryImages(path)
    if (!result.ok) throw new Error(result.message || '无法读取图片目录')
    path = directoryImageAt(result.paths, ctx?.labelIndex ?? 1)
    if (!path) throw new Error('目录中没有支持的图片：' + o.linkPath)
  }
  if (o.imgType === 'datasource') {
    const name = o.source ? resolveObjectText({ ...o, source: o.source }, ctx) : ''
    if (!name) return ''
    path = resolveImageDataSourcePath(path, name)
  }
  if (!path) return ''
  if (resolveImage) return resolveImage(path)
  const r = await window.maxlabel.readImage(path)
  if (!r.ok || !r.dataUrl) throw new Error('无法读取图片：' + path)
  return r.dataUrl
}

/** 编辑时链接图片丢失：画「对象框 + ×」占位（帮助 label_object_page_picture.html）。
 *  用 SVG 图片而不是 fabric.Group，避免 fabric 7 组重排把占位框画到错误位置。
 *  标记 `dataImagePlaceholder`，让 syncFromFabric 不把占位图当成真实图片去换算缩放百分比。 */
function imageMissingPlaceholder(o: ImageObj, sc: number, common: Record<string, unknown>): Promise<fabric.Object> {
  // 画布对象宽高保留对象框的精确毫米值（不能取整成整数像素）：纯移动回写时会
  // 用渲染框反推模型框，取整会让缺图对象每拖动一次就缩 0.1mm。
  const width = Math.max(1, o.w * sc)
  const height = Math.max(1, o.h * sc)
  const svgWidth = Math.max(1, Math.round(width))
  const svgHeight = Math.max(1, Math.round(height))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}"><rect x="0.5" y="0.5" width="${Math.max(0, svgWidth - 1)}" height="${Math.max(0, svgHeight - 1)}" fill="none" stroke="#9AA0A6"/><path d="M0.5 0.5 L${svgWidth - 0.5} ${svgHeight - 0.5} M${svgWidth - 0.5} 0.5 L0.5 ${svgHeight - 0.5}" fill="none" stroke="#9AA0A6"/></svg>`
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  return fabric.Image.fromURL(url).then((image) => {
    image.set({ ...common, width, height, scaleX: 1, scaleY: 1 })
    ;(image as { dataImagePlaceholder?: boolean }).dataImagePlaceholder = true
    image.setCoords()
    return image as fabric.Object
  })
}

/** 帮助 label_object_page_picture.html「打印时未找到图片该如何进行处理 = 占位框」。
 *  用单个虚线 Rect 表示（不用 fabric.Group，避免 fabric 7 组重排把占位框画到错误位置）。 */
function imagePlaceholder(o: ImageObj, sc: number, common: Record<string, unknown>): fabric.Object {
  const frame = new fabric.Rect({
    left: o.x * sc,
    top: o.y * sc,
    originX: 'left',
    originY: 'top',
    width: Math.max(1, o.w * sc),
    height: Math.max(1, o.h * sc),
    fill: 'transparent',
    stroke: '#9AA0A6',
    strokeWidth: 1,
    strokeDashArray: [4, 3],
    ...common
  })
  frame.setCoords()
  return frame as fabric.Object
}

/** Keep invalid barcodes visible in the editor so a bad payload never silently removes the object. */
function barcodeErrorPlaceholder(o: BarcodeObj, sc: number, common: Record<string, unknown>): Promise<fabric.Object> {
  const width = Math.max(1, Math.round(o.w * sc))
  const height = Math.max(1, Math.round(o.h * sc))
  const fontSize = Math.max(8, Math.min(14, Math.round(height * 0.32)))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect x="0.5" y="0.5" width="${Math.max(0, width - 1)}" height="${Math.max(0, height - 1)}" fill="#FFF7E8" stroke="#D97706" stroke-dasharray="5 3"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="${fontSize}" fill="#8A4B08">条码数据无效</text></svg>`
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  return fabric.Image.fromURL(url).then((image) => {
    image.set({ ...common, width, height, scaleX: 1, scaleY: 1 })
    image.setCoords()
    return image as fabric.Object
  })
}

/**
 * fabric 的旋转以对象 origin（这里统一是左上角）为支点；模型约定的是绕对象框中心旋转。
 * 不补偿时，旋转 90°/270° 的矩形、表格会以左上角为轴甩出去（现场「表格左旋后位置夸张偏移」）。
 * 只对「画布框 = 模型框」的对象补偿；文字/条码的渲染框与模型框不同，保持原有对齐语义。
 */
function rotateAroundModelCenter(o: LabelObject, object: fabric.Object, sc: number): void {
  const angle = Number(o.rotation ?? 0)
  if (!angle) return
  // 组的 x/y 本身就是中心且渲染用 origin=center，无需补偿。
  if (o.type === 'group') return
  const radians = (angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const centerX = (o.x + o.w / 2) * sc
  const centerY = (o.y + o.h / 2) * sc
  // 补偿量必须从对象**实际 origin**量到模型框中心（条码 originY 可能是 center，
  // 文字/条码的渲染框也不等于模型框），不能用渲染宽高的一半。
  const dx = centerX - Number(object.left ?? 0)
  const dy = centerY - Number(object.top ?? 0)
  object.set({
    left: centerX - (cos * dx - sin * dy),
    top: centerY - (sin * dx + cos * dy)
  })
  object.setCoords()
}

export async function makeObject(o: LabelObject, sc: number, options: ObjectRenderOptions = {}): Promise<fabric.Object | null> {
  const object = await makeObjectInner(o, sc, options)
  if (object) {
    // 记下「按模型框尺寸创建时」的缩放比：条码/文字的画布对象框是渲染内容尺寸
    // （≠ 模型框），拖动回写时用它判断用户是否真的改过尺寸（见 syncFromFabric.ts）。
    ;(object as { dataBoxScaleX?: number }).dataBoxScaleX = Number(object.scaleX ?? 1)
    ;(object as { dataBoxScaleY?: number }).dataBoxScaleY = Number(object.scaleY ?? 1)
    // 多行 Textbox 横向拉手柄时 fabric 改的是 width（不是 scaleX），纯移动判断也要看宽高。
    ;(object as { dataBoxWidth?: number }).dataBoxWidth = Number(object.width ?? 0)
    ;(object as { dataBoxHeight?: number }).dataBoxHeight = Number(object.height ?? 0)
    rotateAroundModelCenter(o, object, sc)
    // 纯移动回写用：记录创建时的模型坐标与 fabric 落点，避免二维码/条码因渲染框
    // 与模型框不一致而在每次保存/重开时重新推算中心、产生累积漂移。
    ;(object as { dataModelX?: number }).dataModelX = o.x
    ;(object as { dataModelY?: number }).dataModelY = o.y
    ;(object as { dataBaseLeft?: number }).dataBaseLeft = Number(object.left ?? 0)
    ;(object as { dataBaseTop?: number }).dataBaseTop = Number(object.top ?? 0)
    // 场景中心：多选时对象在 ActiveSelection 里，left/top 会变成组内局部坐标，
    // 只有 getCenterPoint() 始终是画布坐标，纯移动回写用它算位移才不会被整组带偏。
    const center = object.getCenterPoint()
    ;(object as { dataBaseCenterX?: number }).dataBaseCenterX = center.x
    ;(object as { dataBaseCenterY?: number }).dataBaseCenterY = center.y
    ;(object as { dataBaseAngle?: number }).dataBaseAngle = Number(object.angle ?? 0)
  }
  return object
}

/**
 * 「背景透明」时给普通图片抠背景：四角是同一不透明颜色（扫描件/白底图）时，
 * 从边缘洪水填充与该色接近的连通区域并置为透明。
 * 已经带 alpha 的 PNG、四角颜色不一致的照片保持原样，避免误伤。
 */
function keyOutUniformImageBackground(img: fabric.FabricImage, tolerance = 30): fabric.FabricImage | null {
  const el = img.getElement()
  const w = Math.max(1, Math.round(Number(img.width) || 0))
  const h = Math.max(1, Math.round(Number(img.height) || 0))
  if (!el || !w || !h) return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  try {
    ctx.drawImage(el as CanvasImageSource, 0, 0, w, h)
  } catch {
    return null
  }
  let data: ImageData
  try {
    // 链接到本地文件的图片可能污染画布，读不到像素就放弃抠图。
    data = ctx.getImageData(0, 0, w, h)
  } catch {
    return null
  }
  const px = data.data
  const cornerOffsets = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + (w - 1)) * 4]
  const key = [px[0], px[1], px[2]]
  for (const offset of cornerOffsets) {
    if (px[offset + 3] < 250) return null
    if (Math.hypot(px[offset] - key[0], px[offset + 1] - key[1], px[offset + 2] - key[2]) > tolerance) return null
  }
  const matchesBackground = (index: number): boolean => {
    const offset = index * 4
    return px[offset + 3] >= 250 && Math.hypot(px[offset] - key[0], px[offset + 1] - key[1], px[offset + 2] - key[2]) <= tolerance
  }
  const removed = new Uint8Array(w * h)
  const queue: number[] = []
  const seed = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const index = y * w + x
    if (removed[index] === 1 || !matchesBackground(index)) return
    removed[index] = 1
    queue.push(index)
  }
  for (let x = 0; x < w; x += 1) { seed(x, 0); seed(x, h - 1) }
  for (let y = 0; y < h; y += 1) { seed(0, y); seed(w - 1, y) }
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head]
    const x = index % w
    const y = (index - x) / w
    seed(x - 1, y)
    seed(x + 1, y)
    seed(x, y - 1)
    seed(x, y + 1)
  }
  if (!queue.length) return null
  for (const index of queue) px[index * 4 + 3] = 0
  ctx.putImageData(data, 0, 0)
  return new fabric.FabricImage(canvas, {})
}

async function makeObjectInner(o: LabelObject, sc: number, options: ObjectRenderOptions = {}): Promise<fabric.Object | null> {  if (o.visible === false || (options.output && o.type === 'rfid')) return null
  const ctx = options.ctx
  const locked = (o as { locked?: boolean }).locked === true
  // Fabric left/top are the stroke's outer edge, unlike GDI's centreline.
  const edge = o.id === PRINT_BORDER_ID && (o.type === 'rect' || o.type === 'ellipse') ? o.strokeWidth / 2 : 0
  const common = {
    left: (o.x - edge) * sc,
    top: (o.y - edge) * sc,
    angle: o.rotation,
    originX: 'left' as const,
    originY: 'top' as const,
    // 锁定只禁止移动/缩放/旋转，仍可点击选中（方便查看属性或解锁）。
    evented: true,
    hasControls: !locked,
    lockMovementX: locked,
    lockMovementY: locked,
    lockScalingX: locked,
    lockScalingY: locked,
    lockRotation: locked,
    flipX: (o as { flipX?: boolean }).flipX === true,
    flipY: (o as { flipY?: boolean }).flipY === true,
  }
  switch (o.type) {
    case 'text': {
      const rawTextContent = resolveObjectText(o, ctx)
      const textContent = isSingleLineText(o) ? singleLineTextValue(rawTextContent) : rawTextContent
      // 打印机内建字库没有真实字形：按「打印机字体 → 模拟显示字体」映射显示，
      // 点阵字库再按格高/16 放大（打印时字库有最小尺寸，编辑器要显示同样的量级）。
      // withPrinterDisplayFont 已经同时替换字体与点阵字库的显示字号（与打印整数倍率一致）。
      const displayTextObject = withPrinterDisplayFont(o, options.printer)
      const simulator = o.printerFont ? printerFontSimulation(o.printerFont) : null
      const textObject = displayTextObject
      const simulatorScaleX = simulator ? (simulator.widthDots / simulator.heightDots) / 0.6 : 1
      // 模型字间距是毫米；fabric 的 charSpacing 是千分之一 em。
      const charSpacing = charSpacingPermille(o.charSpacing, textObject.fontSize)
      // 竖排：逐字符换行后再交给 fabric；颜色计划仍按**原文本**算，索引不变
      const displayText = o.vertical ? verticalText(textContent) : textContent
      // 逐字符变色：文字对象使用 fabric 富文本 styles 着色（帮助 color_main.html）
      const colorPlan = resolveColorChangePlan(o, ctx, o.color, options.colorTable, textContent)
      const charColors = !o.reverse && colorPlan.kind === 'chars' ? colorPlan.colors : null
      const align = (o.align as string) || 'left'
      const vAlign = ((o as { verticalAlign?: string }).verticalAlign) || 'top'
      const usesTextbox = !o.vertical && (o.textType === 'multi' || o.lineWidth !== undefined)
      // 单行文本（含内容里带换行的情况）：对象框宽度 = 模型框宽度，文字在框内对齐。
      // 多行 Textbox 的框宽本来就是行宽度，交给 fabric 自己折行/对齐。
      const singleLineFrame = !usesTextbox && !o.vertical
      // 单行「撑满」：「两端」用字间距撑满框宽，一侧停靠时按位置摆放、超宽才压缩。
      const singleLineJustify = o.align === 'justify' && singleLineFrame
      // 编辑器里单行非撑满：对象框按模型框居中固定，文字在模型框内对齐；
      // 输出（打印位图）保持原来的内容框 + 对齐锚点，与 GDI/指令打印逐像素一致。
      const frameAlignedSingle = singleLineFrame && !singleLineJustify && !options.output
      const textDock = (o.textDock ?? 'both') as 'both' | 'left' | 'right' | 'center'
      /** 单行非撑满：对象框（蓝框）就是模型框，文字在模型框内按 align 对齐，溢出部分画在框外。
       *  不能把对象框按内容宽度对称扩宽：左对齐文字仍从模型框左边起，选框向左扩会让文字
       *  看起来像跑到右边（现场「单行文本选择左对齐，却出现在右边」）。 */
      const applySingleLineFrame = (target: fabric.Text) => {
        const scaleX = Math.max(0.01, Math.abs(Number(target.scaleX ?? 1)))
        const frameWidthPx = Math.max(1, o.w * sc)
        if (target instanceof SingleLineFrameText) {
          target.frameWidthLocal = frameWidthPx / scaleX
          target.frameAlign = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left'
        }
        target.set({
          width: frameWidthPx / scaleX,
          left: (o.x + o.w / 2) * sc - frameWidthPx / 2,
          // 溢出字形画在对象框外，对象缓存画布只按框大小开，会把溢出部分裁掉。
          objectCaching: false
        })
        target.setCoords()
      }
      // 编辑画布按 GDI 小字的折行与行距排版，屏幕字形仍由浏览器绘制。
      // 屏幕上字保持平滑，位置、折行、字宽与打印逐行一致；字形由浏览器渲染（比打印的
      // 1-bit 点阵更顺滑，但同一字体、同一字号）。
      if (options.nativeText && nativeTextAppliesSmall(textObject, displayText)) {
        const dpi = options.nativeTextDpi && options.nativeTextDpi > 0 ? options.nativeTextDpi : 203
        const layout = await layoutTextForEditor(textObject, displayText, dpi)
        if (layout) {
          const mmPerPx = 25.4 / dpi
          const frameSingle = frameAlignedSingle
          const alignForDraw = frameSingle ? 'left' : align
          const originX = alignForDraw === 'center' ? 'center' as const : alignForDraw === 'right' ? 'right' as const : 'left' as const
          const originY = vAlign === 'middle' ? 'center' as const : vAlign === 'bottom' ? 'bottom' as const : 'top' as const
          const left = alignForDraw === 'center' ? (o.x + o.w / 2) * sc : alignForDraw === 'right' ? (o.x + o.w) * sc : o.x * sc
          const top = vAlign === 'middle' ? (o.y + o.h / 2) * sc : vAlign === 'bottom' ? (o.y + o.h) * sc : o.y * sc
          const NativeTextCtor = frameSingle ? SingleLineFrameText : fabric.Text
          const matched = new NativeTextCtor(layout.lines.join('\n'), {
            ...common,
            left,
            top,
            originX,
            originY,
            editable: false,
            // GDI 的 ppem 就是字身像素：换算回毫米再乘画布 px/mm，字宽与打印一致。
            fontSize: layout.ppem * mmPerPx * sc,
            fontFamily: layout.fontFace || gdiFontFamily(textObject.fontFamily, displayText),
            fontWeight: o.bold ? 'bold' : 'normal',
            fontStyle: o.italic ? 'italic' : 'normal',
            underline: o.underline ?? false,
            linethrough: o.strikeout ?? false,
            lineHeight: layout.spacingPx / Math.max(1, layout.ppem),
            _fontSizeMult: FABRIC_TEXT_FONT_SIZE_MULT,
            charSpacing,
            scaleX: (o.fontWidthScale ?? 1) * simulatorScaleX,
            fill: colorPlan.colors[0],
            textAlign: (alignForDraw === 'justify' ? 'left' : alignForDraw) as 'left' | 'center' | 'right',
            backgroundColor: ''
          })
          if (frameSingle) applySingleLineFrame(matched)
          matched.setCoords()
          return matched
        }
      }
      if (o.arc || o.textType === 'circle') {
        const chars = Array.from(textContent)
        if (!chars.length) return null
        const items = chars.map((char, i) => new fabric.Text(char, {
          left: 0, top: 0,
          originX: 'center', originY: 'center', angle: 0,
          fontSize: textObject.fontSize * sc, fontFamily: textObject.fontFamily, fontWeight: o.bold ? 'bold' : 'normal',
          fontStyle: o.italic ? 'italic' : 'normal', underline: o.underline, linethrough: o.strikeout,
          scaleX: (o.fontWidthScale ?? 1) * simulatorScaleX, charSpacing,
          fill: o.reverse ? '#ffffff' : (charColors?.[i] ?? colorPlan.colors[0]),
          backgroundColor: o.reverse ? '#000000' : (o.backgroundTransparent ? '' : (o.backgroundColor ?? ''))
        }))
        const widthsPx = items.map((item) => Math.max(0, Number(item.width ?? 0) * Math.abs(Number(item.scaleX ?? 1))))
        const layout = layoutArcText({
          widthsPx,
          heightPx: textObject.fontSize * sc,
          gapPx: Math.max(0, o.charSpacing ?? 0) * sc,
          extentDeg: o.arcExtent,
          angleDeg: o.arcAngle ?? 0,
          radiusPx: o.arcRadius && o.arcRadius > 0 ? o.arcRadius * sc : undefined,
          direction: o.arcDir
        })
        items.forEach((item, index) => {
          const placement = layout.placements[index]
          item.set({
            left: placement.xPx,
            top: placement.yPx,
            angle: placement.angleDeg + 90 + (o.arcTextDir === 'in' ? 180 : 0)
          })
        })
        // 圆心放在对象框中心；fabric 7 组构造会按子对象重新归一化坐标，构造后还原落位。
        const group = new fabric.Group(items, {
          ...common,
          left: (o.x + o.w / 2) * sc,
          top: (o.y + o.h / 2) * sc,
          originX: 'center',
          originY: 'center'
        })
        items.forEach((item, index) => {
          const placement = layout.placements[index]
          item.set({ left: placement.xPx, top: placement.yPx })
          item.setCoords()
        })
        group.setCoords()
        return group
      }
      const positionAlign = singleLineJustify || frameAlignedSingle ? 'left' : align
      const originX = positionAlign === 'center' ? 'center' as const : positionAlign === 'right' ? 'right' as const : 'left' as const
      const originY = singleLineJustify ? 'top' as const : vAlign === 'middle' ? 'center' as const : vAlign === 'bottom' ? 'bottom' as const : 'top' as const
      const left = positionAlign === 'center' ? (o.x + o.w / 2) * sc : positionAlign === 'right' ? (o.x + o.w) * sc : o.x * sc
      const top = singleLineJustify ? o.y * sc : vAlign === 'middle' ? (o.y + o.h / 2) * sc : vAlign === 'bottom' ? (o.y + o.h) * sc : o.y * sc
      const textOptions = {
        ...common,
        left,
        top,
        originX,
        originY,
        // 关掉 fabric 自带的就地编辑：多行文本是 Textbox（继承 IText），双击会进编辑态；
        // 复刻版的写法是双击一律打开「对象属性」，与单行文本保持一致。
        editable: false,
        fontSize: textObject.fontSize * sc,
        fontFamily: textObject.fontFamily,
        fontWeight: o.bold ? 'bold' : 'normal',
        fontStyle: o.italic ? 'italic' : 'normal',
        underline: o.underline ?? false,
        linethrough: (o as { strikeout?: boolean }).strikeout ?? false,
        scaleX: (o.fontWidthScale ?? 1) * simulatorScaleX,
        charSpacing,
        fill: o.reverse ? '#ffffff' : colorPlan.colors[0],
        textAlign: frameAlignedSingle
          ? 'left' as const
          : singleLineJustify
            ? (textDock === 'both' ? 'left' as const : textDock)
            : o.align === 'justify' && o.textDock && o.textDock !== 'both' ? o.textDock : o.align,
        lineHeight: o.lineSpacingMm !== undefined
          ? lineHeightFactorForText(textObject.fontFamily, textObject.fontSize, o.lineSpacingMm, o.bold === true, o.italic === true)
          : (o.lineSpacing ?? (o.vertical ? 1 : 1.16)),
        _fontSizeMult: FABRIC_TEXT_FONT_SIZE_MULT,
        backgroundColor: o.reverse ? '#000000' : (o.backgroundTransparent ? '' : (o.backgroundColor ?? ''))
      }
      let frameBoxWidth: number | null = null
      if (singleLineFrame) {
        // fabric.Text 的自然宽度（未乘 scaleX，已含现有字间距）。撑满时先量一次再决定
        // 压缩字宽还是补字间距；其它对齐方式不缩放，框宽取「对象框宽度 / 内容宽度」较大者。
        const frameWidthPx = Math.max(1, o.w * sc)
        if (singleLineJustify && displayText.trim()) {
          const probe = new fabric.Text(displayText, textOptions as never)
          const fitted = fitSingleLineJustify({
            naturalWidthPx: probe.width,
            frameWidthPx,
            scaleX: textOptions.scaleX,
            charSpacingPermille: charSpacing,
            fontSizePx: textObject.fontSize * sc,
            charCount: Array.from(displayText).length,
            dock: textDock
          })
          textOptions.scaleX = fitted.scaleX
          textOptions.charSpacing = fitted.charSpacingPermille
        }
        // 撑满：框宽就是模型框；编辑器里蓝框不变，打印位图与预览同口径。
        if (singleLineJustify) frameBoxWidth = frameWidthPx
      }
      // 竖排每行就是一列：必须用不折行的 Text，否则框宽会把转置后的行再折一次，
      // 列就散了（现场看到的"首字顶头、列错位"）
      // 折行宽度要用**压缩后**的视觉宽度：fabric 按未缩放字号排版、最后才乘 scaleX
      // （= fontWidthScale）压窄，所以传给 Textbox 的 width 得先除回 fontWidthScale；
      // 否则压扁过的多行文字会在框宽的一半处提前折行，多出的行压到下层对象上
      // （.lsdx「水性快干环氧」现场：英文行被折成三行压住「净含量」「MFG」）。
      const wrapWidthScale = Math.max(0.01, o.fontWidthScale ?? 1)
      // 多行「撑满」用自定义 Textbox：中文没有空格，fabric 自带 justify 撑不满框宽。
      const TextCtor = o.align === 'justify' ? JustifyTextbox : fabric.Textbox
      const t = !o.vertical && (o.textType === 'multi' || o.lineWidth !== undefined)
        ? new TextCtor(displayText, {
            ...textOptions,
            width: ((o.lineWidth ?? o.w) / wrapWidthScale) * sc,
            minWidth: 1,
            // 中文没有空格，fabric 默认的按词折行会把整行当成长单词而放弃折行。
            splitByGrapheme: wrapsByGrapheme(displayText)
          } as never)
        : frameAlignedSingle
          ? new SingleLineFrameText(displayText, textOptions as never)
          : new fabric.Text(displayText, textOptions as never)
      if (frameAlignedSingle) {
        applySingleLineFrame(t as fabric.Text)
      } else if (frameBoxWidth !== null) {
        // 单行撑满/fabric.Text 默认按内容宽度算框：把框宽撑到对象框宽度，
        // 蓝框保持对象框大小，高度保持文字内容高度（不在底部留白）。
        const scaleX = Math.max(0.01, Math.abs(t.scaleX ?? 1))
        const contentWidthPx = (t.width ?? 0) * scaleX
        const boxWidthPx = Math.max(frameBoxWidth, contentWidthPx)
        t.set({ width: boxWidthPx / scaleX })
        t.setCoords()
      }
      if (charColors) applyCharColors(t, displayText, charColors)
      return Promise.resolve(t)
    }
    case 'rect': {
      const shape = o.shape ?? 'rect'
      const fill = o.fillEnabled === false ? 'transparent' : resolveObjectColor(o, ctx, o.fill, options.colorTable)
      if (shape === 'ellipse') {
        return Promise.resolve(new fabric.Ellipse({ ...common, width: o.w * sc, height: o.h * sc, rx: (o.w * sc) / 2, ry: (o.h * sc) / 2, fill, stroke: o.stroke, strokeWidth: o.strokeWidth * sc }))
      }
      if (shape === 'rect' || shape === 'roundRect') {
        const radius = shape === 'roundRect'
          ? Math.min(Math.max(0, o.cornerRadius ?? 0), Math.min(o.w, o.h) / 2) * sc
          : 0
        return Promise.resolve(new fabric.Rect({ ...common, width: o.w * sc, height: o.h * sc, rx: radius, ry: radius, fill, stroke: o.stroke, strokeWidth: o.strokeWidth * sc }))
      }
      // 图形库里的其它形状：统一用路径绘制（画布、拖拽预览、打印位图同一份几何）。
      return Promise.resolve(new fabric.Path(shapePath(shape, o.w * sc, o.h * sc, (o.cornerRadius ?? 0) * sc), {
        ...common,
        fill: shapeIsOpen(shape) ? 'transparent' : fill,
        stroke: o.stroke,
        strokeWidth: o.strokeWidth * sc,
        strokeLineJoin: 'round'
      }))
    }
    case 'ellipse': {
      return Promise.resolve(
        new fabric.Ellipse({
          ...common,
          width: o.w * sc,
          height: o.h * sc,
          rx: (o.w * sc) / 2,
          ry: (o.h * sc) / 2,
          fill: o.fillEnabled === false ? 'transparent' : resolveObjectColor(o, ctx, o.fill, options.colorTable),
          stroke: o.stroke,
          strokeWidth: o.strokeWidth * sc
        })
      )
    }
    case 'table': {
      const colXs = tableColXs(o).map((v) => v * sc)
      const rowYs = tableRowYs(o).map((v) => v * sc)
      const w = o.w * sc
      const h = o.h * sc
      // 整张表格用一条 Path 绘制：fabric 7 的 Group 会按「组中心」重新布局子元素，
      // 实测会把组包围盒撑到内容的 1.5 倍并把表格画到错误位置（旧版画到画布原点）。
      // 单条 Path 的局部坐标从 (0,0) 起，配合 left/top + originX/originY=left/top
      // 即可与模型 x/y/w/h 严格对齐，选中框也正好是表格大小。
      const segments: string[] = [`M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`]
      for (let i = 1; i < o.cols; i++) {
        for (let j = 0; j < o.rows; j++) {
          if (tableSegmentHidden(o, j, i, 'v')) continue
          segments.push(`M ${colXs[i]} ${rowYs[j]} L ${colXs[i]} ${rowYs[j + 1]}`)
        }
      }
      for (let j = 1; j < o.rows; j++) {
        for (let i = 0; i < o.cols; i++) {
          if (tableSegmentHidden(o, j, i, 'h')) continue
          segments.push(`M ${colXs[i]} ${rowYs[j]} L ${colXs[i + 1]} ${rowYs[j]}`)
        }
      }
      return Promise.resolve(
        new fabric.Path(segments.join(' '), {
          ...common,
          fill: 'transparent',
          stroke: o.borderColor,
          strokeWidth: o.borderWidth * sc,
          strokeLineCap: 'butt',
          strokeLineJoin: 'miter'
        })
      )
    }
    case 'line': {
      const dash = lineDashPatternMm(o.dash)
      return Promise.resolve(
        new fabric.Line(
          [o.x * sc, o.y * sc, (o.x + o.w) * sc, (o.y + o.h) * sc],
          {
            ...common,
            stroke: resolveObjectColor(o, ctx, o.stroke, options.colorTable),
            strokeWidth: o.strokeWidth * sc,
            ...(dash ? { strokeDashArray: dash.map((value) => value * sc) } : {})
          }
        )
      )
    }
    case 'rfid': {
      // RFID 不打印可见内容：虚线占位框 + 说明文字
      const frame = new fabric.Rect({
        left: 0,
        top: 0,
        width: o.w * sc,
        height: o.h * sc,
        fill: 'rgba(91,143,249,0.06)',
        stroke: '#5B8FF9',
        strokeWidth: 1,
        strokeDashArray: [5, 4],
        selectable: false,
        evented: false
      })
      const label = new fabric.Text(`RFID ${o.bank}\n${resolveObjectText(o, ctx)}`, {
        left: 2 * sc,
        top: 2 * sc,
        fontSize: Math.max(8, (o.h * sc) / 4),
        fill: '#5B8FF9',
        selectable: false,
        evented: false
      })
      return Promise.resolve(new fabric.Group([frame, label], { ...common }))
    }
    case 'barcode': {
      const barcodeContent = await hanxinValue(o, resolveObjectText(o, ctx))
      // 数据为空时 bwip-js 直接抛「bar code text not specified」，整条重建链会记一条
      // 对象渲染失败、条码从画布上消失。这里当「没内容就不画」处理，别让它炸。
      if (!barcodeContent || !barcodeContent.trim()) return null
      const barcodePlan = resolveColorChangePlan(o, ctx, (o as { color?: string }).color ?? '#000000', options.colorTable, barcodeContent)
      const blocks = barcodePlan.kind === 'block' || barcodePlan.kind === 'gradient'
      // 供人识读字符用打印机字库时，预览同样换成映射后的模拟显示字体，
      // 点阵字库按格高放大（与文本对象、字体页示例同一口径）。
      const displayBarcode = withPrinterDisplayFont({ ...o, fontSize: o.fontSize ?? 2.8 }, options.printer)
      const renderOptions = {
        humanTextStyle: displayBarcode,
        barcodeOptions: (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions,
        moduleWidthMm: (o as { moduleWidthMm?: number }).moduleWidthMm,
        wideRatio: (o as { wideRatio?: number }).wideRatio,
        reductionMm: (o as { reductionMm?: number }).reductionMm,
        showText: (o as { showText?: boolean }).showText,
        color: blocks ? undefined : barcodePlan.colors[0],
        backgroundTransparent: blocks ? true : (o as { backgroundTransparent?: boolean }).backgroundTransparent,
        widthMm: o.w,
        barcodeAlign: (o as { barcodeAlign?: 'left' | 'center' | 'right' }).barcodeAlign,
        barcodeStretch: (o as { barcodeStretch?: boolean }).barcodeStretch === true,
        // 按当前打印机 DPI 取整一维码宽度/二维码模组，画布与打印/预览同一口径。
        renderDpi: options.nativeTextDpi ?? options.barcodePrintDpi
      }
      const vectorMode = options.vectorBarcodes
      // 缩减量（BWR）只有位图通路能按黑条收窄；编辑器矢量预览必须退回位图。
      const hasReduction = ((o as { reductionMm?: number }).reductionMm ?? 0) > 0
      const pdf417Truncated = o.symbology === 'pdf417' && (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions?.truncated === true
      const barcodeRenderDpi = renderOptions.renderDpi && renderOptions.renderDpi > 0 ? renderOptions.renderDpi : 203
      // 方形矩阵码（QR / 微型 QR / 汉信码 / Data Matrix 方形版本）的码区必须按
      // 「模组数 × X 尺寸」的打印机整数点绘制；矢量片段只能按对象框画，会让
      // X 尺寸失去作用，所以这类码制强制走位图通路（与打印同一套几何）。
      const matrixGridCode = isSquareMatrixCode(o.symbology, (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions)
      // ITF14 的保护框/保护条由位图通路按真机模式与粗细叠加；矢量片段不画。
      const itf14Bearer = o.symbology === 'itf14' && itf14BearerModeOf(
        (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions
      ) !== 'none'
      if (options.barcodePrintDpi && matrixGridCode) {
        const dpm = options.barcodePrintDpi / 25.4
        const result = await renderBarcodeCanvasAtDpi({ ...o, color: blocks ? '#000000' : barcodePlan.colors[0] },
          barcodeContent, options.barcodePrintDpi, options.onPrintQualityWarning)
        const img = blocks
          ? await fabric.Image.fromURL(await tintBarcodeBlocks(result.canvas.toDataURL(), barcodePlan.colors, barcodePlan.rows, barcodePlan.cols))
          : new fabric.FabricImage(result.canvas)
        const scale = sc / dpm
        img.set({
          ...common,
          left: (Math.round(alignedSymbolLeftMm(o, result.symbolWidthPx / dpm) * dpm) - result.symbolLeftPx) * scale,
          top: (Math.round(o.y * dpm) - result.symbolTopPx) * scale,
          originX: 'left',
          originY: 'top',
          scaleX: scale,
          scaleY: scale,
          imageSmoothing: false,
          objectCaching: false
        })
        img.setCoords()
        return img
      }
      /** 反白（白码黑底）必须走位图：矢量片段目前只画黑色条/模块。 */
      const inverse = (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions?.inverse === true
      // 块/渐变着色必须逐像素改色，矢量画不出来：SVG 页面直接报错让上层回退，
      // 画布模式悄悄退回下面的位图分支，不能让条码在编辑器里凭空消失。
      if (vectorMode === 'svg' && (blocks || inverse)) throw new VectorUnsupportedError('条码块/渐变着色或反白需要位图回退')
      // 二维码中心图标是画在码图上的像素内容，矢量片段表达不了 → 退回位图（SVG 页会以 <image> 内嵌）。
      const hasQrIcon = barcodeHasQrIcon(o.symbology, (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions)
      // EAN/UPC 的标准 HRI（首位在静区、分组、保护条）在矢量片段里没有对应布局，
      // 强制走位图通路，保证编辑器与打印一致。
      const eanStandard = (o.symbology === 'ean13' || o.symbology === 'ean8' || o.symbology === 'upca' || o.symbology === 'upce') &&
        (o as { showText?: boolean }).showText === true &&
        (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions?.humanPosition !== 'above'
      // 矩阵码必须走与打印同一套点阵几何（X 尺寸 × 模组数），矢量片段只能按对象框画，
      // 会让编辑器重新变回「框有多大码区就多大」。其余码制继续用矢量。
      if (vectorMode && !matrixGridCode && !blocks && !inverse && !hasQrIcon && !eanStandard && !hasReduction && !itf14Bearer && !pdf417Truncated) {
        return barcodeToSvgFragment(o.symbology, barcodeContent, o.h, renderOptions).then((fragment) => {
          const placement = barcodePlacement(o, sc, fragment.width, fragment.height, fragment.symbolHeight ?? fragment.height)
          // 矢量片段**不能**用 originY='top'：SVG 模式不带 width/height，fabric 会按 0 计算
          // 原点位移，整块图形会跑位（二维码直接消失、DM 偏上）。改回 center 并把 top 补半高。
          // 只有 SVG 模式的对象没有宽高，fabric 不会补半高，片段会从“框中心”往下画
          // → 驱动打印的一维码/PDF417/DataMatrix 偏下半个码高。画布模式有宽高，
          // 必须保持原来的 center 落位，否则编辑重绘时条码会被额外上移。
          const halfHeight = fragment.height * placement.scaleY / 2
          const placedTop = vectorMode === 'svg'
            // SVG 片段没有宽高，fabric 直接把 top 当片段顶边：
            // top 分支不能再加半高（Data Matrix 会下移半个码高），center 分支要减半高。
            ? (placement.originY === 'top' ? placement.top : placement.top - halfHeight)
            // 画布模式有宽高、originY=center：top 是中心，top 分支要补半高。
            : (placement.originY === 'top' ? placement.top + halfHeight : placement.top)
          const symbolWidthMm = (fragment.symbolWidthPx ?? fragment.width) / BARCODE_PIXELS_PER_MM
          const object = new SvgFragmentObject(fragment.markup, {
            ...common,
            // 画布模式挂上自然尺寸：fabric 的命中框与选中框都按 width/height 算，
            // 留空的话条码在画布上选不中、也拖不动。SVG 模式不能带——会连带改变
            // `_toSVG` 输出的变换矩阵，打印结果就不一样了。
            ...(vectorMode === 'canvas' ? { width: fragment.width, height: fragment.height } : {}),
            left: placement.left,
            top: placedTop,
            originX: 'left',
            originY: 'center',
            scaleX: placement.scaleX,
            scaleY: placement.scaleY
          })
          ;(object as unknown as { dataBarcodeSymbolWidthMm?: number }).dataBarcodeSymbolWidthMm = symbolWidthMm
          ;(object as unknown as { dataBarcodePrinterDpi?: number }).dataBarcodePrinterDpi = barcodeRenderDpi
          object.setCoords()
          return object as fabric.Object
        }).catch((err) => {
          // 矢量通路原来没有兜底：EAN-13 这类码制数据长度不合法时 bwip 直接抛，
          // 整个对象被跳过，画布上表现为「条码凭空消失」。位图通路一直有兜底，
          // 这里补齐成同样的行为（输出时仍然抛，让调用方看到真实错误）。
          if (options.output) throw err
          return barcodeErrorPlaceholder(o, sc, common)
        })
      }
      return barcodeImageWithMeta(o.symbology, barcodeContent, o.h, renderOptions).then(async (result) => {
        const previewPixelsPerMm = result.pixelsPerMm || BARCODE_PIXELS_PER_MM
        const finalUrl = blocks ? await tintBarcodeBlocks(result.url, barcodePlan.colors, barcodePlan.rows, barcodePlan.cols) : result.url
        const img = await fabric.Image.fromURL(finalUrl)
        ;(img as unknown as { dataBarcodeSymbolWidthMm?: number }).dataBarcodeSymbolWidthMm = result.symbolWidthPx / previewPixelsPerMm
        ;(img as unknown as { dataBarcodePrinterDpi?: number }).dataBarcodePrinterDpi = barcodeRenderDpi
        const barcodeOptions = (o as { barcodeOptions?: import('../types').BarcodeOptions }).barcodeOptions
        if (matrixGridCode) {
          // 拖动缩放时需要「新框宽 / 模组数」反推 X，把本次渲染的模组数挂在画布对象上。
          const modules = cachedQrModules(o.symbology, barcodeContent, barcodeOptions)
          if (modules) (img as unknown as { dataQrModules?: number }).dataQrModules = modules
          // 拖动后还要按打印机点数取整，框才能和实际码区一样大（否则右侧/底部会空一条）。
          ;(img as unknown as { dataQrPrinterDpi?: number }).dataQrPrinterDpi =
            options.nativeTextDpi && options.nativeTextDpi > 0 ? options.nativeTextDpi : 203
        }
        const hasText = (o as { showText?: boolean }).showText === true && barcodeOptions?.humanPosition !== 'none'
        const textPx = hasText ? humanTextBlockMm(o, barcodeOptions) * previewPixelsPerMm : 0
        // 方形二维码的图片可能已按对象框高度补齐（文字贴码区、框下方留白），
        // 落位用的「符号高度」不能简单用 图片高 − 文字高，否则框会被缩小。
        const symbolHeight = isSquareMatrixCode(o.symbology, barcodeOptions)
          ? Math.max(Math.max(1, Math.floor(o.h * previewPixelsPerMm)), img.height - textPx)
          : Math.max(1, img.height - textPx)
        const placement = barcodePlacement(o, sc, img.width, img.height, symbolHeight, {
          leftPx: result.symbolLeftPx,
          widthPx: result.symbolWidthPx
        }, previewPixelsPerMm)
        img.set({
          ...common,
          left: placement.left,
          top: placement.top,
          originX: 'left',
          originY: placement.originY ?? 'center',
          scaleX: placement.scaleX,
          scaleY: placement.scaleY
        })
        img.setCoords()
        return img as fabric.Object
      }).catch((err) => {
        if (options.output) throw err
        return barcodeErrorPlaceholder(o, sc, common)
      })
    }
    case 'image': {
      const missing = o.missingImage ?? 'error'
      /** 帮助 label_object_page_picture.html：图片属性页还决定「打印时未找到图片该如何进行处理」。
       *  error=中止输出（默认）；skip=忽略该对象；placeholder=画占位框。
       *  输出严格按该策略；编辑器里链接图片丢失时始终画 × 占位框，否则对象会从画布上
       *  消失，用户既看不到也无法选中去重新绑定图片。 */
      const onMissingImage = (reason: unknown): fabric.Object | null | Promise<fabric.Object> => {
        if (!options.output && (o.imgType === 'link' || o.imgType === 'directory')) return imageMissingPlaceholder(o, sc, common)
        if (missing === 'placeholder') return imagePlaceholder(o, sc, common)
        if (missing === 'skip') return null
        if (options.output) throw reason instanceof Error ? reason : new Error('图片没有可用内容：' + o.id)
        return null
      }
      let src = ''
      try {
        src = await resolveImageSource(o, ctx, options.resolveImage)
      } catch (err) {
        return onMissingImage(err)
      }
      if (!src) return onMissingImage(new Error('图片没有可用内容：' + o.id))
      // 单色黑白图片可变颜色（帮助 color_main.html）
      if (o.colorChange && o.colorChange.mode !== 'fixed') {
        const plan = resolveColorChangePlan(o, ctx, '#000000', options.colorTable)
        src = await tintMonoImage(src, plan.colors[0])
      }
      let img: fabric.Image
      try {
        img = await fabric.Image.fromURL(src)
      } catch (err) {
        return onMissingImage(err)
      }
      // 「背景透明」：普通白底图片抠掉四角同色的背景；透明 PNG / SVG 占位图保持原样。
      if (o.backgroundTransparent !== false && !src.startsWith('data:image/svg+xml')) {
        const keyed = keyOutUniformImageBackground(img as fabric.FabricImage)
        if (keyed) img = keyed
      }
        const frameW = Math.max(1, o.w * sc)
        const frameH = Math.max(1, o.h * sc)
        const naturalW = Math.max(1, img.width) * sc / (96 / 25.4)
        const naturalH = Math.max(1, img.height) * sc / (96 / 25.4)
        const fit = o.imageFit ?? 'fit'
        const widthPercent = Math.max(1, o.widthPercent ?? 100)
        const heightPercent = Math.max(1, o.heightPercent ?? o.widthPercent ?? 100)
        const keepAspect = o.keepAspect !== false
        const align = o.imageAlign ?? 'center'
        const ax = align.includes('Right') || align === 'topRight' || align === 'bottomRight' ? 1 : align.includes('Left') || align === 'topLeft' || align === 'bottomLeft' ? 0 : 0.5
        const ay = align.startsWith('top') ? 0 : align.startsWith('bottom') ? 1 : 0.5
        // 编辑画布里的「保持边框尺寸」：对象框就是可拖动的边框，内部图片按 keepAspect
        // 保持比例缩放或铺满。缩放过程中 Fabric 只改对象 scale，因此按实时边框尺寸重新计算内部绘制尺寸。
        if (!options.output && fit === 'fitBox') {
          ;(img as unknown as { _renderFill: (ctx: CanvasRenderingContext2D) => void })._renderFill = function renderFitBox(this: fabric.FabricImage, ctx: CanvasRenderingContext2D) {
            const el = (this as unknown as { _element?: CanvasImageSource })._element
            if (!el) return
            const sx = Math.max(0.001, Math.abs(Number(this.scaleX ?? 1)))
            const sy = Math.max(0.001, Math.abs(Number(this.scaleY ?? 1)))
            const draw = imageDrawSize(this.width * sx, this.height * sy, naturalW, naturalH, 'fitBox', keepAspect)
            const localW = draw.widthPx / sx
            const localH = draw.heightPx / sy
            const offX = (this.width - localW) * ax
            const offY = (this.height - localH) * ay
            ctx.drawImage(el, -this.width / 2 + offX, -this.height / 2 + offY, localW, localH)
          }
          img.set({
            ...common,
            width: frameW,
            height: frameH,
            scaleX: 1,
            scaleY: 1,
            // 常规页「背景 → 不透明」：透明 PNG 的透明像素填白，避免露出下层内容。
            ...(o.backgroundTransparent === false ? { backgroundColor: '#ffffff' } : {})
          })
          img.setCoords()
          return img as fabric.Object
        }
        const draw = imageDrawSize(frameW, frameH, naturalW, naturalH, fit, keepAspect, widthPercent, heightPercent)
        const drawW = draw.widthPx
        const drawH = draw.heightPx
        const left = o.x * sc + (frameW - drawW) * ax
        const top = o.y * sc + (frameH - drawH) * ay
        img.set({
          ...common,
          left,
          top,
          scaleX: drawW / img.width,
          scaleY: drawH / img.height,
          // 「原始尺寸」锁定原图大小：画布手柄也不能缩放（属性页宽高输入同样禁用）。
          ...(fit === 'original' ? { lockScalingX: true, lockScalingY: true } : {}),
          // 常规页「背景 → 不透明」：透明 PNG 的透明像素填白，避免露出下层内容。
          ...(o.backgroundTransparent === false ? { backgroundColor: '#ffffff' } : {})
        })
        img.setCoords()
        return img as fabric.Object
    }
    case 'group': {
      const items: fabric.Object[] = []
      const localPositions: Array<{ object: fabric.Object; left: number; top: number }> = []
      for (const c of o.children) {
        try {
          // Keep non-printing children's geometry in group bounds, so their removal
          // cannot shift printable siblings relative to the editor.
          const exclude = options.output && c.type === 'rfid'
          const obj = await makeObject(c, sc, exclude ? { ...options, output: false } : options)
          if (obj) {
            if (exclude) obj.visible = false
            // The domain stores group x/y as its center and child x/y as
            // document-space coordinates. Fabric groups use child-local
            // coordinates, so translate each child by the group's center
            // before constructing the group.
            const left = (obj.left ?? 0) - o.x * sc
            const top = (obj.top ?? 0) - o.y * sc
            obj.set({ left, top })
            localPositions.push({ object: obj, left, top })
            ;(obj as any).dataId = c.id
            items.push(obj)
          }
        } catch (err) {
          if (options.output) throw err
          console.error('分组子对象渲染失败', c.id, err)
        }
      }
      if (!items.length) return Promise.resolve(null)
      const g = new fabric.Group(items, { ...common, left: o.x * sc, top: o.y * sc, originX: 'center', originY: 'center' })
      // Group construction normalizes children around its measured bounds.
      // Restore the model-space anchors afterwards; otherwise a rotated child
      // changes the group bounds and silently shifts its siblings.
      for (const position of localPositions) {
        position.object.set({ left: position.left, top: position.top })
        position.object.setCoords()
      }
      // Fabric 的组缓存按组框尺寸开画布，超出组框的子对象会被裁掉。模型组框
      // 来自成员模型框，和实际渲染内容可能不一致：模型框更大时按 Fabric 测出
      // 的窄框会把文字裁掉；文字溢出自己的模型框时又会在另一侧被裁。
      // 以模型组框为下限，绕组中心对称扩到能覆盖所有子对象的渲染包围盒。
      const groupCenter = g.getCenterPoint()
      let halfWidth = (o.w * sc) / 2
      let halfHeight = (o.h * sc) / 2
      for (const child of items) {
        const rect = child.getBoundingRect()
        halfWidth = Math.max(halfWidth, Math.abs(rect.left - groupCenter.x), Math.abs(rect.left + rect.width - groupCenter.x))
        halfHeight = Math.max(halfHeight, Math.abs(rect.top - groupCenter.y), Math.abs(rect.top + rect.height - groupCenter.y))
      }
      g.set({ width: halfWidth * 2, height: halfHeight * 2 })
      g.setCoords()
      ;(g as any).dataId = o.id
      return Promise.resolve(g)
    }
  }
}
