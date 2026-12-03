import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import { printerCapabilities, primitiveNeedsRasterization, textNeedsBitmap } from '@shared/print/capabilities'
import { resolvePrintScene } from '@shared/print/scene'
import type { BarcodeObj, TextObj } from '@shared/domain/objects'
import { dataCtx, printerConfig, sampleDoc } from '../../../helpers/factories'

const printer = printerConfig({ driver: 'bpla', dpi: 203, port: { type: 'file', encoding: 'utf8' } })

function textDoc(overrides: Partial<TextObj> = {}): LabelDoc {
  return sampleDoc({
    objects: [{
      id: 't', type: 'text', x: 1, y: 1, w: 30, h: 5, rotation: 0,
      fontFamily: 'Arial', fontSize: 5, bold: false, align: 'left', color: '#000',
      printerFont: '2', source: { kind: 'constant', value: 'ABC123' }, ...overrides
    }]
  })
}

describe('BPLA capabilities', () => {
  it('reports BPLA native barcode and shape support', () => {
    const capabilities = printerCapabilities(printer)
    expect(capabilities.driver).toBe('bpla')
    expect(capabilities.nativeBarcodes.has('code128')).toBe(true)
    expect(capabilities.nativeBarcodes.has('qrcode')).toBe(true)
    expect(capabilities.supportsBitmap).toBe(true)
    // V1.9 手册明确椭圆记录不支持。
    expect(capabilities.supportsEllipse).toBe(false)
    expect(capabilities.supportsRotation).toBe(true)
    expect(capabilities.maxCopies).toBe(9999)
  })

  it('keeps simple native text native and rasterises Chinese/browser fonts', () => {
    const native = resolvePrintScene(textDoc(), dataCtx()).primitives.find((primitive) => primitive.kind === 'text')!
    expect(textNeedsBitmap(native.object as TextObj, (native as { value: string }).value, printer)).toBe(false)
    expect(primitiveNeedsRasterization(native, printer)).toBe(false)

    const chinese = resolvePrintScene(textDoc({ source: { kind: 'constant', value: '中文' } }), dataCtx()).primitives[0] as { object: TextObj; value: string }
    expect(textNeedsBitmap(chinese.object, chinese.value, printer)).toBe(true)

    const browserFont = resolvePrintScene(textDoc({ printerFont: undefined }), dataCtx()).primitives[0] as { object: TextObj; value: string }
    expect(textNeedsBitmap(browserFont.object, browserFont.value, printer)).toBe(true)
  })

  it('uses native barcodes only when eligible', () => {
    const scene = resolvePrintScene(sampleDoc(), dataCtx())
    const bar = scene.primitives.find((primitive) => primitive.kind === 'barcode')!
    // sampleDoc 的 Code128 是 SN-1001，原生可用
    expect(primitiveNeedsRasterization(bar, printer)).toBe(false)

    const stretched = resolvePrintScene(sampleDoc({
      objects: [{ ...(bar.object as BarcodeObj), barcodeStretch: true }]
    }), dataCtx()).primitives[0]
    expect(primitiveNeedsRasterization(stretched, printer)).toBe(true)
  })

  it('marks table and rounded rect as bitmap', () => {
    const rounded = resolvePrintScene(sampleDoc({
      objects: [{
        id: 'r', type: 'rect', x: 1, y: 1, w: 20, h: 10, rotation: 0,
        fill: '#fff', stroke: '#000', strokeWidth: 0.3, cornerRadius: 2
      }]
    }), dataCtx()).primitives[0]
    expect(primitiveNeedsRasterization(rounded, printer)).toBe(true)
  })

  it('rasterises ellipses because the V1.9 firmware does not support the record', () => {
    const ellipse = resolvePrintScene(sampleDoc({
      objects: [{
        id: 'e', type: 'ellipse', x: 1, y: 1, w: 20, h: 10, rotation: 0,
        fill: '#fff', stroke: '#000', strokeWidth: 0.3
      }]
    }), dataCtx()).primitives[0]
    expect(primitiveNeedsRasterization(ellipse, printer)).toBe(true)
  })
})
