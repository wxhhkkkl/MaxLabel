// ---------- Windows 原生 GDI 打印 ----------
//
// 不走 Chromium 的 HTML/SVG 打印页，而是把渲染层拆好的绘图操作交给
// System.Drawing.Printing（GDI/GDI+）直接画到打印机 DC。
// 文本用 GDI+ 单色 grid-fit 渲染，线框/圆原生绘制，条码/图片/表格用 1-bit 位图绘制。

import { runWindowsPrint } from './windowsPrintWorker'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import type { GdiPrintJob, GdiPrintResult } from '../../shared/print/gdiPrint'

const MAX_PAGES = 500
const MAX_OPS = 20_000

function validate(job: GdiPrintJob): string | undefined {
  if (!job || typeof job !== 'object') return 'GDI 打印任务无效'
  if (typeof job.printerName !== 'string' || !job.printerName.trim()) return '未指定打印机'
  if (!(job.widthMm > 0) || !(job.heightMm > 0) || job.widthMm > 1000 || job.heightMm > 1000) return '页面尺寸无效'
  if (!Array.isArray(job.pages) || !job.pages.length || job.pages.length > MAX_PAGES) return '页面数量无效'
  let ops = 0
  for (const page of job.pages) {
    if (!page || !Array.isArray(page.ops)) return '页面内容无效'
    ops += page.ops.length
    if (ops > MAX_OPS) return '绘图操作过多'
  }
  return undefined
}

export async function printGdiJob(job: GdiPrintJob): Promise<GdiPrintResult> {
  if (process.platform !== 'win32') return { ok: false, message: '原生 GDI 打印仅支持 Windows' }
  const invalid = validate(job)
  if (invalid) return { ok: false, message: invalid }
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-gdi-'))
  try {
    const jobPath = join(dir, 'job.json')
    await writeFile(jobPath, JSON.stringify(job), 'utf8')
    const line = await runWindowsPrint('gdi', jobPath)
    if (line.startsWith('OK:')) return { ok: true, printedPages: Number(line.slice(3)) || job.pages.length }
    return { ok: false, message: line.slice(0, 500) || 'GDI 打印没有返回结果' }
  } catch (error) {
    const failure = error as { message?: string; stderr?: string | Buffer; stdout?: string | Buffer }
    const stderr = String(failure.stderr ?? '').trim()
    const stdout = String(failure.stdout ?? '').trim()
    const detail = stderr || stdout || failure.message || String(error)
    return { ok: false, message: detail.slice(0, 1500) }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
