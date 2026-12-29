// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import MenuBar from '@/editor/MenuBar'

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

function TestIcon() {
  return createElement('svg', { 'data-testid': 'test-icon' })
}

describe('MenuBar icons', () => {
  it('hides icons on top-level menu titles but keeps icons inside dropdown items', () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root!.render(createElement(MenuBar, {
        sections: [{
          title: '文件(F)',
          icon: TestIcon,
          items: [{ label: '新建(N)', icon: TestIcon }]
        }]
      }))
    })

    const title = container.querySelector<HTMLButtonElement>('[data-menu-title="文件(F)"]')!
    expect(title.querySelector('svg')).toBeNull()
    expect(title.querySelector('.menu-title-icon')).toBeNull()

    act(() => title.click())
    const item = container.querySelector<HTMLElement>('[data-menu-item="新建(N)"]')!
    expect(item.querySelector('svg')).not.toBeNull()
  })
})
