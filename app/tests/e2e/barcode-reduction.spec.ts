import { test, expect, type Page } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/** 缩减量：上限 = 最细条宽 − 5mil，只缩黑条。 */
async function writeFixture(path: string, xSizeMil: number, mediaType: 0 | 1 | 2 = 1, symbology = 'code128'): Promise<void> {
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: '缩减量',
      widthMm: 60,
      heightMm: 30,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType },
      objects: [{
        id: 'bc',
        type: 'barcode',
        x: 3,
        y: 3,
        w: 50,
        h: 15,
        rotation: 0,
        symbology,
        showText: true,
        fontFamily: 'Arial',
        fontSize: 2.8,
        bold: false,
        italic: false,
        underline: false,
        strikeout: false,
        reverse: false,
        fontWidthScale: 1,
        charSpacing: 0,
        color: '#000000',
        backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: {
          xSizeMil,
          xSizeMm: xSizeMil * 0.0254,
          w2n: 2,
          humanPosition: 'below',
          humanAlign: 'center',
          humanOffsetMm: 0
        },
        source: { kind: 'constant', value: 'ABC123' }
      }]
    }
  }, null, 2), 'utf8')
}

async function openBarcodeProps(page: Page): Promise<void> {
  await openFixture(page)
  const row = page.locator('[data-testid="layer-object-row"]').first()
  await expect(row).toBeVisible({ timeout: 10_000 })
  await row.click()
  await page.keyboard.press('Alt+Enter')
  await expect(page.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
  await page.locator('[data-testid="object-props-tab-barcode"]').click()
}

async function darkPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
    const context = canvas.getContext('2d')
    if (!context) return 0
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] > 128 && 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2] < 128) count += 1
    }
    return count
  })
}

test('X=20mil（203dpi 实际 19.70）缩减阶梯 0/5/10，选 5mil 后黑条变窄', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-barcode-reduction-'))
  const path = join(dir, 'reduction.msdx')
  await writeFixture(path, 20)
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const before = await darkPixels(w)

    await w.locator('[data-testid="layer-object-row"]').first().click()
    await w.keyboard.press('Alt+Enter')
    await expect(w.locator('[data-testid="object-props-dialog"]')).toBeVisible({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()

    const reduction = w.locator('[data-testid="barcode-reduction"]')
    await expect(reduction).toBeVisible()
    expect(await reduction.locator('option').allTextContents()).toEqual(['0.00 mil', '5.00 mil', '10.00 mil'])
    await reduction.selectOption('5')
    await expect(reduction).toHaveValue('5')
    await w.locator('[data-testid="object-props-ok"]').click()

    await w.waitForTimeout(800)
    const after = await darkPixels(w)
    expect(after).toBeLessThan(before * 0.95)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('卷筒介质同样显示缩减量', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-barcode-reduction-'))
  const path = join(dir, 'reduction.msdx')
  await writeFixture(path, 15, 0)
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openBarcodeProps(w)
    const reduction = w.locator('[data-testid="barcode-reduction"]')
    await expect(reduction).toBeVisible()
    expect(await reduction.locator('option').allTextContents()).toEqual(['0.00 mil', '5.00 mil'])
    await reduction.selectOption('5')
    await expect(reduction).toHaveValue('5')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('X=15mil 在 203dpi（实际 14.78）阶梯为 0/5mil', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-barcode-reduction-'))
  const path = join(dir, 'reduction.msdx')
  await writeFixture(path, 15)
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openBarcodeProps(w)
    const reduction = w.locator('[data-testid="barcode-reduction"]')
    expect(await reduction.locator('option').allTextContents()).toEqual(['0.00 mil', '5.00 mil'])
    await reduction.selectOption('5')
    await expect(reduction).toHaveValue('5')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('X=20mil 在 203dpi（实际 19.70）阶梯为 0/5/10mil', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-barcode-reduction-'))
  const path = join(dir, 'reduction.msdx')
  await writeFixture(path, 20)
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openBarcodeProps(w)
    const reduction = w.locator('[data-testid="barcode-reduction"]')
    expect(await reduction.locator('option').allTextContents()).toEqual(['0.00 mil', '5.00 mil', '10.00 mil'])
    await reduction.selectOption('10')
    await expect(reduction).toHaveValue('10')
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

for (const mediaType of [0, 1, 2] as const) {
  test(`DM 码在${['卷筒', '平张', '条幅'][mediaType]}介质下可设置并保留缩减量`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'maxlabel-dm-reduction-'))
    const path = join(dir, 'dm.msdx')
    await writeFixture(path, 25, mediaType, 'datamatrix')
    const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
    const w = launched.window
    try {
      await openBarcodeProps(w)
      const reduction = w.getByTestId('barcode-reduction')
      await expect(reduction).toBeVisible()
      await expect(reduction.locator('option')).toHaveText(['0.00 mil（0 点）', '5.00 mil（1 点）', '10.00 mil（2 点）'])
      await reduction.selectOption('5')
      await w.getByTestId('object-props-ok').click()
      await expect(w.getByTestId('object-props-dialog')).toBeHidden()
      await expect(w.getByTestId('layer-object-row').first()).toHaveAttribute('data-selected', 'true')
      await w.keyboard.press('Alt+Enter')
      await w.getByTestId('object-props-tab-barcode').click()
      await expect(reduction).toHaveValue('5')
    } finally {
      await launched.close()
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  })
}
