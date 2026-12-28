// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PrintDialog from '@/dialogs/PrintDialog'
import { DEFAULT_PRINT_ADVANCED } from '@shared/domain/printSettings'

const grid = { rows: 9, cols: 4, mediaType: 1 as const, printOrder: 'row' as const, startPos: 'tl' as const }

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

function render(overrides: Partial<Parameters<typeof PrintDialog>[0]> = {}): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(PrintDialog, {
      title: '测试',
      printerLabel: 'Microsoft Print to PDF',
      printerPosition: 'PORTPROMPT:',
      commandOutput: false,
      count: 1,
      setCount: vi.fn(),
      copies: 1,
      setCopies: vi.fn(),
      startRecord: 1,
      setStartRecord: vi.fn(),
      startLabel: 1,
      setStartLabel: vi.fn(),
      datasetFields: [],
      printRange: 'all',
      setPrintRange: vi.fn(),
      selectedRecords: '',
      setSelectedRecords: vi.fn(),
      advanced: { ...DEFAULT_PRINT_ADVANCED },
      setAdvanced: vi.fn(),
      onPrinterProperties: vi.fn(),
      onPreview: vi.fn(),
      onTestPrint: vi.fn(),
      onHelp: vi.fn(),
      onClose: vi.fn(),
      onPrint: vi.fn(),
      labelLayout: grid,
      ...overrides
    }))
  })
  return container
}

describe('打印对话框「选取起始标签」', () => {
  it('平张按标签格式的行列排布（9 行 × 4 列）', () => {
    const el = render()
    const cells = el.querySelectorAll('[data-testid="print-start-label-grid"] button')
    expect(cells).toHaveLength(36)
    const gridEl = el.querySelector<HTMLElement>('[data-testid="print-start-label-grid"]')!
    expect(gridEl.style.gridTemplateColumns).toBe('repeat(4, 1fr)')
  })

  it('非平张（卷筒 / 条幅）不显示选取起始标签', () => {
    const el = render({ labelLayout: { ...grid, mediaType: 0 } })
    expect(el.querySelectorAll('button[data-testid^="print-start-label-"]')).toHaveLength(0)
    expect(el.querySelector('[data-testid="print-dialog-start-labels"]')).toBeNull()
  })

  it('序号跟随起始角：右上起排时左上角是第 2 个位置', () => {
    const el = render({ labelLayout: { rows: 2, cols: 2, mediaType: 1, printOrder: 'row', startPos: 'tr' } })
    const cells = Array.from(el.querySelectorAll('button[data-testid^="print-start-label-"]'))
    expect(cells.map((cell) => cell.textContent)).toEqual(['2', '1', '4', '3'])
  })

  it('命令输出方式也可选取起始标签并勾选自动跟踪起始标签位置', () => {
    const el = render({ commandOutput: true, startLabel: 3 })
    expect(el.querySelector('[data-testid="print-dialog-start-disabled"]')).toBeNull()
    const cells = el.querySelectorAll('[data-testid="print-start-label-grid"] button')
    expect(cells).toHaveLength(36)
    expect(el.querySelector('[data-testid="print-start-label-3"]')!.textContent).toBe('1')
    const track = el.querySelector<HTMLInputElement>('[data-testid="print-option-track-start"]')!
    expect(track.disabled).toBe(false)
  })

  it('点选格子把起始标签设为对应的拼版位置', () => {
    const setStartLabel = vi.fn()
    const el = render({ setStartLabel })
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="print-start-label-6"]')!.click())
    expect(setStartLabel).toHaveBeenCalledWith(6)
  })
})
