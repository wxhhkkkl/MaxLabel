import { describe, expect, it } from 'vitest'
import {
  MIN_OBJECT_SIZE_MM,
  constrainFabricResize,
  fixedResizePoint,
  snapResizeMm
} from '@/features/editor/resizeBehavior'
import { barcodeObject } from '../../helpers/color'
import { isSquareMatrixSymbol } from '@/editor/barcodeTypes'
import { rectObject } from '../../helpers/canvas'
import { textObject } from '../../helpers/color'
import type { ImageObj } from '@shared/domain/objects'

function imageObject(overrides: Partial<ImageObj> = {}): ImageObj {
  return {
    id: 'img',
    type: 'image',
    x: 0,
    y: 0,
    w: 20,
    h: 10,
    rotation: 0,
    src: 'data:image/png;base64,',
    imgType: 'embed',
    imageFit: 'scale',
    keepAspect: true,
    widthPercent: 100,
    heightPercent: 100,
    ...overrides
  } as ImageObj
}

const base = {
  baseWidthPx: 100,
  baseHeightPx: 100,
  scaleX: 1,
  scaleY: 1,
  corner: 'br',
  shiftKey: false,
  pixelsPerMm: 10
}

describe('resize constraints', () => {
  it('snaps to 0.1 mm with a 0.5 mm minimum', () => {
    expect(snapResizeMm(1.24)).toBe(1.2)
    expect(snapResizeMm(1.25)).toBe(1.3)
    expect(snapResizeMm(0.01)).toBe(MIN_OBJECT_SIZE_MM)
    expect(snapResizeMm(Number.NaN)).toBe(MIN_OBJECT_SIZE_MM)
    expect(snapResizeMm(1.3, 0.25)).toBe(1.25)
  })

  it('snaps barcode width to the printer X step', () => {
    const bar = barcodeObject({ w: 10, barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 } })
    // 目标 10.6mm；203dpi 下 10mil 附近的支持档是 2 点 = 9.85mil，宽度吸附回 9.85mm。
    const result = constrainFabricResize({ ...base, object: bar, scaleX: 1.06, printerDpi: 203 })
    expect(result.widthMm).toBeCloseTo(9.85, 2)
    expect(result.heightMm).toBe(10)
    expect(result.scaleX).toBeCloseTo(0.985, 3)
  })

  it('uses the finer X step on a 600dpi printer', () => {
    const bar = barcodeObject({ w: 10, barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 } })
    // 目标 11mm → 11mil；600dpi 最近档 11.67mil（7 点）。
    const result = constrainFabricResize({ ...base, object: bar, scaleX: 1.1, printerDpi: 600 })
    expect(result.widthMm).toBeCloseTo(11.67, 2)
  })

  it('PDF417 cannot be stretched taller directly', () => {
    const pdf = barcodeObject({ symbology: 'pdf417', w: 10, h: 10 })
    const result = constrainFabricResize({ ...base, object: pdf, scaleX: 1.2, scaleY: 2, corner: 'br', printerDpi: 203 })
    // 横向仍可拉宽；高度锁回对象当前高度（高度由 X 尺寸/条宽比/层数决定）。
    expect(result.widthMm).toBe(12)
    expect(result.heightMm).toBe(10)
    expect(result.scaleY).toBeCloseTo(1, 6)
  })

  it('never shrinks an object below the minimum', () => {
    const bar = barcodeObject({ w: 10, barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 } })
    const result = constrainFabricResize({ ...base, object: bar, scaleX: 0.01, scaleY: 0.01, printerDpi: 203 })
    // 一维码宽度受最小 1 点（203dpi 为 4.93mil）限制；高度仍按 0.5mm 下限。
    expect(result.widthMm).toBeCloseTo(4.93, 2)
    expect(result.heightMm).toBe(0.5)
  })

  it('keeps geometric objects square with Shift', () => {
    const result = constrainFabricResize({ ...base, object: rectObject('r', 0, 0), scaleX: 2, scaleY: 1, shiftKey: true })
    expect(result.widthMm).toBe(20)
    expect(result.heightMm).toBe(20)
    expect(result.scaleX).toBe(2)
    expect(result.scaleY).toBe(2)
  })

  it('preserves the text ratio on corner handles and stretches on edge handles', () => {
    const object = textObject()
    const corner = constrainFabricResize({ ...base, baseHeightPx: 50, object, scaleX: 2, scaleY: 2, corner: 'tl' })
    expect(corner.widthMm).toBe(20)
    expect(corner.heightMm).toBe(10)
    const edge = constrainFabricResize({ ...base, baseHeightPx: 50, object, scaleX: 2, scaleY: 1, corner: 'mr' })
    expect(edge.widthMm).toBe(20)
    expect(edge.heightMm).toBe(5)
  })

  it('already-stretched text keeps its rendered ratio on corner handles', () => {
    const object = textObject()
    // 纵向拉伸过的文字：画布对象被压扁成 scaleX=0.5、scaleY=1，字框仍是 100×50。
    // 视觉比例 = 50 / (100 × 0.5) = 1，所以角手柄应该得到「高 = 宽」，而不是回到未拉伸的 1:2。
    const result = constrainFabricResize({ ...base, baseWidthPx: 100, baseHeightPx: 50, object, scaleX: 0.5, scaleY: 1, baseScaleX: 0.5, baseScaleY: 1, corner: 'br' })
    expect(result.widthMm).toBe(5)
    expect(result.heightMm).toBe(5)
  })

  it('multi-line text cannot stretch its height', () => {
    const object = textObject({ textType: 'multi', w: 30, h: 13.28 })
    const bottom = constrainFabricResize({ ...base, object, baseWidthPx: 300, baseHeightPx: 132.8, scaleX: 1, scaleY: 1.4, corner: 'mb', baseScaleX: 1, baseScaleY: 1 })
    expect(bottom.scaleY).toBeCloseTo(1, 6)
    expect(bottom.widthMm).toBeCloseTo(30, 6)
    const corner = constrainFabricResize({ ...base, object, baseWidthPx: 300, baseHeightPx: 132.8, scaleX: 1.2, scaleY: 1.5, corner: 'br', baseScaleX: 1, baseScaleY: 1 })
    expect(corner.scaleY).toBeCloseTo(1, 6)
    expect(corner.scaleX).toBeCloseTo(1.2, 6)
  })

  it('图片保持长宽比：角手柄按当前显示比例等比缩放', () => {
    // 原图 100×50px，创建缩放 2 → 当前显示 200×100px（2:1）。
    // 自由拖动到 scaleX=4、scaleY=2（横向 2 倍、纵向 1 倍），应以变化更大的横向为准等比放大。
    const result = constrainFabricResize({
      ...base,
      baseWidthPx: 100,
      baseHeightPx: 50,
      baseScaleX: 2,
      baseScaleY: 2,
      object: imageObject(),
      scaleX: 4,
      scaleY: 2,
      corner: 'br'
    })
    expect(result.widthMm).toBe(40)
    expect(result.heightMm).toBe(20)
    expect(result.scaleY).toBeCloseTo(4, 6)
  })

  it('图片保持长宽比：纵向变化更大时由纵向驱动', () => {
    const result = constrainFabricResize({
      ...base,
      baseWidthPx: 100,
      baseHeightPx: 50,
      baseScaleX: 2,
      baseScaleY: 2,
      object: imageObject(),
      scaleX: 2,
      scaleY: 3,
      corner: 'tl'
    })
    expect(result.widthMm).toBeCloseTo(30, 6)
    expect(result.heightMm).toBeCloseTo(15, 6)
  })

  it('图片保持长宽比：边手柄改变一个方向时另一个方向跟随', () => {
    const horizontal = constrainFabricResize({
      ...base,
      baseWidthPx: 100,
      baseHeightPx: 50,
      baseScaleX: 2,
      baseScaleY: 2,
      object: imageObject(),
      scaleX: 4,
      scaleY: 2,
      corner: 'mr'
    })
    expect(horizontal.widthMm).toBe(40)
    expect(horizontal.heightMm).toBe(20)

    const vertical = constrainFabricResize({
      ...base,
      baseWidthPx: 100,
      baseHeightPx: 50,
      baseScaleX: 2,
      baseScaleY: 2,
      object: imageObject(),
      scaleX: 2,
      scaleY: 1.5,
      corner: 'mb'
    })
    expect(vertical.widthMm).toBeCloseTo(15, 6)
    expect(vertical.heightMm).toBeCloseTo(7.5, 6)
  })

  it('图片取消保持长宽比后仍可自由拉伸', () => {
    const result = constrainFabricResize({
      ...base,
      baseWidthPx: 100,
      baseHeightPx: 50,
      baseScaleX: 2,
      baseScaleY: 2,
      object: imageObject({ keepAspect: false }),
      scaleX: 4,
      scaleY: 2,
      corner: 'br'
    })
    expect(result.widthMm).toBe(40)
    expect(result.heightMm).toBe(10)
  })

  it('保持边框尺寸时即使勾选保持长宽比，也可单独拉伸边框一边', () => {
    const result = constrainFabricResize({
      ...base,
      baseWidthPx: 200,
      baseHeightPx: 100,
      object: imageObject({ imageFit: 'fitBox', keepAspect: true, w: 20, h: 10 }),
      scaleX: 1.5,
      scaleY: 1,
      corner: 'mr'
    })
    expect(result.widthMm).toBeCloseTo(30, 6)
    expect(result.heightMm).toBeCloseTo(10, 6)
  })

  it('preserves the drag direction for negative scales', () => {
    const result = constrainFabricResize({ ...base, object: rectObject('r', 0, 0), scaleX: -2, scaleY: 1 })
    expect(result.widthMm).toBe(20)
    expect(result.scaleX).toBe(-2)
  })

  it('方形二维码（QR / 微型 QR / 汉信码）等比缩放，不改图片比例', () => {
    for (const symbology of ['qrcode', 'microqrcode', 'hanxin']) {
      expect(isSquareMatrixSymbol(symbology)).toBe(true)
      const qr = { ...barcodeObject({ symbology }), w: 20, h: 20 }
      const corner = constrainFabricResize({ ...base, baseWidthPx: 100, baseHeightPx: 100, object: qr, scaleX: 1.5, scaleY: 1, corner: 'br' })
      expect(corner.widthMm).toBe(15)
      expect(corner.heightMm).toBe(15)
      const edge = constrainFabricResize({ ...base, baseWidthPx: 100, baseHeightPx: 100, object: qr, scaleX: 1.5, scaleY: 1, corner: 'mr' })
      expect(edge.widthMm).toBe(15)
      expect(edge.heightMm).toBe(15)
    }
    expect(isSquareMatrixSymbol('datamatrix')).toBe(false)
    expect(isSquareMatrixSymbol('pdf417')).toBe(false)
  })

  it('带人读文字的二维码：按图片（码 + 文字）比例等比缩放，不把码拉宽', () => {
    const qr = { ...barcodeObject({ symbology: 'qrcode' }), w: 20, h: 20 }
    // 画布图片 = 码 100px + 下方文字 40px；创建缩放 1.25。
    const result = constrainFabricResize({
      ...base,
      baseWidthPx: 100,
      baseHeightPx: 140,
      object: qr,
      scaleX: 1.875,
      scaleY: 1.25,
      baseScaleX: 1.25,
      baseScaleY: 1.25,
      corner: 'mr'
    })
    expect(result.widthMm / result.heightMm).toBeCloseTo(100 / 140, 2)
    expect(result.scaleX / 1.25).toBeCloseTo(result.scaleY / 1.25, 2)
  })

  it('finds the point that must stay fixed for every handle', () => {
    // getCoords() 的顺序：左上 / 右上 / 右下 / 左下
    const coords = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 }
    ]
    expect(fixedResizePoint(coords, 'tl')).toEqual({ x: 100, y: 50 })
    expect(fixedResizePoint(coords, 'tr')).toEqual({ x: 0, y: 50 })
    expect(fixedResizePoint(coords, 'br')).toEqual({ x: 0, y: 0 })
    expect(fixedResizePoint(coords, 'bl')).toEqual({ x: 100, y: 0 })
    expect(fixedResizePoint(coords, 'mr')).toEqual({ x: 0, y: 25 })
    expect(fixedResizePoint(coords, 'ml')).toEqual({ x: 100, y: 25 })
    expect(fixedResizePoint(coords, 'mt')).toEqual({ x: 50, y: 50 })
    expect(fixedResizePoint(coords, 'mb')).toEqual({ x: 50, y: 0 })
    expect(fixedResizePoint(coords, 'rotate')).toBeNull()
  })
})
