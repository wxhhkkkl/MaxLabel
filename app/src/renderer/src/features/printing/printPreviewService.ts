import type { LabelDoc, PrinterConfig } from '../../../../shared/domain'
import { buildResolvedCommands, type BuildResult } from '../../../../shared/print/engine'
import { nativeTextPrintEnabled } from '../../print/nativeText'
import { printLayoutOf, singleLabelLayout } from '../../../../shared/print/layout'
import { buildCompactPrintPlan, buildExecutablePrintPlan } from '../../../../shared/print/plan'
import { resolvePrintJob } from '../../../../shared/print/scene'
import { layoutCount } from '../../rendering/pageLayout'
import { pageSizeMm, renderLabelDataUrl } from '../../print/renderLabel'
import { prepareBitmapsForPrintJob } from '../../print/bitmapSource'
import { printerCapabilities } from '../../../../shared/print/capabilities'
import { MAX_PREVIEW_DATA_BYTES, MAX_PREVIEW_PAGES } from '../../../../shared/print/limits'
import { activeDatasetView, createPrintContext } from './printJob'
import { effectiveStartLabel } from './startSlot'
import { runGlobalScript } from '../../../../shared/domain/datasource'
import { prepareDocumentForPrint, PRINT_BORDER_ID } from '../../../../shared/print/layout'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import type { Language } from '../../../../shared/i18n/types'
import { hasWeighSources, resolveWeights } from '../scale/resolveWeights'

function encodedBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export async function renderPrintPreviewPages(input: {
  doc: LabelDoc
  tab: DocTab
  printer: PrinterConfig
  autoCount: boolean
  advanced: { copyField: boolean; copyFieldName: string; firstCopyAsk: boolean; dupcheck: boolean; currentOnly: boolean; updateSerial: boolean; rotate180?: boolean; printBorder?: boolean }
  firstCopies?: number
  keyboardValues: Record<string, string>
  scaleValues?: Record<string, string[]>
  allowScript: boolean
  includeSuppressed: boolean
  autoRotateOutput: boolean
  language?: Language
  signal?: AbortSignal
}): Promise<{ pages: string[]; widthMm: number; heightMm: number; truncated: boolean }> {
  const { tab, printer } = input
  // 预览不画打印专用边框：GDI 会按驱动实际可打印区域重新定位，预览无法准确表示；
  // 用户也不需要在这里看到输出装饰。
  const prepared = prepareDocumentForPrint(input.doc, {
    autoRotateOutput: input.autoRotateOutput,
    rotate180: input.advanced.rotate180,
    printBorder: false
  })
  const doc = prepared.objects?.some((object) => object.id === PRINT_BORDER_ID)
    ? { ...prepared, objects: prepared.objects.filter((object) => object.id !== PRINT_BORDER_ID) }
    : prepared
  const layout = printLayoutOf(doc, doc.layout)
  const datasetView = activeDatasetView(doc, tab.datasetName)
  const hasDb = datasetView.rows.length > 0
  const cellsPerPage = layoutCount(layout)
  // A preview performs exactly one sample read; the value is reused for every
  // previewed label and never consumes the readings reserved for printing.
  const sampledScaleValues = !input.scaleValues && hasWeighSources(doc, input.includeSuppressed)
    ? await resolveWeights(doc, { count: 1, language: input.language, signal: input.signal, includeSuppressed: input.includeSuppressed })
    : undefined
  let requestedCount = input.advanced.currentOnly
    ? 1
    : input.autoCount && hasDb
      ? Math.max(1, datasetView.rows.length - tab.recordIdx)
      : Math.max(1, tab.count)
  const initialContext = createPrintContext({ doc, printer, copies: tab.copies, count: requestedCount, keyboardValues: input.keyboardValues, scaleValues: sampledScaleValues ?? input.scaleValues, recordIndex: tab.recordIdx, labelIndex: 1, datasetName: tab.datasetName, allowScript: input.allowScript })
  const beginContext = runGlobalScript(doc.globalScript, initialContext, 1)
  if (input.allowScript && doc.globalScript && beginContext.totalLabels <= 0) return { pages: [], ...pageSizeMm(doc, layout), truncated: false }
  const scriptTotal = beginContext.totalLabelsOverridden ? beginContext.totalLabels : undefined
  if (scriptTotal !== undefined) requestedCount = scriptTotal
  const fullPlan = buildCompactPrintPlan({
    test: false,
    requestedCount,
    recordStart: tab.recordIdx,
    dataset: datasetView.name ? { name: datasetView.name, columns: datasetView.columns, rows: datasetView.rows } : undefined,
    cellsPerPage,
    startSlot: effectiveStartLabel(printer.port.type, tab.startLabel),
    defaultCopies: tab.copies,
    physicalLabelLimit: scriptTotal,
    firstCopies: input.firstCopies,
    copyField: input.advanced.copyField ? input.advanced.copyFieldName : undefined
  }, { deduplicateRecords: input.advanced.dupcheck })
  const previewPages = fullPlan.pageBatches(MAX_PREVIEW_PAGES).next().value ?? []
  const previewPhysicalLabelCount = previewPages.reduce((sum, page) => sum + page.cells.reduce((pageSum, cell) => pageSum + cell.copies, 0), 0)
  const plan = { ...fullPlan, pages: previewPages, physicalPageCount: previewPages.length, physicalLabelCount: previewPhysicalLabelCount }
  const truncated = fullPlan.physicalPageCount > previewPages.length
  const firstCell = plan.pages[0]?.cells[0]
  if (!firstCell) return { pages: [], ...pageSizeMm(doc, layout), truncated }
  const total = Math.max(1, fullPlan.logicalLabelCount)
  const scaleValues = sampledScaleValues
    ? Object.fromEntries(Object.entries(sampledScaleValues).map(([label, values]) => [label, Array.from({ length: total }, () => values[0] ?? '')]))
    : input.scaleValues
  const baseContext = createPrintContext({ doc, printer, copies: previewPages[0]?.copies ?? tab.copies, count: fullPlan.logicalLabelCount, keyboardValues: input.keyboardValues, scaleValues, recordIndex: firstCell.recordIndex, labelIndex: firstCell.labelIndex, datasetName: tab.datasetName, allowScript: input.allowScript, sharedVars: beginContext.sharedVars, scriptVars: beginContext.scriptVars })
  baseContext.totalLabels = fullPlan.physicalLabelCount
  const resolvedJob = resolvePrintJob(doc, baseContext, layout, plan, { includeSuppressed: input.includeSuppressed, finishScript: !truncated })
  const renderDpi = printerCapabilities(printer).coordinateDpi
  const pages: string[] = []
  let totalBytes = 0
  for (const page of resolvedJob.pages) {
    if (input.signal?.aborted) throw new Error('预览已取消')
    // 预览不额外描标签轮廓，保持和实际内容一致的干净画面。
    const dataUrl = await renderLabelDataUrl(doc, { dpi: renderDpi, printer, layout, scene: page.scene, includeSuppressed: input.includeSuppressed, outline: false, nativeText: nativeTextPrintEnabled() })
    totalBytes += encodedBytes(dataUrl)
    if (totalBytes > MAX_PREVIEW_DATA_BYTES) throw new Error(`预览数据超过 ${Math.round(MAX_PREVIEW_DATA_BYTES / 1024 / 1024)} MB，请缩小预览范围或降低打印分辨率`)
    pages.push(dataUrl)
  }
  const size = pageSizeMm(doc, layout)
  return { pages, widthMm: size.widthMm, heightMm: size.heightMm, truncated }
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
  printBorder?: boolean
  language?: Language
  signal?: AbortSignal
}): Promise<BuildResult> {
  const { tab, printer } = input
  const doc = prepareDocumentForPrint(input.doc, { autoRotateOutput: input.autoRotateOutput, printBorder: input.printBorder === true })
  // 「导出打印机指令文件」等价 LabelShop 的「打印到文件」：平张只出首枚标签；
  // 1 行多列的卷筒（如 1×3）保留整排。
  const layout = singleLabelLayout(doc, printLayoutOf(doc, doc.layout), doc.layout)
  const datasetView = activeDatasetView(doc, tab.datasetName)
  const plan = buildExecutablePrintPlan({
    test: true,
    requestedCount: 1,
    recordStart: tab.recordIdx,
    dataset: datasetView.name ? { name: datasetView.name, columns: datasetView.columns, rows: datasetView.rows } : undefined,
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
    resolvePrintJob(doc, context, layout, plan, { includeSuppressed: input.includeSuppressed }),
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
