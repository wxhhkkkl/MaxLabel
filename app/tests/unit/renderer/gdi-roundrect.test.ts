import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { RectObj } from '@shared/domain/objects'
import type { ResolvedPrintScene } from '@shared/print/scene'
import { buildGdiPrintJob, rectOp } from '@/print/gdiJob'
import { prepareDocumentForPrint, printLayoutOf } from '@shared/print/layout'
import { fitBorders } from '@/features/printing/printBorder'
import { buildPrintPlan } from '@shared/print/plan'
import { resolvePrintPlanPageScene, resolvePrintPageScene } from '@shared/print/scene'
import { dataCtx, printerConfig } from '../../helpers/factories'

function rect(overrides: Partial<RectObj> = {}): RectObj {
  return {
    id: 'border',
    type: 'rect',
    x: 0.15,
    y: 0.15,
    w: 59.7,
    h: 39.7,
    rotation: 0,
    fill: '#ffffff',
    fillEnabled: false,
    stroke: '#000000',
    strokeWidth: 0.3,
    shape: 'roundRect',
    cornerRadius: 2,
    ...overrides
  }
}

describe('GDI 圆角矩形（打印标签边框）', () => {
  it('圆角边框走原生描边，不再回退成会盖住内容的位图', () => {
    expect(rectOp(rect())).toMatchObject({
      kind: 'rect',
      xMm: 0.15,
      yMm: 0.15,
      wMm: 59.7,
      hMm: 39.7,
      strokeWidthMm: 0.3,
      filled: false,
      color: '#000000',
      radiusMm: 2
    })
  })

  it('普通矩形不带圆角；椭圆仍交给 ellipseOps 走原生椭圆', () => {
    const plain = rectOp(rect({ shape: 'rect', cornerRadius: 0 }))
    expect(plain).toMatchObject({ kind: 'rect', filled: false })
    expect(plain).not.toHaveProperty('radiusMm')
    expect(rectOp(rect({ shape: 'ellipse' }))).toBeNull()
  })

  it('GDI 作业把打印边框保留为原生 rect 操作，不回退成整页位图', async () => {
    const scene = {
      widthMm: 60,
      heightMm: 40,
      labelIndex: 1,
      copy: 1,
      primitives: [{ kind: 'rect', object: rect(), labelIndex: 1, context: {} }]
    } as unknown as ResolvedPrintScene
    const job = await buildGdiPrintJob([{ scene, copies: 1 }], printerConfig({ printerName: 'BTP-L630(U)1', dpi: 203 }))
    expect(job.pages[0].ops).toEqual([expect.objectContaining({ kind: 'rect', radiusMm: 2, filled: false })])
  })

  it('交给驱动的纸张尺寸用标签尺寸，而不是带纸边的场景宽度', async () => {
    const scene = {
      widthMm: 62,
      heightMm: 40,
      labelIndex: 1,
      copy: 1,
      primitives: [{ kind: 'rect', object: rect(), labelIndex: 1, context: {} }]
    } as unknown as ResolvedPrintScene
    const job = await buildGdiPrintJob(
      [{ scene, copies: 1 }],
      printerConfig({ printerName: 'BTP-L630(U)1', dpi: 203 }),
      { widthMm: 60, heightMm: 40 }
    )
    expect(job).toMatchObject({ widthMm: 60, heightMm: 40 })
  })

  it('Windows 驱动打印不继承内置 TSPL 的 180° 软件旋转', async () => {
    const scene = {
      widthMm: 60,
      heightMm: 40,
      labelIndex: 1,
      copy: 1,
      primitives: [{ kind: 'rect', object: rect(), labelIndex: 1, context: {} }]
    } as unknown as ResolvedPrintScene
    const job = await buildGdiPrintJob([{ scene, copies: 1 }], printerConfig({ printerName: 'BTP-L630(U)1', dpi: 203, rotate180: true }))
    expect(job.rotate180).not.toBe(true)
  })

  it('BTP 60×40 圆角标签加边框后，边框与内容同时留在场景里', () => {
    const doc: LabelDoc = {
      version: 2,
      name: 'BTP',
      widthMm: 60,
      heightMm: 40,
      objects: [{
        id: 'text', type: 'text', x: 5, y: 5, w: 20, h: 5, rotation: 0,
        fontFamily: 'Arial', fontSize: 3, bold: false, align: 'left', color: '#000000',
        source: { kind: 'constant', value: 'BTP' }
      }],
      layout: {
        rows: 1, cols: 1, rowGapMm: 2, colGapMm: 3, shape: 'roundRect',
        pageWidthMm: 62, pageHeightMm: 40, pageLeftMm: 1, pageTopMm: 0, offsetYMm: 2, mediaType: 0
      }
    }
    const prepared = prepareDocumentForPrint(doc, { printBorder: true })
    const scene = resolvePrintPageScene(prepared, dataCtx(), printLayoutOf(prepared, prepared.layout))
    expect(scene.primitives.map((item) => item.object.id)).toEqual(expect.arrayContaining(['text', '__print-border']))
    const border = scene.primitives.find((item) => item.object.id === '__print-border')!
    // 边框跟随左空 1 + 微调 Y 2；外沿内缩 0.5。
    const op = rectOp(border.object as RectObj)
    if (!op || op.kind !== 'rect') throw new Error('expected a native rect op')
    expect(op).toMatchObject({ xMm: 1.625, yMm: 2.625, filled: false, radiusMm: expect.any(Number) })
    expect(op.wMm).toBeCloseTo(58.75)
    expect(op.hMm).toBeCloseTo(38.75)
  })

  it('keeps a single last-page border inside its cell and fits only clipped edges', async () => {
    const layout = { shape: 'rect' as const, rows: 3, cols: 2, rowGapMm: 1, colGapMm: 1, mediaType: 1 as const, pageWidthMm: 210, pageHeightMm: 297 }
    const doc = prepareDocumentForPrint({ version: 3, name: 'A4', widthMm: 60, heightMm: 40, objects: [], layout }, { printBorder: true })
    const plan = buildPrintPlan({ test: false, requestedCount: 7, recordStart: 0, cellsPerPage: 6, defaultCopies: 1 })
    const scene = resolvePrintPlanPageScene(doc, dataCtx(), layout, plan.pages[1])
    const area = { x: 3, y: 2, w: 204, h: 293 }
    const warnings: string[] = []
    expect(fitBorders(scene, area, {}, 254, m => warnings.push(m)).primitives[0].object.x).toBeCloseTo(0.625)
    expect(warnings).toHaveLength(1)
    const fitted = fitBorders(scene, area, { fitPrintable: true }, 254)
    const job = await buildGdiPrintJob([{ scene: fitted, copies: 1 }], printerConfig({ printerName: 'A4' }), { widthMm: 210, heightMm: 297 })
    expect(job.pages[0].ops).toHaveLength(1)
    expect(job.pages[0].ops[0]).toMatchObject({ kind: 'rect', xMm: 3.625, yMm: 2.625, wMm: 55.75, hMm: 36.75 })
    expect(job.pages[0].ops[0]).not.toHaveProperty('printBorder')
  })

  it('GDI 保留单联边框坐标和微调，不重画整页', async () => {
    const doc: LabelDoc = {
      version: 2,
      name: 'BTP',
      widthMm: 60,
      heightMm: 40,
      objects: [{
        id: 'text', type: 'text', x: 5, y: 5, w: 20, h: 5, rotation: 0,
        fontFamily: 'Arial', fontSize: 3, bold: false, align: 'left', color: '#000000',
        source: { kind: 'constant', value: 'BTP' }
      }],
      layout: {
        rows: 1, cols: 1, rowGapMm: 2, colGapMm: 3, shape: 'roundRect',
        pageWidthMm: 62, pageHeightMm: 40, pageLeftMm: 1, offsetYMm: 1.8, mediaType: 0
      }
    }
    const prepared = prepareDocumentForPrint(doc, { printBorder: true })
    const scene = resolvePrintPageScene(prepared, dataCtx(), printLayoutOf(prepared, prepared.layout))
    const job = await buildGdiPrintJob([{ scene, copies: 1 }], printerConfig({ printerName: 'BTP-L630(U)1', dpi: 203 }), { widthMm: 60, heightMm: 40 })
    expect(job.pages[0].ops.find((item) => item.kind === 'rect')).toMatchObject({
      kind: 'rect', xMm: 1.625, yMm: 2.425, wMm: 58.75, radiusMm: expect.any(Number)
    })
  })
})
