import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('PDF417 纠错 8 + 3 列自动放宽列数后仍保持正常宽高比，不会被压成细条', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-pdf417-shape-'))
  const path = join(dir, 'pdf417.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'PDF417形状', widthMm: 100, heightMm: 80,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 30, rotation: 0,
        symbology: 'pdf417', showText: false, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 3, eclevel: '8', pdf417Rows: 3, pdf417Columns: 3 },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const box = await w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')!
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      let minX = canvas.width, maxX = -1, minY = canvas.height, maxY = -1
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4
          if (data[i + 3] > 128 && 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 128) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      return { width: maxX - minX + 1, height: maxY - minY + 1 }
    })
    expect(box.width).toBeGreaterThan(0)
    // 修复前把 height 误传给 BWIPP，宽高比约 7.4（被压成细条）；按层数/列数自然尺寸后约 2:1。
    expect(box.width / box.height).toBeGreaterThan(1.6)
    expect(box.width / box.height).toBeLessThan(2.6)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
