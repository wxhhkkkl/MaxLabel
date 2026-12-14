import { describe, expect, it } from 'vitest'
import { buildCode128Codewords, libraryCheckDigit, loadBwip, resolveBarcode, toBwipOptions } from '@/editor/barcode'
import { encodeGbk } from '@/editor/gbk'

const text = '蜂蜜酒：美容养颜  强身补肾以天然蜂蜜为主要原料，用传统低温发酵方法，经两月以上自然酿制而成。地址：北京市紫竹院路39号华澳中心22层 电话：4000-987-360'

describe('Code 128 字符集 A/B/C 与手动控制符', () => {
  it('A/B/C 起始码与数据码字', () => {
    expect(buildCode128Codewords('ABC123', 'b')).toMatchObject({
      codes: [104, 33, 34, 35, 17, 18, 19],
      displayText: 'ABC123'
    })
    expect(buildCode128Codewords('ABC123', 'a')?.codes).toEqual([103, 33, 34, 35, 17, 18, 19])
    expect(buildCode128Codewords('12345678', 'c')?.codes).toEqual([105, 12, 34, 56, 78])
  })

  it('超出所选集合时自动切到 A/B', () => {
    expect(buildCode128Codewords('a', 'a')?.codes).toEqual([103, 100, 65])
    expect(buildCode128Codewords('12A', 'c')?.codes).toEqual([105, 12, 100, 33])
  })

  it('手动：^A/^B/^C 表示 START/CODE，^1–^4 表示 FNC1–FNC4', () => {
    expect(buildCode128Codewords('^BABC', 'manual')?.codes).toEqual([104, 33, 34, 35])
    expect(buildCode128Codewords('^C12345678^AABC^1', 'manual')?.codes).toEqual([105, 12, 34, 56, 78, 101, 33, 34, 35, 102])
    expect(buildCode128Codewords('^A^4', 'manual')?.codes).toEqual([103, 101])
    expect(buildCode128Codewords('^B^4', 'manual')?.codes).toEqual([104, 100])
    expect(buildCode128Codewords('^^', 'manual')?.displayText).toBe('^')
  })

  it('resolveBarcode 返回 raw 码字与人读文字', () => {
    const resolved = resolveBarcode('code128', 'ABC', { charset: 'b' })
    expect(resolved.text).toBe('^104^033^034^035')
    expect(resolved.displayText).toBe('ABC')
    expect(toBwipOptions(resolved.bcid, resolved.text, { barcodeOptions: { charset: 'b' } }).raw).toBe(true)
  })

  it('强制 B/C 的条码柱形与自动优化结果一致', async () => {
    const bwip = await loadBwip()
    const bars = (result: unknown): unknown => (result as { sbs?: unknown }).sbs
    const autoB = bwip.raw({ bcid: 'code128', text: 'ABC' })
    const forcedB = resolveBarcode('code128', 'ABC', { charset: 'b' })
    expect(bars(bwip.raw({ bcid: 'code128', text: forcedB.text, ...toBwipOptions(forcedB.bcid, forcedB.text, { barcodeOptions: { charset: 'b' } }) }))).toEqual(bars(autoB))

    const autoC = bwip.raw({ bcid: 'code128', text: '1234' })
    const forcedC = resolveBarcode('code128', '1234', { charset: 'c' })
    expect(bars(bwip.raw({ bcid: 'code128', text: forcedC.text, ...toBwipOptions(forcedC.bcid, forcedC.text, { barcodeOptions: { charset: 'c' } }) }))).toEqual(bars(autoC))
  })
})

describe('图书馆专用校验码（WH 0501—1995 附录 A）', () => {
  it('左起奇数位 ×2、乘积 ≥10 折成一位，求和后 10 补', () => {
    // 标准示例：顺序号 317940047 的校验位是 2。
    expect(libraryCheckDigit('317940047')).toBe('2')
    expect(libraryCheckDigit('12345678')).toBe('6')
    expect(resolveBarcode('code39', '317940047', { code39Check: 'library' }).text).toBe('3179400472')
  })
})

describe('Code 39 BWIPP 选项映射', () => {
  it('启始/终止符显示映射到 hidestars，模 43 校验映射到 includecheck', () => {
    expect(toBwipOptions('code39', 'ABC', { barcodeOptions: {} }).hidestars).toBe(false)
    expect(toBwipOptions('code39', 'ABC', { barcodeOptions: { code39Stars: false } }).hidestars).toBe(true)
    const mod43 = toBwipOptions('code39', 'ABC', { barcodeOptions: { code39Check: 'mod43' } })
    expect(mod43.includecheck).toBe(true)
    expect(mod43.validatecheck).toBeUndefined()
    // 数据末尾已带校验字符时改为 validatecheck，避免再追加一个。
    const withCheck = toBwipOptions('code39', '12345678-', { barcodeOptions: { code39Check: 'mod43' } })
    expect(withCheck.validatecheck).toBe(true)
    expect(withCheck.includecheck).toBeUndefined()
  })

  it('数据自带模 43 校验字符时，编码结果与「数据 + 自动补校验」一致', async () => {
    const bwip = await loadBwip()
    const options = { barcodeOptions: { code39Check: 'mod43' as const } }
    const plain = bwip.raw({ bcid: 'code39', text: '12345678', ...toBwipOptions('code39', '12345678', options) })
    const withCheck = bwip.raw({ bcid: 'code39', text: '12345678-', ...toBwipOptions('code39', '12345678-', options) })
    expect(withCheck).toEqual(plain)
  })
})

describe('二维码 ANSI / UTF-8 编码（.lsdx codepage）', () => {
  it('缺省（ANSI）：文本转为 GBK 字节，供人识读文字保留原文', () => {
    const resolved = resolveBarcode('qrcode', text)

    expect(resolved.displayText).toBe(text)
    expect(Array.from(resolved.text, (char) => char.charCodeAt(0))).toEqual(Array.from(encodeGbk(text)))
    expect(toBwipOptions('qrcode', resolved.text, {}).binarytext).toBe(true)
  })

  it('UTF-8：文本保持 Unicode，不设置 binarytext', () => {
    const resolved = resolveBarcode('qrcode', text, { encoding: 'utf8' })

    expect(resolved.text).toBe(text)
    expect(resolved.displayText).toBeUndefined()
    const options = toBwipOptions('qrcode', resolved.text, { barcodeOptions: { encoding: 'utf8' } })
    expect(options.binarytext).toBeUndefined()
    expect(options.parse).toBe(true)
  })

  it('与 LabelShop 一致：GBK 是 45 模组，UTF-8 是 53 模组', async () => {
    const bwip = await loadBwip()
    const ansi = resolveBarcode('qrcode', text, { eclevel: 'L' })
    const utf8 = resolveBarcode('qrcode', text, { encoding: 'utf8', eclevel: 'L' })
    const ansiMatrix = (bwip.raw({
      bcid: ansi.bcid,
      text: ansi.text,
      ...toBwipOptions(ansi.bcid, ansi.text, { barcodeOptions: { eclevel: 'L' } })
    }) as Array<{ pixx: number }>)[0]
    const utf8Matrix = (bwip.raw({
      bcid: utf8.bcid,
      text: utf8.text,
      ...toBwipOptions(utf8.bcid, utf8.text, { barcodeOptions: { encoding: 'utf8', eclevel: 'L' } })
    }) as Array<{ pixx: number }>)[0]

    expect(ansiMatrix.pixx).toBe(45)
    expect(utf8Matrix.pixx).toBe(53)
  })
})
