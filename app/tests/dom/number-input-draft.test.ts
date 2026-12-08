// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { useNumericInputDraft } from '@/features/shell/useNumericInputDraft'

function Probe() {
  useNumericInputDraft()
  const [value, setValue] = useState(5)
  const [changes, setChanges] = useState(0)
  return createElement(
    'div',
    null,
    createElement('input', {
      'data-testid': 'n',
      type: 'number',
      value,
      onChange: (event: { target: HTMLInputElement }) => {
        setValue(Number(event.target.value) || 0)
        setChanges((count) => count + 1)
      }
    }),
    createElement('span', { 'data-testid': 'value' }, String(value)),
    createElement('span', { 'data-testid': 'changes' }, String(changes))
  )
}

let root: Root | null = null
let container: HTMLDivElement | null = null

function render(): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(Probe))
  })
  return container
}

/** React 会劫持 input.value 的 setter，必须走原型上的原生 setter。 */
function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

describe('数字输入草稿', () => {
  it('删除到空时保留空输入，不把模型写回 0', () => {
    const el = render()
    const input = el.querySelector<HTMLInputElement>('[data-testid="n"]')!
    act(() => input.focus())
    type(input, '')
    expect(input.value).toBe('')
    expect(el.querySelector('[data-testid="value"]')!.textContent).toBe('5')
    expect(el.querySelector('[data-testid="changes"]')!.textContent).toBe('0')
  })

  it('允许先输入负号，再补数字后提交负值', () => {
    const el = render()
    const input = el.querySelector<HTMLInputElement>('[data-testid="n"]')!
    act(() => input.focus())
    type(input, '-')
    expect(el.querySelector('[data-testid="value"]')!.textContent).toBe('5')
    type(input, '-5')
    expect(el.querySelector('[data-testid="value"]')!.textContent).toBe('-5')
  })

  it('失焦时清空/半截负号恢复为上一个有效值', () => {
    const el = render()
    const input = el.querySelector<HTMLInputElement>('[data-testid="n"]')!
    act(() => input.focus())
    type(input, '-5')
    type(input, '')
    act(() => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(input.value).toBe('-5')
  })

  it('回车会离开输入框并保留已提交的值', () => {
    const el = render()
    const input = el.querySelector<HTMLInputElement>('[data-testid="n"]')!
    act(() => input.focus())
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(document.activeElement).not.toBe(input)
  })
})
