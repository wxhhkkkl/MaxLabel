import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'

test('条码第一次拖动高度时，顶部标尺选区宽度保持准确、对象宽度不被改写', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-barcode-ruler-'))
  const path = join(dir, 'ruler.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '标尺选区', widthMm: 60, heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 22.52, h: 18, rotation: 0,
        symbology: 'code128', showText: true, fontFamily: 'Arial', fontSize: 4.4,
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
    expect(beforeBand).toBeGreaterThan(0)

    const sel = JSON.parse((await w.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')) ?? '{}') as {
      zoom?: number; boxes?: Array<{ left: number; top: number; width: number; height: number }>
    }
    const box = sel.boxes![0]
    const canvasBox = (await w.locator('canvas').first().boundingBox())!
    const zoom = sel.zoom ?? 1
    const x = canvasBox.x + (box.left + box.width / 2) * zoom
    const y = canvasBox.y + (box.top + box.height) * zoom
    await w.mouse.move(x, y)
    await w.mouse.down()
    await w.mouse.move(x, y + 60, { steps: 6 })
    // 拖动过程中顶部标尺选区宽度不应变化（之前会被符号宽度吸小）。
    expect(Math.abs((await bandWidth()) - beforeBand)).toBeLessThanOrEqual(2)
    await w.mouse.up()
    await w.waitForTimeout(500)
    expect(Math.abs((await bandWidth()) - beforeBand)).toBeLessThanOrEqual(2)
    expect(Number(await row.getAttribute('data-object-w'))).toBeCloseTo(beforeW, 2)
    expect(Number(await row.getAttribute('data-object-h'))).toBeGreaterThan(18)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('条码垂直偏移增大时对象框同步增高，保留原柱体高度', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-barcode-offset-'))
  const path = join(dir, 'offset.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: '垂直偏移', widthMm: 60, heightMm: 40,
      layout: { rows: 1, cols: 1, rowGapMm: 0, colGapMm: 0, shape: 'rect', mediaType: 1 },
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 22.52, h: 18, rotation: 0,
        symbology: 'code128', showText: true, fontFamily: 'Arial', fontSize: 4.4,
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
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await w.locator('[data-testid="barcode-human-offset"]').fill('2')
    await w.locator('[data-testid="object-props-ok"]').click()
    await expect(w.locator('[data-testid="object-props-dialog"]')).toHaveCount(0)
    await expect.poll(async () => Number(await row.getAttribute('data-object-h'))).toBeCloseTo(20, 1)
    expect(Number(await row.getAttribute('data-object-y'))).toBeCloseTo(3, 5)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
