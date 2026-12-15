import { describe, expect, it } from 'vitest'
import { normalizeDocument, type LabelDoc } from '@shared/domain/document'
import { LINE_DASH_PRESETS, lineDashPatternMm, type LineObj } from '@shared/domain/objects'
import { primitiveNeedsRasterization } from '@shared/print/capabilities'
import { prepareDocumentForPrint } from '@shared/print/layout'
import { resolvePrintPageScene, resolvePrintScene } from '@shared/print/scene'
import { buildGdiPrintJob } from '@/print/gdiJob'
import { dataCtx, printerConfig } from '../../helpers/factories'

function lineDoc(overrides: Partial<LineObj> = {}): LabelDoc {
  return {
    version: 3,
    name: 'line',
    widthMm: 80,
    heightMm: 40,
    objects: [{
      id: 'line', type: 'line', x: 5, y: 10, w: 50, h: 0, rotation: 0,
      stroke: '#000000', strokeWidth: 0.5,
      ...overrides
    }]
  }
}

describe('直线线型（虚线）', () => {
  it('预置多种线型并给出毫米节距，实线返回 undefined', () => {
    expect(LINE_DASH_PRESETS.length).toBeGreaterThanOrEqual(5)
    expect(lineDashPatternMm(undefined)).toBeUndefined()
    expect(lineDashPatternMm('solid')).toBeUndefined()
    expect(lineDashPatternMm('dash')).toEqual([3, 2])
    expect(lineDashPatternMm('dot')).toEqual([0.5, 1.5])
    expect(lineDashPatternMm('dashDot')?.length).toBeGreaterThan(0)
  })

  it('文档归一化保留合法线型、丢弃 solid 与非法值', () => {
    const kept = normalizeDocument({ ...lineDoc({ dash: 'dashDot' }), version: 3 })
    expect((kept.objects[0] as LineObj).dash).toBe('dashDot')
    const solid = normalizeDocument({ ...lineDoc({ dash: 'solid' }), version: 3 })
    expect((solid.objects[0] as LineObj).dash).toBeUndefined()
    const invalid = normalizeDocument({ ...lineDoc({ dash: 'zigzag' as never }), version: 3 })
    expect((invalid.objects[0] as LineObj).dash).toBeUndefined()
  })

  it('指令打印路径对虚线走对象位图，实线仍可用原生直线指令', () => {
    const printer = printerConfig({ driver: 'tspl' })
    const dashed = resolvePrintScene(lineDoc({ dash: 'dash' }), dataCtx()).primitives[0]
    const solid = resolvePrintScene(lineDoc(), dataCtx()).primitives[0]
    expect(primitiveNeedsRasterization(dashed, printer)).toBe(true)
    expect(primitiveNeedsRasterization(solid, printer)).toBe(false)
  })

  it('原生 GDI 直线操作携带毫米节距', async () => {
    const prepared = prepareDocumentForPrint(lineDoc({ dash: 'dash' }), {})
    const scene = resolvePrintPageScene(prepared, dataCtx())
    const job = await buildGdiPrintJob(
      [{ scene, copies: 1 }],
      printerConfig({ printerName: 'Test', dpi: 203 }),
      { widthMm: 80, heightMm: 40 }
    )
    const op = job.pages[0].ops[0]
    expect(op).toMatchObject({ kind: 'line', dashMm: [3, 2] })
  })
})
