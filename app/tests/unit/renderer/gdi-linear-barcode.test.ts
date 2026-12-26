// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { BarcodeObj } from '@shared/domain/objects'
import type { MonoBitmap } from '@shared/domain/units'
import type { ResolvedPrintPrimitive, ResolvedPrintScene } from '@shared/print/scene'
import { objectToMonoBitmap } from '@/print/bitmapSource'
import { barcodeImageWithMeta, barcodeToDataURLEx, loadBwip, renderBarcodeCanvasAtDpi, toBwipOptions } from '@/editor/barcode'

vi.mock('bwip-js', () => import('bwip-js/browser'))

it('Code 93 always encodes C and K without changing the payload', async () => {
  const bwip = await loadBwip()
  for (const options of [undefined, { barcodeOptions: {} }]) {
    const text = 'ABC-123'
    const [raw] = bwip.raw({ bcid: 'code93', text, ...toBwipOptions('code93', text, options) }) as Array<{ sbs: number[] }>
    // C and K immediately precede the stop and termination bar.
    expect(raw.sbs.join('')).toBe('1111412111132112122113111211311112131113121114111111231113211111411')
  }
})

function render(symbology: 'ean13' | 'upca', dpi: number, rotation: number) {
  const value = symbology === 'ean13' ? '5901234123457' : '123456789012'
  const object: BarcodeObj = {
    id: 'bar', type: 'barcode', symbology, x: 30, y: 35, w: 32, h: 13, rotation,
    showText: true, fontSize: 8, source: { kind: 'constant', value }, barcodeOptions: { xSizeMm: 0.254 }
  }
  const primitive = { kind: 'barcode', object, value, labelIndex: 1, context: {} } as ResolvedPrintPrimitive
  const scene: ResolvedPrintScene = { widthMm: 100, heightMm: 100, labelIndex: 1, copy: 1, primitives: [primitive] }
  return objectToMonoBitmap(primitive, dpi, scene, undefined, undefined, true)
}

function ink(b: MonoBitmap, x: number, y: number) {
  return Boolean(b.bytes[y * b.bytesPerRow + (x >> 3)] & (128 >> (x & 7)))
}

describe.each([203, 300])('GDI linear barcode at %i dpi', dpi => {
  it.each(['ean13', 'upca'] as const)('%s keeps 95 whole modules with text', async type => {
    const b = await render(type, dpi, 0)
    const row = Array.from({ length: b.width }, (_, x) => ink(b, x, 5) ? '1' : '0').join('')
    const bars = row.replace(/^0+|0+$/g, '')
    const dots = Math.round(dpi / 100)
    expect(bars.length).toBe(95 * dots)
    expect(bars.match(/1+|0+/g)?.every(run => run.length % dots === 0)).toBe(true)
  })

  it('rotates the complete symbol and text pixel for pixel', async () => {
    let prev = await render('ean13', dpi, 0)
    for (const angle of [90, 180, -90]) {
      const next = await render('ean13', dpi, angle)
      expect([next.width, next.height]).toEqual([prev.height, prev.width])
      let changed = 0
      for (let y = 0; y < prev.height; y++) {
        for (let x = 0; x < prev.width; x++) {
          if (ink(prev, x, y) !== ink(next, prev.height - 1 - y, x)) changed++
        }
      }
      expect(changed).toBe(0)
      const dpm = dpi / 25.4
      expect(Math.abs((next.originXMm! - 46 + prev.originYMm! - 41.5) * dpm + prev.height)).toBeLessThanOrEqual(1)
      expect(Math.abs((next.originYMm! - 41.5 - prev.originXMm! + 46) * dpm)).toBeLessThanOrEqual(1)
      prev = next
    }
  })
})

it.each([
  ['ean13', '5901234123457'], ['ean8', '12345670'], ['upca', '123456789012'], ['upce', '123456']
] as const)('%s preserves the complete quiet zone and outside digits at the label edge', async (symbology, value) => {
  const object: BarcodeObj = {
    id: 'bar', type: 'barcode', symbology, x: 0, y: 0, w: 50, h: 17, rotation: 0, showText: true,
    fontSize: 2, source: { kind: 'constant', value }, barcodeOptions: { xSizeMm: 0.375 }
  }
  const dpi = 203.2
  const { canvas, symbolLeftPx } = await renderBarcodeCanvasAtDpi(object, value, dpi)
  expect(symbolLeftPx).toBeGreaterThan(0)
  const fixed = await renderBarcodeCanvasAtDpi({ ...object, barcodeOptions: { xSizeFixed: true } }, value, dpi)
  expect(fixed.canvas.width).toBe(400)
  expect(fixed.symbolLeftPx).toBeGreaterThan(0)
  expect(fixed.symbolLeftPx + fixed.symbolWidthPx).toBeLessThan(400)
  for (const barcodeAlign of [undefined, 'left', 'center', 'right'] as const) {
    const primitive = { kind: 'barcode', object: { ...object, barcodeAlign }, value, labelIndex: 1, context: {} } as ResolvedPrintPrimitive
    const scene = { widthMm: 100, heightMm: 100, labelIndex: 1, copy: 1, primitives: [primitive] }
    const bitmap = await objectToMonoBitmap(primitive, dpi, scene, undefined, undefined, true)
    const extra = 400 - canvas.width
    expect(bitmap.originXMm! * 8).toBe(barcodeAlign === 'right' ? extra : barcodeAlign === 'center' ? Math.round(extra / 2) : 0)
    expect(bitmap.width).toBe(canvas.width)
  }
})

describe('EAN/UPC digit placement between guards', () => {
  it.each([
    ['ean13', '5901234123457', 95, [3, 50], 6],
    ['ean8', '12345670', 67, [3, 36], 4],
    ['upca', '123456789012', 95, [10, 50], 5],
    ['upce', '123456', 51, [3], 6]
  ] as const)('%s fills every digit cell when stretched', async (symbology, value, modules, starts, count) => {
    let previousHeight = 0
    for (const dots of [2, 4]) {
      const bar: BarcodeObj = {
        id: 'test', type: 'barcode', symbology, showText: true, x: 0, y: 0, rotation: 0,
        w: modules * dots / 8, h: 20, barcodeStretch: true, fontSize: 2,
        source: { kind: 'constant', value }
      }
      const { canvas, symbolHeightPx, symbolLeftPx } = await renderBarcodeCanvasAtDpi(bar, value, 203.2)
      const ctx = canvas.getContext('2d')!
      const height = canvas.height - symbolHeightPx
      expect(height).toBeGreaterThan(previousHeight)
      previousHeight = height
      const pitch = 7 * dots
      for (const start of starts) {
        for (let i = 0; i < count; i++) {
          const x = symbolLeftPx + start * dots + i * pitch
          const { data } = ctx.getImageData(x, symbolHeightPx, pitch, height)
          const columns = new Set<number>()
          for (let p = 0; p < data.length; p += 4) {
            if (data[p] < 128) columns.add((p / 4) % pitch)
          }
          const left = Math.min(...columns)
          const right = Math.max(...columns)
          expect(right - left + 1).toBeGreaterThan(pitch * 0.3)
          expect(Math.abs(left + right + 1 - pitch)).toBeLessThanOrEqual(4)
        }
      }
      const png = await barcodeToDataURLEx(symbology, value, bar.h, {
        humanTextStyle: bar, widthMm: bar.w, showText: true, marginMm: 0, dpi: 203.2
      })
      expect(png).toBe(canvas.toDataURL())
    }
  })
})

describe.each([203, 300])('EAN/UPC addon spacing at %i dpi', dpi => {
  it.each([
    ['ean13', '5901234123457', 95], ['ean8', '12345670', 67],
    ['upca', '123456789012', 95], ['upce', '123456', 51]
  ] as const)('%s keeps the main bars and digits aligned with and without an addon', async (symbology, value, modules) => {
    const bar: BarcodeObj = {
      id: 'addon', type: 'barcode', symbology, showText: true, x: 0, y: 0, rotation: 0,
      w: 50, h: 17, source: { kind: 'constant', value }
    }
    const plain = await renderBarcodeCanvasAtDpi(bar, value, dpi)
    const dots = plain.symbolWidthPx / modules
    for (const eanAddon of ['2', '5'] as const) {
      const extra = '12345'.slice(0, Number(eanAddon))
      const { canvas, symbolHeightPx, symbolLeftPx } = await renderBarcodeCanvasAtDpi(
        { ...bar, barcodeOptions: { eanAddon } }, value + ' ' + extra, dpi
      )
      expect(canvas.height).toBe(plain.canvas.height)
      const ctx = canvas.getContext('2d')!
      const row = ctx.getImageData(symbolLeftPx, symbolHeightPx - 1, plain.symbolWidthPx, 1)
      const reference = plain.canvas.getContext('2d')!.getImageData(plain.symbolLeftPx, plain.symbolHeightPx - 1, plain.symbolWidthPx, 1)
      expect(row.data).toEqual(reference.data)
      const addonStart = symbolLeftPx + (modules + 9) * dots
      const bars = ctx.getImageData(symbolLeftPx + modules * dots, Math.floor(symbolHeightPx * 0.7), 10 * dots, 1).data
      const firstBar = Array.from({ length: 10 * dots }, (_, i) => bars[i * 4]).findIndex(v => v < 128)
      expect(firstBar).toBe(9 * dots)
      const width = (eanAddon === '2' ? 20 : 47) * dots
      const pixels = ctx.getImageData(addonStart, 0, width, symbolHeightPx).data
      const rows = Array.from({ length: symbolHeightPx }, (_, y) =>
        pixels.subarray(y * width * 4, (y + 1) * width * 4).some(v => v < 128) ? '1' : '0'
      ).join('')
      const gap = rows.match(/^0*1+(0+)1+$/)?.[1]
      expect(gap?.length).toBeGreaterThan(0)
      expect(gap?.length).toBeLessThanOrEqual(dots + 1)
    }
  })
})

describe('five-digit addon guard continuity', () => {
  function expectConnected(canvas: HTMLCanvasElement, left: number, width: number, modules: number, guards: number[]) {
    const ctx = canvas.getContext('2d')!
    for (const index of guards) {
      const x = left + Math.floor((index + 0.5) * width / (modules + 9 + 47))
      const pixels = ctx.getImageData(x, 0, 1, canvas.height).data
      const column = Array.from({ length: canvas.height }, (_, y) => pixels[y * 4] < 128 ? '1' : '0').join('')
      expect(column).toMatch(/^1+0*$/)
    }
  }

  it('connects the start, middle and end guards in the 203 dpi editor preview', async () => {
    const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    const result = await barcodeImageWithMeta('ean13', '5901234123457 12345', 17, {
      renderDpi: 203, showText: true, humanTextStyle: { fontSize: 2 }, barcodeOptions: { eanAddon: '5' }
    })
    const canvas = encode.mock.contexts.at(-1) as HTMLCanvasElement
    expectConnected(canvas, result.symbolLeftPx, result.symbolWidthPx, 95, [0, 2, 46, 48, 92, 94])
  })

  it('connects the guards on stretched EAN-8 at 300 dpi', async () => {
    const value = '12345670 12345'
    const result = await renderBarcodeCanvasAtDpi({
      id: 'stretched', type: 'barcode', symbology: 'ean8', x: 0, y: 0, rotation: 0, w: 80, h: 17,
      showText: true, barcodeStretch: true, barcodeOptions: { eanAddon: '5' }, source: { kind: 'constant', value }
    }, value, 300)
    expectConnected(result.canvas, result.symbolLeftPx, result.symbolWidthPx, 67, [0, 2, 32, 34, 64, 66])
  })
})
