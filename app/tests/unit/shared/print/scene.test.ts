import { describe, expect, it } from 'vitest'
import { advanceSerial, type Dataset, type SerialSource } from '@shared/domain/datasource'
import type { LabelDoc } from '@shared/domain/document'
import { sceneNeedsRasterization } from '@shared/print/capabilities'
import {
  autoRotateDocumentForPrint,
  prepareDocumentForPrint,
  rotateDocumentForPrint
} from '@shared/print/layout'
import { buildPrintPlan } from '@shared/print/plan'
import { persistPrintedKeyboardHints } from '@/features/printing/printJob'
import { filterNativeOutputScene, resolvePrintJob, resolvePrintPageScene, resolvePrintPlanPageScene, resolvePrintScene, type PrintScriptState } from '@shared/print/scene'
import { dataCtx, printerConfig, sampleDoc } from '../../../helpers/factories'
import { imageObject, textObject } from '../../../helpers/color'
import { materializeScenePrimitive } from '@shared/print/scene'

it('cycles directory images across copies, columns and batch boundaries', () => {
  const doc = sampleDoc({ objects: [imageObject({ y: 2, src: '', imgType: 'directory', linkPath: 'pics' })] })
  const plan = buildPrintPlan({ test: false, requestedCount: 3, recordStart: 0, cellsPerPage: 2, defaultCopies: 2 })
  const layout = { cols: 2, rows: 1, colGapMm: 0, rowGapMm: 0 }
  const imageDirectories = new Map([['pics', ['1.png', '2.png', '10.png']]])
  const files = plan.pages.flatMap(page => {
    const job = resolvePrintJob(doc, dataCtx(), layout, { ...plan, pages: [page] }, { imageDirectories })
    return job.pages[0].scene.primitives.map(primitive => {
      const image = materializeScenePrimitive(primitive)
      return image.type === 'image' && image.imgType === 'link' && image.linkPath
    })
  })
  expect(files).toEqual(['1.png', '2.png', '10.png', '1.png', '2.png', '10.png'])
})

const records: Dataset = { name: 'sku', columns: ['code'], rows: [['A'], ['B'], ['C']] }
const recordPlanInput = { test: false, requestedCount: 3, recordStart: 0, cellsPerPage: 1, defaultCopies: 1, dataset: records }
const recordContext = () => dataCtx({ activeDataset: records.name, datasets: { [records.name]: records }, allowScript: true })

it('recomputes named database substrings for each label and exposes them to scripts on that label', () => {
  const named = textObject({ id: 'sku', source: { kind: 'constant', value: 'SKU-' },
    subSources: [{ kind: 'database', dataset: 'sku', field: 'code', sharedName: 'Picked' }] })
  const script = textObject({ id: 'copy', source: { kind: 'script', code: 'return Picked;' } })
  const doc = sampleDoc({ objects: [named, script], globalScript: 'function OnEndLabel() { Latest = Picked; }' })
  const plan = buildPrintPlan(recordPlanInput)
  const state: PrintScriptState = { sharedVars: {} }
  const result = resolvePrintJob(doc, recordContext(), undefined, plan, { scriptState: state })
  expect(result.pages.map(({ scene }) => scene.primitives.map((item) => 'value' in item ? item.value : '')))
    .toEqual([['SKU-A', 'A'], ['SKU-B', 'B'], ['SKU-C', 'C']])
  expect(state.sharedVars).toEqual({ Latest: 'C' })
})

it('keeps dataset row selection separate from the serial position used for the next job', () => {
  const initial: SerialSource = { kind: 'serial', start: 100, current: 100, step: 1, prefix: '', digits: 3, repeatBasis: 'record' }
  const ctx = recordContext()
  const resolve = (source: SerialSource, recordIndices: number[], defaultCopies: number) => {
    const object = textObject({ source, subSources: [{ kind: 'database', dataset: 'sku', field: 'code' }] })
    const plan = buildPrintPlan({ ...recordPlanInput, requestedCount: recordIndices.length, recordIndices, defaultCopies })
    return resolvePrintJob(sampleDoc({ objects: [object] }), ctx, undefined, plan)
      .pages.map(({ scene }) => (scene.primitives[0] as { value: string }).value)
  }
  expect(resolve(initial, [0, 2], 2)).toEqual(['100A', '100A', '101C', '101C'])
  const advanced = advanceSerial(initial, { labels: 4, records: 2 }, ctx) as SerialSource
  expect(resolve(advanced, [0], 1)).toEqual(['102A'])
})

it('keeps last printed keyboard value in the text content hint', () => {
  const obj = textObject({ source: { kind: 'keyboard', label: '批次', placeholder: '旧提示' } })
  const doc = sampleDoc({ objects: [obj] })
  const next = persistPrintedKeyboardHints(doc, { 批次: 'A001' })
  expect((next.objects[0] as unknown as { source: { placeholder?: string } }).source.placeholder).toBe('A001')
  expect(persistPrintedKeyboardHints(doc, {})).toBe(doc)
})

it('runs OnEndPrint with the last finished label in both single-page and multi-page batches', () => {
  const doc = sampleDoc({ objects: [], globalScript: 'function OnEndLabel() { Finished = V_LABELNO; }\nfunction OnEndPrint() { LastLabel = V_LABELNO; LastRow = V_ROW; Seen = Finished; }' })
  const plan = buildPrintPlan({ ...recordPlanInput, requestedCount: 2, recordIndices: [0, 2], defaultCopies: 2, cellsPerPage: 2 })
  for (const pageBatchSize of [1, 2]) {
    const state: PrintScriptState = { sharedVars: {} }
    for (let offset = 0; offset < plan.pages.length; offset += pageBatchSize) {
      const pages = plan.pages.slice(offset, offset + pageBatchSize)
      resolvePrintJob(doc, recordContext(), { cols: 2, rows: 1, colGapMm: 0, rowGapMm: 0 }, { ...plan, pages },
        { scriptState: state, finishScript: offset + pageBatchSize >= plan.pages.length })
    }
    expect(state.scriptVars).toMatchObject({ LastLabel: 4, LastRow: 3, Seen: 4 })
  }
})

function docWithHiddenAndSuppressed(): LabelDoc {
  const doc = sampleDoc()
  doc.objects.push({
    id: 'hidden',
    type: 'text',
    x: 0,
    y: 0,
    w: 10,
    h: 5,
    rotation: 0,
    visible: false,
    fontFamily: 'Arial',
    fontSize: 3,
    bold: false,
    align: 'left',
    color: '#000',
    source: { kind: 'constant', value: 'HIDDEN' }
  })
  doc.objects.push({
    id: 'suppressed',
    type: 'barcode',
    x: 0,
    y: 0,
    w: 10,
    h: 5,
    rotation: 0,
    suppressPrint: true,
    symbology: 'code128',
    showText: false,
    source: { kind: 'constant', value: 'SUPPRESSED' }
  })
  return doc
}

describe('ResolvedPrintScene', () => {
  it('keeps overlapping text in each cell and discards text beyond its own cell', () => {
    const base = docWithHiddenAndSuppressed()
    const text = base.objects.find((object) => object.type === 'text')!
    const doc = { ...base, objects: [
      { ...text, id: 'edge', x: -0.01, y: 4, visible: true },
      { ...text, id: 'outside', x: base.widthMm + 1, y: 4, visible: true }
    ] }
    const layout = { rows: 1, cols: 2, rowGapMm: 0, colGapMm: 0 }
    const scene = resolvePrintPageScene(doc, dataCtx(), layout)
    expect(scene.primitives.map((primitive) => primitive.object.id)).toEqual(['edge', 'edge'])
    expect(scene.primitives.map((primitive) => primitive.clipCell?.x)).toEqual([0, doc.widthMm])
    expect(scene.warnings).toHaveLength(1)
  })
  it('resolves data and filters hidden/suppressPrint objects by default', () => {
    const scene = resolvePrintScene(
      docWithHiddenAndSuppressed(),
      dataCtx({ labelIndex: 2, recordIndex: 1, copy: 3, count: 2, totalLabels: 2 })
    )

    expect(scene.labelIndex).toBe(2)
    expect(scene.copy).toBe(3)
    expect(scene.primitives.some((p) => p.kind === 'barcode' && p.value === 'SN-1002')).toBe(true)
    expect(scene.primitives.some((p) => p.object.id === 'hidden')).toBe(false)
    expect(scene.primitives.some((p) => p.object.id === 'suppressed')).toBe(false)
  })

  it('can include suppressPrint objects explicitly', () => {
    const scene = resolvePrintScene(docWithHiddenAndSuppressed(), dataCtx(), { includeSuppressed: true })
    expect(scene.primitives.some((p) => p.object.id === 'suppressed')).toBe(true)
    expect(scene.primitives.some((p) => p.object.id === 'hidden')).toBe(false)
  })

  it('keeps preview objects but lets native output keep only fully-inside objects', () => {
    const boundary: LabelDoc = {
      ...sampleDoc(),
      objects: [
        { id: 'inside', type: 'text', x: 2, y: 2, w: 10, h: 5, rotation: 0, fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000', source: { kind: 'constant', value: 'INSIDE' } },
        { id: 'outside', type: 'text', x: 61, y: 2, w: 10, h: 5, rotation: 0, fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000', source: { kind: 'constant', value: 'OUTSIDE' } },
        { id: 'partial', type: 'text', x: 58, y: 2, w: 5, h: 5, rotation: 0, fontFamily: 'Arial', fontSize: 4, bold: false, align: 'left', color: '#000', source: { kind: 'constant', value: 'PARTIAL' } }
      ]
    }

    const scene = resolvePrintScene(boundary, dataCtx())
    const native = filterNativeOutputScene(scene)

    expect(scene.primitives).toHaveLength(3)
    expect(native.primitives.map((p) => p.object.id)).toEqual(['inside'])
  })

  it('keeps only the current row and dataset metadata in the scene snapshot', () => {
    const dataset: Dataset = {
      name: 'rows',
      columns: ['value'],
      rows: Array.from({ length: 1000 }, (_, index) => [String(index)])
    }
    const doc: LabelDoc = {
      ...sampleDoc(),
      objects: [
        {
          ...sampleDoc().objects[1],
          source: { kind: 'database', dataset: 'rows', field: 'value' }
        } as LabelDoc['objects'][number]
      ]
    }

    const scene = resolvePrintScene(
      doc,
      dataCtx({
        labelIndex: 2,
        recordIndex: 1,
        count: 2,
        totalLabels: 2,
        activeDataset: 'rows',
        recordRow: ['row-1'],
        datasets: { rows: dataset }
      })
    )
    const context = scene.primitives[0].context

    expect(context.recordRow).toEqual(['row-1'])
    expect(context.datasets.rows.rows).toHaveLength(0)
    expect(context.datasets.rows.columns).toEqual(['value'])
  })

  it('flags dynamic colour and advanced barcode options for rasterization', () => {
    const dynamic: LabelDoc = {
      ...sampleDoc(),
      objects: [
        {
          ...sampleDoc().objects[0],
          colorChange: { mode: 'index', tableSource: 'shared', privateTable: [], changeMode: 'solid', blockRows: 1, blockCols: 1, variableName: '' }
        } as LabelDoc['objects'][number]
      ]
    }
    expect(sceneNeedsRasterization(resolvePrintScene(dynamic, dataCtx()), printerConfig())).toBe(true)

    const advanced: LabelDoc = {
      ...sampleDoc(),
      objects: [
        {
          ...sampleDoc().objects[2],
          barcodeOptions: { xSizeMm: 0.25, eanAddon: '5' }
        } as LabelDoc['objects'][number]
      ]
    }
    expect(sceneNeedsRasterization(resolvePrintScene(advanced, dataCtx()), printerConfig())).toBe(true)
  })

  it('EAN-13 add-on scene value keeps the LabelShop main code + add-on', () => {
    const doc = sampleDoc({
      objects: [{
        ...sampleDoc().objects[2],
        symbology: 'ean13',
        source: { kind: 'constant', value: '1234567890' },
        barcodeOptions: { eanAddon: '2' }
      } as LabelDoc['objects'][number]]
    })
    const primitive = resolvePrintScene(doc, dataCtx()).primitives.find((item) => item.kind === 'barcode')
    expect(primitive && 'value' in primitive ? primitive.value : '').toBe('000001234567090')
  })
})

describe('auto rotation', () => {
  it('rotates a print copy without mutating the source document', () => {
    const source: LabelDoc = { ...sampleDoc(), orientation: 90 }
    expect(rotateDocumentForPrint(source, true).orientation).toBe(270)
    expect(source.orientation).toBe(90)
  })

  it('changes the scene content rotation while keeping the physical sheet', () => {
    const source: LabelDoc = {
      version: 1,
      name: '方向测试',
      widthMm: 40,
      heightMm: 60,
      objects: [
        {
          id: 'marker',
          type: 'text',
          x: 2,
          y: 3,
          w: 5,
          h: 6,
          rotation: 0,
          fontFamily: 'Arial',
          fontSize: 4,
          bold: false,
          align: 'left',
          color: '#000',
          printerFont: 'Font1',
          source: { kind: 'constant', value: 'A' }
        }
      ],
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', pageWidthMm: 60, pageHeightMm: 40 }
    }

    const output = autoRotateDocumentForPrint(source, true)
    expect(source.orientation ?? 0).toBe(0)
    expect(output.orientation).toBe(90)

    const before = resolvePrintScene(source, dataCtx())
    const after = resolvePrintScene(output, dataCtx())
    expect(before.widthMm).not.toBe(after.widthMm)
    expect(before.primitives[0].object.rotation).toBe(0)
    expect(after.primitives[0].object.rotation).toBe(90)
  })

  it('moves object centers for 90/270 without swapping the frame (no double rotation)', () => {
    const rect: LabelDoc['objects'][number] = {
      id: 'r', type: 'rect', x: 10, y: 20, w: 40, h: 5, rotation: 0,
      fill: '#fff', stroke: '#000', strokeWidth: 0.3
    }
    const oriented = (orientation: 90 | 270): LabelDoc => ({
      ...sampleDoc({ objects: [rect] }), widthMm: 150, heightMm: 100, orientation
    })
    const scene = (orientation: 90 | 270) => resolvePrintScene(oriented(orientation), dataCtx()).primitives[0].object

    // 画布 150×100（显示框），物理标签 100×150：顺时针转 90° 后矩形应竖直落在 x 75..80、y 10..50。
    expect(scene(90)).toMatchObject({ x: 57.5, y: 27.5, w: 40, h: 5, rotation: 90 })
    // 逆时针转 90°：矩形竖直落在 x 20..25、y 100..140。
    expect(scene(270)).toMatchObject({ x: 2.5, y: 117.5, w: 40, h: 5, rotation: 270 })
  })

  it('shares the rotated scene with the print plan while preserving 60×40 paper', () => {
    const source: LabelDoc = {
      version: 1,
      name: '方向测试',
      widthMm: 40,
      heightMm: 60,
      objects: [
        {
          id: 'marker',
          type: 'text',
          x: 2,
          y: 3,
          w: 5,
          h: 6,
          rotation: 0,
          fontFamily: 'Arial',
          fontSize: 4,
          bold: false,
          align: 'left',
          color: '#000',
          printerFont: 'Font1',
          source: { kind: 'constant', value: 'A' }
        }
      ],
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', pageWidthMm: 60, pageHeightMm: 40 }
    }
    const plan = buildPrintPlan({ test: false, requestedCount: 1, recordStart: 0, cellsPerPage: 1, defaultCopies: 1 })
    const context = dataCtx({ title: source.name, printerName: 'test' })
    const offDoc = prepareDocumentForPrint(source, { autoRotateOutput: false })
    const onDoc = prepareDocumentForPrint(source, { autoRotateOutput: true })
    const offScene = resolvePrintPlanPageScene(offDoc, context, offDoc.layout, plan.pages[0])
    const onScene = resolvePrintPlanPageScene(onDoc, context, onDoc.layout, plan.pages[0])

    expect({ widthMm: offScene.widthMm, heightMm: offScene.heightMm }).toEqual({ widthMm: 60, heightMm: 40 })
    expect({ widthMm: onScene.widthMm, heightMm: onScene.heightMm }).toEqual({ widthMm: 60, heightMm: 40 })
    expect(offScene.primitives[0].object.rotation).toBe(0)
    expect(onScene.primitives[0].object.rotation).toBe(90)
    // 框尺寸不交换、由 rotation 转向：5×6 的框转 90° 后视觉包围盒才是 6×5（x51..57、y2..7）。
    expect({
      x: onScene.primitives[0].object.x,
      y: onScene.primitives[0].object.y,
      w: onScene.primitives[0].object.w,
      h: onScene.primitives[0].object.h
    }).toEqual({ x: 51.5, y: 1.5, w: 5, h: 6 })
  })

  it('ignores a persisted orientation that cannot fit the explicit paper while the unrotated label fits', () => {
    // 欧果花生碎.msdx：显示框 60×40、纸张 62×40，却带着 orientation=270（导入时把云端标签旋转
    // 字段当成物理打印旋转）。270° 会把标签变成 40×60，根本放不进 62×40 的纸张；编辑画布按
    // 60×40 展示，预览/打印也必须保持同一方向，不能整页倒转后被裁掉。
    const text: LabelDoc['objects'][number] = {
      id: 't', type: 'text', x: 24, y: 20, w: 30, h: 2, rotation: 270,
      fontFamily: 'Arial', fontSize: 3, bold: false, align: 'left', color: '#000',
      source: { kind: 'constant', value: '营养成分表' }
    }
    const doc: LabelDoc = {
      ...sampleDoc({ objects: [text] }),
      widthMm: 60,
      heightMm: 40,
      orientation: 270,
      layout: { rows: 1, cols: 1, rowGapMm: 3, colGapMm: 3, shape: 'roundRect', pageWidthMm: 62, pageHeightMm: 40, pageLeftMm: 1 }
    }
    const scene = resolvePrintScene(doc, dataCtx())
    expect({ widthMm: scene.widthMm, heightMm: scene.heightMm }).toEqual({ widthMm: 60, heightMm: 40 })
    expect(scene.primitives[0].object).toMatchObject({ x: 24, y: 20, w: 30, h: 2, rotation: 270 })
    expect(prepareDocumentForPrint(doc).orientation).toBe(0)

    // 相反，真正的「旋转标签显示」显示框 150×100 转到物理标签 100×150 能放进 102×150 纸张，仍按 90° 输出。
    const portrait: LabelDoc = {
      ...sampleDoc({ objects: [text] }),
      widthMm: 150,
      heightMm: 100,
      orientation: 90,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', pageWidthMm: 102, pageHeightMm: 150 }
    }
    expect({ widthMm: resolvePrintScene(portrait, dataCtx()).widthMm, heightMm: resolvePrintScene(portrait, dataCtx()).heightMm })
      .toEqual({ widthMm: 100, heightMm: 150 })
    expect(prepareDocumentForPrint(portrait).orientation).toBe(90)
  })
})
