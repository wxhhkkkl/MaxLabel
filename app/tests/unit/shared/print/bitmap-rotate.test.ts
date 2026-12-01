import { describe, expect, it } from 'vitest'
import { rotateMonoBitmap180, shiftMonoBitmap } from '@shared/print/bitmap'
import type { MonoBitmap } from '@shared/domain/units'

function bitmap(width: number, height: number, bytes: number[]): MonoBitmap {
  return { width, height, bytesPerRow: Math.ceil(width / 8), bytes: Uint8Array.from(bytes) }
}

describe('整页位图 180° 旋转', () => {
  it('把左上黑点转到右下、左下黑点转到右上', () => {
    const source = bitmap(3, 2, [0b10000000, 0b01000000])
    const rotated = rotateMonoBitmap180(source)
    expect(Array.from(rotated.bytes)).toEqual([0b01000000, 0b00100000])
    expect(rotated.width).toBe(3)
    expect(rotated.height).toBe(2)
    expect(rotated.bytesPerRow).toBe(1)
  })

  it('旋转两次恢复原图', () => {
    const source = bitmap(8, 4, [0b10101010, 0b01010101, 0b11001100, 0b00110011])
    const back = rotateMonoBitmap180(rotateMonoBitmap180(source))
    expect(Array.from(back.bytes)).toEqual(Array.from(source.bytes))
  })

  it('平移位图，空出区域填白（0）', () => {
    const source = bitmap(3, 2, [0b01000000, 0b00100000])
    expect(Array.from(shiftMonoBitmap(source, 1, 0).bytes)).toEqual([0b00100000, 0b00000000])
    expect(Array.from(shiftMonoBitmap(source, -1, 0).bytes)).toEqual([0b10000000, 0b01000000])
  })
})
