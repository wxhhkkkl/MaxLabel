import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import { normalizeDocument } from '@shared/domain'
import type { DocTab } from '@/features/workspace/useDocumentWorkspace'
import { printerConfig, sampleDoc } from '../../helpers/factories'
import { loadPrinterList } from '@/features/shell/printerCache'

vi.mock('@/features/shell/printerCache', () => ({ loadPrinterList: vi.fn() }))

vi.mock('@/print/renderLabel', () => ({
  pageSizeMm: () => ({ widthMm: 60, heightMm: 40 }),
  renderLabelDataUrl: vi.fn(async () => 'data:image/png;base64,AA==')
}))

vi.mock('@/print/driverPage', () => ({
  renderDriverPage: vi.fn(async () => ({ kind: 'svg', svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>vector</text></svg>' }))
}))

vi.mock('@/print/bitmapSource', () => ({
  prepareBitmapsForPrintJob: vi.fn(async (job: unknown) => job)
}))

vi.mock('@/print/gdiJob', () => ({
  buildGdiPrintJob: vi.fn(async (_sheets: unknown, printer: PrintExecutionDeps['printer']) => ({
    printerName: printer.printerName, widthMm: 210, heightMm: 297, pages: []
  }))
}))

vi.mock('@/features/printing/printJobJournal', () => ({
  printJobJournal: {
    begin: vi.fn(),
    progress: vi.fn(),
    finish: vi.fn(),
    serialCommitted: vi.fn()
  }
}))

import { executePrint, type PrintExecutionDeps } from '@/features/printing/printExecutor'
import { renderDriverPage } from '@/print/driverPage'
import { imageObject } from '../../helpers/color'
import { randomBytes } from 'node:crypto'
import { encryptHanxin, decryptHanxin } from '../../../src/main/hanxinCrypto'
import { encryptedScene, previewCiphertexts } from '@/features/printing/hanxin'
import { resolveObjectText } from '@shared/domain/datasource'
import { serialWriteback } from '@/features/printing/serialWriteback'
import { redactTemplateJson } from '@main/ipc/validation'
import { advanceDocumentSerials } from '@/features/printing/printJob'
import { snapshotImageDirectories } from '@/features/printing/imageDirectories'
import { materializeScenePrimitive, resolvePrintScene } from '@shared/print/scene'
import { dataCtx } from '../../helpers/factories'
import { createPrintSnapshotPackage, buildPrintSnapshotPage } from '@shared/print/printSnapshot'
import { fromDocJson, toMsdx } from '@/io/msdx'
import { prepareBitmapsForPrintJob } from '@/print/bitmapSource'
import { printJobJournal } from '@/features/printing/printJobJournal'

function tab(doc: LabelDoc, overrides: Partial<DocTab> = {}): DocTab {
  return {
    key: 'tab-1',
    title: '测试',
    doc,
    selectedId: null,
    count: 1,
    copies: 1,
    datasetName: '',
    zoom: 1,
    tool: 'select',
    recordIdx: 0,
    startLabel: 0,
    path: 'C:/labels/test.msdx',
    dirty: false,
    revision: 1,
    ...overrides
  }
}

function deps(doc: LabelDoc, printer = printerConfig(), overrides: Partial<PrintExecutionDeps> = {}): PrintExecutionDeps {
  return {
    sourceDoc: doc,
    printTab: tab(doc),
    printer,
    options: {
      allowScript: false,
      printNonPrintable: false,
      autoRotateOutput: false,
      advanced: {
        autoCount: false,
        copyField: false,
        copyFieldName: '',
        firstCopyAsk: false,
        dupcheck: false,
        currentOnly: false,
        updateSerial: true
      },
      keyboardValues: {}
    },
    refreshAutoDb: async (source) => ({ doc: source, error: null, revision: 1 }),
    bumpSerial: vi.fn(async () => ({ ok: true })),
    advanceRecord: vi.fn(async () => undefined),
    logPrint: vi.fn(async () => undefined),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
    ...overrides
  }
}

function installWindow(
  printLabel = vi.fn(async () => ({ ok: true, status: 'submitted' })),
  printCommand = vi.fn(async () => ({ ok: true, status: 'submitted' })),
  options: { nativeGdi?: boolean } = {}
) {
  const printGdiNative = vi.fn(async () => ({ ok: true }))
  const prompt = vi.fn()
  ;(globalThis as { window?: unknown }).window = {
    maxlabel: {
      printLabel,
      printCommand,
      stagePrintCommand: vi.fn(async () => {}),
      printCommandFile: vi.fn(async () => ({ ok: true, status: 'submitted' })),
      ...(options.nativeGdi ? { printGdiNative } : {})
    },
    prompt,
    // 原生 GDI 开关读取 localStorage：新安装默认开启（没有选项记录）。
    ...(options.nativeGdi ? { localStorage: { getItem: () => null } } : {})
  }
  return { printLabel, printCommand, printGdiNative, prompt }
}

beforeEach(() => {
  vi.clearAllMocks()
})

const tcpPrinter = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })

describe('print pipeline safety', () => {
  it.each([true, false])('keeps single-label driver media with border %s', async enabled => {
    const doc = sampleDoc({ widthMm: 60, heightMm: 40, layout: { rows: 3, cols: 2, mediaType: 1, shape: 'rect',
      rowGapMm: 1, colGapMm: 1, pageWidthMm: 210, pageHeightMm: 297, pageLeftMm: 5, pageTopMm: 10 } })
    const { printLabel } = installWindow()
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { startLabel: 1 }) })
    d.options.advanced.printBorder = enabled
    await executePrint(false, d, {})
    expect(printLabel.mock.calls[0]).toMatchObject({ 0: { widthMm: 60, heightMm: 40 } })
  })

  it('resolves filename suffixes once and advances their serials', () => {
    const doc = sampleDoc({ objects: [imageObject({ y: 2, imgType: 'datasource', source: { kind: 'constant', value: 'pic' },
      subSources: [{ kind: 'serial', start: 1, current: 1, step: 1, digits: 3, prefix: '' }, { kind: 'constant', value: '.png' }] })] })
    const read = (d: LabelDoc) => {
      const obj = materializeScenePrimitive(resolvePrintScene(d, dataCtx()).primitives[0])
      if (obj.type !== 'image' || !obj.source) throw new Error()
      return resolveObjectText({ ...obj, source: obj.source }, dataCtx())
    }
    expect(read(doc)).toBe('pic001.png')
    expect(read(advanceDocumentSerials(doc, 2))).toBe('pic003.png')
  })

  it('rejects files overwritten after preview before submitting', async () => {
    const { printLabel } = installWindow()
    const doc = sampleDoc({ objects: [imageObject({ y: 2, imgType: 'directory', linkPath: 'C:/pics' })] })
    const list = vi.fn().mockResolvedValueOnce({ ok: true, paths: ['a.png'], versions: ['1'] })
      .mockResolvedValueOnce({ ok: true, paths: ['a.png'], versions: ['2'] })
    Object.assign(window.maxlabel, { listDirectoryImages: list })
    const d = deps(doc)
    d.options.previewDirectories = await snapshotImageDirectories(doc.objects)
    await executePrint(false, d, {})
    expect(printLabel).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenCalledWith(expect.stringContaining('重新预览'))
  })

  it('excludes failed driver batches from history', async () => {
    installWindow(vi.fn(async () => ({ ok: false, status: 'failed' })))
    const d = deps(sampleDoc(), printerConfig(), { logSnapshot: vi.fn() })
    await executePrint(false, d, {})
    expect(d.logPrint).toHaveBeenCalledWith('driver', false, undefined, expect.anything(), expect.objectContaining({ status: 'failed', sentCount: 0 }))
    expect(d.logSnapshot).not.toHaveBeenCalled()
  })

  it('shows queue failure separately after successful submission', async () => {
    installWindow()
    const d = deps(sampleDoc(), printerConfig(), { logSnapshot: vi.fn().mockRejectedValue(new Error('disk full')) })
    await executePrint(false, d, {})
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('disk full'))
    expect(d.logPrint).toHaveBeenCalledTimes(1)
  })

  it('prints and reopens exact 18-digit keyboard serials', async () => {
    installWindow()
    const doc = sampleDoc()
    const code = doc.objects.find(o => o.type === 'barcode')!
    Object.assign(code.source, { initialValueSource: 'keyboard', initialValueField: 'number' })
    const kv = { number: '123456789012345678' }
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { count: 3 }) })
    expect(await executePrint(false, d, kv)).toBe(true)
    const rows = vi.mocked(d.logPrint).mock.calls[0][2]!
    expect(rows.map(row => row.split('SN-')[1])).toEqual(['123456789012345678', '123456789012345679', '123456789012345680'])
    const next = advanceDocumentSerials(doc, 3, '', kv)
    const saved = serialWriteback(doc, next)!(toMsdx(doc))!
    const reopened = fromDocJson(redactTemplateJson(saved))
    expect(reopened.objects.find(o => o.type === 'barcode')?.source).toMatchObject({ current: '123456789012345681' })
  })

  it('does not advance unprinted serials unless explicitly included', () => {
    const doc = sampleDoc()
    const code = doc.objects.find(o => o.type === 'barcode')!
    code.suppressPrint = true
    const current = (include: boolean) => advanceDocumentSerials(doc, 3, '', {}, include).objects.find(o => o.type === 'barcode')?.source
    expect(current(false)).toMatchObject({ current: 1001 })
    expect(current(true)).toMatchObject({ current: 1004 })
    code.visible = false
    expect(current(true)).toMatchObject({ current: 1001 })
  })

  it('counts distinct serial positions instead of physical copies at a boundary', async () => {
    installWindow()
    const doc = sampleDoc()
    Object.assign(doc.objects.find(o => o.type === 'barcode')!.source, { serialType: 'boundary', end: 1002 })
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { count: 2, copies: 2 }) })
    expect(await executePrint(false, d, {})).toBe(true)
    expect(vi.mocked(d.logPrint).mock.calls[0][2]?.map(row => row.split('SN-')[1])).toEqual(['1001', '1001', '1002', '1002'])
  })

  it('rejects invalid database initials before submitting any page', async () => {
    const { printLabel } = installWindow()
    const doc = sampleDoc({ datasets: { ds: { name: 'ds', columns: ['id'], rows: [['123'], ['ABC']] } } })
    Object.assign(doc.objects.find(o => o.type === 'barcode')!.source, { initialValueSource: 'database', initialValueField: 'id' })
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { count: 2, datasetName: 'ds' }) })
    expect(await executePrint(false, d, {})).toBe(false)
    expect(printLabel).not.toHaveBeenCalled()
  })

  it('prints the preview dataset without a second SQL query or unrelated history fields', async () => {
    installWindow()
    const doc = sampleDoc()
    const previewDoc = sampleDoc({ datasets: { ds: { name: 'ds', columns: ['id', 'private'], rows: [['OLD123', 'UNPRINTED_ROW']] } } })
    previewDoc.objects.find(o => o.type === 'barcode')!.source = { kind: 'database', dataset: 'ds', field: 'id' }
    const logSnapshot = vi.fn()
    const d = deps(doc, printerConfig(), { refreshAutoDb: vi.fn(), logSnapshot, printTab: tab(doc, { datasetName: 'ds' }) })
    d.options.previewDoc = previewDoc
    expect(await executePrint(false, d, { unused: 'UNPRINTED_KEY' })).toBe(true)
    expect(d.refreshAutoDb).not.toHaveBeenCalled()
    const snapshot = JSON.stringify(logSnapshot.mock.calls[0][0].snapshot)
    expect(snapshot).toContain('OLD123')
    expect(snapshot).not.toMatch(/UNPRINTED_ROW|UNPRINTED_KEY/)
  })

  it('requires confirmation for read-only serial jobs and never records a fictitious writeback', async () => {
    const { printLabel } = installWindow()
    const confirmPrintRisk = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    const d = deps(sampleDoc(), printerConfig(), { readOnly: true, confirmPrintRisk })
    expect(await executePrint(false, d, {})).toBe(false)
    expect(await executePrint(false, d, {})).toBe(true)
    expect(printLabel).toHaveBeenCalledOnce()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect(printJobJournal.serialCommitted).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('重码'))
  })

  it.each([true, false])('tracks incomplete record copies and retries only the rejected batch (%s)', async retry => {
    const { printLabel } = installWindow()
    printLabel.mockResolvedValueOnce({ ok: true, status: 'submitted' }).mockResolvedValueOnce({ ok: false, status: 'failed' })
    const doc = sampleDoc({ datasets: { ds: { name: 'ds', columns: ['id'], rows: [['A'], ['B'], ['C']] } } })
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { count: 2, copies: 60, datasetName: 'ds' }), confirmPrintRisk: () => retry })
    expect(await executePrint(false, d, {})).toBe(retry)
    expect(d.advanceRecord).toHaveBeenCalledWith('tab-1', retry ? 2 : 1, 1)
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: retry ? 120 : 100, records: retry ? 2 : 1 }, 1, expect.anything())
    if (retry) expect(printLabel.mock.calls[2]).toEqual(printLabel.mock.calls[1])
    else expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('尚缺 20'))
  })

  it('does not offer to retry an uncertain batch or tell the user to print missing copies', async () => {
    const { printLabel } = installWindow()
    printLabel.mockResolvedValueOnce({ ok: true, status: 'submitted' }).mockResolvedValueOnce({ ok: false, status: 'unknown' })
    const doc = sampleDoc()
    const confirmPrintRisk = vi.fn(() => true)
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { count: 2, copies: 60 }), confirmPrintRisk })
    expect(await executePrint(false, d, {})).toBe(false)
    expect(confirmPrintRisk).not.toHaveBeenCalled()
    expect(printLabel).toHaveBeenCalledTimes(2)
    expect(vi.mocked(d.setStatus).mock.calls.at(-1)?.[0]).not.toContain('补打')
  })

  it('tracks acknowledged slots even on partial command printing', async () => {
    const { printCommand } = installWindow()
    printCommand.mockResolvedValueOnce({ ok: true, status: 'submitted' }).mockResolvedValueOnce({ ok: false, status: 'failed' })
    const doc = sampleDoc({ layout: { rows: 2, cols: 1, mediaType: 1, shape: 'rect', rowGapMm: 0, colGapMm: 0 } })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 50, startLabel: 2 }), onPrinted: vi.fn() })
    expect(await executePrint(false, d, {})).toBe(false)
    expect(d.onPrinted).toHaveBeenCalledExactlyOnceWith(47)
  })

  const hxId = 'abcdef0123456789'
  const hxDoc = () => normalizeDocument(sampleDoc({ objects: [{
    id: 'hx', type: 'barcode', x: 2, y: 2, w: 18, h: 18, rotation: 0, symbology: 'hanxin', showText: false,
    barcodeOptions: { hanxinKeyId: hxId }, source: { kind: 'constant', value: 'PRIVATE-123' }
  }] }))

  it('prevents legacy v3 readers from silently printing encrypted templates in clear', () => {
    const json = toMsdx(hxDoc())
    const envelope = JSON.parse(json)
    expect(envelope.version).toBe(4)
    expect(fromDocJson(json).objects[0]).toMatchObject({ barcodeOptions: { hanxinKeyId: hxId } })
    delete envelope.doc.objects[0].barcodeOptions.hanxinKeyId
    expect(() => fromDocJson(JSON.stringify(envelope))).toThrow('密钥编号')
    expect(JSON.parse(toMsdx(sampleDoc())).version).toBe(3)
  })

  it('reuses actual preview ciphertext for driver output and protects the synced history', async () => {
    installWindow()
    const key = randomBytes(32)
    const hanxin = vi.fn(async ({ text }: { text: string }) => ({ text: encryptHanxin(hxId, key, text) }))
    Object.assign(window.maxlabel, { hanxin })
    const doc = hxDoc()
    const scene = await encryptedScene(resolvePrintScene(doc, dataCtx({ recordRow: ['PRIVATE-123'] })), previewCiphertexts('tab-1'))
    const p = scene.primitives[0]
    if (p.kind !== 'barcode') throw new Error()
    expect(decryptHanxin(p.value, () => key)).toEqual('PRIVATE-123')
    const page = buildPrintSnapshotPage(scene, 0, new Map())
    const snapshot = createPrintSnapshotPackage({ doc, renderObjects: doc.objects, pages: [page] })
    expect(JSON.stringify(snapshot)).not.toContain('PRIVATE-123')
    expect(JSON.stringify(snapshot)).toContain(p.value)
    await expect(executePrint(false, deps(doc), {})).resolves.toBe(true)
    expect(vi.mocked(renderDriverPage).mock.calls[0][1].scene?.primitives[0]).toMatchObject({ value: p.value })
    expect(hanxin).toHaveBeenCalledTimes(1)
  })

  it('never submits plaintext when the encryption key is missing', async () => {
    const { printLabel, printCommand } = installWindow()
    Object.assign(window.maxlabel, { hanxin: async () => ({ error: '没有密钥' }) })
    await expect(executePrint(false, deps(hxDoc()), {})).resolves.toBe(false)
    await expect(executePrint(false, deps(hxDoc(), tcpPrinter), {})).resolves.toBe(false)
    expect(printLabel).not.toHaveBeenCalled()
    expect(printCommand).not.toHaveBeenCalled()
  })

  it('passes ciphertext into command bitmap generation', async () => {
    installWindow()
    const key = randomBytes(32)
    Object.assign(window.maxlabel, { hanxin: async ({ text }: { text: string }) => ({ text: encryptHanxin(hxId, key, text) }) })
    await executePrint(false, deps(hxDoc(), tcpPrinter), {})
    const p = vi.mocked(prepareBitmapsForPrintJob).mock.calls[0][0].pages[0].scene.primitives[0]
    if (p.kind !== 'barcode') throw new Error()
    expect(decryptHanxin(p.value, () => key)).toBe('PRIVATE-123')
  })

  it('resolves directory images once and sends each physical label to the driver in order', async () => {
    installWindow()
    const paths = ['C:/pics/1.png', 'C:/pics/2.png', 'C:/pics/10.png']
    const listDirectoryImages = vi.fn(async () => ({ ok: true, paths }))
    Object.assign(window.maxlabel, { listDirectoryImages })
    const doc = sampleDoc({ objects: [imageObject({ y: 2, src: '', imgType: 'directory', linkPath: 'C:/pics' })] })
    const d = deps(doc, printerConfig(), { printTab: tab(doc, { count: 2, copies: 2 }) })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(listDirectoryImages).toHaveBeenCalledTimes(1)
    const sources = vi.mocked(renderDriverPage).mock.calls.map(([, options]) => {
      const image = options.scene?.primitives[0]
      return image?.kind === 'image' && image.sourceValue
    })
    expect(sources).toEqual([...paths, paths[0]])
  })

  it('reports the physical label count after a successful print for start-label tracking', async () => {
    installWindow()
    const onPrinted = vi.fn()
    const doc = sampleDoc({ layout: { rows: 3, cols: 3, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 } })
    const d = deps(doc, printerConfig(), { onPrinted, printTab: tab(doc, { count: 5, startLabel: 1 }) })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(onPrinted).toHaveBeenCalledWith(5)
  })

  it('reports the physical label count after command output for start-label tracking', async () => {
    const { printCommand } = installWindow()
    const onPrinted = vi.fn()
    const doc = sampleDoc({ layout: { rows: 3, cols: 3, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 } })
    const d = deps(doc, tcpPrinter, { onPrinted, printTab: tab(doc, { count: 5, startLabel: 3 }) })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printCommand).toHaveBeenCalled()
    expect(onPrinted).toHaveBeenCalledWith(5)
  })

  it('does not advance the start-label cursor for a test print', async () => {
    installWindow()
    const onPrinted = vi.fn()
    const doc = sampleDoc({ layout: { rows: 3, cols: 3, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 } })
    const d = deps(doc, printerConfig(), { onPrinted, printTab: tab(doc, { count: 5, startLabel: 1 }) })
    await expect(executePrint(true, d, {})).resolves.toBe(true)
    expect(onPrinted).not.toHaveBeenCalled()
  })

  it('reports the physical label count after a native GDI print', async () => {
    const { printGdiNative } = installWindow(undefined, undefined, { nativeGdi: true })
    const onPrinted = vi.fn()
    const doc = sampleDoc({ layout: { rows: 3, cols: 3, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 } })
    const printer = printerConfig({ printerName: 'Microsoft Print to PDF', port: { type: 'driver', encoding: 'utf8' } })
    const d = deps(doc, printer, { onPrinted, printTab: tab(doc, { count: 5, startLabel: 1 }) })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printGdiNative).toHaveBeenCalledOnce()
    expect(onPrinted).toHaveBeenCalledWith(5)
  })

  it.each(['failed', 'unknown', 'canceled'] as const)('only retries a confirmed pre-submit GDI failure (%s)', async status => {
    const { printLabel, printGdiNative } = installWindow(undefined, undefined, { nativeGdi: true })
    const result = { ok: false, status, canceled: status === 'canceled', retryWithChromium: true }
    printGdiNative.mockResolvedValueOnce(result)
    const d = deps(sampleDoc(), printerConfig({ printerName: 'Test', port: { type: 'driver', encoding: 'utf8' } }))
    await expect(executePrint(false, d, {})).resolves.toBe(status === 'failed')
    expect(printLabel).toHaveBeenCalledTimes(status === 'failed' ? 1 : 0)
    if (status !== 'failed') expect(d.bumpSerial).not.toHaveBeenCalled()
  })

  it('keeps canceled port enumeration from reaching preparation or submission', async () => {
    const { printCommand } = installWindow()
    const controller = new AbortController()
    const printer = printerConfig({ port: { type: 'usb', encoding: 'utf8' } })
    const d = deps(sampleDoc(), printer, {
      signal: controller.signal,
      resolvePrinter: async () => {
        controller.abort()
        return { ...printer, port: { ...printer.port, usbPort: 'USB001' } }
      }
    })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printCommand).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect(d.setBusy).toHaveBeenLastCalledWith(false)
  })
  it('sends nothing if bitmap preparation fails in the second batch', async () => {
    const { printCommand } = installWindow()
    const doc = sampleDoc({ objects: [] })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 25 }) })
    vi.mocked(prepareBitmapsForPrintJob).mockImplementationOnce(async (job) => job)
      .mockRejectedValueOnce(new Error('second batch bitmap failed'))
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printCommand).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
  })
  it.each([
    'function OnBeginLabel() { X = 1 / (25 - V_LABELNO); }',
    'function OnEndPrint() { X = 1 / 0; }'
  ])('checks the full script lifecycle before sending any batch', async (globalScript) => {
    const { printCommand } = installWindow()
    const doc = sampleDoc({ objects: [sampleDoc().objects[0]], globalScript })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 25 }) })
    d.options.allowScript = true
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printCommand).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('脚本'))
  })

  it('preserves script state and resolved values across the verified and transmitted batches', async () => {
    const { printCommand } = installWindow()
    const barcode = sampleDoc().objects[2]
    if (barcode.type !== 'barcode') throw new Error('expected test fixture barcode')
    const doc = sampleDoc({
      objects: [{ ...barcode, showText: false, source: { kind: 'script', code: 'function OnGetData() { return X; }' } }],
      globalScript: 'function OnBeginPrint() { X = 0; }\nfunction OnBeginLabel() { X = X + 1; }'
    })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 25 }) })
    d.options.allowScript = true
    const ok = await executePrint(false, d, {})
    expect(ok, vi.mocked(d.setStatus).mock.lastCall?.[0]).toBe(true)
    expect(printCommand).toHaveBeenCalledTimes(2)
    expect(d.logPrint).toHaveBeenCalledWith('command', false, Array.from({ length: 25 }, (_, index) => String(index + 1)), expect.anything(), expect.objectContaining({ sentCount: 25 }))
  })

  it('resolves multiple records on one label and advances the record cursor past the whole group', async () => {
    const { printCommand } = installWindow()
    const first = sampleDoc().objects[1]
    if (first.type !== 'text') throw new Error('expected test fixture text')
    const doc = sampleDoc({
      objects: [
        { ...first, id: 'a', source: { kind: 'database', dataset: '多条', field: '名称', recordOffset: 0 } },
        { ...first, id: 'b', source: { kind: 'database', dataset: '多条', field: '名称', recordOffset: 1 } }
      ],
      datasets: {
        多条: { name: '多条', columns: ['名称'], rows: [['甲'], ['乙'], ['丙'], ['丁']], recordsPerLabel: 2 }
      }
    })
    const advanceRecord = vi.fn(async () => undefined)
    const d = deps(doc, tcpPrinter, {
      advanceRecord,
      printTab: tab(doc, { count: 2, recordIdx: 0 })
    })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printCommand).toHaveBeenCalled()
    expect(d.logPrint).toHaveBeenCalledWith('command', false, ['甲 | 乙', '丙 | 丁'], expect.anything(), expect.objectContaining({ status: 'submitted' }))
    // 打印两枚标签（共 4 条记录）后，当前记录停在最后一条记录。
    expect(advanceRecord).toHaveBeenCalledWith('tab-1', 3, 1)
  })

  it('asks the operator to check the printer after an uncertain send', async () => {
    const { printCommand } = installWindow()
    printCommand.mockResolvedValueOnce({ ok: false, status: 'unknown' })
    const d = deps(sampleDoc({ objects: [] }), tcpPrinter)
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(d.logPrint).toHaveBeenCalledWith('command', false, undefined, expect.anything(), expect.objectContaining({ status: 'unknown', sentCount: 0 }))
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('请先核对'))
    expect(d.bumpSerial).not.toHaveBeenCalled()
  })

  it('records a successful serial writeback after a partially sent job', async () => {
    const { printCommand } = installWindow()
    printCommand.mockResolvedValueOnce({ ok: true, status: 'accepted' }).mockResolvedValueOnce({ ok: false, status: 'failed' })
    const doc = sampleDoc({ objects: [] })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 25 }) })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printJobJournal.serialCommitted).toHaveBeenCalledOnce()
    expect(printJobJournal.finish).toHaveBeenCalledWith(expect.any(String), 'partial', undefined)
  })

  it('blocks RFID in driver jobs before sending or advancing serials', async () => {
    const { printLabel } = installWindow()
    const doc = sampleDoc({ objects: [{
      id: 'rfid', type: 'rfid', x: 0, y: 0, w: 20, h: 5, rotation: 0, bank: 'EPC', lock: false,
      source: { kind: 'constant', value: 'E200000001' }
    }] })
    const d = deps(doc, printerConfig({ port: { type: 'driver', encoding: 'utf8' } }))
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printLabel).not.toHaveBeenCalled()
    expect(renderDriverPage).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('RFID'))
  })

  it.each([{ count: 10001, copies: 1 }, { count: 1, copies: 10001 }])('rejects an oversized driver plan before rendering ($count × $copies)', async (overrides) => {
    const { printLabel } = installWindow(vi.fn(async () => ({ ok: false, status: 'failed' })))
    const doc = sampleDoc({ objects: [] })
    const d = deps(doc, printerConfig({ port: { type: 'driver', encoding: 'utf8' } }), { printTab: tab(doc, overrides) })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printLabel).not.toHaveBeenCalled()
    expect(renderDriverPage).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('10000'))
  })
})

describe('driver printing', () => {
  const driver = printerConfig({ printerName: 'Test', port: { type: 'driver', encoding: 'utf8' } })
  it('resolves the default GDI queue by name for this job only', async () => {
    const { printGdiNative } = installWindow(undefined, undefined, { nativeGdi: true })
    vi.mocked(loadPrinterList).mockResolvedValueOnce({ loadedAt: 1, printers: [
      { name: 'Other', displayName: 'Other' },
      { name: 'Queue', displayName: 'Friendly name', isDefault: true }
    ] })
    const d = deps(sampleDoc(), { ...driver, printerName: ' ' })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printGdiNative.mock.calls[0]).toMatchObject({ 0: { printerName: 'Queue' } })
    expect(d.printer.printerName).toBe(' ')
  })

  it('never sends to the first queue when Windows has no default', async () => {
    const { printGdiNative, printLabel } = installWindow(undefined, undefined, { nativeGdi: true })
    vi.mocked(loadPrinterList).mockResolvedValueOnce({ loadedAt: 1, printers: [{ name: 'Other', displayName: 'Other' }] })
    const d = deps(sampleDoc(), { ...driver, printerName: '' })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printGdiNative).not.toHaveBeenCalled()
    expect(printLabel).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
  })

  it('routes the hidden internal USB default queue through USB RAW instead of GDI', async () => {
    const { printCommand, printGdiNative } = installWindow(undefined, undefined, { nativeGdi: true })
    vi.mocked(loadPrinterList).mockResolvedValueOnce({
      loadedAt: 1,
      printers: [{ name: 'OneNote (Desktop)', displayName: 'OneNote (Desktop)' }],
      defaultPrinterName: 'MaxLabel XPrinter TSPL-N (203 dpi) (USB006)'
    })
    const d = deps(sampleDoc(), { ...driver, printerName: '' })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printGdiNative).not.toHaveBeenCalled()
    const payload = (printCommand.mock.calls[0] as unknown[])[0] as { port: { type: string; usbPort?: string } }
    expect(payload.port).toMatchObject({ type: 'usb', usbPort: 'USB006' })
    expect(d.printer.printerName).toBe('')
  })
  it.each(['missing', 'field', 'offset', 'blank'])('blocks %s barcode data before the first batch, even with a sample', async reason => {
    const { printLabel, printGdiNative } = installWindow(undefined, undefined, { nativeGdi: true })
    const doc = sampleDoc()
    const code = doc.objects.find(item => item.type === 'barcode')!
    if (code.type !== 'barcode') throw new Error('barcode fixture')
    code.source = { kind: 'database', dataset: 'ds', field: 'id', sampleValue: 'OLD', recordOffset: reason === 'offset' ? 1 : 0 }
    const rows = Array.from({ length: 101 }, (_, i) => [reason === 'blank' && i === 100 ? '' : String(i)])
    if (reason !== 'missing') doc.datasets = { ds: { name: 'ds', columns: [reason === 'field' ? 'other' : 'id'], rows } }
    const d = deps(doc, driver, { printTab: tab(doc, { count: 101, datasetName: 'ds' }) })
    expect(await executePrint(false, d, {})).toBe(false)
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('id'))
    expect(printLabel).not.toHaveBeenCalled()
    expect(printGdiNative).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
  })

  it('splits large SVGs on sheet boundaries and commits the whole job once', async () => {
    const { printLabel } = installWindow()
    const rows = Array.from({ length: 8 }, (_, i) => [String(i)])
    const doc = sampleDoc({
      datasets: { data: { name: 'data', columns: ['v'], rows } },
      layout: { rows: 2, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 }
    })
    const d = deps(doc, driver, { printTab: tab(doc, { count: 5, copies: 2, datasetName: 'data', recordIdx: 1 }) })
    const svg = 'x'.repeat(9 * 1024 * 1024)
    for (let i = 0; i < 5; i++) vi.mocked(renderDriverPage).mockResolvedValueOnce({ kind: 'svg', svg })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printLabel.mock.calls.map(call => (call as unknown[])[2])).toMatchObject([
      { first: 1, last: 6, index: 1, total: 10, records: [2, 3, 4] },
      { first: 7, last: 10, index: 2, total: 10, records: [5, 6] }
    ])
    expect(d.advanceRecord).toHaveBeenCalledWith('tab-1', 6, 1)
    expect(d.bumpSerial).toHaveBeenCalledOnce()
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: 10, records: 5 }, 1, expect.anything())
  })

  it('keeps only confirmed pages when a later driver batch fails', async () => {
    const { printLabel } = installWindow()
    printLabel.mockResolvedValueOnce({ ok: true, status: 'submitted' }).mockResolvedValueOnce({ ok: false, status: 'failed' })
    const doc = sampleDoc()
    const logSnapshot = vi.fn()
    const d = deps(doc, driver, { printTab: tab(doc, { count: 101 }), logSnapshot })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(logSnapshot).toHaveBeenCalledOnce()
    expect(logSnapshot.mock.calls[0][0]).toMatchObject({ status: 'partial', sentCount: 100 })
    expect(logSnapshot.mock.calls[0][0].snapshot.data.pages).toHaveLength(100)
  })

  it('completes printing with a local summary when snapshot data exceeds the budget', async () => {
    installWindow()
    const doc = sampleDoc()
    const text = doc.objects.find(o => o.type === 'text')!
    text.source = { kind: 'constant', value: 'x'.repeat(128 * 1024) }
    const d = deps(doc, driver, { printTab: tab(doc, { count: 70 }), logSnapshot: vi.fn() })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(d.logPrint).toHaveBeenCalledOnce()
    expect(d.logSnapshot).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('超过容量上限'))
  })

  it('replays only the unsubmitted GDI batch and stays on Chromium', async () => {
    const { printLabel, printGdiNative } = installWindow(undefined, undefined, { nativeGdi: true })
    const failure = { ok: false, status: 'failed', retryWithChromium: true }
    printGdiNative.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(failure)
    const doc = sampleDoc()
    const d = deps(doc, driver, { printTab: tab(doc, { count: 201 }) })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(printGdiNative).toHaveBeenCalledTimes(2)
    expect(printLabel.mock.calls.map(call => (call as unknown[])[2])).toMatchObject([
      { first: 101, last: 200, index: 2 }, { first: 201, last: 201, index: 3 }
    ])
  })

  it('stops on an uncertain second submission and advances only confirmed output', async () => {
    const { printLabel } = installWindow()
    printLabel.mockResolvedValueOnce({ ok: true, status: 'submitted' }).mockResolvedValueOnce({ ok: false, status: 'unknown' })
    const doc = sampleDoc()
    const d = deps(doc, driver, { printTab: tab(doc, { count: 201 }), onPrinted: vi.fn() })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(printLabel).toHaveBeenCalledTimes(2)
    expect(d.onPrinted).toHaveBeenCalledWith(100)
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: 100, records: 100 }, 1, expect.anything())
    expect(d.logPrint).toHaveBeenCalledWith('driver', false, expect.anything(), doc, expect.objectContaining({ status: 'unknown', sentCount: 100 }))
  })

  it('keeps the submitted system dialog job for review without advancing serials', async () => {
    installWindow(vi.fn(async () => ({ ok: false, status: 'unknown', messageKey: 'print.status.driverDialogUnverified' })))
    const refreshRecovery = vi.fn(async () => undefined)
    const d = deps(sampleDoc(), printerConfig({ port: { type: 'driver', encoding: 'utf8' } }), { refreshRecovery })
    await expect(executePrint(false, d, {})).resolves.toBe(false)
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect(d.logPrint).toHaveBeenCalledWith('driver', false, undefined, expect.anything(), expect.objectContaining({ status: 'unknown', sentCount: 0 }))
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('实际打印范围和份数待核对'))
    expect(refreshRecovery).toHaveBeenCalledOnce()
  })

  it('submits one driver page, logs and advances serials', async () => {
    const { printLabel } = installWindow()
    const doc = sampleDoc()
    const d = deps(doc, printerConfig({ driver: 'tspl', port: { type: 'driver', encoding: 'utf8' } }))
    await executePrint(false, d, {})

    expect(printLabel).toHaveBeenCalledTimes(1)
    expect((printLabel.mock.calls[0] as unknown[])[0]).toMatchObject({
      widthMm: 60,
      heightMm: 40,
      pages: [{ svg: expect.stringContaining('<svg'), copies: 1 }]
    })
    expect(d.logPrint).toHaveBeenCalledWith('driver', false, expect.anything(), expect.anything(), expect.objectContaining({ status: 'submitted', sentCount: 1 }))
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: 1, records: 1 }, 1, 'C:/labels/test.msdx')
    expect(d.setBusy).toHaveBeenNthCalledWith(1, true)
    expect(d.setBusy).toHaveBeenLastCalledWith(false)
  })

  it('reports page-preparation progress and clears it when the job finishes', async () => {
    installWindow()
    const progress: Array<{ done: number; total: number } | null> = []
    const d = deps(sampleDoc(), printerConfig({ driver: 'tspl', port: { type: 'driver', encoding: 'utf8' } }), {
      setPrintProgress: (value) => progress.push(value)
    })
    await executePrint(false, d, {})

    expect(progress[0]).toEqual({ done: 0, total: 0 })
    expect(progress).toContainEqual({ done: 1, total: 1 })
    expect(progress.at(-1)).toBeNull()
  })

  it('submits a raster fallback page when vector output is unavailable', async () => {
    vi.mocked(renderDriverPage).mockResolvedValueOnce({ kind: 'raster', dataUrl: 'data:image/png;base64,AA==' })
    const { printLabel } = installWindow()
    const d = deps(sampleDoc(), printerConfig({ driver: 'tspl', port: { type: 'driver', encoding: 'utf8' } }))
    await executePrint(false, d, {})

    expect((printLabel.mock.calls[0] as unknown[])[0]).toMatchObject({
      pages: [{ dataUrl: 'data:image/png;base64,AA==', copies: 1 }]
    })
  })

  it('keeps mixed vector/raster page order and copies', async () => {
    vi.mocked(renderDriverPage)
      .mockResolvedValueOnce({ kind: 'svg', svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>a</text></svg>' })
      .mockResolvedValueOnce({ kind: 'raster', dataUrl: 'data:image/png;base64,AA==' })
    const { printLabel } = installWindow()
    const doc = sampleDoc()
    const d = deps(doc, printerConfig({ driver: 'tspl', port: { type: 'driver', encoding: 'utf8' }, printerName: 'Zenpert 4T530' }), {
      printTab: tab(doc, { count: 2 })
    })
    await executePrint(false, d, {})

    const payload = (printLabel.mock.calls[0] as unknown[])[0] as { pages: Array<{ svg?: string; dataUrl?: string; copies: number }>; printerName?: string }
    expect(payload.pages).toHaveLength(2)
    expect(payload.pages[0].svg).toContain('<svg')
    expect(payload.pages[1].dataUrl).toBe('data:image/png;base64,AA==')
    expect(payload.pages.every((page) => page.copies === 1)).toBe(true)
    expect(payload.printerName).toBe('Zenpert 4T530')
  })

  it('多联版式里放到标签格之外的文字会在状态里提示已跳过', async () => {
    installWindow()
    const doc = normalizeDocument({
      version: 3,
      name: 'stray',
      widthMm: 40,
      heightMm: 30,
      layout: { rows: 1, cols: 2, rowGapMm: 2, colGapMm: 2, shape: 'rect', pageWidthMm: 82, pageHeightMm: 30 },
      objects: [{
        id: 'stray', type: 'text', x: 41, y: 4, w: 10, h: 8, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 4, bold: false, align: 'left', color: '#000000',
        source: { kind: 'constant', value: '试用装' }
      }]
    })
    const d = deps(doc, printerConfig({ driver: 'tspl', port: { type: 'driver', encoding: 'utf8' } }))
    await executePrint(false, d, {})

    const status = (d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')
    expect(status).toContain('跳过')
    expect(status).toContain('试用装')
  })

  it('localizes a main-process error for the active UI language', async () => {
    installWindow(vi.fn(async () => ({ ok: false, status: 'failed', message: '原始错误', messageKey: 'error.printFailed' })))
    const d = deps(sampleDoc(), printerConfig({ port: { type: 'driver', encoding: 'utf8' } }), { language: 'en-US' })
    await executePrint(false, d, {})

    const status = (d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')
    expect(status).toContain('Driver print incomplete')
    expect(status).toContain('Print failed')
  })

  it('logs a failed driver submission without advancing serials', async () => {
    installWindow(vi.fn(async () => ({ ok: false, status: 'failed', message: 'no printer' })))
    const d = deps(sampleDoc(), printerConfig({ port: { type: 'driver', encoding: 'utf8' } }))
    await executePrint(false, d, {})

    expect(d.logPrint).toHaveBeenCalledWith('driver', false, undefined, expect.anything(), expect.objectContaining({ status: 'failed', sentCount: 0 }))
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect((d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toMatch(/未完成/)
  })
})

describe('native command printing', () => {
  it('submits command batches and logs success', async () => {
    const { printCommand } = installWindow()
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(sampleDoc(), printer)
    await executePrint(false, d, {})

    expect(printCommand).toHaveBeenCalledTimes(1)
    expect((printCommand.mock.calls[0] as unknown[])[0]).toMatchObject({ encoding: 'utf8', port: printer.port })
    expect(d.logPrint).toHaveBeenCalledWith('command', false, expect.anything(), expect.anything(), expect.objectContaining({ status: 'submitted', sentCount: 1 }))
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: 1, records: 1 }, 1, 'C:/labels/test.msdx')
  })

  it('single label on a sheet layout prints the label size, not the A4 page', async () => {
    const { printCommand } = installWindow()
    const barcode = sampleDoc().objects[2]
    const sheetDoc = sampleDoc({
      widthMm: 60,
      heightMm: 40,
      objects: [barcode],
      layout: { shape: 'rect', rows: 6, cols: 5, rowGapMm: 2, colGapMm: 2, pageWidthMm: 210, pageHeightMm: 297, pageLeftMm: 5, pageTopMm: 5 }
    })
    const d = deps(sheetDoc, tcpPrinter)
    await executePrint(false, d, {})
    const payload = (printCommand.mock.calls[0] as unknown[])[0] as { segments: Array<{ type: string; str?: string }> }
    const text = payload.segments.filter((segment) => segment.type === 'text').map((segment) => segment.str ?? '').join('')
    expect(text).toContain('SIZE 60 mm,40 mm')
    expect(text).not.toContain('SIZE 210 mm,297 mm')
  })

  it('reports sent-label progress and clears it when the job finishes', async () => {
    installWindow()
    const progress: Array<{ done: number; total: number } | null> = []
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(sampleDoc(), printer, { setPrintProgress: (value) => progress.push(value) })
    await executePrint(false, d, {})

    expect(progress[0]).toEqual({ done: 0, total: 0 })
    expect(progress).toContainEqual({ done: 1, total: 1 })
    expect(progress.at(-1)).toBeNull()
  })

  it('logs an unknown transport result without advancing serials', async () => {
    const { printCommand } = installWindow(vi.fn(async () => ({ ok: true, status: 'submitted' })), vi.fn(async () => ({ ok: false, status: 'unknown', message: 'no ack' })))
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(sampleDoc(), printer)
    await executePrint(false, d, {})

    expect(printCommand).toHaveBeenCalledTimes(1)
    expect(d.logPrint).toHaveBeenCalledWith('command', false, undefined, expect.anything(), expect.objectContaining({ status: 'unknown', sentCount: 0 }))
    expect(d.bumpSerial).not.toHaveBeenCalled()
  })

  it('blocks submission when a lifecycle script fails', async () => {
    const { printCommand } = installWindow()
    const doc: LabelDoc = {
      ...sampleDoc(),
      globalScript: 'Function OnBeginPrint(State)\nUNKNOWN_CALL(1)\nEnd Function'
    }
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(doc, printer)
    d.options.allowScript = true
    await executePrint(false, d, {})

    expect(printCommand).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect((d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toMatch(/打印失败/)
  })

  it('logs a partial batch and advances only the confirmed labels', async () => {
    const printCommand = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 'submitted' })
      .mockResolvedValueOnce({ ok: false, status: 'failed', message: 'second batch failed' })
    installWindow(vi.fn(async () => ({ ok: true, status: 'submitted' })), printCommand)
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const doc = sampleDoc()
    const d = deps(doc, printer)
    d.printTab = tab(doc, { count: 25 })
    await executePrint(false, d, {})

    expect(printCommand).toHaveBeenCalledTimes(2)
    expect(d.logPrint).toHaveBeenCalledWith('command', false, expect.anything(), expect.anything(), expect.objectContaining({ status: 'partial', sentCount: 24 }))
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: 24, records: 24 }, 1, 'C:/labels/test.msdx')
  })

  it('passes the selected encoding to the transport', async () => {
    const { printCommand } = installWindow()
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'gbk', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(sampleDoc(), printer)
    await executePrint(false, d, {})
    expect((printCommand.mock.calls[0] as unknown[])[0]).toMatchObject({ encoding: 'gbk' })
  })

  it('merges all batches into one file-port payload', async () => {
    const { printCommand } = installWindow()
    const printer = printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } })
    const doc = sampleDoc()
    const d = deps(doc, printer)
    d.printTab = tab(doc, { count: 25 })
    await executePrint(false, d, {})

    expect(printCommand).toHaveBeenCalledTimes(1)
    const payload = (printCommand.mock.calls[0] as unknown[])[0] as { port: { type: string }; segments: unknown[] }
    expect(payload.port.type).toBe('file')
    expect(payload.segments.length).toBeGreaterThan(0)
    expect(d.logPrint).toHaveBeenCalledWith('command', false, expect.anything(), expect.anything(), expect.objectContaining({ status: 'submitted', sentCount: 25 }))
  })

  it('cancels before the next batch and records only confirmed labels', async () => {
    const controller = new AbortController()
    const printCommand = vi.fn(async () => {
      controller.abort()
      return { ok: true, status: 'submitted' }
    })
    installWindow(vi.fn(async () => ({ ok: true, status: 'submitted' })), printCommand)
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const doc = sampleDoc()
    const d = deps(doc, printer)
    d.printTab = tab(doc, { count: 25 })
    d.signal = controller.signal
    await executePrint(false, d, {})

    expect(printCommand).toHaveBeenCalledTimes(1)
    expect(d.logPrint).toHaveBeenCalledWith('command', false, expect.anything(), expect.anything(), expect.objectContaining({ status: 'canceled', sentCount: 24 }))
    expect(d.bumpSerial).toHaveBeenCalledWith('tab-1', { labels: 24, records: 24 }, 1, 'C:/labels/test.msdx')
  })

  it('blocks native output when a required page bitmap is unavailable', async () => {
    const { printCommand } = installWindow()
    // 弧形文字无法逐对象裁图，仍然依赖整页位图；缺少位图时必须阻止输出。
    const doc: LabelDoc = {
      ...sampleDoc(),
      objects: [
        {
          ...sampleDoc().objects[1],
          arc: true
        } as LabelDoc['objects'][number]
      ]
    }
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(doc, printer)
    await executePrint(false, d, {})

    expect(printCommand).not.toHaveBeenCalled()
    expect((d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toMatch(/打印已阻止|无法完整输出/)
  })

  it('does not log or advance serials for a test print', async () => {
    const { printCommand } = installWindow()
    const printer = printerConfig({ driver: 'tspl', port: { type: 'tcp', encoding: 'utf8', tcpHost: '127.0.0.1', tcpPort: 9100 } })
    const d = deps(sampleDoc(), printer)
    await executePrint(true, d, {})

    expect(printCommand).toHaveBeenCalledTimes(1)
    expect(d.logPrint).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect((d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toMatch(/测试打印不计日志/)
  })

  it('advances the database record cursor after a formal print even when serial update is off', async () => {
    installWindow()
    const rows = Array.from({ length: 8 }, (_, index) => [`R${index}`])
    const doc = sampleDoc({ datasets: { data: { name: 'data', columns: ['v'], rows } } })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 5, datasetName: 'data', recordIdx: 1 }) })
    d.options = { ...d.options, advanced: { ...d.options.advanced, updateSerial: false } }

    await executePrint(false, d, {})

    // 从第 2 条开始打印 5 条（记录 1..5），下一条停在记录 6（0 基）。
    expect(d.advanceRecord).toHaveBeenCalledWith('tab-1', 6, 1)
    expect(d.bumpSerial).not.toHaveBeenCalled()
  })

  it('clamps the advanced record cursor to the last database row', async () => {
    installWindow()
    const rows = Array.from({ length: 4 }, (_, index) => [`R${index}`])
    const doc = sampleDoc({ datasets: { data: { name: 'data', columns: ['v'], rows } } })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 5, datasetName: 'data', recordIdx: 2 }) })

    await executePrint(false, d, {})

    expect(d.advanceRecord).toHaveBeenCalledWith('tab-1', 3, 1)
  })

  it('does not advance the record cursor for a test print', async () => {
    installWindow()
    const rows = Array.from({ length: 8 }, (_, index) => [`R${index}`])
    const doc = sampleDoc({ datasets: { data: { name: 'data', columns: ['v'], rows } } })
    const d = deps(doc, tcpPrinter, { printTab: tab(doc, { count: 5, datasetName: 'data', recordIdx: 0 }) })

    await executePrint(true, d, {})

    expect(d.advanceRecord).not.toHaveBeenCalled()
  })

  it('blocks an empty database instead of falling back to constants', async () => {
    installWindow()
    const doc: LabelDoc = { ...sampleDoc(), datasets: { empty: { name: 'empty', columns: ['value'], rows: [] } } }
    const d = deps(doc)
    d.printTab = tab(doc, { datasetName: 'empty', count: 1 })
    await executePrint(false, d, {})

    expect(d.logPrint).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect((d.setStatus as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')).toMatch(/没有可打印的数据库记录/)
  })

  it('prints only the selected database records in input order', async () => {
    installWindow()
    const onPrinted = vi.fn()
    const advanceRecord = vi.fn(async () => undefined)
    const doc = sampleDoc({
      datasets: { 数据: { name: '数据', columns: ['名称'], rows: [['A'], ['B'], ['C'], ['D'], ['E']] } }
    })
    const d = deps(doc, tcpPrinter, {
      onPrinted,
      advanceRecord,
      printTab: tab(doc, { count: 1, datasetName: '数据' }),
      options: {
        allowScript: false,
        printNonPrintable: false,
        autoRotateOutput: false,
        advanced: {
          autoCount: true,
          copyField: false,
          copyFieldName: '',
          firstCopyAsk: false,
          dupcheck: false,
          currentOnly: true,
          updateSerial: true
        },
        keyboardValues: {},
        recordIndices: [1, 3, 4]
      }
    })
    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(onPrinted).toHaveBeenCalledWith(3)
    expect(advanceRecord).toHaveBeenCalledWith('tab-1', 4, 1)
  })

  it('asks for the first label copies through the injected in-app prompt instead of window.prompt', async () => {
    const { printLabel, prompt } = installWindow()
    const onPrinted = vi.fn()
    const askFirstCopies = vi.fn(async () => 3)
    const doc = sampleDoc()
    const d = deps(doc, printerConfig(), { onPrinted, askFirstCopies, printTab: tab(doc, { count: 1, copies: 2 }) })
    d.options.advanced.firstCopyAsk = true

    await expect(executePrint(false, d, {})).resolves.toBe(true)

    expect(askFirstCopies).toHaveBeenCalledWith(2, undefined)
    expect(prompt).not.toHaveBeenCalled()
    expect(printLabel).toHaveBeenCalled()
    expect(onPrinted).toHaveBeenCalledWith(3)
  })

  it('keeps the preview quantity for the first label only, without asking again', async () => {
    installWindow()
    const doc = sampleDoc()
    const onPrinted = vi.fn()
    const askFirstCopies = vi.fn(async () => 1)
    const d = deps(doc, printerConfig(), { onPrinted, askFirstCopies, printTab: tab(doc, { count: 2, copies: 2 }) })
    d.options.advanced.firstCopyAsk = true
    d.options.firstCopies = 3

    await expect(executePrint(false, d, {})).resolves.toBe(true)
    expect(askFirstCopies).not.toHaveBeenCalled()
    expect(onPrinted).toHaveBeenCalledWith(5)
  })

  it('cancels printing when the first-copies prompt is dismissed', async () => {
    const { printLabel } = installWindow()
    const askFirstCopies = vi.fn(async () => null)
    const doc = sampleDoc()
    const d = deps(doc, printerConfig(), { askFirstCopies, printTab: tab(doc, { count: 1, copies: 2 }) })
    d.options.advanced.firstCopyAsk = true

    await expect(executePrint(false, d, {})).resolves.toBe(false)

    expect(printLabel).not.toHaveBeenCalled()
    expect(d.logPrint).not.toHaveBeenCalled()
    expect(d.bumpSerial).not.toHaveBeenCalled()
    expect(d.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('取消'))
  })
})
