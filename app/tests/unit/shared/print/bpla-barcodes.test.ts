import { describe, expect, it } from 'vitest'
import type { BarcodeObj } from '@shared/domain/objects'
import {
  BPLA_BARCODE_CODES,
  BPLA_NATIVE_BARCODES,
  bplaBarcodeCode,
  bplaBarcodePayload,
  bplaDataMatrixPayload,
  bplaNativeBarcodeEligible,
  bplaPdf417Payload,
  bplaQrPayload
} from '@shared/print/bplaBarcodes'

function bar(overrides: Partial<BarcodeObj> = {}): BarcodeObj {
  return {
    id: 'b',
    type: 'barcode',
    x: 1,
    y: 1,
    w: 40,
    h: 10,
    rotation: 0,
    symbology: 'code128',
    showText: false,
    source: { kind: 'constant', value: '12345678' },
    ...overrides
  }
}

describe('BPLA barcode code map', () => {
  it('maps every app symbology to the manual A–T/a–z codes', () => {
    expect(BPLA_BARCODE_CODES.code128).toBe('E')
    expect(BPLA_BARCODE_CODES.code39).toBe('A')
    expect(BPLA_BARCODE_CODES.code93).toBe('O')
    expect(BPLA_BARCODE_CODES.ean13).toBe('F')
    expect(BPLA_BARCODE_CODES.ean8).toBe('G')
    expect(BPLA_BARCODE_CODES.upca).toBe('B')
    expect(BPLA_BARCODE_CODES.upce).toBe('C')
    expect(BPLA_BARCODE_CODES.interleaved2of5).toBe('D')
    expect(BPLA_BARCODE_CODES.itf14).toBe('L')
    expect(BPLA_BARCODE_CODES.codabar).toBe('I')
    expect(BPLA_BARCODE_CODES.qrcode).toBe('v')
    // V1.9 手册没有 Data Matrix 记录，必须走位图兜底。
    expect(BPLA_BARCODE_CODES.datamatrix).toBeUndefined()
    expect(BPLA_BARCODE_CODES.pdf417).toBe('z')
    expect([...BPLA_NATIVE_BARCODES].sort()).toEqual(Object.keys(BPLA_BARCODE_CODES).sort())
  })

  it('selects uppercase for HRI and lowercase for no HRI', () => {
    expect(bplaBarcodeCode('code128', true)).toBe('E')
    expect(bplaBarcodeCode('code128', false)).toBe('e')
    expect(bplaBarcodeCode('qrcode', true)).toBe('v')
    expect(bplaBarcodeCode('qrcode', false)).toBe('v')
    expect(bplaBarcodeCode('unknown', true)).toBeUndefined()
  })
})

describe('BPLA barcode payload rules', () => {
  it('accepts 1D data that matches the symbology charset', () => {
    expect(bplaBarcodePayload(bar(), '12345678')).toMatchObject({ code: 'e', data: '12345678' })
    expect(bplaBarcodePayload(bar({ symbology: 'code39' }), 'ABC-123')).toMatchObject({ code: 'a', data: 'ABC-123' })
    expect(bplaBarcodePayload(bar({ symbology: 'ean13' }), '123456789012')).toMatchObject({ code: 'f' })
    expect(bplaBarcodePayload(bar({ symbology: 'ean8' }), '1234567')).toMatchObject({ code: 'g' })
    expect(bplaBarcodePayload(bar({ symbology: 'upca' }), '12345678901')).toMatchObject({ code: 'b' })
    expect(bplaBarcodePayload(bar({ symbology: 'upce' }), '123456')).toMatchObject({ code: 'c' })
    expect(bplaBarcodePayload(bar({ symbology: 'itf14' }), '1234567890123')).toMatchObject({ code: 'l' })
    expect(bplaBarcodePayload(bar({ symbology: 'interleaved2of5' }), '123456')).toMatchObject({ code: 'd' })
    expect(bplaBarcodePayload(bar({ symbology: 'codabar' }), '1234-56')).toMatchObject({ code: 'i' })
  })

  it('rejects invalid charset, length and special Code128 escapes', () => {
    expect(bplaBarcodePayload(bar({ symbology: 'ean13' }), '12345')).toBeUndefined()
    expect(bplaBarcodePayload(bar({ symbology: 'code39' }), 'abc*def')).toBeUndefined()
    expect(bplaBarcodePayload(bar({ symbology: 'code39' }), 'abc-123')).toBeUndefined()
    expect(bplaBarcodePayload(bar({ symbology: 'code93' }), 'abc-123')).toBeUndefined()
    expect(bplaBarcodePayload(bar({ symbology: 'interleaved2of5' }), '12A4')).toBeUndefined()
    expect(bplaBarcodePayload(bar(), 'A&B')).toBeUndefined()
    expect(bplaBarcodePayload(bar(), '中文')).toBeUndefined()
  })

  it('builds the QR prefix: width2 + type + language + length4', () => {
    expect(bplaQrPayload('ABC', { xSizeMm: 0.5 }, 203)).toBe('04200003ABC')
    // 0.25mm @203dpi ≈ 2 dots
    expect(bplaQrPayload('12345678', { xSizeMm: 0.25 }, 203)).toBe('0220000812345678')
  })

  it('builds the Data Matrix prefix: width2 + inverse + shape + reserved + length4', () => {
    expect(bplaDataMatrixPayload('DM-1', { xSizeMm: 0.5 }, 203)).toBe('041000004DM-1')
  })

  it('builds the PDF417 prefix: F/T + level + aspect + rows + cols', () => {
    expect(bplaPdf417Payload('PDF417-DATA', { eclevel: '3' })).toMatch(/^F3\d{6}PDF417-DATA$/)
    expect(bplaPdf417Payload('PDF417-DATA', { eclevel: '3', truncated: true } as never)).toMatch(/^T3/)
  })
})

describe('BPLA native barcode eligibility', () => {
  it('accepts mapped right-angle barcodes with supported options', () => {
    expect(bplaNativeBarcodeEligible(bar(), '12345678')).toBe(true)
    expect(bplaNativeBarcodeEligible(bar({ rotation: 90 }), '12345678')).toBe(true)
    expect(bplaNativeBarcodeEligible(bar({ barcodeOptions: { xSizeMm: 0.25, w2n: 3 } }), '12345678')).toBe(true)
  })

  it('rejects unsupported geometry, options and content', () => {
    expect(bplaNativeBarcodeEligible(bar({ rotation: 45 }), '12345678')).toBe(false)
    expect(bplaNativeBarcodeEligible(bar({ flipX: true }), '12345678')).toBe(false)
    expect(bplaNativeBarcodeEligible(bar({ flipY: true }), '12345678')).toBe(false)
    expect(bplaNativeBarcodeEligible(bar({ barcodeStretch: true }), '12345678')).toBe(false)
    expect(bplaNativeBarcodeEligible(bar({ barcodeOptions: { code39Check: 'check' } as never }), '12345678')).toBe(false)
    expect(bplaNativeBarcodeEligible(bar({ barcodeOptions: { xSizeFixed: true } }), '12345678')).toBe(false)
    expect(bplaNativeBarcodeEligible(bar({ symbology: 'datamatrix' }), 'DM-1')).toBe(false)
  })
})
