import { describe, expect, it } from 'vitest'
import { isPdfBuffer, MAX_PDF_BYTES } from '@shared/domain/pdf'

describe('PDF 文件识别', () => {
  it('accepts a %PDF- header', () => {
    expect(isPdfBuffer(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]))).toBe(true)
  })

  it('rejects empty, short and non-PDF content', () => {
    expect(isPdfBuffer(new Uint8Array())).toBe(false)
    expect(isPdfBuffer(new Uint8Array([0x25, 0x50]))).toBe(false)
    expect(isPdfBuffer(new TextEncoder().encode('<html>not a pdf</html>'))).toBe(false)
  })

  it('has a bounded size that still allows large print PDFs', () => {
    expect(MAX_PDF_BYTES).toBeGreaterThanOrEqual(32 * 1024 * 1024)
  })
})
