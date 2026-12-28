// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fitTextObjectFrame } from '@/rendering/fabricObjects'
import { textObject } from '../../helpers/color'

describe('fitTextObjectFrame', () => {
  it('fits a single-line frame to the text width when the content grows and shrinks', () => {
    const short = fitTextObjectFrame(textObject({ w: 20, h: 6, source: { kind: 'constant', value: '短' } }))
    const long = fitTextObjectFrame(textObject({ w: 20, h: 6, source: { kind: 'constant', value: '这是一段很长很长的单行文字内容' } }))
    expect(long.w).toBeGreaterThan(short.w)
    expect(long.w).toBeGreaterThan(20)
    // 单行框高贴合字号（4mm），不保留旧的 6mm 框高。
    expect(long.h).toBeCloseTo(4, 1)
    expect(short.h).toBeCloseTo(4, 1)
    // 位置不动。
    expect(long.x).toBe(4)
    expect(long.y).toBe(4)
  })

  it('keeps the explicit border width for single-line justify text', () => {
    const object = textObject({ w: 60, h: 20, align: 'justify', source: { kind: 'constant', value: '两端对齐' } })
    const fitted = fitTextObjectFrame(object)
    expect(fitted.w).toBe(60)
  })

  it('keeps the multi-line width and recalculates the auto height from wrapped lines', () => {
    const base = textObject({
      textType: 'multi',
      w: 30,
      h: 100,
      source: { kind: 'constant', value: '这是一段很长的多行文本内容，用来检查宽度固定时高度会不会随折行自动变化。' }
    })
    const narrow = fitTextObjectFrame(base)
    expect(narrow.w).toBe(30)
    expect(narrow.h).not.toBe(100)
    expect(narrow.h).toBeGreaterThan(4)
    const wider = fitTextObjectFrame({ ...base, w: 60 })
    expect(wider.w).toBe(60)
    expect(wider.h).toBeLessThan(narrow.h)
    const oneLine = fitTextObjectFrame({ ...base, w: 200 })
    expect(oneLine.h).toBeCloseTo(4, 1)
  })

  it('leaves vertical and circular text frames unchanged', () => {
    const vertical = textObject({ vertical: true, w: 12, h: 34, source: { kind: 'constant', value: '长文字' } })
    expect(fitTextObjectFrame(vertical).w).toBe(12)
    expect(fitTextObjectFrame(vertical).h).toBe(34)
    const circle = textObject({ textType: 'circle', arc: true, w: 20, h: 20, source: { kind: 'constant', value: '圆形文字' } })
    expect(fitTextObjectFrame(circle).w).toBe(20)
    expect(fitTextObjectFrame(circle).h).toBe(20)
  })
})
