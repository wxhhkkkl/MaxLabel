import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { GdiTextOp } from '@shared/print/gdiPrint'
import { prepareDocumentForPrint } from '@shared/print/layout'
import { resolvePrintPageScene } from '@shared/print/scene'
import { buildGdiPrintJob } from '@/print/gdiJob'
import { dataCtx, printerConfig } from '../../helpers/factories'

function docWithText(value: string, extra: Partial<LabelDoc['objects'][number] & object> = {}): LabelDoc {
  return {
    version: 2,
    name: 'font-linking',
    widthMm: 60,
    heightMm: 40,
    objects: [{
      id: 'text', type: 'text', x: 5, y: 5, w: 50, h: 6, rotation: 0,
      fontFamily: 'Arial, 宋体', fontSize: 3, bold: false, align: 'left', color: '#000000',
      source: { kind: 'constant', value },
      ...extra
    }]
  }
}

async function textOpOf(value: string, extra: Partial<LabelDoc['objects'][number] & object> = {}): Promise<GdiTextOp> {
  const prepared = prepareDocumentForPrint(docWithText(value, extra), {})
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

describe('原生 GDI 文本字体栈与字宽', () => {
  it('中英混排文字保留完整字体栈，由 GDI+ 按拉丁/中文分字体绘制（空格宽度与 LabelShop 一致）', async () => {
    const op = await textOpOf('能量          1282千焦              15%')
    expect(op.fontFamily).toBe('Arial, 宋体')
    expect(op.fontWidthScale).toBeUndefined()
  })

  it('字体横向缩放随文本操作传给 GDI+，不再被丢弃', async () => {
    const op = await textOpOf('生产商：潍坊华和食品有限公司', { fontWidthScale: 0.5815 })
    expect(op.fontFamily).toBe('Arial, 宋体')
    expect(op.fontWidthScale).toBeCloseTo(0.5815)
  })

  it('横向缩放为 1 时不写入多余字段', async () => {
    const op = await textOpOf('营养成分表')
    expect(op.fontWidthScale).toBeUndefined()
  })
})
