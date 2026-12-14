import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('RSS 类型七档、分隔符 1X-10X 仅层排类、扩展式/层排扩展式可渲染', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-rss-'))
  const path = join(dir, 'rss.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'RSS', widthMm: 80, heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 74, h: 25, rotation: 0,
        symbology: 'databaromni', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0.2, rssGs1: true, rssType: 'omni', rssSep: 10 },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }, null, 2), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.locator('[data-testid="layer-object-row"]').first().click()
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    const type = w.locator('[data-testid="rss-type"]')
    expect(await type.locator('option').allTextContents()).toEqual(['全向式', '截短式', '层排式', '全向层排式', '限定式', '扩展式', '层排扩展式'])
    await type.selectOption('stacked')
    await expect(w.locator('[data-testid="rss-separator"]')).toBeVisible()
    expect(await w.locator('[data-testid="rss-separator"] option').allTextContents()).toEqual(Array.from({ length: 10 }, (_, i) => `${i + 1}X`))
    await type.selectOption('omni')
    await expect(w.locator('[data-testid="rss-separator"]')).toHaveCount(0)
    await type.selectOption('expanded')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const inkCount = () => w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')
      if (!context) return 0
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      let count = 0
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128 && data[i] < 128) count += 1
      return count
    })
    expect(await inkCount()).toBeGreaterThan(0)

    await w.locator('[data-testid="layer-object-row"]').first().click()
    await w.locator('canvas').first().click({ position: { x: 120, y: 120 }, force: true })
    await w.waitForTimeout(200)
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    const type2 = w.locator('[data-testid="rss-type"]')
    await type2.selectOption('expandedstacked')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    expect(await inkCount()).toBeGreaterThan(0)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
