// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import * as fabric from 'fabric'
import { makeObject } from '@/rendering/fabricObjects'
import { textObject } from '../../helpers/color'

const SC = 96 / 25.4

describe('multi-line CJK text wrapping', () => {
  it('wraps a long Chinese line at the box width instead of overflowing', async () => {
    const text = textObject({
      x: 1.35,
      y: 1.09,
      w: 40,
      h: 30,
      fontSize: 2.1167,
      fontFamily: 'Arial',
      align: 'left',
      textType: 'multi',
      source: { kind: 'constant', value: '过敏原信息：本产品含有麸质的谷物成分，本生产线还加工含有芝麻、花生、大豆、坚果成分的产品' }
    })
    const node = await makeObject(text, SC, { vectorBarcodes: 'canvas', nativeTextDpi: 203 })
    expect(node).not.toBeNull()
    const lines = (node as fabric.Textbox).textLines ?? []
    // 44 个全角字符在 78.88mm / 6pt 下放不下一行，必须折行且不丢字。
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe('过敏原信息：本产品含有麸质的谷物成分，本生产线还加工含有芝麻、花生、大豆、坚果成分的产品')
  })

  it('shrinks and wraps multi-line digits/latin text instead of stopping at the longest word', async () => {
    const text = textObject({
      x: 1,
      y: 1,
      w: 6,
      h: 20,
      fontSize: 2.1167,
      fontFamily: 'Arial',
      align: 'left',
      textType: 'multi',
      source: { kind: 'constant', value: '12345678' }
    })
    const node = await makeObject(text, SC, { vectorBarcodes: 'canvas', nativeTextDpi: 203 })
    expect(node).not.toBeNull()
    const box = node as fabric.Textbox
    const lines = box.textLines ?? []
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe('12345678')
    // 请求 6mm 宽时不得被最长词宽度撑回去。
    expect(box.width).toBeLessThan(6 * SC + 1)
  })
})
