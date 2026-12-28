import * as fabric from 'fabric'
import { paperPath } from '../../../shared/domain/paper'
import type { DataCtx, LabelDoc } from '../types'
import { PX_PER_MM } from '../types'
import { makeObject, withPrinterDisplayFont, type ObjectRenderOptions } from '../rendering/fabricObjects'
import { pageSizeMm, type PageLayout } from '../rendering/pageLayout'
import { labelCellContaining, materializeScenePrimitive, qrOutsideLabelWarning, resolvePrintPageScene, resolvePrintPlanPageScene, type ResolvedPrintPrimitive, type ResolvedPrintScene } from '../../../shared/print/scene'
import type { PrintPlanPage } from '../../../shared/print/plan'
import { MAX_RENDER_PIXELS } from '../../../shared/print/limits'
import { pageCells, orientedLabelSize } from '../../../shared/print/layout'
import { rasterizeTextForPrint, type NativeTextImage } from './nativeText'
import { ditherImagePixels } from './monoImage'

export { pageSizeMm } from '../rendering/pageLayout'
export interface RenderOptions {
  dpi: number
  /** 预览或输出时选择的设备，缺省使用模板绑定的设备。 */
  printer?: ObjectRenderOptions['printer']
  ctx?: DataCtx
  background?: string
  layout?: PageLayout
  /** 当打印计划已决定每个单元的数据与槽位时，必须使用该页，避免驱动渲染与原生指令分叉。 */
  planPage?: PrintPlanPage
  /** Already resolved output scene; prevents a second evaluation of dynamic data. */
  scene?: ResolvedPrintScene
  includeSuppressed?: boolean
  /** Main-process image access is supplied by the renderer host. */
  resolveImage?: ObjectRenderOptions['resolveImage']
  /** 打印预览：在每枚标签/页面单元四周画一圈轮廓；实际打印输出不传。 */
  outline?: boolean
  /** 小字号文本按设备分辨率使用 GDI 字形点阵。 */
  nativeText?: boolean
  monochromeImages?: boolean
  bitmapOriginDots?: { x: number; y: number }
  /** 驱动打印的 180° 补偿：BTP-L630 等基础方向为 180° 的机型。 */
  rotate180?: boolean
  onQualityWarning?: (message: string) => void
}

/** Resolve the output scene once; raster and SVG driver pages must share it. */
export function resolveOutputScene(doc: LabelDoc, opts: RenderOptions): ResolvedPrintScene {
  if (opts.scene) return opts.scene
  const ctx = opts.ctx ?? {
    labelIndex: 1, recordIndex: 0, copy: 1, count: 1, totalLabels: 1,
    title: doc.name, printerName: '', datasets: doc.datasets ?? {}, sharedVars: {}, keyboardValues: {}, allowScript: false, now: Date.now()
  }
  return opts.planPage
    ? resolvePrintPlanPageScene(doc, ctx, opts.layout, opts.planPage, undefined, { includeSuppressed: opts.includeSuppressed })
    : resolvePrintPageScene(doc, ctx, opts.layout, undefined, { includeSuppressed: opts.includeSuppressed })
}

/** Label cells used for paper clipping in both raster and SVG output. */
export function outputCells(doc: LabelDoc, scene: ResolvedPrintScene | undefined, layout?: PageLayout) {
  const labelSize = orientedLabelSize(doc)
  return scene?.labelCells ?? pageCells(doc, layout).map((cell) => ({ ...cell, widthMm: labelSize.widthMm, heightMm: labelSize.heightMm }))
}

/** Place device pixels on the Fabric canvas without changing size or stacking order. */
function makeNativeTextImage({ canvas, draw }: NativeTextImage, zoom: number): fabric.FabricImage {
  const angle = draw.angle * Math.PI / 180
  const dx = canvas.width / 2 - draw.offsetXPx
  const dy = canvas.height / 2 - draw.offsetYPx
  return new fabric.FabricImage(canvas, {
    // Rotate around the original text anchor, then position Fabric by the image center.
    left: (draw.anchorXPx + dx * Math.cos(angle) - dy * Math.sin(angle)) / zoom,
    top: (draw.anchorYPx + dx * Math.sin(angle) + dy * Math.cos(angle)) / zoom,
    originX: 'center',
    originY: 'center',
    angle: draw.angle,
    scaleX: 1 / zoom,
    scaleY: 1 / zoom,
    strokeWidth: 0,
    imageSmoothing: false,
    objectCaching: false
  })
}

export async function nativePrintText(primitive: ResolvedPrintPrimitive, opts: RenderOptions, printer: ObjectRenderOptions['printer']): Promise<fabric.FabricImage | null> {
  if (!opts.nativeText || primitive.kind !== 'text') return null
  const object = withPrinterDisplayFont(primitive.object, printer)
  const bitmap = await rasterizeTextForPrint(object, primitive.value, opts.dpi, opts.onQualityWarning)
  return bitmap ? makeNativeTextImage(bitmap, opts.dpi / 25.4 / PX_PER_MM) : null
}

export function addPrintObject(output: fabric.StaticCanvas, object: fabric.Object, cell: ResolvedPrintPrimitive['clipCell']): void {
  if (cell) {
    object.clipPath = new fabric.Rect({
      absolutePositioned: true,
      originX: 'left', originY: 'top',
      left: cell.x * PX_PER_MM, top: cell.y * PX_PER_MM,
      width: cell.widthMm * PX_PER_MM, height: cell.heightMm * PX_PER_MM,
      strokeWidth: 0
    })
  }
  output.add(object)
}

/**
 * 显式 X 尺寸的二维码超出标签/单元可打印范围时告警（对象框只是摆位框，不是打印边界）。
 * `object` 是画布上的渲染对象，拿它的实际包围盒判断是否会被标签裁切。
 */
export function reportQrClipped(
  primitive: ResolvedPrintPrimitive,
  object: fabric.Object,
  scene: ResolvedPrintScene,
  warn?: (message: string) => void
): void {
  if (!warn || primitive.kind !== 'barcode' || primitive.object.symbology !== 'qrcode') return
  const rect = object.getBoundingRect()
  const left = rect.left / PX_PER_MM
  const top = rect.top / PX_PER_MM
  const right = (rect.left + rect.width) / PX_PER_MM
  const bottom = (rect.top + rect.height) / PX_PER_MM
  const cell = primitive.clipCell
    ? { x: primitive.clipCell.x, y: primitive.clipCell.y, widthMm: primitive.clipCell.widthMm, heightMm: primitive.clipCell.heightMm }
    : labelCellContaining(scene, primitive.object)
  const overflow = Math.max(
    cell.x - left,
    cell.y - top,
    right - (cell.x + cell.widthMm),
    bottom - (cell.y + cell.heightMm)
  )
  if (overflow > 0.05) warn(qrOutsideLabelWarning(overflow, (scene.labelCells?.length ?? 0) > 1))
}

/** Same geometry as the editor, rasterized at target DPI without editor overlays. */
export async function renderLabel(doc: LabelDoc, opts: RenderOptions): Promise<HTMLCanvasElement> {
  if (!Number.isFinite(opts.dpi) || opts.dpi <= 0) throw new Error('无效的打印分辨率')
  const size = pageSizeMm(doc, opts.layout)
  const dpm = opts.dpi / 25.4
  const pixelWidth = Math.max(1, Math.round(size.widthMm * dpm))
  const pixelHeight = Math.max(1, Math.round(size.heightMm * dpm))
  if (pixelWidth * pixelHeight > MAX_RENDER_PIXELS) {
    throw new Error(`渲染画布过大（${pixelWidth}×${pixelHeight}，最大 ${MAX_RENDER_PIXELS.toLocaleString()} 像素）`)
  }
  const canvas = document.createElement('canvas')
  canvas.width = pixelWidth
  canvas.height = pixelHeight
  const output = new fabric.StaticCanvas(canvas, {
    width: canvas.width, height: canvas.height,
    backgroundColor: opts.background ?? '#ffffff',
    enableRetinaScaling: false, renderOnAddRemove: false
  })
  try {
    // Preserve editor font metrics; apply DPI only in the viewport transform.
    const zoom = dpm / PX_PER_MM
    output.setViewportTransform([zoom, 0, 0, zoom, 0, 0])
    const scene = resolveOutputScene(doc, opts)
    const printer = opts.printer ?? doc.printer
    const images = new Set<fabric.Object>()
    let imageCount = 0
    let imageUsesThreshold = true
    for (const primitive of scene.primitives) {
      const object = await nativePrintText(primitive, opts, printer) ?? await makeObject(materializeScenePrimitive(primitive), PX_PER_MM, {
        output: true,
        printer,
        ctx: primitive.context,
        colorTable: doc.colorIndexTable,
        resolveImage: opts.resolveImage,
        vectorBarcodes: 'canvas',
        barcodePrintDpi: opts.dpi,
        onPrintQualityWarning: opts.onQualityWarning
      })
      if (opts.monochromeImages && primitive.kind === 'image' && object) {
        images.add(object)
        imageCount += 1
        if (primitive.object.monoMode !== 'threshold') imageUsesThreshold = false
      }
      if (object) {
        // 关闭 Fabric 对象缓存：缓存画布按取整后的尺寸重建、再经非整数缩放/旋转贴回，
        // 细笔画字体（如宋体）在 203/300dpi 预览里会发灰发虚；直接按目标分辨率绘制更清晰。
        object.set({ objectCaching: false })
        reportQrClipped(primitive, object, scene, opts.onQualityWarning)
        addPrintObject(output, object, primitive.clipCell)
      }
    }
    output.renderAll()
    const result = document.createElement('canvas')
    result.width = canvas.width
    result.height = canvas.height
    const g = result.getContext('2d')
    if (!g) throw new Error('无法创建输出画布')
    const shape = scene.labelShape ?? doc.layout?.shape ?? 'rect'
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, result.width, result.height)
    const cells = outputCells(doc, scene, opts.layout)
    for (const cell of cells) {
      const x = cell.x * dpm
      const y = cell.y * dpm
      g.save()
      g.translate(x, y)
      g.scale(dpm, dpm)
      g.clip(new Path2D(paperPath(cell.widthMm, cell.heightMm, { ...(scene.paperGeometry ?? doc.layout), shape })), 'evenodd')
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.drawImage(canvas, 0, 0)
      g.restore()
    }
    if (images.size) {
      // The composed pixels include alpha, image transforms and any objects drawn on top.
      // A second pass tracks image coverage. Later text or shapes erase their own
      // coverage from the mask so their solid interiors keep the normal threshold.
      const mixed = images.size !== output.size()
      if (mixed) {
        output.backgroundColor = ''
        for (const object of output.getObjects()) {
          if (!images.has(object)) object.set('globalCompositeOperation', 'destination-out')
        }
        output.renderAll()
      }
      const source = mixed ? canvas.getContext('2d') : null
      const origin = opts.bitmapOriginDots ?? { x: 0, y: 0 }
      for (let y = 0; y < result.height; y += 64) {
        const rows = Math.min(64, result.height - y)
        const pixels = g.getImageData(0, y, result.width, rows)
        const coverage = source?.getImageData(0, y, result.width, rows)
        ditherImagePixels(pixels.data, result.width, origin.x, origin.y + y, coverage?.data, imageCount > 0 && imageUsesThreshold ? 'threshold' : 'dither')
        g.putImageData(pixels, 0, y)
      }
    }
    if (opts.outline) {
      // 预览专用：按纸型描一圈标签轮廓，否则白底页面上看不出标签边界。
      // 卷筒「左空」会把标签格移出压回后的页面宽度；轮廓按可见页面边界裁一下，
      // 否则右侧那条线会落在画布外，看起来像少了一条边。
      g.save()
      g.strokeStyle = '#000000'
      g.lineJoin = 'miter'
      for (const cell of cells) {
        // 页面已经压回单枚标签（单元宽高等于页面）时轮廓贴着页面四边画，
        // 不跟着左空偏移；否则按可见页面裁切，避免右边线落到画布外。
        const spansPageWidth = cell.widthMm >= scene.widthMm - 0.01
        const spansPageHeight = cell.heightMm >= scene.heightMm - 0.01
        const x = spansPageWidth ? 0 : Math.max(0, cell.x)
        const y = spansPageHeight ? 0 : Math.max(0, cell.y)
        const widthMm = spansPageWidth ? scene.widthMm : Math.max(0.1, Math.min(cell.widthMm, scene.widthMm - x))
        const heightMm = spansPageHeight ? scene.heightMm : Math.max(0.1, Math.min(cell.heightMm, scene.heightMm - y))
        g.save()
        g.translate(x * dpm, y * dpm)
        g.scale(dpm, dpm)
        // 4px：描边压在画布边缘时外半圈被裁掉，内侧仍留 2px，缩放预览时也看得清。
        g.lineWidth = 4 / dpm
        g.stroke(new Path2D(paperPath(widthMm, heightMm, { ...(scene.paperGeometry ?? doc.layout), shape })))
        g.restore()
      }
      g.restore()
    }
    if (opts.rotate180) {
      const rotated = document.createElement('canvas')
      rotated.width = result.width
      rotated.height = result.height
      const r = rotated.getContext('2d')
      if (r) {
        r.translate(rotated.width, rotated.height)
        r.rotate(Math.PI)
        r.drawImage(result, 0, 0)
        return rotated
      }
    }
    return result
  } finally {
    await output.dispose()
  }
}
export async function renderLabelDataUrl(doc: LabelDoc, opts: RenderOptions): Promise<string> {
  return (await renderLabel(doc, opts)).toDataURL('image/png')
}
