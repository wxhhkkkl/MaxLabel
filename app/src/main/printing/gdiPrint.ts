import type { GdiPrintJob, GdiPrintResult } from '../../shared/print/gdiPrint'
import { encodeGdi } from './printPacket'
import { runWindowsPrint } from './windowsPrintWorker'

export async function printGdiJob(job: GdiPrintJob, signal?: AbortSignal): Promise<GdiPrintResult> {
  if (process.platform !== 'win32') return { ok: false, status: 'failed', message: '原生 GDI 打印仅支持 Windows' }
  let packet: Buffer
  try {
    packet = encodeGdi(job)
  } catch (error) {
    return { ok: false, status: 'failed', message: String(error) }
  }
  const result = await runWindowsPrint('gdi', packet, job.pages.length, signal)
  return result.ok ? { ...result, printedPages: job.pages.length } : { ...result, retryWithChromium: result.status === 'failed' }
}
