// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DataPanel from '@/dialogs/DataPanel'
import { ABSENT_DONGLE, FEATURE_MATRIX } from '@shared/domain/entitlement'

let root: Root | null = null
let container: HTMLDivElement | null = null

function installApi() {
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
    share: {
      content: {
        page: vi.fn(async () => ({
          ok: true,
          items: [
            { id: 11, scope: 1, contentType: 4, name: 'cloud.csv', sizeBytes: 20, category: '数据源' },
            { id: 12, scope: 1, contentType: 2, name: 'template.msdx', sizeBytes: 20, category: '模板' }
          ]
        })),
        get: vi.fn(async () => ({
          ok: true,
          item: { id: 11, scope: 1, contentType: 4, name: 'cloud.csv', sizeBytes: 20, storageType: 1, content: '字段1,字段2\n甲,1\n乙,2\n丙,3\n' }
        }))
      },
      folders: { list: vi.fn(async () => ({ ok: true, items: [] })) }
    }
  }
}

async function click(testId: string) {
  const el = document.querySelector(`[data-testid="${testId}"]`) as HTMLElement
  expect(el).not.toBeNull()
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  delete (window as unknown as { maxlabel?: unknown }).maxlabel
})

describe('云数据源导入', () => {
  it('显示已导入数据集，并复用文件导入的预览、每条标签数据条数与替换确认流程', async () => {
    installApi()
    // jsdom 的 File 未实现 Blob.arrayBuffer；用 FileReader 补齐供 dataImport 读取。
    if (!File.prototype.arrayBuffer) {
      File.prototype.arrayBuffer = function () {
        return new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result as ArrayBuffer)
          reader.onerror = () => reject(reader.error)
          reader.readAsArrayBuffer(this)
        })
      }
    }
    const replaceAll = vi.fn()
    const replace = vi.fn()
    const importOne = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root!.render(
        createElement(DataPanel, {
          options: { mallBaseUrl: 'https://mall.example.com', mallTenantId: 1 },
          datasets: { 旧库: { name: '旧库', columns: ['字段1'], rows: [['旧值']] } },
          connections: {},
          onClose: () => undefined,
          onImport: importOne,
          onImportReplace: replace,
          onImportReplaceAll: replaceAll,
          onDelete: () => undefined,
          onConnectionSave: () => undefined,
          onConnectionDelete: () => undefined,
          onRenameField: () => undefined
        } as never)
      )
    })

    await click('database-import-type-cloud')
    await act(async () => { await Promise.resolve() })

    expect(document.querySelector('[data-testid="dataset-list-title"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="dataset-list-title"]')?.textContent).toContain('已导入的数据集')
    expect(document.querySelector('[data-testid="cloud-data-file-list"]')?.textContent).toContain('cloud.csv')
    // 非「数据源」分类的数据文件不展示。
    expect(document.querySelector('[data-testid="cloud-data-file-list"]')?.textContent).not.toContain('template.msdx')

    await click('cloud-data-import-11')
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="database-import-confirmation"]')).not.toBeNull()
    })
    const confirmation = document.querySelector('[data-testid="database-import-confirmation"]')
    expect(confirmation).not.toBeNull()
    expect(document.querySelector('[data-testid="database-import-preview"]')?.textContent).toContain('甲')
    expect(document.querySelector('[data-testid="database-import-records-per-label"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="database-import-replace-warning"]')?.textContent).toContain('旧库')
    expect(document.querySelector('[data-testid="dataset-list-title"]')).not.toBeNull()

    // 修改单个标签上使用数据条数后确认导入，应走现有替换逻辑并保留该设置。
    const input = document.querySelector('[data-testid="database-import-records-per-label"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(input, '2')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click('database-import-confirm')
    await vi.waitFor(() => expect(replaceAll).toHaveBeenCalledTimes(1))

    expect(replaceAll).toHaveBeenCalledTimes(1)
    expect(importOne).not.toHaveBeenCalled()
    expect(replaceAll.mock.calls[0][0].recordsPerLabel).toBe(2)
    expect(document.querySelector('[data-testid="database-import-confirmation"]')).toBeNull()
    expect(document.querySelector('[data-testid="dataset-list-title"]')).not.toBeNull()
  })
})
