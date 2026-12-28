import { describe, expect, it, vi } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import { prepareDocumentForPrint } from '@shared/print/layout'
import { resolvePrintPageScene } from '@shared/print/scene'
import { buildGdiPrintJob } from '@/print/gdiJob'
import { dataCtx, printerConfig } from '../../helpers/factories'

vi.mock('@/print/bitmapSource', () => ({
  objectToMonoBitmap: async (primitive: { object: { fillEnabled?: boolean } }) => ({
    width: 1, height: 1, bytesPerRow: 1, bytes: new Uint8Array([0]),
    ...(primitive.object.fillEnabled === true ? { opaque: true } : {})
  }),
  objectToColorPng: async () => null
}))

describe('原生 GDI 位图透明度', () => {
  it('透明图形不标记 opaque（白色背景不覆盖下层文字），实心图形标记 opaque', async () => {
    const doc: LabelDoc = {
      version: 2,
      name: 'opacity',
      widthMm: 60,
      heightMm: 40,
      objects: [
        { id: 'outline', type: 'rect', x: 10, y: 10, w: 20, h: 10, rotation: 30, fill: 'transparent', stroke: '#000000', strokeWidth: 0.3 },
        { id: 'solid', type: 'rect', x: 10, y: 25, w: 20, h: 10, rotation: 30, fill: '#000000', fillEnabled: true, stroke: '#000000', strokeWidth: 0.3 }
      ]
    }
    const prepared = prepareDocumentForPrint(doc, {})
    const scene = resolvePrintPageScene(prepared, dataCtx())
    const job = await buildGdiPrintJob([{ scene, copies: 1 }], printerConfig({ printerName: 'Test', dpi: 203 }), { widthMm: 60, heightMm: 40 })
    const images = job.pages[0].ops.filter((op) => op.kind === 'image')
    expect(images).toHaveLength(2)
    expect(images[0].opaque).toBeUndefined()
    expect(images[1].opaque).toBe(true)
  })
})
