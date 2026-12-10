import { describe, expect, it, vi } from 'vitest'

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: vi.fn(({ data }: { data: Uint8Array }) => {
    // 模拟 pdf.js 把 buffer 转移给 Worker：转移后调用方手里的 buffer 会 detached。
    structuredClone(data.buffer, { transfer: [data.buffer] })
    return { promise: Promise.resolve({ numPages: 1 }), destroy: async () => undefined }
  })
}))
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'pdf.worker.mjs' }))

import { loadPdfDocument } from '@/io/pdfImport'

describe('PDF 字节交给 Worker 时不转移调用方的 buffer', () => {
  it('can load the same bytes twice (React StrictMode double effect)', async () => {
    const source = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])
    const original = source.buffer
    await loadPdfDocument(source)
    await loadPdfDocument(source)
    expect(source.buffer).toBe(original)
    expect(source.byteLength).toBe(6)
    expect(Array.from(source)).toEqual([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])
  })
})
