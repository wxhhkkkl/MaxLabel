import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { RectObj } from '@shared/domain/objects'
import { compilePrintTemplate, type ResolvedPrintPrimitive } from '@shared/print/scene'
import { prepareDocumentForPrint } from '@shared/print/layout'
import { primitiveNeedsRasterization } from '@shared/print/capabilities'
import { dataCtx, printerConfig, sampleDoc } from '../../../helpers/factories'

const borderOf = (doc: LabelDoc) => doc.objects.find((object) => object.id === '__print-border')

function layout(shape: 'rect' | 'roundRect' | 'ellipse' | 'disc', cornerRadiusMm?: number) {
  return { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape, cornerRadiusMm }
}

describe('打印标签边框', () => {
  it('矩形标签：0.25mm 线宽，外沿内缩 0.5mm', () => {
    const border = borderOf(prepareDocumentForPrint(sampleDoc(), { printBorder: true })) as RectObj
    expect(border).toMatchObject({
      type: 'rect', x: 0.625, y: 0.625,
      stroke: '#000000', strokeWidth: 0.25, fillEnabled: false
    })
    expect(border.w).toBeCloseTo(58.75)
    expect(border.h).toBeCloseTo(38.75)
  })

  it('边框随左空/打印位置微调一起移动', () => {
    const doc = sampleDoc({
      layout: { ...layout('rect'), pageLeftMm: 1, pageTopMm: 0, offsetXMm: 0.5, offsetYMm: 2 }
    })
    // 边框对象不再反向补偿；右/下边夹在标签安全边缘内，避免被微调推出纸张。
    const border = borderOf(prepareDocumentForPrint(doc, { printBorder: true })) as RectObj
    expect(border).toMatchObject({ x: 0.625, y: 0.625 })
    expect(border.w).toBeCloseTo(58.75)
    expect(border.h).toBeCloseTo(38.75)
  })

  it('圆角标签跟随圆角半径', () => {
    const doc = sampleDoc({ layout: layout('roundRect', 2) })
    const border = borderOf(prepareDocumentForPrint(doc, { printBorder: true })) as RectObj
    expect(border.shape).toBe('roundRect')
    expect(border.cornerRadius).toBeCloseTo(1.375)
  })

  it('椭圆 / 圆盘标签画椭圆边框', () => {
    for (const shape of ['ellipse', 'disc'] as const) {
      const doc = sampleDoc({ layout: layout(shape) })
      expect((borderOf(prepareDocumentForPrint(doc, { printBorder: true })) as { type?: string }).type).toBe('ellipse')
    }
  })

  it('旋转 90° 的标签用旋转后的尺寸画边框', () => {
    const doc = sampleDoc({ orientation: 90 })
    const border = borderOf(prepareDocumentForPrint(doc, { printBorder: true })) as RectObj
    expect(border.w).toBeCloseTo(38.75)
    expect(border.h).toBeCloseTo(58.75)
    const output = compilePrintTemplate(prepareDocumentForPrint(doc, { printBorder: true }))
    expect(output.find(o => o.id === border.id)).toMatchObject({ rotation: 0, x: 0.625, y: 0.625, w: 38.75, h: 58.75 })
  })

  it.each([[203, 2, 4], [300, 3, 6], [600, 6, 12]])('snaps stroke and clearance at %i dpi', (dpi, stroke, gap) => {
    const b = borderOf(prepareDocumentForPrint(sampleDoc(), { printBorder: true, dpi })) as RectObj
    expect(b.strokeWidth * dpi / 25.4).toBeCloseTo(stroke)
    expect((b.x - b.strokeWidth / 2) * dpi / 25.4).toBeCloseTo(gap)
    expect(b.w + b.x * 2).toBeCloseTo(60)
  })

  it('未勾选时不加边框', () => {
    expect(borderOf(prepareDocumentForPrint(sampleDoc(), {}))).toBeUndefined()
  })

  it('重复调用不会叠出第二圈', () => {
    const once = prepareDocumentForPrint(sampleDoc(), { printBorder: true })
    const twice = prepareDocumentForPrint(once, { printBorder: true })
    expect(twice.objects.filter((object) => object.id === '__print-border')).toHaveLength(1)
  })

  it('圆角矩形边框必须走位图：原生 BOX/^GB 画不出圆角', () => {
    const rect: RectObj = {
      id: 'b', type: 'rect', x: 0, y: 0, w: 30, h: 20, rotation: 0,
      fill: '#ffffff', stroke: '#000000', strokeWidth: 0.3, fillEnabled: false, shape: 'roundRect', cornerRadius: 1
    }
    const primitive = { kind: 'rect', object: rect, labelIndex: 1, context: dataCtx() } as ResolvedPrintPrimitive
    expect(primitiveNeedsRasterization(primitive, printerConfig())).toBe(true)
  })
})
