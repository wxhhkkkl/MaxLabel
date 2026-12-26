import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

async function openBarcodeProps(page: Page): Promise<void> {
  await page.locator('[data-testid="layer-object-row"]').first().click()
  // 关过一次属性框后 canvas 需要重新获得焦点，Alt+Enter 才会被画布快捷键处理。
  await page.locator('canvas').first().click({ position: { x: 120, y: 120 }, force: true })
  await page.waitForTimeout(200)
  await page.keyboard.press('Alt+Enter')
  await expect(page.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-barcode"]').click()
}

test('ITF14 方框：左右竖条不占空白区，空白区随属性变化', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-itf14-'))
  const path = join(dir, 'itf14.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'ITF14保护框', widthMm: 60, heightMm: 30,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 20, rotation: 0,
        symbology: 'itf14', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: {
          xSizeMil: 10, xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0.2,
          itf14Check: true, itf14BearerMode: 'box', itf14BearerRatio: 5, itf14QuietRatio: 5
        },
        source: { kind: 'constant', value: '00012345678905' }
      }]
    }
  }, null, 2), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)

    const measure = () => w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')
      if (!context) return { rows: 0, blank: 0 }
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      const dark = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4
        return data[i + 3] > 128 && 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 128
      }
      let rows = 0
      let bestRuns = 0
      let blank = 0
      for (let y = 0; y < canvas.height; y += 1) {
        let run = 0
        let longest = 0
        let runs = 0
        let previous = false
        let firstRunEnd = -1
        let secondRunStart = -1
        for (let x = 0; x < canvas.width; x += 1) {
          const current = dark(x, y)
          if (current) {
            run += 1
            if (run > longest) longest = run
            if (!previous) {
              runs += 1
              if (runs === 2) secondRunStart = x
            }
          } else {
            if (previous && runs === 1) firstRunEnd = x
            run = 0
          }
          previous = current
        }
        if (longest > 80) rows += 1
        if (runs > bestRuns && firstRunEnd >= 0 && secondRunStart > firstRunEnd) {
          bestRuns = runs
          blank = secondRunStart - firstRunEnd
        }
      }
      return { rows, blank }
    })

    const before = await measure()
    expect(before.rows).toBeGreaterThan(0)
    expect(before.blank).toBeGreaterThan(0)

    await openBarcodeProps(w)
    await w.locator('[data-testid="itf14-bearer-ratio"]').selectOption('10')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const thicker = await measure()
    // 粗细变大，但左右竖条画在空白区外侧，空白宽度不变。
    expect(thicker.rows).toBeGreaterThan(before.rows)
    expect(Math.abs(thicker.blank - before.blank)).toBeLessThanOrEqual(2)

    await openBarcodeProps(w)
    await w.locator('[data-testid="itf14-quiet-ratio"]').selectOption('2')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const narrower = await measure()
    expect(narrower.blank).toBeLessThan(before.blank)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('新建/未配置保护框的 ITF14 默认显示方框', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-itf14-default-'))
  const path = join(dir, 'itf14-default.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'ITF14默认方框', widthMm: 60, heightMm: 30,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 20, rotation: 0,
        symbology: 'itf14', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0 },
        source: { kind: 'constant', value: '00012345678905' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await openBarcodeProps(w)
    await expect(w.locator('[data-testid="itf14-bearer"]')).toHaveValue('box')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
