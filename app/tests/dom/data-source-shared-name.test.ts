// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DataSourceEditor from '@/dialogs/DataSourceEditor'
import type { DataSource } from '@/types'

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  // 数据源编辑器读取授权状态；测试里按默认（常量可用）处理。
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

function mount(source: DataSource, onChange: (next: DataSource) => void, extra: Partial<Parameters<typeof DataSourceEditor>[0]> = {}): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(DataSourceEditor, { layout: 'fields', source, datasets: {}, onChange, ...extra }))
  })
  return container
}

/** React 劫持了 value setter，必须走原型上的原生 setter。 */
function typeTextarea(el: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('数据源编辑器的共享变量名', () => {
  it('修改常量内容时保留已设置的共享变量名', () => {
    const changes: DataSource[] = []
    const el = mount({ kind: 'constant', value: '旧值', sharedName: 'Batch' }, (next) => changes.push(next))
    const textarea = el.querySelector<HTMLTextAreaElement>('[data-testid="constant-source-value"]')!
    typeTextarea(textarea, '新值')

    expect(changes.at(-1)).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
  })

  it('插入控制字符时保留已设置的共享变量名', () => {
    const changes: DataSource[] = []
    const el = mount({ kind: 'constant', value: 'AB', sharedName: 'Batch' }, (next) => changes.push(next))

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="constant-insert-char"]')!.click())
    act(() => el.querySelector<HTMLElement>('[data-testid="insert-char-row-SOH"]')!.click())
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="insert-char-insert"]')!.click())

    expect(changes.at(-1)).toEqual({ kind: 'constant', value: 'AB<SOH>', sharedName: 'Batch' })
  })

  it('单行文本的常量内容禁止输入/粘贴换行，多行文本保留换行', () => {
    const singleChanges: DataSource[] = []
    const single = mount({ kind: 'constant', value: 'AB' }, (next) => singleChanges.push(next), { singleLine: true })
    const singleArea = single.querySelector<HTMLTextAreaElement>('[data-testid="constant-source-value"]')!
    typeTextarea(singleArea, 'A\nB')
    expect(singleChanges.at(-1)).toEqual({ kind: 'constant', value: 'AB' })
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    act(() => { singleArea.dispatchEvent(enter) })
    expect(enter.defaultPrevented).toBe(true)

    const multiChanges: DataSource[] = []
    const multi = mount({ kind: 'constant', value: 'AB' }, (next) => multiChanges.push(next))
    const multiArea = multi.querySelector<HTMLTextAreaElement>('[data-testid="constant-source-value"]')!
    typeTextarea(multiArea, 'A\nB')
    expect(multiChanges.at(-1)).toEqual({ kind: 'constant', value: 'A\nB' })
  })
})
