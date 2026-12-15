import { describe, expect, it } from 'vitest'
import { fitBarcodeHumanText } from '@shared/print/barcodeHri'

describe('条码人读文字撑满', () => {
  it('文字比码区窄时在字符间补间距，视觉宽度等于码区宽度', () => {
    const fit = fitBarcodeHumanText({
      glyphWidthPx: 40,
      charCount: 5,
      spacingPx: 0,
      widthScale: 1,
      frameWidthPx: 100,
      justify: true
    })
    // 4 个空隙平分 60px：每个空隙补 15px。
    expect(fit.spacingPx).toBeCloseTo(15, 6)
    expect(fit.textWidthPx * fit.widthScale).toBeCloseTo(100, 6)
  })

  it('文字比码区宽时横向压缩字宽，不越出码区', () => {
    const fit = fitBarcodeHumanText({
      glyphWidthPx: 120,
      charCount: 5,
      spacingPx: 2,
      widthScale: 1,
      frameWidthPx: 100,
      justify: true
    })
    expect(fit.spacingPx).toBe(2)
    expect(fit.widthScale).toBeCloseTo(100 / 128, 6)
    expect(fit.textWidthPx * fit.widthScale).toBeCloseTo(100, 6)
  })

  it('单字符没有字符间隙时用横向缩放撑满', () => {
    const fit = fitBarcodeHumanText({
      glyphWidthPx: 20,
      charCount: 1,
      spacingPx: 0,
      widthScale: 1,
      frameWidthPx: 50,
      justify: true
    })
    expect(fit.widthScale).toBeCloseTo(2.5, 6)
    expect(fit.textWidthPx * fit.widthScale).toBeCloseTo(50, 6)
  })

  it('非撑满模式保持原有字距与字宽不变', () => {
    const fit = fitBarcodeHumanText({
      glyphWidthPx: 40,
      charCount: 5,
      spacingPx: 2,
      widthScale: 0.8,
      frameWidthPx: 100,
      justify: false
    })
    expect(fit).toMatchObject({ spacingPx: 2, widthScale: 0.8 })
    expect(fit.textWidthPx).toBe(48)
  })
})
