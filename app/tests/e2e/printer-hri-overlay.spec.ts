import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp, openFixture } from './fixtures/electron-app'

/**
 * 回归：走 GDI 整页位图（小字 + 圆角纸型）时，条码柱体仍是原生 BARCODE，
 * 人读文字必须继续用画布字体位图叠加，不能退回固件 TEXT——否则和「打印标签边框」
 * 的整页位图输出相比，人读文字会明显变小。
 */
function template(): string {
  return JSON.stringify({
    format: 'maxlabel-msdx',
    version: 3,
    app: 'MaxLabel',
    doc: {
      version: 3,
      name: 'HRI 叠加',
      widthMm: 60,
      heightMm: 40,
      formatKind: 'preset',
      layout: { rows: 1, cols: 1, shape: 'roundRect', pageWidthMm: 62, pageHeightMm: 40, mediaType: 0 },
      printer: {
        driver: 'tspl', profile: 'XPrinter', model: 'TSPL', dpi: 203,
        speed: 4, density: 8, printMode: 'thermal', labelType: 'gap', mediaHandle: 'tear',
        port: { type: 'usb', encoding: 'utf8', usbPort: 'USB004 (Xprinter XP-424B)' },
        printerName: 'XPrinter TSPL-N (203 dpi)'
      },
      printAdvanced: { printBorder: false },
      objects: [{
        id: 'barecode-1', type: 'barcode', x: 2, y: 2, w: 22.52, h: 13.12, rotation: 0,
        backgroundTransparent: true, symbology: 'code128', showText: true,
        fontFamily: 'Arial', fontSize: 2.822222222222222,
        bold: false, italic: false, underline: false, strikeout: false, reverse: false,
        fontWidthScale: 1, charSpacing: 0, color: '#000000',
        source: { kind: 'constant', value: '1234567890' },
        barcodeOptions: { xSizeMm: 0.254, w2n: 2, humanOffsetMm: 0, humanPosition: 'below', humanAlign: 'center' },
        barcodeAlign: 'left'
      }, {
        id: 'text-small', type: 'text', x: 28, y: 20, w: 24, h: 5, rotation: 0,
        fontFamily: '微软雅黑', fontSize: 2.5, bold: false, align: 'left', color: '#000000',
        textType: 'single', source: { kind: 'constant', value: '我命由我不由天' }
      }]
    }
  })
}

/** 跳过 BITMAP 的二进制数据，只保留真正的指令文本。 */
function commandText(data: Buffer): string {
  const text = data.toString('latin1')
  const header = /BITMAP \d+,\d+,(\d+),(\d+),\d,/y
  let out = ''
  let index = 0
  while (index < text.length) {
    header.lastIndex = index
    const match = header.exec(text)
    if (!match) {
      out += text[index]
      index += 1
      continue
    }
    out += match[0]
    index += match[0].length + Number(match[1]) * Number(match[2])
  }
  return out
}

test('GDI 整页位图下条码人读文字仍按画布位图叠加', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxlabel-hri-overlay-'))
  const templatePath = join(dir, 'hri.msdx')
  const prnPath = join(dir, 'hri.prn')
  await writeFile(templatePath, template(), 'utf8')
  const launched = await launchApp({ MAXLABEL_OPEN_PATH: templatePath })
  const w = launched.window
  try {
    await launched.app.evaluate(async ({ dialog }, outPath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: outPath })) as never
    }, prnPath)
    // 打开「小字清晰打印（GDI）」后再重新加载，让打印链路按 GDI 整页位图输出。
    await w.evaluate(() => localStorage.setItem('maxlabel.options', JSON.stringify({ gdiText: true })))
    await w.reload()
    await w.locator('[data-testid="start-page"]').waitFor({ timeout: 15_000 })
    await openFixture(w)
    await w.locator('[data-menu-title="文件(F)"]').click()
    await w.locator('[data-menu-item="导出打印机指令文件(E)"]').click()

    let data: Buffer | undefined
    for (let attempt = 0; attempt < 60 && !data; attempt++) {
      await w.waitForTimeout(200)
      data = await readFile(prnPath).catch(() => undefined)
    }
    expect(data).toBeTruthy()
    const text = commandText(data!)
    expect(text).not.toMatch(/\nTEXT [^\n]*"1234567890"/)
    const bitmaps = [...text.matchAll(/BITMAP (\d+),(\d+),(\d+),(\d+),(\d),/g)].map((match) => ({
      widthBytes: Number(match[3]), height: Number(match[4])
    }))
    // 至少一个画布字体的人读文字位图（高度约 3mm，不是整页 320 行）。
    expect(bitmaps.some((bitmap) => bitmap.height > 15 && bitmap.height < 60 && bitmap.widthBytes < 40)).toBe(true)
  } finally {
    await launched.close()
  }
})
