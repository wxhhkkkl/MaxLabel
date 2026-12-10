// @vitest-environment jsdom
import * as fabric from 'fabric'
import { describe, expect, it } from 'vitest'
import { barcodePlacement, makeObject } from '@/rendering/fabricObjects'
import { syncFromFabric } from '@/features/canvas/syncFromFabric'
import { BARCODE_PIXELS_PER_MM } from '@/editor/barcode'
import type { BarcodeObj } from '@shared/domain/objects'
import { barcodeObject, textObject } from '../../helpers/color'

const SC = 96 / 25.4
const natural = (mm: number) => mm * BARCODE_PIXELS_PER_MM

/** 用 Rect 冒充条码图片对象：fabricObjects 里条码落位只读这些几何字段。 */
function barcodeImage(o: BarcodeObj, naturalWidthMm: number) {
  const ratio = SC / BARCODE_PIXELS_PER_MM
  const node = new fabric.Rect({
    width: natural(naturalWidthMm),
    height: natural(o.h),
    scaleX: ratio,
    scaleY: ratio,
    left: o.x * SC,
    top: (o.y + o.h / 2) * SC,
    originX: 'left',
    originY: 'center'
  })
  ;(node as unknown as { dataBoxScaleX?: number }).dataBoxScaleX = ratio
  ;(node as unknown as { dataBoxScaleY?: number }).dataBoxScaleY = ratio
  return node
}

describe('条码拖小高度后切记录不会回弹', () => {
  it('拖小高度会把新高度写回模型', () => {
    const obj = barcodeObject({ h: 10 })
    const node = barcodeImage(obj, 30)

    // 用户把高度拖到 60%
    node.set({ scaleY: (node.scaleY ?? 1) * 0.6 })
    node.setCoords()

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.h).toBeCloseTo(6, 1)
  })

  it('按新高度重新渲染时画出来还是新高度（不会回到原高度）', () => {
    const obj = barcodeObject({ h: 10 })
    const node = barcodeImage(obj, 30)
    node.set({ scaleY: (node.scaleY ?? 1) * 0.6 })
    node.setCoords()
    const synced = syncFromFabric(obj, node, SC) as BarcodeObj

    // 下一条记录：按新的 o.h 重新生成图片，再按同一套落位规则摆一次
    const placement = barcodePlacement(synced, SC, natural(30), natural(synced.h))
    const drawnHeightMm = (natural(synced.h) * placement.scaleY) / SC
    expect(drawnHeightMm).toBeCloseTo(synced.h, 2)
    expect(drawnHeightMm).toBeLessThan(9)
  })

  // 现场回归：QR + 人读文字时画布图片是「码区 + 框外文字」的长方形，且 HRI 字号会被
  // 可用宽度压小。按模型字号估算文字高会多减 1~2mm，导致每次拖完松手二维码都缩小。
  it('带人读文字的方形二维码按拖动倍数缩放，不会越拖越小', () => {
    const obj = barcodeObject({ symbology: 'qrcode', w: 10, h: 10, showText: true })
    const ratio = SC / BARCODE_PIXELS_PER_MM
    // 码区 10mm 见方，人读文字把图片拉高到 12.45mm（实际 HRI 块 2.45mm）。
    const node = new fabric.Rect({
      width: natural(10),
      height: natural(12.45),
      scaleX: ratio,
      scaleY: ratio,
      left: obj.x * SC,
      top: (obj.y + obj.h / 2) * SC,
      originX: 'left',
      originY: 'center'
    })
    ;(node as unknown as { dataBoxScaleX?: number }).dataBoxScaleX = ratio
    ;(node as unknown as { dataBoxScaleY?: number }).dataBoxScaleY = ratio

    // 用户把二维码拖大 20%
    node.set({ scaleX: ratio * 1.2, scaleY: ratio * 1.2 })
    node.setCoords()

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.w).toBeCloseTo(12, 1)
    expect(synced.h).toBeCloseTo(12, 1)
  })

  it('拖动放大二维码时把对象框反写成 X 尺寸，码区跟着框走', () => {
    const obj = barcodeObject({ symbology: 'qrcode', x: 10, y: 12, w: 10, h: 10, barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 } })
    const ratio = SC / BARCODE_PIXELS_PER_MM
    const node = new fabric.Rect({
      width: natural(10), height: natural(10), scaleX: ratio, scaleY: ratio,
      left: obj.x * SC, top: obj.y * SC, originX: 'left', originY: 'top'
    })
    ;(node as unknown as { dataBoxScaleX?: number }).dataBoxScaleX = ratio
    ;(node as unknown as { dataBoxScaleY?: number }).dataBoxScaleY = ratio
    ;(node as unknown as { dataQrModules?: number }).dataQrModules = 21

    node.set({ scaleX: ratio * 2, scaleY: ratio * 2 })
    node.setCoords()

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.w).toBeCloseTo(20, 1)
    expect(synced.barcodeOptions?.xSizeMm).toBeCloseTo(20 / 21, 2)
    expect(synced.barcodeOptions?.xSizeMil).toBeCloseTo(37.5, 0)
  })

  it('横向拉长一维码时标记连续拉伸，不再按整数打印点改 X', () => {
    const obj = barcodeObject({ w: 30, h: 10, barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 } })
    const node = barcodeImage(obj, 30)
    // 只拉宽 1%，旧实现会按整数点把 X 跳一大格；现在应保留 X、标记连续拉伸。
    node.set({ scaleX: (node.scaleX ?? 1) * 1.01 })
    node.setCoords()

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.w).toBeCloseTo(30.3, 1)
    expect(synced.barcodeStretch).toBe(true)
    expect(synced.barcodeOptions?.xSizeMm).toBe(0.254)
  })

  it('只移动二维码不改 X 尺寸', () => {
    const obj = barcodeObject({ symbology: 'qrcode', x: 10, y: 12, w: 10, h: 10, barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 } })
    const ratio = SC / BARCODE_PIXELS_PER_MM
    const node = new fabric.Rect({
      width: natural(10), height: natural(10), scaleX: ratio, scaleY: ratio,
      left: obj.x * SC, top: obj.y * SC, originX: 'left', originY: 'top'
    })
    ;(node as unknown as { dataBoxScaleX?: number }).dataBoxScaleX = ratio
    ;(node as unknown as { dataBoxScaleY?: number }).dataBoxScaleY = ratio
    ;(node as unknown as { dataQrModules?: number }).dataQrModules = 21

    node.set({ left: node.left! + 50, top: node.top! + 30 })
    node.setCoords()

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.barcodeOptions?.xSizeMil).toBe(10)
    expect(synced.barcodeOptions?.xSizeMm).toBe(0.254)
  })

  it('右边缘横向拉伸 EAN-13 时码区左边缘保持不动', () => {
    const obj = barcodeObject({
      symbology: 'ean13',
      x: 48.69,
      y: 42.74,
      w: 28.7,
      h: 13.24,
      showText: true,
      source: { kind: 'constant', value: '6973910070811' },
      barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 3, humanPosition: 'default', humanAlign: 'left', humanOffsetMm: 1 }
    })
    // EAN-13 图片（含左右静区）与对象框等宽；图片左缘就是对象框左缘。
    const imageWidthMm = 28.7
    const ratio = SC / BARCODE_PIXELS_PER_MM
    const node = new fabric.Rect({
      width: natural(imageWidthMm),
      height: natural(obj.h),
      scaleX: ratio,
      scaleY: ratio,
      left: obj.x * SC,
      top: (obj.y + obj.h / 2) * SC,
      originX: 'left',
      originY: 'center'
    })
    Object.assign(node, { dataBoxScaleX: ratio, dataBoxScaleY: ratio })

    // 右边缘拉伸：fabric 的 left 不变，图片（含静区）按比例变宽。
    node.set({ scaleX: ratio * 1.5 })
    node.setCoords()

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.w).toBeGreaterThan(obj.w)
    // 松手后的位置等于拉伸过程中画布上的位置：图片左缘不动，柱体随静区比例向内缩。
    expect(synced.x).toBeCloseTo(obj.x, 1)

    // 按新模型重新落位后再次同步，位置不再漂移（重开/切记录时不回弹）。
    const reopened = new fabric.Rect({
      width: natural(imageWidthMm * 1.5),
      height: natural(obj.h),
      scaleX: ratio,
      scaleY: ratio,
      left: synced.x * SC,
      top: (synced.y + synced.h / 2) * SC,
      originX: 'left',
      originY: 'center'
    })
    Object.assign(reopened, { dataBoxScaleX: ratio, dataBoxScaleY: ratio })
    const resynced = syncFromFabric(synced, reopened, SC) as BarcodeObj
    expect(resynced.x).toBeCloseTo(synced.x, 1)
  })

  it('Data Matrix 纯移动保存后再打开，位置不漂移', async () => {
    const obj = barcodeObject({ symbology: 'datamatrix', x: 19.5, y: 12.2, w: 7, h: 7, barcodeOptions: { xSizeMm: 0.35 } } as never)
    const node = await makeObject(obj, SC, { vectorBarcodes: 'canvas', barcodePrintDpi: 203, nativeTextDpi: 203, output: true })
    expect(node).not.toBeNull()
    node!.set({ left: (node!.left ?? 0) + 2 * SC, top: (node!.top ?? 0) + 3 * SC })
    node!.setCoords()
    const synced = syncFromFabric(obj, node!, SC) as BarcodeObj
    expect(synced.x).toBeCloseTo(obj.x + 2, 5)
    expect(synced.y).toBeCloseTo(obj.y + 3, 5)

    // 按保存后的坐标重新生成，再同步一次（模拟重开）→ 不应继续漂移。
    const reopened = await makeObject(synced, SC, { vectorBarcodes: 'canvas', barcodePrintDpi: 203, nativeTextDpi: 203, output: true })
    const resynced = syncFromFabric(synced, reopened!, SC) as BarcodeObj
    expect(resynced.x).toBeCloseTo(synced.x, 5)
    expect(resynced.y).toBeCloseTo(synced.y, 5)
  })

  it('旋转文字纯移动保存后再打开，位置不漂移', async () => {
    const obj = textObject({ x: 34.5, y: 1.2, w: 5, h: 2.6, rotation: 90, align: 'left', source: { kind: 'constant', value: 'ROT90' } })
    const node = await makeObject(obj, SC, { vectorBarcodes: 'canvas', nativeTextDpi: 203, output: true })
    expect(node).not.toBeNull()
    node!.set({ left: (node!.left ?? 0) + 2 * SC, top: (node!.top ?? 0) + 3 * SC })
    node!.setCoords()
    const synced = syncFromFabric(obj, node!, SC) as typeof obj
    expect(synced.x).toBeCloseTo(obj.x + 2, 5)
    expect(synced.y).toBeCloseTo(obj.y + 3, 5)

    const reopened = await makeObject(synced, SC, { vectorBarcodes: 'canvas', nativeTextDpi: 203, output: true })
    const resynced = syncFromFabric(synced, reopened!, SC) as typeof obj
    expect(resynced.x).toBeCloseTo(synced.x, 5)
    expect(resynced.y).toBeCloseTo(synced.y, 5)
  })

  it('二维码码区略大于对象框时，回写位置不漂移', () => {
    const obj = barcodeObject({ symbology: 'qrcode', x: 10, y: 12, w: 15, h: 15 })
    const ratio = SC / BARCODE_PIXELS_PER_MM
    const codeMm = 15.76
    const node = new fabric.Rect({
      width: natural(codeMm),
      height: natural(codeMm),
      scaleX: ratio,
      scaleY: ratio,
      // 居中对齐：码区中心 = 对象框中心；码区顶部 = 对象框顶部。
      left: (obj.x + (obj.w - codeMm) / 2) * SC,
      top: obj.y * SC,
      originX: 'left',
      originY: 'top'
    })
    ;(node as unknown as { dataBoxScaleX?: number }).dataBoxScaleX = ratio
    ;(node as unknown as { dataBoxScaleY?: number }).dataBoxScaleY = ratio

    const synced = syncFromFabric(obj, node, SC) as BarcodeObj
    expect(synced.x).toBeCloseTo(obj.x, 1)
    expect(synced.y).toBeCloseTo(obj.y, 1)
    expect(synced.w).toBeCloseTo(obj.w, 2)
    expect(synced.h).toBeCloseTo(obj.h, 2)
  })
})
