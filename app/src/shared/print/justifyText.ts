export type TextDock = 'both' | 'left' | 'right' | 'center'

export interface SingleLineJustifyInput {
  /** fabric.Text 的自然宽度（未乘 scaleX，已包含现有字间距）。 */
  naturalWidthPx: number
  /** 对象框宽度（画布场景像素）：撑满的边框。 */
  frameWidthPx: number
  /** 自然宽度对应的横向缩放（fontWidthScale × 打印机字体模拟比例）。 */
  scaleX: number
  /** 现有字间距（千分之一 em，fabric 口径）。 */
  charSpacingPermille: number
  /** 未缩放字号（画布场景像素），用于把补足的宽度换算成字间距。 */
  fontSizePx: number
  /** 字符数（字间距只加在字符之间，共 charCount-1 个空隙）。 */
  charCount: number
  dock: TextDock
}

export interface SingleLineJustifyResult {
  scaleX: number
  charSpacingPermille: number
}

/**
 * 单行「撑满」排版（帮助 `label_object_page_text.html`）：
 * - 文字比框宽：横向压缩字体宽度，保证不越框；
 * - 文字比框窄且「两端」停靠：把差值平均加到字符之间；
 * - 「左侧 / 右侧 / 居中」停靠：文字不拉伸，由调用方按停靠位置摆放。
 *
 * 纯函数，画布与打印位图共用同一份几何规则。
 */
export function fitSingleLineJustify(input: SingleLineJustifyInput): SingleLineJustifyResult {
  const scaleX = Math.max(0.01, input.scaleX)
  const natural = Math.max(0, input.naturalWidthPx) * scaleX
  const frame = Math.max(0, input.frameWidthPx)
  const unchanged = { scaleX: input.scaleX, charSpacingPermille: input.charSpacingPermille }
  if (!(natural > 0) || !(frame > 0)) return unchanged
  if (natural > frame) {
    return { scaleX: input.scaleX * (frame / natural), charSpacingPermille: input.charSpacingPermille }
  }
  const gaps = Math.max(0, Math.floor(input.charCount) - 1)
  if (input.dock !== 'both' || gaps === 0 || !(input.fontSizePx > 0)) return unchanged
  // fabric 的字间距是「千分之一 em」，且作用在未缩放的字号上；先把需要补足的
  // 视觉宽度除回缩放前的本地宽度，再平均到每个字符空隙。
  const extraLocalPx = (frame - natural) / scaleX
  const extraPermille = (extraLocalPx / (input.fontSizePx * gaps)) * 1000
  return { scaleX: input.scaleX, charSpacingPermille: input.charSpacingPermille + extraPermille }
}
