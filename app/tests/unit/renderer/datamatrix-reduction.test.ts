// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { dmFrameModuleDots } from '@/features/object-properties/qrFrame'
import { dmReductionLadder, dmReductionDots } from '@shared/print/barcodeXSize'
import type { BarcodeObj } from '@shared/domain/objects'
import { barcodeImageWithMeta, barcodeToDataURLEx, renderBarcodeCanvasAtDpi } from '@/editor/barcode'

vi.mock('bwip-js', () => import('bwip-js/browser'))

const value = '12345678'
const bar: BarcodeObj = {
  id: 'dm', type: 'barcode', symbology: 'datamatrix', showText: false,
  x: 0, y: 0, rotation: 0, w: 22, h: 22, source: { kind: 'constant', value },
  barcodeOptions: { dmVersion: '16x16', xSizeMil: 25 }
}

it.each([203, 300, 600])('shows only distinct printable DM reductions at %i dpi', async dpi => {
  const dots = Math.round(20 * dpi / 1000)
  const ladder = dmReductionLadder(dots, dpi)
  if (dpi === 203) expect(ladder).toEqual([0, 5])
  let previous = Infinity
  let lastCut = -1
  for (const mil of ladder) {
    const cut = dmReductionDots(mil, dots, dpi)
    expect(cut).toBeGreaterThan(lastCut)
    lastCut = cut
    const { canvas } = await renderBarcodeCanvasAtDpi({
      ...bar, barcodeOptions: { ...bar.barcodeOptions, xSizeMil: 20 }, reductionMm: Math.round(mil * 2.54) / 100
    }, value, dpi)
    const count = ink(canvas)
    expect(count).toBeLessThan(previous)
    previous = count
  }
})

it('uses the printed module size for fixed and rectangular DM frames', async () => {
  const fixed = { ...bar, w: 8, h: 8, barcodeOptions: { xSizeFixed: true, dmVersion: '16x16' } }
  expect(await dmFrameModuleDots(fixed, value, 203.2)).toBe(4)
  const rect = { ...bar, h: 6, barcodeOptions: { dmVersion: '8x18' } }
  const dots = await dmFrameModuleDots(rect, value, 203.2)
  expect(dots).toBeGreaterThan(0)
  const { symbolWidthPx } = await renderBarcodeCanvasAtDpi(rect, value, 203.2)
  expect(dots).toBe(Math.round(symbolWidthPx / 18))
})

function ink(canvas: HTMLCanvasElement) {
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
  let count = 0
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128 && pixels[i + 3] > 0) count++
  return count
}

describe.each([203, 300, 600])('Data Matrix reduction at %i dpi', dpi => {
  it('removes inside-corner remnants without erasing connected ink', async () => {
    const render = async (reductionMm: number) => {
      const { canvas } = await renderBarcodeCanvasAtDpi({ ...bar, reductionMm }, value, dpi)
      return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    }
    const plain = await render(0)
    const { width, height } = plain
    for (const reductionMm of [0.13, 0.25]) {
      const reduced = await render(reductionMm)
      const cut = Math.round(reductionMm * dpi / 25.4)
      const before = Math.floor(cut / 2)
      const after = cut - before
      // Independent reference: the full rectangular neighbourhood must be black.
      let mismatches = 0
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let black = x >= before && y >= before && x + after < width && y + after < height
          for (let dy = -before; black && dy <= after; dy++) {
            for (let dx = -before; dx <= after; dx++) {
              if (plain.data[((y + dy) * width + x + dx) * 4] > 127) {
                black = false
                break
              }
            }
          }
          if (black !== (reduced.data[(y * width + x) * 4] < 128)) mismatches++
        }
      }
      expect(mismatches).toBe(0)
    }
  })

  it('reduces ink without changing module pitch, canvas size or finder continuity', async () => {
    const render = (reductionMm: number) => renderBarcodeCanvasAtDpi({ ...bar, reductionMm, backgroundTransparent: true }, value, dpi)
    const plain = await render(0)
    const reduced = await render(0.13)
    const more = await render(0.25)
    expect(reduced.symbolWidthPx).toBe(plain.symbolWidthPx)
    expect(reduced.symbolHeightPx).toBe(plain.symbolHeightPx)
    expect(ink(reduced.canvas)).toBeLessThan(ink(plain.canvas))
    expect(ink(more.canvas)).toBeLessThan(ink(reduced.canvas))
    const pitch = plain.symbolWidthPx / 16
    const cut = Math.round(0.13 * dpi / 25.4)
    const ctx = reduced.canvas.getContext('2d')!
    const start = Math.floor(cut / 2)
    const width = reduced.canvas.width - cut
    const bottom = ctx.getImageData(start, reduced.canvas.height - Math.ceil(pitch / 2), width, 1).data
    expect(bottom.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true)
    const top = ctx.getImageData(0, Math.floor(pitch / 2), pitch, 1).data
    expect(top.filter((v, i) => i % 4 === 3 && v === 255).length).toBe(pitch - cut)
  })
})

it('keeps more than half a module on small rectangular symbols', async () => {
  const render = (reductionMm: number) => renderBarcodeCanvasAtDpi({
    ...bar, h: 6, barcodeOptions: { dmVersion: '8x18' }, reductionMm
  }, value, 203)
  const plain = await render(0)
  const reduced = await render(0.13)
  expect(ink(reduced.canvas)).toBeLessThan(ink(plain.canvas))
  expect(ink((await render(1)).canvas)).toBe(ink(reduced.canvas))
})

it('uses reduction in both the editor and PNG export', async () => {
  const opts = { barcodeOptions: bar.barcodeOptions, widthMm: 12, renderDpi: 203, showText: false, dpi: 300, marginMm: 1 }
  const preview = (reductionMm: number) => barcodeImageWithMeta(bar.symbology, value, 12, { ...opts, reductionMm })
  const original = await preview(0)
  const reduced = await preview(0.13)
  expect(reduced.symbolWidthPx).toBe(original.symbolWidthPx)
  expect(reduced.url === original.url).toBe(false)
  const png = (reductionMm: number) => barcodeToDataURLEx(bar.symbology, value, 12, { ...opts, reductionMm })
  expect(await png(0) === await png(0.13)).toBe(false)
})
