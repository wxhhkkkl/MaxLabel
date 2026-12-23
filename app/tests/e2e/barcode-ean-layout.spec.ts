import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

/**
 * EAN-13 标准人读文字布局：首位在条码左侧静区、两组 6 位、保护条延伸到文字区。
 * 柱体仍走原生 BARCODE，人读文字作为独立 BITMAP 叠加；不再退回固件 TEXT。
 */
function template(): string {
  return JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: 'EAN13',
      widthMm: 60,
      heightMm: 40,
      layout: { rows: 1, cols: 1 },
      printer: {
        driver: 'tspl', profile: 'XPrinter', model: 'TSPL', dpi: 203,
        speed: 4, density: 8, printMode: 'thermal', labelType: 'gap', mediaHandle: 'tear',
        printerName: 'XPrinter TSPL-N (203 dpi)',
        port: { type: 'usb', encoding: 'utf8', usbPort: 'USB004 (Xprinter XP-424B)' }
      },
      printAdvanced: { printBorder: false },
      objects: [{
        id: 'ean', type: 'barcode', x: 4, y: 8, w: 52, h: 16, rotation: 0,
        symbology: 'ean13', showText: true, fontFamily: 'Arial', fontSize: 2.822222222222222,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000',
        // 8 位数据按标准位数补成 000012345678，再补校验位 4。
        source: { kind: 'constant', value: '12345678' },
        barcodeOptions: { xSizeMm: 0.33, w2n: 2, humanOffsetMm: 0, humanPosition: 'below', humanAlign: 'center' },
        barcodeAlign: 'left'
      }]
    }
  })
}

function upcaTemplate(): string {
  const doc = JSON.parse(template())
  doc.doc.name = 'UPC-A'
  const barcode = doc.doc.objects[0]
  barcode.symbology = 'upca'
  barcode.source = { kind: 'constant', value: '123456789999' }
  barcode.w = 23.8
  barcode.h = 12.6
  barcode.barcodeOptions = { xSizeMm: 0.254, xSizeMil: 10, w2n: 2, humanOffsetMm: 0, humanPosition: 'below', humanAlign: 'center' }
  return JSON.stringify(doc)
}

test('UPC-A 使用标准分组布局（1 / 23456 / 78999 / 9）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-upca-'))
  const path = join(dir, 'upc.msdx')
  const out = join(dir, 'upc.prn')
  await writeFile(path, upcaTemplate(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, out)
    await openFixture(w)
    await w.locator('[data-menu-title="文件(F)"]').click()
    await w.locator('[data-menu-item="导出打印机指令文件(E)"]').click()
    let data: Buffer | undefined
    for (let attempt = 0; attempt < 60 && !data; attempt++) {
      await w.waitForTimeout(200)
      data = await readFile(out).catch(() => undefined)
    }
    expect(data).toBeTruthy()
    const text = data!.toString('latin1')
    // 柱体仍是原生 UPCA；人读文字走 HRI 位图，不在固件 TEXT 里。
    expect(text).toMatch(/BARCODE -?\d+,-?\d+,"UPCA",/)
    expect(text).not.toMatch(/\nTEXT [^\n]*123456789999/)
    const bitmap = /BITMAP (-?\d+),(-?\d+),(\d+),(\d+),(\d),/.exec(text)
    expect(bitmap).toBeTruthy()
    expect(Number(bitmap![3])).toBeGreaterThan(20)
    expect(Number(bitmap![4])).toBeGreaterThan(15)
    expect(Number(bitmap![4])).toBeLessThan(60)
  } finally {
    await launched.close()
  }
})

function upceTemplate(): string {
  const doc = JSON.parse(template())
  doc.doc.name = 'UPC-E'
  const barcode = doc.doc.objects[0]
  barcode.symbology = 'upce'
  barcode.source = { kind: 'constant', value: '425261' }
  barcode.w = 16
  barcode.h = 12.6
  barcode.barcodeOptions = { xSizeMm: 0.254, xSizeMil: 10, w2n: 2, humanOffsetMm: 0, humanPosition: 'below', humanAlign: 'center' }
  return JSON.stringify(doc)
}

test('UPC-E 人读文字补齐为 0 425261 4，并使用标准 HRI 位图', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-upce-'))
  const path = join(dir, 'upc.msdx')
  const out = join(dir, 'upc.prn')
  await writeFile(path, upceTemplate(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, out)
    await openFixture(w)
    await w.locator('[data-menu-title="文件(F)"]').click()
    await w.locator('[data-menu-item="导出打印机指令文件(E)"]').click()
    let data: Buffer | undefined
    for (let attempt = 0; attempt < 60 && !data; attempt++) {
      await w.waitForTimeout(200)
      data = await readFile(out).catch(() => undefined)
    }
    expect(data).toBeTruthy()
    const text = data!.toString('latin1')
    expect(text).toMatch(/BARCODE -?\d+,-?\d+,"UPCE",/)
    // 6 位数据补齐号制位/校验位后是 8 位，由 HRI 位图输出而不是固件 TEXT。
    expect(text).not.toMatch(/\nTEXT [^\n]*04252614/)
    const bitmap = /BITMAP -?\d+,-?\d+,(\d+),(\d+),\d,/.exec(text)
    expect(bitmap).toBeTruthy()
    expect(Number(bitmap![1])).toBeGreaterThan(15)
    expect(Number(bitmap![2])).toBeGreaterThan(15)
    expect(Number(bitmap![2])).toBeLessThan(60)
  } finally {
    await launched.close()
  }
})

test('EAN-13 使用标准 HRI 布局（首位在左静区、分组、保护条延伸）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean13-'))
  const path = join(dir, 'ean.msdx')
  const out = join(dir, 'ean.prn')
  await writeFile(path, template(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, out)
    await openFixture(w)
    await w.locator('[data-menu-title="文件(F)"]').click()
    await w.locator('[data-menu-item="导出打印机指令文件(E)"]').click()
    let data: Buffer | undefined
    for (let attempt = 0; attempt < 60 && !data; attempt++) {
      await w.waitForTimeout(200)
      data = await readFile(out).catch(() => undefined)
    }
    expect(data).toBeTruthy()
    const text = data!.toString('latin1')

    // 柱体仍是原生 EAN13；人读文字不再走固件 TEXT（否则首位/分组/保护条无法还原）。
    const barcode = /BARCODE (-?\d+),(-?\d+),"EAN13",/.exec(text)
    expect(barcode).toBeTruthy()
    expect(text).not.toMatch(/\nTEXT [^\n]*0000123456784/)

    // HRI 位图从条码左侧静区开始（x 小于原生柱体的 x），宽度包含左右静区。
    const bitmap = /BITMAP (-?\d+),(-?\d+),(\d+),(\d+),(\d),/.exec(text)
    expect(bitmap).toBeTruthy()
    const bitmapX = Number(bitmap![1])
    const barcodeX = Number(barcode![1])
    expect(bitmapX).toBeLessThan(barcodeX)
    expect(Number(bitmap![3])).toBeGreaterThan(36)
    expect(Number(bitmap![4])).toBeGreaterThan(15)
    expect(Number(bitmap![4])).toBeLessThan(60)
    expect(bitmap![5]).toBe('1')
  } finally {
    await launched.close()
  }
})

test('EAN-13 有脚条码的数字紧贴柱体并填满保护条脚区间', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-gap-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, template(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const gap = await w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')!
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      const dark = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4
        return data[i + 3] > 128 && data[i] < 128
      }
      const counts: number[] = []
      for (let y = 0; y < canvas.height; y++) {
        let count = 0
        for (let x = 0; x < canvas.width; x++) if (dark(x, y)) count++
        counts.push(count)
      }
      const max = Math.max(...counts)
      let barBottom = -1
      for (let y = 0; y < counts.length; y++) if (counts[y] >= max * 0.9) barBottom = y
      let textTop = -1
      for (let y = barBottom + 1; y < counts.length; y++) {
        if (counts[y] > max * 0.2) { textTop = y; break }
      }
      let textBottom = -1
      for (let y = counts.length - 1; y >= 0; y--) {
        if (counts[y] > 0) { textBottom = y; break }
      }
      // 主柱体底下一行只有保护条脚：取这些列，看脚底是否延伸到数字底部。
      const guardColumns: number[] = []
      for (let x = 0; x < canvas.width; x++) if (dark(x, barBottom + 1)) guardColumns.push(x)
      let guardBottom = -1
      for (const x of guardColumns) {
        for (let y = counts.length - 1; y >= 0; y--) {
          if (dark(x, y)) { if (y > guardBottom) guardBottom = y; break }
        }
      }
      return { barBottom, textTop, textBottom, guardBottom, gap: textTop - barBottom - 1 }
    })
    expect(gap.textTop).toBeGreaterThan(gap.barBottom)
    // 垂直偏移默认 0：数字墨迹顶部紧贴柱体底边（不再强加 1mm 间隙）。
    expect(gap.gap).toBeLessThanOrEqual(2)
    // 保护条脚延伸到数字底部，数字填满保护条脚之间的区间。
    expect(gap.guardBottom).toBeGreaterThanOrEqual(gap.textBottom - 2)
  } finally {
    await launched.close()
  }
})

test('旧模板残留垂直偏移时 EAN-13 数字仍紧贴柱体', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-legacy-offset-'))
  const path = join(dir, 'ean.msdx')
  const doc = JSON.parse(template())
  doc.doc.objects[0].barcodeOptions.humanOffsetMm = 1.5
  await writeFile(path, JSON.stringify(doc), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const gap = await w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')!
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      const dark = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4
        return data[i + 3] > 128 && data[i] < 128
      }
      const counts: number[] = []
      for (let y = 0; y < canvas.height; y++) {
        let count = 0
        for (let x = 0; x < canvas.width; x++) if (dark(x, y)) count++
        counts.push(count)
      }
      const max = Math.max(...counts)
      let barBottom = -1
      for (let y = 0; y < counts.length; y++) if (counts[y] >= max * 0.9) barBottom = y
      let textTop = -1
      for (let y = barBottom + 1; y < counts.length; y++) {
        if (counts[y] > max * 0.2) { textTop = y; break }
      }
      return { barBottom, textTop, gap: textTop - barBottom - 1 }
    })
    expect(gap.textTop).toBeGreaterThan(gap.barBottom)
    expect(gap.gap).toBeLessThanOrEqual(2)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('EAN-13 纵向拉伸后数字仍贴住柱体并随高度放大', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-stretch-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, template(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    const row = w.locator('[data-object-id="ean"]')
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await expect(w.locator('[data-active-fabric-selection]')).toBeVisible({ timeout: 10_000 })
    const heightBefore = Number(await row.getAttribute('data-object-h'))
    const measure = () => w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')!
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      const dark = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4
        return data[i + 3] > 128 && data[i] < 128
      }
      const counts: number[] = []
      for (let y = 0; y < canvas.height; y++) {
        let count = 0
        for (let x = 0; x < canvas.width; x++) if (dark(x, y)) count++
        counts.push(count)
      }
      const max = Math.max(...counts)
      let barBottom = -1
      for (let y = 0; y < counts.length; y++) if (counts[y] >= max * 0.9) barBottom = y
      let textTop = -1
      for (let y = barBottom + 1; y < counts.length; y++) {
        if (counts[y] > max * 0.2) { textTop = y; break }
      }
      let textBottom = -1
      for (let y = counts.length - 1; y >= 0; y--) {
        if (counts[y] > 0) { textBottom = y; break }
      }
      const guardColumns: number[] = []
      for (let x = 0; x < canvas.width; x++) if (dark(x, barBottom + 1)) guardColumns.push(x)
      let guardBottom = -1
      for (const x of guardColumns) {
        for (let y = counts.length - 1; y >= 0; y--) {
          if (dark(x, y)) { if (y > guardBottom) guardBottom = y; break }
        }
      }
      return { gap: textTop - barBottom - 1, guardBottom, textBottom, inkHeight: textBottom - textTop + 1 }
    })
    const before = await measure()
    const selRaw = await w.locator('[data-active-fabric-selection]').first().getAttribute('data-active-fabric-selection')
    const sel = (JSON.parse(selRaw ?? '{}') as { boxes?: Array<{ left: number; top: number; width: number; height: number }> }).boxes?.[0]
    const trRaw = await w.locator('[data-active-fabric-transform]').first().getAttribute('data-active-fabric-transform')
    const zoom = Number((JSON.parse(trRaw ?? '{}') as { zoom?: number }).zoom ?? 1)
    const canvasBox = await w.locator('canvas').first().boundingBox()
    if (!sel || !canvasBox) throw new Error('no selection/canvas')
    // 拖下中手柄把条码拉高。
    const x = canvasBox.x + (sel.left + sel.width / 2) * zoom
    const y = canvasBox.y + (sel.top + sel.height) * zoom
    await w.mouse.move(x, y)
    await w.mouse.down()
    await w.mouse.move(x, y + 50, { steps: 6 })
    await w.mouse.up()
    await w.waitForTimeout(700)
    expect(Number(await row.getAttribute('data-object-h'))).toBeGreaterThan(heightBefore + 1)

    const result = await measure()
    expect(result.gap).toBeLessThanOrEqual(2)
    expect(result.guardBottom).toBeGreaterThanOrEqual(result.textBottom - 2)
    // EAN/UPC 标准布局纵向拉伸时字号随高度放大，继续保持贴合。
    expect(result.inkHeight).toBeGreaterThan(before.inkHeight * 1.05)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('EAN-13 两组数字按 7 模块字符格均匀撑满保护条脚之间的区间', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-ean-even-'))
  const path = join(dir, 'ean.msdx')
  await writeFile(path, template(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: path })
  const w = launched.window
  try {
    await openFixture(w)
    await w.waitForTimeout(800)
    const measure = await w.evaluate(() => {
      const canvas = document.querySelectorAll('canvas')[0] as HTMLCanvasElement
      const context = canvas.getContext('2d')!
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      const dark = (x: number, y: number) => {
        const i = (y * canvas.width + x) * 4
        return data[i + 3] > 128 && data[i] < 128
      }
      const columns: Array<{ x: number; end: number; len: number }> = []
      for (let x = 0; x < canvas.width; x++) {
        let start = -1
        let best = 0
        let bestEnd = -1
        for (let y = 0; y < canvas.height; y++) {
          if (dark(x, y)) {
            if (start < 0) start = y
            if (y - start + 1 > best) { best = y - start + 1; bestEnd = y }
          } else start = -1
        }
        if (best > 0) columns.push({ x, end: bestEnd, len: best })
      }
      const maxRun = Math.max(...columns.map((c) => c.len))
      const bars = columns.filter((c) => c.len > maxRun * 0.5)
      const barBottom = Math.min(...bars.map((c) => c.end))
      const barLeft = Math.min(...bars.map((c) => c.x))
      const barRight = Math.max(...bars.map((c) => c.x))
      const modulePx = (barRight - barLeft + 1) / 95
      const interiorLeft = barLeft + 3 * modulePx
      const interiorRight = barLeft + 46 * modulePx
      const textColumns: number[] = []
      for (let x = Math.ceil(interiorLeft + 1); x < Math.floor(interiorRight - 1); x++) {
        if (bars.some((c) => c.x === x && c.end > barBottom + 2)) continue
        if (anyTextColumn(x)) textColumns.push(x)
      }
      function anyTextColumn(x: number): boolean {
        for (let y = barBottom + 2; y < canvas.height; y++) if (dark(x, y)) return true
        return false
      }
      const runs: Array<{ start: number; end: number }> = []
      let start = -1
      let prev = -1
      for (const x of textColumns) {
        if (start < 0) start = x
        else if (x - prev > modulePx * 1.5) { runs.push({ start, end: prev }); start = x }
        prev = x
      }
      if (start >= 0) runs.push({ start, end: prev })
      const centers = runs.map((r) => (r.start + r.end) / 2)
      const expected = [6.5, 13.5, 20.5, 27.5, 34.5, 41.5].map((m) => barLeft + m * modulePx)
      return { modulePx, centers, expected, interiorWidth: interiorRight - interiorLeft }
    })
    expect(measure.centers.length).toBe(6)
    const maxErr = Math.max(...measure.centers.map((c, i) => Math.abs(c - measure.expected[i])))
    expect(maxErr).toBeLessThan(Math.max(2, measure.modulePx * 0.6))
    // 最左/最右数字中心相距 35 个模块，均匀分布在 43 模块宽的保护条脚区间内。
    const span = measure.centers[measure.centers.length - 1] - measure.centers[0]
    expect(span / measure.modulePx).toBeCloseTo(35, 0)
    expect(span).toBeGreaterThan(measure.interiorWidth * 0.75)
  } finally {
    await launched.close()
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})
