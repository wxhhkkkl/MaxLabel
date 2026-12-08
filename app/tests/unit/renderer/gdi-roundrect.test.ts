import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { RectObj } from '@shared/domain/objects'
import type { ResolvedPrintScene } from '@shared/print/scene'
import { buildGdiPrintJob, rectOp } from '@/print/gdiJob'
import { prepareDocumentForPrint, printLayoutOf } from '@shared/print/layout'
import { resolvePrintPageScene } from '@shared/print/scene'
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
    // 边框跟随左空 1 + 微调 Y 2；四边只内缩 0.2。
    const op = rectOp(border.object as RectObj)
    if (!op || op.kind !== 'rect') throw new Error('expected a native rect op')
    expect(op).toMatchObject({ xMm: 1.2, yMm: 2.2, filled: false, radiusMm: expect.any(Number) })
    expect(op.wMm).toBeCloseTo(59.6)
    expect(op.hMm).toBeCloseTo(39.6)
  })

  it('GDI 作业把单联打印边框标记为按可打印区域重新定位', async () => {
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
    expect(job.pages[0].ops.find((item) => item.kind === 'rect' && item.printBorder)).toMatchObject({
      kind: 'rect', printBorder: true, insetMm: 0.2, radiusMm: expect.any(Number)
    })
  })
})
