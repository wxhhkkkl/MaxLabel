// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DataSourceEditor from '@/dialogs/DataSourceEditor'
import { serialText } from '@shared/domain/datasource'
import { ABSENT_DONGLE, FEATURE_MATRIX } from '@shared/domain/entitlement'
import type { DataSource, SerialSource } from '@/types'

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  vi.stubGlobal('maxlabel', {
    entitlement: {
      status: () => Promise.resolve({
        ok: true,
        state: {
          editable: true,
          edition: 'standard',
          editionLabel: '标准版',
          source: 'member',
          features: FEATURE_MATRIX.standard,
          subscriptionActive: true,
          offline: false,
          dongle: ABSENT_DONGLE,
          checkedAt: ''
        }
      }),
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

const INITIAL: SerialSource = { kind: 'serial', prefix: '', start: 1, step: 1, digits: 1, current: 1, charset: '', repeat: 1, repeatBasis: 'record', initialValueSource: 'default' }

async function mount(changes: DataSource[], initial: SerialSource = INITIAL, keyboardLabels: string[] = []): Promise<HTMLDivElement> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  function Harness() {
    const [source, setSource] = useState<DataSource>(initial)
    return createElement(DataSourceEditor, {
      layout: 'fields',
      source,
      datasets: {},
      keyboardLabels,
      onChange: (next: DataSource) => {
        changes.push(next)
        setSource(next)
      }
    })
  }
  await act(async () => {
    root!.render(createElement(Harness))
    // 等授权状态从主进程返回，序列号输入框才会启用。
    await Promise.resolve()
  })
  return container
}

/** React 劫持了 value setter，必须走原型上的原生 setter。 */
function typeInput(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function choose(el: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('序列号初始值', () => {
  it('单独放在「序列号设置」上方，并且能输入前导 0', async () => {
    const changes: DataSource[] = []
    const el = await mount(changes)

    const initialBox = el.querySelector<HTMLElement>('[data-testid="serial-initial-value"]')!
    const settings = el.querySelector<HTMLElement>('[data-testid="serial-settings"]')!
    expect(initialBox).not.toBeNull()
    // 初始值在设置组之外、且位于它前面。
    expect(settings.contains(initialBox)).toBe(false)
    expect(initialBox.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const input = initialBox.querySelector<HTMLInputElement>('[data-testid="serial-current"]')!
    expect(input.disabled).toBe(false)
    typeInput(input, '001')

    expect(changes.at(-1)).toMatchObject({ current: 1, start: 1, digits: 3 })
    // 输入框保留用户输入的 0，不被数字状态回写成 1。
    expect(input.value).toBe('001')

    const source = changes.at(-1) as SerialSource
    expect(serialText(source, 1)).toBe('001')
    expect(serialText(source, 2)).toBe('002')
    expect(serialText(source, 3)).toBe('003')
  })

  it('旧模板关闭补0时，输入前导 0 仍按输入位数输出', async () => {
    const changes: DataSource[] = []
    const el = await mount(changes, { ...INITIAL, padZero: false })
    const input = el.querySelector<HTMLInputElement>('[data-testid="serial-current"]')!
    typeInput(input, '001')

    const source = changes.at(-1) as SerialSource
    expect(source.padZero).toBe(true)
    expect(serialText(source, 1)).toBe('001')
    expect(serialText(source, 2)).toBe('002')
  })
})

describe('序列号初始值来源：键盘输入', () => {
  it('没有提示时自动给一个默认名（避开文档里已用的名字）', async () => {
    const changes: DataSource[] = []
    const el = await mount(changes, INITIAL, ['输入1'])
    choose(el.querySelector<HTMLSelectElement>('[data-testid="serial-initial-source"]')!, 'keyboard')

    expect(changes.at(-1)).toMatchObject({ initialValueSource: 'keyboard', initialValueField: '输入2' })
    expect(el.querySelector<HTMLInputElement>('[data-testid="serial-initial-prompt"]')!.value).toBe('输入2')
  })

  it('文档里还没有键盘输入时从「输入1」开始', async () => {
    const changes: DataSource[] = []
    const el = await mount(changes)
    choose(el.querySelector<HTMLSelectElement>('[data-testid="serial-initial-source"]')!, 'keyboard')

    expect(changes.at(-1)).toMatchObject({ initialValueSource: 'keyboard', initialValueField: '输入1' })
  })

  it('已有提示时保持不变', async () => {
    const changes: DataSource[] = []
    const el = await mount(changes, { ...INITIAL, initialValueField: '起始编号' })
    choose(el.querySelector<HTMLSelectElement>('[data-testid="serial-initial-source"]')!, 'keyboard')

    expect(changes.at(-1)).toMatchObject({ initialValueSource: 'keyboard', initialValueField: '起始编号' })
  })
})
