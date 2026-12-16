import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { encodeGdi, encodeRaw } from '@main/printing/printPacket'
import type { GdiOp, GdiPrintJob } from '@shared/print/gdiPrint'

const box = { xMm: 3, yMm: 3, wMm: 40, hMm: 10, color: '#000', strokeWidthMm: 0.3, filled: false }
const job: GdiPrintJob = { printerName: '离屏测试', widthMm: 60, heightMm: 40, pages: [{ ops: [
  { ...box, kind: 'text', text: '条码 ABC', fontFamily: 'Arial', fontSizePt: 10, bold: true, italic: false,
    underline: false, strikeout: false, align: 'center', rotation: 0, wrap: false, charSpacingMm: 0.4 },
  { ...box, kind: 'rect', radiusMm: 2 },
  { ...box, kind: 'rect', printBorder: true },
  { ...box, kind: 'ellipse', yMm: 20, filled: true },
  { ...box, kind: 'line', x1Mm: 2, y1Mm: 14, x2Mm: 46, y2Mm: 14, dashMm: [1, 2] }
] }] }

function monochrome(): GdiOp {
  const bmp = Buffer.alloc(66)
  bmp.write('BM')
  bmp.writeUInt32LE(62, 10)
  bmp.writeInt32LE(8, 18)
  bmp.writeInt32LE(-1, 22)
  bmp.writeUInt16LE(1, 28)
  bmp[62] = 0xf0
  return { ...box, kind: 'image', wMm: 1, hMm: 0.125, dataUrl: 'data:image/bmp;base64,' + bmp.toString('base64') }
}

it('rejects invalid jobs before the helper is started', () => {
  expect(() => encodeGdi({ ...job, widthMm: NaN })).toThrow()
  expect(() => encodeGdi({ ...job, pages: [{ ops: [{ ...box, kind: 'image', dataUrl: 'bad' }] }] })).toThrow()
  expect(() => encodeRaw('USB001', Buffer.alloc(0))).toThrow()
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
  }
})
