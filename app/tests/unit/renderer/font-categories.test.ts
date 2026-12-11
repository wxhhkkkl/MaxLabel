import { describe, expect, it } from 'vitest'
import { initialFontCategory, printerFontNotice, printerFontOptions, supportsPrinterFont } from '@/features/object-properties/fontCategories'

describe('字体类别 → 字体清单', () => {
  it('TSPL 驱动列出 Font0–Font8 与跨品牌固件字库', () => {
    expect(printerFontOptions('tspl')).toEqual([
      'Font0', 'Font1', 'Font2', 'Font3', 'Font4', 'Font5', 'Font6', 'Font7', 'Font8',
      'TSS16.BF2', 'TSS24.BF2', 'TST24.BF2', 'ROMAN.TTF'
    ])
  })

  it('ZPL 驱动列出 A–Z 与 0–9', () => {
    const options = printerFontOptions('zpl')
    expect(options).toHaveLength(36)
    expect(options[0]).toBe('A')
    expect(options[25]).toBe('Z')
    expect(options[26]).toBe('0')
    expect(options[35]).toBe('9')
    expect(options).not.toContain('Font0')
  })

  it('EPL 驱动列出内建字库 1–6', () => {
    expect(printerFontOptions('epl')).toEqual(['1', '2', '3', '4', '5', '6'])
  })

  it('TPCL 驱动列出内建字库 A–R', () => {
    expect([...printerFontOptions('tpcl')].sort()).toEqual([...'ABCDEFGHIJKLMNOPQR'].sort())
  })

  it('SATO 驱动列出 SBPL 字库，PGL 列出 OCR-A/OCR-B', () => {
    expect(printerFontOptions('sato')).toEqual(['U', 'S', 'M', 'WB', 'WL', 'XB', 'XL', 'XM', 'XS', 'XU', 'OA', 'OB'])
    expect(printerFontOptions('pgl')).toEqual(['OA', 'OB'])
  })

  it('BPLA 驱动列出点阵 0–8 与字体 9 的 Courier/ASD 代号', () => {
    expect(printerFontOptions('bpla')).toEqual([
      '0', '1', '2', '3', '4', '5', '6', '7', '8',
      '000', '001', '002', '003', '004', '005', '006', '007',
      'P06', 'P08', 'P10', 'P12', 'P14', 'P18'
    ])
  })

  it('CPCL 驱动列出 Font0–Font7', () => {
    expect(printerFontOptions('cpcl')).toEqual([
      'Font0', 'Font1', 'Font2', 'Font3', 'Font4', 'Font5', 'Font6', 'Font7'
    ])
  })

  it('ESC-POS 列出 EPOS Font 0/1/3；未指定驱动时没有内建字库', () => {
    expect(printerFontOptions('escpos')).toEqual(['0', '1', '3'])
    expect(printerFontOptions(undefined)).toEqual([])
  })

  it('已绑定打印机字体的文本初始类别为「打印机自建」，否则为「系统」', () => {
    expect(initialFontCategory('Font3')).toBe('printer')
    expect(initialFontCategory('A')).toBe('printer')
    expect(initialFontCategory(undefined)).toBe('system')
    expect(initialFontCategory('')).toBe('system')
  })

  it('二维条码整码按位图输出，不支持打印机内建字体', () => {
    expect(supportsPrinterFont('code128')).toBe(true)
    expect(supportsPrinterFont('ean13')).toBe(true)
    expect(supportsPrinterFont('qrcode')).toBe(false)
    expect(supportsPrinterFont('datamatrix')).toBe(false)
    expect(supportsPrinterFont('pdf417')).toBe(false)
    expect(supportsPrinterFont('hanxin')).toBe(false)
  })

  it('Windows 驱动端口下打印机内建字体不生效，提示换直连端口', () => {
    expect(printerFontNotice('driver', 'tspl')).toBe('driver-port')
    expect(printerFontNotice('driver', 'zpl')).toBe('driver-port')
  })

  it('指令直连端口（TCP / USB / COM / 蓝牙 / 云盒 / 文件）按驱动给字库', () => {
    expect(printerFontNotice('tcp', 'tspl')).toBe('ready')
    expect(printerFontNotice('usb', 'zpl')).toBe('ready')
    expect(printerFontNotice('com', 'tspl')).toBe('ready')
    expect(printerFontNotice('file', 'tspl')).toBe('ready')
  })

  it('直连端口按驱动给字库；未指定驱动时单独提示', () => {
    expect(printerFontNotice('tcp', 'cpcl')).toBe('ready')
    expect(printerFontNotice('tcp', 'escpos')).toBe('ready')
    expect(printerFontNotice('tcp', undefined)).toBe('no-builtin-fonts')
  })
})
