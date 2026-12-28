// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AlignBar from '@/editor/AlignBar'

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

function render(overrides: Partial<Parameters<typeof AlignBar>[0]> = {}): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(AlignBar, {
      disabled: true,
      disabledAlign: true,
      disabledSize: true,
      disabledDist: true,
      onAlign: vi.fn(),
      onRotate: vi.fn(),
      onRotateLabel: vi.fn(),
      onSame: vi.fn(),
      onCenter: vi.fn(),
      onDist: vi.fn(),
      onOrder: vi.fn(),
      onSnap: vi.fn(),
      ...overrides
    }))
  })
  return container
}

describe('对齐栏标签旋转按钮', () => {
  it('adds three label rotation buttons after element rotation, enabled without object selection', () => {
    const onRotateLabel = vi.fn()
    const el = render({ onRotateLabel })
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('[data-testid="align-bar"] button'))
    const titles = buttons.map((button) => button.title)
    const elementRightIndex = titles.indexOf('右旋90度')
    const labelLeftIndex = titles.indexOf('标签左旋转90度')
    expect(elementRightIndex).toBeGreaterThanOrEqual(0)
    expect(labelLeftIndex).toBe(elementRightIndex + 1)
    expect(titles.slice(labelLeftIndex, labelLeftIndex + 3)).toEqual([
      '标签左旋转90度',
      '标签旋转180度',
      '标签右旋转90度'
    ])
    const labelButtons = buttons.slice(labelLeftIndex, labelLeftIndex + 3)
    expect(labelButtons.every((button) => !button.disabled)).toBe(true)

    act(() => labelButtons[0].click())
    act(() => labelButtons[1].click())
    act(() => labelButtons[2].click())
    expect(onRotateLabel.mock.calls.map((call) => call[0])).toEqual([270, 180, 90])
  })

  it('disables label rotation buttons when label rotation is unavailable', () => {
    const el = render({ disabledLabel: true })
    for (const title of ['标签左旋转90度', '标签旋转180度', '标签右旋转90度']) {
      const button = el.querySelector<HTMLButtonElement>(`[data-testid="align-bar"] button[title="${title}"]`)!
      expect(button.disabled).toBe(true)
    }
  })
})
