import { describe, expect, it } from 'vitest'
import { BARCODE_DEFAULT_OPTIONS, barcodeTypeReset } from '@/features/object-properties/barcodeTypeReset'

describe('切换条码码制恢复默认', () => {
  it('丢弃上一个码制的全部选项，只返回新码制的默认值', () => {
    const reset = barcodeTypeReset('datamatrix')
    expect(reset.barcodeOptions).toEqual(BARCODE_DEFAULT_OPTIONS)
    expect(reset.barcodeOptions).not.toBe(BARCODE_DEFAULT_OPTIONS)
    expect(reset.showText).toBe(false)
    expect(reset.barcodeAlign).toBe('left')
    expect(reset.barcodeStretch).toBe(false)
    expect(reset.reductionMm).toBe(0)
    expect(reset.moduleWidthMm).toBeUndefined()
    expect(reset.wideRatio).toBeUndefined()
  })

  it('一维码默认显示 HRI，二维码/PDF417 默认关闭', () => {
    expect(barcodeTypeReset('code39').showText).toBe(true)
    expect(barcodeTypeReset('code128').showText).toBe(true)
    expect(barcodeTypeReset('qrcode').showText).toBe(false)
    expect(barcodeTypeReset('pdf417').showText).toBe(false)
  })
})
