import { MAX_GDI_OPS_PER_JOB } from '../../shared/print/limits'
import type { GdiOp, GdiPrintJob } from '../../shared/print/gdiPrint'

// MLP3, little endian. All lengths are byte counts, including UTF-16 terminators.
// Keep the order in sync with native/print/{main.cpp,draw.h,protocol.h}.
class Packet {
  private chunks: Buffer[] = []
  private size = 0

  bytes(data: Buffer) {
    this.size += data.length
    if (this.size > 128 * 1024 * 1024) throw new Error('打印任务超过 128 MB')
    this.chunks.push(data)
  }

  uint(value: number) {
    const data = Buffer.allocUnsafe(4)
    data.writeUInt32LE(value)
    this.bytes(data)
  }

  floats(...values: number[]) {
    const data = Buffer.allocUnsafe(values.length * 4)
    values.forEach((value, index) => {
      if (!Number.isFinite(value) || Math.abs(value) > 1e6) throw new Error('绘图坐标无效')
      data.writeFloatLE(value, index * 4)
    })
    this.bytes(data)
  }

  text(value: string) {
    if (typeof value !== 'string' || value.includes('\0') || value.length > 1e6) throw new Error('打印文本无效')
    const data = Buffer.from(value + '\0', 'utf16le')
    this.uint(data.length)
    this.bytes(data)
  }

  constructor(kind: 1 | 2, destination: string) {
    this.uint(0x33504c4d)
    this.uint(kind)
    this.text(destination)
  }

  finish() {
    const head = Buffer.allocUnsafe(4)
    head.writeUInt32LE(this.size)
    return Buffer.concat([head, ...this.chunks], this.size + 4)
  }
}

function argb(value: string) {
  const color = value.trim().toLowerCase()
  if (color === 'black') return 0xff000000
  if (color === 'white') return 0xffffffff
  if (/^#[0-9a-f]{3}$/.test(color)) return 0xff000000 + parseInt(color.slice(1).replace(/./g, '$&$&'), 16)
  if (/^#[0-9a-f]{6}$/.test(color)) return 0xff000000 + parseInt(color.slice(1), 16)
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(color)
  if (rgb && rgb.slice(1).every(v => +v <= 255)) return 0xff000000 + +rgb[1] * 65536 + +rgb[2] * 256 + +rgb[3]
  throw new Error('不支持的打印颜色')
}

function encodeOp(out: Packet, op: GdiOp) {
  if (op.kind === 'line') {
    out.uint(2)
    out.floats(op.x1Mm, op.y1Mm, op.x2Mm, op.y2Mm)
    out.uint(argb(op.color))
    out.floats(op.strokeWidthMm)
    const dash = op.dashMm ?? []
    if (dash.length > 128 || dash.some(x => x <= 0)) throw new Error('虚线间距无效')
    out.uint(dash.length)
    out.floats(...dash)
    return
  }
  out.uint(op.kind === 'image' && op.barcode ? 6 : { text: 1, ellipse: 3, rect: 4, image: 5 }[op.kind])
  out.floats(op.xMm, op.yMm, op.wMm, op.hMm)
  if (op.kind === 'image') {
    // Only accept the top-down monochrome format produced by gdiJob.ts.
    const prefix = 'data:image/bmp;base64,'
    if (!op.dataUrl.startsWith(prefix) || op.dataUrl.length > 128 * 1024 * 1024) throw new Error('打印位图格式无效')
    const bmp = Buffer.from(op.dataUrl.slice(prefix.length), 'base64')
    const w = bmp.readInt32LE(18), h = -bmp.readInt32LE(22)
    if (w <= 0 || h <= 0 || w > 65535 || h > 65535 || bmp.readUInt16LE() !== 0x4d42 ||
      bmp.readUInt32LE(10) !== 62 || bmp.readUInt16LE(28) !== 1 || bmp.readUInt32LE(30) !== 0 ||
      bmp.length !== 62 + Math.ceil(w / 32) * 4 * h) throw new Error('打印位图尺寸无效')
    let colorPng: Buffer | undefined
    if (op.colorDataUrl !== undefined) {
      const colorPrefix = 'data:image/png;base64,'
      if (!op.colorDataUrl.startsWith(colorPrefix) || op.colorDataUrl.length > 128 * 1024 * 1024) throw new Error('打印彩色位图格式无效')
      colorPng = Buffer.from(op.colorDataUrl.slice(colorPrefix.length), 'base64')
      if (colorPng.length < 24 || colorPng.length > 64 * 1024 * 1024 ||
        colorPng.readUInt32BE(0) !== 0x89504e47 || colorPng.readUInt32BE(4) !== 0x0d0a1a0a ||
        colorPng.toString('latin1', 12, 16) !== 'IHDR') throw new Error('打印彩色位图格式无效')
      if (colorPng.readUInt32BE(16) !== w || colorPng.readUInt32BE(20) !== h) throw new Error('打印彩色位图尺寸无效')
    }
    out.uint(w)
    out.uint(h)
    out.bytes(bmp.subarray(62))
    out.uint(colorPng ? colorPng.length : 0)
    if (colorPng) out.bytes(colorPng)
    out.uint(op.opaque ? 1 : 0)
    return
  }
  out.uint(argb(op.color))
  if (op.kind === 'text') {
    out.text(op.fontFamily)
    out.text(op.text)
    out.floats(op.fontSizePt, op.rotation, op.charSpacingMm ?? 0, op.fontWidthScale ?? 1)
    out.uint((op.bold ? 1 : 0) | (op.italic ? 2 : 0) | (op.underline ? 4 : 0) | (op.strikeout ? 8 : 0))
    out.uint(op.align === 'center' ? 1 : op.align === 'right' ? 2 : 0)
    out.uint(op.wrap ? 1 : 0)
    out.floats(op.lineSpacingMm ?? -1, op.lineSpacing ?? 1)
  } else {
    out.floats(op.strokeWidthMm)
    out.uint(op.filled ? 1 : 0)
    if (op.kind === 'rect') out.floats(op.radiusMm ?? 0, op.printBorder ? op.insetMm ?? 0.2 : -1)
    else if (op.kind !== 'ellipse') throw new Error('未知绘图操作')
  }
}

export function encodeGdi(job: GdiPrintJob) {
  if (!job?.printerName?.trim()) throw new Error('未指定打印机')
  if (!(job.widthMm >= 0.1 && job.heightMm >= 0.1 && job.widthMm <= 1000 && job.heightMm <= 1000)) throw new Error('页面尺寸无效')
  if (!Array.isArray(job.pages) || !job.pages.length || job.pages.length > 500) throw new Error('页面数量无效')
  const out = new Packet(1, job.printerName)
  out.floats(job.widthMm, job.heightMm)
  out.uint(job.rotate180 ? 1 : 0)
  out.uint(job.pages.length)
  let total = 0
  for (const page of job.pages) {
    if (!Array.isArray(page.ops) || (total += page.ops.length) > MAX_GDI_OPS_PER_JOB) throw new Error('绘图操作无效或过多')
    out.uint(page.ops.length)
    for (const op of page.ops) encodeOp(out, op)
  }
  return out.finish()
}

export function encodeRaw(port: string, data: Buffer) {
  if (!data.length || data.length > 64 * 1024 * 1024) throw new Error('打印指令长度无效')
  const out = new Packet(2, port)
  out.bytes(data)
  return out.finish()
}
