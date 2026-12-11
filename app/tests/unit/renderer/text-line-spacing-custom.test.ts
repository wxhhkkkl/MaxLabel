// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import * as fabric from 'fabric'
import { makeObject } from '@/rendering/fabricObjects'
import { nativeTextLineHeightFactor } from '@/print/nativeText'
import { textObject } from '../../helpers/color'

const SC = 96 / 25.4
const originalGetContext = HTMLCanvasElement.prototype.getContext

function stubFontMetrics(): void {
  HTMLCanvasElement.prototype.getContext = function () {
    return {
      font: '',
      measureText: () => ({ width: 100, fontBoundingBoxAscent: 105, fontBoundingBoxDescent: 25 })
    }
  } as never
}

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext
})

describe('custom .lsdx line spacing', () => {
  it('adds spacing on top of the font natural line height, not on top of 1.0em', async () => {
    stubFontMetrics()
    const obj = textObject({
      fontSize: 2.1167,
      fontFamily: '微软雅黑',
      textType: 'multi',
      lineSpacingMm: 0.6,
      source: { kind: 'constant', value: '第一行\n第二行' }
    })
    // 微软雅黑自然行高 1.30em + 自定义行距 0.6mm / 6pt(2.1167mm)。
    const expected = 1.3 + 0.6 / 2.1167
    expect(nativeTextLineHeightFactor(obj)).toBeCloseTo(expected, 2)

    const node = await makeObject(obj, SC, { vectorBarcodes: 'canvas', nativeTextDpi: 203 })
    expect((node as fabric.Textbox).lineHeight).toBeCloseTo(expected, 2)
  })

  it('keeps the previous 1.16 default without custom spacing', () => {
    stubFontMetrics()
    expect(nativeTextLineHeightFactor(textObject({ textType: 'multi' }))).toBeCloseTo(1.16, 5)
  })
})
