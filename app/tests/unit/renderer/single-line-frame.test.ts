// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type * as fabric from 'fabric'
import { makeObject } from '@/rendering/fabricObjects'
import { PX_PER_MM } from '../../../src/shared/domain/units'

type FrameText = fabric.Text & {
  _getLineLeftOffset: (index: number) => number
  getContentBounds: () => { left: number; top: number; width: number; height: number }
}

/** 画布几何允许 1px 误差（Fabric 默认描边宽度参与变换中心）。 */
function expectNear(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThan(1)
}

function textObject(align: 'left' | 'center' | 'right') {
  return {
    id: 'single',
    type: 'text' as const,
    x: 20,
    y: 20,
    w: 8,
    h: 6,
    rotation: 0,
    fontFamily: 'Arial',
    fontSize: 4,
    bold: false,
    align,
    color: '#000000',
    textType: 'single' as const,
    source: { kind: 'constant' as const, value: '11111111111111111111' }
  }
}

describe('single-line text frame geometry', () => {
  it('keeps the model frame as the object box and starts left-aligned overflow at the frame left edge', async () => {
    const o = textObject('left')
    const node = (await makeObject(o, PX_PER_MM)) as FrameText
    const frameLeft = o.x * PX_PER_MM
    const frameWidth = o.w * PX_PER_MM
    const scaleX = Math.abs(Number(node.scaleX ?? 1))

    expect(node.left).toBe(200)
    expect(Number(node.width) * scaleX).toBe(80)
    // 左对齐：文字从模型框左边开始画，内容超出部分向右溢出。
    expect(node._getLineLeftOffset(0) * scaleX).toBe(0)
    const content = node.getContentBounds()
    expectNear(content.left, frameLeft)
    expect(content.left + content.width).toBeGreaterThan(frameLeft + frameWidth)
  })

  it('right-aligned overflow ends at the frame right edge', async () => {
    const o = textObject('right')
    const node = (await makeObject(o, PX_PER_MM)) as FrameText
    const frameRight = (o.x + o.w) * PX_PER_MM
    const scaleX = Math.abs(Number(node.scaleX ?? 1))
    const textWidth = node.getLineWidth(0) * scaleX
    const textLeft = Number(node.left) + node._getLineLeftOffset(0) * Number(node.scaleX ?? 1)

    expect(Number(node.width) * scaleX).toBe(80)
    expectNear(textLeft + textWidth, frameRight)
    const content = node.getContentBounds()
    expectNear(content.left + content.width, frameRight)
    expect(content.left).toBeLessThan(o.x * PX_PER_MM)
  })

  it('centered overflow stays centered on the model frame', async () => {
    const o = textObject('center')
    const node = (await makeObject(o, PX_PER_MM)) as FrameText
    const frameCenter = (o.x + o.w / 2) * PX_PER_MM
    const scaleX = Math.abs(Number(node.scaleX ?? 1))
    const textWidth = node.getLineWidth(0) * scaleX
    const textLeft = Number(node.left) + node._getLineLeftOffset(0) * Number(node.scaleX ?? 1)

    expect(Number(node.width) * scaleX).toBe(80)
    expectNear(textLeft + textWidth / 2, frameCenter)
  })

  it('hit-tests overflowing glyphs outside the model frame', async () => {
    const o = textObject('left')
    const node = (await makeObject(o, PX_PER_MM)) as FrameText
    const content = node.getContentBounds()
    const overflowX = content.left + content.width - 2
    expect(overflowX).toBeGreaterThan((o.x + o.w) * PX_PER_MM)
    expect(node.containsPoint({ x: overflowX, y: (o.y + o.h / 2) * PX_PER_MM } as never)).toBe(true)
  })
})
