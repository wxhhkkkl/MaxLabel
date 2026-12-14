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

async function objectSize(page: Page): Promise<{ w: number; h: number }> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  return {
    w: Number(await row.getAttribute('data-object-w')),
    h: Number(await row.getAttribute('data-object-h'))
  }
}

async function openBarcodeProps(page: Page): Promise<void> {
  const row = page.locator('[data-testid="layer-object-row"]').first()
  // 图层行是「再点一次取消选中」的开关；已经选中时不要再点，否则会把选中清掉。
  if ((await row.getAttribute('data-selected')) !== 'true') await row.click()
  // 对象可能只有 3mm，固定像素点容易点空；按当前选中框的中心点回点一次。
  const canvas = page.locator('canvas').first()
  const canvasBox = await canvas.boundingBox()
  if (canvasBox) {
    const b = boxOf(await readTransform(page), canvasBox)
    await page.mouse.click(b.cx, b.cy)
  }
  await page.waitForTimeout(150)
  await page.keyboard.press('Alt+Enter')
  await expect(page.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-barcode"]').click()
}

test('Data Matrix 按 X 尺寸缩放、改框/拖动时按打印点阶梯吸附', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-dmx-'))
  const path = join(dir, 'dm.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'DM X', widthMm: 60, heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 3, h: 3, rotation: 0,
        symbology: 'datamatrix', showText: false, fontFamily: 'Arial', fontSize: 2.8,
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
    await w.waitForTimeout(800)
    // 12 模组 × 10mil（203dpi 取整 2 点/模组）= 3mm。
    expect((await objectSize(w)).w).toBeCloseTo(3, 1)
    expect((await objectSize(w)).h).toBeCloseTo(3, 1)

    await openBarcodeProps(w)
    // 改 X：12 模组 × 19.70mil（4 点/模组）= 6mm。
    await w.locator('[data-testid="barcode-x-size"]').selectOption('19.70 mil')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    expect((await objectSize(w)).w).toBeCloseTo(6, 1)
    expect((await objectSize(w)).h).toBeCloseTo(6, 1)

    // 改对象框：10mm / 12 模组 → 7 点/模组，框收成 10.51mm，X 同步到 7 点。
    await openBarcodeProps(w)
    await w.locator('[data-testid="object-props-tab-general"]').click()
    const widthInput = w.locator('[data-testid="obj-general-extension"] input').first()
    await widthInput.fill('10')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    expect((await objectSize(w)).w).toBeCloseTo(10.51, 1)
    expect((await objectSize(w)).h).toBeCloseTo(10.51, 1)

    // 拖角放大：松开后框仍为正方形，且 X 落在打印机整数点上。
    await w.locator('[data-testid="layer-object-row"]').first().click()
    const canvas = w.locator('canvas').first()
    await canvas.click({ position: { x: 120, y: 120 }, force: true })
    await w.waitForTimeout(200)
    const canvasBox = await canvas.boundingBox()
    if (!canvasBox) throw new Error('no canvas')
    const b = boxOf(await readTransform(w), canvasBox)
    await w.mouse.move(b.cx + b.wpx / 2, b.cy + b.hpx / 2)
    await w.mouse.down()
    await w.mouse.move(b.cx + b.wpx / 2 + 80, b.cy + b.hpx / 2 + 80, { steps: 8 })
    await w.mouse.up()
    await w.waitForTimeout(800)

    const after = await objectSize(w)
    expect(after.w).toBe(after.h)
    expect(after.w).toBeGreaterThan(10.6)

    await openBarcodeProps(w)
    const label = await w.locator('[data-testid="barcode-x-size"]').inputValue()
    const mil = parseFloat(label)
    expect(mil).toBeGreaterThan(0)
    // 吸附后的 X 必须是整数个打印点（203dpi）。
    const dots = (mil * 0.0254) * (203 / 25.4)
    expect(Math.abs(dots - Math.round(dots))).toBeLessThan(0.05)
    // 框宽 = 模组数 × X（12 模组）。
    expect(after.w).toBeCloseTo(12 * Math.round(dots) / (203 / 25.4), 1)

    // GS1 模式：FNC1 让 10 位数字从 12×12 变成 14×14，方框随模组数重算。
    await w.locator('[data-testid="barcode-gs1"]').check()
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.waitForTimeout(800)
    const gs1 = await objectSize(w)
    expect(gs1.w).toBeCloseTo(14 * Math.round(dots) / (203 / 25.4), 1)
    expect(gs1.h).toBeCloseTo(gs1.w, 1)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
