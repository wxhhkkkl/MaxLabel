import { describe, expect, it } from 'vitest'
import { ditherImagePixels } from '@/print/monoImage'

function pixels(width: number, height: number, value: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = value
    data[index * 4 + 1] = value
    data[index * 4 + 2] = value
    data[index * 4 + 3] = 255
  }
  return data
}

describe('单色图片转换', () => {
  it('threshold 模式把深色内容整体压黑，浅色背景保持白', () => {
    const data = pixels(8, 8, 110)
    ditherImagePixels(data, 8, 0, 0, undefined, 'threshold')
    const values = new Set(Array.from({ length: 64 }, (_, index) => data[index * 4]))
    expect([...values]).toEqual([0])

    const light = pixels(8, 8, 245)
    ditherImagePixels(light, 8, 0, 0, undefined, 'threshold')
    expect(new Set(Array.from({ length: 64 }, (_, index) => light[index * 4]))).toEqual(new Set([255]))
  })

  it('默认 dither 模式仍保留抖动层次', () => {
    const data = pixels(8, 8, 128)
    ditherImagePixels(data, 8, 0, 0)
    const values = new Set(Array.from({ length: 64 }, (_, index) => data[index * 4]))
    expect(values.has(0)).toBe(true)
    expect(values.has(255)).toBe(true)
  })
})
