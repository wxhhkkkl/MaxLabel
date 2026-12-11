import { describe, expect, it } from 'vitest'
import { fitPdfPageIntoLabel } from '@/features/pdf/pdfGeometry'

describe('PDF 页面等比缩放进标签', () => {
  it('fits an A4 portrait page into a landscape label and centers it', () => {
    const box = fitPdfPageIntoLabel({ widthMm: 210, heightMm: 297 }, { widthMm: 100, heightMm: 70 })
    if (!box) throw new Error('expected a fitted box')
    expect(box.h).toBeCloseTo(70, 2)
    expect(box.w).toBeCloseTo(210 * 70 / 297, 2)
    expect(box.x).toBeCloseTo((100 - box.w) / 2, 1)
    expect(box.y).toBeCloseTo(0, 2)
  })

  it('fits a wide page by width', () => {
    const box = fitPdfPageIntoLabel({ widthMm: 400, heightMm: 100 }, { widthMm: 80, heightMm: 60 })
    if (!box) throw new Error('expected a fitted box')
    expect(box.w).toBeCloseTo(80, 2)
    expect(box.h).toBeCloseTo(20, 2)
    expect(box.x).toBeCloseTo(0, 2)
    expect(box.y).toBeCloseTo(20, 2)
  })

  it('rejects invalid page sizes instead of producing NaN geometry', () => {
    expect(fitPdfPageIntoLabel({ widthMm: 0, heightMm: 100 }, { widthMm: 80, heightMm: 60 })).toBeNull()
    expect(fitPdfPageIntoLabel({ widthMm: 100, heightMm: -1 }, { widthMm: 80, heightMm: 60 })).toBeNull()
  })
})
