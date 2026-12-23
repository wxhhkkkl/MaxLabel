import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { GdiTextOp } from '@shared/print/gdiPrint'
import { prepareDocumentForPrint } from '@shared/print/layout'
import { resolvePrintPageScene } from '@shared/print/scene'
import { buildGdiPrintJob, imageBleedCell } from '@/print/gdiJob'
import { dataCtx, printerConfig } from '../../helpers/factories'

function docWith(text: Partial<LabelDoc['objects'][number] extends never ? never : { charSpacing?: number }> = {}): LabelDoc {
  return {
    version: 2,
    name: 'spacing',
    widthMm: 80,
    heightMm: 40,
    objects: [{
      id: 'text', type: 'text', x: 5, y: 5, w: 60, h: 12, rotation: 0,
      fontFamily: 'Arial', fontSize: 4, bold: false, align: 'center', color: '#000000',
      textType: 'single',
      source: { kind: 'constant', value: '1 2 3' },
      ...text
    }]
  }
}

async function textOpOf(doc: LabelDoc): Promise<GdiTextOp> {
  const prepared = prepareDocumentForPrint(doc, {})
  const scene = resolvePrintPageScene(prepared, dataCtx())
  const job = await buildGdiPrintJob(
    [{ scene, copies: 1 }],
    printerConfig({ printerName: 'Test', dpi: 203 }),
    { widthMm: 80, heightMm: 40 }
  )
  const op = job.pages[0].ops[0]
  if (!op || op.kind !== 'text') throw new Error('expected a native GDI text op')
  return op
}

describe('原生 GDI 文本字间距', () => {
  it('limits image bleed to the sheet edge and half of each gutter', () => {
    const cell = { x: 10, y: 25, widthMm: 190, heightMm: 100 }
    const scene = { widthMm: 210, heightMm: 297, labelCells: [cell, { ...cell, y: 170 }], primitives: [], labelIndex: 1, copy: 1 }
    expect(imageBleedCell(cell, scene)).toEqual({ x: 0, y: 0, widthMm: 210, heightMm: 147.5 })
    expect(imageBleedCell(scene.labelCells[1], scene).y).toBe(147.5)
    expect(imageBleedCell(cell, { ...scene, labelCells: [cell, { ...cell, y: 125 }] }).heightMm).toBe(125)
  })

  it('单行文本把 charSpacing（毫米）传给 GDI 文本操作', async () => {
    const op = await textOpOf(docWith({ charSpacing: 1.5 }))
    expect(op.charSpacingMm).toBeCloseTo(1.5)
    expect(op.wrap).toBe(false)
  })

  it('未设置字间距时不输出多余字段', async () => {
    const op = await textOpOf(docWith())
    expect(op.charSpacingMm).toBeUndefined()
  })
})
