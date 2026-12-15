import type { TextObj } from '../domain/objects'

/**
 * 「撑满」或带字间距的文字如果还有下划线/删除线：
 * - Fabric 导出 SVG 时按字符拆成 tspan，装饰线会断在每个字符上；
 * - 原生 GDI 逐字符绘制也会把装饰线画成一段段。
 * 这些情况必须走整段栅格化（Fabric 画布），渲染出连续的一条线。
 */
export function decoratedSpacedTextNeedsRaster(
  text: Pick<TextObj, 'underline' | 'strikeout' | 'charSpacing' | 'align'>
): boolean {
  if (text.underline !== true && text.strikeout !== true) return false
  return (text.charSpacing ?? 0) > 0 || text.align === 'justify'
}
