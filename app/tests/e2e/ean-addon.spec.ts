import { test, expect } from '@playwright/test'
import { launchApp, openFixture } from './fixtures/electron-app'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/**
 * EAN-13 2 位附加码：按 LabelShop 定长口径，数据 1234567890 左补到 15 位后
 * 主码是 0000012345670、附加码是 90；画布上要出现附加码柱体与上方数字。
 */
test('EAN-13 2 位附加码显示附加码柱体和数字', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-addon-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: 'EAN附加码',
      widthMm: 60,
      heightMm: 30,
      objects: [{
        id: 'bc',
        type: 'barcode',
        x: 3,
        y: 3,
        w: 54,
        h: 18,
        rotation: 0,
        symbology: 'ean13',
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
        barcodeOptions: { xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0, eanAddon: '2' },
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

    // 主码在画布左侧，附加码在 ~30mm 之后。扫描附加码区域的墨迹（柱体或上方数字）。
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
      return {
        main: dark(30, 270, 30, 200),
        addon: dark(300, 380, 25, 120)
      }
    })
    expect(ink.main).toBe(true)
    expect(ink.addon).toBe(true)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

async function analyzeEanRows(page: any) {
  return page.evaluate(() => {
    const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
    const context = canvas.getContext('2d')!
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    const dark = (x: number, y: number) => {
      const i = (y * canvas.width + x) * 4
      return data[i + 3] > 128 && data[i] < 128
    }
    const columns: Array<{ x: number; start: number; end: number; len: number }> = []
    for (let x = 0; x < canvas.width; x++) {
      let start = -1
      let bestStart = -1
      let bestEnd = -1
      for (let y = 0; y < canvas.height; y++) {
        if (dark(x, y)) {
          if (start < 0) start = y
          if (y - start > bestEnd - bestStart) { bestStart = start; bestEnd = y }
        } else start = -1
      }
      if (bestStart >= 0) columns.push({ x, start: bestStart, end: bestEnd, len: bestEnd - bestStart + 1 })
    }
    const maxRun = Math.max(...columns.map((c) => c.len))
    const barColumns = columns.filter((c) => c.len > maxRun * 0.5)
    const barBottom = Math.min(...barColumns.map((c) => c.end))
    const guardColumns = new Set(barColumns.filter((c) => c.end > barBottom + 2).map((c) => c.x))
    let textTop = -1
    for (let y = barBottom + 1; y < canvas.height && textTop < 0; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (!guardColumns.has(x) && dark(x, y)) { textTop = y; break }
      }
    }
    return { barBottom, textTop, gap: textTop - barBottom - 1 }
  })
}

test('EAN-13 附加码数字紧贴柱体', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-addon-gap-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'EAN附加码间隙', widthMm: 60, heightMm: 30,
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 13.12, rotation: 0,
        symbology: 'ean13', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0, eanAddon: '2' },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const metrics = await analyzeEanRows(w)
    expect(metrics.textTop).toBeGreaterThan(metrics.barBottom)
    expect(metrics.gap).toBeLessThanOrEqual(2)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('EAN-13 横向拉宽后字宽跟着放大撑满字组区间', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-addon-stretch-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'EAN横向拉伸', widthMm: 80, heightMm: 30,
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 18, rotation: 0,
        symbology: 'ean13', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMm: 0.254, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0, eanAddon: '2' },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="bc"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })
    const selRaw = await w.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
    const sel = (JSON.parse(selRaw ?? '{}') as { boxes?: Array<{ left: number; top: number; width: number; height: number }> }).boxes?.[0]
    const trRaw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const zoom = Number((JSON.parse(trRaw ?? '{}') as { zoom?: number }).zoom ?? 1)
    const canvasBox = await w.locator('canvas').first().boundingBox()
    if (!sel || !canvasBox) throw new Error('no selection/canvas')
    const x = canvasBox.x + (sel.left + sel.width) * zoom
    const y = canvasBox.y + (sel.top + sel.height / 2) * zoom
    await w.mouse.move(x, y)
    await w.mouse.down()
    await w.mouse.move(x + 150, y, { steps: 8 })
    await w.mouse.up()
    await w.waitForTimeout(700)

    // 松开后文字仍紧贴柱体。
    const metrics = await analyzeEanRows(w)
    expect(metrics.gap).toBeLessThanOrEqual(2)

    // 横向拉宽（X 尺寸变大）：字号随宽度等比放大，字组继续撑满保护条脚之间的区间；
    // 字宽不额外拉伸（保持等比），对象框高度跟着文字块增大以保持码高。
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    const widthScale = Number(await w.locator('[data-testid="barcode-font-width-scale"]').inputValue())
    const fontSize = Number(await w.locator('[data-testid="barcode-font-size"]').inputValue())
    expect(fontSize).toBeGreaterThan(8.4)
    expect(Math.abs(widthScale - 1)).toBeLessThan(0.05)
    await w.locator('[data-testid="object-props-cancel"]').click()
    expect(Number(await row.getAttribute('data-object-h'))).toBeGreaterThan(18.3)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('EAN-13 属性页改大 X 尺寸后字号跟着放大并充满保护条区间', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-xscale-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, JSON.stringify({
    format: 'maxlabel-msdx', version: 3, app: 'MaxLabel',
    doc: {
      version: 3, name: 'EAN改X', widthMm: 90, heightMm: 40,
      objects: [{
        id: 'bc', type: 'barcode', x: 3, y: 3, w: 54, h: 18, rotation: 0,
        symbology: 'ean13', showText: true, fontFamily: 'Arial', fontSize: 2.8,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000', backgroundTransparent: true,
        barcodeAlign: 'left',
        barcodeOptions: { xSizeMm: 0.254, xSizeMil: 10, w2n: 2, humanPosition: 'below', humanAlign: 'center', humanOffsetMm: 0 },
        source: { kind: 'constant', value: '1234567890' }
      }]
    }
  }), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="bc"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-barcode"]').click()
    await w.locator('[data-testid="barcode-x-size"]').selectOption('19.70 mil')
    await w.locator('[data-testid="object-props-ok"]').click()
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ state: 'hidden', timeout: 10_000 })
    await w.waitForTimeout(600)

    await w.keyboard.press('Alt+Enter')
    await w.locator('[data-testid="object-props-dialog"]').waitFor({ timeout: 10_000 })
    await w.locator('[data-testid="object-props-tab-font"]').click()
    const fontSize = Number(await w.locator('[data-testid="barcode-font-size"]').inputValue())
    const widthScale = Number(await w.locator('[data-testid="barcode-font-width-scale"]').inputValue())
    expect(fontSize).toBeGreaterThan(14)
    expect(Math.abs(widthScale - 1)).toBeLessThan(0.03)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
