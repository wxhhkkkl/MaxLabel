import { describe, expect, it } from 'vitest'
import { loadBwip, resolveBarcode, toBwipOptions } from '@/editor/barcode'
import { encodeGbk } from '@/editor/gbk'

const text = '蜂蜜酒：美容养颜  强身补肾以天然蜂蜜为主要原料，用传统低温发酵方法，经两月以上自然酿制而成。地址：北京市紫竹院路39号华澳中心22层 电话：4000-987-360'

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
