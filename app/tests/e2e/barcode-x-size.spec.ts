import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

interface Transform { left: number; top: number; width: number; height: number; scaleX: number; scaleY: number; zoom?: number; originX?: string; originY?: string }

async function readTransform(page: Page): Promise<Transform> {
  const locator = page.locator('[data-active-fabric-transform]').first()
  await locator.waitFor({ state: 'attached', timeout: 10_000 })
  return JSON.parse((await locator.getAttribute('data-active-fabric-transform')) ?? '{}') as Transform
}

function boxOf(t: Transform, canvasBox: { x: number; y: number }) {
  const z = t.zoom ?? 1
  const wpx = t.width * (t.scaleX ?? 1)
  const hpx = t.height * (t.scaleY ?? 1)
  const offX = t.originX === 'center' ? 0 : t.originX === 'right' ? -wpx / 2 : wpx / 2
  const offY = t.originY === 'center' || t.originY === 'middle' ? 0 : t.originY === 'bottom' ? -hpx / 2 : hpx / 2
  return { cx: canvasBox.x + (t.left + offX) * z, cy: canvasBox.y + (t.top + offY) * z, wpx: wpx * z, hpx: hpx * z }
}

test('拖动条码右边缘后，属性页 X 尺寸跟着变', async () => {
  const launched = await launchApp()
  const w = launched.window
  try {
    await w.locator('[data-testid="toolbar"] button[title="新建标签模版"]').click()
    await w.locator('[data-testid="new-label-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="new-label-select"]').click()
    await expect(w.locator('[data-testid="toolbar"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-tool="barcode"]').click()
    const canvas = w.locator('canvas').first()
    for (let attempt = 0; attempt < 3; attempt++) {
      await canvas.click({ position: { x: 220, y: 200 }, force: true })
      await w.waitForTimeout(600)
      if (await w.locator('[data-active-fabric-transform]').count()) break
    }
    await w.waitForTimeout(400)

    const readX = async (): Promise<string> => {
      await w.keyboard.press('Alt+Enter')
      await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
      await w.locator('[data-testid="object-props-tab-barcode"]').click()
      const value = await w.locator('[data-testid="barcode-x-size"]').inputValue()
      await w.locator('[data-testid="object-props-cancel"]').click()
      await expect(w.locator('[data-testid="object-props-dialog"]')).toBeHidden({ timeout: 10_000 })
      return value
    }
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const b0 = boxOf(await readTransform(w), canvasBox)
    const row = w.locator('[data-testid="layer-object-row"]').first()
    const beforeW = Number(await row.getAttribute('data-object-w'))
    const handleX = b0.cx + b0.wpx / 2
    await w.mouse.move(handleX, b0.cy)
    await w.mouse.down()
    await w.mouse.move(handleX + 200, b0.cy, { steps: 8 })
    await w.mouse.up()
    await w.waitForTimeout(700)

    if (!(await w.locator('[data-active-fabric-transform]').count())) {
      await w.mouse.click(b0.cx, b0.cy)
      await w.waitForTimeout(400)
    }
    const after = await readX()
    const afterW = Number(await row.getAttribute('data-object-w'))
    // 新建条码默认 10.00 mil；横向拉宽后属性页 X 应跟着变大。
    expect(afterW).toBeGreaterThan(beforeW)
    expect(parseFloat(after)).toBeGreaterThan(10)
  } finally {
    await launched.close()
  }
})

test('拉伸过的条码改 X 尺寸后，显示宽度重新跟着 X 走', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-xsize-'))
  const path = join(dir, 'x.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: 'X尺寸',
      widthMm: 60,
      heightMm: 30,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 15, rotation: 0,
        symbology: 'code128', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left', barcodeStretch: true,
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0 },
        source: { kind: 'constant', value: 'ABC123' }
      }]
    }
  }, null, 2), 'utf8')

  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const bbox = () => w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let minX = canvas.width, maxX = -1
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4
          if (data[i + 3] > 128 && 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 128) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
          }
        }
      }
      return { minX, maxX, width: maxX - minX + 1 }
    })
    const before = await bbox()
    await w.screenshot({ path: 'test-results/xsize-before.png' })

    await w.locator('[data-testid="layer-object-row"]').first().click()
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await w.locator('[data-testid="barcode-x-size"]').selectOption('19.70 mil')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(1000)
    const after = await bbox()
    await w.screenshot({ path: 'test-results/xsize-after.png' })
    expect(after?.width ?? 0).not.toBe(before?.width ?? 0)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('属性页改 X 尺寸后对象框宽和顶部标尺选区跟着实际条码宽度更新', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-xsize-frame-'))
  const path = join(dir, 'xframe.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'X尺寸框', widthMm: 100, heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 22.18, h: 18, rotation: 0,
        symbology: 'code128', showText: false, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMil: 10, xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0 },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-testid="layer-object-row"]').first()
    await row.click()
    const beforeW = Number(await row.getAttribute('data-object-w'))
    const bandWidth = () => w.locator('[data-testid="ruler-x-selection"]').evaluate((el) => parseFloat((el as HTMLElement).style.width))
    const beforeBand = await bandWidth()
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await w.locator('[data-testid="barcode-x-size"]').selectOption('19.70 mil')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(1000)

    const afterW = Number(await row.getAttribute('data-object-w'))
    const afterBand = await bandWidth()
    expect(afterW).toBeGreaterThan(beforeW * 1.8)
    expect(afterW).toBeLessThan(beforeW * 2.2)
    // 标尺选区与对象框一起变宽（修复前对象框/选区停在旧宽度）。
    expect(afterBand).toBeGreaterThan(beforeBand * 1.8)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
