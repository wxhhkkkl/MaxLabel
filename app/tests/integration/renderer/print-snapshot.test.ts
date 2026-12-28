import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { DocTab } from '@/features/workspace/useDocumentWorkspace'
import { printerConfig, sampleDoc } from '../../helpers/factories'

vi.mock('@/print/renderLabel', () => ({
  pageSizeMm: () => ({ widthMm: 60, heightMm: 40 }),
  renderLabelDataUrl: vi.fn(async () => 'data:image/png;base64,AA==')
}))
vi.mock('@/print/driverPage', () => ({
  renderDriverPage: vi.fn(async () => ({ kind: 'svg', svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }))
}))
vi.mock('@/print/bitmapSource', () => ({
  prepareBitmapsForPrintJob: vi.fn(async (job: unknown) => job)
}))
vi.mock('@/features/printing/printJobJournal', () => ({
  printJobJournal: { begin: vi.fn(), progress: vi.fn(), finish: vi.fn(), serialCommitted: vi.fn() }
}))

import { executePrint, type PrintExecutionDeps } from '@/features/printing/printExecutor'

function tab(doc: LabelDoc): DocTab {
  return {
    key: 'tab-1', title: '测试', doc, selectedId: null, count: 2, copies: 1, datasetName: '',
    zoom: 1, tool: 'select', recordIdx: 0, startLabel: 0, path: 'C:/labels/test.msdx', dirty: false, revision: 1
  }
}

function deps(doc: LabelDoc, logSnapshot = vi.fn()): PrintExecutionDeps {
  return {
    sourceDoc: doc,
    printTab: tab(doc),
    printer: printerConfig({ driver: 'tspl', port: { type: 'driver', encoding: 'utf8' } }),
    options: {
      allowScript: false,
      printNonPrintable: false,
      autoRotateOutput: false,
      advanced: { autoCount: false, copyField: false, copyFieldName: '', firstCopyAsk: false, dupcheck: false, currentOnly: false, updateSerial: false },
      keyboardValues: {}
    },
    refreshAutoDb: async (source) => ({ doc: source, error: null, revision: 1 }),
    bumpSerial: vi.fn(async () => ({ ok: true })),
    logPrint: vi.fn(async () => undefined),
    logSnapshot,
    setBusy: vi.fn(),
    setStatus: vi.fn()
  }
}

function installWindow() {
  ;(globalThis as { window?: unknown }).window = {
    maxlabel: {
      printLabel: vi.fn(async () => ({ ok: true, status: 'submitted' })),
      printCommand: vi.fn(async () => ({ ok: true, status: 'submitted' })),
      printCommandFile: vi.fn(async () => ({ ok: true, status: 'submitted' }))
    },
    prompt: vi.fn()
  }
}

beforeEach(() => vi.clearAllMocks())

describe('print snapshot capture', () => {
  it('captures final template and resolved printed values without images', async () => {
    installWindow()
    const doc = sampleDoc({
      objects: [
        { id: 'text', type: 'text', x: 2, y: 2, w: 30, h: 6, rotation: 0, fontFamily: 'Arial', fontSize: 4, source: { kind: 'constant', value: '模板常量' } } as LabelDoc['objects'][number],
        { id: 'code', type: 'barcode', x: 2, y: 10, w: 30, h: 12, rotation: 0, symbology: 'code128', source: { kind: 'database', dataset: 'rows', field: 'code' } } as LabelDoc['objects'][number]
      ],
      datasets: { rows: { name: 'rows', columns: ['code'], rows: [['A-1'], ['B-2']], recordsPerLabel: 1 } }
    })
    const logSnapshot = vi.fn()
    const d = deps(doc, logSnapshot)
    d.printTab.count = 2
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(logSnapshot).toHaveBeenCalledTimes(1)
    const report = logSnapshot.mock.calls[0][0] as {
      snapshot: {
        template: { doc: { objects: unknown[]; datasets?: { rows?: { rows: unknown[] } } } }
        data: { pages: Array<{ labels: Array<{ labelIndex: number; primitives: Array<{ objectId: string; value?: string }>; context?: { recordRow?: string[] } }> }> }
      }
    }
    expect(report.snapshot.template.doc.objects).toHaveLength(2)
    expect(report.snapshot.template.doc.datasets?.rows?.rows).toEqual([])
    const labels = report.snapshot.data.pages.flatMap((page) => page.labels)
    expect(labels).toHaveLength(2)
    expect(labels[0].primitives).toEqual([
      { objectId: 'text', kind: 'text', value: '模板常量' },
      { objectId: 'code', kind: 'barcode', value: 'A-1' }
    ])
    expect(labels[1].primitives[1]).toMatchObject({ objectId: 'code', value: 'B-2' })
    expect(labels[1].context?.recordRow).toEqual(['B-2'])
  })

  it('does not capture snapshot for test prints', async () => {
    installWindow()
    const logSnapshot = vi.fn()
    await executePrint(true, deps(sampleDoc(), logSnapshot), {})
    expect(logSnapshot).not.toHaveBeenCalled()
  })
})
