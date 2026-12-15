import { describe, expect, it } from 'vitest'
import { decoratedSpacedTextNeedsRaster } from '@shared/print/textStyle'

describe('文字装饰线回退判定', () => {
  it('撑满或带字间距且有下划线/删除线时需要栅格化', () => {
    expect(decoratedSpacedTextNeedsRaster({ align: 'justify', underline: true })).toBe(true)
    expect(decoratedSpacedTextNeedsRaster({ align: 'left', strikeout: true, charSpacing: 1 })).toBe(true)
    expect(decoratedSpacedTextNeedsRaster({ align: 'center', underline: true, charSpacing: 0.5 })).toBe(true)
  })

  it('普通文字或没有装饰线时不需要回退', () => {
    expect(decoratedSpacedTextNeedsRaster({ align: 'left', underline: true })).toBe(false)
    expect(decoratedSpacedTextNeedsRaster({ align: 'justify', underline: false })).toBe(false)
    expect(decoratedSpacedTextNeedsRaster({ align: 'justify', strikeout: undefined })).toBe(false)
  })
})
