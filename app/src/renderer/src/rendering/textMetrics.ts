/**
 * 字体自然行高（ascent + descent）/ 字号。
 *
 * LabelShop 的 RichEdit 行距以字体的 GDI 单元格高度为基准，再叠加「行距」设置：
 * 微软雅黑约 1.30–1.32em、Arial 约 1.10–1.12em、宋体接近 1.0em。
 * 固定用 1.16 会让中文多行文本比原版紧一截（现场 `京东面条.lsdx`：6pt 文字行距
 * 原版约 3.4mm，复刻版只有 2.7mm），字越多偏离越明显。
 *
 * 浏览器用 fontBoundingBoxAscent/Descent 取真实字体度量；不支持时退回 1.16，
 * 与旧版行为一致。
 */

const cache = new Map<string, number>()

export function fontNaturalLineHeightFactor(
  fontFamily: string,
  bold = false,
  italic = false
): number {
  const family = fontFamily.trim() || 'Arial'
  const key = `${italic ? 'i' : ''}${bold ? 'b' : ''}${family}`
  const cached = cache.get(key)
  if (cached !== undefined) return cached
  let factor = 1.16
  try {
    if (typeof document !== 'undefined') {
      const context = document.createElement('canvas').getContext('2d')
      if (context) {
        const probe = 100
        context.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${probe}px ${family}`
        const metrics = context.measureText('国Ag')
        const ascent = Number(metrics.fontBoundingBoxAscent)
        const descent = Number(metrics.fontBoundingBoxDescent)
        if (Number.isFinite(ascent) && Number.isFinite(descent) && ascent > 0 && descent >= 0) {
          const measured = (ascent + descent) / probe
          if (measured >= 1 && measured <= 3) factor = measured
        }
      }
    }
  } catch {
    // 无 DOM/字体度量不可用时保持 1.16。
  }
  cache.set(key, factor)
  return factor
}

/**
 * 多行文字的行高倍数：字体自然行高 + 自定义行距（`.lsdx` spactype=3 的 spacing，
 * 单位 1/100mm）。没有自定义行距时返回 1.16，保持旧行为不变。
 */
export function lineHeightFactorForText(
  fontFamily: string,
  fontSizeMm: number,
  lineSpacingMm: number | undefined,
  bold = false,
  italic = false
): number {
  if (lineSpacingMm === undefined) return 1.16
  const natural = fontNaturalLineHeightFactor(fontFamily, bold, italic)
  if (!(fontSizeMm > 0)) return natural
  return natural + Math.max(0, lineSpacingMm) / fontSizeMm
}
