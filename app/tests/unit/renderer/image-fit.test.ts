import { describe, expect, it } from 'vitest'
import { imageDrawSize } from '@/rendering/imageFit'

describe('图片绘制尺寸', () => {
  it('原始尺寸保持原图宽高', () => {
    expect(imageDrawSize(240, 80, 317.5, 211.67, 'original', true)).toEqual({ widthPx: 317.5, heightPx: 211.67 })
  })

  it('比例缩放按百分比计算', () => {
    expect(imageDrawSize(240, 80, 300, 200, 'scale', true, 50, 25)).toEqual({ widthPx: 150, heightPx: 50 })
  })

  it('保持边框尺寸 + 保持长宽比：内部图片等比缩放到边框内', () => {
    const draw = imageDrawSize(240, 80, 317.5, 211.67, 'fitBox', true)
    expect(draw.heightPx).toBeCloseTo(80, 6)
    expect(draw.widthPx / draw.heightPx).toBeCloseTo(317.5 / 211.67, 6)
    expect(draw.widthPx).toBeLessThan(240)
  })

  it('保持边框尺寸 + 不保持长宽比：内部图片随边框拉伸', () => {
    expect(imageDrawSize(240, 80, 317.5, 211.67, 'fitBox', false)).toEqual({ widthPx: 240, heightPx: 80 })
  })
})
