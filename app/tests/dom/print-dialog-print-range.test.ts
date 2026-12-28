// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PrintDialog from '@/dialogs/PrintDialog'
import { DEFAULT_PRINT_ADVANCED } from '@shared/domain/printSettings'
import type { PrintRecordRange } from '@shared/print/recordSelection'

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

function render({
  recordTotal,
  initialRange = 'all',
  initialSelected = '',
  initialAdvanced = { ...DEFAULT_PRINT_ADVANCED },
  onPrint = vi.fn(),
  onAdvancedChange = vi.fn()
}: {
  recordTotal?: number
  initialRange?: PrintRecordRange
  initialSelected?: string
  initialAdvanced?: typeof DEFAULT_PRINT_ADVANCED
  onPrint?: (count?: number, recordIndices?: number[]) => void
  onAdvancedChange?: (patch: Partial<typeof DEFAULT_PRINT_ADVANCED>) => void
} = {}): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  function Harness() {
    const [range, setRange] = useState<PrintRecordRange>(initialRange)
    const [selected, setSelected] = useState(initialSelected)
    const [advanced, setAdvanced] = useState(initialAdvanced)
    return createElement(PrintDialog, {
      title: '测试',
      printerLabel: 'Microsoft Print to PDF',
      printerPosition: 'PORTPROMPT:',
      commandOutput: false,
      count: 1,
      setCount: vi.fn(),
      copies: 1,
      setCopies: vi.fn(),
      recordTotal,
      startRecord: 1,
      setStartRecord: vi.fn(),
      startLabel: 1,
      setStartLabel: vi.fn(),
      datasetFields: [],
      advanced,
      setAdvanced: (patch) => {
        onAdvancedChange(patch)
        setAdvanced((prev) => ({ ...prev, ...patch }))
      },
      printRange: range,
      setPrintRange: setRange,
      selectedRecords: selected,
      setSelectedRecords: setSelected,
      onPrinterProperties: vi.fn(),
      onPreview: vi.fn(),
      onTestPrint: vi.fn(),
      onHelp: vi.fn(),
      onClose: vi.fn(),
      onPrint
    })
  }
  act(() => root!.render(createElement(Harness)))
  return container
}

function change(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

describe('打印对话框「打印范围」', () => {
  it('only shows the range selector when a database is bound', () => {
    const withoutDb = render()
    expect(withoutDb.querySelector('[data-testid="print-dialog-range"]')).toBeNull()
    act(() => root!.unmount())
    withoutDb.remove()
    root = null
    container = null

    const withDb = render({ recordTotal: 5 })
    const select = withDb.querySelector<HTMLSelectElement>('[data-testid="print-dialog-range"]')!
    expect(Array.from(select.options).map((option) => option.value)).toEqual(['all', 'selected'])
    expect(withDb.querySelector('[data-testid="print-dialog-start-record"]')).not.toBeNull()
    expect(withDb.querySelector('[data-testid="print-dialog-selected-records"]')).toBeNull()
  })

  it('prints selected records parsed from comma-separated numbers and inclusive ranges', () => {
    const onPrint = vi.fn()
    const el = render({ recordTotal: 5, onPrint })
    change(el.querySelector<HTMLSelectElement>('[data-testid="print-dialog-range"]')!, 'selected')
    expect(el.querySelector('[data-testid="print-dialog-start-record"]')).toBeNull()
    expect(el.querySelector<HTMLInputElement>('[data-testid="print-dialog-count"]')!.disabled).toBe(true)
    expect(el.querySelector<HTMLInputElement>('[data-testid="print-option-current-only"]')!.disabled).toBe(true)

    const selectedInput = el.querySelector<HTMLInputElement>('[data-testid="print-dialog-selected-records"]')!
    change(selectedInput, '1,3-5')
    expect(el.querySelector('[data-testid="print-dialog-selection-error"]')).toBeNull()
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="print-dialog-submit"]')!.click())
    expect(onPrint).toHaveBeenCalledWith(4, [0, 2, 3, 4])
  })

  it('blocks printing with an inline error for invalid or out-of-range selections', () => {
    const onPrint = vi.fn()
    const el = render({ recordTotal: 5, initialRange: 'selected', initialSelected: '5-2', onPrint })
    expect(el.querySelector('[data-testid="print-dialog-selection-error"]')).not.toBeNull()
    expect(el.querySelector<HTMLButtonElement>('[data-testid="print-dialog-preview"]')!.disabled).toBe(true)
    const submit = el.querySelector<HTMLButtonElement>('[data-testid="print-dialog-submit"]')!
    expect(submit.disabled).toBe(true)
    act(() => submit.click())
    expect(onPrint).not.toHaveBeenCalled()

    change(el.querySelector<HTMLInputElement>('[data-testid="print-dialog-selected-records"]')!, '1,9')
    expect(el.querySelector('[data-testid="print-dialog-selection-error"]')?.textContent).toContain('1 - 5')
    expect(el.querySelector<HTMLButtonElement>('[data-testid="print-dialog-submit"]')!.disabled).toBe(true)
  })

  it('clears current-only when switching to selected records and keeps all range behavior unchanged', () => {
    const onAdvancedChange = vi.fn()
    const el = render({
      recordTotal: 5,
      initialAdvanced: { ...DEFAULT_PRINT_ADVANCED, currentOnly: true },
      onAdvancedChange
    })
    expect(el.querySelector<HTMLInputElement>('[data-testid="print-dialog-count"]')!.disabled).toBe(true)
    change(el.querySelector<HTMLSelectElement>('[data-testid="print-dialog-range"]')!, 'selected')
    expect(onAdvancedChange).toHaveBeenCalledWith({ currentOnly: false })
  })
})
