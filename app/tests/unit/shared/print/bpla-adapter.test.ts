import { describe, expect, it } from 'vitest'
import type { LabelDoc } from '@shared/domain/document'
import type { MonoBitmap } from '@shared/domain/units'
import { attachSceneBitmaps, attachScenePageBitmap, resolvePrintScene } from '@shared/print/scene'
import { BPLA_GENERIC_PROFILE, bplaProfileFor, buildBPLA } from '@shared/print/bpla'
import { dataCtx, printerConfig, sampleDoc, tinyMono } from '../../../helpers/factories'

const printer = printerConfig({ driver: 'bpla', port: { type: 'file', encoding: 'utf8' }, dpi: 203 })

function sceneDoc(): LabelDoc {
  return sampleDoc({
    widthMm: 80,
    heightMm: 60,
    objects: [
      { id: 'border', type: 'rect', x: 1, y: 1, w: 78, h: 58, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 0.3 },
      {
        id: 'title',
        type: 'text',
        x: 4,
        y: 3,
        w: 60,
        h: 5,
        rotation: 0,
        fontFamily: 'Arial',
        fontSize: 5,
        bold: false,
        align: 'left',
        color: '#000',
        printerFont: '2',
        source: { kind: 'constant', value: 'MAXLABEL' }
      },
      {
        id: 'bar',
        type: 'barcode',
        x: 4,
        y: 10,
        w: 48,
        h: 12,
        rotation: 0,
        symbology: 'code128',
        showText: false,
        barcodeOptions: { xSizeMm: 0.25, w2n: 3 },
        source: { kind: 'constant', value: '12345678' }
      },
      { id: 'line', type: 'line', x: 1, y: 59, w: 78, h: 0, rotation: 0, stroke: '#000', strokeWidth: 0.3 },
      { id: 'ellipse', type: 'ellipse', x: 10, y: 20, w: 20, h: 10, rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 0.3 },
      { id: 'img', type: 'image', x: 4, y: 50, w: 4, h: 4, rotation: 0, src: 'fixture://checker' }
    ]
  })
}

function sceneWithBitmaps(): ReturnType<typeof resolvePrintScene> {
  const scene = resolvePrintScene(sceneDoc(), dataCtx())
  return attachSceneBitmaps(scene, new Map<string, MonoBitmap>([
    ['1:img', { ...tinyMono(16, 16), originXMm: 4, originYMm: 50, opaque: true }]
  ]))
}

describe('BPLA adapter', () => {
  it('emits dot units, label geometry, copies and print mode', () => {
    const text = buildBPLA(sceneWithBitmaps(), printer, [])
    expect(text).toContain('\x02N')
    expect(text).toContain('\x02c0480')
    expect(text).toContain('\x02Kw0639\r')
    expect(text).toContain('\x02L\r')
    expect(text).toContain('Q0001\r')
    expect(text).toContain('\x02j28000\r') // thermal
    expect(text).toContain('\x02j23020\r') // tear
    expect(text.endsWith('E\r')).toBe(true)
  })

  it('writes native text with the manual record header and bottom-left origin', () => {
    const text = buildBPLA(sceneWithBitmaps(), printer, [])
    // 80×60mm @203dpi：标签高 480 点；文字底边 3+5mm=8mm → row 416，col 32
    expect(text).toContain('121100004160032MAXLABEL\r')
  })

  it('writes native Code128 with narrow/wide and body height', () => {
    const text = buildBPLA(sceneWithBitmaps(), printer, [])
    // 窄条 2 点；code128 的 c 不使用 → 1；柱高 12mm=96 点；row 480-(10+12)mm=304
    expect(text).toContain('1e120960304003212345678\r')
  })

  it('writes native rect, line and ellipse records', () => {
    const text = buildBPLA(sceneWithBitmaps(), printer, [])
    expect(text).toContain('1X1100000080008B623464002002\r')
    expect(text).toContain('1X1100000080008L623000\r')
    expect(text).toContain('1X1100202800160E0080004050\r')
  })

  it('writes bitmap records with BPLA placeholders', () => {
    const text = buildBPLA(sceneWithBitmaps(), printer, [])
    // 图片 16×16 点，底部 50+2mm=52mm → row 64，col 32
    expect(text).toContain('1Y1100100640032\r@@BPLA_RAW:1:img@@')
  })

  it('uses native text only when no pre-rendered bitmap exists', () => {
    const scene = resolvePrintScene(sceneDoc(), dataCtx())
    const text = buildBPLA(scene, printer, [])
    expect(text).toContain('121100004160032MAXLABEL\r')
    // 图片没有位图时给出明确错误，而不是静默跳过
    expect(text).not.toContain('@@BPLA_RAW:1:img@@')
  })

  it('renders a whole page bitmap when the scene provides one', () => {
    const scene = attachScenePageBitmap(resolvePrintScene(sceneDoc(), dataCtx()), tinyMono(640, 480))
    const text = buildBPLA(scene, printer, [], '0')
    expect(text).toContain('1Y1100100000000\r@@BPLA_PAGE_RAW:0@@')
    expect(text).not.toContain('121100004160032MAXLABEL')
  })

  it('uses lowercase barcode plus human-text bitmap for custom HRI', () => {
    const base = sceneDoc()
    const doc = {
      ...base,
      objects: base.objects.map((object) => object.id === 'bar'
        ? { ...object, showText: true, printerFont: '1' as const }
        : object)
    } as LabelDoc
    const scene = resolvePrintScene(doc, dataCtx())
    const withHuman = {
      ...scene,
      primitives: scene.primitives.map((primitive) =>
        primitive.kind === 'barcode'
          ? { ...primitive, humanTextBitmap: { ...tinyMono(40, 8), originXMm: 4, originYMm: 20 } }
          : primitive)
    }
    const text = buildBPLA(withHuman, printer, [])
    // 小写代号（不打印固件 HRI），柱高扣除人读文字块
    expect(text).toMatch(/1e12\d{3}0\d{3}0032/)
    expect(text).toContain('@@BPLA_RAW:1:bar-humantext@@')
  })

  it('resolves calibration profiles by id and falls back to generic', () => {
    expect(bplaProfileFor(printerConfig({ driver: 'bpla' }))).toBe(BPLA_GENERIC_PROFILE)
    expect(bplaProfileFor(printerConfig({ driver: 'bpla', profile: 'snbc-bpla-u-203' }))).toMatchObject({
      id: 'snbc-bpla-u-203',
      textOffsetMm: 0
    })
  })

  it('warns instead of silently dropping unsupported elements', () => {
    const base = sceneDoc()
    const doc = {
      ...base,
      objects: [...base.objects, {
        id: 'table', type: 'table' as const, x: 10, y: 30, w: 40, h: 10, rotation: 0,
        rows: 2, cols: 2, borderWidth: 0.3, borderColor: '#000'
      }]
    } as LabelDoc
    const warnings: string[] = []
    buildBPLA(resolvePrintScene(doc, dataCtx()), printer, warnings)
    expect(warnings.some((warning) => warning.includes('表格'))).toBe(true)
  })
})
