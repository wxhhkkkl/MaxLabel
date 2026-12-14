import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('EAN-8 2 位附加码：1234567890 → 主码 12345670 + 附加码 90', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean8-addon-'))
  const path = join(dir, 'ean8.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'EAN8附加码', widthMm: 60, heightMm: 30,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 18, rotation: 0,
        symbology: 'ean8', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0.2, eanAddon: '2' },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }, null, 2), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await expect(w.locator('[data-testid="layer-object-row"]')).toBeVisible({ timeout: 10_000 })
    await w.waitForTimeout(800)
    const ink = await w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')
      if (!context) return { main: false, addon: false }
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      const dark = (x0: number, x1: number, y0: number, y1: number) => {
        for (let y = y0; y < y1; y += 1) {
          for (let x = x0; x < x1; x += 1) {
            const index = (y * canvas.width + x) * 4
            const luminance = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2]
            if (luminance < 128 && data[index + 3] > 128) return true
          }
        }
        return false
      }
      return { main: dark(40, 220, 30, 200), addon: dark(230, 330, 25, 160) }
    })
    expect(ink.main).toBe(true)
    expect(ink.addon).toBe(true)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
