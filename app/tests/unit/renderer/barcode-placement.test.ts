// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { barcodePlacement, makeObject } from '@/rendering/fabricObjects'
import { BARCODE_PIXELS_PER_MM } from '@/editor/barcode'
import { barcodeObject } from '../../helpers/color'

/** 96dpi 下 1mm 对应的画布像素 */
const SC = 96 / 25.4
/** bwip-js 以固定的像素/毫米尺度生成，1mm = BARCODE_PIXELS_PER_MM 像素 */
const natural = (mm: number) => mm * BARCODE_PIXELS_PER_MM

describe('条形码摆位', () => {
  it('一维码高度恒定：数据变长不再把整条压矮', () => {
    const obj = barcodeObject({ h: 10 })
    const short = barcodePlacement(obj, SC, 400, natural(10))
    const long = barcodePlacement(obj, SC, 2000, natural(10))

    expect(short.scaleY).toBeCloseTo(long.scaleY, 6)
    // 画出来的高度就是对象高度，与数据长短无关
    expect(short.scaleY * natural(obj.h)).toBeCloseTo(obj.h * SC, 3)
  })

  it('未显式设置对齐时按 LabelShop 的「左齐」摆位', () => {
    const obj = barcodeObject({ h: 10 })
    const placement = barcodePlacement(obj, SC, natural(30), natural(10))
    expect(placement.left).toBeCloseTo(obj.x * SC, 6)
  })

  it('一维码变长后靠对齐摆位，允许超出对象框（与实际打印一致）', () => {
    const obj = barcodeObject({ h: 10, barcodeAlign: 'left' })
    const longWidth = natural(80)
    const placement = barcodePlacement(obj, SC, longWidth, natural(10))

    expect(placement.left).toBeCloseTo(obj.x * SC, 6)
    expect(longWidth * placement.scaleX).toBeGreaterThan(obj.w * SC)
  })

  it('右对齐时条码右边缘贴住对象框右边缘', () => {
    const obj = barcodeObject({ h: 10, barcodeAlign: 'right' })
    const placement = barcodePlacement(obj, SC, 600, natural(10))

    expect(placement.left + 600 * placement.scaleX).toBeCloseTo((obj.x + obj.w) * SC, 3)
  })

  it('「X 尺寸 = 固定宽度」时按对象框宽度等比缩放', () => {
    const obj = barcodeObject({ h: 10, w: 40, barcodeOptions: { xSizeFixed: true } } as never)
    const placement = barcodePlacement(obj, SC, 2000, natural(10))
    // 超宽时缩到刚好占满框宽
    expect(2000 * placement.scaleX).toBeCloseTo(obj.w * SC, 3)
    expect(natural(10) * placement.scaleY).toBeCloseTo(obj.h * SC, 3)
  })

  it('二维码按对象框高度 1:1 绘制：码区占满框，人读文字在框外溢出', () => {
    const obj = barcodeObject({ symbology: 'qrcode', w: 20, h: 20 })
    // 图片 = 20mm 的码 + 下方更宽的供人识读文字
    const symbolPx = natural(20)
    const imagePx = symbolPx + 160
    const placement = barcodePlacement(obj, SC, imagePx, symbolPx + 100, symbolPx)

    expect(placement.originY).toBe('top')
    expect(placement.scaleX).toBeCloseTo(SC / BARCODE_PIXELS_PER_MM, 6)
    expect(placement.scaleY).toBeCloseTo(placement.scaleX, 6)
    expect(symbolPx * placement.scaleX).toBeCloseTo(obj.h * SC, 3)
    expect(placement.top).toBeCloseTo(obj.y * SC, 6)
    // 码区水平居中在对象框里（图片比码区宽出来的部分不影响居中）
    const symbolCenter = placement.left + imagePx * placement.scaleX / 2
    expect(symbolCenter).toBeCloseTo((obj.x + obj.w / 2) * SC, 3)
  })

  it('二维码 X 尺寸取整略超对象框时按码区 1:1 落位，不缩回框内', () => {
    const obj = barcodeObject({ symbology: 'qrcode', w: 15, h: 15 })
    const codePx = natural(15.76)
    const placement = barcodePlacement(obj, SC, codePx, codePx, codePx)

    expect(placement.scaleX).toBeCloseTo(SC / BARCODE_PIXELS_PER_MM, 6)
    expect(codePx * placement.scaleX / SC).toBeCloseTo(15.76, 2)
    // 居中对齐：码区中心 = 对象框中心；码区顶部 = 对象框顶部
    expect(placement.left + codePx * placement.scaleX / 2).toBeCloseTo((obj.x + obj.w / 2) * SC, 3)
    expect(placement.top).toBeCloseTo(obj.y * SC, 6)
  })

  it('驱动 SVG 矢量片段与画布一样从对象框顶部开始，不从中心往下画', async () => {
    for (const showText of [false, true]) {
      const obj = barcodeObject({ h: 6, showText, symbology: 'code128' })
      const made = await makeObject(obj, SC, { vectorBarcodes: 'svg', barcodePrintDpi: 203, output: true })
      expect(made).not.toBeNull()
      // SVG 模式下对象没有宽高，fabric 不会补 originY 的半高；落位必须显式减掉半个片段高。
      expect(made!.top).toBeCloseTo(obj.y * SC, 1)
    }
  })

  it('二维码在编辑画布与 SVG 驱动打印使用同一落位', async () => {
    const obj = barcodeObject({ symbology: 'qrcode', x: 19.5, y: 12.2, w: 7, h: 7, showText: false } as never)
    const options = { barcodePrintDpi: 203, output: true } as const
    const canvas = await makeObject(obj, SC, { ...options, vectorBarcodes: 'canvas' })
    const svg = await makeObject(obj, SC, { ...options, vectorBarcodes: 'svg' })
    expect(canvas).not.toBeNull()
    expect(svg).not.toBeNull()
    expect(canvas!.left).toBeCloseTo(svg!.left, 6)
    expect(canvas!.top).toBeCloseTo(svg!.top, 6)
  })

  it('Data Matrix 在 SVG 驱动和画布编辑的可见顶边都在对象框顶部', async () => {
    const obj = barcodeObject({ symbology: 'datamatrix', x: 19.5, y: 12.2, w: 7, h: 7, barcodeOptions: { xSizeMm: 0.35 } } as never)
    for (const vectorBarcodes of ['svg', 'canvas'] as const) {
      const made = await makeObject(obj, SC, { vectorBarcodes, barcodePrintDpi: 203, nativeTextDpi: 203, output: true })
      expect(made).not.toBeNull()
      // 矩阵码现在统一走位图点阵（originY=top）；矢量片段仍是中心原点，需要减半高。
      const visualTop = made!.top! - (made!.originY === 'top' ? 0 : (made!.height ?? 0) * (made!.scaleY ?? 1) / 2)
      // 打印通路的落位会对齐到打印机整数点：203dpi 下最多差半个点（0.0625mm）。
      const halfDotPx = (SC * 25.4 / 203) / 2
      expect(Math.abs(visualTop - obj.y * SC)).toBeLessThanOrEqual(halfDotPx + 0.01)
    }
  })

  it('画布编辑模式仍按对象框中心落位，不套用 SVG 的半高补偿', async () => {
    const obj = barcodeObject({ h: 6, showText: true, symbology: 'code128' })
    const made = await makeObject(obj, SC, { vectorBarcodes: 'canvas', barcodePrintDpi: 203, output: true })
    expect(made).not.toBeNull()
    expect(made!.top).toBeCloseTo((obj.y + obj.h / 2) * SC, 6)
  })

  it('二维码文字在上方时，码区顶部仍钉在对象框顶部', () => {
    const obj = barcodeObject({ symbology: 'qrcode', w: 20, h: 20, barcodeOptions: { humanPosition: 'above' } })
    const symbolPx = natural(20)
    const imageHeight = symbolPx + 80
    const placement = barcodePlacement(obj, SC, symbolPx + 100, imageHeight, symbolPx)
    // 码区在图片底部：图片底边 = 对象框顶部 + 码高
    const imageBottom = placement.top + imageHeight * placement.scaleX
    expect(imageBottom).toBeCloseTo((obj.y + 20) * SC, 3)
  })
})
