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

test('PDF417 条宽比 3X→9X：条宽与层高按比例放大，对象框跟随', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-pdf417-w2n-'))
  const path = join(dir, 'pdf417.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'PDF417条宽比', widthMm: 100, heightMm: 80,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 20, h: 15, rotation: 0,
        symbology: 'pdf417', showText: false, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 3 },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }, null, 2), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-testid="layer-object-row"]').first()
    const beforeW = Number(await row.getAttribute('data-object-w'))
    const beforeH = Number(await row.getAttribute('data-object-h'))
    await openBarcodeProps(w)
    const ratio = w.locator('[data-testid="barcode-w2n"]')
    await expect(ratio).toHaveValue('3')
    await ratio.selectOption('9')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(beforeW * 3, 1)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(beforeH * 3, 1)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
