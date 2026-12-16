import { describe, expect, it } from 'vitest'
import { validatePreviewPayload } from '@main/ipc/validation'
import { MAX_PREVIEW_PAGES } from '@shared/print/limits'

const png = 'data:image/png;base64,AA=='
const base = { widthMm: 60, heightMm: 40 }

describe('打印预览载荷校验', () => {
  it('兼容旧的 dataUrl / pages 形式', () => {
    expect(validatePreviewPayload({ ...base, dataUrl: png })).toMatchObject({ dataUrl: png, widthMm: 60, heightMm: 40 })
    expect(validatePreviewPayload({ ...base, pages: [png, png] })).toMatchObject({ pages: [png, png] })
  })

  it('支持只带首页图片和总页数的按需加载形式', () => {
    expect(validatePreviewPayload({ ...base, pages: [png], pageCount: 3 })).toMatchObject({ pages: [png], pageCount: 3 })
    expect(validatePreviewPayload({ ...base, pageCount: 2 })).toMatchObject({ pageCount: 2 })
  })

  it('拒绝非法总页数', () => {
    expect(() => validatePreviewPayload({ ...base })).toThrow()
    expect(() => validatePreviewPayload({ ...base, pages: [png], pageCount: 0 })).toThrow()
    expect(() => validatePreviewPayload({ ...base, pages: [png], pageCount: 1.5 })).toThrow()
    expect(() => validatePreviewPayload({ ...base, pages: [png], pageCount: MAX_PREVIEW_PAGES + 1 })).toThrow()
    expect(() => validatePreviewPayload({ ...base, pages: [png, png], pageCount: 1 })).toThrow()
  })
})
