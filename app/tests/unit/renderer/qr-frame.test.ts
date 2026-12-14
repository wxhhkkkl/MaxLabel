import { describe, expect, it } from 'vitest'
import { loadBwip } from '@/editor/barcode'
import { qrCodeSideMm, qrCodeSideMmSync, qrXSizeForFrame, qrXSizeForFrameSync } from '@/features/object-properties/qrFrame'

const chinese = '蜂蜜酒：美容养颜  强身补肾以天然蜂蜜为主要原料，用传统低温发酵方法，经两月以上自然酿制而成。地址：北京市紫竹院路39号华澳中心22层 电话：4000-987-360'

describe('二维码对象框 = 模组数 × X 尺寸', () => {
  it('QR：21 模组 × 10mil 在 203dpi 取整为 2 点/模组 ≈ 5.26mm', async () => {
    expect(await qrCodeSideMm('qrcode', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 })).toBeCloseTo(5.26, 2)
  })

  it('固定宽度 / 非矩阵码 / 空文本无法确定框尺寸', async () => {
    expect(await qrCodeSideMm('qrcode', '1234567890', { xSizeFixed: true })).toBeNull()
    expect(await qrCodeSideMm('code128', '1234567890', { xSizeMil: 10 })).toBeNull()
    expect(await qrCodeSideMm('qrcode', '   ', { xSizeMil: 10 })).toBeNull()
  })

  it('Data Matrix：12 模组 × 10mil 在 203dpi 取整为 2 点/模组 = 3mm', async () => {
    expect(await qrCodeSideMm('datamatrix', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 })).toBeCloseTo(3, 2)
  })

  it('汉信码：23 模组 × 10mil 在 203dpi 取整为 2 点/模组 = 5.76mm', async () => {
    expect(await qrCodeSideMm('hanxin', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 })).toBeCloseTo(23 * 2 / (203 / 25.4), 2)
    await loadBwip()
    const sync = qrCodeSideMmSync('hanxin', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 })
    expect(sync).toBeCloseTo(23 * 2 / (203 / 25.4), 2)
  })

  it('Data Matrix 改对象框时同样反算 X：框 10mm、12 模组 → 7 点/模组，码区 10.51mm', async () => {
    const x = await qrXSizeForFrame('datamatrix', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 }, 10, 203)
    expect(x?.xSizeMm).toBeCloseTo(7 / (203 / 25.4), 3)
    expect(await qrCodeSideMm('datamatrix', '1234567890', x ? { ...x } : undefined, 203)).toBeCloseTo(10.51, 2)
  })

  it('中文 ANSI 文本按 GBK 模组数计算（45 模组，16.67mil 取整为 3 点/模组）', async () => {
    const side = await qrCodeSideMm('qrcode', chinese, { xSizeMil: 16.67, xSizeMm: 0.423, eclevel: 'L' })
    expect(side).toBeCloseTo(45 * 3 / (203 / 25.4), 2)
  })

  it('bwip 已加载时提供同步版本（对话框切换码制/改 X 立即生效）', async () => {
    await loadBwip()
    expect(qrCodeSideMmSync('qrcode', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 })).toBeCloseTo(5.26, 2)
  })

  it('改对象框宽高时反算 X：框 10mm、21 模组 → 4 点/模组，码区回到 10.51mm', async () => {
    const x = await qrXSizeForFrame('qrcode', '1234567890', { xSizeMil: 10, xSizeMm: 0.254 }, 10, 203)
    expect(x?.xSizeMm).toBeCloseTo(4 / (203 / 25.4), 3)
    expect(await qrCodeSideMm('qrcode', '1234567890', x ? { ...x } : undefined, 203)).toBeCloseTo(10.51, 1)
  })

  it('固定宽度的二维码改框时转为具体 X，码区仍会跟框走', async () => {
    const x = qrXSizeForFrameSync('qrcode', '1234567890', { xSizeFixed: true }, 10, 203)
    expect(x?.xSizeMm).toBeCloseTo(4 / (203 / 25.4), 3)
  })
})
