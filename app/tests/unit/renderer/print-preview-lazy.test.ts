import { describe, expect, it, vi } from 'vitest'
import type { DocTab } from '@/features/workspace/useDocumentWorkspace'
import { sampleDoc, printerConfig } from '../../helpers/factories'

const render = vi.hoisted(() => vi.fn(async () => 'data:image/png;base64,AA=='))

vi.mock('@/print/renderLabel', () => ({
  pageSizeMm: () => ({ widthMm: 60, heightMm: 40 }),
  renderLabelDataUrl: render
}))

import { createPrintPreviewSession } from '@/features/printing/printPreviewService'

function tab(doc: ReturnType<typeof sampleDoc>, count = 3): DocTab {
  return {
    key: 'tab-1', title: doc.name, doc, selectedId: null, count, copies: 1, datasetName: '',
    zoom: 1, tool: 'select', recordIdx: 0, startLabel: 0, path: 'C:/labels/test.msdx', dirty: false, revision: 1
  }
}

function input(count = 3) {
  const doc = sampleDoc()
  return {
    doc,
    tab: tab(doc, count),
    printer: printerConfig(),
    autoCount: false,
    advanced: { copyField: false, copyFieldName: '', firstCopyAsk: false, dupcheck: false, currentOnly: false, updateSerial: false },
    keyboardValues: {},
    allowScript: false,
    includeSuppressed: false,
    autoRotateOutput: false
  }
}

describe('打印预览按需渲染', () => {
  it('打开预览前不渲染任何页面，只有请求某一页时才渲染', async () => {
    render.mockClear()
    const session = await createPrintPreviewSession(input(3))
    expect(session.pageCount).toBe(3)
    expect(session.widthMm).toBe(60)
    expect(session.heightMm).toBe(40)
    expect(render).not.toHaveBeenCalled()

    const second = await session.renderPage(2)
    expect(second).toBe('data:image/png;base64,AA==')
    expect(render).toHaveBeenCalledTimes(1)
    const scene = (render.mock.calls[0] as unknown as [unknown, { scene: { labelIndex: number }, outline: boolean }])[1]
    expect(scene.scene.labelIndex).toBe(3)
    expect(scene.outline).toBe(false)

    await session.renderPage(0)
    expect(render).toHaveBeenCalledTimes(2)
  })

  it('拒绝越界页号', async () => {
    const session = await createPrintPreviewSession(input(2))
    await expect(session.renderPage(-1)).rejects.toThrow()
    await expect(session.renderPage(2)).rejects.toThrow()
  })
})
