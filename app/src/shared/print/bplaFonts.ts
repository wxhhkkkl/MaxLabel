// ---------- BPLA 内建字体（手册附录 2） ----------
//
// 字体 0–8 为点阵字体；字体 9 包含 Courier（000–007）与 ASD 平滑字体（P06–P18）。
// 尺寸为 203dpi 下的基准点阵，其它 DPI 按比例换算。

import type { TextObj } from '../domain/objects'
import { mm2dot } from './geometry'

export interface BplaFontMetric {
  width: number
  height: number
}

export const BPLA_FONT_METRICS: Record<string, BplaFontMetric> = {
  '0': { width: 6, height: 10 },
  '1': { width: 9, height: 16 },
  '2': { width: 12, height: 27 },
  '3': { width: 16, height: 35 },
  '4': { width: 21, height: 43 },
  '5': { width: 21, height: 59 },
  '6': { width: 36, height: 67 },
  '7': { width: 20, height: 35 },
  '8': { width: 20, height: 31 },
  '000': { width: 25, height: 50 },
  '001': { width: 25, height: 50 },
  '002': { width: 25, height: 50 },
  '003': { width: 25, height: 50 },
  '004': { width: 25, height: 50 },
  '005': { width: 25, height: 50 },
  '006': { width: 25, height: 50 },
  '007': { width: 25, height: 50 },
  P06: { width: 5, height: 23 },
  P08: { width: 7, height: 30 },
  P10: { width: 8, height: 36 },
  P12: { width: 10, height: 42 },
  P14: { width: 12, height: 50 },
  P18: { width: 15, height: 64 }
}

export const BPLA_NATIVE_FONTS: ReadonlySet<string> = new Set(Object.keys(BPLA_FONT_METRICS))

function isBlack(color: string): boolean {
  const value = color.trim().toLowerCase()
  return value === '#000' || value === '#000000' || value === 'black' || value === 'rgb(0,0,0)'
}

function rightAngle(rotation: number): boolean {
  const normalized = ((rotation % 360) + 360) % 360
  return Math.abs(normalized % 90) < 0.001
}

/**
 * 原生文字条件：显式选择 BPLA 内建字体、可打印 ASCII、无字库无法表达的样式。
 * 任何不确定的情况都退回位图，保证画布效果。
 */
export function bplaNativeTextEligible(text: TextObj, value: string): boolean {
  if (!text.printerFont || !BPLA_NATIVE_FONTS.has(text.printerFont)) return false
  if (text.flipX || text.flipY) return false
  if (!value || value.length > 1024 || /[^\x20-\x7e]/.test(value)) return false
  if (text.align !== 'left') return false
  if (text.textType === 'multi' || text.textType === 'circle' || text.arc) return false
  if (text.vertical) return false
  if (text.bold || text.italic || text.underline || text.strikeout || text.reverse) return false
  if (text.backgroundColor) return false
  if (text.verticalAlign !== undefined && text.verticalAlign !== 'top') return false
  if (text.lineSpacing !== undefined || text.lineSpacingMm !== undefined) return false
  if ((text.fontWidthScale ?? 1) !== 1) return false
  if ((text.charSpacing ?? 0) !== 0) return false
  if (text.textDock !== undefined && text.textDock !== 'left' && text.textDock !== 'both') return false
  if (!rightAngle(text.rotation)) return false
  if (!isBlack(text.color)) return false
  return true
}

/** 目标字号（毫米）→ 1–8 倍整数放大。 */
export function bplaFontMultipliers(text: TextObj, dpi: number): { x: number; y: number } {
  const metric = BPLA_FONT_METRICS[text.printerFont ?? '0'] ?? BPLA_FONT_METRICS['0']
  const target = mm2dot(text.fontSize, dpi)
  const scale = Math.max(1, Math.min(8, Math.round(target / metric.height)))
  return { x: scale, y: scale }
}
