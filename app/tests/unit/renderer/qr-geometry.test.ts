import { describe, expect, it } from 'vitest'
import { BARCODE_PIXELS_PER_MM, qrModuleGrid } from '@/editor/barcode'

const DPM_203 = 203 / 25.4
const DPM_300 = 300 / 25.4

/**
 * 二维码物理几何只有一份：码区 = 模组数 × 模组宽度。
 * 指定 X 尺寸时模组宽度 = X 尺寸，**始终按 X 照打**；自动/固定宽度时由对象框决定。
 * 静区不占对象框，由标签白底提供。
 */
describe('二维码物理几何（编辑器与打印共用）', () => {
  it('指定 X 尺寸时按整数打印点换算，码区 = 模组数 × X 尺寸', () => {
    const grid = qrModuleGrid(21, 10, 10, DPM_203, 0.254)

    expect(grid).toEqual({ modules: 21, moduleDots: 2, sideDots: 42 })
    expect(grid.sideDots / DPM_203).toBeCloseTo(5.25, 1)
  })

  it('自动 X 尺寸时用对象框能放下的最大整数模组铺满码区（静区不再占框）', () => {
    const grid = qrModuleGrid(21, 10, 10, DPM_203)

    expect(grid.moduleDots).toBe(3)
    expect(grid.sideDots).toBe(63)
  })

  it('X 尺寸取整后略超对象框时仍按 X 照打（与 LabelShop 一致）', () => {
    // 21 × round(0.5mm × 7.99) = 21×4 = 84 点；对象框 80 点，溢出 4 点 ≈ 0.5mm。
    const grid = qrModuleGrid(21, 10, 10, DPM_203, 0.5)

    expect(grid.moduleDots).toBe(4)
    expect(grid.sideDots).toBe(84)
  })

  it('X 尺寸大幅超出对象框也按 X 照打：对象框只是摆位框，不是打印边界', () => {
    // 21 × round(1.0mm × 7.99) = 21×8 = 168 点；对象框 80 点。
    const grid = qrModuleGrid(21, 10, 10, DPM_203, 1)

    expect(grid.moduleDots).toBe(8)
    expect(grid.sideDots).toBe(168)
  })

  it('编辑器与打印的码区物理尺寸同一口径（只差打印点取整）', () => {
    const print = qrModuleGrid(21, 10, 10, DPM_203, 0.254)
    const editor = qrModuleGrid(21, 10, 10, BARCODE_PIXELS_PER_MM, 0.254)
    const printMm = print.sideDots / DPM_203
    const editorMm = editor.sideDots / BARCODE_PIXELS_PER_MM

    expect(editorMm).toBeCloseTo(21 * 0.254, 2)
    expect(Math.abs(editorMm - printMm)).toBeLessThan(0.1)
  })

  it('非正方形对象框按较短边决定自动码区', () => {
    const grid = qrModuleGrid(21, 20, 12, DPM_203)

    expect(grid.sideDots).toBe(4 * 21)
    expect(grid.sideDots / DPM_203).toBeLessThan(12)
  })

  it('300dpi 下同一 X 尺寸按整数点取整', () => {
    const grid = qrModuleGrid(37, 13.89, 13.89, DPM_300, 14.78 * 0.0254)

    expect(grid.moduleDots).toBe(4)
    expect(grid.sideDots / DPM_300).toBeLessThan(13.89)
  })
})
