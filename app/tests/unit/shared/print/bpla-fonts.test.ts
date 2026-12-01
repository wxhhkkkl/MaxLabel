import { describe, expect, it } from 'vitest'
import type { TextObj } from '@shared/domain/objects'
import {
  BPLA_FONT_METRICS,
  BPLA_NATIVE_FONTS,
  bplaFontMultipliers,
  bplaNativeTextEligible
} from '@shared/print/bplaFonts'

function text(overrides: Partial<TextObj> = {}): TextObj {
  return {
    id: 't',
    type: 'text',
    x: 1,
    y: 1,
    w: 20,
    h: 5,
    rotation: 0,
    fontFamily: 'Arial',
    fontSize: 5,
    bold: false,
    align: 'left',
    color: '#000000',
    printerFont: '2',
    source: { kind: 'constant', value: 'ABC123' },
    ...overrides
  }
}

describe('BPLA internal font metrics', () => {
  it('contains the manual appendix-2 sizes at 203 dpi', () => {
    expect(BPLA_FONT_METRICS['0']).toEqual({ width: 6, height: 10 })
    expect(BPLA_FONT_METRICS['2']).toEqual({ width: 12, height: 27 })
    expect(BPLA_FONT_METRICS['8']).toEqual({ width: 20, height: 31 })
    expect(BPLA_FONT_METRICS['000']).toEqual({ width: 25, height: 50 })
    expect(BPLA_FONT_METRICS.P18).toEqual({ width: 15, height: 64 })
  })

  it('exposes every metric key as a selectable native font', () => {
    expect([...BPLA_NATIVE_FONTS].sort()).toEqual(Object.keys(BPLA_FONT_METRICS).sort())
  })
})

describe('BPLA native text eligibility', () => {
  it('accepts an explicit internal font with plain ASCII', () => {
    expect(bplaNativeTextEligible(text(), 'ABC123')).toBe(true)
    expect(bplaNativeTextEligible(text({ printerFont: 'P12' }), 'ABC123')).toBe(true)
  })

  it('rejects text that needs bitmap fidelity', () => {
    expect(bplaNativeTextEligible(text({ printerFont: undefined }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text(), '中文')).toBe(false)
    expect(bplaNativeTextEligible(text({ align: 'center' }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ italic: true }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ underline: true }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ reverse: true }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ backgroundColor: '#fff' }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ rotation: 45 }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ color: '#ff0000' }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ charSpacing: 1 }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ fontWidthScale: 2 }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ textType: 'multi' }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ flipX: true }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text({ flipY: true }), 'ABC')).toBe(false)
    expect(bplaNativeTextEligible(text(), 'A\nB')).toBe(false)
  })

  it('accepts right-angle rotations 0/90/180/270', () => {
    for (const rotation of [0, 90, 180, 270]) {
      expect(bplaNativeTextEligible(text({ rotation }), 'ABC'), String(rotation)).toBe(true)
    }
  })
})

describe('BPLA font multipliers', () => {
  it('converts the target font size to 1–8 integer scale', () => {
    // 5mm @203dpi ≈ 40 dots；字体 2 高 27 → 1×
    expect(bplaFontMultipliers(text({ printerFont: '2', fontSize: 5 }), 203)).toEqual({ x: 1, y: 1 })
    // 13mm @203dpi ≈ 104 dots；字体 2 高 27 → 4×
    expect(bplaFontMultipliers(text({ printerFont: '2', fontSize: 13 }), 203)).toEqual({ x: 4, y: 4 })
    // 超出 8× 时夹取到 8
    expect(bplaFontMultipliers(text({ printerFont: '0', fontSize: 50 }), 203)).toEqual({ x: 8, y: 8 })
  })
})
