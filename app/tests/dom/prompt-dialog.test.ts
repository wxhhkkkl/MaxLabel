// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { usePromptDialog } from '@/dialogs/PromptDialog'

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

function renderHarness() {
  let ask!: (options: { title: string; defaultValue?: string }, signal?: AbortSignal) => Promise<string | null>
  function Harness() {
    const prompt = usePromptDialog()
    ask = prompt.prompt
    return createElement('div', null, prompt.dialog)
  }
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(Harness))
  })
  return (options: { title: string; defaultValue?: string }, signal?: AbortSignal) => {
    const pending = ask(options, signal)
    return pending
  }
}

function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('PromptDialog', () => {
  it('renders an in-app dialog with the title and default value, and resolves the submitted text', async () => {
    const ask = renderHarness()
    let promise!: Promise<string | null>
    act(() => {
      promise = ask({ title: '请输入新名称', defaultValue: '旧名称' })
    })
    const dialog = document.querySelector('[data-testid="prompt-dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog!.textContent).toContain('请输入新名称')
    const input = document.querySelector<HTMLInputElement>('[data-testid="prompt-input"]')!
    expect(input.value).toBe('旧名称')
    expect(document.activeElement).toBe(input)

    type(input, '新名称')
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="prompt-ok"]')!.click()
    })
    await expect(promise).resolves.toBe('新名称')
    expect(document.querySelector('[data-testid="prompt-dialog"]')).toBeNull()
  })

  it('resolves null when cancelled, on Escape, or when aborted', async () => {
    const ask = renderHarness()
    let first!: Promise<string | null>
    act(() => {
      first = ask({ title: '第一次' })
    })
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="prompt-cancel"]')!.click()
    })
    await expect(first).resolves.toBeNull()

    let second!: Promise<string | null>
    act(() => {
      second = ask({ title: '第二次' })
    })
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await expect(second).resolves.toBeNull()

    let third!: Promise<string | null>
    const controller = new AbortController()
    act(() => {
      third = ask({ title: '第三次' }, controller.signal)
    })
    act(() => {
      controller.abort()
    })
    await expect(third).resolves.toBeNull()
    expect(document.querySelector('[data-testid="prompt-dialog"]')).toBeNull()
  })
})
