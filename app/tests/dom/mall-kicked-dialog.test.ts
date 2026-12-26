// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MallKickedDialog from '@/dialogs/MallKickedDialog'

let root: Root | null = null
let container: HTMLDivElement | null = null

function render(onClose: () => void): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root!.render(createElement(MallKickedDialog, { onClose })))
  return container
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

describe('MallKickedDialog', () => {
  it('explains that another computer signed in and the local session is read-only', () => {
    const el = render(vi.fn())
    expect(el.textContent).toContain('账号已在其他设备登录')
    expect(el.textContent).toContain('只读')
  })

  it('closes when the user acknowledges the notice', () => {
    const onClose = vi.fn()
    const el = render(onClose)
    const button = Array.from(el.querySelectorAll('button')).find((node) => node.textContent === '知道了')
    expect(button).toBeTruthy()
    act(() => button!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
