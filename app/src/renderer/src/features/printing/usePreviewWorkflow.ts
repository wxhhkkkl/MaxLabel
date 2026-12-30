import { useCallback, useEffect, useRef } from 'react'
import type { AsyncOperation } from '../shell/useAsyncOperation'
import type { DocTab } from '../workspace/useDocumentWorkspace'
import type { LabelDoc, PrinterConfig } from '../../../../shared/domain'
import { translate } from '../../../../shared/i18n/translate'
import type { Language } from '../../../../shared/i18n/types'
import { localizeErrorText } from '../../../../shared/i18n/errors.en-US'
import { createPrintPreviewSession } from './printPreviewService'
import { ScaleResolutionError, scaleErrorMessage } from '../scale/resolveWeights'

interface PreviewWorkflowInput {
  doc: LabelDoc
  tab: DocTab
  printer: PrinterConfig
  autoCount: boolean
  advanced: { copyField: boolean; copyFieldName: string; firstCopyAsk: boolean; dupcheck: boolean; currentOnly: boolean; updateSerial: boolean; rotate180?: boolean; printBorder?: boolean; border?: import('../../../../shared/domain/printSettings').BorderSettings }
  recordIndices?: number[]
  firstCopies?: number
  keyboardValues: Record<string, string>
  allowScript: boolean
  includeSuppressed: boolean
  autoRotateOutput: boolean
  tabsRef: { current: DocTab[] }
  setPreviewUrl: (url: string | null) => void
  setBusy: (busy: boolean) => void
  setStatus: (status: string) => void
  refreshForPreview?: (signal: AbortSignal) => Promise<{ doc?: LabelDoc; error: string | null }>
  onPrintRequested: (doc: LabelDoc, directories?: import('./imageDirectories').DirectoryManifest) => void
  language?: Language
}

/** Preview preparation and stale-tab protection live outside the composition root. */
export function usePreviewWorkflow(beginAsyncOperation: () => AsyncOperation) {
  const active = useRef<{ operation: AsyncOperation; controller: AbortController } | null>(null)

  const cancel = useCallback(() => {
    active.current?.operation.cancel()
    active.current?.controller.abort()
  }, [])

  useEffect(() => () => { cancel() }, [cancel])

  const run = useCallback((input: PreviewWorkflowInput): AsyncOperation & { done: Promise<void> } => {
    active.current?.operation.cancel()
    active.current?.controller.abort()
    const operation = beginAsyncOperation()
    const controller = new AbortController()
    const { tab } = input
    const tr = (key: string, params?: Record<string, string | number>) => translate(input.language ?? 'zh-CN', key, params)
    active.current = { operation, controller }
    const isFresh = () => operation.isCurrent() && input.tabsRef.current.find((item) => item.key === tab.key)?.revision === tab.revision
    input.setBusy(true)
    const done = (async () => {
      try {
        const refreshed = await input.refreshForPreview?.(controller.signal)
        if (!isFresh()) return
        if (refreshed?.error) { input.setStatus(refreshed.error); return }
        const doc = refreshed?.doc ?? input.doc
        const session = await createPrintPreviewSession({ doc, tab, printer: input.printer, autoCount: input.autoCount, advanced: input.advanced, onBorderWarning: input.setStatus, firstCopies: input.firstCopies, recordIndices: input.recordIndices, keyboardValues: input.keyboardValues, allowScript: input.allowScript, includeSuppressed: input.includeSuppressed, autoRotateOutput: input.autoRotateOutput, language: input.language, signal: controller.signal })
        if (!isFresh()) return
        if (!session.pageCount) {
          input.setStatus(tr('print.preview.noImage'))
          return
        }
        const first = await session.renderPage(0)
        if (!isFresh()) return
        if (session.truncated) input.setStatus(tr('print.preview.truncated'))
        // Preparation is complete. The IPC reply carries the user's choice when the window closes.
        input.setBusy(false)
        operation.cancel()
        const canLazy = typeof window.maxlabel.onPreviewPageRequest === 'function' && typeof window.maxlabel.respondPreviewPage === 'function'
        const pages = canLazy ? [first] : [first, ...(await Promise.all(Array.from({ length: session.pageCount - 1 }, (_, index) => session.renderPage(index + 1))))]
        const unregister = canLazy
          ? window.maxlabel.onPreviewPageRequest((request) => {
            void session.renderPage(request.index).then(
              (dataUrl) => window.maxlabel.respondPreviewPage(request.id, true, dataUrl),
              (error) => window.maxlabel.respondPreviewPage(request.id, false, error instanceof Error ? error.message : String(error))
            )
          })
          : undefined
        try {
          const result = await window.maxlabel.previewOpen({ pages, ...(canLazy ? { pageCount: session.pageCount } : {}), widthMm: session.widthMm, heightMm: session.heightMm, truncated: session.truncated, language: input.language })
          if (controller.signal.aborted) return
          if (result.printRequested) input.onPrintRequested(doc, session.directories)
          if (!result.ok && input.tabsRef.current.find((item) => item.key === tab.key)?.revision === tab.revision) input.setPreviewUrl(first)
        } catch {
          if (!controller.signal.aborted && input.tabsRef.current.find((item) => item.key === tab.key)?.revision === tab.revision) input.setPreviewUrl(first)
        } finally {
          unregister?.()
        }
      } catch (error) {
        if (!operation.isCurrent()) return
        if (error instanceof ScaleResolutionError && (error.canceled || controller.signal.aborted)) {
          input.setStatus(tr('print.status.canceled'))
          return
        }
        const message = error instanceof ScaleResolutionError
          ? scaleErrorMessage(input.language ?? 'zh-CN', error)
          : localizeErrorText(input.language ?? 'zh-CN', error instanceof Error ? error.message : String(error))
        input.setStatus(tr('print.preview.failed', { message }))
      } finally {
        if (operation.isCurrent()) input.setBusy(false)
        operation.cancel()
        if (active.current?.operation === operation) active.current = null
      }
    })()
    void done.catch(() => undefined)
    return Object.assign(operation, { done })
  }, [beginAsyncOperation])

  return { run, cancel }
}
