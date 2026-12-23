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

test('PDF417 没有码高，也不能直接拉高', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-pdf417-noh-'))
  const path = join(dir, 'pdf417.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'PDF417无码高', widthMm: 100, heightMm: 80,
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
    await w.locator('[data-testid="layer-object-row"]').first().click()
    await w.locator('canvas').first().click({ position: { x: 120, y: 120 }, force: true })
    await w.waitForTimeout(200)
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    expect(await w.locator('[data-testid="barcode-height"]').count()).toBe(0)

    // 层数 / 列数下拉固定向下展开，不再被系统弹成上拉。
    for (const [testId, option] of [['pdf417-rows', '5'], ['pdf417-columns', '7']] as const) {
      const trigger = w.locator(`[data-testid="${testId}-trigger"]`)
      await trigger.click()
      const list = w.locator(`[data-testid="${testId}-list"]`)
      await expect(list).toBeVisible()
      const triggerBox = await trigger.boundingBox()
      const listBox = await list.boundingBox()
      if (!triggerBox || !listBox) throw new Error('missing dropdown boxes')
      expect(listBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height - 1)
      await w.locator(`[data-testid="${testId}-option-${option}"]`).click()
      await expect(list).toHaveCount(0)
      await expect(w.locator(`[data-testid="${testId}"]`)).toHaveValue(option)
    }

    await w.locator('[data-testid="object-props-tab-general"]').click()
    // 常规页扩展也只剩宽度，高度被隐藏。
    expect(await w.locator('[data-testid="obj-general-extension"] input').count()).toBe(1)
    await w.locator('[data-testid="object-props-cancel"]').click()

    const row = w.locator('[data-testid="layer-object-row"]').first()
    const beforeH = Number(await row.getAttribute('data-object-h'))
    await w.locator('canvas').first().click({ position: { x: 120, y: 120 }, force: true })
    await w.waitForTimeout(200)
    const canvas = w.locator('canvas').first()
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const b = boxOf(await readTransform(w), canvasBox)
    const handleX = b.cx
    const handleY = b.cy + b.hpx / 2
    await w.mouse.move(handleX, handleY)
    await w.mouse.down()
    await w.mouse.move(handleX, handleY + 80, { steps: 8 })
    await w.mouse.up()
    await w.waitForTimeout(600)
    expect(Number(await row.getAttribute('data-object-h'))).toBeCloseTo(beforeH, 1)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
