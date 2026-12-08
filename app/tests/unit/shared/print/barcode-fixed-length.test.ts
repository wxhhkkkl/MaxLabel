import { describe, expect, it } from 'vitest'
import { resolvePrintScene } from '@shared/print/scene'
import { dataCtx, sampleDoc } from '../../../helpers/factories'

function sceneWithBarcode(symbology: string, value: string) {
  const doc = sampleDoc({
    objects: [{
      id: 'bar', type: 'barcode', x: 8, y: 13, w: 44, h: 14, rotation: 0,
      symbology, showText: true, source: { kind: 'constant', value }
    }] as never
  })
  return resolvePrintScene(doc, dataCtx())
}

describe('fixed-length barcode normalization in the print scene', () => {
  it('pads short numeric data with leading zeroes', () => {
    const scene = sceneWithBarcode('ean13', '123')
    const barcode = scene.primitives.find((primitive) => primitive.kind === 'barcode')
    expect(barcode?.value).toBe('000000000123')
  })

  it('keeps the front data and recomputes the check digit when the data is too long', () => {
    const scene = sceneWithBarcode('ean13', '69012345678901234')
    const barcode = scene.primitives.find((primitive) => primitive.kind === 'barcode')
    expect(barcode?.value).toBe('6901234567892')
  })

  it('leaves variable-length symbologies unchanged', () => {
    const scene = sceneWithBarcode('code128', '123')
    const barcode = scene.primitives.find((primitive) => primitive.kind === 'barcode')
    expect(barcode?.value).toBe('123')
  })
})
