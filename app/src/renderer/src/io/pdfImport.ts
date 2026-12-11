import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.js?url'

GlobalWorkerOptions.workerSrc = workerSrc

/** PDF 页面光栅化上限，避免超大页面把渲染进程内存打满。 */
export const PDF_MAX_CANVAS_SIDE = 8192
export const PDF_MAX_CANVAS_PIXELS = 32_000_000
const PDF_POINTS_PER_INCH = 72

export type PdfDocument = PDFDocumentProxy

export interface RenderedPdfPage {
  dataUrl: string
  /** PDF 页面的物理尺寸（mm），与渲染分辨率无关。 */
  widthMm: number
  heightMm: number
  widthPx: number
  heightPx: number
  /** 实际采用的渲染 DPI（超大页面会按画布上限降低）。 */
  dpi: number
}

export interface LoadedPdfDocument {
  doc: PdfDocument
  /** 释放 Worker 与页面缓存；弹窗关闭时调用。 */
  destroy: () => Promise<void>
}

export async function loadPdfDocument(data: Uint8Array): Promise<LoadedPdfDocument> {
  // pdf.js 会把 data.buffer **转移**给 Worker（原 buffer 随即 detached）。
  // React StrictMode 会重复执行 effect，第二次再用同一个 Uint8Array 就会报
  // “An ArrayBuffer is detached and could not be cloned”。每次加载复制一份，
  // 调用方持有的原始字节始终可用。
  const bytes = new Uint8Array(data)
  const task = getDocument({
    data: bytes,
    // Electron 22（Chromium 108）自带的 pdf.js 3.x 需要显式关闭 eval。
    isEvalSupported: false,
    useWorkerFetch: false,
    useSystemFonts: true
  })
  const doc = await task.promise
  return { doc, destroy: async () => { await task.destroy() } }
}

/** 把指定页渲染成 PNG dataURL；页面按 72dpi 的 PDF 点换算实际毫米尺寸。 */
export async function renderPdfPage(
  doc: PdfDocument,
  pageNumber: number,
  dpi = 300
): Promise<RenderedPdfPage> {
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) {
    throw new Error('PDF 页码超出范围')
  }
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  if (!(base.width > 0) || !(base.height > 0)) throw new Error('PDF 页面尺寸无效')
  let scale = Math.max(0.1, Number(dpi) || 300) / PDF_POINTS_PER_INCH
  scale = Math.min(scale, PDF_MAX_CANVAS_SIDE / base.width, PDF_MAX_CANVAS_SIDE / base.height)
  if (base.width * scale * base.height * scale > PDF_MAX_CANVAS_PIXELS) {
    scale = Math.sqrt(PDF_MAX_CANVAS_PIXELS / (base.width * base.height))
  }
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(viewport.width))
  canvas.height = Math.max(1, Math.ceil(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 PDF 渲染画布')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: context, viewport }).promise
  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthMm: base.width * 25.4 / PDF_POINTS_PER_INCH,
    heightMm: base.height * 25.4 / PDF_POINTS_PER_INCH,
    widthPx: canvas.width,
    heightPx: canvas.height,
    dpi: Math.round(scale * PDF_POINTS_PER_INCH)
  }
}
