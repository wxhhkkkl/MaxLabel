import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

async function openBarcodeProps(page: Page): Promise<void> {
  await page.locator('[data-testid="layer-object-row"]').first().click()
  await page.locator('canvas').first().click({ position: { x: 120, y: 120 }, force: true })
  await page.waitForTimeout(200)
  await page.keyboard.press('Alt+Enter')
  await expect(page.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-barcode"]').click()
}

test('PDF417 压缩模式可选 自动/文本/字节/数字', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-pdf417-comp-'))
  const path = join(dir, 'pdf417.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'PDF417压缩', widthMm: 60, heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 30, rotation: 0,
        symbology: 'pdf417', showText: false, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254 },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }, null, 2), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await openBarcodeProps(w)
    const compaction = w.locator('[data-testid="pdf417-compaction"]')
    await expect(compaction).toBeVisible()
    expect(await compaction.locator('option').allTextContents()).toEqual(['自动（编码器选择）', '文本 Text', '字节 Byte', '数字 Numeric'])
    await expect(compaction).toHaveValue('auto')
    await compaction.selectOption('numeric')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const ink = await w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')
      if (!context) return 0
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      let count = 0
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128 && data[i] < 128) count += 1
      return count
    })
    expect(ink).toBeGreaterThan(0)

    await openBarcodeProps(w)
    await expect(w.locator('[data-testid="pdf417-compaction"]')).toHaveValue('numeric')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
