import type { LabelDoc, PrinterConfig } from '../../../../shared/domain'
import { buildResolvedCommands, type BuildResult } from '../../../../shared/print/engine'
import { nativeTextPrintEnabled } from '../../print/nativeText'
import { printLayoutOf, singleLabelLayout } from '../../../../shared/print/layout'
import { buildCompactPrintPlan, buildExecutablePrintPlan } from '../../../../shared/print/plan'
import { encryptedJob, encryptedScene, previewCiphertexts } from './hanxin'
import { snapshotImageDirectories } from './imageDirectories'
import { compilePrintTemplate, resolvePrintJob } from '../../../../shared/print/scene'
import { layoutCount } from '../../rendering/pageLayout'
import { pageSizeMm, renderLabelDataUrl } from '../../print/renderLabel'
import { prepareBitmapsForPrintJob } from '../../print/bitmapSource'
import { printerCapabilities } from '../../../../shared/print/capabilities'
import { MAX_PREVIEW_DATA_BYTES, MAX_PREVIEW_PAGES } from '../../../../shared/print/limits'
import { activeDatasetView, createPrintContext } from './printJob'
import { effectiveStartLabel } from './startSlot'
import { runGlobalScript } from '../../../../shared/domain/datasource'
import { borderArea, fitBorders } from './printBorder'
import { prepareDocumentForPrint, driverPageSizeMm } from '../../../../shared/print/layout'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import type { Language } from '../../../../shared/i18n/types'
import { hasWeighSources, resolveWeights } from '../scale/resolveWeights'

function encodedBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export interface PrintPreviewInput {
  onBorderWarning?: (message: string) => void
  doc: LabelDoc
  tab: DocTab
  printer: PrinterConfig
  autoCount: boolean
  advanced: { copyField: boolean; copyFieldName: string; firstCopyAsk: boolean; dupcheck: boolean; currentOnly: boolean; updateSerial: boolean; rotate180?: boolean; printBorder?: boolean; border?: import('../../../../shared/domain/printSettings').BorderSettings }
  recordIndices?: number[]
  firstCopies?: number
  keyboardValues: Record<string, string>
  scaleValues?: Record<string, string[]>
  allowScript: boolean
  includeSuppressed: boolean
  autoRotateOutput: boolean
  language?: Language
  signal?: AbortSignal
}

export interface PrintPreviewSession {
  directories?: import('./imageDirectories').DirectoryManifest
  widthMm: number
  heightMm: number
  truncated: boolean
  pageCount: number
  /** 按需渲染一页（0 起始）；同一会话内缓存已生成的页面。 */
  renderPage(index: number): Promise<string>
}

/**
 * 准备预览会话：解析打印计划与场景，但不渲染任何页面图片；
 * 预览窗口翻到哪一页才调用 renderPage 渲染哪一页。
 */
export async function createPrintPreviewSession(input: PrintPreviewInput): Promise<PrintPreviewSession> {
  const { tab, printer } = input
  const doc = prepareDocumentForPrint(input.doc, {
    autoRotateOutput: input.autoRotateOutput,
    rotate180: input.advanced.rotate180,
    printBorder: input.advanced.printBorder,
    border: input.advanced.border, dpi: printerCapabilities(printer).coordinateDpi
  })
  let layout = printLayoutOf(doc, doc.layout)
  const datasetView = activeDatasetView(doc, tab.datasetName)
  const hasDb = datasetView.rows.length > 0
  const cellsPerPage = layoutCount(layout)
  const emptySession = (truncated: boolean): PrintPreviewSession => {
    const size = pageSizeMm(doc, layout)
    return {
      ...size, truncated, pageCount: 0,
      renderPage: () => Promise.reject(new Error('预览页序号无效'))
    }
  }
  // A preview performs exactly one sample read; the value is reused for every
  // previewed label and never consumes the readings reserved for printing.
  const sampledScaleValues = !input.scaleValues && hasWeighSources(doc, input.includeSuppressed)
    ? await resolveWeights(doc, { count: 1, language: input.language, signal: input.signal, includeSuppressed: input.includeSuppressed })
    : undefined
  let requestedCount = input.recordIndices?.length
    ? input.recordIndices.length
    : input.advanced.currentOnly
      ? 1
      : input.autoCount && hasDb
        ? Math.max(1, Math.ceil((datasetView.rows.length - tab.recordIdx) / datasetView.recordsPerLabel))
        : Math.max(1, tab.count)
  const initialContext = createPrintContext({ doc, printer, copies: tab.copies, count: requestedCount, keyboardValues: input.keyboardValues, scaleValues: sampledScaleValues ?? input.scaleValues, recordIndex: tab.recordIdx, labelIndex: 1, datasetName: tab.datasetName, allowScript: input.allowScript })
  const beginContext = runGlobalScript(doc.globalScript, initialContext, 1)
  if (input.allowScript && doc.globalScript && beginContext.totalLabels <= 0) return emptySession(false)
  const scriptTotal = beginContext.totalLabelsOverridden ? beginContext.totalLabels : undefined
  if (scriptTotal !== undefined) requestedCount = scriptTotal
  const fullPlan = buildCompactPrintPlan({
    test: false,
    requestedCount,
    recordStart: tab.recordIdx,
    recordIndices: input.recordIndices,
    dataset: datasetView.name ? {
      name: datasetView.name, columns: datasetView.columns, rows: datasetView.rows, recordsPerLabel: datasetView.recordsPerLabel
    } : undefined,
    cellsPerPage,
    startSlot: effectiveStartLabel(printer.port.type, tab.startLabel),
    defaultCopies: tab.copies,
    physicalLabelLimit: scriptTotal,
    firstCopies: input.firstCopies,
    copyField: input.advanced.copyField ? input.advanced.copyFieldName : undefined
  }, { deduplicateRecords: input.advanced.dupcheck })
  if (fullPlan.physicalLabelCount === 1 && tab.copies === 1 &&
      effectiveStartLabel(printer.port.type, tab.startLabel) === 1) {
    layout = singleLabelLayout(doc, layout, doc.layout) ?? layout
  }
  const previewPages = fullPlan.pageBatches(MAX_PREVIEW_PAGES).next().value ?? []
  const previewPhysicalLabelCount = previewPages.reduce((sum, page) => sum + page.cells.reduce((pageSum, cell) => pageSum + cell.copies, 0), 0)
  const plan = { ...fullPlan, pages: previewPages, physicalPageCount: previewPages.length, physicalLabelCount: previewPhysicalLabelCount }
  const truncated = fullPlan.physicalPageCount > previewPages.length
  const firstCell = plan.pages[0]?.cells[0]
  if (!firstCell) return emptySession(truncated)
  const total = Math.max(1, fullPlan.logicalLabelCount)
  const scaleValues = sampledScaleValues
    ? Object.fromEntries(Object.entries(sampledScaleValues).map(([label, values]) => [label, Array.from({ length: total }, () => values[0] ?? '')]))
    : input.scaleValues
  const baseContext = createPrintContext({ doc, printer, copies: previewPages[0]?.copies ?? tab.copies, count: fullPlan.logicalLabelCount, keyboardValues: input.keyboardValues, scaleValues, recordIndex: firstCell.recordIndex, labelIndex: firstCell.labelIndex, datasetName: tab.datasetName, allowScript: input.allowScript, sharedVars: beginContext.sharedVars, scriptVars: beginContext.scriptVars })
  baseContext.totalLabels = fullPlan.physicalLabelCount
  const compiled = compilePrintTemplate(doc, { includeSuppressed: input.includeSuppressed })
  const imageDirectories = await snapshotImageDirectories(compiled)
  const resolvedJob = resolvePrintJob(doc, baseContext, layout, plan, { compiled, imageDirectories, includeSuppressed: input.includeSuppressed, finishScript: !truncated })
  const previewCache = previewCiphertexts(tab.key)
  const renderDpi = printerCapabilities(printer).coordinateDpi
  const size = pageSizeMm(doc, layout)
  const area = input.advanced.printBorder ? await borderArea(printer, printer.port.type === 'driver' ? driverPageSizeMm(doc, layout) : size) : null
  const cache = new Map<number, string>()
  let totalBytes = 0
  let queue: Promise<unknown> = Promise.resolve()
  const renderPage = (index: number): Promise<string> => {
    if (!Number.isInteger(index) || index < 0 || index >= resolvedJob.pages.length) return Promise.reject(new Error('预览页序号无效'))
    const cached = cache.get(index)
    if (cached) return Promise.resolve(cached)
    const task = queue.then(async () => {
      const existing = cache.get(index)
      if (existing) return existing
      if (input.signal?.aborted) throw new Error('预览已取消')
      // 预览不额外描标签轮廓，保持和实际内容一致的干净画面。
      const source = await encryptedScene(resolvedJob.pages[index].scene, previewCache)
      const scene = input.advanced.printBorder ? fitBorders(source, area, printer.port.type === 'driver' ? input.advanced.border : undefined, renderDpi, input.onBorderWarning) : source
      const dataUrl = await renderLabelDataUrl(doc, { dpi: renderDpi, printer, layout, scene, includeSuppressed: input.includeSuppressed, outline: false, nativeText: nativeTextPrintEnabled() })
      const bytes = encodedBytes(dataUrl)
      if (totalBytes + bytes > MAX_PREVIEW_DATA_BYTES) throw new Error(`预览数据超过 ${Math.round(MAX_PREVIEW_DATA_BYTES / 1024 / 1024)} MB，请缩小预览范围或降低打印分辨率`)
      totalBytes += bytes
      cache.set(index, dataUrl)
      return dataUrl
    })
    queue = task.then(() => undefined, () => undefined)
    return task
  }
  return { ...size, truncated, pageCount: resolvedJob.pages.length, renderPage, directories: imageDirectories }
}

/** 预渲染全部预览页（兼容旧调用/测试）；正式预览窗口请使用 createPrintPreviewSession 按需取页。 */
export async function renderPrintPreviewPages(input: PrintPreviewInput): Promise<{ pages: string[]; widthMm: number; heightMm: number; truncated: boolean }> {
  const session = await createPrintPreviewSession(input)
  const pages: string[] = []
  for (let index = 0; index < session.pageCount; index++) pages.push(await session.renderPage(index))
  return { pages, widthMm: session.widthMm, heightMm: session.heightMm, truncated: session.truncated }
}

export async function buildExportCommand(input: {
  doc: LabelDoc
  tab: DocTab
  printer: PrinterConfig
  keyboardValues: Record<string, string>
  scaleValues?: Record<string, string[]>
  allowScript: boolean
  includeSuppressed: boolean
  autoRotateOutput: boolean
  printBorder?: boolean; border?: import('../../../../shared/domain/printSettings').BorderSettings
  language?: Language
  signal?: AbortSignal
}): Promise<BuildResult> {
  const { tab, printer } = input
  const doc = prepareDocumentForPrint(input.doc, { autoRotateOutput: input.autoRotateOutput, printBorder: input.printBorder === true, border: input.border, dpi: printerCapabilities(printer).coordinateDpi })
  // 「导出打印机指令文件」等价 LabelShop 的「打印到文件」：平张只出首枚标签；
  // 1 行多列的卷筒（如 1×3）保留整排。
  const layout = singleLabelLayout(doc, printLayoutOf(doc, doc.layout), doc.layout)
  const datasetView = activeDatasetView(doc, tab.datasetName)
  const plan = buildExecutablePrintPlan({
    test: true,
    requestedCount: 1,
    recordStart: tab.recordIdx,
    dataset: datasetView.name ? {
      name: datasetView.name, columns: datasetView.columns, rows: datasetView.rows, recordsPerLabel: datasetView.recordsPerLabel
    } : undefined,
    cellsPerPage: layoutCount(layout),
    startSlot: 1,
    defaultCopies: 1
  })
  const firstCell = plan.pages[0]?.cells[0]
  if (!firstCell) throw new Error('无法生成导出指令')
  const scaleValues = input.scaleValues ?? (hasWeighSources(doc, input.includeSuppressed)
    ? await resolveWeights(doc, { count: 1, language: input.language, signal: input.signal, includeSuppressed: input.includeSuppressed })
    : undefined)
  const beginContext = runGlobalScript(doc.globalScript, createPrintContext({ doc, printer, copies: 1, count: 1, keyboardValues: input.keyboardValues, scaleValues, recordIndex: tab.recordIdx, labelIndex: 1, datasetName: tab.datasetName, allowScript: input.allowScript }), 1)
  if (beginContext.totalLabels <= 0) throw new Error('脚本设置的输出标签数量小于等于 0，未导出')
  const context = createPrintContext({ doc, printer, copies: 1, count: plan.logicalLabelCount, keyboardValues: input.keyboardValues, scaleValues, recordIndex: firstCell.recordIndex, labelIndex: firstCell.labelIndex, datasetName: tab.datasetName, allowScript: input.allowScript, sharedVars: beginContext.sharedVars, scriptVars: beginContext.scriptVars })
  context.totalLabels = plan.physicalLabelCount
  const resolvedJob = await prepareBitmapsForPrintJob(
    await encryptedJob(resolvePrintJob(doc, context, layout, plan, { includeSuppressed: input.includeSuppressed })),
    printer
  )
  const result = buildResolvedCommands(printer, {
    count: plan.logicalLabelCount,
    copy: 1,
    title: doc.name,
    datasets: doc.datasets ?? {},
    sharedVars: {},
    keyboardValues: input.keyboardValues,
    layout,
    plan,
    resolvedPages: resolvedJob.pages.map((page) => page.scene),
    totalLabels: plan.physicalLabelCount,
    datasetName: tab.datasetName,
    allowScript: input.allowScript,
    printNonPrintable: input.includeSuppressed
  })
  const blocking = result.warningDetails.filter((item) => item.severity === 'error')
  if (blocking.length) throw new Error('指令导出已阻止：' + blocking.slice(0, 3).map((item) => item.message).join('；'))
  return result
}
