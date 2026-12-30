import { printerCapabilities } from '../../../../shared/print/capabilities'
import { borderArea, fitBorders } from './printBorder'
import { encryptedJob, encryptedScene, takeCiphertexts } from './hanxin'
import { snapshotImageDirectories } from './imageDirectories'
import { compilePrintTemplate, resolvePrintJob } from '../../../../shared/print/scene'
import { translate, localizeIpcMessage } from '../../../../shared/i18n/translate'
import type { Language } from '../../../../shared/i18n/types'
import { localizeErrorText } from '../../../../shared/i18n/errors.en-US'
import { buildResolvedCommands, printerNameOf, type CommandSegment } from '../../../../shared/print/engine'
import { buildCompactPrintPlan, type CompactPrintPlan, type PrintPlanPage, type PrintPlanCell } from '../../../../shared/print/plan'
import { layoutCount } from '../../rendering/pageLayout'
import { driverPageSizeMm, printLayoutOf, singleLabelLayout } from '../../../../shared/print/layout'
import { renderDriverPage } from '../../print/driverPage'
import { nativeGdiPrintEnabled, nativeTextPrintRequested } from '../../print/nativeText'
import { loadPrinterList } from '../shell/printerCache'
import { configFromCatalogEntry } from '../shell/installedPrinters'
import { PRINTER_CATALOG_ALL } from '../../../../shared/domain/printerCatalog.supplement'
import { managedPrinterQueueHint, managedPrinterQueuePort } from '../../../../shared/domain/printer'
import { streamDriverBatches, type DriverSheet } from './driverBatches'
import { buildGdiPrintJob } from '../../print/gdiJob'
import { prepareBitmapsForPrintJob } from '../../print/bitmapSource'
import { MAX_DRIVER_PAGES } from '../../../../shared/print/limits'
import { PrintLogSnapshot } from '../../../../shared/print/logSnapshot'
import {
  buildPrintSnapshotPage,
  createPrintSnapshotPackage,
  type PrintSnapshotPage,
  type PrintSnapshotReport
} from '../../../../shared/print/printSnapshot'
import type { CommandPayload, PrintBatchReceipt, PrintTransportResult } from '../../../../shared/ipcContract'
import { activeDatasetView, createPrintContext, snapshotResolvedScene } from './printJob'
import { printJobJournal } from './printJobJournal'
import type { LabelDoc, LabelObject, PrinterConfig } from '../../../../shared/domain'
import { runGlobalScript, type SerialAdvanceCounts } from '../../../../shared/domain/datasource'
import { prepareDocumentForPrint } from '../../../../shared/print/layout'
import { effectiveStartLabel } from './startSlot'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import { hasWeighSources, resolveWeights, ScaleResolutionError, scaleErrorMessage } from '../scale/resolveWeights'
import { findInvalidBarcodeRecords, recordIndicesSkippingInvalid, type BarcodePreflightIssue } from './barcodePreflight'
import { missingPrintBinding } from '../../../../shared/print/databaseBindings'
import { checkPrintSerialBounds, findSerialKeyboardInputError } from '../../../../shared/print/serialBounds'

export interface PrintAdvancedOptions {
  autoCount: boolean
  copyField: boolean
  copyFieldName: string
  firstCopyAsk: boolean
  dupcheck: boolean
  currentOnly: boolean
  updateSerial: boolean
  rotate180?: boolean
  /** 打印对话框「打印标签边框」：按标签形状给每枚标签加一圈线框。 */
  printBorder?: boolean
  border?: import('../../../../shared/domain/printSettings').BorderSettings
}

export interface PrintProgress {
  /** 已完成单位数（驱动打印=已准备页数；指令打印=已发送标签数） */
  done: number
  /** 总单位数；0 表示总数未知，界面显示不确定进度 */
  total: number
}

export interface PrintExecutionOptions {
  previewDoc?: LabelDoc
  allowScript: boolean
  printNonPrintable: boolean
  autoRotateOutput: boolean
  advanced: PrintAdvancedOptions
  keyboardValues: Record<string, string>
  /** 0-based dataset row indexes selected in the print dialog (unknown/undefined = all/current behavior). */
  recordIndices?: number[]
  /** Confirmed for this preview only. */
  previewDirectories?: import('./imageDirectories').DirectoryManifest
  firstCopies?: number
  /** Electronic-scale auto-print: one stable reading prints exactly one logical label. */
  singleLogicalLabel?: boolean
}

export interface PrintExecutionDeps {
  readOnly?: boolean
  confirmPrintRisk?: (message: string) => boolean
  refreshRecovery?: () => Promise<void>
  resolvePrinter?: (signal?: AbortSignal) => Promise<PrinterConfig>
  sourceDoc: LabelDoc
  printTab: DocTab
  printer: PrinterConfig
  options: PrintExecutionOptions
  refreshAutoDb: (sourceDoc: LabelDoc, tabKey: string, expectedRevision?: number, signal?: AbortSignal) => Promise<{ doc: LabelDoc | undefined; error: string | null; revision?: number }>
  bumpSerial: (tabKey: string, count: number | SerialAdvanceCounts, expectedRevision: number, savePath?: string) => Promise<{ ok: boolean; message?: string }>
  /**
   * 正式打印成功后把数据库「当前记录」推进到已打印记录之后（测试打印不推进）。
   * 只用于界面光标，不修改文档；失败不应影响打印结果。
   */
  advanceRecord?: (tabKey: string, nextRecordIndex: number, expectedRevision: number) => Promise<void>

  /**
   * 正式打印成功提交后回调本次实际输出的物理标签数（测试打印不回调），
   * 用于「自动跟踪起始标签位置」推进下一张纸的起始槽位。
   */
  onPrinted?: (physicalLabelCount: number) => void

  /**
   * 正式打印前发现条码内容不合法时询问用户：true = 跳过这些记录继续打印，false = 中止。
   * 未提供时按中止处理（不允许静默打印出坏码）。
   */
  confirmBarcodePreflight?: (issues: BarcodePreflightIssue[], signal?: AbortSignal) => Promise<boolean>
  logPrint: (mode: string, test: boolean, dataSnapshot: string[] | undefined, targetDoc: LabelDoc, summary: { logicalCount: number; physicalCount: number; copies: number; status: PrintLogStatus; sentCount: number; resolvedPrinterName?: string; dataSnapshotTruncated?: boolean }) => Promise<void>
  /** 打印前询问第一个标签的拷贝数量（应用内输入弹窗）；未提供时按取消处理。 */
  askFirstCopies?: (copies: number, signal?: AbortSignal) => Promise<number | null>
  /** 正式打印完成后异步上报最终模板与解析数据快照（不阻塞打印）。 */
  logSnapshot?: (report: PrintSnapshotReport) => void | Promise<void>
  setBusy: (busy: boolean) => void
  setStatus: (status: string) => void
  /** 打印进度：null = 任务结束（成功提交/失败/取消），供编辑页顶部的进度条显示。 */
  setPrintProgress?: (progress: PrintProgress | null) => void
  language?: Language
  signal?: AbortSignal
  jobId?: string
}

const PRINT_BATCH_PAGES = 24
function hasKeyboardInitialSerial(doc: LabelDoc): boolean {
  let found = false
  const visit = (object: LabelDoc['objects'][number]): void => {
    if (found) return
    if (object.type === 'group') {
      object.children.forEach(visit)
      return
    }
    const sources = [('source' in object ? object.source : undefined), ...(('subSources' in object ? object.subSources : undefined) ?? [])]
    if (sources.some((source) => source?.kind === 'serial' && source.initialValueSource === 'keyboard')) found = true
  }
  doc.objects.forEach(visit)
  return found
}

function encodedBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

function printSummary(plan: { logicalLabelCount: number; physicalLabelCount: number }, fallbackCopies: number) {
  const ratio = plan.logicalLabelCount > 0 ? plan.physicalLabelCount / plan.logicalLabelCount : fallbackCopies
  return {
    logicalCount: plan.logicalLabelCount,
    physicalCount: plan.physicalLabelCount,
    copies: Number.isInteger(ratio) ? ratio : fallbackCopies
  }
}

class PrintCancelledError extends Error {
  constructor() { super('打印已取消'); this.name = 'PrintCancelledError' }
}

function assertPrintActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new PrintCancelledError()
}

type PrintLogStatus = 'completed' | 'submitted' | 'partial' | 'failed' | 'canceled' | 'unknown'

function receiptRecords(plan: CompactPrintPlan, dataset: string | undefined, first: number, last: number) {
  if (!dataset) return {}
  const records = new Set<number>()
  for (let index = first; index <= last; index++) {
    records.add(plan.records[index].recordIndex + 1)
    if (records.size > 24) return { dataset, records: [...records].slice(0, 24), recordsTruncated: true }
  }
  return { dataset, records: [...records] }
}

/** 单一打印执行入口：驱动打印和原生指令打印共享同一份 PrintPlan。 */
export async function executePrint(test: boolean, deps: PrintExecutionDeps, keyboardValues: Record<string, string>, providedScaleValues?: Record<string, string[]>): Promise<boolean> {
  const { sourceDoc, printTab, options } = deps
  let printer = deps.printer
  const tr = (key: string, params?: Record<string, string | number>) => translate(deps.language ?? 'zh-CN', key, params)
  const printTabKey = printTab.key
  let printRevision = printTab.revision
  const jobNow = Date.now()
  const printPath = printTab.path
  const signal = deps.signal
  const jobId = deps.jobId
  let hasSpool = false
  let submissionPending = false
  let journaledSubmission = false
  let printMode: 'driver' | 'command' | undefined
  let attempted = false
  let attemptLogged = false
  let sentLabelCount = 0
  let sentLogicalCount = 0
  // 物理标签数不再等于逻辑记录数（拷贝会铺成多个 cell），用 logicalIndex 去重统计记录数。
  let printDoc = options.previewDoc ?? sourceDoc
  let shouldUpdateSerial = options.advanced.updateSerial
  let resolvedSnapshots = new PrintLogSnapshot()
  let logWriteFailed = false
  const snapshotPages: PrintSnapshotPage[] = []
  let snapshotBytes = 0
  let snapshotWarning = ''
  // Applies to all batches together, including command batches staged before submission.
  function capturePage(target: PrintSnapshotPage[], scene: import('../../../../shared/print/scene').ResolvedPrintScene, page: PrintPlanPage) {
    if (!snapshotDoc || snapshotWarning) return
    try {
      const entry = buildPrintSnapshotPage(scene, page.pageIndex, snapshotCompiledById, page)
      snapshotBytes += encodedBytes(JSON.stringify(entry)) + 1
      if (snapshotBytes > 8 * 1024 * 1024) {
        snapshotWarning = tr('print.status.snapshotLimit')
        return
      }
      target.push(entry)
    } catch {
      snapshotWarning = tr('print.status.snapshotFailed')
    }
  }
  let snapshotDoc: LabelDoc | undefined
  let snapshotRenderObjects: LabelObject[] = []
  let snapshotCompiledById = new Map<string, LabelObject>()
  // 场景解析阶段跳过的内容（多联版式里放到标签格之外的对象）。
  const sceneWarnings = new Set<string>()
  const reportQualityWarning = (message: string) => sceneWarnings.add(localizeErrorText(deps.language ?? 'zh-CN', message))
  let plannedSummary = { logicalLabelCount: printTab.count, physicalLabelCount: 0 }
  const journalId = jobId ?? `local-${jobNow}`
  const sendOnce = async (send: () => Promise<PrintTransportResult>): Promise<PrintTransportResult> => {
    journaledSubmission = true
    submissionPending = true
    try {
      const result = await send()
      submissionPending = result.status === 'unknown'
      return result
    } catch (error) {
      return { ok: false, status: 'unknown', message: error instanceof Error ? error.message : String(error) }
    }
  }
  // Only a definite rejection may be retried. Keep the original batch and receipt.
  const submit = async (send: () => Promise<PrintTransportResult>) => {
    let result = await sendOnce(send)
    while (!test && !signal?.aborted && sentLabelCount > 0 && !result.ok && !result.canceled &&
      result.status === 'failed' && !('retryWithChromium' in result && result.retryWithChromium) &&
      deps.confirmPrintRisk?.(tr('print.status.retryBatch', { sent: sentLabelCount,
        left: plannedSummary.physicalLabelCount - sentLabelCount, message: result.message ?? tr('print.status.unknown') }))) {
      assertPrintActive(signal)
      result = await sendOnce(send)
    }
    return result
  }
  let journalStarted = false
  const startJournal = (mode: 'driver' | 'command', plan: { logicalLabelCount: number; physicalLabelCount: number; physicalPageCount: number }) => {
    if (test || journalStarted) return
    journalStarted = true
    printJobJournal.begin({ jobId: journalId, title: printDoc.name, mode, logicalCount: plan.logicalLabelCount, physicalCount: plan.physicalLabelCount, batchCount: mode === 'command' && printer.port.type !== 'file' ? Math.ceil(plan.physicalPageCount / PRINT_BATCH_PAGES) : 1, requiresSerialCommit: shouldUpdateSerial, mainManaged: printer.port.type !== 'file' })
  }
  const logAttempt = async (status: PrintLogStatus, sentCount: number) => {
    if (test || attemptLogged || !printMode) return
    attemptLogged = true
    try {
      await deps.logPrint(printMode, test, resolvedSnapshots.rows.length ? resolvedSnapshots.rows : undefined, printDoc, {
        ...printSummary(plannedSummary, printTab.copies),
        status,
        sentCount,
        ...(!deps.printer.printerName?.trim() && printer.printerName ? { resolvedPrinterName: printer.printerName } : {}),
        ...(resolvedSnapshots.truncated ? { dataSnapshotTruncated: true } : {})
      })
    } catch {
      logWriteFailed = true
    }
    if (!deps.logSnapshot || !snapshotDoc || !sentCount || snapshotWarning) return
    try {
      const summary = printSummary(plannedSummary, printTab.copies)
      const snapshot = createPrintSnapshotPackage({
        doc: snapshotDoc,
        renderObjects: snapshotRenderObjects,
        pages: snapshotPages,
        sourcePath: printPath
      })
      const report: PrintSnapshotReport = {
        time: new Date().toISOString(),
        title: printDoc.name,
        mode: printMode,
        count: summary.logicalCount,
        copies: summary.copies,
        physicalCount: summary.physicalCount,
        status,
        sentCount,
        printer: printerNameOf(printer),
        labelHeightMm: printDoc.heightMm,
        snapshot
      }
      await deps.logSnapshot(report)
    } catch (error) {
      snapshotWarning = tr('print.status.snapshotFailed') + (error instanceof Error ? ' · ' + error.message : '')
    }
  }
  const reportTerminal = (message: string) => deps.setStatus(message + partialNotice + (snapshotWarning ? ' · ' + snapshotWarning : '') + (logWriteFailed ? ' · ' + tr('print.status.logWriteFailed') : ''))
  let serialResult: { ok: boolean; message?: string } | undefined
  /** 已发送计划里的记录信息，用于打印后推进数据库当前记录。 */
  let partialNotice = ''
  let recordCursor: { records: ReadonlyArray<{ recordIndex: number; copies: number }>; datasetCount: number; recordsPerLabel: number } | undefined
  let recordAdvanceCommitted = false
  const commitKnownRecordAdvance = async (): Promise<void> => {
    if (test || recordAdvanceCommitted || sentLogicalCount <= 0 || !recordCursor || recordCursor.datasetCount <= 0) return
    const lastSent = recordCursor.records[Math.min(sentLogicalCount, recordCursor.records.length) - 1]
    if (!lastSent) return
    recordAdvanceCommitted = true
    // 已打印到最后一个记录时停在原地；查重跳过记录时也按「最后一条已打印记录之后的下一条」推进，
    // 单标签使用多条记录时一次跨过本标签占用的 recordsPerLabel 条记录。
    const next = Math.min(recordCursor.datasetCount - 1, lastSent.recordIndex + recordCursor.recordsPerLabel)
    if (next === printTab.recordIdx) return
    try {
      await deps.advanceRecord?.(printTabKey, next, printRevision)
    } catch {
      // 记录光标推进失败不影响已经完成的打印。
    }
  }
  const commitKnownSerials = async (): Promise<{ ok: boolean; message?: string }> => {
    if (!test && recordCursor && sentLabelCount > 0 && sentLabelCount < plannedSummary.physicalLabelCount) {
      let left = sentLabelCount
      let complete = 0
      for (const record of recordCursor.records) {
        if (left < record.copies) {
          if (left > 0) {
            if (!submissionPending) partialNotice = ' · ' + tr('print.status.partialCopies', { row: record.recordIndex + 1, sent: left, left: record.copies - left })
            if (!recordAdvanceCommitted && recordCursor.datasetCount > 0) {
              recordAdvanceCommitted = true
              await deps.advanceRecord?.(printTabKey, record.recordIndex, printRevision).catch(() => {})
            }
          }
          break
        }
        left -= record.copies
        complete++
      }
      sentLogicalCount = complete
    }
    await commitKnownRecordAdvance()
    if (test || !shouldUpdateSerial || sentLogicalCount <= 0) return { ok: true }
    if (serialResult) return serialResult
    try {
      serialResult = await deps.bumpSerial(printTabKey, { labels: sentLabelCount, records: sentLogicalCount }, printRevision, printPath)
    } catch (error) {
      serialResult = { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    if (serialResult.ok) printJobJournal.serialCommitted(journalId)
    return serialResult
  }
  deps.setBusy(true)
  deps.setStatus(test ? tr('print.status.testing') : tr('print.status.printing'))
  deps.setPrintProgress?.({ done: 0, total: 0 })
  try {
    assertPrintActive(signal)
    if (deps.resolvePrinter) {
      printer = await deps.resolvePrinter(signal)
      assertPrintActive(signal)
      if (printer.port.type === 'usb' && !printer.port.usbPort?.trim()) {
        deps.setStatus(tr('print.status.selectUsbPort'))
        return false
      }
    }
    let port = printer.port
    const nativeGdi = port.type === 'driver' && nativeGdiPrintEnabled()
    if (port.type === 'driver' && !printer.printerName?.trim() && (nativeGdi || typeof window.maxlabel?.listPrinters === 'function')) {
      // GDI 需要真实队列名。只解析本次任务，模板继续跟随系统默认打印机。
      const snapshot = await loadPrinterList('default')
      assertPrintActive(signal)
      const printerName = (snapshot.defaultPrinterName ?? snapshot.printers.find((item) => item.isDefault)?.name ?? '').trim()
      if (!printerName && nativeGdi) {
        deps.setStatus(tr('print.status.selectDefaultPrinter'))
        return false
      }
      const managedUsbPort = managedPrinterQueuePort(printerName)
      if (printerName && managedUsbPort) {
        // 系统默认落到应用自建的 USB 直连队列（Generic / Text Only，仅作 RAW 通道）：
        // 走 GDI / Chromium 驱动打印会「提交成功但打印机没反应」，改走对应 USB 端口的原生指令。
        const hint = managedPrinterQueueHint(printerName)
        const entry = PRINTER_CATALOG_ALL.find((item) => item.name === hint)
        if (entry) {
          printer = configFromCatalogEntry(entry, printer, managedUsbPort)
        } else {
          const dpiMatch = /\((\d+)\s*dpi\)/i.exec(hint)
          const dpi = dpiMatch && Number(dpiMatch[1]) > 0 ? Number(dpiMatch[1]) : printer.dpi
          printer = {
            ...printer,
            printerName,
            dpi,
            port: { ...printer.port, type: 'usb', usbPort: managedUsbPort }
          }
        }
        port = printer.port
      } else if (printerName) {
        printer = { ...printer, printerName }
      }
    }
    const endpoint = port.tcpHost ? [port.tcpHost, port.tcpPort].filter(Boolean).join(':') : port.usbPort ?? port.comPort ?? port.lptPort
    const receiptDestination = {
      template: printPath?.slice(0, 4096),
      printer: [printer.printerName, endpoint ?? (port.type === 'driver' ? '' : port.type)].filter(Boolean).join(' · ').slice(0, 4096) || undefined
    }
    if (!test && !options.previewDoc) {
      const refreshed = await deps.refreshAutoDb(sourceDoc, printTabKey, printRevision, signal)
      assertPrintActive(signal)
      if (refreshed.error) {
        deps.setStatus(refreshed.error)
        return false
      }
      if (refreshed.revision !== undefined) printRevision = refreshed.revision
      printDoc = refreshed.doc ?? sourceDoc
    }
    const borderDpi = printerCapabilities(printer).coordinateDpi
    printDoc = prepareDocumentForPrint(printDoc, {
      autoRotateOutput: options.autoRotateOutput,
      rotate180: options.advanced.rotate180,
      printBorder: options.advanced.printBorder === true, border: options.advanced.border, dpi: borderDpi
    })
    const compiled = compilePrintTemplate(printDoc, { includeSuppressed: options.printNonPrintable })
    const printableDoc = { ...printDoc, objects: compiled }
    const keyboardInputError = findSerialKeyboardInputError(printableDoc, keyboardValues)
    if (keyboardInputError) {
      deps.setStatus(keyboardInputError)
      return false
    }
    // A read-only job may print after confirmation, but must not acknowledge a serial writeback.
    const hasSerial = compiled.some(o => 'source' in o &&
      [o.source, ...(o.subSources ?? [])].some(s => s?.kind === 'serial'))
    if (deps.readOnly && !test && hasSerial) {
      const warning = tr('print.status.readOnlySerial')
      if (options.singleLogicalLabel || !deps.confirmPrintRisk?.(warning)) {
        deps.setStatus(warning)
        return false
      }
      sceneWarnings.add(warning)
    }
    shouldUpdateSerial = !deps.readOnly && (options.advanced.updateSerial || hasKeyboardInitialSerial(printableDoc))
    let layout = printLayoutOf(printDoc, printDoc.layout)
    if (!test && deps.logSnapshot) snapshotDoc = printDoc
    const previewCache = takeCiphertexts(printTabKey)
    const imageDirectories = await snapshotImageDirectories(compiled, options.previewDirectories)
    if (snapshotDoc) {
      snapshotRenderObjects = compiled
      snapshotCompiledById = new Map(compiled.map(object => [object.id, object]))
    }
    const datasetView = activeDatasetView(printDoc, printTab.datasetName)
    const recordCount = datasetView.rows.length
    const recordsPerLabel = datasetView.recordsPerLabel
    const selectedRecordIndices = !test && options.singleLogicalLabel !== true && options.recordIndices?.length
      ? options.recordIndices
      : undefined
    // Auto-print ignores the print count entirely: one stable reading, one label.
    let pcount = options.singleLogicalLabel === true || test
      ? 1
      : selectedRecordIndices
        ? selectedRecordIndices.length
        : options.advanced.currentOnly
          ? 1
          : (options.advanced.autoCount && recordCount > 0
              ? Math.max(1, Math.ceil((recordCount - printTab.recordIdx) / recordsPerLabel))
              : printTab.count)
    let scaleValues = providedScaleValues
    const beginContext = runGlobalScript(printDoc.globalScript, createPrintContext({
      doc: printDoc,
      printer,
      copies: printTab.copies,
      count: pcount,
      keyboardValues,
      scaleValues,
      recordIndex: printTab.recordIdx,
      labelIndex: 1,
      datasetName: datasetView.name,
      allowScript: options.allowScript,
      now: jobNow
    }), 2)
    if (options.allowScript && printDoc.globalScript && beginContext.totalLabels <= 0) {
      deps.setStatus(tr('print.status.scriptZero'))
      return false
    }
    const scriptTotal = beginContext.totalLabelsOverridden ? beginContext.totalLabels : undefined
    if (scriptTotal !== undefined && options.singleLogicalLabel !== true) pcount = scriptTotal
    const scriptState = { sharedVars: { ...beginContext.sharedVars }, scriptVars: { ...beginContext.scriptVars } }
    const askCopies = !test && options.advanced.firstCopyAsk && options.singleLogicalLabel !== true
    let firstCopies = askCopies ? options.firstCopies : undefined
    assertPrintActive(signal)
    if (askCopies && firstCopies === undefined) {
      const value = await deps.askFirstCopies?.(printTab.copies, signal) ?? null
      assertPrintActive(signal)
      if (value === null) {
        deps.setStatus(tr('print.status.canceled'))
        return false
      }
      firstCopies = value
    }
    const planInput = {
      test,
      requestedCount: pcount,
      recordStart: printTab.recordIdx,
      ...(selectedRecordIndices ? { recordIndices: selectedRecordIndices } : {}),
      dataset: datasetView.name ? {
        name: datasetView.name, columns: datasetView.columns, rows: datasetView.rows, recordsPerLabel
      } : undefined,
      cellsPerPage: layoutCount(layout),
      startSlot: effectiveStartLabel(printer.port.type, printTab.startLabel),
      defaultCopies: printTab.copies,
      firstCopies,
      physicalLabelLimit: scriptTotal,
      copyField: !test && options.advanced.copyField ? options.advanced.copyFieldName : undefined
    }
    let executablePlan = buildCompactPrintPlan(planInput, {
      deduplicateRecords: !test && options.advanced.dupcheck && recordCount > 0
    })
    // 单枚标签（测试打印/当前记录/数量 1）按 LabelShop 的「打印到文件」口径出标签本身，
    // 不把 A4/多联纸的整页边距带给打印机。
    if (executablePlan.physicalLabelCount === 1 && printTab.copies === 1 &&
      effectiveStartLabel(printer.port.type, printTab.startLabel) === 1) {
      layout = singleLabelLayout(printDoc, layout, printDoc.layout) ?? layout
    }
    plannedSummary = executablePlan

    if (!executablePlan.physicalPageCount) {
      deps.setStatus(tr('print.status.noRecords'))
      return false
    }

    // Never turn an editor sample into production data, even on a later batch.
    if (!test) {
      const missing = missingPrintBinding(compiled, printDoc.datasets ?? {}, datasetView.name, executablePlan.records)
      if (missing) {
        deps.setStatus(tr('print.status.missingBinding', missing))
        return false
      }
    }

    // Read once per logical label in the final plan after copy and count rules.
    if (!scaleValues && hasWeighSources(printDoc, options.printNonPrintable)) {
      deps.setStatus(tr('scale.reading'))
      scaleValues = await resolveWeights(printDoc, {
        count: executablePlan.logicalLabelCount,
        language: deps.language,
        signal,
        includeSuppressed: options.printNonPrintable
      })
      assertPrintActive(signal)
    }

    const jobContext = (cell: PrintPlanCell | undefined, copies = cell?.copies ?? printTab.copies) => ({
      ...createPrintContext({
        doc: printDoc,
        printer,
        copies,
        count: executablePlan.logicalLabelCount,
        keyboardValues,
        scaleValues,
        recordIndex: cell?.recordIndex ?? printTab.recordIdx,
        labelIndex: cell?.labelIndex ?? 1,
        datasetName: datasetView.name,
        allowScript: options.allowScript,
        sharedVars: beginContext.sharedVars,
        scriptVars: beginContext.scriptVars,
        now: jobNow
      }),
      totalLabels: executablePlan.physicalLabelCount
    })

    let skippedRecords = 0
    for (;;) {
      const planContext = jobContext(executablePlan.pageBatches(1).next().value?.[0]?.cells[0])
      const boundary = await checkPrintSerialBounds(printDoc, executablePlan, planContext, options.printNonPrintable, signal)
      assertPrintActive(signal)
      if (boundary) {
        deps.setStatus(tr('print.status.serialBoundary', {
          end: boundary.endText,
          available: boundary.available,
          required: boundary.required
        }))
        return false
      }

      if (test || recordCount === 0) break
      deps.setStatus(tr('print.status.preflightChecking'))
      const issues = await findInvalidBarcodeRecords({
        ciphertexts: previewCache,
        compiled,
        doc: printDoc,
        layout,
        plan: executablePlan,
        ctx: planContext,
        includeSuppressed: options.printNonPrintable,
        signal
      })
      assertPrintActive(signal)
      if (!issues.length) break
      const invalidRecords = new Set(issues.map((item) => item.recordIndex))
      const skip = deps.confirmBarcodePreflight ? await deps.confirmBarcodePreflight(issues, signal) : false
      assertPrintActive(signal)
      if (!skip) {
        deps.setStatus(tr('print.status.preflightAborted', { count: invalidRecords.size }))
        return false
      }
      const remaining = recordIndicesSkippingInvalid(executablePlan, invalidRecords)
      if (!remaining.length) {
        deps.setStatus(tr('print.status.preflightNoRecords'))
        return false
      }
      if (scaleValues) {
        const indexOfRecord = new Map<number, number>()
        executablePlan.records.forEach(({ recordIndex }, index) => indexOfRecord.set(recordIndex, index))
        scaleValues = Object.fromEntries(Object.entries(scaleValues).map(([label, values]) =>
          [label, remaining.map((recordIndex) => values[indexOfRecord.get(recordIndex)!] ?? '')]
        ))
      }
      // Filtering can change script variables such as V_TOTALLABELS and V_LABELNO.
      executablePlan = buildCompactPrintPlan({ ...planInput, requestedCount: remaining.length, recordIndices: remaining })
      plannedSummary = executablePlan
      skippedRecords += invalidRecords.size
    }
    if (skippedRecords) executablePlan.warnings.push(tr('print.status.preflightSkipped', { count: skippedRecords }))
    recordCursor = { records: executablePlan.records, datasetCount: recordCount, recordsPerLabel }
    if (!test && recordCount > 0) deps.setStatus(tr('print.status.printing'))

    const finishBatchFailure = async (status: PrintLogStatus, message: string): Promise<void> => {
      const serial = await commitKnownSerials()
      printJobJournal.finish(journalId, status === 'completed' ? 'submitted' : status, message)
      await logAttempt(status, sentLabelCount)
      let finalMessage = message
      if (sentLabelCount > 0 && status !== 'unknown') finalMessage += tr('print.status.sentSuffix', { sent: sentLabelCount })
      if (!serial.ok) finalMessage += tr('print.status.serialNotWrittenPrefix', { message: serial.message ?? tr('print.status.unknown') })
      reportTerminal(finalMessage)
    }

    if (printer.port.type === 'driver') {
      const pageCount = executablePlan.physicalPageCount
      if (pageCount > MAX_DRIVER_PAGES) {
        deps.setStatus(tr('print.status.driverTooManyPages', { max: MAX_DRIVER_PAGES }))
        return false
      }
      if (compiled.some((object) => object.type === 'rfid')) {
        deps.setStatus(tr('print.status.driverRfid'))
        return false
      }
      printMode = 'driver'
      startJournal('driver', executablePlan)
      attempted = true
      const pageSize = driverPageSizeMm(printDoc, layout)
      let gdiFallbackNotice = ''
      let batchIndex = 0
      const area = options.advanced.printBorder ? await borderArea(printer, pageSize) : null
      async function* sheets(): AsyncGenerator<DriverSheet> {
        for (const [page] of executablePlan.pageBatches(1)) {
          assertPrintActive(signal)
          const context = jobContext(page.cells[0], page.copies)
          const resolved = resolvePrintJob(printDoc, context, layout, { ...executablePlan, pages: [page], physicalPageCount: 1 },
            { compiled, imageDirectories, scriptState, finishScript: page.pageIndex + 1 === pageCount })
          const source = await encryptedScene(resolved.pages[0].scene, previewCache)
          const scene = options.advanced.printBorder ? fitBorders(source, area, options.advanced.border, borderDpi, reportQualityWarning) : source
          for (const warning of scene.warnings ?? []) sceneWarnings.add(warning)
          deps.setStatus(tr('print.status.preparing', { page: page.pageIndex + 1, total: pageCount }))
          deps.setPrintProgress?.({ done: page.pageIndex + 1, total: pageCount })
          yield { plan: page, scene, copies: page.copies }
        }
      }
      const completed = await streamDriverBatches({
        sheets: sheets(),
        native: nativeGdi,
        checkActive: () => assertPrintActive(signal),
        buildNative: (sheet) => buildGdiPrintJob([sheet], printer, pageSize, reportQualityWarning),
        async render({ scene, copies }) {
          const rendered = await renderDriverPage(printDoc, {
            dpi: printer.dpi, printer, layout, scene, includeSuppressed: options.printNonPrintable,
            nativeText: nativeTextPrintRequested(), onQualityWarning: reportQualityWarning
          })
          return rendered.kind === 'svg' ? { svg: rendered.svg, copies } : { dataUrl: rendered.dataUrl, copies }
        },
        async send(batch) {
          const first = batch.sheets[0].plan.cells[0]
          const last = batch.sheets.at(-1)!.plan.cells.at(-1)!
          const receipt: PrintBatchReceipt = {
            ...receiptDestination, ...receiptRecords(executablePlan, datasetView.name, first.logicalIndex, last.logicalIndex),
            title: printDoc.name, total: executablePlan.physicalLabelCount, index: batchIndex + 1,
            first: first.labelIndex, last: last.labelIndex
          }
          deps.setStatus(tr('print.status.sending', { sent: sentLabelCount, total: executablePlan.physicalLabelCount }))
          const result = await submit(() => batch.kind === 'native'
            ? window.maxlabel.printGdiNative(batch.job, journalId, receipt)
            : window.maxlabel.printLabel({ pages: batch.pages, ...pageSize, printerName: printer.printerName }, journalId, receipt))
          if (!result.ok && batch.kind === 'native' && result.status === 'failed' && 'retryWithChromium' in result && result.retryWithChromium === true) {
            gdiFallbackNotice = tr('print.status.gdiFallback', { message: result.message ?? tr('print.status.unknown') })
            deps.setStatus(gdiFallbackNotice)
            return 'fallback'
          }
          if (!result.ok) {
            const status = result.status === 'unknown' ? 'unknown' : result.canceled ? 'canceled' : sentLabelCount ? 'partial' : 'failed'
            const message = localizeIpcMessage(deps.language ?? 'zh-CN', { message: result.message ?? '', messageKey: result.messageKey, messageParams: result.messageParams }) || tr('print.status.unknown')
            const failure = result.messageKey === 'print.status.driverDialogUnverified' ? message
              : status === 'unknown' ? tr('print.status.outputUnknown', { sent: sentLabelCount, message })
                : result.canceled ? tr('print.status.canceled') : tr('print.status.driverFailed', { message })
            await finishBatchFailure(status, failure + gdiFallbackNotice)
            return 'stop'
          }
          sentLabelCount = receipt.last
          sentLogicalCount = last.logicalIndex + 1
          if (!test) for (const sheet of batch.sheets) {
            resolvedSnapshots.append(snapshotResolvedScene(sheet.scene))
            capturePage(snapshotPages, sheet.scene, sheet.plan)
          }
          batchIndex = receipt.index
          printJobJournal.progress(journalId, { sentLogicalCount, sentPhysicalCount: sentLabelCount, batchIndex, batchCount: batchIndex })
          return 'ok'
        }
      })
      if (!completed) return false
      const serial = await commitKnownSerials()
      printJobJournal.finish(journalId, 'submitted')
      await logAttempt('submitted', sentLabelCount)
      const allWarnings = [...new Set([...executablePlan.warnings, ...sceneWarnings])]
      const planWarningText = allWarnings.slice(0, 3).join(tr('print.status.warningSeparator')) + (allWarnings.length > 3 ? tr('print.status.moreWarnings', { count: allWarnings.length - 3 }) : '')
      reportTerminal(tr('print.status.driverSubmitted', { count: executablePlan.physicalLabelCount }) + (recordCount > 0 ? ' · ' + tr('print.status.databaseRecord') : '') + (allWarnings.length ? ' (' + planWarningText + ')' : '') + (!serial.ok ? ' · ' + tr('print.status.serialNotWritten', { message: serial.message ?? tr('print.status.unknown') }) : '') + (test ? ' · ' + tr('print.status.testNote') : '') + gdiFallbackNotice)
      return serial.ok && !signal?.aborted
    }

    printMode = 'command'
    startJournal('command', executablePlan)
    const warnings: string[] = [...executablePlan.warnings]
    const fileOutput = printer.port.type === 'file'
    const fileSegments: CommandSegment[] = []
    const fileSnapshots = new PrintLogSnapshot()
    const stagedSnapshots = new PrintLogSnapshot()
    const fileSnapshotPages: PrintSnapshotPage[] = []
    const batches: Array<{ payload: CommandPayload; receipt: PrintBatchReceipt; snapshotEnd: number; truncated: boolean; logicalCount: number; snapshotPages: PrintSnapshotPage[] }> = []
    const stage = !fileOutput && executablePlan.physicalPageCount > PRINT_BATCH_PAGES
    let preparedLabels = 0
    let fileBytes = 0
    attempted = true
    const resolveBatch = (batchPages: PrintPlanPage[], state: typeof scriptState) => {
      const offset = batchPages[0].pageIndex
      const batchPhysicalLabelCount = batchPages.reduce((sum, page) => sum + page.cells.reduce((pageSum, cell) => pageSum + cell.copies, 0), 0)
      const batchPlan = { ...executablePlan, pages: batchPages, physicalPageCount: batchPages.length, physicalLabelCount: batchPhysicalLabelCount }
      const finishScript = offset + PRINT_BATCH_PAGES >= executablePlan.physicalPageCount
      const resolvedJob = resolvePrintJob(printDoc, jobContext(batchPages[0]?.cells[0]), layout, batchPlan, { compiled, imageDirectories, scriptState: state, finishScript })
      return { batchPlan, resolvedJob, finishScript }
    }
    for (const pages of executablePlan.pageBatches(PRINT_BATCH_PAGES)) {
      const offset = pages[0].pageIndex
      assertPrintActive(signal)
      const { batchPlan, resolvedJob, finishScript } = resolveBatch(pages, scriptState)
      if (options.advanced.printBorder) {
        for (const { scene } of resolvedJob.pages) {
          fitBorders(scene, { x: 0, y: 0, w: scene.widthMm, h: scene.heightMm }, undefined, borderDpi, reportQualityWarning)
        }
      }
      const preparedJob = await prepareBitmapsForPrintJob(await encryptedJob(resolvedJob, previewCache), printer, reportQualityWarning)
      const batchSnapshotPages: PrintSnapshotPage[] = []
      if (snapshotDoc && !snapshotWarning) {
        for (const { page, scene } of preparedJob.pages) capturePage(batchSnapshotPages, scene, page)
      }
      const commandResult = buildResolvedCommands(printer, {
        count: executablePlan.logicalLabelCount,
        copy: printTab.copies,
        title: printDoc.name,
        datasets: printDoc.datasets ?? {},
        sharedVars: beginContext.sharedVars,
        keyboardValues,
        layout,
        plan: batchPlan,
        resolvedPages: preparedJob.pages.map((page) => page.scene),
        totalLabels: executablePlan.physicalLabelCount,
        datasetName: datasetView.name,
        allowScript: options.allowScript,
        printNonPrintable: options.printNonPrintable,
        includePreamble: offset === 0,
        includePostamble: finishScript
      })
      warnings.push(...commandResult.warnings)
      const blockingWarnings = commandResult.warningDetails.filter((item) => item.severity === 'error')
      if (blockingWarnings.length) {
        const detail = blockingWarnings.slice(0, 3).map((item) => item.message).join('；')
        await finishBatchFailure(sentLabelCount > 0 ? 'partial' : 'failed', tr('print.status.blocked') + detail)
        return false
      }
      if (!commandResult.segments.length) {
        await finishBatchFailure(sentLabelCount > 0 ? 'partial' : 'failed', tr('print.status.emptyCommands'))
        return false
      }
      assertPrintActive(signal)
      if (fileOutput) {
        fileBytes += commandResult.segments.reduce((sum, segment) => sum + (segment.type === 'text' ? encodedBytes(segment.str) : segment.data.byteLength), 0)
        if (fileBytes > 64 * 1024 * 1024 || fileSegments.length + commandResult.segments.length > 100000) throw new Error(tr('print.status.fileTooLarge'))
        fileSegments.push(...commandResult.segments)
        if (!test) for (const { scene } of preparedJob.pages) {
          if (!fileSnapshots.truncated) fileSnapshots.append(snapshotResolvedScene(scene))
        }
        fileSnapshotPages.push(...batchSnapshotPages)
        deps.setStatus(tr('print.status.preparingFile', { page: Math.min(offset + PRINT_BATCH_PAGES, executablePlan.physicalPageCount), total: executablePlan.physicalPageCount }))
        deps.setPrintProgress?.({ done: Math.min(offset + PRINT_BATCH_PAGES, executablePlan.physicalPageCount), total: executablePlan.physicalPageCount })
        continue
      }
      const payload: CommandPayload = {
        segments: commandResult.segments,
        encoding: printer.port.encoding,
        port: printer.port,
        language: deps.language
      }
      const receipt = {
        ...receiptDestination,
        ...receiptRecords(executablePlan, datasetView.name, pages[0].cells[0].logicalIndex, pages.at(-1)!.cells.at(-1)!.logicalIndex),
        title: printDoc.name, total: executablePlan.physicalLabelCount, index: batches.length + 1,
        first: preparedLabels + 1, last: preparedLabels + commandResult.labelCount, staged: stage
      }
      if (stage) {
        hasSpool = true
        await window.maxlabel.stagePrintCommand(journalId, { index: receipt.index, final: finishScript, payload })
        deps.setStatus(tr('print.status.preparing', { page: Math.min(offset + PRINT_BATCH_PAGES, executablePlan.physicalPageCount), total: executablePlan.physicalPageCount }))
      }
      preparedLabels = receipt.last
      if (!test) for (const { scene } of preparedJob.pages) {
        if (stagedSnapshots.truncated) break
        stagedSnapshots.append(snapshotResolvedScene(scene))
      }
      batches.push({ payload: stage ? { encoding: payload.encoding, port: payload.port, language: payload.language } : payload, receipt, snapshotEnd: stagedSnapshots.rows.length, truncated: stagedSnapshots.truncated, logicalCount: pages.at(-1)!.cells.at(-1)!.logicalIndex + 1, snapshotPages: batchSnapshotPages })
    }
    for (const { payload, receipt, snapshotEnd, truncated, logicalCount, snapshotPages: batchSnapshotPages } of batches) {
      assertPrintActive(signal)
      const result = await submit(() => window.maxlabel.printCommand(payload, journalId, receipt))
      if (!result.ok) {
        const status: PrintLogStatus = result.status === 'unknown' ? 'unknown' : result.canceled ? 'canceled' : sentLabelCount > 0 ? 'partial' : 'failed'
        const serial = await commitKnownSerials()
        printJobJournal.finish(journalId, status, result.message)
        await logAttempt(status, sentLabelCount)
        const serialMessage = serial.ok ? '' : tr('print.status.warningSeparator') + tr('print.status.serialNotWritten', { message: serial.message ?? tr('print.status.unknown') })
        const localizedFailure = localizeIpcMessage(deps.language ?? 'zh-CN', { message: result.message ?? '', messageKey: result.messageKey, messageParams: result.messageParams })
        const message = localizedFailure || tr('print.status.unknown')
        const statusMessage = status === 'unknown'
          ? tr('print.status.outputUnknown', { sent: sentLabelCount, message })
          : result.canceled ? tr('print.status.canceledSent', { sent: sentLabelCount })
            : tr('print.status.batchFailed', { batch: receipt.index, sent: sentLabelCount, message })
        reportTerminal(statusMessage + serialMessage)
        return false
      }
      sentLabelCount = receipt.last
      sentLogicalCount = logicalCount
      printJobJournal.progress(journalId, { sentLogicalCount, sentPhysicalCount: sentLabelCount, batchIndex: receipt.index })
      for (let row = resolvedSnapshots.rows.length; row < snapshotEnd; row++) resolvedSnapshots.rows.push(stagedSnapshots.rows[row])
      resolvedSnapshots.truncated = truncated
      snapshotPages.push(...batchSnapshotPages)
      deps.setStatus(tr('print.status.sending', { sent: sentLabelCount, total: executablePlan.physicalLabelCount }))
      deps.setPrintProgress?.({ done: sentLabelCount, total: executablePlan.physicalLabelCount })
    }
    if (fileOutput) {
      assertPrintActive(signal)
      const result = await window.maxlabel.printCommand({ segments: fileSegments, encoding: printer.port.encoding, port: printer.port, language: deps.language }, jobId)
      if (!result.ok) {
        await finishBatchFailure(result.canceled ? 'canceled' : result.status === 'unknown' ? 'unknown' : 'failed', result.canceled ? tr('print.status.canceled') : tr('print.status.saveFileFailed', { message: localizeIpcMessage(deps.language ?? 'zh-CN', { message: result.message ?? '', messageKey: result.messageKey, messageParams: result.messageParams }) || tr('print.status.unknown') }))
        return false
      }
      sentLabelCount = executablePlan.physicalLabelCount
      sentLogicalCount = executablePlan.logicalLabelCount
      resolvedSnapshots = fileSnapshots
      snapshotPages.push(...fileSnapshotPages)
      printJobJournal.progress(journalId, { sentLogicalCount, sentPhysicalCount: sentLabelCount, batchIndex: 1 })
    }
    const serial = await commitKnownSerials()
    printJobJournal.finish(journalId, 'submitted')
    if (!test) await logAttempt('submitted', sentLabelCount)
    const allWarnings = [...new Set([...sceneWarnings, ...warnings])]
    const warningText = allWarnings.slice(0, 3).join(tr('print.status.warningSeparator')) + (allWarnings.length > 3 ? tr('print.status.moreWarnings', { count: allWarnings.length - 3 }) : '')
    const warning = warnings.length ? tr('print.status.hintPrefix') + warningText + tr('print.status.hintSuffix') : ''
    reportTerminal(tr('print.status.sent', { sent: sentLabelCount }) + warning + (!serial.ok ? ' · ' + tr('print.status.serialNotWritten', { message: serial.message ?? tr('print.status.unknown') }) : '') + (test ? ' · ' + tr('print.status.testNote') : ''))
    return serial.ok && !signal?.aborted
  } catch (err) {
    if (err instanceof ScaleResolutionError) {
      deps.setStatus(err.canceled || signal?.aborted ? tr('print.status.canceled') : scaleErrorMessage(deps.language ?? 'zh-CN', err))
      return false
    }
    const canceled = signal?.aborted || err instanceof PrintCancelledError
    const status = canceled ? 'canceled' : sentLabelCount > 0 ? 'partial' : 'failed'
    const error = err instanceof Error ? err.message : String(err)
    const serial = await commitKnownSerials()
    if (journalStarted) printJobJournal.finish(journalId, status, error)
    if (attempted) await logAttempt(status, sentLabelCount)
    const message = canceled
      ? tr(sentLabelCount > 0 && serial.ok ? 'print.status.canceledSentProgress' : 'print.status.canceledSent', { sent: sentLabelCount })
      : tr('print.status.failed', { message: localizeErrorText(deps.language ?? 'zh-CN', error) })
    const progress = !canceled && sentLabelCount > 0 ? tr('print.status.sentSuffix', { sent: sentLabelCount }) : ''
    reportTerminal(message + progress + (!serial.ok ? tr('print.status.serialNotWrittenSuffix', { message: serial.message ?? tr('print.status.unknown') }) : ''))
    return false
  } finally {
    if (hasSpool) await window.maxlabel.stagePrintCommand(journalId).catch(() => {})
    if (journaledSubmission || hasSpool) {
      const discard = !submissionPending && (test || !shouldUpdateSerial || sentLabelCount === 0 || serialResult?.ok === true)
      await window.maxlabel.printRecovery?.({ jobId: journalId, discard }).catch(() => {})
      if (!discard) await deps.refreshRecovery?.().catch(() => {})
    }
    deps.setBusy(false)
    deps.setPrintProgress?.(null)
    // Track only acknowledged labels, including partial submissions.
    if (!test && sentLabelCount > 0) deps.onPrinted?.(sentLabelCount)
  }
}
