import { describe, expect, it } from 'vitest'
import { clampBarcodeHumanTextStyle, displayBarcodeText, eanHriInkTopOffsetPx, eanHriSpec, resolveBarcode } from '@/editor/barcode'

describe('CodaBar 起始符/终止符显示', () => {
  it('默认起始符和终止符都是 A', () => {
    const resolved = resolveBarcode('codabar', '1234', {})
    expect(resolved.text).toBe('A1234A')
    expect(displayBarcodeText('codabar', resolved.text, {})).toBe('A1234A')
  })

  it('关闭显示后只隐藏文字，编码仍带起始符/终止符', () => {
    const options = { codabarShowStartStop: false, codabarStart: 'c' as const, codabarStop: 'd' as const }
    const resolved = resolveBarcode('codabar', '1234', options)
    expect(resolved.text).toBe('C1234D')
    expect(displayBarcodeText('codabar', resolved.text, options)).toBe('1234')
  })

  it('其它码制不受该选项影响', () => {
    expect(displayBarcodeText('code128', 'ABC', { codabarShowStartStop: false })).toBe('ABC')
  })
})

describe('UPC-E 内容规范化', () => {
  it('6 位内容按 UPC-E 规范补前导 0，避免编码器拒绝', () => {
    expect(resolveBarcode('upce', '232485', {}).text).toBe('0232485')
  })

  it('LabelShop 语义：6 位全部当数据；7 位及以上丢弃首位，后 6 位当数据', () => {
    expect(resolveBarcode('upce', '0232485', {}).text).toBe('0232485')
    expect(resolveBarcode('upce', '1234567', {}).text).toBe('0234567')
    expect(resolveBarcode('upce', '1234567899999', {}).text).toBe('0234567')
    expect(resolveBarcode('upce', '04252614', {}).text).toBe('0425261')
  })

  it('人读文字：号制位固定 0，校验位按实际数据重算', () => {
    expect(displayBarcodeText('upce', '123456')).toBe('01234565')
    expect(displayBarcodeText('upce', '1234567')).toBe('02345673')
    expect(displayBarcodeText('upce', '425261')).toBe('04252614')
    expect(displayBarcodeText('upce', '0425261')).toBe('04252614')
    expect(displayBarcodeText('upce', '04252614')).toBe('04252614')
  })

  it('其它码制不受影响', () => {
    expect(resolveBarcode('code128', '232485', {}).text).toBe('232485')
  })
})

describe('定长数字码制规范化', () => {
  it('不足标准位数时左侧补 0', () => {
    expect(resolveBarcode('ean13', '123', {}).text).toBe('000000000123')
    expect(resolveBarcode('ean8', '690', {}).text).toBe('0000690')
    expect(resolveBarcode('upca', '123', {}).text).toBe('00000000123')
  })

  it('超过标准位数时保留前部并重算校验位', () => {
    expect(resolveBarcode('ean13', '69012345678901234', {}).text).toBe('6901234567892')
  })

  it('GS1 DataBar 规范化后仍补上 AI 前缀', () => {
    expect(resolveBarcode('databaromni', '1234567890', {}).text).toBe('(01)0001234567890')
    expect(resolveBarcode('databaromni', '011234567890123', {}).text).toBe('(01)1234567890123')
  })
})

describe('EAN/UPC 标准 HRI 布局', () => {
  it('EAN-13：首位在左静区，左右各 6 位，保护条延伸模块正确', () => {
    const spec = eanHriSpec('ean13', '0000123456784')!
    expect(spec.moduleCount).toBe(95)
    expect(spec.leftQuietModules).toBe(11)
    expect(spec.rightQuietModules).toBe(7)
    expect(spec.groups.map((group) => group.text)).toEqual(['0', '000123', '456784'])
    expect(spec.groups.map((group) => group.centerModule)).toEqual([-5.5, 24, 71])
    expect(spec.guardModules).toEqual([0, 2, 46, 48, 92, 94])
  })

  it('EAN-8：4+4 分组', () => {
    const spec = eanHriSpec('ean8', '00001234')!
    expect(spec.moduleCount).toBe(67)
    expect(spec.groups.map((group) => group.text)).toEqual(['0000', '1234'])
    expect(spec.groups.map((group) => group.centerModule)).toEqual([17, 50])
    expect(spec.guardModules).toEqual([0, 2, 32, 34, 64, 66])
  })

  it('UPC-A：号制位在左静区、校验位在右静区', () => {
    const spec = eanHriSpec('upca', '012345678905')!
    expect(spec.moduleCount).toBe(95)
    expect(spec.groups.map((group) => group.text)).toEqual(['0', '12345', '67890', '5'])
    expect(spec.groups.map((group) => group.centerModule)).toEqual([-4.5, 27.5, 67.5, 99.5])
    // 前后各 4 根（保护条 + 号制位/校验位柱体），中间 2 根。
    expect(spec.guardModules).toEqual([0, 2, 6, 7, 9, 46, 48, 85, 88, 89, 90, 92, 94])
  })

  it('UPC-E：号制位在左静区、6 位数据居中、校验位在右静区', () => {
    const spec = eanHriSpec('upce', '04252614')!
    expect(spec.moduleCount).toBe(51)
    expect(spec.leftQuietModules).toBe(9)
    expect(spec.rightQuietModules).toBe(7)
    expect(spec.groups.map((group) => group.text)).toEqual(['0', '425261', '4'])
    expect(spec.groups.map((group) => group.centerModule)).toEqual([-4.5, 24, 54.5])
    expect(spec.guardModules).toEqual([0, 2, 46, 48, 50])
  })

  it('位数不符或非数字时回退普通布局', () => {
    expect(eanHriSpec('ean13', '123')).toBeNull()
    expect(eanHriSpec('ean8', 'ABC12345')).toBeNull()
    expect(eanHriSpec('upce', '425261')).toBeNull()
    expect(eanHriSpec('code128', '1234567890')).toBeNull()
  })
})

describe('GS1 DataBar 人读文字', () => {
  it('编码器需要 (01) 应用标识符，但人读文字不显示它', () => {
    const resolved = resolveBarcode('databaromni', '1234567890123', {})
    expect(resolved.text).toBe('(01)1234567890123')
    expect(displayBarcodeText('databaromni', resolved.text, {})).toBe('1234567890123')
    expect(displayBarcodeText('databaromni', '(01)12345678901234', {})).toBe('12345678901234')
  })
})

describe('条码 HRI 字号保护', () => {
  it('85pt 的 HRI 字体会压到对象框宽度以内，避免画布超限', () => {
    const style = clampBarcodeHumanTextStyle({ fontSize: 30 }, 'CANCEL0002', 57.6)
    expect(style.fontSize).toBeGreaterThan(5)
    expect(style.fontSize).toBeLessThan(10)
  })

  it('正常字号不变', () => {
    const style = clampBarcodeHumanTextStyle({ fontSize: 3 }, 'ABC', 50)
    expect(style.fontSize).toBe(3)
  })
})

describe('Code 39 内容规范化', () => {
  it('小写内容按 Code 39 规范转大写后编码', () => {
    expect(resolveBarcode('code39', 'abc123456789', {}).text).toBe('ABC123456789')
  })

  it('其它码制不受影响', () => {
    expect(resolveBarcode('code128', 'abc123', {}).text).toBe('abc123')
  })
})

describe('EAN/UPC 人读文字贴紧柱体', () => {
  it('按字形墨迹顶部而不是文本框顶部对齐，避免多出一截字体内部行距', () => {
    // 字体上伸 15px、数字实际墨迹 12px → 文字需要上移 3px，可见间隙才等于设置值。
    expect(eanHriInkTopOffsetPx(15, 12)).toBe(-3)
    expect(eanHriInkTopOffsetPx(15, 15)).toBe(0)
    // 度量缺失或异常时不偏移，保持旧行为。
    expect(eanHriInkTopOffsetPx(0, 12)).toBe(0)
    expect(eanHriInkTopOffsetPx(12, 15)).toBe(0)
  })
})
