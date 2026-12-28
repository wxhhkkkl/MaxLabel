// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DataSourceEditor from '@/dialogs/DataSourceEditor'
import type { DataSource } from '@/types'

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  // 数据源编辑器读取授权状态；测试里按默认（常量可用）处理。
  vi.stubGlobal('maxlabel', {
    entitlement: {
      status: () => Promise.resolve({ ok: false }),
      onChanged: () => () => undefined
    }
  })
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  vi.unstubAllGlobals()
})

function mount(source: DataSource, onChange: (next: DataSource) => void, extra: Partial<Parameters<typeof DataSourceEditor>[0]> = {}): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(DataSourceEditor, { layout: 'fields', source, datasets: {}, onChange, ...extra }))
  })
  return container
}

/** React 劫持了 value setter，必须走原型上的原生 setter。 */
function typeTextarea(el: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('数据源编辑器的共享变量名', () => {
  it('修改常量内容时保留已设置的共享变量名', () => {
    const changes: DataSource[] = []
    const el = mount({ kind: 'constant', value: '旧值', sharedName: 'Batch' }, (next) => changes.push(next))
    const textarea = el.querySelector<HTMLTextAreaElement>('[data-testid="constant-source-value"]')!
    typeTextarea(textarea, '新值')

    expect(changes.at(-1)).toEqual({ kind: 'constant', value: '新值', sharedName: 'Batch' })
  })

  it('插入控制字符时保留已设置的共享变量名', () => {
    const changes: DataSource[] = []
    const el = mount({ kind: 'constant', value: 'AB', sharedName: 'Batch' }, (next) => changes.push(next))

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="constant-insert-char"]')!.click())
    act(() => el.querySelector<HTMLElement>('[data-testid="insert-char-row-SOH"]')!.click())
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="insert-char-insert"]')!.click())

    expect(changes.at(-1)).toEqual({ kind: 'constant', value: 'AB<SOH>', sharedName: 'Batch' })
  })

  it('单行文本的常量内容禁止输入/粘贴换行，多行文本保留换行', () => {
    const singleChanges: DataSource[] = []
    const onConfirm = vi.fn()
    const single = mount({ kind: 'constant', value: 'AB' }, (next) => singleChanges.push(next), { singleLine: true, onConfirm })
    const singleArea = single.querySelector<HTMLTextAreaElement>('[data-testid="constant-source-value"]')!
    typeTextarea(singleArea, 'A\nB')
    expect(singleChanges.at(-1)).toEqual({ kind: 'constant', value: 'AB' })
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    act(() => { singleArea.dispatchEvent(enter) })
    expect(enter.defaultPrevented).toBe(true)
    // 单行文本在常量内容里按回车 = 点击确认按钮。
    expect(onConfirm).toHaveBeenCalledTimes(1)

    const multiChanges: DataSource[] = []
    const multi = mount({ kind: 'constant', value: 'AB' }, (next) => multiChanges.push(next))
    const multiArea = multi.querySelector<HTMLTextAreaElement>('[data-testid="constant-source-value"]')!
    typeTextarea(multiArea, 'A\nB')
    // 多行文本的换行在数据源里统一存成 <CR><LF> 记号，画布/打印解码后仍按正常换行显示。
    expect(multiChanges.at(-1)).toEqual({ kind: 'constant', value: 'A<CR><LF>B' })

    // 多行文本按回车插入换行记号，而不是在编辑框里换行。
    multiArea.setSelectionRange(2, 2)
    const multiEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    act(() => { multiArea.dispatchEvent(multiEnter) })
    expect(multiEnter.defaultPrevented).toBe(true)
    expect(multiChanges.at(-1)).toEqual({ kind: 'constant', value: 'AB<CR><LF>' })
  })
})

describe('数据源类型前置图标', () => {
  it('展开数据源类型列表时，每个选项都直接显示彩色图标', () => {
    const el = mount({ kind: 'constant', value: 'A' }, () => undefined)
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="source-kind-trigger"]')!.click())
    const list = el.querySelector<HTMLElement>('[data-testid="source-kind-list"]')
    expect(list).not.toBeNull()
    const icons = Array.from(el.querySelectorAll<HTMLElement>('[data-testid^="source-kind-list-icon-"]'))
    expect(icons.map((icon) => [icon.getAttribute('data-kind'), icon.getAttribute('data-color')])).toEqual([
      ['constant', '#2E6E93'],
      ['serial', '#2F855A'],
      ['date', '#B7791F'],
      ['time', '#6B46C1'],
      ['database', '#2C7A7B'],
      ['keyboard', '#4A5568'],
      ['script', '#C53030']
    ])
  })

  it('数据源类型下拉前显示与子串列表同色的彩色徽标', () => {
    const renderIcon = (source: DataSource, extra: Partial<Parameters<typeof DataSourceEditor>[0]> = {}) => {
      if (root) { act(() => root!.unmount()); root = null }
      container?.remove(); container = null
      const el = mount(source, () => undefined, extra)
      const icon = el.querySelector<HTMLElement>('[data-testid="source-kind-icon"]')!
      return [icon.getAttribute('data-kind'), icon.getAttribute('data-color'), icon.textContent]
    }
    expect(renderIcon({ kind: 'constant', value: 'A' })).toEqual(['constant', '#2E6E93', 'A'])
    expect(renderIcon({ kind: 'database', dataset: 'd', field: 'f' }, { datasets: { d: { name: 'd', columns: ['f'], rows: [['x']] } } })).toEqual(['database', '#2C7A7B', '▤'])
    expect(renderIcon({ kind: 'serial', prefix: '', start: 1, step: 1, digits: 1, current: 1 })).toEqual(['serial', '#2F855A', '#'])
  })
})

describe('数据源编辑器的单标签多记录选择', () => {
  it('数据集设置了每标签多条记录时，在字段名后显示第几条记录下拉并写回 recordOffset', () => {
    const changes: DataSource[] = []
    const datasets = {
      数据: { name: '数据', columns: ['名称'], rows: [['甲'], ['乙'], ['丙'], ['丁']], recordsPerLabel: 2 }
    }
    const el = mount({ kind: 'database', dataset: '数据', field: '名称', recordOffset: 0 }, (next) => changes.push(next), { datasets })
    const offset = el.querySelector<HTMLSelectElement>('[data-testid="database-record-offset"]')!
    expect(Array.from(offset.options).map((option) => option.value)).toEqual(['1', '2'])
    expect(offset.value).toBe('1')

    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => {
      setter.call(offset, '2')
      offset.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(changes.at(-1)).toMatchObject({ kind: 'database', dataset: '数据', field: '名称', recordOffset: 1 })
  })

  it('每标签只使用 1 条记录时不显示第几条记录下拉', () => {
    const datasets = {
      数据: { name: '数据', columns: ['名称'], rows: [['甲'], ['乙']], recordsPerLabel: 1 }
    }
    const el = mount({ kind: 'database', dataset: '数据', field: '名称', recordOffset: 0 }, () => undefined, { datasets })
    expect(el.querySelector('[data-testid="database-record-offset"]')).toBeNull()
  })
})
