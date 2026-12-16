import { describe, expect, it, vi } from 'vitest'
import type { BarcodeObj, ImageObj } from '@shared/domain/objects'
import type { ResolvedPrintScene } from '@shared/print/scene'

const mono = { width: 16, height: 8, bytesPerRow: 2, bytes: new Uint8Array(16) }
const color = { dataUrl: 'data:image/png;base64,AAAA', width: 16, height: 8, originXMm: 2, originYMm: 3 }

vi.mock('@/print/bitmapSource', () => ({
  objectToMonoBitmap: vi.fn(async () => mono),
  objectToColorPng: vi.fn(async () => color)
}))

import { buildGdiPrintJob } from '@/print/gdiJob'
import { objectToColorPng, objectToMonoBitmap } from '@/print/bitmapSource'
import { printerConfig } from '../../helpers/factories'

const image: ImageObj = { id: 'img', type: 'image', x: 2, y: 3, w: 20, h: 10, rotation: 0, src: 'data:image/png;base64,AAAA' }
const barcode: BarcodeObj = {
  id: 'bar', type: 'barcode', x: 1, y: 20, w: 20, h: 8, rotation: 0,
  symbology: 'code128', showText: false, source: { kind: 'constant', value: '123' }
}

function sceneWith(primitives: ResolvedPrintScene['primitives']): ResolvedPrintScene {
  return { widthMm: 60, heightMm: 40, labelIndex: 1, copy: 1, primitives } as unknown as ResolvedPrintScene
}

describe('原生 GDI 彩色图片', () => {
  it('图片操作携带彩色 PNG，条码和普通位图仍只走单色', async () => {
    vi.mocked(objectToColorPng).mockClear()
    vi.mocked(objectToMonoBitmap).mockClear()
    const scene = sceneWith([
      { kind: 'image', object: image, labelIndex: 1, context: {} },
      { kind: 'barcode', object: barcode, labelIndex: 1, context: {} }
    ] as unknown as ResolvedPrintScene['primitives'])
    const job = await buildGdiPrintJob([{ scene, copies: 1 }], printerConfig({ printerName: 'Test', dpi: 203 }), { widthMm: 60, heightMm: 40 })
    expect(job.pages[0].ops[0]).toMatchObject({ kind: 'image', colorDataUrl: color.dataUrl, xMm: 2, yMm: 3 })
    expect(job.pages[0].ops[1]).toMatchObject({ kind: 'image' })
    expect(job.pages[0].ops[1]).not.toHaveProperty('colorDataUrl')
    expect(objectToColorPng).toHaveBeenCalledTimes(1)
    expect(objectToMonoBitmap).toHaveBeenCalledTimes(2)
  })

  it('彩色渲染失败或裁剪为空时不带彩色数据，退回单色位图', async () => {
    vi.mocked(objectToColorPng).mockResolvedValueOnce(null)
    const scene = sceneWith([{ kind: 'image', object: image, labelIndex: 1, context: {} }] as unknown as ResolvedPrintScene['primitives'])
    const job = await buildGdiPrintJob([{ scene, copies: 1 }], printerConfig({ printerName: 'Test', dpi: 203 }), { widthMm: 60, heightMm: 40 })
    expect(job.pages[0].ops[0].kind).toBe('image')
    expect(job.pages[0].ops[0]).not.toHaveProperty('colorDataUrl')
  })
})
