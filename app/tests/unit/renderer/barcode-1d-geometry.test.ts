import { describe, expect, it } from 'vitest'
import { oneDimHumanTextOrigin, oneDimensionalGrid } from '@/editor/barcode'
import { barcodeObject } from '../../helpers/color'

const MM_PER_INCH = 25.4
const FONT_8PT = (8 * MM_PER_INCH) / 72

describe('一维码打印点几何', () => {
  it('按 X 尺寸取整到打印点：13.33mil @203dpi = 3 点/模组', () => {
    const grid = oneDimensionalGrid(224, 13.33 * 0.0254, 10, 203 / 25.4)
    expect(grid).toMatchObject({ modules: 224, moduleDots: 3, widthDots: 672, heightDots: 80 })
  })

  it('10mil @203dpi = 2 点/模组，码宽随模块数变化', () => {
    const grid = oneDimensionalGrid(90, 10 * 0.0254, 10, 203 / 25.4)
    expect(grid).toMatchObject({ modules: 90, moduleDots: 2, widthDots: 180, heightDots: 80 })
  })

  it('固定宽度时宽度由对象框决定，源图仍按 1 像素/模组编码', () => {
    const grid = oneDimensionalGrid(224, 13.33 * 0.0254, 10, 203 / 25.4, 40)
    expect(grid.moduleDots).toBe(3)
    expect(grid.widthDots).toBe(320)
    expect(grid.sourceScale).toBe(1)
  })
})

describe('一维码人读文字的打印原点', () => {
  it('下方文字接在原生柱体底部 + 垂直偏移，横向居中在条码区', () => {
    const bar = barcodeObject({
      x: 12.67,
      y: 43.29,
      w: 75.53,
      h: 14.1,
      showText: true,
      fontSize: FONT_8PT,
      barcodeAlign: 'left',
      barcodeOptions: { humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 1 }
    })
    const origin = oneDimHumanTextOrigin(bar, 84.06, 19.14)
    // 柱体 = 14.1 - (8pt×1.1 + 1mm) = 9.996mm；文字顶 = 43.29 + 9.996 + 1
    expect(origin.yMm).toBeCloseTo(54.286, 2)
    // 条码区从对象左边缘起、宽 84.06mm，文字在码区居中
    expect(origin.xMm).toBeCloseTo(12.67 + (84.06 - 19.14) / 2, 2)
  })

  it('未显式设置对齐时按 LabelShop 的「左齐」取对象左边缘', () => {
    const bar = barcodeObject({ x: 8, y: 10, w: 50, h: 8, showText: true, barcodeOptions: { humanAlign: 'left' } })
    expect(oneDimHumanTextOrigin(bar, 30, 10).xMm).toBeCloseTo(8, 6)
  })

  it('人读文字在上方时从对象框顶部开始', () => {
    const bar = barcodeObject({ x: 8, y: 10, w: 50, h: 8, showText: true, barcodeOptions: { humanPosition: 'above', humanAlign: 'left' } })
    expect(oneDimHumanTextOrigin(bar, 30, 10).yMm).toBeCloseTo(10, 6)
  })

  it('右对齐时文字右边贴住条码区右边', () => {
    const bar = barcodeObject({
      x: 8,
      y: 10,
      w: 50,
      h: 8,
      showText: true,
      barcodeAlign: 'right',
      barcodeOptions: { humanAlign: 'right', humanOffsetMm: 0 }
    })
    expect(oneDimHumanTextOrigin(bar, 30, 10).xMm).toBeCloseTo(8 + 50 - 10, 6)
  })
})
