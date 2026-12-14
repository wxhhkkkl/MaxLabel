// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PropertyPanel from '@/editor/PropertyPanel'
import type { LabelObject, TextObj } from '@/types'
import { textObject } from '../helpers/color'

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  vi.stubGlobal('maxlabel', {
    entitlement: {
      status: () => Promise.resolve({ ok: false }),
      onChanged: () => () => undefined
    }
  })
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  vi.unstubAllGlobals()
})

function mount(obj: LabelObject, onPatch: (patch: Partial<LabelObject>) => void): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(PropertyPanel, { obj, datasets: {}, onPatch }))
  })
  return container
}

/** React 劫持了 value setter，必须走原型上的原生 setter。 */
function typeInput(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('右侧属性面板的共享变量名', () => {
  it('修改常量内容时保留已设置的共享变量名', () => {
    const patches: Partial<LabelObject>[] = []
    const el = mount(
      textObject({ source: { kind: 'constant', value: '旧值', sharedName: 'Batch' } }),
      (patch) => patches.push(patch)
    )
    const input = el.querySelector<HTMLInputElement>('input[placeholder="内容"]')!
    typeInput(input, '新值')

    expect((patches.at(-1) as Partial<TextObj> | undefined)?.source).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
  })
})
