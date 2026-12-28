import type { DriverPrintPage } from '../../../../shared/ipcContract'
import type { GdiPrintJob } from '../../../../shared/print/gdiPrint'
import type { PrintPlanPage } from '../../../../shared/print/plan'
import { MAX_GDI_OPS_PER_JOB } from '../../../../shared/print/limits'
import type { GdiScenePage } from '../../print/gdiJob'

export type DriverSheet = GdiScenePage & { plan: PrintPlanPage }
export type DriverBatch = { sheets: DriverSheet[] } & (
  | { kind: 'native'; job: GdiPrintJob }
  | { kind: 'chromium'; pages: DriverPrintPage[] }
)

const BATCH_BYTES = 32 * 1024 * 1024
const BATCH_SHEETS = 100

/** Bound the live payload, keeping only the current batch and one lookahead sheet.
 * A single large sheet can exceed the target, subject to the transport's hard limits.
 */
export async function streamDriverBatches(input: {
  sheets: Iterable<DriverSheet> | AsyncIterable<DriverSheet>
  native: boolean
  buildNative: (sheet: DriverSheet) => Promise<GdiPrintJob>
  render: (sheet: DriverSheet) => Promise<DriverPrintPage>
  send: (batch: DriverBatch) => Promise<'ok' | 'stop' | 'fallback'>
  checkActive: () => void
}): Promise<boolean> {
  let native = input.native
  let batch: DriverBatch | undefined
  let bytes = 0
  let ops = 0

  async function flush(): Promise<boolean> {
    if (!batch) return true
    input.checkActive()
    const current = batch
    batch = undefined
    bytes = ops = 0
    const result = await input.send(current)
    if (result !== 'fallback' || current.kind !== 'native') return result === 'ok'
    // Only a confirmed pre-submission failure permits replay. Reuse resolved
    // scenes so scripts and serial numbers are evaluated just once.
    native = false
    current.job.pages = []
    for (const sheet of current.sheets) if (!await appendChromium(sheet)) return false
    return flush()
  }

  async function appendChromium(sheet: DriverSheet): Promise<boolean> {
    input.checkActive()
    const page = await input.render(sheet)
    const size = new TextEncoder().encode(page.svg ?? page.dataUrl ?? '').byteLength * sheet.copies
    if (bytes + size > BATCH_BYTES && !await flush()) return false
    batch ??= { kind: 'chromium', sheets: [], pages: [] }
    if (batch.kind !== 'chromium') throw new Error('Invalid driver batch')
    batch.pages.push(page)
    batch.sheets.push(sheet)
    bytes += size
    return true
  }

  for await (const sheet of input.sheets) {
    input.checkActive()
    if (native) {
      const job = await input.buildNative(sheet)
      let size = 0
      let count = 0
      for (const page of job.pages) {
        count += page.ops.length
        for (const op of page.ops) {
          // Include base64 IPC cost without serializing the entire bitmap again.
          size += op.kind === 'image' ? op.dataUrl.length + (op.colorDataUrl?.length ?? 0) + 128 : JSON.stringify(op).length * 3
        }
      }
      if ((bytes + size > BATCH_BYTES || ops + count > MAX_GDI_OPS_PER_JOB) && !await flush()) return false
      if (native) {
        if (!batch) batch = { kind: 'native', sheets: [], job }
        else if (batch.kind === 'native') batch.job.pages.push(...job.pages)
        batch.sheets.push(sheet)
        bytes += size
        ops += count
      }
    }
    if (!native && !await appendChromium(sheet)) return false
    if ((bytes >= BATCH_BYTES || (batch?.sheets.length ?? 0) >= BATCH_SHEETS) && !await flush()) return false
  }
  return flush()
}
