import { describe, expect, it } from 'vitest'
import { printerFontCatalog, printerFontDisplayFamily, printerFontEntry } from '@shared/print/printerFontCatalog'
import { printerFontLabel, printerFontOptions } from '@/features/object-properties/fontCategories'
import { printerFontPreviewStyle } from '@/features/object-properties/printerFontPreview'

describe('printer font catalog', () => {
  it('TSPL 目录包含跨品牌点阵字库和中文点阵字库', () => {
    const values = printerFontCatalog('tspl').map((entry) => entry.value)
    expect(values).toEqual(expect.arrayContaining(['Font0', 'Font8', 'TSS16.BF2', 'TSS24.BF2', 'TST24.BF2', 'ROMAN.TTF']))
    expect(printerFontEntry('tss24.bf2', 'tspl', 'Gprinter')?.label).toBe('GP TSS24')
    expect(printerFontEntry('TSS24.BF2', 'tspl')?.chinese).toBe(true)
  })

  it('打印机字体映射到模拟显示字体', () => {
    expect(printerFontDisplayFamily('Font4', 'tspl')).toBe('Courier New')
    expect(printerFontDisplayFamily('TSS24.BF2', 'tspl')).toBe('宋体')
    expect(printerFontDisplayFamily('TST24.BF2', 'tspl')).toBe('宋体')
    expect(printerFontDisplayFamily('ROMAN.TTF', 'tspl')).toBe('Arial')
    expect(printerFontDisplayFamily('OA', 'sato')).toBe('Courier New')
    expect(printerFontDisplayFamily('OB', 'pgl')).toBe('OCR-B-10 BT')
    expect(printerFontDisplayFamily('A', 'zpl')).toBe('Courier New')
    // 无驱动上下文时单字母有多种含义，不硬映射。
    expect(printerFontDisplayFamily('A')).toBeNull()
  })

  it.each([
    ['Font1', 'tspl', 'TSC', 'Arial'],
    ['Font1', 'tspl', 'Gprinter', 'Courier New'],
    ['Font0', 'tspl', 'XPrinter', 'Arial'],
    ['TST24.BF2', 'tspl', 'XPrinter', '宋体'],
    ['A', 'zpl', 'Zebra', 'Courier New'],
    ['A', 'zpl', 'GoDEX', 'Arial'],
    ['A', 'tpcl', 'TOSHIBA-TEC', 'Times New Roman'],
    ['K', 'tpcl', 'TOSHIBA-TEC', 'Arial'],
    ['O', 'tpcl', 'TOSHIBA-TEC', 'Courier New'],
    ['XB', 'sato', 'SATO', 'Arial'],
    ['OB', 'sato', 'SATO', 'OCR-B-10 BT'],
    ['6', 'epl', 'Postek', '宋体'],
    ['8', 'bpla', 'SNBC', 'OCR-B-10 BT']
  ] as const)('%s / %s / %s uses %s in the catalog and the font sample', (value, driver, brand, family) => {
    expect(printerFontDisplayFamily(value, driver, brand)).toBe(family)
    expect(printerFontPreviewStyle(value, driver, 16, brand)?.fontFamily).toBe(family)
  })

  it('字体页选项追加目录字库且不重复', () => {
    const options = printerFontOptions('tspl')
    expect(options).toEqual(expect.arrayContaining(['Font0', 'TSS24.BF2', 'TST24.BF2']))
    expect(new Set(options.map((value) => value.toLowerCase())).size).toBe(options.length)
  })

  it('按打印机品牌过滤字库（对标 LabelShop 的按机型清单）', () => {
    expect(printerFontOptions('tspl', 'Gprinter')).toEqual([
      'Font1', 'Font2', 'Font3', 'Font4', 'Font5', 'Font6', 'Font7', 'Font8', 'TSS24.BF2'
    ])
    expect(printerFontLabel('Font4', 'tspl', 'Gprinter')).toBe('GP Font 4')
    expect(printerFontLabel('Font4', 'tspl')).toContain('Font4')
    expect(printerFontOptions('zpl', 'Zebra')).toEqual([...'ABCDFG', '0', 'H', 'E'])
    expect(printerFontOptions('tpcl', 'TOSHIBA-TEC')).toHaveLength(18)
    expect(printerFontOptions('epl', 'Postek')).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(printerFontOptions('cpcl', 'ZICOX')).toEqual(['16', '24'])
    expect(printerFontDisplayFamily('TSS24.BF2', 'tspl', 'Gprinter')).toBe('宋体')
  })

  it('中文点阵字库的示例按对象字号用宋体显示', () => {
    expect(printerFontPreviewStyle('TSS24.BF2', 'tspl', 12)).toMatchObject({
      fontFamily: '宋体',
      fontSizePx: 12,
      scaleX: 1,
      chinese: true
    })
  })
})
