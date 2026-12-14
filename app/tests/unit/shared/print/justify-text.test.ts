import { describe, expect, it } from 'vitest'
import { fitSingleLineJustify } from '@shared/print/justifyText'

const base = {
  naturalWidthPx: 100,
  frameWidthPx: 140,
  scaleX: 1,
  charSpacingPermille: 0,
  fontSizePx: 20,
  charCount: 6,
  dock: 'both' as const
}

/** 按 fabric 的口径还原字间距带来的额外宽度（字号 × 千分之一 em × 空隙数）。 */
function extraWidthPx(charSpacingPermille: number, fontSizePx: number, charCount: number): number {
  return (charCount - 1) * fontSizePx * charSpacingPermille / 1000
}

describe('单行撑满排版', () => {
  it('文字比框宽时压缩字体宽度，保证不越框', () => {
    const result = fitSingleLineJustify({ ...base, naturalWidthPx: 200, frameWidthPx: 100 })
    expect(result.scaleX).toBeCloseTo(0.5, 6)
    expect(result.charSpacingPermille).toBe(0)
  })

  it('文字比框窄且「两端」停靠时平均加大字间距', () => {
    const result = fitSingleLineJustify(base)
    const rendered = base.naturalWidthPx * result.scaleX + extraWidthPx(result.charSpacingPermille, base.fontSizePx, base.charCount) * result.scaleX
    expect(rendered).toBeCloseTo(base.frameWidthPx, 6)
    expect(result.charSpacingPermille).toBeCloseTo(400, 6)
  })

  it('左侧 / 右侧 / 居中停靠不拉伸文字', () => {
    for (const dock of ['left', 'center', 'right'] as const) {
      const result = fitSingleLineJustify({ ...base, dock })
      expect(result.scaleX).toBe(1)
      expect(result.charSpacingPermille).toBe(0)
    }
  })

  it('已配置的 fontWidthScale 参与补足宽度换算', () => {
    // 自然宽度 50px × 2 = 100px；框 140px，需要补 40px 的视觉宽度。
    const result = fitSingleLineJustify({ ...base, naturalWidthPx: 50, scaleX: 2 })
    const rendered = 50 * result.scaleX + extraWidthPx(result.charSpacingPermille, base.fontSizePx, base.charCount) * result.scaleX
    expect(rendered).toBeCloseTo(140, 6)
    expect(result.charSpacingPermille).toBeCloseTo(200, 6)
  })

  it('只有一个字符时没有空隙可加，保持原样', () => {
    const result = fitSingleLineJustify({ ...base, charCount: 1 })
    expect(result.scaleX).toBe(1)
    expect(result.charSpacingPermille).toBe(0)
  })

  it('宽度正好相等时不额外调整', () => {
    const result = fitSingleLineJustify({ ...base, naturalWidthPx: 140 })
    expect(result.scaleX).toBe(1)
    expect(result.charSpacingPermille).toBe(0)
  })

  it('无效尺寸不做除法', () => {
    expect(fitSingleLineJustify({ ...base, frameWidthPx: 0 }).charSpacingPermille).toBe(0)
    expect(fitSingleLineJustify({ ...base, naturalWidthPx: 0 }).scaleX).toBe(1)
  })
})
