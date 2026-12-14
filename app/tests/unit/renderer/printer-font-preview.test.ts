// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { printerFontMetrics, printerFontPreviewStyle, printerFontSpec } from '@/features/object-properties/printerFontPreview'
import { makeObject, withPrinterDisplayFont } from '@/rendering/fabricObjects'
import type { TextObj } from '@shared/domain/objects'
import { printerConfig } from '../../helpers/factories'

/**
 * 打印机内建字体没法在浏览器里还原真实字形：示例区按公开的点阵规格做近似预览。
 * 这里锁定「字库 → 规格」映射和预览缩放，避免不同字库显示成一模一样。
 */
describe('打印机内建字体近似预览', () => {
  it('TSPL Font1-8 返回各自的点阵格宽/格高', () => {
    expect(printerFontMetrics('Font1', 'tspl')).toMatchObject({ widthDots: 8, heightDots: 12 })
    expect(printerFontMetrics('Font5', 'tspl')).toMatchObject({ widthDots: 32, heightDots: 48 })
    expect(printerFontSpec('Font1', 'tspl')).toBe('8×12')
  })

  it('TSPL Font0 是内建 8×12 点阵，与 Font1 同规格', () => {
    expect(printerFontMetrics('Font0', 'tspl')).toMatchObject({ widthDots: 8, heightDots: 12 })
    expect(printerFontPreviewStyle('Font0', 'tspl', 16)).not.toBeNull()
    expect(printerFontSpec('Font0', 'tspl')).toBe('8×12')
  })

  it('ZPL 字母字库按大写匹配，0 是可缩放字体（按对象字号预览）', () => {
    expect(printerFontMetrics('a', 'zpl')).toMatchObject({ widthDots: 5, heightDots: 9 })
    expect(printerFontSpec('X', 'zpl')).toBe('140×140')
    expect(printerFontPreviewStyle('0', 'zpl', 16)).toMatchObject({ fontFamily: 'Arial', fontSizePx: 16, scaleX: 1 })
  })

  it('CPCL / 未知字库没有取证规格：按目录字库显示名近似，不编造点阵预览', () => {
    expect(printerFontMetrics('Font1', 'cpcl')).toBeNull()
    const preview = printerFontPreviewStyle('Font1', undefined, 16)
    expect(preview?.fontFamily).toBe('Courier New')
    expect(preview?.fontSizePx).toBe(16)
    expect(preview?.scaleX).toBe(1)
  })

  it('预览字号随格高缩放并带上格宽/格高比', () => {
    const preview = printerFontPreviewStyle('Font1', 'tspl', 16)
    expect(preview?.fontSizePx).toBeCloseTo(12, 5)
    expect(preview?.scaleX).toBeCloseTo((8 / 12) / 0.6, 5)
    expect(preview?.fontFamily).toBe('Courier New')
    // 大字号字库被夹在预览框能容纳的上限
    expect(printerFontPreviewStyle('Font8', 'tspl', 34)?.fontSizePx).toBeLessThanOrEqual(48)
  })

  it('画布点阵字号按打印机的整数倍率取整，与 TSPL 输出一致', async () => {
    const base: TextObj = {
      id: 'text', type: 'text', x: 0, y: 0, w: 30, h: 6, rotation: 0, fontSize: 5,
      align: 'left', color: '#000', bold: false, fontFamily: 'Arial', printerFont: 'Font4',
      source: { kind: 'constant', value: 'AB' }
    }
    const printer = printerConfig({ driver: 'tspl', dpi: 203 })
    const dpm = 203 / 25.4
    // Font4 = 24×32：5mm @203dpi = 40 dots，32 × round(40/16) = 96 dots → 12.01mm。
    const font4 = await makeObject(base, 4, { printer })
    expect((font4 as { fontSize?: number }).fontSize).toBeCloseTo((96 / dpm) * 4, 4)
    // Font0 = 8×12：12 × round(40/12) = 36 dots → 4.50mm（不再固定按 12/16 缩放）。
    const font0 = await makeObject({ ...base, printerFont: 'Font0' }, 4, { printer })
    expect((font0 as { fontSize?: number }).fontSize).toBeCloseTo((36 / dpm) * 4, 4)
  })

  it('画布把毫米字间距换算成 fabric 的千分之一 em', async () => {
    const text: TextObj = {
      id: 'text', type: 'text', x: 0, y: 0, w: 20, h: 4, rotation: 0, fontSize: 4,
      align: 'left', color: '#000', bold: false, fontFamily: 'Arial', charSpacing: 2,
      source: { kind: 'constant', value: 'AB' }
    }
    const obj = await makeObject(text, 10, {})
    expect((obj as { charSpacing?: number }).charSpacing).toBeCloseTo(500, 5)
  })

  it('所有渲染路径换打印机字体时字号也按打印整数倍率缩放', () => {
    const text = { printerFont: 'Font5', fontFamily: 'Courier New', fontSize: 2.12 }
    const printer = printerConfig({ driver: 'tspl', dpi: 203 })
    const dpm = 203 / 25.4
    // 2.12mm → 17 dots；Font5 按 16 点基准 round(17/16)=1，48 点格高 → 48 dots ≈ 6mm。
    expect(withPrinterDisplayFont(text, printer).fontSize).toBeCloseTo(48 / dpm, 4)
    // 没有打印机上下文时沿用 heightDots/16 的模拟口径。
    expect(withPrinterDisplayFont(text).fontSize).toBeCloseTo(6.36, 4)
  })

  it('画布按当前设备显示旧模板中的同名固件字库', async () => {
    const text: TextObj = {
      id: 'text', type: 'text', x: 0, y: 0, w: 30, h: 6, rotation: 0, fontSize: 4,
      align: 'left', color: '#000', bold: false, fontFamily: '黑体', printerFont: 'Font1',
      source: { kind: 'constant', value: 'AB12' }
    }
    const tsc = await makeObject(text, 4, { printer: printerConfig({ profile: 'TSC' }) })
    const gp = await makeObject(text, 4, { printer: printerConfig({ profile: 'Gprinter' }) })
    expect(tsc).toMatchObject({ fontFamily: 'Arial' })
    expect(gp).toMatchObject({ fontFamily: 'Courier New' })
    expect(text).toMatchObject({ fontFamily: '黑体', printerFont: 'Font1' })
    const customFont = { ...text, printerFont: 'OEMCustom' }
    expect(withPrinterDisplayFont(customFont, printerConfig({ profile: 'TSC' }))).toBe(customFont)
  })
})
