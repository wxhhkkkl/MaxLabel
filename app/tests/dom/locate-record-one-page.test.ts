// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocateRecordDialog } from '@/dialogs/MoreDialogs'
import { DEFAULT_LOCATE_SEARCH, type LocateSearchState } from '@/features/printing/locateRecord'

let root: Root | null = null
let container: HTMLDivElement | null = null

function render(onLocate = vi.fn(), onClose = vi.fn()): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  function Harness() {
    const [search, setSearch] = useState<LocateSearchState>({ ...DEFAULT_LOCATE_SEARCH, field: '字段1' })
    return createElement(LocateRecordDialog, {
      total: 5,
      dsCols: ['字段1', '字段2'],
      dsRows: [['a', '1'], ['b', '2'], ['c', '3'], ['d', '4'], ['e', '5']],
      currentIndex: 0,
      search,
      onSearchChange: (patch) => setSearch((prev) => ({ ...prev, ...patch })),
      onLocate,
      onClose
    })
  }
  act(() => root!.render(createElement(Harness)))
  return container
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

describe('LocateRecordDialog one-page layout', () => {
  it('shows both sections together and defaults to field-content search', () => {
    const el = render()
    const recordNumber = el.querySelector<HTMLInputElement>('[data-testid="locate-record-number"]')
    const fieldContent = el.querySelector<HTMLInputElement>('[data-testid="locate-field-content"]')
    const direction = el.querySelector<HTMLSelectElement>('[data-testid="locate-direction"]')
    const fuzzy = el.querySelector<HTMLInputElement>('[data-testid="locate-fuzzy"]')
    const modeField = el.querySelector<HTMLInputElement>('[data-testid="locate-mode-field"]')!
    const modeRecord = el.querySelector<HTMLInputElement>('[data-testid="locate-mode-record"]')!

    expect(recordNumber).not.toBeNull()
    expect(fieldContent).not.toBeNull()
    expect(direction).not.toBeNull()
    expect(fuzzy).not.toBeNull()
    expect(modeField.checked).toBe(true)
    expect(modeRecord.checked).toBe(false)
    expect(recordNumber!.disabled).toBe(true)
    expect(fieldContent!.disabled).toBe(false)
    expect(direction!.disabled).toBe(false)
    expect(fuzzy!.disabled).toBe(false)

    act(() => modeRecord.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(recordNumber!.disabled).toBe(false)
    expect(fieldContent!.disabled).toBe(true)
    expect(direction!.disabled).toBe(true)
    expect(fuzzy!.disabled).toBe(true)
  })

  it('submits according to the selected mode', () => {
    const onLocate = vi.fn()
    const onClose = vi.fn()
    const el = render(onLocate, onClose)
    const fieldContent = el.querySelector<HTMLInputElement>('[data-testid="locate-field-content"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(fieldContent, 'd')
      fieldContent.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const submit = el.querySelector<HTMLButtonElement>('[data-testid="locate-submit"]')!
    act(() => submit.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(onLocate).toHaveBeenCalledWith(3)
    expect(onClose).toHaveBeenCalledOnce()
  })
})
