// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FormatBar from '@/editor/FormatBar'
import type { BarcodeObj, LabelObject } from '@/types'

let root: Root | null = null
let container: HTMLDivElement | null = null

function barcode(overrides: Partial<BarcodeObj> = {}): BarcodeObj {
  return {
    id: 'barcode-1',
    type: 'barcode',
    x: 0,
    y: 0,
    w: 40,
    h: 12,
    rotation: 0,
    symbology: 'code128',
    showText: true,
    fontFamily: 'Arial',
    fontSize: (8 * 25.4) / 72,
    bold: false,
    italic: false,
    underline: false,
    reverse: false,
    color: '#000000',
    source: { kind: 'constant', value: '1234567890' },
    barcodeOptions: { humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0 },
    ...overrides
  }
}

function render(obj: LabelObject | null, onPatch = vi.fn(), extra: Partial<Parameters<typeof FormatBar>[0]> = {}): HTMLDivElement {
  if (!root || !container) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  }
  act(() => {
    root!.render(
      createElement(FormatBar, {
        obj,
        onPatch,
        onGroup: () => undefined,
        onUngroup: () => undefined,
        onProps: () => undefined,
        ...extra
      })
    )
  })
  return container
}

function button(el: HTMLElement, title: string): HTMLButtonElement {
  const found = el.querySelector<HTMLButtonElement>(`button[title="${title}"]`)
  if (!found) throw new Error(`missing button: ${title}`)
  return found
}

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
})

describe('FormatBar 选中条码时的人读文字格式', () => {
  it('启用字体、字号与粗体/斜体/下划线/反白按钮', () => {
    const el = render(barcode())
    expect(el.querySelector<HTMLSelectElement>('[data-testid="format-font-family"]')!.disabled).toBe(false)
    expect(el.querySelector<HTMLInputElement>('[data-testid="format-font-size"]')!.disabled).toBe(false)
    for (const title of ['粗体', '斜体', '下划线', '反白']) {
      expect(button(el, title).disabled).toBe(false)
    }
  })

  it('粗体/斜体/下划线/反白写到条码的人读文字样式字段', () => {
    const onPatch = vi.fn()
    const el = render(barcode(), onPatch)
    button(el, '粗体').click()
    button(el, '斜体').click()
    button(el, '下划线').click()
    button(el, '反白').click()
    expect(onPatch.mock.calls.map((call) => call[0])).toEqual([
      { bold: true },
      { italic: true },
      { underline: true },
      { reverse: true }
    ])
  })

  it('字体与颜色作用于条码', () => {
    const onPatch = vi.fn()
    const el = render(barcode(), onPatch)
    const family = el.querySelector<HTMLSelectElement>('[data-testid="format-font-family"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => {
      setter.call(family, '宋体')
      family.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onPatch).toHaveBeenCalledWith({ fontFamily: '宋体', printerFont: undefined })
  })

  it('字体下拉最下方按当前打印机追加打印机字体，选中后写入 printerFont', () => {
    const onPatch = vi.fn()
    const el = render(barcode(), onPatch, { printerDriver: 'tspl', printerBrand: 'Gprinter' })
    const family = el.querySelector<HTMLSelectElement>('[data-testid="format-font-family"]')!
    const groups = family.querySelectorAll('optgroup')
    expect(groups).toHaveLength(1)
    expect(family.lastElementChild).toBe(groups[0])
    const options = [...groups[0].querySelectorAll('option')]
    expect(options.map((option) => option.value)).toEqual(expect.arrayContaining(['printer:Font1', 'printer:Font4']))
    expect(options.map((option) => option.textContent)).toEqual(expect.arrayContaining(['GP Font 1', 'GP Font 4']))

    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => {
      setter.call(family, 'printer:Font4')
      family.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onPatch).toHaveBeenCalledWith({ printerFont: 'Font4', fontFamily: 'Courier New' })
  })

  it('已绑定打印机字体的对象下拉回显对应项', () => {
    const el = render(barcode({ printerFont: 'Font4', fontFamily: 'Courier New' }), vi.fn(), { printerDriver: 'tspl', printerBrand: 'Gprinter' })
    expect(el.querySelector<HTMLSelectElement>('[data-testid="format-font-family"]')!.value).toBe('printer:Font4')
  })

  it('对齐按钮只写 humanAlign，其余条码选项交给上层按对象合并', () => {
    const onPatch = vi.fn()
    const el = render(barcode({ barcodeOptions: { humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 2 } }), onPatch)
    button(el, '居左').click()
    expect(onPatch).toHaveBeenCalledWith({ barcodeOptions: { humanAlign: 'left' } })
  })

  it('当前 humanAlign 反映在按钮激活态', () => {
    const el = render(barcode({ barcodeOptions: { humanPosition: 'below', humanAlign: 'right', humanOffsetMm: 0 } }))
    expect(button(el, '居右').getAttribute('data-active')).toBe('true')
    expect(button(el, '居左').getAttribute('data-active')).not.toBe('true')
  })

  it('文字对象的居左/居中/居右/撑满同时写入对齐与文本停靠', () => {
    const onPatch = vi.fn()
    const text = {
      id: 'text-1', type: 'text' as const, x: 0, y: 0, w: 30, h: 8, rotation: 0,
      fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left' as const,
      color: '#000000', textType: 'multi' as const, textDock: 'left' as const,
      source: { kind: 'constant' as const, value: '12345678' }
    }
    const el = render(text, onPatch)
    button(el, '居左').click()
    button(el, '居中').click()
    button(el, '居右').click()
    button(el, '撑满（两端对齐）').click()
    expect(onPatch.mock.calls.map((call) => call[0])).toEqual([
      { align: 'left', textDock: 'left' },
      { align: 'center', textDock: 'center' },
      { align: 'right', textDock: 'right' },
      { align: 'justify', textDock: 'both' }
    ])
  })

  it('文本停靠方向决定工具栏当前激活的对齐按钮', () => {
    const text = {
      id: 'text-1', type: 'text' as const, x: 0, y: 0, w: 30, h: 8, rotation: 0,
      fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left' as const,
      color: '#000000', textType: 'multi' as const, textDock: 'both' as const,
      source: { kind: 'constant' as const, value: '12345678' }
    }
    const el = render(text, vi.fn())
    expect(button(el, '居左').getAttribute('data-active')).toBe('true')
    expect(button(el, '撑满（两端对齐）').getAttribute('data-active')).not.toBe('true')
  })
})
