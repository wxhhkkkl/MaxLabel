import { describe, expect, it } from 'vitest'
import type { RectObj } from '@shared/domain/objects'
import { objectBitmapBoundsMm } from '@/print/bitmapSource'

const rotatedShape: RectObj = {
  id: 'shape', type: 'rect', x: 5, y: 5, w: 50, h: 30, rotation: 180,
  fill: '#000000', fillEnabled: true, stroke: '#000000', strokeWidth: 0.3, shape: 'rect'
}

describe('旋转 180° 的图形位图包围盒', () => {
  it('仍然覆盖图形本身，不会偏到对象框外导致位图为空', async () => {
    const bounds = await objectBitmapBoundsMm(rotatedShape, 0.4)
    expect(bounds.x).toBeCloseTo(4.6)
    expect(bounds.y).toBeCloseTo(4.6)
    expect(bounds.w).toBeCloseTo(50.8)
    expect(bounds.h).toBeCloseTo(30.8)
  })
})
