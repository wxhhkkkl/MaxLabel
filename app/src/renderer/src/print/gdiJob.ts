// ---------- ResolvedPrintScene → 原生 GDI 打印作业 ----------
//
// 文字用 GDI 文字绘制，线/矩形/椭圆用 GDI 原生图形，条码/图片/表格用 1-bit 位图。
// 坐标统一毫米；主进程按打印机 DPI 交给 Windows 打印栈。

import type { PrinterConfig } from '../../../shared/domain/printer'
import type { EllipseObj, LineObj, RectObj, TextObj } from '../../../shared/domain/objects'
import { lineDashPatternMm } from '../../../shared/domain/objects'
import { decoratedSpacedTextNeedsRaster } from '../../../shared/print/textStyle'
import type { MonoBitmap } from '../../../shared/domain/units'
import type { GdiOp, GdiPrintJob, GdiPrintPage, GdiRectOp } from '../../../shared/print/gdiPrint'
import { nativeTextEligible } from '../../../shared/print/nativeText'
import { PRINT_BORDER_ID, PRINT_BORDER_INSET_MM } from '../../../shared/print/layout'
import type { ResolvedPrintPrimitive, ResolvedPrintScene } from '../../../shared/print/scene'
import { objectToColorPng, objectToMonoBitmap } from './bitmapSource'
import { withPrinterDisplayFont } from '../rendering/fabricObjects'

const MM_PER_INCH = 25.4

function isPaperFill(value: string | undefined): boolean {
  const color = (value ?? '').trim().toLowerCase()
  return color === 'transparent' || color === 'none' || color === '' || color === '#fff' || color === '#ffffff' || color === 'white'
}

function isBlack(value: string | undefined): boolean {
  const color = (value ?? '').trim().toLowerCase()
  return color === '#000' || color === '#000000' || color === 'black' || color === 'rgb(0,0,0)'
}

function bitmapDataUrl(mono: MonoBitmap): string {
  // GDI+ 要求 BMP 每行 4 字节对齐，并且我们的位图是自上而下（负高度）。
  const rowBytes = Math.ceil(mono.width / 8)
  const stride = (rowBytes + 3) & ~3
  const dataOffset = 14 + 40 + 8
  const fileSize = dataOffset + stride * mono.height
  const bytes = new Uint8Array(fileSize)
  const dv = new DataView(bytes.buffer)
  bytes[0] = 0x42
  bytes[1] = 0x4d
  dv.setUint32(2, fileSize, true)
  dv.setUint32(10, dataOffset, true)
  dv.setUint32(14, 40, true)
  dv.setInt32(18, mono.width, true)
  dv.setInt32(22, -mono.height, true)
  dv.setUint16(26, 1, true)
  dv.setUint16(28, 1, true)
  dv.setUint32(34, stride * mono.height, true)
  dv.setUint32(46, 0, true)
  dv.setUint32(50, 0, true)
  dv.setUint32(54, 0x00ffffff, true) // 0 = white
  dv.setUint32(58, 0x00000000, true) // 1 = black
  for (let y = 0; y < mono.height; y++) {
    const source = y * mono.bytesPerRow
    const target = dataOffset + y * stride
    bytes.set(mono.bytes.subarray(source, source + rowBytes), target)
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return `data:image/bmp;base64,${btoa(binary)}`
}

function imageOpFromBitmap(mono: MonoBitmap, dpi: number, fallback: { x: number; y: number }): GdiOp {
  return {
    kind: 'image',
    dataUrl: bitmapDataUrl(mono),
    ...(mono.opaque ? { opaque: true } : {}),
    xMm: mono.originXMm ?? fallback.x,
    yMm: mono.originYMm ?? fallback.y,
    wMm: (mono.width * MM_PER_INCH) / dpi,
    hMm: (mono.height * MM_PER_INCH) / dpi
  }
}

/** Allow bleed up to the midpoint of each gap, never over another label. */
export function imageBleedCell(cell: NonNullable<ResolvedPrintPrimitive['clipCell']>, scene: ResolvedPrintScene) {
  let left = 0, top = 0, right = scene.widthMm, bottom = scene.heightMm
  const x2 = cell.x + cell.widthMm, y2 = cell.y + cell.heightMm
  for (const other of scene.labelCells ?? []) {
    const endX = other.x + other.widthMm, endY = other.y + other.heightMm
    if (endX <= cell.x + 0.001) left = Math.max(left, (endX + cell.x) / 2)
    if (other.x >= x2 - 0.001) right = Math.min(right, (other.x + x2) / 2)
    if (endY <= cell.y + 0.001) top = Math.max(top, (endY + cell.y) / 2)
    if (other.y >= y2 - 0.001) bottom = Math.min(bottom, (other.y + y2) / 2)
  }
  return { x: left, y: top, widthMm: Math.max(0, right - left), heightMm: Math.max(0, bottom - top) }
}

async function bitmapOp(primitive: ResolvedPrintPrimitive, scene: ResolvedPrintScene, dpi: number, printer: PrinterConfig, warn?: (message: string) => void): Promise<GdiOp> {
  const paper = scene.paperGeometry
  if (primitive.kind === 'image' && primitive.clipCell && (!paper?.shape || paper.shape === 'rect' || paper.shape === 'roundRect') &&
      !paper?.innerDiameterMm && !paper?.jointWidthMm) {
    // A rounded die is cut after printing. Do not mask an intentionally oversized background at the cut line.
    if (paper?.shape === 'roundRect') scene = { ...scene, paperGeometry: { ...paper, shape: 'rect' } }
    primitive = { ...primitive, clipCell: imageBleedCell(primitive.clipCell, scene) }
  }
  const object = primitive.object
  const mono = ('bitmap' in primitive ? primitive.bitmap : undefined) ??
    await objectToMonoBitmap(primitive, dpi, scene, warn, printer, true)
  const op = imageOpFromBitmap(mono, dpi, { x: object.x, y: object.y })
  if (op.kind === 'image' && primitive.kind === 'barcode') op.barcode = true
  if (op.kind === 'image' && primitive.kind === 'image') {
    try {
      const color = await objectToColorPng(primitive, dpi, scene, undefined, printer)
      if (color && color.dataUrl) op.colorDataUrl = color.dataUrl
    } catch {
      // 彩色渲染失败不影响单色位图打印。
    }
  }
  return op
}

/**
 * 模型里的对象旋转绕「模型框中心」；GDI+ 的 RotateTransform 绕 translate 后的绘制原点
 * （文字框左上角）旋转。先把文字锚点绕模型框中心转到旋转后的位置，主进程仍按
 * (xMm, yMm) + rotation 绘制，才能与预览/其它打印路径同位置（否则 180° 输出文字跑出框）。
 */
function rotatedTextAnchor(text: Pick<TextObj, 'x' | 'y' | 'w' | 'h' | 'rotation'>): { x: number; y: number } {
  const angle = ((text.rotation % 360) + 360) % 360
  if (angle === 0) return { x: text.x, y: text.y }
  const radians = (angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const centerX = text.x + text.w / 2
  const centerY = text.y + text.h / 2
  const localX = text.x - centerX
  const localY = text.y - centerY
  return {
    x: centerX + localX * cos - localY * sin,
    y: centerY + localX * sin + localY * cos
  }
}

function textOp(text: TextObj, value: string): GdiOp {
  const anchor = rotatedTextAnchor(text)
  return {
    kind: 'text',
    text: value,
    xMm: anchor.x,
    yMm: anchor.y,
    wMm: Math.max(0.1, text.lineWidth && text.lineWidth > 0 ? text.lineWidth : text.w),
    hMm: Math.max(0.1, text.h),
    fontFamily: text.fontFamily.trim() || 'Arial',
    fontSizePt: (text.fontSize * 72) / MM_PER_INCH,
    bold: text.bold === true,
    italic: text.italic === true,
    underline: text.underline === true,
    strikeout: text.strikeout === true,
    align: text.align === 'center' ? 'center' : text.align === 'right' ? 'right' : 'left',
    rotation: text.rotation,
    color: text.color,
    wrap: text.textType === 'multi' || text.lineWidth !== undefined || value.includes('\n'),
    ...(text.charSpacing && text.charSpacing > 0 ? { charSpacingMm: text.charSpacing } : {}),
    lineSpacingMm: text.lineSpacingMm,
    lineSpacing: text.lineSpacing,
    ...((text.fontWidthScale ?? 1) !== 1 ? { fontWidthScale: text.fontWidthScale } : {})
  }
}

export function rectOp(rect: RectObj): GdiRectOp | null {
  if (Math.abs(rect.rotation % 360) > 0.001) return null
  const shape = rect.shape ?? 'rect'
  if (shape !== 'rect' && shape !== 'roundRect') return null
  const filled = rect.fillEnabled === true && !isPaperFill(rect.fill)
  if (!filled && !isBlack(rect.stroke)) return null
  if (filled && !isBlack(rect.fill)) return null
  const radiusMm = shape === 'roundRect' ? Math.max(0, rect.cornerRadius ?? 0) : 0
  return {
    kind: 'rect',
    xMm: rect.x,
    yMm: rect.y,
    wMm: Math.max(0.01, rect.w),
    hMm: Math.max(0.01, rect.h),
    strokeWidthMm: Math.max(0.01, rect.strokeWidth),
    color: filled ? rect.fill : rect.stroke,
    filled,
    ...(radiusMm > 0 ? { radiusMm } : {})
  }
}

function lineOp(line: LineObj): GdiOp | null {
  if (Math.abs(line.rotation % 360) > 0.001 || !isBlack(line.stroke)) return null
  const dash = lineDashPatternMm(line.dash)
  return {
    kind: 'line',
    x1Mm: line.x,
    y1Mm: line.y,
    x2Mm: line.x + line.w,
    y2Mm: line.y + line.h,
    strokeWidthMm: Math.max(0.01, line.strokeWidth),
    color: line.stroke,
    ...(dash ? { dashMm: [...dash] } : {})
  }
}

function ellipseOp(ellipse: EllipseObj): GdiOp | null {
  if (Math.abs(ellipse.rotation % 360) > 0.001) return null
  const filled = ellipse.fillEnabled === true && !isPaperFill(ellipse.fill)
  if (!filled && !isBlack(ellipse.stroke)) return null
  if (filled && !isBlack(ellipse.fill)) return null
  return {
    kind: 'ellipse',
    xMm: ellipse.x,
    yMm: ellipse.y,
    wMm: Math.max(0.01, ellipse.w),
    hMm: Math.max(0.01, ellipse.h),
    strokeWidthMm: Math.max(0.01, ellipse.strokeWidth),
    color: filled ? ellipse.fill : ellipse.stroke,
    filled
  }
}

async function buildPageOps(scene: ResolvedPrintScene, dpi: number, printer: PrinterConfig, warn?: (message: string) => void): Promise<GdiOp[]> {
  const ops: GdiOp[] = []
  const printBorderCount = scene.primitives
    .filter((primitive) => primitive.object.id === PRINT_BORDER_ID).length
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'rfid') continue
    if (primitive.kind === 'text') {
      const text = primitive.object as TextObj
      if (!('bitmap' in primitive && primitive.bitmap) && primitive.value !== '' && nativeTextEligible(text) && !decoratedSpacedTextNeedsRaster(text)) {
        ops.push(textOp(withPrinterDisplayFont(text, printer), primitive.value))
        continue
      }
      ops.push(await bitmapOp(primitive, scene, dpi, printer))
      continue
    }
    if (primitive.kind === 'barcode') {
      // 条码柱体和人读文字共享同一打印点阵。
      ops.push(await bitmapOp(primitive, scene, dpi, printer, warn))
      continue
    }
    if (primitive.kind === 'rect') {
      const op = rectOp(primitive.object as RectObj)
      if (op) {
        // 单联标签的打印边框交给 GDI 按实际可打印区域重新定位；
        // 多联拼版每格都有一条边框，不能都叠到整页边界上。
        if (printBorderCount === 1 && primitive.object.id === PRINT_BORDER_ID) {
          op.printBorder = true
          op.insetMm = PRINT_BORDER_INSET_MM
        }
        ops.push(op)
        continue
      }
      ops.push(await bitmapOp(primitive, scene, dpi, printer))
      continue
    }
    if (primitive.kind === 'line') {
      const op = lineOp(primitive.object as LineObj)
      if (op) { ops.push(op); continue }
      ops.push(await bitmapOp(primitive, scene, dpi, printer))
      continue
    }
    if (primitive.kind === 'ellipse') {
      const op = ellipseOp(primitive.object as EllipseObj)
      if (op) { ops.push(op); continue }
      ops.push(await bitmapOp(primitive, scene, dpi, printer))
      continue
    }
    // image / table / 其它复杂图元：统一位图
    ops.push(await bitmapOp(primitive, scene, dpi, printer))
  }
  return ops
}

export interface GdiScenePage {
  scene: ResolvedPrintScene
  copies: number
}

/**
 * 把已解析的页面场景展开成原生 GDI 打印作业。
 * `paperSize` 是交给驱动器的实际纸张尺寸；场景页面可能包含纸边留白，
 * 因此卷筒单联要传标签尺寸而不是页面宽度。
 */
export async function buildGdiPrintJob(
  pages: GdiScenePage[],
  printer: PrinterConfig,
  paperSize?: { widthMm: number; heightMm: number },
  warn?: (message: string) => void
): Promise<GdiPrintJob> {
  if (!printer.printerName?.trim()) throw new Error('原生 GDI 打印需要指定 Windows 打印机')
  const dpi = printer.dpi > 0 ? printer.dpi : 203
  let widthMm = paperSize?.widthMm ?? 0
  let heightMm = paperSize?.heightMm ?? 0
  const gdiPages: GdiPrintPage[] = []
  for (const page of pages) {
    if (!paperSize) {
      widthMm = page.scene.widthMm
      heightMm = page.scene.heightMm
    }
    const ops = await buildPageOps(page.scene, dpi, printer, warn)
    const copies = Math.max(1, Math.min(999, Math.round(page.copies || 1)))
    for (let i = 0; i < copies; i++) gdiPages.push({ ops })
  }
  if (!gdiPages.length) throw new Error('没有可打印的页面')
  return {
    printerName: printer.printerName!.trim(),
    widthMm,
    heightMm,
    // rotate180 是内置 TSPL 指令的「DIRECTION 0 + 软件旋转」补偿，不适用于
    // Windows 驱动打印：驱动自己按页面渲染，再旋转会把整页转 180°。
    pages: gdiPages
  }
}
