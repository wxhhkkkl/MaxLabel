import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { GdiTextOp } from '@shared/print/gdiPrint'
import { prepareDocumentForPrint } from '@shared/print/layout'
import { resolvePrintPageScene } from '@shared/print/scene'
import { buildGdiPrintJob } from '@/print/gdiJob'
import { dataCtx, printerConfig } from '../../helpers/factories'

function textDoc(rotation = 0): LabelDoc {
  return {
    version: 2,
    name: 'rotation',
    widthMm: 60,
    heightMm: 40,
    objects: [{
      id: 'text', type: 'text', x: 6, y: 5, w: 30, h: 6, rotation,
      fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000',
      source: { kind: 'constant', value: 'AB' }
    }]
  }
}

async function textOpOf(doc: LabelDoc): Promise<GdiTextOp> {
  const prepared = prepareDocumentForPrint(doc, { rotate180: true })
  const scene = resolvePrintPageScene(prepared, dataCtx())
  const job = await buildGdiPrintJob(
    [{ scene, copies: 1 }],
    printerConfig({ printerName: 'Test', dpi: 203 }),
    { widthMm: 60, heightMm: 40 }
  )
  const op = job.pages[0].ops[0]
  if (!op || op.kind !== 'text') throw new Error('expected a native GDI text op')
  return op
}

describe('原生 GDI 文本旋转锚点', () => {
  it('旋转180度输出时文字锚点绕模型框中心旋转，而不是停在原左上角', async () => {
    const op = await textOpOf(textDoc())
    // 旋转后模型框 (24,29)-(54,35)，中心 (39,32)；左上角锚点绕中心转 180° → (54,35)。
    expect(op.rotation).toBe(180)
    expect(op.xMm).toBeCloseTo(54)
    expect(op.yMm).toBeCloseTo(35)
    expect(op.wMm).toBeCloseTo(30)
    expect(op.hMm).toBeCloseTo(6)
  })

  it('对象自身旋转 90° 时锚点同样绕模型框中心旋转', async () => {
    const doc: LabelDoc = {
      ...textDoc(90),
      objects: [{ ...textDoc(90).objects[0], x: 10, y: 20, w: 40, h: 5 }]
    }
    const prepared = prepareDocumentForPrint(doc, {})
    const scene = resolvePrintPageScene(prepared, dataCtx())
    const job = await buildGdiPrintJob(
      [{ scene, copies: 1 }],
      printerConfig({ printerName: 'Test', dpi: 203 }),
      { widthMm: 60, heightMm: 40 }
    )
    const op = job.pages[0].ops[0]
    if (!op || op.kind !== 'text') throw new Error('expected a native GDI text op')
    // 中心 (30,22.5)；左上角 (10,20) 顺时针转 90° → (32.5,2.5)。
    expect(op.rotation).toBe(90)
    expect(op.xMm).toBeCloseTo(32.5)
    expect(op.yMm).toBeCloseTo(2.5)
  })
})
