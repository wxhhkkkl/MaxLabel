import * as fabric from 'fabric'
import { materializeScenePrimitive } from '../../../shared/print/scene'
import { composePageSvg } from '../../../shared/print/pageSvg'
import { PX_PER_MM, type LabelDoc } from '../types'
import { makeObject } from '../rendering/fabricObjects'
import { pageSizeMm } from '../rendering/pageLayout'
import { addPrintObject, nativePrintText, outputCells, reportQrClipped, resolveOutputScene, type RenderOptions } from './renderLabel'
import { decoratedSpacedTextNeedsRaster } from '../../../shared/print/textStyle'
import { VectorUnsupportedError } from './vectorSupport'

/** Vector page for driver printing; throws VectorUnsupportedError for unsafe primitives. */
export async function renderLabelSvg(doc: LabelDoc, opts: RenderOptions): Promise<string> {
  const size = pageSizeMm(doc, opts.layout)
  const pageWidthPx = Math.max(1, Math.round(size.widthMm * PX_PER_MM))
  const pageHeightPx = Math.max(1, Math.round(size.heightMm * PX_PER_MM))
  const canvasElement = document.createElement('canvas')
  canvasElement.width = pageWidthPx
  canvasElement.height = pageHeightPx
  const canvas = new fabric.StaticCanvas(canvasElement, {
    width: pageWidthPx,
    height: pageHeightPx,
    backgroundColor: opts.background ?? '#ffffff',
    enableRetinaScaling: false,
    renderOnAddRemove: false
  })
  try {
    const scene = resolveOutputScene(doc, opts)
    const printer = opts.printer ?? doc.printer
    for (const primitive of scene.primitives) {
      // 撑满/字间距文字的下划线/删除线在 SVG tspan 导出里会被拆成一段段，整页回退位图。
      if (primitive.kind === 'text' && decoratedSpacedTextNeedsRaster(primitive.object)) {
        throw new VectorUnsupportedError('撑满/字间距文字的下划线/删除线需要位图回退')
      }
      const object = await nativePrintText(primitive, opts, printer) ?? await makeObject(materializeScenePrimitive(primitive), PX_PER_MM, {
        output: true,
        printer,
        ctx: primitive.context,
        colorTable: doc.colorIndexTable,
        resolveImage: opts.resolveImage,
        vectorBarcodes: 'svg',
        barcodePrintDpi: opts.dpi,
        onPrintQualityWarning: opts.onQualityWarning
      })
      if (object) {
        reportQrClipped(primitive, object, scene, opts.onQualityWarning)
        addPrintObject(canvas, object, primitive.clipCell)
      }
    }
    canvas.renderAll()
    const fabricSvg = canvas.toSVG({
      suppressPreamble: true,
      width: `${size.widthMm}mm`,
      height: `${size.heightMm}mm`,
      viewBox: { x: 0, y: 0, width: pageWidthPx, height: pageHeightPx }
    })
    const shape = scene.labelShape ?? doc.layout?.shape ?? 'rect'
    const geometry = scene.paperGeometry ?? doc.layout ?? {}
    const devicePixels = fabricSvg.replaceAll('image-rendering="optimizeSpeed"', 'image-rendering="pixelated"')
    const pageSvg = composePageSvg(devicePixels, outputCells(doc, scene, opts.layout), geometry, shape, pageWidthPx, pageHeightPx)
    if (!opts.rotate180) return pageSvg
    // 驱动页 180° 补偿：与 TSPL 的软件旋转同一方向，避免驱动/固件基础方向叠加后反向。
    const openEnd = pageSvg.indexOf('>')
    const close = pageSvg.lastIndexOf('</svg>')
    if (openEnd < 0 || close < 0) return pageSvg
    return `${pageSvg.slice(0, openEnd + 1)}<g transform="rotate(180 ${pageWidthPx / 2} ${pageHeightPx / 2})">${pageSvg.slice(openEnd + 1, close)}</g></svg>`
  } finally {
    await canvas.dispose()
  }
}
