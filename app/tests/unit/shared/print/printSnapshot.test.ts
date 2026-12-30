import { describe, expect, it } from 'vitest'
import {
  buildPrintSnapshotPage,
  createPrintSnapshotPackage,
  snapshotTemplateDoc
} from '@shared/print/printSnapshot'
import type { LabelDoc, LabelObject } from '@shared/domain'
import type { ResolvedPrintScene } from '@shared/print/scene'
import type { PrintPlanPage } from '@shared/print/plan'

const baseDoc: LabelDoc = {
  version: 3,
  name: '打印模板',
  widthMm: 60,
  heightMm: 40,
  thumb: 'data:image/png;base64,thumb',
  objects: [
    { id: 'text-1', type: 'text', x: 2, y: 3, w: 30, h: 5, rotation: 0, fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000000', source: { kind: 'constant', value: '模板值' } } as unknown as LabelObject,
    { id: 'bar-1', type: 'barcode', x: 2, y: 10, w: 30, h: 12, rotation: 0, symbology: 'code128', source: { kind: 'constant', value: '123' } } as unknown as LabelObject,
    { id: 'img-1', type: 'image', x: 35, y: 10, w: 15, h: 15, rotation: 0, src: '' } as unknown as LabelObject
  ],
  datasets: {
    demo: {
      name: 'demo',
      columns: ['名称', '编号'],
      rows: [['甲', '1']],
      recordsPerLabel: 1,
      sourcePath: 'C:/secret/demo.csv'
    }
  },
  connections: { db: { driver: 'mysql', host: 'h', password: 'secret', name: 'db' } as never }
} as unknown as LabelDoc

function scene(): ResolvedPrintScene {
  const ctx = {
    labelIndex: 3,
    logicalLabelIndex: 1,
    recordIndex: 0,
    recordLabelIndex: 0,
    copy: 1,
    count: 2,
    totalLabels: 2,
    title: '打印模板',
    printerName: 'Test Printer',
    activeDataset: 'demo',
    datasets: { demo: { name: 'demo', columns: ['名称', '编号'], rows: [['甲', '1']], recordsPerLabel: 1 } },
    sharedVars: { sn: 'SN-001' },
    scriptVars: { x: 'Y' },
    keyboardValues: { 批次: 'B1' },
    recordRow: ['甲', '1'],
    now: 1_700_000_000_000
  } as never
  return {
    widthMm: 100,
    heightMm: 80,
    labelIndex: 3,
    copy: 1,
    labelShape: 'rect',
    labelCells: [
      { x: 0, y: 0, widthMm: 60, heightMm: 40 },
      { x: 0, y: 40, widthMm: 60, heightMm: 40 }
    ],
    primitives: [
      { kind: 'text', object: { ...baseDoc.objects[0], x: 2, y: 43 }, value: '实际文字', labelIndex: 3, context: ctx } as never,
      { kind: 'barcode', object: { ...baseDoc.objects[1], x: 2, y: 50 }, value: '123456', labelIndex: 3, context: ctx } as never,
      { kind: 'image', object: { ...baseDoc.objects[2], x: 35, y: 50 }, sourceValue: 'photo.png', labelIndex: 3, context: ctx } as never
    ]
  } as ResolvedPrintScene
}

describe('print snapshot template', () => {
  it('redacts secrets, drops thumbnail and dataset rows while keeping declarations', () => {
    const doc = snapshotTemplateDoc(baseDoc)
    expect(doc.thumb).toBeUndefined()
    expect(JSON.stringify(doc)).not.toContain('secret')
    expect(doc.datasets?.demo.rows).toEqual([])
    expect(doc.datasets?.demo.columns).toEqual(['名称', '编号'])
    expect(JSON.stringify(doc)).not.toContain('C:/secret/demo.csv')
  })
})

describe('print snapshot page', () => {
  it('freezes resolved values, label cell, context and primitive entries without repeating template geometry', () => {
    const compiled = new Map(baseDoc.objects.map((object) => [object.id, object]))
    const planPage: PrintPlanPage = {
      pageIndex: 2,
      copies: 1,
      cells: [
        { logicalIndex: 1, recordIndex: 0, labelIndex: 3, recordLabelIndex: 0, copies: 1, slotIndex: 1 }
      ]
    }
    const page = buildPrintSnapshotPage(scene(), 2, compiled, planPage)
    expect(page.pageIndex).toBe(2)
    expect(page.widthMm).toBe(100)
    expect(page.heightMm).toBe(80)
    expect(page.labels).toHaveLength(1)
    const label = page.labels[0]
    expect(label.labelIndex).toBe(3)
    expect(label.cell).toEqual({ x: 0, y: 40, widthMm: 60, heightMm: 40 })
    for (const key of ['recordRow', 'columns', 'keyboardValues', 'sharedVars', 'scriptVars', 'labelSharedVars']) {
      expect(label.context).not.toHaveProperty(key)
    }
    expect(label.context).toMatchObject({
      recordIndex: 0,
      activeDataset: 'demo'
    })
    expect(label.primitives).toEqual([
      { objectId: 'text-1', kind: 'text', value: '实际文字' },
      { objectId: 'bar-1', kind: 'barcode', value: '123456' },
      { objectId: 'img-1', kind: 'image', sourceValue: 'photo.png' }
    ])
  })

  it('keeps blank planned cells and stores clip cells', () => {
    const compiled = new Map(baseDoc.objects.map((object) => [object.id, object]))
    const original = scene()
    const s = {
      ...original,
      primitives: original.primitives.map((primitive) => ({
        ...primitive,
        clipCell: { x: 0, y: 40, widthMm: 60, heightMm: 40 }
      }))
    }
    const planPage: PrintPlanPage = {
      pageIndex: 0,
      copies: 1,
      cells: [
        { logicalIndex: 0, recordIndex: 0, labelIndex: 1, recordLabelIndex: 0, copies: 1, slotIndex: 0 },
        { logicalIndex: 1, recordIndex: 0, labelIndex: 3, recordLabelIndex: 0, copies: 1, slotIndex: 1 }
      ]
    }
    const page = buildPrintSnapshotPage(s, 0, compiled, planPage)
    expect(page.labels.map((label) => label.labelIndex)).toEqual([1, 3])
    const blank = page.labels[0]
    expect(blank.primitives).toEqual([])
    expect(blank.cell).toEqual({ x: 0, y: 0, widthMm: 60, heightMm: 40 })
    expect(page.labels[1].primitives[0].clipCell).toEqual({ x: 0, y: 40, widthMm: 60, heightMm: 40 })
  })
})

describe('print snapshot package', () => {
  it('separates the final template from resolved print data and keeps source path out of template', () => {
    const compiled = new Map(baseDoc.objects.map((object) => [object.id, object]))
    const page = buildPrintSnapshotPage(scene(), 0, compiled)
    const pkg = createPrintSnapshotPackage({
      doc: baseDoc,
      renderObjects: baseDoc.objects,
      pages: [page],
      sourcePath: 'C:/templates/demo.msdx'
    })
    expect(pkg.version).toBe(1)
    expect(pkg.template.doc.name).toBe('打印模板')
    expect(pkg.data.pages).toHaveLength(1)
    expect(pkg.sourcePath).toBe('C:/templates/demo.msdx')
    expect(JSON.stringify(pkg.template)).not.toContain('C:/templates/demo.msdx')
  })
})
