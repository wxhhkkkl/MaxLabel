// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PrintDock from '@/editor/PrintDock'
import { sampleDoc } from '../helpers/factories'
import { ABSENT_DONGLE, FEATURE_MATRIX } from '@shared/domain/entitlement'

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  ;(window as unknown as { maxlabel: unknown }).maxlabel = {
    entitlement: {
      status: async () => ({
        ok: true,
        state: {
          editable: true,
          edition: 'professional',
          editionLabel: '专业版',
          source: 'member',
          features: FEATURE_MATRIX.professional,
          subscriptionActive: true,
          offline: false,
          dongle: ABSENT_DONGLE,
          checkedAt: ''
        }
      }),
      onChanged: () => () => undefined
    },
    listPrinters: async () => ({ printers: [] })
  }
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  delete (window as unknown as { maxlabel?: unknown }).maxlabel
})

describe('PrintDock tabless layout', () => {
  it('shows parameter settings directly without tab switching', () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root!.render(createElement(PrintDock, {
        doc: sampleDoc(),
        busy: false,
        count: 1,
        setCount: vi.fn(),
        copies: 1,
        setCopies: vi.fn(),
        recordIndex: 0,
        recordTotal: 0,
        onRecordChange: vi.fn(),
        onPrinterSettings: vi.fn(),
        onData: vi.fn(),
        onPrint: vi.fn()
      }))
    })
    expect(container.querySelector('[data-testid="print-tab-params"]')).toBeNull()
    expect(container.querySelector('[data-testid="print-tab-server"]')).toBeNull()
    expect(container.querySelector('[data-testid="print-tab-help"]')).toBeNull()
    expect(container.querySelector('[data-testid="print-dock-title"]')?.textContent).toBe('打印快捷面板')
    const dock = container.querySelector<HTMLElement>('[data-testid="print-dock"]')!
    expect(dock.style.width).toBe('340px')
    expect(dock.textContent).toContain('键盘输入数据')

    // 第三个区域改为带边框的「打印」区，包含打印机、数量与打印按钮。
    const printSection = container.querySelector<HTMLElement>('[data-testid="print-action-section"]')
    expect(printSection).not.toBeNull()
    expect(printSection!.style.borderTopStyle).toBe('solid')
    expect(printSection!.querySelector('[data-testid="print-action-title"]')?.textContent).toBe('打印')
    expect(printSection!.querySelector('[data-testid="print-printer"]')).not.toBeNull()
    expect(printSection!.querySelector('[data-testid="print-count"]')).not.toBeNull()
    expect(printSection!.querySelector('[data-testid="print-copies"]')).not.toBeNull()
    expect(printSection!.querySelector('[data-testid="print-submit"]')).not.toBeNull()
  })

  it('shows the shared quick search box above the record number when a database is bound', () => {
    const onLocateSearch = vi.fn(() => ({ ok: true as const, index: 2 }))
    const onLocateContentChange = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root!.render(createElement(PrintDock, {
        doc: sampleDoc(),
        busy: false,
        count: 1,
        setCount: vi.fn(),
        copies: 1,
        setCopies: vi.fn(),
        recordIndex: 0,
        recordTotal: 4,
        onRecordChange: vi.fn(),
        onPrinterSettings: vi.fn(),
        onData: vi.fn(),
        onPrint: vi.fn(),
        locateField: 'customer_saas_id',
        locateContent: '3',
        onLocateContentChange,
        onLocateSearch
      }))
    })
    const quick = container.querySelector<HTMLElement>('[data-testid="print-db-quick-search"]')
    expect(quick).not.toBeNull()
    expect(quick!.textContent).toContain('customer_saas_id')
    const position = container.querySelector('[data-testid="print-record-position"]')!
    expect(quick!.compareDocumentPosition(position) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    expect(container.querySelector('[data-testid="print-dataset-name"]')).toBeNull()
    expect(container.querySelector('[data-testid="print-input-data"]')?.textContent).not.toContain('test.txt')
    expect(container.querySelector('[data-testid="print-input-data"]')?.textContent).not.toContain('管理')

    const input = quick!.querySelector<HTMLInputElement>('[data-testid="print-db-search-input"]')!
    expect(input.value).toBe('3')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, '4')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onLocateContentChange).toHaveBeenCalledWith('4')

    const submit = quick!.querySelector<HTMLButtonElement>('[data-testid="print-db-search-submit"]')!
    expect(submit.textContent).toContain('查找记录')
    act(() => submit.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(onLocateSearch).toHaveBeenCalledTimes(1)
  })

  it('places settings gears on all three blocks and a locate icon on the database block', () => {
    const onData = vi.fn()
    const onOpenLocate = vi.fn()
    const onOpenPrintDialog = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root!.render(createElement(PrintDock, {
        doc: sampleDoc(),
        busy: false,
        count: 1,
        setCount: vi.fn(),
        copies: 1,
        setCopies: vi.fn(),
        recordIndex: 0,
        recordTotal: 4,
        onRecordChange: vi.fn(),
        onPrinterSettings: vi.fn(),
        onData,
        onOpenLocate,
        onOpenPrintDialog,
        onPrint: vi.fn()
      }))
    })
    const db = container.querySelector<HTMLElement>('[data-testid="print-db-position"]')!
    const input = container.querySelector<HTMLElement>('[data-testid="print-input-data"]')!
    const action = container.querySelector<HTMLElement>('[data-testid="print-action-section"]')!
    expect(db.querySelector('[data-testid="print-db-settings"]')).not.toBeNull()
    expect(db.querySelector('[data-testid="print-db-locate"]')).not.toBeNull()
    const inputGear = input.querySelector<HTMLButtonElement>('[data-testid="print-input-settings"]')
    expect(inputGear).not.toBeNull()
    expect(inputGear!.disabled).toBe(true)
    expect(inputGear!.style.cursor).toBe('not-allowed')
    expect(action.querySelector('[data-testid="print-action-settings"]')).not.toBeNull()

    const click = (testId: string) => act(() => {
      (container!.querySelector(`[data-testid="${testId}"]`) as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    click('print-db-settings')
    click('print-input-settings')
    expect(onData).toHaveBeenCalledTimes(1)
    click('print-db-locate')
    expect(onOpenLocate).toHaveBeenCalledTimes(1)
    click('print-action-settings')
    expect(onOpenPrintDialog).toHaveBeenCalledTimes(1)
  })
})
