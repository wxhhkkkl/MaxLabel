import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { encodeGdi, encodeRaw } from '@main/printing/printPacket'
import type { GdiImageOp, GdiPrintJob } from '@shared/print/gdiPrint'

const box = { xMm: 3, yMm: 3, wMm: 40, hMm: 10, color: '#000', strokeWidthMm: 0.3, filled: false }
const job: GdiPrintJob = { printerName: '离屏测试', widthMm: 60, heightMm: 40, pages: [{ ops: [
  { ...box, kind: 'text', text: '条码 ABC', fontFamily: 'Arial', fontSizePt: 10, bold: true, italic: false,
    underline: false, strikeout: false, align: 'center', rotation: 0, wrap: false, charSpacingMm: 0.4 },
  { ...box, kind: 'rect', radiusMm: 2 },
  { ...box, kind: 'rect', xMm: 0.625, yMm: 0.625, wMm: 58.75, hMm: 38.75 },
  { ...box, kind: 'ellipse', yMm: 20, filled: true },
  { ...box, kind: 'line', x1Mm: 2, y1Mm: 14, x2Mm: 46, y2Mm: 14, dashMm: [1, 2] }
] }] }

function monochrome(): GdiImageOp {
  const bmp = Buffer.alloc(66)
  bmp.write('BM')
  bmp.writeUInt32LE(62, 10)
  bmp.writeInt32LE(8, 18)
  bmp.writeInt32LE(-1, 22)
  bmp.writeUInt16LE(1, 28)
  bmp[62] = 0xf0
  return { ...box, kind: 'image', wMm: 1, hMm: 0.125, dataUrl: 'data:image/bmp;base64,' + bmp.toString('base64') }
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(data.length)
  const name = Buffer.from(type, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([head, name, data, tail])
}

function colorPngDataUrl(width: number, height: number, rgb: [number, number, number]): string {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = rgb[0]
    row[2 + x * 3] = rgb[1]
    row[3 + x * 3] = rgb[2]
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
  return 'data:image/png;base64,' + png.toString('base64')
}

it('rejects invalid jobs before the helper is started', () => {
  expect(() => encodeGdi({ ...job, widthMm: NaN })).toThrow()
  expect(() => encodeGdi({ ...job, pages: [{ ops: [{ ...box, kind: 'image', dataUrl: 'bad' }] }] })).toThrow()
  expect(() => encodeRaw('USB001', Buffer.alloc(0))).toThrow()
  const image = monochrome()
  expect(() => encodeGdi({ ...job, pages: [{ ops: [{ ...image, colorDataUrl: colorPngDataUrl(8, 1, [0, 255, 0]) }] }] })).not.toThrow()
  expect(() => encodeGdi({ ...job, pages: [{ ops: [{ ...image, colorDataUrl: colorPngDataUrl(16, 1, [0, 255, 0]) }] }] })).toThrow()
  expect(() => encodeGdi({ ...job, pages: [{ ops: [{ ...image, colorDataUrl: 'data:image/jpeg;base64,AAAA' }] }] })).toThrow()
  expect(() => encodeGdi({ ...job, pages: [{ ops: [{ ...image, colorDataUrl: 'data:image/png;base64,AAAA' }] }] })).toThrow()
})

describe.skipIf(process.platform !== 'win32')('Windows native print binaries', () => {
  for (const arch of ['ia32', 'x64']) {
    const exe = join(process.cwd(), 'native', 'bin', arch, 'MaxLabelPrint.exe')
    const preview = (payload: GdiPrintJob) => {
      const result = spawnSync(exe, ['--preview'], { input: encodeGdi(payload), windowsHide: true, timeout: 8000, encoding: 'utf8' })
      expect(result.status, result.error?.message ?? result.stdout).toBe(0)
      return result.stdout
    }
    it.skipIf(!existsSync(exe) && !process.env.CI)(arch + ' draws multiple pages without submitting a job or requiring Universal CRT', () => {
      const file = readFileSync(exe)
      expect(file.readUInt16LE(file.readUInt32LE(60) + 4)).toBe(arch === 'ia32' ? 0x14c : 0x8664)
      expect(file.toString('latin1')).not.toMatch(/api-ms-win-crt|vcruntime|ucrtbase/i)
      const data = { ...job, pages: [...job.pages, { ops: [monochrome()] }] }
      const rendered = preview(data)
      expect(rendered).toMatch(/PIXELS [1-9]\d+ \d+\s+PIXELS 4 \d+\s+OK 2/)
      expect(rendered).not.toContain('READY')
      expect(preview({ ...data, rotate180: true })).not.toBe(rendered)
    })
    it.skipIf(!existsSync(exe) && !process.env.CI)(arch + ' keeps fitting bold wrap text on one line and synthesizes missing bold faces', () => {
      const textOp = (overrides: Record<string, unknown> = {}) => ({
        kind: 'text', xMm: 2, yMm: 2, wMm: 40, hMm: 8, fontFamily: '宋体', text: '净含量：25千克',
        fontSizePt: 15, rotation: 0, color: '#000000', bold: true, italic: false, underline: false,
        strikeout: false, align: 'left', wrap: false, ...overrides
      })
      const previewText = (op: Record<string, unknown>) => preview({
        printerName: 'Test', widthMm: 60, heightMm: 16, pages: [{ ops: [op as never] }]
      })
      const multi = { text: '中文 AA\n第二行', wrap: true, fontSizePt: 8 }
      expect(previewText(textOp({ ...multi, lineSpacingMm: 2 }))).not.toBe(previewText(textOp(multi)))
      expect(previewText(textOp({ ...multi, lineSpacing: 1.5 }))).not.toBe(previewText(textOp(multi)))
      expect(previewText(textOp({ ...multi, charSpacingMm: 1 }))).not.toBe(previewText(textOp(multi)))
      const single = previewText(textOp())
      expect(previewText(textOp({ wrap: true }))).toBe(single)
      expect(previewText(textOp({ fontFamily: 'Arial', text: 'Bold Test 123' }))).not.toBe(
        previewText(textOp({ fontFamily: 'Arial', text: 'Bold Test 123', bold: false }))
      )
      expect(previewText(textOp({ text: '本产品是一种取代脲类选择性的抑制杂草光合作用的旱地除草剂。', fontSizePt: 6, wMm: 20, wrap: true })))
        .not.toBe(previewText(textOp({ text: '本产品是一种取代脲类选择性的抑制杂草光合作用的旱地除草剂。', fontSizePt: 6, wMm: 20, wrap: false })))
    })
    it.skipIf(!existsSync(exe) && !process.env.CI)(arch + ' keeps earlier ink under transparent bitmap and overwrites it for opaque bitmaps', () => {
      const bmp = Buffer.alloc(62 + 4 * 8)
      bmp.write('BM')
      bmp.writeUInt32LE(62, 10)
      bmp.writeInt32LE(16, 18)
      bmp.writeInt32LE(-8, 22)
      bmp.writeUInt16LE(1, 28)
      const clear = { kind: 'image' as const, xMm: 0, yMm: 0, wMm: 2, hMm: 1, dataUrl: 'data:image/bmp;base64,' + bmp.toString('base64') }
      const rect = { ...box, kind: 'rect' as const, xMm: 0, yMm: 0, wMm: 2, hMm: 1, strokeWidthMm: 0.01, color: '#000', filled: true }
      const ink = (transparent: boolean) => {
        const out = preview({ printerName: 'Test', widthMm: 2, heightMm: 1, pages: [{ ops: [rect, { ...clear, ...(transparent ? {} : { opaque: true }) }] }] })
        const match = /PIXELS (\d+) /.exec(out)
        expect(match).not.toBeNull()
        return Number(match![1])
      }
      expect(ink(true)).toBe(128)
      expect(ink(false)).toBe(0)
    })
    it.skipIf(!existsSync(exe) && !process.env.CI)(arch + ' renders RGB color image data in preview', () => {
      const mono = monochrome()
      const code = (xMm: number) => preview({ printerName: 'Test', widthMm: 4, heightMm: 2,
        pages: [{ ops: [{ ...mono, barcode: true, xMm, yMm: 0, wMm: 1, hMm: 0.125 }] }] })
      expect(code(1.04)).toBe(code(1))
      expect(code(1.11)).not.toBe(code(1))
      const single = (colorDataUrl?: string) => ({
        printerName: 'Test', widthMm: 1, heightMm: 0.125,
        pages: [{ ops: [{ ...mono, xMm: 0, yMm: 0, wMm: 1, hMm: 0.125, ...(colorDataUrl ? { colorDataUrl } : {}) }] }]
      })
      const pixels = (out: string) => {
        const match = /PIXELS (\d+) (\d+)/.exec(out)
        expect(match).not.toBeNull()
        return { ink: Number(match![1]), hash: Number(match![2]) }
      }
      const monoOut = pixels(preview(single()))
      const red = pixels(preview(single(colorPngDataUrl(8, 1, [255, 0, 0]))))
      const green = pixels(preview(single(colorPngDataUrl(8, 1, [0, 255, 0]))))
      expect(red.ink).toBe(8)
      expect(green.ink).toBe(0)
      expect(red.hash).not.toBe(green.hash)
      expect(green.hash).not.toBe(monoOut.hash)
    })
  }
})
