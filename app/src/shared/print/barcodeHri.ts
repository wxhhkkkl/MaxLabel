export interface BarcodeHumanTextJustifyInput {
  /** 文字自然宽度（不含字距，像素；缩放前）。 */
  glyphWidthPx: number
  charCount: number
  /** 字符间距（像素；缩放前）。 */
  spacingPx: number
  /** 横向字宽缩放。 */
  widthScale: number
  /** 撑满的边框宽度（码区宽度，像素）。 */
  frameWidthPx: number
  justify: boolean
}

export interface BarcodeHumanTextJustifyResult {
  spacingPx: number
  widthScale: number
  /** 调整字距后的本地文字宽度（缩放前，像素）。 */
  textWidthPx: number
}

/**
 * 条码人读文字「撑满」排版：
 * - 比码区窄且有两个以上字符：把差值平均补到字符之间（两端撑满）；
 * - 单字符无间隙、或文字比码区宽：调整横向缩放，保证正好铺满码区且不越界。
 *
 * 非撑满模式原样返回，不影响左/中/右对齐。
 */
export function fitBarcodeHumanText(input: BarcodeHumanTextJustifyInput): BarcodeHumanTextJustifyResult {
  const gaps = Math.max(0, Math.floor(input.charCount) - 1)
  const glyph = Math.max(0, input.glyphWidthPx)
  let spacing = Math.max(0, input.spacingPx)
  let widthScale = Math.max(0.1, input.widthScale)
  const localWidth = () => Math.max(1, glyph + gaps * spacing)
  let textWidth = localWidth()
  if (!input.justify || !(input.frameWidthPx > 0) || !(glyph > 0)) {
    return { spacingPx: spacing, widthScale, textWidthPx: textWidth }
  }
  const frame = input.frameWidthPx
  const visual = textWidth * widthScale
  if (visual > frame) {
    widthScale *= frame / visual
  } else if (visual < frame) {
    if (gaps > 0) {
      spacing += (frame / widthScale - textWidth) / gaps
      textWidth = localWidth()
    } else {
      widthScale *= frame / visual
    }
  }
  return { spacingPx: spacing, widthScale, textWidthPx: textWidth }
}
