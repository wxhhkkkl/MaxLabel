// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { makeObject } from '@/rendering/fabricObjects'
import { createLabelObject } from '@/features/editor/objectFactory'

/** 96dpi 下 1mm 对应的画布像素 */
const SC = 96 / 25.4

describe('不打印输出', () => {
  it('编辑器里仍可拖动/选中，并且不置灰', async () => {
    const base = createLabelObject('text', 5, 5)
    if (!base) throw new Error('text was not created')
    const object = await makeObject({ ...base, suppressPrint: true }, SC)

    expect(object).not.toBeNull()
    // 不置灰：与普通对象一样按原样渲染。
    expect(object!.opacity).toBe(1)
    // 可拖动/选中：不能被锁住或关掉事件。
    expect(object!.evented).toBe(true)
    expect(object!.selectable).not.toBe(false)
    expect(object!.lockMovementX).toBe(false)
    expect(object!.lockMovementY).toBe(false)
  })
})
