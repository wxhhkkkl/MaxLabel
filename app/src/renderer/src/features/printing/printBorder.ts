import type { PrinterConfig } from '../../../../shared/domain'
import { borderSettings, type BorderSettings } from '../../../../shared/domain/printSettings'
import { PRINT_BORDER_ID } from '../../../../shared/print/layout'
import type { ResolvedPrintScene } from '../../../../shared/print/scene'

type Area = { x: number; y: number; w: number; h: number }

export async function borderArea(printer: PrinterConfig, size: { widthMm: number; heightMm: number }) {
  const paper = { x: 0, y: 0, w: size.widthMm, h: size.heightMm }
  if (printer.port.type !== 'driver') return paper
  try {
    return await window.maxlabel.printableArea(printer.printerName ?? '', paper.w, paper.h)
  } catch { return null }
}

// Intersect each translated label independently. Never expand a label to the sheet.
export function fitBorders(scene: ResolvedPrintScene, area: Area | null, settings: BorderSettings | undefined,
  dpi: number, warn?: (message: string) => void): ResolvedPrintScene {
  const config = borderSettings(settings)
  if (!area) {
    warn?.('未能读取驱动可打印区域，边框按标签尺寸输出，请试打确认。')
    return scene
  }
  const dot = 25.4 / dpi
  const gap = Math.round(config.insetMm / dot) * dot
  const primitives = scene.primitives.map(p => {
    if ((p.kind !== 'rect' && p.kind !== 'ellipse') || p.object.id !== PRINT_BORDER_ID) return p
    const o = p.object
    const half = o.strokeWidth / 2
    const right = area.x + area.w
    const bottom = area.y + area.h
    if (!config.fitPrintable) {
      if (o.x - half < area.x - 0.001 || o.y - half < area.y - 0.001 ||
          o.x + o.w + half > right + 0.001 || o.y + o.h + half > bottom + 0.001) {
        warn?.('标签边框超出可打印区域，可能被裁切，请增加内缩或选择适应可打印区域。')
      }
      return p
    }
    const margin = gap + half
    const x = Math.max(o.x, area.x + margin)
    const y = Math.max(o.y, area.y + margin)
    const w = Math.min(o.x + o.w, right - margin) - x
    const h = Math.min(o.y + o.h, bottom - margin) - y
    if (w < o.strokeWidth || h < o.strokeWidth) throw new Error('标签边框没有足够的可打印空间，请检查纸张尺寸和内缩。')
    if (p.kind === 'rect') {
      const radius = p.object.cornerRadius
      return { ...p, object: { ...p.object, x, y, w, h, ...(radius ? { cornerRadius: Math.min(radius, w / 2, h / 2) } : {}) } }
    }
    return { ...p, object: { ...p.object, x, y, w, h } }
  })
  return { ...scene, primitives }
}
