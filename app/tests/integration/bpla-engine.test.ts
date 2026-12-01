import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { MonoBitmap } from '@shared/domain/units'
import { buildCommands } from '@shared/print/engine'
import { dataCtx, printerConfig, sampleDoc, tinyMono } from '../helpers/factories'

function doc(): LabelDoc {
  return sampleDoc({
    widthMm: 80,
    heightMm: 60,
    objects: [
      {
        id: 'title',
        type: 'text',
        x: 4,
        y: 3,
        w: 60,
        h: 5,
        rotation: 0,
        fontFamily: 'Arial',
        fontSize: 5,
        bold: false,
        align: 'left',
        color: '#000',
        printerFont: '2',
        source: { kind: 'constant', value: 'MAXLABEL' }
      },
      {
        id: 'bar',
        type: 'barcode',
        x: 4,
        y: 10,
        w: 48,
        h: 12,
        rotation: 0,
        symbology: 'code128',
        showText: false,
        barcodeOptions: { xSizeMm: 0.25, w2n: 3 },
        source: { kind: 'constant', value: '12345678' }
      },
      { id: 'img', type: 'image', x: 4, y: 50, w: 4, h: 4, rotation: 0, src: 'fixture://checker' }
    ]
  })
}

const bitmap: MonoBitmap = { ...tinyMono(16, 16), originXMm: 4, originYMm: 50 }

describe('BPLA engine integration', () => {
  it('dispatches bpla and expands bitmap placeholders into binary segments', () => {
    const result = buildCommands(doc(), printerConfig({ driver: 'bpla', dpi: 203, port: { type: 'file', encoding: 'utf8' } }), {
      ...dataCtx(),
      count: 1,
      copy: 1,
      title: 'BPLA test',
      datasets: {},
      images: { img: bitmap }
    })

    expect(result.text).toContain('\x02N')
    expect(result.text).toContain('121100004160032MAXLABEL\r')
    expect(result.text).toContain('1e120960304003212345678\r')
    expect(result.text).not.toContain('@@BPLA_RAW')
    expect(result.text).toContain('[BIN:')

    const bin = result.segments.find((segment) => segment.type === 'bin')
    expect(bin?.type).toBe('bin')
    if (bin?.type !== 'bin') return
    // 2 字节宽 + 2 字节高（低位在前） + 32 字节位图
    expect(Array.from(bin.data.slice(0, 4))).toEqual([16, 0, 16, 0])
    expect(bin.data.length).toBe(4 + 32)
    expect(result.labelCount).toBe(1)
  })

  it('reports BPLA in the printer display name', () => {
    const result = buildCommands(doc(), printerConfig({ driver: 'bpla', dpi: 203, port: { type: 'file', encoding: 'utf8' } }), {
      ...dataCtx(),
      count: 1,
      copy: 1,
      title: 'BPLA test',
      datasets: {},
      images: {}
    })
    expect(result.capabilities.driver).toBe('bpla')
  })
})
