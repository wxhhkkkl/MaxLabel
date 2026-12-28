import { describe, expect, it } from 'vitest'
import { DEFAULT_ARC_EXTENT_DEG } from '@shared/domain/objects'
import { layoutArcText } from '@shared/print/arcText'

const widths = (count: number, width = 10) => Array.from({ length: count }, () => width)

describe('圆形文字排布', () => {
  it('默认按整圆 360° 排布，首尾不重叠', () => {
    expect(DEFAULT_ARC_EXTENT_DEG).toBe(360)
    const layout = layoutArcText({ widthsPx: widths(8) })
    expect(layout.placements).toHaveLength(8)
    // 自动半径：文字总宽刚好绕满一圈 → r = W / 2π。
    expect(layout.radiusPx).toBeCloseTo(80 / (2 * Math.PI), 6)
    // 第一个字符在正上方（-90°），依次顺时针，相邻角度间隔 = 360/8 = 45°。
    const angles = layout.placements.map((p) => p.angleDeg)
    expect(angles[0]).toBeCloseTo(-90, 6)
    for (let i = 1; i < angles.length; i += 1) {
      expect(angles[i] - angles[i - 1]).toBeCloseTo(45, 6)
    }
    // 最后一个字符与第一个字符之间同样留一个 45° 间隔，不能叠在同一个位置。
    expect(angles[angles.length - 1] - angles[0]).toBeCloseTo(315, 6)
    const first = layout.placements[0]
    const last = layout.placements[layout.placements.length - 1]
    expect(Math.hypot(first.xPx - last.xPx, first.yPx - last.yPx)).toBeGreaterThan(8)
  })

  it('弧度为 0 时按 360° 整圆处理，与默认整圆排布一致', () => {
    const zero = layoutArcText({ widthsPx: widths(8), extentDeg: 0 })
    const full = layoutArcText({ widthsPx: widths(8), extentDeg: 360 })
    expect(zero.radiusPx).toBeCloseTo(full.radiusPx, 6)
    expect(zero.placements.map((p) => p.angleDeg)).toEqual(full.placements.map((p) => p.angleDeg))
    expect(zero.placements.map((p) => [p.xPx, p.yPx])).toEqual(full.placements.map((p) => [p.xPx, p.yPx]))
  })

  it('按每个字符的实际字宽排布，宽窄混排不挤压', () => {
    // 一个宽字符夹在窄字符中间，相邻中心距随字宽调整；整圈仍首尾等距。
    const mixed = [10, 30, 10]
    const layout = layoutArcText({ widthsPx: mixed })
    const angles = layout.placements.map((p) => p.angleDeg)
    const gap01 = angles[1] - angles[0]
    const gap12 = angles[2] - angles[1]
    // 宽字符两侧的中心距都是 (10+30)/2=20，相等；窄字符首尾之间是 (10+10)/2=10。
    expect(gap01).toBeCloseTo(gap12, 6)
    const cycle = mixed.reduce((a, b) => a + b, 0)
    expect(layout.radiusPx).toBeCloseTo(cycle / (2 * Math.PI), 6)
    const wrapGap = 360 - (angles[2] - angles[0])
    expect(gap01 + gap12 + wrapGap).toBeCloseTo(360, 6)
    expect(gap01).toBeGreaterThan(wrapGap)
  })

  it('部分弧度首尾字符落在所设弧度内，字间距参与弧长', () => {
    const layout = layoutArcText({ widthsPx: widths(5), extentDeg: 180, gapPx: 2 })
    // 弧长 = 5×10 + 4×2 = 58；180° → r = 58/π。
    expect(layout.radiusPx).toBeCloseTo(58 / Math.PI, 6)
    const angles = layout.placements.map((p) => p.angleDeg)
    // 起始边/结束边正好在 180° 弧的两端，字符中心对称分布在顶部两侧。
    expect(angles[0]).toBeGreaterThan(-180)
    expect(angles[angles.length - 1]).toBeLessThan(0)
    expect(angles[0] + angles[angles.length - 1]).toBeCloseTo(-180, 6)
  })

  it('显式半径优先，方向可反向，单字符居中在起始角', () => {
    const explicit = layoutArcText({ widthsPx: widths(3), radiusPx: 50 })
    expect(explicit.radiusPx).toBe(50)
    const ccw = layoutArcText({ widthsPx: widths(3), direction: 'ccw' })
    expect(ccw.placements[1].angleDeg).toBeLessThan(ccw.placements[0].angleDeg)
    const single = layoutArcText({ widthsPx: [10], extentDeg: 180, angleDeg: 45 })
    expect(single.placements[0].angleDeg).toBeCloseTo(45 - 90, 6)
  })

  it('自动半径给字形高度留出内圈余量，避免相邻字内侧重叠', () => {
    const layout = layoutArcText({ widthsPx: widths(8), heightPx: 40 })
    // 外接字宽铺满圆周所需的半径 (80 / 2π) 再加半字高 20。
    expect(layout.radiusPx).toBeCloseTo(80 / (2 * Math.PI) + 20, 6)
    const withExplicit = layoutArcText({ widthsPx: widths(8), heightPx: 40, radiusPx: 25 })
    expect(withExplicit.radiusPx).toBe(25)
  })
})
