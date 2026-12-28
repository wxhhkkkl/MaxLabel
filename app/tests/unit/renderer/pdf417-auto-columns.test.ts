import { describe, expect, it } from 'vitest'
import { loadBwip, toBwipOptions } from '@/editor/barcode'

type RawResult = Array<{ pixx?: number; pixy?: number }>

function aspect(bwip: Awaited<ReturnType<typeof loadBwip>>, text: string, options: Record<string, unknown>): number {
  const raw = (bwip as unknown as { raw: (options: Record<string, unknown>) => RawResult }).raw({
    bcid: 'pdf417',
    text,
    ...options
  })
  const width = raw[0]?.pixx ?? 0
  const height = raw[0]?.pixy ?? 0
  return width / height
}

describe('PDF417 自动列数（LabelShop 2:1）', () => {
  it('10 位数字 + 手动纠错 2：自动列数使宽高比接近 2:1', async () => {
    const bwip = await loadBwip()
    const options = toBwipOptions('pdf417', '1234567890', {
      barcodeOptions: { eclevel: '2' },
      bwipjs: bwip
    })
    expect(options.columns).toBe(1)
    // 固定纠错级别必须一起传，否则 BWIPP 会按矩阵容量调整级别，比例也随之变化。
    const ratio = aspect(bwip, '1234567890', { ...options, fixedeclevel: true, rowmult: 3 })
    expect(ratio).toBeGreaterThan(1.9)
    expect(ratio).toBeLessThan(2.2)
  })

  it('手动列数优先于自动列数', async () => {
    const bwip = await loadBwip()
    const options = toBwipOptions('pdf417', '1234567890', {
      barcodeOptions: { pdf417Columns: 5 },
      bwipjs: bwip
    })
    expect(options.columns).toBe(5)
  })

  it('手动列数容量不足时回退自动列数，与 LabelShop 一样仍能出码', async () => {
    const bwip = await loadBwip()
    const options = toBwipOptions('pdf417', '1234567890', {
      barcodeOptions: { eclevel: '8', pdf417Columns: 3, pdf417Rows: 3 },
      bwipjs: bwip
    })
    // 纠错级别 8 需要 512 个纠错码字，3 列超过 90 层上限 → 自动放宽到能容下的列数。
    expect(typeof options.columns).toBe('number')
    expect(Number(options.columns)).toBeGreaterThanOrEqual(6)
    expect(options.eclevel).toBe('8')
    expect(options.fixedeclevel).toBe(true)
    const raw = (bwip as unknown as { raw: (o: Record<string, unknown>) => RawResult }).raw({
      bcid: 'pdf417', text: '1234567890', ...options
    })
    expect(raw[0]?.pixx ?? 0).toBeGreaterThan(0)
    expect(raw[0]?.pixy ?? 0).toBeGreaterThan(0)
  })

  it('容量可行的手动列数仍然优先', async () => {
    const bwip = await loadBwip()
    const options = toBwipOptions('pdf417', '1234567890', {
      barcodeOptions: { eclevel: '0', pdf417Columns: 5 },
      bwipjs: bwip
    })
    expect(options.columns).toBe(5)
  })

  it('大数据（超过 1 行时改试多列探测）也能得到 2:1 附近的形状', async () => {
    const bwip = await loadBwip()
    const text = '9'.repeat(500)
    const options = toBwipOptions('pdf417', text, { bwipjs: bwip })
    expect(typeof options.columns).toBe('number')
    const ratio = aspect(bwip, text, { ...options, rowmult: 3 })
    expect(ratio).toBeGreaterThan(1.7)
    expect(ratio).toBeLessThan(2.3)
  })
})
