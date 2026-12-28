import { DEFAULT_ARC_EXTENT_DEG } from '../domain/objects'

export interface ArcTextLayoutInput {
  /** 每个字符的字形前进宽度（与半径同一单位，调用方用场景像素）。 */
  widthsPx: readonly number[]
  /** 字符之间的额外间距（毫米换算后的像素）。 */
  gapPx?: number
  /** 弧度（度）；缺省或 0 都按 360° 整圆处理。 */
  extentDeg?: number
  /** 字身高度（与半径同一单位）：自动半径时给内圈留出字形高度，避免相邻字的内侧相互挤压。 */
  heightPx?: number
  /** 起始角度（度）；0° 对应正上方。 */
  angleDeg?: number
  /** 显式半径；0/缺省按文字总宽度自动计算，使文字刚好铺满所设弧度。 */
  radiusPx?: number
  direction?: 'cw' | 'ccw'
}

export interface ArcTextCharPlacement {
  xPx: number
  yPx: number
  /** 字符所处的圆心角（度，屏幕坐标系：-90° 为正上方）。 */
  angleDeg: number
}

export interface ArcTextLayout {
  radiusPx: number
  placements: ArcTextCharPlacement[]
}

/**
 * 圆形 / 弧形文字排布：
 * - 按每个字符的字宽在弧长上顺序排布（不是等角度均分），宽窄混排也不挤压；
 * - 整圆（360°）首尾字符按同一个字距间隔，不会叠在同一个角度上；
 * - 半径未指定时按「文字总宽 = 所设弧度对应的弧长」自动计算，文字刚好绕满一圈/一段弧，
 *   不再沿用对象框宽度导致半圆被拉得又大又稀。
 */
export function layoutArcText(input: ArcTextLayoutInput): ArcTextLayout {
  const widths = input.widthsPx.map((width) => Math.max(0, width))
  const count = widths.length
  const rawExtent = input.extentDeg ?? DEFAULT_ARC_EXTENT_DEG
  const extent = !Number.isFinite(rawExtent) || rawExtent === 0
    ? DEFAULT_ARC_EXTENT_DEG
    : Math.min(360, Math.max(1, rawExtent))
  const fullCircle = extent >= 360 - 1e-6
  const gap = Math.max(0, input.gapPx ?? 0)
  const angle = input.angleDeg ?? 0
  const direction = input.direction === 'ccw' ? -1 : 1
  if (!count) return { radiusPx: Math.max(0, input.radiusPx ?? 0), placements: [] }

  const totalWidth = widths.reduce((sum, width) => sum + width, 0)
  // 整圆在首尾之间也保留一个间距，其余弧度只在字符之间留间距。
  const contentSpan = totalWidth + gap * (fullCircle ? count : Math.max(0, count - 1))
  const extentRad = (extent * Math.PI) / 180
  // 自动半径：字号高度的一半 + 按字宽铺满弧度所需半径。字形沿切向旋转后内圈半径变小，
  // 留出半字高后，相邻字符的内侧边仍按字宽间隔，不会挤在一起。
  const clearance = Math.max(0, input.heightPx ?? 0) / 2
  const fittedRadius = contentSpan / extentRad + clearance
  const radiusPx = input.radiusPx && input.radiusPx > 0
    ? input.radiusPx
    : count === 1 ? 0 : Math.max(0.1, fittedRadius)
  const placements: ArcTextCharPlacement[] = []
  let cursor = 0
  for (let i = 0; i < count; i += 1) {
    let fraction: number
    if (fullCircle) {
      if (i > 0) cursor += widths[i - 1] / 2 + gap + widths[i] / 2
      fraction = contentSpan > 0 ? cursor / contentSpan : 0
    } else {
      const center = cursor + widths[i] / 2
      fraction = contentSpan > 0 ? center / contentSpan : i / Math.max(1, count - 1)
      cursor += widths[i] + gap
    }
    const charAngle = fullCircle
      // 整圆从起始角度开始依次排布（0° 即正上方），首尾自然衔接。
      ? angle - 90 + fraction * extent * direction
      : angle - 90 + (fraction - 0.5) * extent * direction
    const radians = (charAngle * Math.PI) / 180
    placements.push({
      xPx: radiusPx * Math.cos(radians),
      yPx: radiusPx * Math.sin(radians),
      angleDeg: charAngle
    })
  }
  return { radiusPx, placements }
}
