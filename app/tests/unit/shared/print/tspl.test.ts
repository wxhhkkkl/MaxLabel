import { describe, expect, it } from 'vitest'
import { normalizeDocument } from '@shared/domain'
import { barcodeHumanTextBlockMm } from '@shared/domain/objects'
import type { LabelDoc } from '@shared/domain/document'
import type { PrinterConfig } from '@shared/domain/printer'
import { buildCommands, buildResolvedCommands } from '@shared/print/engine'
import { buildTSPL } from '@shared/print/tspl'
import { sceneNeedsPageBitmap, textNeedsBitmap } from '@shared/print/capabilities'
import { attachSceneBitmaps, attachScenePageBitmap, resolvePrintScene } from '@shared/print/scene'
import { dataCtx, printerConfig, sampleDoc, tinyMono } from '../../../helpers/factories'

function tspl(overrides: Partial<PrinterConfig> = {}, options: Record<string, unknown> = {}) {
  return buildCommands(sampleDoc(), printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' }, ...overrides }), {
    count: 1,
    copy: 1,
    title: '测试',
    datasets: {},
    ...options
  })
}

describe('TSPL command output', () => {
  it('writes an opaque QR bitmap to its exact right edge and preserves the adjacent dot', () => {
    const doc = sampleDoc({ objects: [{
      id: 'qr', type: 'barcode', symbology: 'qrcode', x: 0, y: 0, w: 12, h: 12,
      rotation: 0, showText: false, source: { kind: 'constant', value: 'QR' }
    }] })
    const bitmap = { width: 11, height: 2, bytesPerRow: 2, bytes: Uint8Array.of(0b10101010, 0b11000000, 0b11110000, 0b00100000), opaque: true }
    const scene = attachSceneBitmaps(resolvePrintScene(doc, dataCtx()), new Map([['1:qr', bitmap]]))
    const result = buildResolvedCommands(printerConfig({ driver: 'tspl' }), { count: 1, copy: 1, title: 'QR', datasets: {}, resolvedPages: [scene] })
    const rows = [new Array(12).fill(1), new Array(12).fill(1)]
    for (let i = 1; i < result.segments.length; i++) {
      const payload = result.segments[i]
      const header = result.segments[i - 1]
      if (payload.type !== 'bin' || header.type !== 'text') continue
      const match = /BITMAP (\d+),0,(\d+),2,0,$/.exec(header.str)!
      const x0 = Number(match[1])
      const stride = Number(match[2])
      for (let y = 0; y < 2; y++) for (let x = 0; x < stride * 8; x++) {
        rows[y][x0 + x] = (payload.data[y * stride + (x >> 3)] & (0x80 >> (x % 8))) ? 0 : 1
      }
    }
    expect(rows.map((row) => row.join(''))).toEqual(['101010101101', '111100000011'])
  })

  it('uses DOWNLOAD PCX + PUTPCX for TSC profiles but BITMAP for HPRT', () => {
    const doc = sampleDoc()
    const bitmap = { width: 8, height: 2, bytesPerRow: 1, bytes: Uint8Array.of(0xff, 0x00), originXMm: 0, originYMm: 0 }
    const scene = attachSceneBitmaps(resolvePrintScene(doc, dataCtx()), new Map([['1:1', bitmap]]))
    const base = { count: 1, copy: 1, title: 'pcx', datasets: {}, resolvedPages: [scene] }
    const tsc = buildResolvedCommands(printerConfig({ driver: 'tspl', profile: 'TSC' }), base)
    expect(tsc.text).toContain('DOWNLOAD "G1.PCX",')
    expect(tsc.text).toContain('PUTPCX 0,0,"G1.PCX"')
    expect(tsc.text).not.toContain('BITMAP 0,0,1,2')
    const hprt = buildResolvedCommands(printerConfig({ driver: 'tspl', profile: 'HPRT' }), base)
    expect(hprt.text).toContain('BITMAP 0,0,1,2,1,')
    expect(hprt.text).not.toContain('DOWNLOAD')
  })

  it('emits size, density and speed', () => {
    const { text } = tspl()
    expect(text).toContain('SIZE 60 mm,40 mm')
    expect(text).toContain('DENSITY 8')
    expect(text).toContain('SPEED 4')
  })

  it('emits one CLS per label and the copy count', () => {
    const result = buildCommands(
      sampleDoc(),
      printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }),
      { count: 2, copy: 2, title: '测试', datasets: {} }
    )
    expect(result.text.split('CLS').length - 1).toBe(2)
    expect(result.text).toContain('PRINT 1,2')
    expect(result.labelCount).toBe(4)
    expect(result.encoding).toBe('utf8')
  })

  it('advances serial data per label', () => {
    const { text } = buildCommands(
      sampleDoc(),
      printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }),
      { count: 2, copy: 1, title: '测试', datasets: {} }
    )
    expect(text).toContain('"SN-1001"')
    expect(text).toContain('"SN-1002"')
  })

  it('emits barcode, box and bar commands', () => {
    const { text } = tspl()
    expect(text).toContain('BARCODE')
    expect(text).toContain('"128"')
    expect(text).toContain('BOX ')
    expect(text).toContain('BAR ')
    expect(text).not.toContain('LINE ')
  })

  it('emits numeric font names and bitmap multiples for TSPL font 0', () => {
    const doc = sampleDoc()
    doc.objects[1] = { ...doc.objects[1], source: { kind: 'constant', value: 'ABC' } } as LabelDoc['objects'][number]
    const plain = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    }).text
    // Font "0" 是 8×12 点阵：5mm @203dpi = 40 dots，40 / 12 ≈ 3 倍。
    expect(plain).toContain('"0",0,3,3,0,')
    expect(plain).not.toContain('"Font0"')

    doc.objects[1] = { ...doc.objects[1], printerFont: 'Font3' } as LabelDoc['objects'][number]
    const font3 = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    }).text
    expect(font3).toContain('"3",')
    expect(font3).not.toContain('"Font3"')
  })

  it('prints barcode human text with a selected TSPL printer font', () => {
    const doc = sampleDoc()
    doc.objects[2] = { ...doc.objects[2], printerFont: 'Font3' } as LabelDoc['objects'][number]
    const { text } = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    // 条码本体不再让固件画人读文字，另起一条 TEXT 指令用选中的内建字库。
    expect(text).toMatch(/BARCODE \d+,\d+,"128",\d+,0,0,/)
    expect(text).toMatch(/TEXT \d+,\d+,"3",0,\d+,\d+,0,"SN-1001"/)
  })

  it('draws the human text itself so it stays centered like the canvas', () => {
    const { text } = tspl()
    // 不再让固件从条码左端开始排（多数 TSPL 机型左对齐，与画布居中不一致）
    expect(text).toMatch(/BARCODE \d+,\d+,"128",\d+,0,0,/)
    expect(text).toMatch(/TEXT \d+,\d+,"0",0,\d+,\d+,0,"SN-1001"/)
    const barcodeX = Number(/BARCODE (\d+),/.exec(text)?.[1] ?? NaN)
    // 取条码自己的那行 TEXT（同页还有文字对象的 TEXT，不能拿第一行顶替）。
    const humanLine = text.split('\n').find((line) => line.startsWith('TEXT ') && line.includes('"SN-1001"')) ?? ''
    const humanX = Number(/^TEXT (\d+),/.exec(humanLine)?.[1] ?? NaN)
    expect(humanX).toBeGreaterThan(barcodeX)
    // 对象框高度含人读文字：柱体只占「框高 − 文字块」，文字接在柱体下方，
    // 否则固件按整框高画柱体、文字再另起一行，打印结果会比画布整体偏下。
    const barcodeH = Number(/BARCODE \d+,\d+,"128",(\d+),/.exec(text)?.[1] ?? NaN)
    const humanY = Number(/^TEXT \d+,(\d+),/.exec(humanLine)?.[1] ?? NaN)
    const toDot = (mm: number) => Math.round((mm * 203) / 25.4)
    const textBlock = barcodeHumanTextBlockMm({})
    expect(barcodeH).toBe(toDot(14 - textBlock))
    expect(humanY).toBe(toDot(13 + 14 - textBlock))
  })

  it('treats TSPL font "0" as the built-in 8x12 bitmap font, not point size', () => {
    const { text } = tspl()
    const humanLine = text.split('\n').find((line) => line.startsWith('TEXT ') && line.includes('"SN-1001"')) ?? ''
    // 8pt ≈ 2.82mm @203dpi = 23 dots；8×12 点阵按 12 点字高向上取整 → 2 倍。
    // 旧实现把 8 当成磅值直接写进 x/y 倍率，汉印会当成 8 倍放大 → 8mm×12mm 巨型点阵字。
    expect(humanLine).toMatch(/^TEXT \d+,\d+,"0",0,2,2,0,"SN-1001"$/)
  })

  it('uses each TSPL bitmap font cell width for scaling and centering', () => {
    // Font4 = 24×32 点阵。6 mm @203dpi ≈ 48 dots → y 倍率 3、x 倍率同为 3
    // （显示模拟按 heightDots/16 放大；宽度按 24 点/字）。居中偏移 =
    // (40mm − 2 字 × 24 点 × 3 / 203dpi) / 2 ≈ 11mm → 88 dots。
    const doc = sampleDoc({
      objects: [{
        id: 't', type: 'text', x: 10, y: 10, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 6, bold: false, align: 'center', color: '#000',
        printerFont: 'Font4', source: { kind: 'constant', value: 'AB' }
      }]
    })
    const { text } = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' }, dpi: 203 }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    expect(text).toContain('TEXT 168,80,"4",0,3,3,0,"AB"')
  })

  it('centers brand firmware fonts using their catalog cell width in millimetres', () => {
    // TSS24.BF2 = 24×24 点阵；6 mm @203dpi ≈ 48 dots → 2 倍。
    // 两字宽 = 2 × 24 × 2 / 203dpi ≈ 12mm；居中偏移 (40−12)/2 = 14mm → 112 dots。
    const doc = sampleDoc({
      objects: [{
        id: 't', type: 'text', x: 10, y: 10, w: 40, h: 6, rotation: 0,
        fontFamily: 'Arial', fontSize: 6, bold: false, align: 'center', color: '#000',
        printerFont: 'TSS24.BF2', source: { kind: 'constant', value: 'AB' }
      }]
    })
    const { text } = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' }, dpi: 203 }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    expect(text).toContain('TEXT 192,80,"TSS24.BF2",0,2,2,0,"AB"')
  })

  it('centers text wider than its box instead of clamping at the box left edge', () => {
    // 现场模板：8 个字符、框宽 16.5mm、Font2、4mm 居中对齐。
    // Font2 = 12×20；4mm @203dpi = 32 dots → 2 倍；字宽 8×12×2 = 192 dots ≈ 24mm。
    // 居中起点 = 5.13 + (16.5 − 24.02)/2 = 1.37mm → 11 dots（旧实现钳成 41 dots）。
    const doc = sampleDoc({
      objects: [{
        id: 't', type: 'text', x: 5.13, y: 0, w: 16.5, h: 4.64, rotation: 0,
        fontFamily: 'Courier New', fontSize: 4, bold: false, align: 'center', color: '#000',
        printerFont: 'Font2', source: { kind: 'constant', value: '12345678' }
      }]
    })
    const { text } = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' }, dpi: 203 }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    expect(text).toContain('TEXT 11,0,"2",0,2,2,0,"12345678"')
  })

  it('scales a large human-readable font by bitmap multiples', () => {
    const doc = sampleDoc()
    doc.objects[2] = { ...doc.objects[2], fontSize: 12 } as LabelDoc['objects'][number]
    const { text } = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    const humanLine = text.split('\n').find((line) => line.startsWith('TEXT ') && line.includes('"SN-1001"')) ?? ''
    // 12mm @203dpi = 96 dots；96 / 12 = 8 倍，而不是 old: round(12×72/25.4)=34 磅。
    expect(humanLine).toMatch(/^TEXT \d+,\d+,"0",0,8,8,0,"SN-1001"$/)
  })

  it('warns when a rotated barcode cannot use the selected printer font', () => {
    const doc = sampleDoc()
    doc.objects[2] = { ...doc.objects[2], printerFont: 'Font4', rotation: 90 } as LabelDoc['objects'][number]
    const result = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    expect(result.warningDetails.some((warning) => warning.code === 'printer-font-fallback')).toBe(true)
    // 旋转时退回固件默认字库，仍然输出人读文字。
    expect(result.text).toMatch(/BARCODE \d+,\d+,"128",\d+,1,90,/)
  })

  it('warns when the printer font cannot represent the human text', () => {
    const doc = sampleDoc()
    doc.objects[2] = { ...doc.objects[2], printerFont: 'Font4', source: { kind: 'constant', value: '中文内容' } } as LabelDoc['objects'][number]
    const result = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    expect(result.warningDetails.some((warning) => warning.code === 'printer-font-fallback')).toBe(true)
  })

  it('requires rasterization for diagonal lines that BAR cannot draw', () => {
    const doc = sampleDoc()
    doc.objects.push({ id: 'diag', type: 'line', x: 4, y: 34, w: 20, h: 4, rotation: 0, stroke: '#000', strokeWidth: 0.3 })
    const result = buildCommands(doc, printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'utf8' } }), {
      count: 1,
      copy: 1,
      title: '测试',
      datasets: {}
    })
    // 斜线现在只把这一条线转对象位图；没有位图时通知调用方，并且不静默画错。
    expect(result.warningDetails.some((warning) => warning.code === 'missing-object-bitmap')).toBe(true)
    expect(result.warningDetails.some((warning) => warning.code === 'unsupported-line-angle' && warning.severity === 'error')).toBe(true)
  })

  it('maps printer preferences to TSPL job parameters', () => {
    const { text } = tspl({ speed: 6, density: 12, labelType: 'mark', topOffsetMm: -2.5, mediaHandle: 'cut', backfeedMm: 3.5 })
    expect(text).toContain('DENSITY 12')
    expect(text).toContain('SPEED 6')
    expect(text).toContain('BLINE 2 mm,0 mm')
    expect(text).toContain('REFERENCE 0,-20')
    expect(text).toContain('CUT ON')
    expect(text).toContain('BACKFEED 28')
  })

  it('sets the media sensor and ribbon mode explicitly, with legacy defaults for stock sizes', () => {
    const gap = tspl({ labelType: 'gap' }).text
    const continuous = tspl({ labelType: 'continuous' }).text
    expect(gap).toContain('GAP 2 mm,0 mm')
    expect(continuous).toContain('GAP 0 mm,0 mm')
    expect(tspl({ labelType: 'gap', mediaSensorSizeMm: 3.5, mediaSensorOffsetMm: 0.8 }).text).toContain('GAP 3.5 mm,0.8 mm')
    expect(tspl({ labelType: 'mark', mediaSensorSizeMm: 5, mediaSensorOffsetMm: 1.2 }).text).toContain('BLINE 5 mm,1.2 mm')
    expect(tspl({ printMode: 'transfer' }).text).toContain('SET RIBBON ON')
    expect(tspl({ printMode: 'thermal' }).text).toContain('SET RIBBON OFF')
    expect(tspl({ printMode: 'default', labelType: 'default' }).text).not.toMatch(/SET RIBBON|GAP |BLINE /)
  })

  it('round-trips printer preferences through document normalization', () => {
    const document = normalizeDocument({
      version: 2,
      name: 'printer-preferences',
      widthMm: 60,
      heightMm: 40,
      objects: [],
      printer: {
        ...printerConfig({ speed: 6, density: 12, labelType: 'continuous', printMode: 'transfer', topOffsetMm: -2.5, mediaHandle: 'peel', backfeedMm: 3.5 }),
        saveAsDefault: true,
        mediaSensorSizeMm: 3.5,
        mediaSensorOffsetMm: 1.2,
        rotate180: true,
        shiftXMm: 1.5,
        shiftYMm: -2.5
      }
    })
    expect(document.printer?.speed).toBe(6)
    expect(document.printer?.density).toBe(12)
    expect(document.printer?.printMode).toBe('transfer')
    expect(document.printer?.labelType).toBe('continuous')
    expect(document.printer?.topOffsetMm).toBe(-2.5)
    expect(document.printer?.mediaHandle).toBe('peel')
    expect(document.printer?.backfeedMm).toBe(3.5)
    expect(document.printer?.saveAsDefault).toBe(true)
    expect(document.printer?.mediaSensorSizeMm).toBe(3.5)
    expect(document.printer?.mediaSensorOffsetMm).toBe(1.2)
    expect(document.printer?.rotate180).toBe(true)
    expect(document.printer?.shiftXMm).toBe(1.5)
    expect(document.printer?.shiftYMm).toBe(-2.5)
  })

  it('180° 软件旋转：DIRECTION 0 + 整页位图占位符', () => {
    const scene = attachScenePageBitmap(resolvePrintScene(sampleDoc(), dataCtx()), tinyMono(480, 320))
    const text = buildTSPL(scene, printerConfig({ driver: 'tspl', rotate180: true, port: { type: 'file', encoding: 'utf8' } }), [], '0')
    expect(text).toContain('DIRECTION 0')
    expect(text).toContain('@@PAGE_RAW180:0@@')
    expect(text).not.toContain('DIRECTION 1')
    expect(sceneNeedsPageBitmap(resolvePrintScene(sampleDoc(), dataCtx()), printerConfig({ driver: 'tspl', rotate180: true }))).toBe(true)
  })

  it('engine 把 PAGE_RAW180 展开为旋转后的位图字节', () => {
    const scene = attachScenePageBitmap(resolvePrintScene(sampleDoc(), dataCtx()), {
      width: 3, height: 2, bytesPerRow: 1, bytes: Uint8Array.from([0x80, 0x40])
    })
    const result = buildResolvedCommands(printerConfig({ driver: 'tspl', rotate180: true, port: { type: 'file', encoding: 'utf8' } }), {
      count: 1, copy: 1, title: '旋转', datasets: {}, resolvedPages: [scene]
    })
    const bin = result.segments.find((segment) => segment.type === 'bin')
    expect(bin?.type).toBe('bin')
    // 旋转后 0x40/0x20；TSPL BITMAP 需要 0=黑，因此再取反。
    if (bin?.type === 'bin') expect(Array.from(bin.data)).toEqual([0xbf, 0xdf])
  })

  it('原生路径用 SHIFT 指令输出微调；整页位图路径不重复发 SHIFT', () => {
    const native = buildTSPL(resolvePrintScene(sampleDoc(), dataCtx()), printerConfig({ driver: 'tspl', shiftXMm: 1, shiftYMm: -2, port: { type: 'file', encoding: 'utf8' } }), [], '0')
    expect(native).toContain('SHIFT 8,-16')

    const page = attachScenePageBitmap(resolvePrintScene(sampleDoc(), dataCtx()), tinyMono(480, 320))
    const bitmap = buildTSPL(page, printerConfig({ driver: 'tspl', shiftXMm: 1, shiftYMm: -2, port: { type: 'file', encoding: 'utf8' } }), [], '0')
    expect(bitmap).not.toContain('SHIFT 8,-16')
  })

  it('品牌中文点阵字库按 TSPL 字体名直接输出，不再退回位图', () => {
    const textObj = {
      id: 'cn', type: 'text' as const, x: 2, y: 2, w: 40, h: 8, rotation: 0,
      fontFamily: '宋体', fontSize: 5, bold: false, align: 'left' as const, color: '#000000',
      printerFont: 'TSS24.BF2', source: { kind: 'constant' as const, value: '中文标签' }
    }
    const doc = sampleDoc({ objects: [textObj] })
    const config = printerConfig({ driver: 'tspl', port: { type: 'file', encoding: 'gbk' } })
    expect(textNeedsBitmap(textObj, '中文标签', config)).toBe(false)
    const result = buildCommands(doc, config, { count: 1, copy: 1, title: '中文', datasets: {} })
    const text = result.segments.filter((segment) => segment.type === 'text').map((segment) => segment.type === 'text' ? segment.str : '').join('\n')
    expect(text).toContain('TSS24.BF2')
    expect(text).not.toContain('BITMAP')
  })

  it('180° 软件旋转缺少整页位图时报错，不静默错位', () => {
    const warnings: string[] = []
    const text = buildTSPL(resolvePrintScene(sampleDoc(), dataCtx()), printerConfig({ driver: 'tspl', rotate180: true, port: { type: 'file', encoding: 'utf8' } }), warnings)
    expect(warnings.some((warning) => warning.includes('整页预渲染位图'))).toBe(true)
    expect(text).not.toContain('TEXT ')
  })
})
