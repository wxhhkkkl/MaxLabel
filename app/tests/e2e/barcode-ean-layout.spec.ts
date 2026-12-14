import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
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

test('EAN-13 人读文字与柱体之间留有可见间隙', async () => {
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
      const counts: number[] = []
      for (let y = 0; y < canvas.height; y++) {
        let count = 0
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4
          if (data[i + 3] > 128 && data[i] < 128) count++
        }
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
    // 数据柱体与数字墨迹之间至少留 3 个画布像素（约 0.2mm 以上；默认目标 1mm）。
    expect(gap.gap).toBeGreaterThanOrEqual(3)
  } finally {
    await launched.close()
  }
})
